// Durable outbox for journal saves/deletions, student and subgroup changes.
import { pushJournalEntryToCloud, deleteJournalEntryFromCloud,
  pushStudentToCloud, pushBulkStudentsToCloud, deleteStudentFromCloud,
  pushSubgroupsToCloudRecord } from './cloudRecords.js';
import { isStaticHost } from './cacheHelper.js';
import { checkedFetch } from './syncTransport.js';
import { recoverQueuedJournal } from './journalRecovery.js';
import { getSyncQueue, enqueueMutation, acknowledgeMutation, sameMutation } from './syncStorage.js';
import { accountCanSync, accountStorageVersion, readAccountValue } from './accountStorage.js';
import { getSessionHeaders } from './supabaseClient.js';
import { state } from './state.js';
export { getSyncQueue } from './syncStorage.js';
let isFlushing = false;
let lastSyncError = '';
export const getSyncStatus = () => ({ syncing: isFlushing, error: lastSyncError });

export function enqueueJournalEntry(entry) {
  const count = enqueueMutation({ id: entry.id, type: 'journal', action: 'save', entry });
  renderSyncBadge();
  return count;
}

export function enqueueJournalDeletion(id) {
  const count = enqueueMutation({ id, type: 'journal', action: 'delete' });
  renderSyncBadge();
  return count;
}

export function enqueueStudentMutation(group, names, action = 'save') {
  const list = Array.isArray(names) ? names : [names];
  for (const name of list) enqueueMutation({ id: JSON.stringify([group, name]),
    type: 'student', action, group, name });
  renderSyncBadge();
  void flushSyncQueue();
}

export function enqueueBulkStudents(group, addedNames = [], removedNames = []) {
  if (addedNames.length > 0) {
    enqueueMutation({ id: JSON.stringify([group, 'bulk']), type: 'student_bulk', action: 'save', group, names: addedNames });
  }
  for (const name of removedNames) {
    enqueueMutation({ id: JSON.stringify([group, name]), type: 'student', action: 'delete', group, name });
  }
  renderSyncBadge();
  void flushSyncQueue();
}

async function sendCloud(item) {
  if (item.type === 'journal') {
    return item.action === 'delete' ? deleteJournalEntryFromCloud(item.id) : pushJournalEntryToCloud(item.entry, () => getSyncQueue().some(current => sameMutation(current, item)));
  }
  if (item.type === 'student') return item.action === 'delete'
    ? deleteStudentFromCloud(item.group, item.name) : pushStudentToCloud(item.group, item.name);
  if (item.type === 'student_bulk') return pushBulkStudentsToCloud(item.group, item.names || []);
  if (item.type === 'subgroups') return pushSubgroupsToCloudRecord(item.data);
  throw new Error('Неизвестный тип операции очереди');
}

async function sendApi(item) {
  const accountVersion = accountStorageVersion();
  const headers = await getSessionHeaders(state.currentUser?.id) || { 'Content-Type': 'application/json' };
  if (accountVersion !== accountStorageVersion()) throw new Error('Сеанс изменился.');
  if (item.type === 'journal') return item.action === 'delete'
    ? checkedFetch(`./api/journal/${encodeURIComponent(item.id)}`, { method: 'DELETE', headers })
    : checkedFetch('./api/journal/mark', { method: 'POST',
      headers, body: JSON.stringify(item.entry) });
  if (item.type === 'student') return item.action === 'delete'
    ? checkedFetch(`./api/students?group=${encodeURIComponent(item.group)}&student=${encodeURIComponent(item.name)}`, { method: 'DELETE', headers })
    : checkedFetch('./api/students', { method: 'POST', headers,
      body: JSON.stringify({ group: item.group, student: item.name }) });
  if (item.type === 'student_bulk') {
    for (const name of (item.names || [])) {
      await checkedFetch('./api/students', { method: 'POST', headers,
        body: JSON.stringify({ group: item.group, student: name }) });
    }
  }
}

async function runFlush() {
  if (isFlushing || !navigator.onLine || !accountCanSync()) { renderSyncBadge(isFlushing); return; }
  const accountVersion = accountStorageVersion();
  isFlushing = true;
  lastSyncError = '';
  renderSyncBadge(true);
  try {
    const queue = getSyncQueue();
    if (queue.some(item => item?.type === 'journal')) recoverQueuedJournal(queue);
    for (const item of queue) {
      if (accountVersion !== accountStorageVersion()) break;
      const cloudOnly = isStaticHost || item.type === 'subgroups';
      if (cloudOnly && item.confirmed?.cloud) {
        acknowledgeMutation(item, null);
        continue;
      }
      // Check the live queue: this snapshot may already have been replaced/deleted.
      if (!getSyncQueue().some(current => sameMutation(current, item))) continue;
      let apiItem = item;
      if (!item.confirmed?.cloud) {
        try {
          const sentEntry = await sendCloud(item);
          if (accountVersion !== accountStorageVersion()) break;
          if (sentEntry?.id && item.type === 'journal') apiItem = { ...item, entry: sentEntry };
          acknowledgeMutation(item, cloudOnly ? null : 'cloud');
          if (cloudOnly) continue;
        } catch (error) {
          if (accountVersion !== accountStorageVersion()) break;
          lastSyncError = error.message;
          console.warn('Облако не подтвердило запись; она остаётся в очереди:', error);
          if (
            error.code === 'CLOUD_AUTH_REQUIRED' ||
            error.code === 'SYNC_NETWORK' ||
            error.status === 401 ||
            error.status === 403
          ) break;
          continue;
        }
      }
      if (!getSyncQueue().some(current => sameMutation(current, item))) continue;
      if (!cloudOnly && !item.confirmed?.api) {
        try {
          await sendApi(apiItem);
          if (accountVersion !== accountStorageVersion()) break;
          acknowledgeMutation(item, 'api');
        } catch (error) { lastSyncError = error.message; console.warn('API не подтвердил запись; она остаётся в очереди:', error); }
      }
    }
  } catch (error) {
    lastSyncError = error.message;
    console.warn('Синхронизация остановлена; сохранённые данные не перезаписаны:', error);
  } finally { isFlushing = false; renderSyncBadge(); }
}

