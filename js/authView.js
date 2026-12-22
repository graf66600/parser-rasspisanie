import { state } from './state.js';
import { setAccountSession } from './accountState.js';
import { signInWithSupabase, signOutFromSupabase, restoreSupabaseSession, changeOwnPassword } from './supabaseAuth.js';
import { getSupabaseClient } from './supabaseClient.js';
import { hasUnsavedJournalMarks } from './journalDraft.js';
import { downloadLegacyAccountData, hasLegacyAccountData } from './legacyAccountData.js';

const element = id => document.getElementById(id);
const roleLabel = () => state.canUseJournal ? 'Администратор' : 'Преподаватель';

export function promptTeacherAuth(_teacher, onAuthorized) {
  const dialog = element('pinCodeModal');
  if (!dialog) return;
  element('pinModalTeacherName').textContent = 'Вход в аккаунт';
  element('pinModalInput').value = '';
  element('pinModalError').classList.add('hidden');
  dialog.classList.remove('hidden');
  element('authModalEmail').focus();
  dialog.onAuthorized = onAuthorized;
}

export function updateAuthModeUI() {
  const journalLocked = state.canUseJournal === false || state.isGuestMode;
  document.querySelectorAll('[data-tab="tabJournal"], [data-tab="tabStudents"], [data-tab="tabUpload"]')
    .forEach(button => { button.hidden = journalLocked; });
  element('journalGuestNotice')?.classList.toggle('hidden', !journalLocked);
  const accessTitle = element('journalAccessTitle');
  if (accessTitle) accessTitle.textContent = state.isGuestMode
    ? 'Для журнала требуется вход' : 'Журнал закрыт для этой учётной записи';
  const unlock = element('unlockTeacherBtn');
  if (unlock) unlock.hidden = !state.isGuestMode;
  for (const id of ['saveJournalBtn', 'markAllPresentBtn', 'resetAttendanceBtn']) {
    const button = element(id);
    if (button) button.hidden = journalLocked;
  }
  document.querySelectorAll('#tabStudents button, #tabStudents textarea, #tabStudents input, #tabUpload button, #tabUpload input')
    .forEach(control => { control.disabled = journalLocked; });
  document.querySelectorAll('.grade-select, .status-btn, .subgroup-toggle-badge').forEach(control => {
    control.disabled = journalLocked;
    control.classList.toggle('pointer-events-none', journalLocked);
  });
  const status = element('headerAuthStatusBtn');
  if (status) {
    status.textContent = state.isGuestMode ? '👀' : '👤';
    status.title = state.isGuestMode ? 'Войти в аккаунт' :
      `Личный кабинет · ${roleLabel()}`;
    status.setAttribute('aria-label', status.title);
    status.classList.toggle('is-admin', state.canUseJournal);
  }
  if (element('personalRole')) element('personalRole').textContent = state.currentUser ? roleLabel() : '';
  if (element('personalLegacyBackup')) element('personalLegacyBackup').hidden = !state.canUseJournal || !hasLegacyAccountData();
}

function setupPersonalAccount() {
  const dialog = element('personalAccount');
  if (!dialog) return;
  const password = element('personalPassword');
  const feedback = element('personalFeedback');
  element('headerAuthStatusBtn')?.addEventListener('click', () => {
    if (!state.currentUser) {
      promptTeacherAuth(state.currentTeacher);
      return;
    }
    element('personalIdentity').textContent = state.currentProfile?.login || state.currentProfile?.full_name || '';
    feedback.textContent = '';
    dialog.showModal();
  });
  dialog.addEventListener('close', () => { password.value = ''; });
  element('closePersonalAccount').addEventListener('click', () => dialog.close());
  element('personalLegacyBackup').addEventListener('click', () => {
    if (state.canUseJournal) downloadLegacyAccountData();
  });
  element('personalPasswordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = element('savePersonalPassword');
    button.disabled = true;
    try {
      await changeOwnPassword(password.value);
      feedback.textContent = 'Пароль изменён.';
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      password.value = '';
      button.disabled = false;
    }
  });
  element('personalSignOut').addEventListener('click', async () => {
    if (state.canUseJournal && hasUnsavedJournalMarks() &&
      !confirm('В журнале есть несохранённые отметки. Выйти без сохранения?')) return;
    try {
      await signOutFromSupabase();
      localStorage.setItem('pwa_is_guest', 'true');
      dialog.close();
    } catch (error) {
      feedback.textContent = error.message;
    }
  });
}

export function setupAuthListeners() {
  const dialog = element('pinCodeModal');
  const confirmBtn = element('pinModalConfirmBtn');
  const identity = element('authModalEmail');
  const password = element('pinModalInput');
  const errorEl = element('pinModalError');
  setupPersonalAccount();
  restoreSupabaseSession().catch(() => {});

  getSupabaseClient()?.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') setAccountSession(null, null);
    if (event === 'SIGNED_IN' && session?.user?.id && state.currentUser?.id !== session.user.id) {
      if (state.currentUser) setAccountSession(null, null);
      if (localStorage.getItem('pwa_is_guest') !== 'true') {
        setTimeout(() => restoreSupabaseSession().catch(() => {}), 0);
      }
    }
  });
  if (!dialog || !confirmBtn) return;
  const close = () => {
    password.value = '';
    dialog.classList.add('hidden');
  };
  async function verify() {
    if (confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    try {
      const session = await signInWithSupabase(identity.value, password.value);
      if (!session) return;
      localStorage.removeItem('pwa_is_guest');
      close();
      dialog.onAuthorized?.();
    } catch (error) {
      password.value = '';
      errorEl.textContent = error.message;
      errorEl.classList.remove('hidden');
    } finally {
      confirmBtn.disabled = false;
    }
  }
  confirmBtn.addEventListener('click', verify);
  password.addEventListener('keydown', event => { if (event.key === 'Enter') void verify(); });
  identity.addEventListener('keydown', event => { if (event.key === 'Enter') password.focus(); });
  element('pinModalGuestBtn')?.addEventListener('click', close);
  element('pinModalCancelBtn')?.addEventListener('click', close);
}
