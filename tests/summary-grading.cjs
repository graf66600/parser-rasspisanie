const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, fixture, entry } = require('./journal-report-fixture.cjs');

test('rounding uses exact 4.60 / 3.60 / 2.60 thresholds without double rounding', async () => {
  const api = await load(fixture());
  assert.equal(api.roundFinalGrade(4.6), 5);
  assert.equal(api.roundFinalGrade(4.596), 4);
  assert.equal(api.roundFinalGrade(4.5), 4);
  assert.equal(api.roundFinalGrade(3.6), 4);
  assert.equal(api.roundFinalGrade(3.59), 3);
  assert.equal(api.roundFinalGrade(2.6), 3);
  assert.equal(api.roundFinalGrade(2.59), 2);
  assert.equal(api.roundFinalGrade(2.0), 2);
  assert.equal(api.roundFinalGrade(null), null);

  // Verify IEEE 754 edge case 23 / 5 = 4.60 and 0.5 * 4.2 + 0.5 * 5 = 4.60.
  assert.equal(api.roundFinalGrade(23 / 5), 5);
  assert.equal(api.roundFinalGrade(0.5 * 4.2 + 0.5 * 5), 5);
});

test('missing strictly more than 50% of conducted pairs marks student as н/а', async () => {
  const api = await load(fixture());
  const makeEntries = (absent, excused, total) => Array.from({ length: total }, (_, i) => {
    const status = i < absent ? 'absent' : i < absent + excused ? 'excused' : 'present';
    return entry({
      id: `l-${i}`,
      date: `2026-10-${String(i + 1).padStart(2, '0')}`,
      attendance: { Студент: { status, grade: status === 'present' ? '5' : '' } },
    });
  });

  // Exactly 50% (5/10) is still attested.
  const exactHalf = api.calculateStudentStats('Студент', makeEntries(3, 2, 10));
  assert.equal(exactHalf.totalAbsences, 5);
  assert.equal(exactHalf.absencePercent, 50);
  assert.equal(exactHalf.isNotAttested, false);
  assert.equal(exactHalf.finalGrade, 5);

  // 60% (6/10, absent + excused) => н/а, raw score preserved.
  const overHalf = api.calculateStudentStats('Студент', makeEntries(4, 2, 10));
  assert.equal(overHalf.totalAbsences, 6);
  assert.equal(overHalf.absencePercent, 60);
  assert.equal(overHalf.isNotAttested, true);
  assert.equal(overHalf.finalGrade, 'н/а');
  assert.equal(overHalf.avgGrade, '5.00');

  // Planned scheduleOnly entries must not affect absence denominator.
  const withPlanned = [
    ...makeEntries(0, 0, 2),
    entry({ id: 'plan-1', scheduleOnly: true, attendance: {} }),
    entry({ id: 'plan-2', scheduleOnly: true, attendance: { Студент: { status: 'absent' } } }),
  ];
  const statsPlanned = api.calculateStudentStats('Студент', withPlanned);
  assert.equal(statsPlanned.conductedCount, 2);
  assert.equal(statsPlanned.totalAbsences, 0);
  assert.equal(statsPlanned.isNotAttested, false);
});

