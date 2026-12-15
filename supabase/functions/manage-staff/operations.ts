import type { SupabaseClient } from "npm:@supabase/supabase-js@2.89.0";
import { accountFields, internalDomain, isUuid, issuePassword, loginBase, validLabel } from "./rules.mjs";

export class RequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const select = "id,full_name,role,login,staff_id,account_staff(surname,schedule_label)";
const retryMessage = "Результат операции не подтверждён. Повторите запрос или обновите список.";

function unwrap<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error || result.data == null) throw new RequestError(503, retryMessage);
  return result.data;
}

async function create(client: SupabaseClient, owner: string, input: Record<string, unknown>) {
  const fields = accountFields(input);
  if (!fields || !isUuid(input.requestId)) throw new RequestError(400, "Можно создать только аккаунт преподавателя. Проверьте фамилию и запрос.");
  const ticket = unwrap(await client.rpc("reserve_staff_account", {
    request_id: input.requestId, owner_uid: owner, base: loginBase(fields.surname),
    surname: fields.surname, schedule_label: fields.scheduleLabel, account_role: "teacher",
  }));
  if (ticket.completed_at) return { state: "complete", login: ticket.login };
  const password = issuePassword();
  const { data, error } = await client.auth.admin.createUser({
    email: `${ticket.login}@${internalDomain}`, password, email_confirm: true,
    app_metadata: { staff_request: ticket.id },
  });
  const confirmed = unwrap(await client.from("account_requests").select("user_id,completed_at")
    .eq("id", ticket.id).single());
  if (!confirmed.completed_at) throw new RequestError(503, retryMessage);
  if (error || confirmed.user_id !== data.user?.id) return { state: "complete", login: ticket.login };
  return { state: "complete", login: ticket.login, password };
}

async function reset(client: SupabaseClient, owner: string, id: string, requestId: unknown) {
  if (!isUuid(requestId)) throw new RequestError(400, "Некорректный номер запроса.");
  const ticket = unwrap(await client.rpc("reserve_staff_password", {
    request_id: requestId, owner_uid: owner, target_uid: id,
  }));
  if (ticket.state !== "start") return ticket;
  const password = issuePassword();
  const result = await client.auth.admin.updateUserById(id, {
    password, app_metadata: { staff_password_request: requestId },
  });
  const confirmed = unwrap(await client.from("account_requests").select("completed_at")
    .eq("id", requestId).single());
  if (!confirmed.completed_at) throw new RequestError(503, retryMessage);
  return result.error ? { state: "complete" } : { state: "complete", password };
}

export async function runAction(client: SupabaseClient, owner: string, input: Record<string, unknown>) {
  if (input.action === "access") return { allowed: true };
  if (input.action === "list") {
    const accounts = [];
    for (let from = 0;; from += 200) {
      const page = unwrap(await client.from("profiles").select(select).neq("id", owner)
        .order("id").range(from, from + 199));
      accounts.push(...page.map(account => ({ ...account, role: "teacher" })));
      if (page.length < 200) return { accounts };
    }
  }
  if (input.action === "create") return await create(client, owner, input);
  if (typeof input.id !== "string" || !isUuid(input.id) || input.id.toLowerCase() === owner) {
    throw new RequestError(400, "Выберите сотрудника.");
  }
  if (input.action === "role") {
    throw new RequestError(403, "Роль сотрудника закреплена за учётной записью.");
  }
  if (input.action === "schedule" && validLabel(input.scheduleLabel)) {
    const { error } = await client.rpc("set_staff_schedule", { target_uid: input.id, label: input.scheduleLabel });
    if (error) throw new RequestError(503, retryMessage);
    return { id: input.id };
  }
  if (input.action === "reset") return await reset(client, owner, input.id, input.requestId);
  throw new RequestError(400, "Неизвестное действие или значение.");
}
