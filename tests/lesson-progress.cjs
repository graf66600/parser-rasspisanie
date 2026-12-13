const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { load, fixture, entry } = require('./journal-report-fixture.cjs');

test('11фм: confirmed 8, then 9; older wrong numbers, other teachers and subgroups do not inflate it', async () => {
  const state = fixture();
  state.journalEntries = [entry({ courseLessonNumber: 12 }), entry({ teacher: 'Иванова', courseLessonNumber: 30 }),
    entry({ subgroup: 1, courseLessonNumber: 20 }), entry({ type: 'theory', courseLessonNumber: 11 })];
  const api = await load(state);
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-11-09').number, 8);
  assert.equal(api.getRecommendedLesson('11фм', 4, '2026-11-13').number, 9);
  state.journalEntries.push(entry({ date: '2026-11-09', courseLessonNumber: 8, topic: 'Сохранённая тема' }));
  assert.equal(api.getRecommendedLesson('11фм', 4, '2026-11-13').number, 9);
});

test('checkpoint continues next week, without adding historical entries twice', async () => {
  const state = fixture(); const api = await load(state);
  state.schedule.weekStart = '2026-11-16'; state.schedule.weekEnd = '2026-11-21';
  state.journalEntries = [entry({ date: '2026-11-13', lessonNumber: 4, courseLessonNumber: 9 })];
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-11-16').number, 10);
});

test('wrong subject, unknown group, outdated timetable and ambiguous type do not invent recommendations', async () => {
  const state = fixture(); const api = await load(state);
  assert.equal(api.findProgramForGroup('1ф'), null);
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-11-09', { subject: 'Химия' }), null);
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-10-12'), null);
  state.currentTeacher = 'Иванова';
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-11-09'), null);
});

test('end of assigned annual plan never wraps to topic 1', async () => {
  const state = fixture(); const api = await load(state);
  state.journalEntries = [entry({ date: '2026-11-10', courseLessonNumber: 52 })];
  const rec = api.getRecommendedLesson('11фм', 4, '2026-11-13');
  assert.equal(rec.number, 53); assert.equal(rec.completed, true); assert.equal(rec.text, '');
});

test('saved topic is preserved only for its own teacher, subgroup and subject', async () => {
  const state = fixture(); const api = await load(state);
  state.journalEntries = [entry({ date: '2026-11-09', teacher: 'Иванова', topic: 'Чужая тема' }),
    entry({ date: '2026-11-09', subject: 'Химия', topic: 'Химия' }),
    entry({ date: '2026-11-09', topic: 'Моя тема', courseLessonNumber: 8 })];
  assert.equal(api.getRecommendedLesson('11фм', 3, '2026-11-09').text, 'Моя тема');
});

test('workload photos reconcile to 852 teacher hours; subgroup multipliers are not student pairs', async () => {
  const state = fixture(); const api = await load(state);
  assert.equal(api.teachingLoads.reduce((sum, row) => sum + row.teacherHours, 0), 852);
  assert.equal(api.teacherLoad('Трипольский', '31фм', 1).practiceHours / 2, 12);
  assert.equal(api.teacherLoad('Трипольский', '51ф', 1).practiceHours / 2, 8);
  assert.equal(api.teacherLoad('Трипольский', '11фм', 1).practiceHours / 2, 27);
  assert.equal(api.teacherLoad('Трипольский', '21ф', 1).teacherHours, 0);
  assert.equal(api.teacherLoad('Иванова', '11фм', 1), null);
});

test('stats separate semesters, teachers, subgroups, subjects, duplicates and lecture types', async () => {
  const state = fixture(); const api = await load(state);
  state.journalEntries = [entry({}), entry({}), entry({ subgroup: 1 }), entry({ teacher: 'Иванова' }),
    entry({ teacher: undefined }), entry({ subject: 'Химия' }), entry({ date: '2027-02-01' }), entry({ type: 'theory', lessonNumber: 4 })];
  const stats = api.calculateGroupStats('11фм', '2', '2026-11-09');
  // The legacy record without a teacher is also included by the grade sheet.
  assert.equal(stats.practiceConducted, 2); assert.equal(stats.theoryConducted, 1);
  assert.equal(stats.practiceTotal, 27); assert.equal(stats.theoryTotal, 0);
});

test('statistics widget renders independent subgroup cards', async () => {
  const state = fixture(); const container = { innerHTML: '' };
  const api = await load(state, { getElementById: id => id === 'journalStatsWidget' ? container
    : id === 'journalDateInput' ? { value: '2026-11-09' } : null });
  api.renderJournalStats('31фм');
  assert.match(container.innerHTML, /1 п\/г/); assert.match(container.innerHTML, /2 п\/г/);
  assert.match(container.innerHTML, /54 акад/);
});

test('cancelled and substituted lessons do not advance a course stream', async () => {
  const state = fixture(); const api = await load(state);
  state.scheduleOverrides = { '31фм_1_1_2': { type: 'cancelled', updatedAt: '2026-11-09T08:00:00Z' } };
  assert.equal(api.scheduleOnDate(state, '2026-11-09').some(l => l.group === '31фм' && l.lessonNumber === 1), false);
  state.scheduleOverrides['31фм_1_1_2'] = { type: 'replaced', teacher: 'Иванова', updatedAt: '2026-11-09T08:00:00Z' };
  assert.equal(api.recommendLesson(state, '31фм', 1, '2026-11-09', { subject: 'Информатика', subgroup: 2 }), null);
});

test('41ф mapping follows the teacher correction, without partial matches to 41фм', async () => {
  const api = await load(fixture());
  assert.equal(api.findProgramForGroup('41ф').id, 4);
  assert.equal(api.findProgramForGroup('41фм'), null);
});

