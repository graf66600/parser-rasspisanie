// Run: node --experimental-vm-modules --test tests/schedule-startup.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { SourceTextModule, SyntheticModule, createContext } = require('node:vm');

async function loadView(file, state, document, stored = [], { now, remote, staticHost = true, fetch: fetchMock, isPending = () => false } = {}) {
  const storage = new Map([['pwa_journal', JSON.stringify(stored)]]);
  const context = createContext({
    console, document, fetch: fetchMock,
    Date: now ? class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
    } : Date,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  });
  const noop = () => {};
  const dependencies = {
    './accountStorage.js': {
      accountCanSync: () => true, accountStorageVersion: () => 0,
      readAccountValue: key => storage.get(key) ?? null,
      writeAccountValue: (key, value) => storage.set(key, value),
      accountHasRecords: () => true,
    },
    './supabaseClient.js': { getSessionHeaders: async () => null },
    './state.js': {
      state, PWA_VERSION: 'test', isStaticHost: staticHost,
      DAY_NAMES: { 1: 'Понедельник', 4: 'Четверг', 5: 'Пятница' },
      formatLocalDate: () => '2026-10-26',
    },
    './topicHelper.js': { getRecommendedLesson: () => null },
    './lessonProgress.js': { isParserTestGroup: () => false, matchesJournalTeacher: (entry, teacher) => entry.teacher === teacher },
    './journalSummaryView.js': { refreshOpenJournalSummary: noop },
    './journalStats.js': { renderJournalStats: noop },
    './journalDraft.js': { getJournalDraft: () => ({ entry: null }), resetJournalDraft: noop },
    './formGuard.js': { markJournalClean: noop, isJournalDirty: () => false },
    './journalAttendance.js': { updateJournalStudents: noop },
    './scheduleCompletionView.js': { renderScheduleCompletion: noop },
    './journalView.js': { autoFillTopicForGroup: noop, loadEntryToForm: noop },
    './journalCard.js': { createHistoryCardElement: noop },
    './bellsPresets.js': {
      getScheduleOverrides: () => ({}),
      setLessonOverride: noop,
      renderBellsPresetSelector: noop,
      initBellsPreset: noop,
    },
    './scheduleOverrideDialog.js': { openScheduleOverrideDialog: noop },
    './notificationToast.js': { showInAppToast: noop },
    './syncQueue.js': { enqueueJournalDeletion: noop, flushSyncQueue: noop },
    './syncStorage.js': { getSyncQueue: () => [], clearJournalTombstone: noop, getJournalTombstones: () => ({}), hasPendingJournalMutation: isPending, markJournalTombstone: noop },
    './supabaseSync.js': {
      fetchRemoteJournal: remote || (async () => null), deleteJournalEntryFromCloud: noop,
    },
  };
  const linked = [];
  const loaded = new Map();
  const module = new SourceTextModule(readFileSync(file, 'utf8'), { context });
  module._linked = linked;
  await module.link(name => {
    if (loaded.has(name)) return loaded.get(name);
    if (['./scheduleDates.js', './scheduleSlots.js', './journalMerge.js', './journalRecovery.js', './attendanceUtils.js'].includes(name)) {
      const dependency = new SourceTextModule(readFileSync('js/' + name.slice(2), 'utf8'), { context });
      loaded.set(name, dependency);
      return dependency;
    }
    const values = dependencies[name];
    assert.ok(values, `Unexpected dependency: ${name}`);
    const sm = new SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    }, { context });
    linked.push(sm);
    loaded.set(name, sm);
    return sm;
  });
  await module.evaluate();
  return { ...module.namespace, storage };
}

