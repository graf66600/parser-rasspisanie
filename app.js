// ==========================================================================
// MAIN APPLICATION ENTRY POINT
// ==========================================================================
import { state, initLocalState, loadSchedule, loadTeachers, loadStudents, loadCurriculum, populateGroupSelects, updateHeaderStatus, formatLocalDate, PWA_VERSION, clearPwaCacheAndReload } from './js/state.js';
import { renderSchedule, setupDayFilterButtons, renderBells } from './js/scheduleView.js';
import { updateJournalStudents, autoFillTopicForGroup, loadJournalHistory, setupJournalListeners, loadEntryToForm, findExistingJournalEntry, renderJournalHistory, saveCurrentJournalEntry } from './js/journalView.js';
import { hasUnsavedJournalMarks, resetJournalDraft } from './js/journalDraft.js';
import { setupMissingLessons } from './js/scheduleCompletionView.js';
import { renderManageStudents, setupStudentsListeners } from './js/studentsView.js';
import { setupUploadListeners } from './js/uploadView.js';
import { openJournalSummary, setupSummaryListeners } from './js/journalSummaryView.js';
import { renderJournalStats } from './js/journalStats.js';
import { setupNotifications } from './js/notifications.js';
import { setupAuthListeners, promptTeacherAuth, updateAuthModeUI } from './js/authView.js';
import { setupRealtimeSubscription } from './js/supabaseSync.js';
import { setupKioskEventListeners } from './js/kioskView.js';
import { setupSyncQueueAutoFlush } from './js/syncQueue.js';
import { setupFormGuard, checkCanSwitchTab } from './js/formGuard.js';
import { fetchRemoteSubgroups } from './js/studentSubgroups.js';
import { setupJournalSafety } from './js/journalSafetyView.js';
import { flushSyncQueue } from './js/syncQueue.js';
import { matchingGroupOption, effectiveSubgroup } from './js/lessonProgress.js';
import { canOpenUsers, openUsers, setupUsers } from './js/staffView.js';

// Инициализация PWA и Service Worker с безопасной фоновой регистрацией
if ('serviceWorker' in navigator) {
  const registerServiceWorker = () => {
    navigator.serviceWorker.register('./sw.js?v=' + PWA_VERSION).then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker);
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  });
}

// Асинхронное неблокирующее подключение Telegram WebApp только при запуске внутри Telegram
const isTelegramEnv = typeof window !== 'undefined' && (
  Boolean(window.TelegramWebviewProxy) ||
  window.location.hash.includes('tgWebAppData') ||
  window.location.search.includes('tgWebApp') ||
  navigator.userAgent.includes('Telegram')
);
if (isTelegramEnv) {
  const tgScript = document.createElement('script');
  tgScript.src = 'https://telegram.org/js/telegram-web-app.js';
  tgScript.async = true;
  tgScript.onload = () => {
    try {
      window.Telegram?.WebApp?.ready();
      window.Telegram?.WebApp?.expand();
    } catch (e) {}
  };
  document.head.appendChild(tgScript);
}

// Установка PWA
let deferredPrompt;
const installBtn = document.getElementById('installPwaBtn');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (installBtn) installBtn.classList.remove('hidden');
});

installBtn?.addEventListener('click', async () => {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      installBtn.classList.add('hidden');
    }
    deferredPrompt = null;
  }
});

// Кнопка принудительного обновления и сброса кэша
const forceRefreshBtn = document.getElementById('forceRefreshBtn');
forceRefreshBtn?.addEventListener('click', async () => {
  const icon = document.getElementById('forceRefreshIcon');
  if (icon) icon.classList.add('animate-spin');
  await clearPwaCacheAndReload();
});

// Управление табами
const tabs = {
  tabSchedule: document.getElementById('tabSchedule'),
  tabJournal: document.getElementById('tabJournal'),
  tabStudents: document.getElementById('tabStudents'),
  tabUpload: document.getElementById('tabUpload'),
  tabBells: document.getElementById('tabBells'),
  tabUsers: document.getElementById('tabUsers'),
};

const navButtons = document.querySelectorAll('.tab-nav-btn');

