import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { isOwner, isUuid, sessionId } from "./rules.mjs";
import { RequestError, runAction } from "./operations.ts";

Deno.serve(async request => {
  const origin = request.headers.get("Origin");
  const allowedOrigin = Deno.env.get("STAFF_PWA_ORIGIN");
  const owner = Deno.env.get("STAFF_OWNER_UID")?.trim().toLowerCase();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json",
    "Vary": "Origin",
  });
  if (origin && origin === allowedOrigin) headers.set("Access-Control-Allow-Origin", origin);
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  const denied = () => reply(403, { message: "Доступ к управлению аккаунтами закрыт." });
  if (origin && origin !== allowedOrigin) return denied();
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "POST") return reply(405, { message: "Требуется POST." });
  if (Deno.env.get("STAFF_ACCOUNTS_ENABLED") !== "true" || !owner || !isUuid(owner)) return denied();
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return denied();

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return denied();
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(token);
    if (error || !isOwner(owner, data.user)) return denied();
    const sid = sessionId(token);
    if (!sid) return denied();
    const active = await client.rpc("staff_session_active", { uid: owner, sid });
    if (active.error || active.data !== true) return denied();
    const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (!settings.ok || (await settings.json()).disable_signup !== true) return denied();
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return reply(400, { message: "Некорректный запрос." });
    }
    return reply(200, await runAction(client, owner, input));
  } catch (error) {
    if (error instanceof RequestError) return reply(error.status, { message: error.message });
    return reply(503, { message: "Результат операции не подтверждён. Повторите запрос или обновите список." });
  }
});
