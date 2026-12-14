import { state } from './state.js';
import { getSupabaseClient, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClient.js';

export async function requestStaff(action, fields = {}, signal) {
  const intended = state.currentUser?.id;
  const client = getSupabaseClient();
  if (!navigator.onLine || !client || !intended) throw new Error('Подключитесь к сети и войдите в аккаунт.');
  const { data } = await client.auth.getSession();
  if (state.currentUser?.id !== intended || data?.session?.user.id !== intended) throw new Error('Сеанс завершён.');
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/manage-staff`, {
      method: 'POST', headers: {
        'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ action, ...fields }), cache: 'no-store', credentials: 'omit',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('Сервер не ответил. Повторите запрос или обновите список.');
  }
  const result = await response.json().catch(() => ({}));
  if (state.currentUser?.id !== intended || signal?.aborted) throw new Error('Сеанс завершён.');
  if (!response.ok) {
    const error = new Error(result.message || 'Управление аккаунтами недоступно.');
    error.status = response.status;
    throw error;
  }
  return result;
}