test('attestation entries (exam or curriculum diff credit) count separately with 50% weight', async () => {
  const api = await load(fixture());
  assert.equal(api.isAttestationEntry({ type: 'exam', topic: 'Занятие' }), true);
  assert.equal(
    api.isAttestationEntry({ type: 'practice', topic: 'Практическое занятие. Дифференцированный зачет.' }),
    true
  );
  assert.equal(
    api.isAttestationEntry({ type: 'practice', topic: '**Итоговая аттестация (дифференцированный зачет)**: кейс' }),
    true
  );
  assert.equal(api.isAttestationEntry({ type: 'practice', topic: 'Обычная практика №4' }), false);

  // Current grades avg = (5 + 4 + 4 + 4 + 4) / 5 = 4.20; exam = 5; weighted = 4.60 => final 5.
  const entries = [4, 4, 5, 4, 4].map((grade, i) => entry({
    id: `c-${i}`,
    date: `2026-10-${String(i + 1).padStart(2, '0')}`,
    type: 'practice',
    topic: `Практика ${i + 1}`,
    attendance: { A: { status: 'present', grade: String(grade) } },
  }));
  entries.push(entry({
    id: 'exam-1',
    date: '2026-12-20',
    type: 'practice',
    topic: '**Итоговая аттестация (дифференцированный зачет)**: комплексное задание',
    attendance: { A: { status: 'present', grade: '5' } },
  }));

  const stats = api.calculateStudentStats('A', entries);
  assert.equal(stats.currentAvg, '4.20');
  assert.equal(stats.examAvg, '5.00');
  assert.equal(stats.avgGrade, '4.60');
  assert.equal(stats.finalGrade, 5);

  // Current avg = 4.00, exam = 5 => weighted = 4.50 => final 4 (below 4.60 threshold).
  const lower = [
    entry({ id: 'c1', date: '2026-10-01', type: 'theory', topic: 'Лекция 1', attendance: { A: { grade: '4' } } }),
    entry({ id: 'e1', date: '2026-12-20', type: 'exam', topic: 'Экзамен', attendance: { A: { grade: '5' } } }),
  ];
  const lowerStats = api.calculateStudentStats('A', lower);
  assert.equal(lowerStats.avgGrade, '4.50');
  assert.equal(lowerStats.finalGrade, 4);

  // Exam-only grade => final equals exam grade.
  const examOnly = api.calculateStudentStats('A', [
    entry({ id: 'e2', date: '2026-12-20', type: 'exam', topic: 'Экзамен', attendance: { A: { grade: '5' } } }),
  ]);
  assert.equal(examOnly.currentAvg, null);
  assert.equal(examOnly.examAvg, '5.00');
  assert.equal(examOnly.finalGrade, 5);
});

test('renderSummaryTable shows final SPO metrics, pairs, н/а badge and exam column', async () => {
  const state = fixture();
  state.studentsByGroup = { '11фм': ['Отличник', 'Прогульщик'] };
  state.journalEntries = [
    entry({
      id: 'l1', date: '2026-10-01', lessonNumber: 1, type: 'practice', topic: 'Практика 1',
      attendance: { Отличник: { status: 'present', grade: '5' }, Прогульщик: { status: 'absent' } },
    }),
    entry({
      id: 'l2', date: '2026-10-02', lessonNumber: 2, type: 'practice', topic: 'Практика 2',
      attendance: { Отличник: { status: 'present', grade: '5' }, Прогульщик: { status: 'absent' } },
    }),
    entry({
      id: 'l3', date: '2026-10-03', lessonNumber: 3, type: 'exam', topic: 'Дифференцированный зачет',
      attendance: { Отличник: { status: 'present', grade: '4' }, Прогульщик: { status: 'present', grade: '4' } },
    }),
  ];
  const summary = {};
  const api = await load(state, {
    getElementById: (id) => ({ summaryTableContainer: summary, journalDateInput: { value: '2026-12-21' } })[id],
  });

  api.renderSummaryTable('11фм');
  const html = summary.innerHTML;
  // Отличник: (5.0 + 4.0)/2 = 4.50 => 4; Прогульщик: 2/3 absent (67%) => н/а.
  assert.match(html, /Всего пропусков:<\/span> <b>2 пар<\/b>/);
  assert.match(html, /Ср\. балл группы:<\/span> <b class="text-blue-400">4\.00<\/b>/);
  assert.match(html, /Успеваемость:<\/span> <b class="text-emerald-400">50%<\/b>/);
  assert.match(html, /Качество:<\/span> <b class="text-sky-400">50%<\/b>/);
  assert.match(html, /н\/а:<\/span> <b class="text-rose-400">1<\/b>/);
  assert.match(html, /<th class="header-stat"[^>]*>Атт\.<\/th>/);
  assert.match(html, /avg-score-badge avg-na[^>]*>н\/а<\/span>/);
  assert.match(html, /cell-abs-risk[^>]*>2 \(67%\)<\/td>/);
  assert.match(html, /<td colspan="7" class="foot-legend">/);
});
