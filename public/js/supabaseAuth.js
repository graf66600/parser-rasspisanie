import { clearCachedOwnerAccess, setAccountSession } from './accountState.js';
import { state } from './state.js';
import { getSupabaseClient } from './supabaseClient.js';
import { clearAccountStorage } from './accountStorage.js';
import { getSyncQueue } from './syncStorage.js';

export function authEmail(identity) {
  const value = identity.trim();
  if (value.includes('@')) return value;
  if (!/^[a-z]+[1-9][0-9]*$/i.test(value)) throw new Error('Проверьте логин или почту.');
  return `${value.toLowerCase()}@staff.schedule.invalid`;
}

async function loadProfile(client, user) {
  try {
    const { data } = await client.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (data?.staff_id) {
      const staff = await client.from('account_staff').select('schedule_label').eq('id', data.staff_id).maybeSingle();
      return { ...data, schedule_label: staff.data?.schedule_label };
    }
    if (data) return data;
  } catch { /* An existing session can still use its own offline journal. */ }
  return { id: user.id, full_name: user.email, role: 'teacher' };
}

export async function signInWithSupabase(identity, password) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase клиент недоступен.');
  const { data, error } = await client.auth.signInWithPassword({ email: authEmail(identity), password });
  if (error) throw new Error('Не удалось войти. Проверьте логин и пароль.');
  const profile = await loadProfile(client, data.user);
  const session = await client.auth.getSession();
  if (session.data.session?.user.id !== data.user.id) return null;
  setAccountSession(data.user, profile);
  return { user: data.user, profile };
}

export async function signOutFromSupabase() {
  const client = getSupabaseClient();
  if (client) {
    const online = typeof navigator === 'undefined' || navigator.onLine;
    let { error } = online
      ? await client.auth.signOut()
      : await client.auth.signOut({ scope: 'local' });
    if (error && online) {
      ({ error } = await client.auth.signOut({ scope: 'local' }));
    }
    if (error) throw new Error('Не удалось завершить сеанс. Проверьте подключение.');
  }
  try {
    if (getSyncQueue().length === 0) clearAccountStorage();
  } catch { /* retain local storage if queue state cannot be read safely */ }
  clearCachedOwnerAccess(state.currentUser?.id);
  setAccountSession(null, null);
}

export async function restoreSupabaseSession() {
  const client = getSupabaseClient();
  if (!client || localStorage.getItem('pwa_is_guest') === 'true') return null;
  const { data } = await client.auth.getSession();
  if (!data?.session?.user) return null;
  const user = data.session.user;
  const profile = await loadProfile(client, user);
  const current = await client.auth.getSession();
  if (current.data.session?.user.id !== user.id || localStorage.getItem('pwa_is_guest') === 'true') return null;
  setAccountSession(user, profile);
  return { user, profile };
}

export async function changeOwnPassword(password) {
  if (String(password || '').length < 8) {
    throw new Error('Пароль должен содержать не менее 8 символов.');
  }
  const client = getSupabaseClient();
  if (!client || !navigator.onLine) throw new Error('Для смены пароля подключитесь к сети.');
  const { error } = await client.auth.updateUser({ password });
  if (error) throw new Error('Пароль не изменён. Требуется минимум 8 символов, либо войдите повторно.');
}
