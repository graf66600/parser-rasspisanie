import type { IncomingMessage } from 'node:http';

export function protectedRoute(pathname: string, method?: string): boolean {
  return /^\/api\/(journal|students)(?:\/|$)/.test(pathname)
    || (method === 'POST' && pathname === '/api/upload-schedule');
}

export async function canAccessRecords(request: IncomingMessage): Promise<boolean> {
  const owner = process.env.STAFF_NODE_OWNER_UID?.trim().toLowerCase();
  const origin = request.headers.origin;
  if (!owner) {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress || '');
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host || '');
    return loopback && localHost && request.headers['sec-fetch-site'] !== 'cross-site'
      && (!origin || origin === `http://${request.headers.host}` || origin === `https://${request.headers.host}`);
  }

  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_ANON_KEY;
  const authorization = request.headers.authorization;
  if (!url || !key || !authorization?.match(/^Bearer \S+$/i)) return false;
  try {
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const user = await response.json() as { id?: string; is_anonymous?: boolean } | null;
    return user?.id === owner && !user.is_anonymous;
  } catch {
    return false;
  }
}