export async function flushSyncQueue() {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('pwa_sync_queue_flush', { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      await runFlush();
    });
  }
  await runFlush();
}

export function renderSyncBadge(syncingNow = false) {
  if (typeof document === 'undefined') return;
  window.dispatchEvent(new Event('pwa_sync_updated'));
  const badge = document.getElementById('pwaSyncStatusBadge');
  if (!badge) return;

  const isOnline = navigator.onLine;
  let count;
  try { count = getSyncQueue().length; } catch { count = -1; }
  if (count < 0) {
    badge.classList.remove('hidden');
    badge.textContent = 'Хранилище требует проверки. Сначала скачайте копию журнала.';
    return;
  }

  if (isOnline && count === 0 && !syncingNow) {
    badge.innerHTML = '';
    badge.classList.add('hidden');
    return;
  }

  badge.classList.remove('hidden');

  if (!isOnline) {
    badge.innerHTML = `
      <div class="flex items-center gap-2 px-3 py-1.5 bg-amber-950/90 border border-amber-600/70 text-amber-200 text-xs rounded-xl shadow-lg backdrop-blur">
        <span class="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
        <span>Оффлайн режим (${count > 0 ? `${count} в очереди` : 'локально'})</span>
      </div>
    `;
    return;
  }

  if (syncingNow) {
    badge.innerHTML = `
      <div class="flex items-center gap-2 px-3 py-1.5 bg-blue-950/90 border border-blue-600/70 text-blue-200 text-xs rounded-xl shadow-lg backdrop-blur">
        <span class="w-3 h-3 border-2 border-blue-400 border-t-transparent rounded-full animate-spin"></span>
        <span>Синхронизация с облаком...</span>
      </div>
    `;
    return;
  }

  if (count > 0) {
    badge.innerHTML = `
      <button type="button" id="manualFlushQueueBtn" class="flex items-center gap-2 px-3 py-1.5 bg-indigo-950/90 hover:bg-indigo-900 border border-indigo-500/70 text-indigo-200 text-xs rounded-xl shadow-lg backdrop-blur cursor-pointer transition">
        <span>🔄</span>
        <span>В очереди: <b>${count}</b> (нажмите для отправки)</span>
      </button>
    `;

    badge.querySelector('#manualFlushQueueBtn')?.addEventListener('click', () => {
      flushSyncQueue();
    });
    const button = badge.querySelector('#manualFlushQueueBtn');
    if (button) button.style.minHeight = '44px';
    if (lastSyncError) {
      const detail = document.createElement('div');
      detail.className = 'mt-1 px-3 py-2 text-amber-200 text-xs';
      detail.textContent = lastSyncError;
      badge.appendChild(detail);
    }
  }
}

export function setupSyncQueueAutoFlush() {
  if (typeof window === 'undefined') return;

  window.addEventListener('online', () => {
    flushSyncQueue();
  });

  window.addEventListener('offline', () => {
    renderSyncBadge();
  });

  window.addEventListener('pwa_sync_requested', () => {
    void flushSyncQueue();
  });

  window.addEventListener('storage', (e) => {
    const key = e.key || '';
    if (!key.startsWith('pwa_sync_queue:') && !key.startsWith('pwa_journal:') &&
        !key.startsWith('pwa_custom_students:') && !key.startsWith('pwa_student_subgroups:')) return;
    try {
      if (key.startsWith('pwa_journal:')) {
        state.journalEntries = JSON.parse(readAccountValue('pwa_journal') || '[]');
      } else if (key.startsWith('pwa_custom_students:')) {
        state.studentsByGroup = JSON.parse(readAccountValue('pwa_custom_students') || '{}');
      } else if (key.startsWith('pwa_student_subgroups:')) {
        state.studentSubgroups = JSON.parse(readAccountValue('pwa_student_subgroups') || '{}');
      }
    } catch {}
    renderSyncBadge();
    window.dispatchEvent(new Event('pwa_journal_updated'));
  });

  // Периодическая проверка раз в 30 секунд
  setInterval(() => {
    try { if (navigator.onLine && getSyncQueue().length > 0) void flushSyncQueue(); }
    catch { renderSyncBadge(); }
  }, 30000);

  renderSyncBadge();
  void flushSyncQueue();
}