for (const root of ['', 'public/']) {
  for (const teacher of ['Трипольский', 'Иванова']) {
    test(`${root}schedule renders lessons for ${teacher}`, async () => {
      const cards = [];
      const container = { innerHTML: '', appendChild: card => cards.push(card) };
      const document = {
        getElementById: id => id === 'scheduleLessonsList' ? container : null,
        createElement: () => ({}), querySelectorAll: () => [],
      };
      const state = {
        currentTeacher: teacher, activeDay: 'all',
        schedule: { lessons: [{ dayOfWeek: 1, lessonNumber: 2,
          subject: 'Информатика', group: '11ф', startTime: '09:30', endTime: '10:50' }] },
      };
      const view = await loadView(`${root}js/scheduleView.js`, state, document);
      view.renderSchedule();
      assert.equal(cards.length, 1);
      assert.match(cards[0].innerHTML, /Информатика/);
      assert.match(cards[0].innerHTML, /open-journal-btn/);
    });

    test(`${root}journal startup completes for ${teacher}`, async () => {
      const state = { currentTeacher: teacher };
      const entry = { id: 'existing', teacher, date: '2026-09-10', type: 'practice' };
      const view = await loadView(`${root}js/journalHistory.js`, state,
        { getElementById: () => null }, [entry]);
      await view.loadJournalHistory();
      assert.equal(state.journalEntries.length, 1);
      assert.equal(state.journalEntries[0].type,
        'practice');
    });
  }
}

test('November 12 and 13 render published Thursday and Friday in Moscow time', async () => {
  const cards = [];
  const list = { set innerHTML(value) { cards.length = 0; this.html = value; },
    appendChild: card => cards.push(card) };
  const title = {};
  const count = {};
  const state = { activeDay: 'today', currentTeacher: 'Трипольский',
    schedule: JSON.parse(readFileSync('tests/fixtures/schedule-20261109.json', 'utf8')) };
  const document = { getElementById: id => ({ scheduleLessonsList: list,
    scheduleDayTitle: title, scheduleTotalLessons: count })[id],
    createElement: () => ({}), querySelectorAll: () => [] };
  const view = await loadView('js/scheduleView.js', state, document, [], { now: '2026-11-11T21:01:00Z' });
  for (const [activeDay, day, date] of [['today', 'Четверг', '12'], ['tomorrow', 'Пятница', '13']]) {
    state.activeDay = activeDay;
    view.renderSchedule();
    assert.equal(title.textContent, day);
    assert.equal(count.textContent, '3 пары');
    assert.equal(cards.length, 3);
    for (const card of cards) assert.match(card.innerHTML, new RegExp('data-date="2026-11-' + date + '"'));
  }
  state.schedule.weekEnd = '2026-11-12';
  view.renderSchedule();
  assert.match(list.html, /Расписание на эту дату не опубликовано/);
  assert.equal(count.textContent, '');
});

test('a journal refresh keeps grades saved while the cloud request was in flight', async () => {
  const state = { currentTeacher: 'Трипольский' };
  const original = { id: '1', attendance: { student: { grade: '3' } } };
  const removed = { id: '2' };
  let finish;
  const remote = () => new Promise(resolve => { finish = resolve; });
  const view = await loadView('js/journalHistory.js', state, { getElementById: () => null },
    [original, removed], { remote });
  const pending = view.loadJournalHistory();
  const updated = { ...original, attendance: { student: { grade: '5' } } };
  view.storage.set('pwa_journal', JSON.stringify([updated]));
  finish([original, removed, { id: '3' }]);
  await pending;
  assert.deepEqual(JSON.parse(view.storage.get('pwa_journal')), [updated, { id: '3' }]);
});

test('a clean cached row accepts an edit from another device', async () => {
  const state = { currentTeacher: 'Трипольский' };
  const original = { id: 'remote-edit', topic: 'old' };
  const updated = { ...original, topic: 'new' };
  const view = await loadView('js/journalHistory.js', state, { getElementById: () => null },
    [original], { remote: async () => [updated] });
  await view.loadJournalHistory();
  assert.deepEqual(JSON.parse(view.storage.get('pwa_journal')), [updated]);
});


