import { state } from './state.js';
import { resetJournalDraft } from './journalDraft.js';
import { accountStorageVersion, readAccountValue, selectAccountStorage } from './accountStorage.js';
import { SUPABASE_URL } from './supabaseClient.js';

export function isManagedAccount(user = state.currentUser, profile = state.currentProfile) {
  return Boolean(profile?.login || user?.email?.toLowerCase().endsWith('@staff.schedule.invalid'));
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
  const next = allowed && Boolean(state.currentUser);
  if (state.canUseJournal === next) return;
  state.canUseJournal = next;
  loadAccountRecords();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pwa_owner_access_changed'));
}

export function setAccountSession(user, profile) {
  const sameAccount = Boolean(user && state.currentUser?.id === user.id);
  const preferredSchedule = isManagedAccount(user, profile) ? profile?.schedule_label : profile?.full_name;
  state.currentUser = user;
  state.currentProfile = profile;
  state.isGuestMode = !user;
  state.canUseJournal = sameAccount && state.canUseJournal;
  state.preferredSchedule = preferredSchedule || null;
  loadAccountRecords();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pwa_account_changed'));
}
