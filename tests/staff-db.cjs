const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const owner = '11111111-1111-4111-8111-111111111111';
const admin = '22222222-2222-4222-8222-222222222222';
const uid = '33333333-3333-4333-8333-333333333333';
const sid = '55555555-5555-4555-8555-555555555555';
const ids = Array.from({ length: 7 }, (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i}`);

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table auth.users (
      id uuid primary key, email text unique, encrypted_password text, raw_app_meta_data jsonb,
      email_confirmed_at timestamptz
    );
    create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz);
  `);
  for (const file of ['20260917_init_schedule_schema', '20261116121525_pwa_cloud_tables',
    '20261214120000_managed_accounts']) {
    await db.exec(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'));
  }
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${owner}', 'owner@example.invalid', now()), ('${admin}', 'admin@example.invalid', now());
    insert into public.profiles(id, full_name, role) values ('${owner}', 'Владелец', 'admin'), ('${admin}', 'Админ', 'admin');
    grant select, insert, update, delete on public.journal_entries, public.students to authenticated;
    insert into public.students(group_name, full_name) values ('test', 'Синтетическая запись');
  `);
  return db;
}

async function reserve(db, id, base = 'ivanov', surname = 'Иванов', role = 'teacher') {
  const result = await db.query('select * from public.reserve_staff_account($1, $2, $3, $4, $5, $6)',
    [id, owner, base, surname, 'Иванов', role]);
  return result.rows[0];
}

async function attach(db, ticket, accountId) {
  await db.transaction(async tx => {
    await tx.query('insert into auth.users(id, email, encrypted_password) values ($1, $2, $3)',
      [accountId, `${ticket.login}@staff.schedule.invalid`, 'synthetic-hash']);
    await tx.query('update auth.users set raw_app_meta_data = $2 where id = $1',
      [accountId, { staff_request: ticket.id }]);
  });
}

test('staff allocation serialises bases and links same-surname accounts separately', async t => {
  const db = await fixture(t);
  const first = await reserve(db, ids[0]);
  const second = await reserve(db, ids[1]);
  assert.equal(first.login, 'ivanov1');
  assert.equal(second.login, 'ivanov2');
  assert.equal((await reserve(db, ids[2], 'petrov', 'Петров')).login, 'petrov1');
  assert.equal((await reserve(db, ids[0])).login, first.login);
  await assert.rejects(reserve(db, ids[0], 'petrov', 'Петров'), /already used/);
  await assert.rejects(db.query('insert into auth.users(id, email) values ($1,$2)',
    [uid, 'ivanov9@staff.schedule.invalid']), /Reserved email namespace/);
  await attach(db, first, uid);
  await attach(db, second, sid);
  const staff = (await db.query("select staff_id, login from public.profiles where login is not null order by login")).rows;
  assert.equal(staff.length, 2);
  assert.notEqual(staff[0].staff_id, staff[1].staff_id);
  assert.equal((await reserve(db, ids[0])).user_id, uid);
  await assert.rejects(attach(db, first, admin));
});

test('ordinary admins cannot edit profiles or reserve credentials and managed admins cannot read student data', async t => {
  const db = await fixture(t);
  await attach(db, await reserve(db, ids[0], 'ivanov', 'Иванов', 'admin'), uid);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${admin}'`);
  await assert.rejects(reserve(db, ids[1]), /permission denied/);
  await assert.rejects(db.query("update public.profiles set role = 'dispatcher'"), /permission denied/);
  await assert.rejects(db.query('select * from public.account_requests'), /permission denied/);
  assert.equal((await db.query('select * from public.account_staff')).rows.length, 0);
  await db.exec(`set request.jwt.claim.sub = '${uid}'`);
  assert.equal((await db.query('select * from public.account_staff')).rows.length, 1);
  assert.equal((await db.query('select * from public.students')).rows.length, 0);
});

test('password reset is single-use, rolls back on expiration, revokes sessions and preserves the profile', async t => {
  const db = await fixture(t);
  await attach(db, await reserve(db, ids[0]), uid);
  await db.query('insert into auth.sessions(id, user_id) values ($1, $2)', [sid, uid]);
  const active = async () => (await db.query('select public.staff_session_active($1, $2) as active', [uid, sid])).rows[0].active;
  const request = async id => (await db.query('select public.reserve_staff_password($1, $2, $3) as ticket',
    [id, owner, uid])).rows[0].ticket.state;
  const snapshot = async () => (await db.query('select * from public.profiles where id = $1', [uid])).rows[0];
  const rotate = async id => db.transaction(async tx => {
    // GoTrue updates the password first and then the app metadata in a single transaction.
    await tx.query("update auth.users set encrypted_password = 'new-hash' where id = $1", [uid]);
    await tx.query("update auth.users set raw_app_meta_data = jsonb_build_object('staff_password_request', $2::text) where id = $1", [uid, id]);
  });
  const before = await snapshot();
  assert.equal(await active(), true);
  assert.equal(await request(ids[1]), 'start');
  assert.equal(await request(ids[2]), 'pending');
  await db.query("update public.account_requests set expires_at = now() - interval '1 second' where id = $1", [ids[1]]);
  await assert.rejects(rotate(ids[1]), /Invalid or expired/);
  assert.equal((await db.query('select encrypted_password from auth.users where id = $1', [uid])).rows[0].encrypted_password, 'synthetic-hash');
  assert.equal(await request(ids[1]), 'expired');
  assert.equal(await request(ids[2]), 'start');
  await rotate(ids[2]);
  assert.equal(await active(), false);
  assert.deepEqual(await snapshot(), before);
  assert.equal(await request(ids[2]), 'complete');
});

