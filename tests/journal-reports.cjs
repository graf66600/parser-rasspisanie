const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { load, fixture, entry } = require('./journal-report-fixture.cjs');

test('31 FM: widget and grade sheet count the same 15 records and preserve attendance', async () => {
  const state = fixture();
  state.studentsByGroup = { '31фм': ['Студент'] };
  state.journalEntries = Array.from({ length: 15 }, (_, index) => entry({
    id: String(index), group: index % 2 ? '31 FM' : '31фм',
    type: index < 3 ? 'theory' : 'practice',
    teacher: index < 3 ? undefined : 'Трипольский',
    subgroup: index < 3 ? null : (index % 2) + 1,
    date: '2026-10-' + String(index + 1).padStart(2, '0'),
    attendance: { Студент: { status: 'present', grade: '5' } },
  }));
  state.journalEntries.push(entry({ group: '31ф' }), entry({ group: '31фм', teacher: 'Иванова' }));
  const original = JSON.stringify(state.journalEntries);
  const widget = {};
  const summary = {};
  const api = await load(state, { getElementById: id => ({
    journalStatsWidget: widget, summaryTableContainer: summary, journalDateInput: { value: '2026-11-12' },
  })[id] });
  api.renderJournalStats('31 FM');
  api.renderSummaryTable('31фм');
  assert.match(widget.innerHTML, /Записей: 15 · Лекций: 3 · Практик: 12/);
  assert.match(summary.innerHTML, /Занятий:<\/span> <b>15<\/b>/);
  assert.equal((summary.innerHTML.match(/class="cell-mark cell-grade /g) || []).length, 15);
  assert.equal(JSON.stringify(state.journalEntries), original);
});


test('duplicate ID variants combine attendance without double counting or rewriting raw records', async () => {
  const state = fixture();
  const base = entry({ date: '2026-11-09', lessonNumber: 3 });
  state.journalEntries = [
    { ...base, id: 'old-id', attendance: { A: { grade: '5', status: 'present' } } },
    { ...base, id: 'new-id', attendance: { B: { status: 'absent', comment: 'note' } } },
  ];
  const original = JSON.stringify(state.journalEntries);
  const api = await load(state);
  const grouped = api.uniqueEntries(state.journalEntries);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].attendance.A.grade, '5');
  assert.equal(grouped[0].attendance.B.status, 'absent');
  assert.equal(api.calculateStudentStats('A', grouped).grades.length, 1);
  assert.equal(JSON.stringify(api.uniqueEntries([...state.journalEntries].reverse())), JSON.stringify(grouped));
  assert.equal(JSON.stringify(state.journalEntries), original);
});

test('conflicting duplicate marks are visible and excluded from a misleading average', async () => {
  const state = fixture(); const api = await load(state);
  const base = entry({ date: '2026-11-09', lessonNumber: 3 });
  const grouped = api.uniqueEntries([
    { ...base, id: 'a', attendance: { A: { grade: '5' } } },
    { ...base, id: 'b', attendance: { A: { grade: '3' } } },
  ]);
  assert.deepEqual([...grouped[0].attendance.A._alternatives.grade], ['3', '5']);
  assert.match(api.attendanceText(grouped[0].attendance.A), /3 \/ 5/);
  assert.equal(api.calculateStudentStats('A', grouped).avgGrade, null);
});

test('summary uses the same full-name spacing resolver and shows grade alongside absence', async () => {
  const state = fixture(); const api = await load(state);
  const record = { attendance: { ' Иванов  Иван ': { status: 'absent', grade: '3', comment: 'note' } } };
  const stats = api.calculateStudentStats('Иванов Иван', [record]);
  assert.equal(stats.absentCount, 1);
  assert.equal(stats.grades[0], 3);
  assert.equal(api.attendanceText(api.studentAttendance(record, 'Иванов Иван')), 'Н · 3');
});

test('51F legacy entries remain counted in semester cards and summary', async () => {
  const state = fixture();
  state.studentsByGroup = {};
  state.schedule = { lessons: [{ group: '51ф', subject: 'Информатика' }] };
  state.journalEntries = Array.from({ length: 9 }, (_, i) => ({
    id: `legacy-${i}`, group: '51F', date: `2026-10-${String(i + 1).padStart(2, '0')}`,
    lessonNumber: 1, type: i < 7 ? 'theory' : 'practice',
  }));
  const api = await load(state);
  const stats = api.calculateGroupStats('51ф', '', '2026-11-15');
  assert.equal(stats.theoryConducted, 7);
  assert.equal(stats.practiceConducted, 2);
  state.currentTeacher = 'Иванова';
  assert.equal(api.calculateGroupStats('51ф', '', '2026-11-15').totalConducted, 0);
});

const programs = JSON.parse(readFileSync('data/curriculum.json', 'utf8'));
for (const group of [...new Set(programs.flatMap(p => p.groups))]) {
  test(`${group}: summary, journal and semester totals retain recorded lessons`, async () => {
    const state = fixture();
    const program = programs.find(p => p.groups.includes(group));
    state.schedule = { lessons: [{ group, subject: program.title }] };
    state.studentsByGroup = {};
    state.journalEntries = Array.from({ length: 9 }, (_, i) => ({
      id: `${group}-${i}`, group: group.toUpperCase().replace(/Ф/g, 'F').replace(/М/g, 'M'),
      teacher: i % 2 ? 'Трипольский' : undefined,
      date: `2026-10-${String(i + 1).padStart(2, '0')}`, lessonNumber: 1,
      type: i < 7 ? 'theory' : 'practice', subject: program.title,
    }));
    state.journalEntries.push({ ...state.journalEntries[0], id: 'foreign', teacher: 'Иванова' });
    const widget = {}, summary = {};
    const api = await load(state, { getElementById: id => ({ journalStatsWidget: widget,
      summaryTableContainer: summary, journalDateInput: { value: '2026-11-15' } })[id] });
    const before = JSON.stringify(state.journalEntries);
    api.renderSummaryTable(group);
    api.renderJournalStats(group);
    assert.match(widget.innerHTML, /Записей: 9 · Лекций: 7 · Практик: 2/);
    assert.match(summary.innerHTML, /Лекций:<\/span> <b>7<\/b>/);
    assert.match(summary.innerHTML, /Практик:<\/span> <b>2<\/b>/);
    const stats = api.calculateGroupStats(group, '', '2026-11-15');
    assert.equal(stats.theoryConducted, 7);
    assert.equal(stats.practiceConducted, 2);
    assert.equal(JSON.stringify(state.journalEntries), before);
    assert.equal(api.calculateGroupStats(group, '', '2027-02-15').totalConducted, 0);
  });
}

test('unassigned practices remain visible beside separate subgroup progress', async () => {
  const state = fixture();
  state.schedule = { lessons: [{ group: '31фм', subject: 'Информатика', subgroup: 1 },
    { group: '31фм', subject: 'Информатика', subgroup: 2 }] };
  state.journalEntries = [entry({ id: 'unassigned', group: '31фм', subgroup: null }),
    entry({ id: 'first', group: '31фм', subgroup: 1 }),
    entry({ id: 'second', group: '31фм', subgroup: 2 })];
  const widget = {};
  const api = await load(state, { getElementById: id => ({ journalStatsWidget: widget,
    journalDateInput: { value: '2026-11-15' } })[id] });
  api.renderJournalStats('31фм');
  assert.match(widget.innerHTML, /Без подгруппы/);
  for (const subgroup of ['', '1', '2']) {
    assert.equal(api.calculateGroupStats('31фм', subgroup, '2026-11-15').practiceConducted, 1);
  }
});

test('summary lesson headers display day before month', async () => {
  const state = fixture();
  state.studentsByGroup = {};
  state.journalEntries = [entry({ date: '2026-09-08' })];
  const container = {};
  const api = await load(state, { getElementById: id => id === 'summaryTableContainer' ? container : null });
  api.renderSummaryTable('11фм');
  assert.match(container.innerHTML, /class="h-date">08\.09<\/div>/);
  assert.match(container.innerHTML, /08\.09\.2026/);
});

test('11FM reports agree for subgroup 2 and exclude another semester and subgroup', async () => {
  const state = fixture();
  state.schedule = { lessons: [{ group: '11фм', subject: 'Информатика' }] };
  state.studentsByGroup = {};
  state.journalEntries = [
    { id: 'wanted', subgroup: 2, date: '2026-11-09' },
    { id: 'legacy', date: '2026-11-10' },
    { id: 'other-subgroup', subgroup: 1, date: '2026-11-11' },
    { id: 'other-semester', subgroup: 2, date: '2027-02-11' },
  ].map(entry => ({ group: '11фм', teacher: 'Трипольский', subject: 'Информатика',
    lessonNumber: 1, type: 'practice', ...entry }));
  const widget = {}, summary = {};
  const api = await load(state, { getElementById: id => ({ journalStatsWidget: widget,
    summaryTableContainer: summary, journalDateInput: { value: '2026-11-15' } })[id] });
  api.renderJournalStats('11фм');
  api.renderSummaryTable('11фм');
  assert.match(widget.innerHTML, /Записей: 2 · Лекций: 0 · Практик: 2/);
  assert.match(summary.innerHTML, /Лекций:<\/span> <b>0<\/b>/);
  assert.match(summary.innerHTML, /Практик:<\/span> <b>2<\/b>/);
  assert.equal(api.calculateGroupStats('11фм', '2', '2026-11-15').practiceConducted, 2);
});

test('31FM subgroup summary shows its own roster and keeps marks from historical members', async () => {
  const state = fixture();
  state.schedule = { lessons: [{ group: '31фм', subject: 'Информатика' }] };
  state.studentsByGroup = { '31фм': ['Первая Подгруппа', 'Вторая Подгруппа'] };
  state.journalEntries = [
    entry({ id: 'shared', group: '31фм', subgroup: null, type: 'theory',
      attendance: { 'Первая Подгруппа': { grade: '4' }, 'Вторая Подгруппа': { grade: '5' } } }),
    entry({ id: 'second', group: '31фм', lessonNumber: 4,
      attendance: { 'Прежний Учащийся': { grade: '5' } } }),
  ];
  const summary = {};
  const api = await load(state, { getElementById: id => ({ summaryTableContainer: summary,
    journalGroupSelect: { value: '31фм' }, journalSubgroupSelect: { value: '2' },
    journalDateInput: { value: '2026-11-15' } })[id] });
  api.renderSummaryTable('31фм');
  assert.doesNotMatch(summary.innerHTML, /Первая Подгруппа/);
  assert.match(summary.innerHTML, /Вторая Подгруппа/);
  assert.match(summary.innerHTML, /Прежний Учащийся/);
});

test('summary retains past schedule weeks and replaces a scheduled column with saved marks', async () => {
  const state = fixture();
  state.studentsByGroup = { '11фм': ['Учащийся'] };
  state.schedule = { teacher: 'Трипольский', weekStart: '2026-11-09', lessons: [
    { group: '11фм', dayOfWeek: 1, lessonNumber: 3, subgroup: 2 },
  ] };
  const summary = {};
  const api = await load(state, { getElementById: id => ({ summaryTableContainer: summary,
    journalDateInput: { value: '2026-11-18' } })[id] });
  api.rememberScheduleWeek(state.schedule);
  state.schedule = { teacher: 'Трипольский', weekStart: '2026-11-16', lessons: [
    { group: '11фм', dayOfWeek: 2, lessonNumber: 4, subgroup: 2 },
  ] };
  api.renderSummaryTable('11фм');
  assert.equal((summary.innerHTML.match(/ · план/g) || []).length, 2);
  state.journalEntries = [entry({ id: 'saved', date: '2026-11-09', attendance: { 'Учащийся': { grade: '5' } } })];
  api.renderSummaryTable('11фм');
  assert.equal((summary.innerHTML.match(/ · план/g) || []).length, 1);
  assert.match(summary.innerHTML, /grade-5/);
});

test('placeholder subject "Учебная дисциплина" and group curriculum titles remain in summary and stats', async () => {
  const state = fixture();
  state.studentsByGroup = { '11ф': ['Студент 1'], '31фм': ['Студент 2'], '51ф': ['Студент 3'] };
  state.schedule = { teacher: 'Трипольский', subject: 'Информатика', lessons: [{ group: '11ф', subject: 'Информатика', subgroup: 2 }] };
  state.journalEntries = [
    entry({ id: '11f-placeholder', group: '11ф', subgroup: 2, date: '2026-12-03', subject: 'Учебная дисциплина', type: 'other', attendance: { 'Студент 1': { grade: '5' } } }),
    entry({ id: '31fm-placeholder', group: '31фм', subgroup: null, date: '2026-11-15', subject: 'Учебная дисциплина', type: 'other', attendance: { 'Студент 2': { grade: '4' } } }),
    entry({ id: '31fm-curriculum', group: '31фм', subgroup: 1, date: '2026-11-19', subject: 'Информационные технологии в профессиональной деятельности', type: 'practice', attendance: { 'Студент 2': { grade: '5' } } }),
    entry({ id: '51f-curriculum', group: '51ф', subgroup: null, date: '2026-09-14', subject: 'МДК.06.01 Информационное обеспечение профессиональной деятельности', type: 'theory', attendance: { 'Студент 3': { grade: '5' } } }),
    entry({ id: '51f-foreign', group: '51ф', subgroup: null, date: '2026-09-15', subject: 'Химия', type: 'theory', attendance: { 'Студент 3': { grade: '2' } } }),
  ];
  const summary = {};
  const api = await load(state, { getElementById: id => ({ summaryTableContainer: summary,
    journalDateInput: { value: '2026-12-07' } })[id] });

  api.renderSummaryTable('11ф');
  assert.match(summary.innerHTML, /Занятий:<\/span> <b>1<\/b>/);
  assert.match(summary.innerHTML, /grade-5/);

  api.renderSummaryTable('31фм');
  assert.match(summary.innerHTML, /Занятий:<\/span> <b>2<\/b>/);
  assert.match(summary.innerHTML, /grade-4/);
  assert.match(summary.innerHTML, /grade-5/);

  api.renderSummaryTable('51ф');
  assert.match(summary.innerHTML, /Занятий:<\/span> <b>1<\/b>/);
  assert.doesNotMatch(summary.innerHTML, /grade-2/);
});

test('11ф: the progress icon and summary include custom topics and omit planned columns', async () => {
  const state = fixture();
  state.studentsByGroup = {};
  state.schedule = { teacher: 'Трипольский', weekStart: '2026-12-14', lessons: [
    { group: '11ф', subject: 'Информатика', subgroup: '2', dayOfWeek: 1, lessonNumber: 3 },
  ] };
  state.journalEntries = Array.from({ length: 23 }, (_, i) => entry({
    id: String(i), group: '11Ф', date: '2026-11-' + String(i + 1).padStart(2, '0'),
    subgroup: i % 2 ? null : 2, teacher: i % 2 ? undefined : 'Трипольский',
    type: i < 7 ? 'practice' : i % 2 ? 'other' : undefined,
    subject: i % 2 ? 'Учебная дисциплина' : 'Информатика', topic: 'Тема: Информатика',
    attendance: { Студент: { grade: '5' } },
  }));
  state.journalEntries.push(entry({ id: 'foreign', group: '11ф', teacher: 'Иванова' }),
    entry({ id: 'other-subgroup', group: '11ф', subgroup: 1 }),
    entry({ id: 'other-semester', group: '11ф', date: '2027-01-11' }));
  const before = JSON.stringify(state.journalEntries);
  const widget = {}, summary = {};
  const api = await load(state, { getElementById: id => ({
    journalGroupSelect: { value: '11ф' }, journalSubgroupSelect: { value: '2' },
    journalDateInput: { value: '2026-12-13' }, journalStatsWidget: widget, summaryTableContainer: summary,
  })[id] });
  api.renderJournalStats('11ф');
  api.renderSummaryTable('11ф');
  assert.match(widget.innerHTML, /Записей: 23 · Лекций: 0 · Практик: 23/);
  assert.match(widget.innerHTML, /stat-chip-practice[\s\S]*?stat-chip-done">23<\/span>.*?из 27 пар/);
  assert.match(widget.innerHTML, /Осталось по плану <b>4<\/b>/);
  assert.match(summary.innerHTML, /Практик:<\/span> <b>23<\/b>/);
  assert.equal((summary.innerHTML.match(/ · план/g) || []).length, 1);
  assert.equal((summary.innerHTML.match(/grade-5/g) || []).length, 23);
  assert.equal(JSON.stringify(state.journalEntries), before);
});

test('mixed courses keep unknown types and exams in the saved total, and resolve named topics', async () => {
  const state = fixture();
  const api = await load(state);
  const program = api.findProgramForGroup('31фм');
  const topics = [program.lessons[0].text, 'Практическое занятие №3', 'Экзамен', 'Своя тема'];
  state.journalEntries = topics.map((topic, i) => entry({
    group: '31фм', lessonNumber: i + 1, topic, type: 'other', id: String(i),
  }));
  const stats = api.calculateGroupStats('31фм', '2', '2026-12-13');
  assert.equal(stats.totalConducted, 4);
  assert.equal(stats.theoryConducted, 1);
  assert.equal(stats.practiceConducted, 1);
  assert.equal(stats.unknown, true);
  assert.equal(stats.breakdownMatchesPlan, false);
  assert.equal(api.calculateGroupStats('31фм', null, '2026-12-13').practiceTotal, 24);
  assert.equal(stats.practiceTotal, 12);
});