test('an empty API result does not hide cloud-only phone records', async () => {
  const state = { currentTeacher: 'Трипольский' };
  const phone = { id: 'phone-only', attendance: { A: { grade: '5', status: 'absent' } } };
  const view = await loadView('js/journalHistory.js', state, { getElementById: () => null }, [], {
    staticHost: false, fetch: async () => ({ ok: true, json: async () => ({ success: true, entries: [] }) }),
    remote: async () => [phone],
  });
  await view.loadJournalHistory();
  assert.deepEqual(JSON.parse(view.storage.get('pwa_journal')), [phone]);
});

test('API, cloud and device-only entries are combined instead of source fallback', async () => {
  const state = { currentTeacher: 'Трипольский' };
  const view = await loadView('js/journalHistory.js', state, { getElementById: () => null }, [{ id: 'local' }], {
    staticHost: false, fetch: async () => ({ ok: true, json: async () => ({ success: true, entries: [{ id: 'api' }] }) }),
    remote: async () => [{ id: 'cloud' }],
  });
  await view.loadJournalHistory();
  assert.deepEqual(JSON.parse(view.storage.get('pwa_journal')).map(x => x.id).sort(), ['api', 'cloud', 'local']);
});

test('a late stale read cannot erase marks after the pending save was acknowledged', async () => {
  let finish;
  let pending = true;
  const state = { currentTeacher: 'Трипольский' };
  const current = { id: 'a', attendance: { A: { grade: '5' } } };
  const stale = { id: 'a', attendance: { A: { grade: '3' } } };
  const view = await loadView('js/journalHistory.js', state, { getElementById: () => null }, [current], {
    isPending: () => pending, remote: () => new Promise(resolve => { finish = resolve; }),
  });
  const loading = view.loadJournalHistory();
  pending = false;
  view.storage.set('pwa_journal_cloud_baseline', JSON.stringify({ a: current }));
  finish([stale]); await loading;
  assert.equal(JSON.parse(view.storage.get('pwa_journal'))[0].attendance.A.grade, '5');
  const conflicts = JSON.parse(view.storage.get('pwa_journal_conflicts'));
  assert.equal(conflicts[0].remote.attendance.A.grade, '3');
});

// Current publication is checked separately from the frozen November 9 regression fixture.
test('December 21 import has all groups, correct Tripolsky slots and identical public data', () => {
  const schedule = JSON.parse(readFileSync('data/schedule.json', 'utf8'));
  const source = JSON.parse(readFileSync('data/schedule-source.json', 'utf8'));
  const all = JSON.parse(readFileSync('data/schedules_all.json', 'utf8'));
  assert.equal(schedule.weekStart, '2026-12-21');
  assert.equal(schedule.weekEnd, '2026-12-26');
  assert.equal(source.groups.length, 26);
  assert.deepEqual(schedule.lessons.map(l => `${l.dayOfWeek}/${l.lessonNumber}/${l.group}/${l.subgroup}`), [
    '1/1/11МС/2', '2/1/11ф/2', '2/2/11фм/2',
    '3/1/11фм/2', '3/2/11ф/2',
  ]);
  assert.ok(schedule.lessons.every(lesson => lesson.subject === 'Информатика' && lesson.classroom === 'ГЛ, ауд. 230'));
  assert.deepEqual(schedule.lessons, all['Трипольский']);
  const lessons = Object.values(all).flat();
  assert.equal(lessons.length, source.lessons);
  assert.deepEqual(
    new Set(lessons.map(l => l.group)),
    new Set(source.groups.filter(g => !['23МС', '33МС', '41МС'].includes(g))),
  );
  assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
  assert.ok(lessons.every(l => l.id.startsWith('photo_20261221_')));
  for (const group of ['31лм', '41лм']) {
    const practice = lessons.filter(l => l.group === group);
    assert.equal(practice.length, 41);
    assert.ok(practice.every(l => l.subject === 'Производственная практика'));
  }
  assert.equal(source.events.length, 23);
  for (const event of source.events) {
    const matching = lessons.filter(l => l.dayOfWeek === Number(event.date.slice(-2)) - 20
      && l.group === event.groups[0] && l.subject === event.subject && l.startTime === event.startTime);
    assert.equal(matching.length, 1);
    assert.equal(matching[0].fixedTime, true);
    assert.equal(matching[0].endTime, '');
  }
  const defense = lessons.find(l => l.group === '32мс' && l.subject === 'Защита курсовых работ');
  assert.equal(defense.startTime, '12:00');
  assert.equal(defense.classroom, 'ауд. 7');
  for (const name of ['schedule.json', 'schedules.json', 'schedules_all.json', 'teachers.json', 'schedule-source.json']) {
    assert.equal(readFileSync(`data/${name}`, 'utf8'), readFileSync(`public/data/${name}`, 'utf8'));
  }
});

