import { teacherLoad } from './teachingLoad.js';
import { state } from './state.js';
import { normalizeGroup, normalizeSubgroup, journalReport } from './lessonProgress.js';
import { reportForGroup } from './journalReportView.js';
import { scheduleDate } from './scheduleDates.js';
import { escapeHtml } from './attendanceUtils.js';

export function calculateGroupStats(group, subgroup = '', date = scheduleDate()) {
  return statsFromReport(group, journalReport(state, group, subgroup, date));
}

function statsFromReport(group, report) {
  const { semester, subgroup, program: prog, entries, counts } = report;
  const load = teacherLoad(state.currentTeacher, group, semester);
  const lessons = prog?.lessons || [];
  const theoryTotal = load ? load.theoryHours / 2 : lessons.filter(l => l.type === 'theory').length;
  const multiplier = subgroup === null ? load?.practiceMultiplier || 1 : 1;
  const practiceTotal = load ? load.practiceHours * multiplier / 2 : lessons.filter(l => l.type === 'practice').length;
  const theoryConducted = counts.theory;
  const practiceConducted = counts.practice;
  const totalLessons = theoryTotal + practiceTotal;
  const totalConducted = entries.length;
  const theoryLeft = Math.max(0, theoryTotal - theoryConducted);
  const practiceLeft = Math.max(0, practiceTotal - practiceConducted);
  const scheduled = state.schedule?.lessons?.find(lesson => normalizeGroup(lesson.group) === normalizeGroup(group));
  return { group, subgroup, load, semester, topicsVerified: prog?.topicsVerified,
    programTitle: prog?.title || scheduled?.subject || state.schedule?.subject || 'Учебная дисциплина',
    totalLessons, totalConducted, totalLeft: Math.max(0, totalLessons - totalConducted),
    theoryTotal, practiceTotal, theoryConducted, practiceConducted, theoryLeft, practiceLeft,
    percent: totalLessons ? Math.min(100, Math.round(totalConducted / totalLessons * 100)) : 0,
    breakdownMatchesPlan: theoryConducted <= theoryTotal && practiceConducted <= practiceTotal && counts.other === 0,
    unknown: entries.some(entry => !['theory', 'practice', 'exam'].includes(entry.type)),
  };
}

export function renderJournalStats(group) {
  const container = document.getElementById('journalStatsWidget');
  if (!container) return;

  if (!group) {
    const gSel = document.getElementById('journalGroupSelect');
    group = gSel?.value || '51ф';
  }

  const report = reportForGroup(group);
  const { counts, entries, subgroup, date } = report;
  const subgroups = new Set([
    ...(state.schedule?.lessons || []).filter(l => normalizeGroup(l.group) === normalizeGroup(group)).map(l => normalizeSubgroup(l.subgroup)),
    ...entries.map(e => normalizeSubgroup(e.subgroup)),
  ].filter(Boolean));
  const stats = statsFromReport(group, report);
  const scope = subgroup ? `${subgroup} п/г` : 'Вся группа';
  const examNote = counts.exam ? ` · Экзаменов: ${counts.exam}` : '';
  const other = counts.other ? ` · Другие записи: ${counts.other}` : '';
  const details = [];
  if (!subgroup && subgroups.size) {
    for (const sub of [...subgroups].sort()) {
      const part = calculateGroupStats(group, sub, date);
      const target = part.practiceTotal ? ` из ${part.practiceTotal}` : '';
      details.push(`${escapeHtml(sub)} п/г · Практик: ${part.practiceConducted}${target}`);
    }
    const unassigned = entries.filter(e => !normalizeSubgroup(e.subgroup) && e.type === 'practice').length;
    if (unassigned) details.push(`Без подгруппы · Практик: ${unassigned}`);
  }
  const breakdown = details.length ? `<div class="stats-sub-title">${details.join('<br>')}</div>` : '';
  container.innerHTML = `<div class="stats-card">
    <div class="stats-header">
      <div class="stats-title-box">
        <span class="stats-icon-badge">📊</span>
        <div class="stats-title-text-wrap">
          <h3 class="stats-main-title">${escapeHtml(group)} · ${escapeHtml(scope)} · ${report.semester} семестр</h3>
          <p class="stats-sub-title">${escapeHtml(stats.programTitle)} · ${escapeHtml(state.currentTeacher)}</p>
        </div>
      </div>
    </div>
    <div class="stats-sub-title">Записей: ${entries.length} · Лекций: ${counts.theory} · Практик: ${counts.practice}${examNote}${other}</div>
    ${renderStatsContent(stats)}
    ${breakdown}
  </div>`;
}

function renderStatsContent(stats) {
  const hasPlan = stats.totalLessons > 0;
  const description = stats.load
    ? `Нагрузка за семестр · ${stats.load.teacherHours} акад. ч. на преподавателя`
    : 'План по списку тем';
  const progress = hasPlan ? `
    <div class="stats-progress-box">
      <div class="stats-progress-labels">
        <span class="stats-progress-text">В журнале <b>${stats.totalConducted} из ${stats.totalLessons} пар</b></span>
        <span class="stats-progress-pct">${stats.percent}%</span>
      </div>
      <div class="stats-progress-track">
        <div class="stats-progress-fill" style="width: ${stats.percent}%;"></div>
      </div>
      ${stats.breakdownMatchesPlan ? '' : `<div class="stats-sub-title">До плана по общему числу пар осталось ${stats.totalLeft}</div>`}
      <div class="stats-sub-title">${description}</div>
    </div>` : '';
  const note = stats.unknown ? '<div class="stats-sub-title">В общем числе учтены и записи без определённого типа.</div>' : '';
  return `
    <div class="stats-grid">
      ${renderChip('theory', '📖', 'Лекции', stats.theoryConducted, stats.theoryTotal, stats.theoryLeft)}
      ${renderChip('practice', '💻', 'Практики', stats.practiceConducted, stats.practiceTotal, stats.practiceLeft)}
    </div>
    ${progress}${note}`;

  function renderChip(type, icon, label, count, target, left) {
    const plan = hasPlan ? `<span class="stat-chip-total">из ${target} пар</span>` : '';
    const remaining = target && stats.breakdownMatchesPlan
      ? `<div class="stat-chip-left">Осталось по плану <b>${left}</b></div>` : '';
    return `
      <div class="stat-chip stat-chip-${type}">
        <div class="stat-chip-label"><span>${icon}</span> <b>${label}</b></div>
        <div class="stat-chip-values"><span class="stat-chip-done">${count}</span>${plan}</div>
        ${remaining}
      </div>`;
  }
}