export function switchTab(tabId) {
  if (tabId === 'tabUsers' && !canOpenUsers()) return;
  if ((tabId === 'tabJournal' || tabId === 'tabStudents') && !state.canUseJournal) return;
  const currentTab = Object.keys(tabs).find((id) => tabs[id] && !tabs[id].classList.contains('hidden'));
  if (!checkCanSwitchTab(tabId, currentTab)) return;
  Object.keys(tabs).forEach((id) => {
    if (tabs[id]) tabs[id].classList.toggle('hidden', id !== tabId);
  });

  navButtons.forEach((btn) => {
    const isTarget = btn.getAttribute('data-tab') === tabId;
    btn.classList.toggle('text-blue-500', isTarget);
    btn.classList.toggle('active-tab-nav', isTarget);
    btn.classList.toggle('text-slate-400', !isTarget);
  });

  if (tabId === 'tabJournal') {
    loadJournalHistory();
    updateJournalStudents();
    const g = document.getElementById('journalGroupSelect')?.value;
    const l = document.getElementById('journalLessonNumSelect')?.value;
    const topicInput = document.getElementById('journalTopicInput');
    if (topicInput && (!topicInput.value || topicInput.value.trim() === '')) {
      autoFillTopicForGroup(g, l);
    }
  } else if (tabId === 'tabStudents') {
    renderManageStudents(updateJournalStudents);
  } else if (tabId === 'tabBells') {
    renderBells();
  } else if (tabId === 'tabUsers') {
    void openUsers();
  }
}

navButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
});

