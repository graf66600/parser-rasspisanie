const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, SourceTextModule, SyntheticModule } = require('node:vm');

test('index.html has no external CDN dependencies and sw.js normalizes cache without install skipWaiting', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.doesNotMatch(html, /cdn\.tailwindcss\.com/);
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net/);
  assert.match(html, /\.\/css\/tailwind-base\.css\?v=93/);
  assert.match(html, /\.\/css\/tailwind-utilities\.css\?v=93/);
  assert.match(html, /\.\/vendor\/supabase\.min\.js\?v=93/);
  assert.match(html, /\.\/app\.js\?v=93/);

  const sw = readFileSync('sw.js', 'utf8');
  assert.match(sw, /const CACHE_NAME = 'schedule-pwa-v93'/);
  assert.match(sw, /function normalizeCacheKey/);
  assert.match(sw, /\.\/vendor\/supabase\.min\.js/);
  assert.match(sw, /\.\/vendor\/xlsx\.full\.min\.js/);
  assert.match(sw, /\.\/css\/tailwind-base\.css/);
  assert.match(sw, /\.\/css\/tailwind-utilities\.css/);
  assert.match(sw, /CRITICAL_ASSETS/);
  const installBlock = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
  assert.doesNotMatch(installBlock, /skipWaiting/);

  const upload = readFileSync('js/uploadView.js', 'utf8');
  assert.doesNotMatch(upload, /ensureXLSX/);
  const students = readFileSync('js/studentsView.js', 'utf8');
  assert.doesNotMatch(students, /cdn\.sheetjs\.com/);
  assert.match(students, /\.\/vendor\/xlsx\.full\.min\.js/);
});

test('kiosk-astra.sh and schedule-kiosk.desktop use LF endings without --incognito or /home/user/', () => {
  const sh = readFileSync('kiosk-astra.sh', 'utf8');
  const desktop = readFileSync('schedule-kiosk.desktop', 'utf8');
  assert.equal(sh.includes('\r'), false, 'kiosk-astra.sh must use LF');
  assert.equal(desktop.includes('\r'), false, 'schedule-kiosk.desktop must use LF');
  assert.doesNotMatch(sh, /--incognito/);
  assert.match(sh, /--user-data-dir=/);
  assert.match(sh, /--no-first-run/);
  assert.doesNotMatch(desktop, /\/home\/user\//);
  assert.match(desktop, /\$HOME\/kiosk-astra\.sh/);
});

test('isStaticHost is false on localhost/127.0.0.1 and true on github.io/file:', async () => {
  for (const [loc, expected] of [
    [{ hostname: 'localhost', protocol: 'http:' }, false],
    [{ hostname: '127.0.0.1', protocol: 'http:' }, false],
    [{ hostname: '::1', protocol: 'http:' }, false],
    [{ hostname: 'graf66600.github.io', protocol: 'https:' }, true],
    [{ hostname: '', protocol: 'file:' }, true],
  ]) {
    const context = createContext({ window: { location: loc } });
    const mod = new SourceTextModule(readFileSync('js/cacheHelper.js', 'utf8'), { context });
    await mod.link((name) => new SyntheticModule(
      name === './accountStorage.js' ? ['removeAccountValue'] : ['ensureJournalRecovery'],
      function () {
        if (name === './accountStorage.js') this.setExport('removeAccountValue', () => {});
        else this.setExport('ensureJournalRecovery', () => {});
      },
      { context }
    ));
    await mod.evaluate();
    assert.equal(mod.namespace.isStaticHost, expected, `${loc.protocol}//${loc.hostname}`);
  }
});

test('accountState caches owner access for offline mode and clears dirty flag on switch', async () => {
  const storage = new Map();
  let cleaned = 0;
  const state = { currentUser: null, currentProfile: null, canUseJournal: false, isGuestMode: true };
  const context = createContext({
    navigator: { onLine: true },
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k),
      key: i => [...storage.keys()][i] ?? null,
      get length() { return storage.size; },
    },
    window: { dispatchEvent() {} },
    Event: class { constructor(t) { this.type = t; } },
  });
  const mod = new SourceTextModule(readFileSync('js/accountState.js', 'utf8'), { context });
  await mod.link(async (name) => {
    if (name === './accountStorage.js') {
      const m = new SourceTextModule(readFileSync('js/accountStorage.js', 'utf8'), { context });
      await m.link(() => {});
      return m;
    }
    if (name === './state.js') return new SyntheticModule(['state'], function () { this.setExport('state', state); }, { context });
    if (name === './journalDraft.js') return new SyntheticModule(['resetJournalDraft'], function () { this.setExport('resetJournalDraft', () => {}); }, { context });
    if (name === './formGuard.js') return new SyntheticModule(['markJournalClean'], function () { this.setExport('markJournalClean', () => { cleaned++; }); }, { context });
    if (name === './supabaseClient.js') return new SyntheticModule(['SUPABASE_URL'], function () { this.setExport('SUPABASE_URL', 'https://example.supabase.co'); }, { context });
  });
  await mod.evaluate();
  mod.namespace.setAccountSession({ id: 'owner-1' }, { role: 'admin' });
  mod.namespace.setOwnerAccess(true);
  assert.equal(mod.namespace.readCachedOwnerAccess('owner-1'), true);
  assert.ok(cleaned >= 1);

  context.navigator.onLine = false;
  state.currentUser = null;
  state.canUseJournal = false;
  mod.namespace.setAccountSession({ id: 'owner-1' }, { role: 'admin' });
  assert.equal(state.canUseJournal, true);

  mod.namespace.setOwnerAccess(false);
  assert.equal(mod.namespace.readCachedOwnerAccess('owner-1'), false);
});

