import { state } from './state.js';
import { SUPABASE_URL } from './supabaseClient.js';
import { requestStaff } from './staffApi.js';
import { downloadLegacyAccountData, hasLegacyAccountData } from './legacyAccountData.js';

const roleNames = { teacher: 'Преподаватель', dispatcher: 'Диспетчер', admin: 'Администратор' };
const element = id => document.getElementById(id);
let allowed = false;
let requests;
let accounts = [];
let saving = false;
const resets = new Map();
export const canOpenUsers = () => allowed && navigator.onLine && Boolean(state.currentUser);

function roleOptions(select, selected = 'teacher') {
  select.replaceChildren(...Object.entries(roleNames).map(([value, label]) => new Option(label, value)));
  select.value = selected;
}

function scheduleOptions(select, selected = '') {
  const labels = new Set((state.teachersList || []).filter(label => typeof label === 'string' &&
    label.length <= 120 && !/[,;/]|без преподавателя/i.test(label)));
  if (selected) labels.add(selected);
  select.replaceChildren(new Option('Без привязки к расписанию', ''),
    ...Array.from(labels).sort((a, b) => a.localeCompare(b, 'ru')).map(label => new Option(label, label)));
  select.value = selected;
}

function showCredentials(login, password) {
  element('staffCredentialLogin').textContent = login || '';
  element('staffCredentialPassword').textContent = password;
  element('staffCopyStatus').textContent = '';
  element('staffCredentials').showModal();
}

function clearCredentials() {
  const dialog = element('staffCredentials');
  if (dialog?.open) dialog.close();
  if (element('staffCredentialPassword')) element('staffCredentialPassword').textContent = '';
  if (element('staffCredentialLogin')) element('staffCredentialLogin').textContent = '';
  if (element('staffCopyStatus')) element('staffCopyStatus').textContent = '';
}

async function perform(button, task) {
  if (!canOpenUsers() || saving) return;
  const signal = requests.signal;
  saving = true;
  button.disabled = true;
  element('usersStatus').textContent = 'Выполняется запрос…';
  try {
    await task(signal);
  } catch (error) {
    if (!signal.aborted) element('usersStatus').textContent = error.message;
  } finally {
    if (!signal.aborted) saving = false;
    button.disabled = false;
  }
}

const report = message => { element('usersStatus').textContent = message; };
function addSelect(card, label, fill, onSave) {
  const field = document.createElement('label');
  field.textContent = label;
  const select = document.createElement('select');
  fill(select);
  field.append(select);
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = `Сохранить ${label.toLowerCase()}`;
  button.addEventListener('click', () => perform(button, async signal => {
    await onSave(select.value, signal);
    report('Изменения сохранены.');
  }));
  card.append(field, button);
}

function renderList() {
  const query = element('staffSearch').value.trim().toLowerCase();
  const results = accounts.filter(account =>
    [account.full_name, account.login, account.account_staff?.schedule_label]
      .some(field => field?.toLowerCase().includes(query)));
  const list = element('staffList');
  list.replaceChildren();
  if (!results.length) list.textContent = query ? 'Сотрудники не найдены.' : 'Список аккаунтов пуст.';
  for (const account of results) {
    const card = document.createElement('article');
    card.className = 'account-card';
    const name = document.createElement('h3');
    name.textContent = account.login ? `${account.full_name} · ${account.login}` : account.full_name;
    card.append(name);
    addSelect(card, 'Роль', select => roleOptions(select, account.role), async (role, signal) => {
      await requestStaff('role', { id: account.id, role }, signal);
      account.role = role;
    });
    if (account.staff_id) addSelect(card, 'Привязку к расписанию',
      select => scheduleOptions(select, account.account_staff?.schedule_label), async (value, signal) => {
        await requestStaff('schedule', { id: account.id, scheduleLabel: value || null }, signal);
        account.account_staff = { ...account.account_staff, schedule_label: value || null };
      });
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Выдать новый пароль';
    reset.addEventListener('click', () => {
      if (!confirm(`Выдать новый пароль сотруднику «${name.textContent}»? Прежний пароль перестанет действовать.`)) return;
      void perform(reset, async signal => {
        const requestId = resets.get(account.id) || crypto.randomUUID();
        resets.set(account.id, requestId);
        const result = await requestStaff('reset', { id: account.id, requestId }, signal);
        if (result.state === 'pending') { report('Запрос ещё выполняется. Повторите через минуту.'); return; }
        resets.delete(account.id);
        if (result.password) showCredentials(account.login || account.full_name, result.password);
        report(result.password ? 'Пароль заменён.' : result.state === 'expired'
          ? 'Предыдущий запрос истёк. Нажмите «Выдать новый пароль» ещё раз.'
          : 'Пароль заменён. Если пароль потерян, выдайте новый.');
      });
    });
    card.append(reset);
    list.append(card);
  }
}