test('31фм source document has 3 lectures and 12 practices, with assessment inside practice 12', async () => {
  const api = await load(fixture());
  const program = api.findProgramForGroup('31фм');
  const theory = program.lessons.filter(l => l.type === 'theory');
  const practice = program.lessons.filter(l => l.type === 'practice');
  assert.equal(theory.length, 3); assert.equal(practice.length, 12);
  assert.equal(theory.reduce((sum, l) => sum + l.hours, 0), 6);
  assert.equal(practice.reduce((sum, l) => sum + l.hours, 0), 24);
  assert.deepEqual(practice.map(l => l.number), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.match(practice[11].text, /Дифференцированный зачет/);
  assert.match(practice[7].text, /ГРЛС/);
  assert.equal(program.topicsVerified, true);
});

const testWeek = lessons => ({ teacher: 'Трипольский', weekStart: '2026-12-14', lessons });
const testSlot = (changes = {}) => ({
  group: '11ф', lessonNumber: 3, dayOfWeek: 1, subgroup: 2, subject: 'Информатика',
  startTime: '11:00', endTime: '12:20', ...changes,
});
const at = time => new Date('2026-12-14T' + time + ':00+03:00');

test('calendar waits for the Moscow end time and updates after saving and deleting', async () => {
  const state = fixture();
  const { scheduleCompletion } = await load(state);
  state.schedule = testWeek([testSlot(), testSlot(), testSlot({ dayOfWeek: 2 })]);
  const check = time => scheduleCompletion(state, [], {}, at(time));
  assert.equal(check('12:19').days.get('2026-12-14').status, 'pending');
  const result = check('12:20');
  assert.equal(result.days.get('2026-12-14').status, 'missing');
  assert.equal(result.days.get('2026-12-15').status, 'pending');
  assert.equal(result.days.has('2026-12-16'), false);
  assert.equal(result.missing.length, 1);
  assert.equal(result.missing[0].subgroup, '2');
  state.journalEntries = [entry({ group: '11 F', date: '2026-12-14', teacher: undefined, subgroup: null })];
  assert.equal(check('12:20').days.get('2026-12-14').status, 'saved');
  assert.equal(check('12:20').missing.length, 0);
  state.journalEntries = [];
  assert.equal(check('12:20').missing.length, 1);
  state.isGuestMode = true;
  assert.equal(check('12:20').days.size, 0);
  assert.equal(check('12:20').missing.length, 0);
});

test('first-year legacy entries count only for the teacher’s second subgroup and never rewrite marks', async () => {
  const state = fixture();
  const api = await load(state);
  for (const group of ['11ф', '11фм', '11м/с']) {
    state.schedule = testWeek([testSlot({ group, subgroup: null }), testSlot({ group, subgroup: 1 })]);
    const old = entry({ group, date: '2026-12-14', subgroup: null, attendance: { A: { grade: '5' } } });
    state.journalEntries = [old, { ...old, subgroup: 2 }, { ...old, teacher: 'Иванова', subgroup: 1 },
      { ...old, subgroup: 1, scheduleOnly: true }, { ...old, subgroup: 1, lessonNumber: 4 }];
    const before = JSON.stringify(state.journalEntries);
    const result = api.scheduleCompletion(state, [], {}, at('13:00'));
    assert.equal(result.days.get(old.date).saved, 1);
    assert.equal(result.missing.length, 1);
    assert.equal(result.missing[0].subgroup, '1');
    assert.equal(api.journalReport(state, group, '2', old.date).entries.length, 1);
    assert.equal(JSON.stringify(state.journalEntries), before);
  }
});

test('archived weeks, cancelled lessons, replacements and room changes stay date-specific', async () => {
  const state = fixture();
  const api = await load(state);
  const lesson = testSlot();
  state.schedule = testWeek([lesson]);
  const archive = ['2026-12-07', '2026-08-31', '2025-12-08'].map(weekStart => ({ ...testWeek([lesson]), weekStart }));
  archive.push({ ...testWeek([lesson]), teacher: 'Иванова', weekStart: '2026-11-30' });
  const key = api.overrideKey(lesson, '2026-12-14', state.currentTeacher, state.schedule);
  const check = override => api.scheduleCompletion(state, archive, { [key]: override }, at('13:00'));
  for (const override of [{ type: 'cancelled' }, { type: 'replaced', teacher: 'Иванова' }]) {
    assert.equal(check(override).days.size, 0);
    assert.deepEqual(Array.from(check(override).missing, slot => slot.date), ['2026-12-07']);
  }
  assert.deepEqual(Array.from(check({ type: 'moved' }).missing, slot => slot.date), ['2026-12-14', '2026-12-07']);
  api.rememberScheduleWeek(archive[0]);
  assert.equal(api.findDatedLesson(state, '11Ф', 3, '2026-12-07', 2).subject, 'Информатика');
});

test('shortened bells, fixed times and exams without a known end', async () => {
  const state = fixture();
  const api = await load(state);
  state.bells = [{ lessonNumber: 3, endTime: '10:50' }];
  state.schedule = testWeek([testSlot(), testSlot({ lessonNumber: 4, fixedTime: true, endTime: '' }),
    testSlot({ lessonNumber: 5, fixedTime: true, endTime: '15:00' })]);
  const check = now => api.scheduleCompletion(state, [], {}, now);
  assert.equal(check(at('10:50')).missing.length, 1);
  assert.equal(check(at('15:00')).missing.length, 2);
  assert.equal(check(new Date('2026-12-14T21:01:00Z')).missing.length, 3);
  state.schedule = { lessons: [testSlot()] };
  assert.equal(check(at('13:00')).missing.length, 0);
});