test('journalMerge merges meta fields with baseline and handles explicit attendance removal', async () => {
  const mod = new SourceTextModule(readFileSync('js/journalMerge.js', 'utf8'), { context: createContext({}) });
  await mod.link(() => {});
  await mod.evaluate();
  const { mergeJournalEntry } = mod.namespace;

  const base = { id: 'e1', topic: 'Old', notes: 'n1', type: 'theory', subgroup: 1, attendance: { A: { grade: '4' }, B: { grade: '5' } } };
  const local = { id: 'e1', topic: 'New Local', notes: 'n1', type: 'theory', subgroup: 1, attendance: { B: { grade: '5' } } };
  const remote = { id: 'e1', topic: 'Old', notes: 'Remote note', type: 'practice', subgroup: 1, attendance: { A: { grade: '4' }, B: { grade: '5' } } };
  const merged = mergeJournalEntry(local, remote, base, true);
  assert.equal(merged.fields.length, 0);
  assert.equal(merged.entry.topic, 'New Local');
  assert.equal(merged.entry.notes, 'Remote note');
  assert.equal(merged.entry.type, 'practice');
  assert.equal(Object.hasOwn(merged.entry.attendance, 'A'), false);

  const conflict = mergeJournalEntry(
    { id: 'e2', topic: 'Topic A', attendance: {} },
    { id: 'e2', topic: 'Topic B', attendance: {} },
    { id: 'e2', topic: 'Base', attendance: {} },
    true
  );
  assert.deepEqual([...conflict.fields], ['topic']);
});

test('syncStorage prunes tombstones older than 30 days except queued deletions', async () => {
  const now = Date.parse('2026-12-22T00:00:00.000Z');
  const oldTs = '2026-10-01T00:00:00.000Z';
  const freshTs = '2026-12-20T00:00:00.000Z';
  const storage = new Map([
    ['pwa_journal_tombstones:account:cloud:test', JSON.stringify({ old: oldTs, queued: oldTs, fresh: freshTs })],
    ['pwa_sync_queue:account:cloud:test', JSON.stringify([{ id: 'queued', type: 'journal', action: 'delete' }])],
  ]);
  const context = createContext({
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
  });
  const mod = new SourceTextModule(readFileSync('js/syncStorage.js', 'utf8'), { context });
  const acc = new SourceTextModule(readFileSync('js/accountStorage.js', 'utf8'), { context });
  await mod.link(() => acc);
  await mod.evaluate();
  acc.namespace.selectAccountStorage('cloud:test');
  const pruned = mod.namespace.pruneJournalTombstones(now);
  assert.equal(Object.hasOwn(pruned, 'old'), false);
  assert.equal(Object.hasOwn(pruned, 'queued'), true);
  assert.equal(Object.hasOwn(pruned, 'fresh'), true);
});

test('kioskData handles before/after/weekend statuses, excludes Без преподавателя, and invalidates cache', async () => {
  const storage = new Map();
  const sample = {
    'Без преподавателя': [{ dayOfWeek: 1, lessonNumber: 1, group: '11ф', subject: 'Информатика' }],
    'Иванова А.А.': [{ dayOfWeek: 1, lessonNumber: 1, group: '11ф', subject: 'Информатика' }],
  };
  const state = {
    bells: [
      { lessonNumber: 1, startTime: '08:00', endTime: '09:20' },
      { lessonNumber: 2, startTime: '09:30', endTime: '10:50' },
    ],
  };
  const context = createContext({
    fetch: async () => ({ ok: true, json: async () => sample }),
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
    },
  });
  const mod = new SourceTextModule(readFileSync('js/kioskData.js', 'utf8'), { context });
  await mod.link(() => new SyntheticModule(['state', 'PWA_VERSION', 'compareGroupNames'], function () {
    this.setExport('state', state);
    this.setExport('PWA_VERSION', 'v92');
    this.setExport('compareGroupNames', (a, b) => a.localeCompare(b));
  }, { context }));
  await mod.evaluate();

  await mod.namespace.loadAllSchedulesData();
  assert.deepEqual([...mod.namespace.getAllTeachersList()], ['Иванова А.А.']);

  const before = mod.namespace.getCurrentBellStatus(new Date('2026-12-21T07:30:00')); // Mon
  assert.equal(before.status, 'before');
  assert.equal(before.bell.startTime, '08:00');

  const afterLive = mod.namespace.getLiveSchedule(new Date('2026-12-21T19:00:00'));
  assert.equal(afterLive.bellStatus.status, 'after');
  assert.equal(afterLive.lessons.length, 0);

  const weekendLive = mod.namespace.getLiveSchedule(new Date('2026-12-20T10:00:00')); // Sun
  assert.equal(weekendLive.bellStatus.status, 'weekend');
  assert.equal(weekendLive.lessons.length, 0);

  mod.namespace.invalidateKioskCache();
  assert.equal(mod.namespace.getAllLessonsList().length, 0);
});

