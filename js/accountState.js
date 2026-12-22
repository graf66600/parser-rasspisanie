import { state } from './state.js';
import { resetJournalDraft } from './journalDraft.js';
import { markJournalClean } from './formGuard.js';
import { accountStorageVersion, readAccountValue, selectAccountStorage } from './accountStorage.js';
import { SUPABASE_URL } from './supabaseClient.js';

export function isManagedAccount(user = state.currentUser, profile = state.currentProfile) {
  return Boolean(profile?.login || user?.email?.toLowerCase().endsWith('@staff.schedule.invalid'));
}

const ownerCacheKey = userId => `pwa_owner_verified:${encodeURIComponent(SUPABASE_URL)}:${userId}`;

export function readCachedOwnerAccess(userId) {
  if (!userId || typeof localStorage === 'undefined') return false;
  try { return localStorage.getItem(ownerCacheKey(userId)) === '1'; } catch { return false; }
}

export function clearCachedOwnerAccess(userId) {
  if (!userId || typeof localStorage === 'undefined') return;
  try { localStorage.removeItem(ownerCacheKey(userId)); } catch {}
}

function writeCachedOwnerAccess(userId, allowed) {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    if (allowed) localStorage.setItem(ownerCacheKey(userId), '1');
    else localStorage.removeItem(ownerCacheKey(userId));
  } catch {}
}

function read(key, fallback) {
  try { return JSON.parse(readAccountValue(key) || 'null') ?? fallback; }
  catch { return fallback; }
}

function loadAccountRecords() {
  const before = accountStorageVersion();
  selectAccountStorage(state.canUseJournal ? `cloud:${encodeURIComponent(SUPABASE_URL)}:${state.currentUser.id}` : 'guest');
  if (before !== accountStorageVersion()) {
    state.journalEntries = read('pwa_journal', []);
    state.studentsByGroup = read('pwa_custom_students', {});
    state.studentSubgroups = read('pwa_student_subgroups', {});
    markJournalClean();
    if (typeof document !== 'undefined') {
      document.querySelectorAll('#journalTopicInput, #journalNotesInput, #newStudentNameInput, #bulkStudentsText, #studentsFileInput')
        .forEach(input => { input.value = ''; });
      document.getElementById('journalEditNotice')?.classList.add('hidden');
      document.getElementById('journalConflictsDialog')?.remove();
      resetJournalDraft();
    }
  }
}

export function setOwnerAccess(allowed) {
  const next = Boolean(allowed) && Boolean(state.currentUser);
  if (state.currentUser) writeCachedOwnerAccess(state.currentUser.id, next);
  if (state.canUseJournal === next) return;
  state.canUseJournal = next;
  loadAccountRecords();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pwa_owner_access_changed'));
}

export function setAccountSession(user, profile) {
  const sameAccount = Boolean(user && state.currentUser?.id === user.id);
  const preferredSchedule = isManagedAccount(user, profile) ? profile?.schedule_label : profile?.full_name;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  state.currentUser = user;
  state.currentProfile = profile;
  state.isGuestMode = !user;
  state.canUseJournal = user
    ? (sameAccount ? Boolean(state.canUseJournal) : (offline && readCachedOwnerAccess(user.id)))
    : false;
  state.preferredSchedule = preferredSchedule || null;
  loadAccountRecords();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pwa_account_changed'));
}
