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

export function setAccountSession(user, profile, localScope = '') {
  const before = accountStorageVersion();
  const managed = isManagedAccount(user, profile);
  const preferredSchedule = managed ? profile?.schedule_label : profile?.full_name;
  state.currentUser = user;
  state.currentProfile = profile;
  state.isGuestMode = !user;
  state.canUseJournal = !state.isGuestMode && !managed;
  state.preferredSchedule = preferredSchedule || null;
  selectAccountStorage(managed || state.isGuestMode ? 'guest'
    : localScope ? `local:${localScope}` : `cloud:${encodeURIComponent(SUPABASE_URL)}:${user.id}`);
  if (before !== accountStorageVersion() || managed) {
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
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pwa_account_changed'));
}