test('syncQueue breaks on CLOUD_AUTH_REQUIRED/401/SYNC_NETWORK and supports subgroups and student_bulk', async () => {
  const sent = [];
  const storage = new Map();
  let mode = 'auth';
  const context = createContext({
    AbortController, setTimeout, clearTimeout,
    navigator: { onLine: true },
    console: { warn() {} },
    window: { supabase: { createClient: () => ({ auth: { getSession: async () => ({
      data: { session: mode === 'auth' ? null : { access_token: 'tok', user: { id: 'u1' } } },
    }) } }) } },
    fetch: async (url, opts) => {
      sent.push({ url, method: opts?.method || 'GET', body: opts?.body });
      if (mode === '401' && opts?.method) return { ok: false, status: 401 };
      if (mode === 'ok') return { ok: true, json: async () => [] };
      return { ok: true, json: async () => [] };
    },
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
  });
  const mods = new Map();
  function resolve(name) {
    if (mods.has(name)) return mods.get(name);
    let m;
    if (name === './state.js' || name === './cacheHelper.js') {
      const vals = name === './state.js'
        ? { state: { currentTeacher: 'T', currentUser: { id: 'u1' } } }
        : { isStaticHost: false };
      m = new SyntheticModule(Object.keys(vals), function () {
        for (const [k, v] of Object.entries(vals)) this.setExport(k, v);
      }, { context });
    } else m = new SourceTextModule(readFileSync('js/' + name.slice(2), 'utf8'), { context });
    mods.set(name, m);
    return m;
  }
  const q = resolve('./syncQueue.js');
  await q.link(resolve);
  await q.evaluate();
  mods.get('./accountStorage.js').namespace.selectAccountStorage('cloud:u1');

  const waitIdle = async () => {
    while (q.namespace.getSyncStatus().syncing) await new Promise(r => setImmediate(r));
  };

  q.namespace.enqueueBulkStudents('11ф', ['А', 'Б'], ['В']);
  await waitIdle();
  assert.equal(sent.length, 0, 'CLOUD_AUTH_REQUIRED must stop without calling local API');

  mode = '401';
  await q.namespace.flushSyncQueue();
  await waitIdle();
  assert.equal(sent.filter(s => s.url.startsWith('./api')).length, 0, '401 must not fall through to ./api');

  mode = 'ok';
  mods.get('./syncStorage.js').namespace.enqueueMutation({ id: 'student_subgroups', type: 'subgroups', action: 'save', data: { '11ф': { 'А': 2 } } });
  await q.namespace.flushSyncQueue();
  await waitIdle();
  assert.equal(q.namespace.getSyncQueue().length, 0);
});

test('password policy enforces 8 characters on change and generation', async () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /id="personalPassword"[^>]*minlength="8"/);
  assert.match(html, /id="personalPassword"[^>]*placeholder="Минимум 8 символов"/);

  const rules = new SourceTextModule(readFileSync('supabase/functions/manage-staff/rules.mjs', 'utf8'), {
    context: createContext({ crypto: require('node:crypto').webcrypto }),
  });
  await rules.link(() => {});
  await rules.evaluate();
  assert.equal(rules.namespace.issuePassword().length, 8);

  let updated = null;
  const context = createContext({
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  const auth = new SourceTextModule(readFileSync('js/supabaseAuth.js', 'utf8'), { context });
  await auth.link((name) => {
    if (name === './accountState.js') return new SyntheticModule(['clearCachedOwnerAccess', 'setAccountSession'], function () {
      this.setExport('clearCachedOwnerAccess', () => {});
      this.setExport('setAccountSession', () => {});
    }, { context });
    if (name === './supabaseClient.js') return new SyntheticModule(['getSupabaseClient'], function () {
      this.setExport('getSupabaseClient', () => ({ auth: { updateUser: async (p) => { updated = p.password; return { error: null }; } } }));
    }, { context });
    if (name === './state.js') return new SyntheticModule(['state'], function () { this.setExport('state', { currentUser: null }); }, { context });
    if (name === './accountStorage.js') return new SyntheticModule(['clearAccountStorage'], function () { this.setExport('clearAccountStorage', () => {}); }, { context });
    if (name === './syncStorage.js') return new SyntheticModule(['getSyncQueue'], function () { this.setExport('getSyncQueue', () => []); }, { context });
  });
  await auth.evaluate();
  await assert.rejects(auth.namespace.changeOwnPassword('1234567'), /не менее 8 символов/);
  assert.equal(updated, null);
  await auth.namespace.changeOwnPassword('12345678');
  assert.equal(updated, '12345678');
});
