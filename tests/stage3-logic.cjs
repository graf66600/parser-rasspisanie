const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, SourceTextModule, SyntheticModule } = require('node:vm');
const { load, fixture, entry } = require('./journal-report-fixture.cjs');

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
  const context = createContext({ navigator: { onLine: true }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  const auth = new SourceTextModule(readFileSync('js/supabaseAuth.js', 'utf8'), { context });
  await auth.link((name) => {
    if (name === './accountState.js') return new SyntheticModule(['clearCachedOwnerAccess', 'setAccountSession'], function () {
      this.setExport('clearCachedOwnerAccess', () => {}); this.setExport('setAccountSession', () => {});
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

test('notificationScheduler uses Moscow time, skips cancelled/invalid/out-of-week lessons and separates subgroups', async () => {
  const storage = new Map();
  const state = {
    currentTeacher: 'Трипольский',
    bells: [{ lessonNumber: 1, startTime: '08:00', endTime: '09:20' }],
    schedule: {
      teacher: 'Трипольский',
      weekStart: '2026-12-21',
      weekEnd: '2026-12-26',
      lessons: [
        { id: 'l1', dayOfWeek: 1, lessonNumber: 1, group: '11ф', subgroup: 2, subject: 'Информатика', classroom: '230' },
        { id: 'l2', dayOfWeek: 1, lessonNumber: 2, group: '11ф', subject: 'Информатика', startTime: 'bad' },
      ],
    },
  };
  const overrides = {};
  const context = createContext({
    Intl, Date,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
  });
  const mods = new Map();
  const resolve = (name) => {
    if (mods.has(name)) return mods.get(name);
    let m;
    if (name === './state.js') m = new SyntheticModule(['state'], function () { this.setExport('state', state); }, { context });
    else if (name === './topicHelper.js') m = new SyntheticModule(['getRecommendedLesson'], function () {
      this.setExport('getRecommendedLesson', () => ({ text: 'Введение', number: undefined }));
    }, { context });
    else if (name === './bellsPresets.js') m = new SyntheticModule(['getScheduleOverrides'], function () {
      this.setExport('getScheduleOverrides', () => overrides);
    }, { context });
    else m = new SourceTextModule(readFileSync('js/' + name.slice(2), 'utf8'), { context });
    mods.set(name, m);
    return m;
  };
  const mod = resolve('./notificationScheduler.js');
  await mod.link(resolve);
  await mod.evaluate();

  // 2026-12-21 04:55Z === 07:55 Europe/Moscow (5 min before 08:00)
  const fired = mod.namespace.findUpcomingNotifications({ enabled: true, leadMinutes: 10, now: new Date('2026-12-21T04:55:00Z') });
  assert.equal(fired.length, 1);
  assert.doesNotMatch(fired[0].body, /#undefined/);
  assert.match(fired[0].body, /Тема: Введение/);
  assert.equal(mod.namespace.findUpcomingNotifications({ enabled: true, leadMinutes: 10, now: new Date('2026-12-21T04:56:00Z') }).length, 0);

  // Out-of-week returns empty
  assert.equal(mod.namespace.findUpcomingNotifications({ enabled: true, leadMinutes: 10, now: new Date('2026-12-28T04:55:00Z') }).length, 0);

  // Subgroup separation in change summary
  const diff = mod.namespace.buildScheduleChangeSummary(
    [{ dayOfWeek: 1, lessonNumber: 1, group: '11ф', subgroup: 1, subject: 'Инф', classroom: '101' }],
    [
      { dayOfWeek: 1, lessonNumber: 1, group: '11ф', subgroup: 1, subject: 'Инф', classroom: '101' },
      { dayOfWeek: 1, lessonNumber: 1, group: '11ф', subgroup: 2, subject: 'Инф', classroom: '102' },
    ]
  );
  assert.equal(diff.length, 1);
  assert.match(diff[0], /2 п\/г/);
});

test('scheduleFreshness resets cache after failed fetch', async () => {
  let calls = 0;
  const context = createContext({});
  const mod = new SourceTextModule(readFileSync('js/scheduleFreshness.js', 'utf8'), { context });
  await mod.link(() => new SyntheticModule(['safeFetchJson', 'PWA_VERSION'], function () {
    this.setExport('PWA_VERSION', 'v94');
    this.setExport('safeFetchJson', async () => (++calls === 1 ? null : { updatedAt: '2026-12-22T10:00:00Z' }));
  }, { context }));
  await mod.evaluate();
  assert.equal(await mod.namespace.loadPublishedScheduleMetadata(), null);
  assert.deepEqual(await mod.namespace.loadPublishedScheduleMetadata(), { updatedAt: '2026-12-22T10:00:00Z' });
  assert.equal(calls, 2);
});

test('summaryGrading validates grade bounds, excludes exam prep and conflicting statuses', async () => {
  const api = await load(fixture());
  assert.equal(api.isAttestationEntry({ type: 'practice', topic: 'Подготовка к экзамену' }), false);
  assert.equal(api.isAttestationEntry({ type: 'practice', topic: 'Консультация к дифференцированному зачёту' }), false);
  assert.equal(api.isAttestationEntry({ type: 'practice', topic: 'Дифференцированный зачёт' }), true);

  const stats = api.calculateStudentStats('A', [
    entry({ id: '1', attendance: { A: { status: 'present', grade: ' 99 ' } } }),
    entry({ id: '2', attendance: { A: { status: 'present', grade: '0' } } }),
    entry({ id: '3', attendance: { A: { status: 'present', grade: ' 4 ' } } }),
    entry({ id: '4', attendance: { A: { status: 'absent', _alternatives: { status: ['present', 'absent'] } } } }),
  ]);
  assert.deepEqual([...stats.grades], [4]);
  assert.equal(stats.conductedCount, 3);
  assert.equal(stats.totalAbsences, 0);
});

test('summary tooltip explains rounding difference for 4.595 and footAbsents only counts displayed students', async () => {
  const state = fixture();
  state.studentsByGroup = { '31фм': ['Видимый1', 'Скрытый2'] };
  state.studentSubgroups = { '31фм': { 'Видимый1': 1, 'Скрытый2': 2 } };
  state.journalEntries = [
    entry({
      id: 'sub1', group: '31фм', subgroup: null, type: 'theory', date: '2026-11-10',
      attendance: { 'Видимый1': { status: 'present', grade: '4' }, 'Скрытый2': { status: 'absent' } },
    }),
  ];
  const summary = {};
  const api = await load(state, {
    getElementById: id => ({
      summaryTableContainer: summary,
      journalGroupSelect: { value: '31фм' },
      journalSubgroupSelect: { value: '1' },
      journalDateInput: { value: '2026-11-15' },
    })[id],
  });
  api.renderSummaryTable('31фм', '1');
  assert.match(summary.innerHTML, /class="cell-foot-abs">0<\/td>/);

  const title = api.buildFinalTitle({
    isNotAttested: false, finalGrade: 4, weightedAvgRaw: 4.595, avgGrade: '4.60', currentAvg: null, examAvg: null,
  });
  assert.match(title, /4\.595/);
});

test('journalSummaryExport protects formulas, uses Russian decimal comma and sanitizes filename', async () => {
  const state = fixture();
  state.studentsByGroup = { '11м/с': ['=cmd|calc'] };
  state.journalEntries = [
    entry({ id: 'e1', group: '11м/с', subgroup: 2, date: '2026-11-10', attendance: { '=cmd|calc': { status: 'present', grade: '4' } } }),
    entry({ id: 'e2', group: '11м/с', subgroup: 2, date: '2026-11-11', attendance: { '=cmd|calc': { status: 'present', grade: '5' } } }),
  ];
  const api = await load(state);
  const csv = api.buildSummaryCsvContent('11м/с', '2');
  assert.match(csv, /'=cmd\|calc/);
  assert.match(csv, /4,50/);
  assert.equal(api.sanitizeFilenameSegment('11м/с'), '11м_с');
  assert.equal(api.csvEscapeCell('a;b"c'), '"a;b""c"');
});

test('lessonProgress counts exam separately and scopes by academic year', async () => {
  const api = await load(fixture());
  const counts = api.countJournalTypes([
    entry({ id: '1', type: 'theory' }),
    entry({ id: '2', type: 'practice' }),
    entry({ id: '3', type: 'exam' }),
  ], null, 'Трипольский');
  assert.deepEqual({ ...counts }, { theory: 1, practice: 1, exam: 1, other: 0 });

  const scoped = api.scopedEntries({
    currentTeacher: 'Трипольский',
    curriculumPrograms: [],
    journalEntries: [
      entry({ id: 'old', date: '2025-10-01' }),
      entry({ id: 'cur', date: '2026-10-01' }),
    ],
  }, '11фм', 'Информатика', '2026-11-09');
  assert.deepEqual(scoped.map(e => e.id), ['cur']);
});

test('studentsImport accepts single-word surnames, 1 cell per XLSX row, Windows-1251 and enforces 5MB limit', async () => {
  const context = createContext({ TextDecoder });
  const mod = new SourceTextModule(readFileSync('js/studentsImport.js', 'utf8'), { context });
  await mod.link(() => {});
  await mod.evaluate();

  assert.deepEqual([...mod.namespace.parseStudentRows([['№', 'ФИО'], ['1', 'Иванов И.И.', 'Доп.'], ['2', 'Петров']])], ['Иванов И.И.', 'Петров']);
  assert.deepEqual([...mod.namespace.parseStudentTextLines('1;Иванов;100\n2\tСидорова')], ['Иванов', 'Сидорова']);
  assert.equal(mod.namespace.isAllowedStudentFile({ name: 'LIST.XLSX', size: 100 }).ok, true);
  assert.equal(mod.namespace.isAllowedStudentFile({ name: 'big.csv', size: 6 * 1024 * 1024 }).ok, false);
  // Windows-1251 bytes for "Иванов"
  const win1251 = new Uint8Array([0xC8, 0xE2, 0xE0, 0xED, 0xEE, 0xE2]);
  assert.equal(mod.namespace.decodeStudentText(win1251), 'Иванов');
});