// Переход в журнал из расписания
function onOpenLessonInJournal(group, lessonNum, date, subgroup) {
  if (!state.canUseJournal) return;
  const gSel = document.getElementById('journalGroupSelect');
  const lSel = document.getElementById('journalLessonNumSelect');
  const subgSel = document.getElementById('journalSubgroupSelect');
  const dateInput = document.getElementById('journalDateInput');

  const targetDate = date || formatLocalDate();
  subgroup = effectiveSubgroup(state, { group, subgroup });
  if (gSel && group) {
    const option = matchingGroupOption(gSel, group);
    if (!option) gSel.add(new Option('Группа ' + group, group));
    gSel.value = option || group;
  }
  if (lSel && lessonNum) lSel.value = String(lessonNum);
  if (dateInput) dateInput.value = targetDate;
  if (subgSel) {
    if (subgroup) subgSel.value = String(subgroup);
    else subgSel.value = 'all';
  }

  // Проверяем, существует ли уже сохраненная запись для этого занятия
  resetJournalDraft();
  const existing = findExistingJournalEntry(group, lessonNum, targetDate, subgroup);
  if (existing) {
    loadEntryToForm(existing);
  } else {
    document.getElementById('journalEditNotice')?.classList.add('hidden');
    updateJournalStudents();
    autoFillTopicForGroup(group, lessonNum);
  }

  switchTab('tabJournal');
  window.scrollTo({ top: 0 });

}
// Запуск приложения
async function initApp() {
  const dateInput = document.getElementById('journalDateInput');
  if (dateInput) dateInput.value = formatLocalDate();

  // 1. Мгновенная инициализация из localStorage (0мс, без блокировки интерфейса)
  initLocalState();
  updateHeaderStatus();
  renderSchedule(onOpenLessonInJournal);
  populateGroupSelects(updateJournalStudents);

  // Сразу загружаем и синхронизируем журнал, чтобы темы и типы были точными
  loadJournalHistory();

  // 2. Инициализация обработчиков UI
  setupMissingLessons(onOpenLessonInJournal);
  setupDayFilterButtons(() => {
    updateHeaderStatus();
    renderSchedule(onOpenLessonInJournal);
    tabs.tabSchedule?.parentElement?.scrollTo({ top: 0 });
  });
  setupNotifications();
  setupJournalListeners();
  setupSummaryListeners();
  setupUsers(() => {
    if (tabs.tabUsers && !tabs.tabUsers.classList.contains('hidden')) switchTab('tabSchedule');
  });
  function selectAccountSchedule() {
    const preferred = state.preferredSchedule;
    if (!preferred || !state.teachersList.includes(preferred)) return;
    state.preferredSchedule = null;
    if (state.currentTeacher !== preferred) {
      void loadSchedule(() => renderSchedule(onOpenLessonInJournal), preferred);
    }
  }
  const refreshAccountUI = () => {
    if (!state.canUseJournal && [tabs.tabJournal, tabs.tabStudents].some(tab => tab && !tab.classList.contains('hidden'))) {
      switchTab('tabSchedule');
    }
    updateAuthModeUI();
    selectAccountSchedule();
    document.getElementById('journalSummaryModal')?.classList.add('hidden');
    renderJournalHistory();
    loadStudents(() => {
      populateGroupSelects(updateJournalStudents);
      renderManageStudents(updateJournalStudents);
    });
    void loadJournalHistory();
    void flushSyncQueue();
    fetchRemoteSubgroups().then(subgroups => { if (subgroups) updateJournalStudents(); });
  };
  window.addEventListener('pwa_account_changed', refreshAccountUI);
  window.addEventListener('pwa_owner_access_changed', refreshAccountUI);
  setupAuthListeners();
  updateAuthModeUI();
  setupRealtimeSubscription(() => {
    renderSchedule(onOpenLessonInJournal);
    updateHeaderStatus();
    populateGroupSelects(updateJournalStudents);
  });

  window.addEventListener('pwa_schedule_updated', () => {
    renderSchedule(onOpenLessonInJournal);
    updateHeaderStatus();
    populateGroupSelects(updateJournalStudents);
    renderJournalHistory();
  });
  setupKioskEventListeners();
  setupJournalSafety();
  setupSyncQueueAutoFlush();
  window.addEventListener('pwa_sync_updated', renderJournalHistory);
  window.addEventListener('pwa_journal_updated', renderJournalHistory);
  window.addEventListener('pwa_journal_refresh', async () => {
    if (!state.isGuestMode && hasUnsavedJournalMarks()) {
      await saveCurrentJournalEntry({ silent: true });
    }
    await flushSyncQueue();
    await loadJournalHistory();
  });
  setupFormGuard();
  fetchRemoteSubgroups().then((subgroups) => {
    if (subgroups) updateJournalStudents();
  }).catch(() => {});

  document.getElementById('unlockTeacherBtn')?.addEventListener('click', () => {
    promptTeacherAuth(state.currentTeacher, () => {
      updateAuthModeUI();
      loadJournalHistory();
    });
  });

  document.getElementById('teacherSelect')?.addEventListener('change', async (e) => {
    const selected = e.target.value;
    if (state.canUseJournal && hasUnsavedJournalMarks() && !await saveCurrentJournalEntry({ silent: true }).then(result => result.saved)) {
      e.target.value = state.currentTeacher;
      return;
    }
    await loadSchedule(() => renderSchedule(onOpenLessonInJournal), selected);
    populateGroupSelects(updateJournalStudents);
    updateJournalStudents();
    void loadJournalHistory();
    const g = document.getElementById('journalGroupSelect')?.value;
    const l = document.getElementById('journalLessonNumSelect')?.value;
    autoFillTopicForGroup(g, l);
    updateAuthModeUI();
  });


  document.getElementById('openSummaryModalBtn')?.addEventListener('click', async () => {
    if (!state.isGuestMode && hasUnsavedJournalMarks()) {
      await saveCurrentJournalEntry({ silent: true });
    }
    const currentGroup = document.getElementById('journalGroupSelect')?.value || '51ф';
    renderJournalStats(currentGroup);
    openJournalSummary(currentGroup);
  });
  setupStudentsListeners(updateJournalStudents);
  setupUploadListeners(async () => {
    await loadTeachers();
    await loadSchedule(() => renderSchedule(onOpenLessonInJournal));
    populateGroupSelects(updateJournalStudents);
    setTimeout(() => switchTab('tabSchedule'), 1200);
  });

  // 3. Фоновое параллельное обновление данных по сети
  Promise.allSettled([
    loadTeachers().then(selectAccountSchedule),
    loadSchedule(() => renderSchedule(onOpenLessonInJournal)),
    loadStudents(() => populateGroupSelects(updateJournalStudents)),
    loadCurriculum(() => {
      renderSchedule(onOpenLessonInJournal);
      const g = document.getElementById('journalGroupSelect')?.value;
      const l = document.getElementById('journalLessonNumSelect')?.value;
      const topicInput = document.getElementById('journalTopicInput');
      if (topicInput && (!topicInput.value || topicInput.value.trim() === '')) {
        autoFillTopicForGroup(g, l);
      }
    }),
  ]).then(() => {
    populateGroupSelects(updateJournalStudents);
    renderSchedule(onOpenLessonInJournal);
    renderJournalHistory();
  });
}

initApp();