async function loadAccounts(signal) {
  const result = await requestStaff('list', {}, signal);
  accounts = result.accounts.sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru') ||
    (a.login || '').localeCompare(b.login || '', 'ru', { numeric: true }));
  renderList();
}

function createDraftKey() {
  return `pwa_staff_create:${SUPABASE_URL}:${state.currentUser?.id}`;
}

function readCreateDraft() {
  try { return JSON.parse(sessionStorage.getItem(createDraftKey())); }
  catch { return null; }
}

export async function openUsers() {
  const draft = readCreateDraft();
  const schedule = element('createStaffSchedule');
  scheduleOptions(schedule, draft?.scheduleLabel || schedule.value);
  if (draft) {
    element('createStaffSurname').value = draft.surname;
    element('createStaffRole').value = draft.role;
  }
  element('downloadLegacyRecords').hidden = !hasLegacyAccountData();
  await perform(element('refreshStaff'), async signal => { await loadAccounts(signal); report(''); });
}

export function setupUsers(onAccessLost) {
  if (!element('usersTabButton')) return;
  const form = element('createStaffForm');
  const schedule = element('createStaffSchedule');
  const surname = element('createStaffSurname');
  const role = element('createStaffRole');
  roleOptions(role);

  const refreshAccess = async () => {
    requests?.abort();
    clearCredentials();
    allowed = false;
    saving = false;
    accounts = [];
    resets.clear();
    form.reset();
    element('staffList').replaceChildren();
    element('usersTabButton').hidden = true;
    onAccessLost();
    if (!state.currentUser || state.currentUser.id === 'legacy-local' || !navigator.onLine) return;
    requests = new AbortController();
    const { signal } = requests;
    try {
      const result = await requestStaff('access', {}, signal);
      if (!signal.aborted && result.allowed === true) {
        allowed = true;
        element('usersTabButton').hidden = false;
      }
    } catch { /* The deployment may have account management disabled. */ }
  };
  window.addEventListener('pwa_account_changed', refreshAccess);
  window.addEventListener('online', refreshAccess);
  window.addEventListener('offline', refreshAccess);
  window.addEventListener('pagehide', clearCredentials);
  element('staffCredentials').addEventListener('close', clearCredentials);
  element('closeStaffCredentials').addEventListener('click', clearCredentials);
  element('downloadLegacyRecords').addEventListener('click', downloadLegacyAccountData);
  element('copyStaffPassword').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(element('staffCredentialPassword').textContent);
      if (element('staffCredentials').open) element('staffCopyStatus').textContent = 'Пароль скопирован.';
    } catch {
      element('staffCopyStatus').textContent = 'Выделите пароль и скопируйте вручную.';
    }
  });
  schedule.addEventListener('change', () => {
    if (schedule.value) surname.value = schedule.value.replace(/\s+(?:\p{L}\.\s*)+$/u, '').trim();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void perform(form.querySelector('button'), async signal => {
      const values = { surname: surname.value.trim(), scheduleLabel: schedule.value || null, role: role.value };
      const previous = readCreateDraft();
      const same = previous && Object.keys(values).every(key => previous[key] === values[key]);
      if (previous && !same && !confirm('Есть неподтверждённый запрос. Обновите список перед созданием другого аккаунта. Продолжить?')) return;
      const request = { ...values, requestId: same ? previous.requestId : crypto.randomUUID() };
      const key = createDraftKey();
      sessionStorage.setItem(key, JSON.stringify(request));
      const result = await requestStaff('create', request, signal);
      sessionStorage.removeItem(key);
      form.reset();
      if (result.password) showCredentials(result.login, result.password);
      await loadAccounts(signal);
      report(result.password ? `Аккаунт ${result.login} создан.` :
        `Аккаунт ${result.login} уже создан. Если пароль потерян, выдайте новый.`);
    });
  });
  element('staffSearch').addEventListener('input', renderList);
  element('refreshStaff').addEventListener('click', openUsers);
}