test('server owner check ignores role and metadata', async () => {
  const rules = await import('../supabase/functions/manage-staff/rules.mjs');
  assert.equal(rules.loginBase('Иванов'), 'ivanov');
  assert.equal(rules.loginBase('Иванов-Петров'), 'ivanovpetrov');
  assert.equal(rules.loginBase('Йошкар-Ола'), 'yoshkarola');
  assert.equal(rules.loginBase('Ivanov'), 'ivanov');
  assert.equal(rules.accountFields({ surname: 'Иванов, Петров', role: 'teacher' }), null);
  assert.equal(rules.accountFields({ surname: 'Иванов', scheduleLabel: 'Иванов, Петров', role: 'teacher' }), null);
  assert.equal(rules.isOwner(owner, { id: admin, role: 'admin', user_metadata: { owner } }), false);
  assert.equal(rules.isOwner(null, { id: owner }), false);
  assert.equal(rules.isOwner(owner, { id: owner }), true);
});

test('issued passwords have eight random positions and all four character classes', async () => {
  const { issuePassword } = await import('../supabase/functions/manage-staff/rules.mjs');
  const samples = Array.from({ length: 128 }, issuePassword);
  for (const password of samples) {
    assert.match(password, /^[A-Za-z0-9!@#$%^&*?+]{8}$/);
    for (const characterClass of [/[A-Z]/, /[a-z]/, /[0-9]/, /[!@#$%^&*?+]/]) {
      assert.match(password, characterClass);
    }
  }
  for (let position = 0; position < 8; position++) {
    assert.ok(new Set(samples.map(password => password[position])).size > 1);
  }
  assert.ok(samples.some(password => /^[A-Z]/.test(password)));
  assert.ok(samples.some(password => /^[a-z]/.test(password)));
  assert.ok(samples.some(password => /^[0-9]/.test(password)));
  assert.ok(samples.some(password => /^[!@#$%^&*?+]/.test(password)));
});

test('Edge actions reject privileged role values and role changes', async () => {
  const { runAction } = await import('../supabase/functions/manage-staff/operations.ts');
  for (const role of ['admin', 'dispatcher']) {
    await assert.rejects(runAction({}, owner, { action: 'create', requestId: ids[1], surname: 'Иванов', role }),
      { status: 400 });
    await assert.rejects(runAction({}, owner, { action: 'role', id: admin, role }), { status: 403 });
  }
});

test('migration fails closed without owner policies and preserves identities with validated policies', async t => {
  const db = await fixture(t);
  const migration = readFileSync('supabase/migrations/20261215103000_two_staff_roles.sql', 'utf8');
  await assert.rejects(db.exec(migration), /Owner is missing/);
  await db.exec('rollback');
  await db.exec(readFileSync('supabase/owner-journal-access.sql', 'utf8')
    .replace('owner_id uuid := null', `owner_id uuid := '${owner}'`));
  await db.query("update public.profiles set role = 'dispatcher' where id = $1", [owner]);
  const ticket = await reserve(db, ids[0], 'ivanov', 'Иванов', 'admin');
  await attach(db, ticket, uid);
  await db.exec(migration);
  const result = await db.query('select id, role from public.profiles order by id');
  assert.deepEqual(result.rows, [{ id: owner, role: 'admin' }, { id: admin, role: 'teacher' },
    { id: uid, role: 'teacher' }]);
  await assert.rejects(reserve(db, ids[1], 'ivanov', 'Иванов', 'admin'), /confirmed owner/);
  await assert.rejects(db.query("update public.profiles set role = 'admin' where id = $1", [admin]), /confirmed owner/);
  const staff = await reserve(db, ids[2], 'ivanov');
  assert.equal(staff.login, 'ivanov2');
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${admin}'`);
  assert.equal((await db.query('select * from public.students')).rows.length, 0);
  await db.exec(`set request.jwt.claim.sub = '${owner}'`);
  assert.equal((await db.query('select * from public.students')).rows.length, 1);
});