test('the schedule shows a published exam start even when the bell schedule differs', async () => {
  const cards = [];
  const container = { innerHTML: '', appendChild: card => cards.push(card) };
  const document = {
    getElementById: id => id === 'scheduleLessonsList' ? container : null,
    createElement: () => ({}), querySelectorAll: () => [],
  };
  const all = JSON.parse(readFileSync('data/schedules_all.json', 'utf8'));
  const exam = all['Конева'].find(lesson => lesson.group === '21мс' && lesson.subject === 'Экзамен ПМ.01');
  const state = {
    activeDay: 'all', schedule: { lessons: [exam] },
    bells: [{ lessonNumber: exam.lessonNumber, startTime: '08:00', endTime: '09:20' }],
  };
  const view = await loadView('js/scheduleView.js', state, document);
  view.renderSchedule();
  assert.match(cards[0].innerHTML, /Начало в 09:00/);
  assert.doesNotMatch(cards[0].innerHTML, /08:00|09:20/);
});

test('schedule calendar keeps Moscow shortcuts distinct from the published week', async () => {
  const buttons = ['today', 'tomorrow', '1', '2', '3', '4', '5', '6'].map(day => ({
    dataset: { day }, time: { removeAttribute() { delete this.dateTime; } },
    querySelector() { return this.time; }, setAttribute(key, value) { this[key] = value; },
  }));
  const period = {};
  const list = { appendChild() {} };
  const document = {
    getElementById: id => ({ scheduleLessonsList: list, scheduleWeekPeriod: period })[id],
    querySelectorAll: selector => selector === '.day-btn' ? buttons : [],
    createElement: () => ({}),
  };
  const state = { activeDay: 'today', schedule: { lessons: [], weekStart: '2026-12-14' } };
  const view = await loadView('js/scheduleView.js', state, document, [], { now: '2026-12-12T21:03:00Z' });
  view.renderSchedule();
  assert.equal(period.textContent, '14–19 декабря 2026');
  assert.deepEqual(buttons.map(b => b.time.textContent), ['13.12', '14.12', '14', '15', '16', '17', '18', '19']);
  assert.match(list.innerHTML, /не опубликовано/);
  state.activeDay = '6';
  state.schedule.weekStart = '2026-12-28';
  view.renderSchedule();
  assert.equal(period.textContent, '28 декабря 2026 – 2 января 2027');
  assert.equal(buttons[7].time.dateTime, '2027-01-02');
  assert.equal(buttons[7]['aria-pressed'], 'true');
  assert.equal(buttons[0]['aria-pressed'], 'false');
  state.schedule = { lessons: [{ id: 'photo_20261130_11ф', dayOfWeek: 1 }] };
  view.renderSchedule();
  assert.equal(period.textContent, '30 ноября – 5 декабря 2026');
  state.schedule = { lessons: [] };
  view.renderSchedule();
  assert.equal(period.textContent, 'Даты недели не указаны');
  assert.equal(buttons[2].time.textContent, '');
  assert.equal(buttons[2].time.dateTime, undefined);
});
