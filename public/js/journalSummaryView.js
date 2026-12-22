// ==========================================================================
// JOURNAL SUMMARY VIEW: GROUP STATS, SEMESTER GRADES & PRINT
// ==========================================================================
import { state } from './state.js';
import { formatScheduleDate } from './scheduleDates.js';
import { studentAttendance, attendanceText, escapeHtml } from './attendanceUtils.js';
import { summaryForGroup } from './journalReportView.js';
import { lessonType, matchesJournalTeacher, normalizeGroup, uniqueGroupNames } from './lessonProgress.js';
import {
  calculateStudentStats,
  calculateGroupSummaryStats,
  getFinalGradeClass,
  isAttestationEntry,
  roundFinalGrade,
} from './summaryGrading.js';
import { exportSummaryToCsv } from './journalSummaryExport.js';

export { calculateStudentStats, exportSummaryToCsv };

const shortTypes = { theory: 'Л', practice: 'П', exam: 'Экз.' };

export function buildFinalTitle(stats) {
  if (stats.isNotAttested) {
    const scoreNote = stats.avgGrade ? ` Расчётный балл: ${stats.avgGrade}.` : '';
    return `Не аттестован: пропущено ${stats.totalAbsences} из ${stats.conductedCount} пар (${stats.absencePercent}%, >50%).${scoreNote}`;
  }
  if (stats.finalGrade === null) return 'Нет оценок';
  let diffNote = '';
  if (stats.weightedAvgRaw !== null && stats.avgGrade !== null) {
    const displayGrade = roundFinalGrade(Number(stats.avgGrade));
    if (displayGrade !== stats.finalGrade) {
      diffNote = ` (точный балл ${stats.weightedAvgRaw.toFixed(3)} до округления до ${stats.avgGrade})`;
    }
  }
  if (stats.currentAvg && stats.examAvg) {
    return `Итоговая оценка: ${stats.finalGrade} (тек. ${stats.currentAvg} × 50% + атт. ${stats.examAvg} × 50% = ${stats.avgGrade})${diffNote}`;
  }
  return `Итоговая оценка: ${stats.finalGrade} (балл: ${stats.avgGrade})${diffNote}`;
}

export function renderSummaryTable(group, explicitSubgroup) {
  const container = document.getElementById('summaryTableContainer');
  if (!container) return;

  const subSelectVal = explicitSubgroup !== undefined
    ? explicitSubgroup
    : document.getElementById('summarySubgroupSelect')?.value;
  const resolvedSubArg = subSelectVal !== undefined ? subSelectVal : undefined;
  const { report, columns: entries, students } = summaryForGroup(group, resolvedSubArg);
  const { program } = report;

  const subEl = document.querySelector?.('.summary-header-sub');
  if (subEl) {
    const scheduledSubj = state.schedule?.lessons?.find(l => normalizeGroup(l.group) === normalizeGroup(group))?.subject;
    const scope = report.subgroup ? `${report.subgroup} п/г` : 'Вся группа';
    const subjTitle = program?.title || scheduledSubj || state.schedule?.subject || 'Учебная дисциплина';
    subEl.textContent = `${state.currentTeacher || 'Все преподаватели'} • ${subjTitle} • ${scope} • ${report.semester} семестр`;
  }

  if (entries.length === 0) {
    container.innerHTML = `
      <div class="summary-empty-state">
        <p class="text-sm font-semibold text-slate-300">В группе ${escapeHtml(group)} пока нет занятий за выбранный семестр</p>
      </div>`;
    return;
  }

  const hasAttestation = entries.some((e) => !e.scheduleOnly && isAttestationEntry(e, program));
  const studentStats = students.map((student) => ({
    student,
    stats: calculateStudentStats(student, entries, program),
  }));
  const groupSummary = calculateGroupSummaryStats(studentStats.map((item) => item.stats));

  const rowsHtml = studentStats.map(({ student, stats }, idx) => {
    const cellsHtml = entries.map((entry) => {
      const att = studentAttendance(entry, student);
      if (!att) return `<td class="cell-mark cell-empty">—</td>`;
      const conflicts = att._alternatives && Object.keys(att._alternatives).length;
      const gradeCls = att.grade && ['2', '3', '4', '5'].includes(String(att.grade)) ? `grade-${att.grade}` : '';
      const cls = conflicts ? 'cell-conflict' : att.status === 'absent' ? 'cell-absent'
        : att.status === 'excused' ? 'cell-excused' : att.grade ? `cell-grade ${gradeCls}`.trim() : 'cell-present';
      return `<td class="cell-mark ${cls}" title="${escapeHtml(student)}: ${escapeHtml(att.comment || attendanceText(att))}">${escapeHtml(attendanceText(att))}${conflicts ? '<small>разные записи</small>' : ''}</td>`;
    }).join('');

    const absTotalText = stats.totalAbsences > 0 ? `${stats.totalAbsences} (${stats.absencePercent}%)` : '0';
    const absTotalTitle = `${stats.totalAbsences} пар (${stats.totalAbsences * 2} ак. ч.) из ${stats.conductedCount} проведённых (${stats.absencePercent}%)${stats.isNotAttested ? ' — превышен порог 50% (н/а)' : ''}`;
    const examCell = hasAttestation ? `<td class="cell-exam-grade">${stats.examGrades.join(', ') || '—'}</td>` : '';
    const avgTitle = stats.currentAvg && stats.examAvg
      ? `Текущий: ${stats.currentAvg} (50%) + Аттестация: ${stats.examAvg} (50%) = ${stats.avgGrade}`
      : stats.avgGrade ? `Средний балл: ${stats.avgGrade}` : 'Нет оценок';
    const finalBadge = stats.finalGrade !== null
      ? `<span class="avg-score-badge ${getFinalGradeClass(stats.finalGrade)}" title="${escapeHtml(buildFinalTitle(stats))}">${stats.finalGrade}</span>`
      : `<span class="text-slate-500">—</span>`;

    return `
      <tr>
        <td class="cell-num">${idx + 1}</td>
        <td class="cell-name" title="${escapeHtml(student)}">${escapeHtml(student)}</td>
        ${cellsHtml}
        <td class="cell-stat text-rose-400 font-bold" title="${stats.absentCount} пар (${stats.absentCount * 2} ак. ч.)">${stats.absentCount || '0'}</td>
        <td class="cell-stat text-amber-400 font-medium" title="${stats.excusedCount} пар (${stats.excusedCount * 2} ак. ч.)">${stats.excusedCount || '0'}</td>
        <td class="cell-stat ${stats.isNotAttested ? 'cell-abs-risk' : 'text-slate-300'}" title="${escapeHtml(absTotalTitle)}">${absTotalText}</td>
        <td class="cell-grades-list">${stats.currentGrades.join(', ') || '—'}</td>
        ${examCell}
        <td class="cell-score-avg" title="${escapeHtml(avgTitle)}">${stats.avgGrade || '—'}</td>
        <td class="cell-avg">${finalBadge}</td>
      </tr>`;
  }).join('');

  const { counts } = report;
  const scheduledCount = entries.length - report.entries.length;
  const dateHeaders = entries.map((e, idx) => {
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || ''));
    const d = validDate ? escapeHtml(formatScheduleDate(e.date, false)) : `Урок ${idx + 1}`;
    const fullDate = validDate ? escapeHtml(formatScheduleDate(e.date)) : 'дата не указана';
    const type = lessonType(e, program);
    const typeShort = shortTypes[type] || '—';
    const subgLbl = e.subgroup ? ` (${escapeHtml(e.subgroup)})` : '';
    const attTag = !e.scheduleOnly && isAttestationEntry(e, program) && type !== 'exam' ? ' · Атт.' : '';
    return `<th class="header-lesson" title="Пара №${idx + 1}${e.subgroup ? ` (подгр. ${escapeHtml(e.subgroup)})` : ''} (${fullDate}): ${escapeHtml(e.topic || 'Без темы')}">
      <div class="h-date">${d}</div>
      <div class="h-type">${typeShort}${subgLbl}${attTag}${e.scheduleOnly ? ' · план' : ''}</div>
    </th>`;
  }).join('');

  // Подсчёт отсутствующих только по отображаемым студентам текущей выборки
  const footAbsents = entries.map((e) => {
    let abs = 0;
    students.forEach((student) => {
      const a = studentAttendance(e, student);
      if (a && !a._alternatives?.status && (a.status === 'absent' || a.status === 'excused')) abs++;
    });
    return `<td class="cell-foot-abs">${e.scheduleOnly ? '—' : abs}</td>`;
  }).join('');

  const summaryColsCount = hasAttestation ? 7 : 6;
  const examHeader = hasAttestation
    ? `<th class="header-stat" title="Оценка за экзамен / дифференцированный зачёт (вес 50%)">Атт.</th>` : '';

  container.innerHTML = `
    <div class="summary-meta-bar">
      <div class="meta-item"><span>Занятий:</span> <b>${report.entries.length}</b></div>
      ${scheduledCount ? `<div class="meta-item"><span>По расписанию без отметок:</span> <b>${scheduledCount}</b></div>` : ''}
      <div class="meta-item"><span>Лекций:</span> <b>${counts.theory}</b></div>
      <div class="meta-item"><span>Практик:</span> <b>${counts.practice}</b></div>
      ${counts.exam ? `<div class="meta-item"><span>Экзаменов:</span> <b>${counts.exam}</b></div>` : ''}
      ${counts.other ? `<div class="meta-item"><span>Другие записи:</span> <b>${counts.other}</b></div>` : ''}
      <div class="meta-item"><span>Студентов:</span> <b>${students.length}</b></div>
      <div class="meta-item"><span>Всего пропусков:</span> <b>${groupSummary.totalAbsences} пар</b></div>
      <div class="meta-item"><span>Ср. балл группы:</span> <b class="text-blue-400">${groupSummary.groupAvg}</b></div>
      ${groupSummary.passRate !== null ? `<div class="meta-item"><span>Успеваемость:</span> <b class="text-emerald-400">${groupSummary.passRate}%</b></div>` : ''}
      ${groupSummary.qualityRate !== null ? `<div class="meta-item"><span>Качество:</span> <b class="text-sky-400">${groupSummary.qualityRate}%</b></div>` : ''}
      ${groupSummary.notAttestedCount > 0 ? `<div class="meta-item"><span>н/а:</span> <b class="text-rose-400">${groupSummary.notAttestedCount}</b></div>` : ''}
    </div>
    <div class="summary-rule-hint">
      Пороги: 5 (≥4.60) · 4 (≥3.60) · 3 (≥2.60) · н/а (&gt;50% пропусков)${hasAttestation ? ' · Аттестация: 50% / 50%' : ''}
    </div>
    <div class="summary-table-scroll">
      <table class="summary-table" id="summaryPrintTable">
        <thead>
          <tr>
            <th class="header-num">№</th>
            <th class="header-name">Студент</th>
            ${dateHeaders}
            <th class="header-stat" title="Пропуски неуважительные (в парах; 1 пара = 2 ак. ч.)">Н</th>
            <th class="header-stat" title="Пропуски по уважительной причине (в парах; 1 пара = 2 ак. ч.)">У</th>
            <th class="header-stat" title="Всего пропусков в парах и % от проведённых занятий">Проп.</th>
            <th class="header-grades">Оценки</th>
            ${examHeader}
            <th class="header-stat" title="Расчётный средний / средневзвешенный балл">Ср. балл</th>
            <th class="header-avg" title="Итоговая семестровая оценка (4.60 / 3.60 / 2.60, н/а при >50% пропусков)">Итог</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="2" class="foot-title">Итого отсутствовало:</td>
            ${footAbsents}
            <td colspan="${summaryColsCount}" class="foot-legend">Ср. балл: <b>${groupSummary.groupAvg}</b>${groupSummary.passRate !== null ? ` · Усп.: <b>${groupSummary.passRate}%</b> · Кач.: <b>${groupSummary.qualityRate}%</b>` : ''}</td>
          </tr>
        </tfoot>
      </table>
    </div>`;
}

export function openJournalSummary(group) {
  const modal = document.getElementById('journalSummaryModal');
  if (!modal) return;
  const currentTeacher = state.currentTeacher || '';
  const sel = document.getElementById('summaryGroupSelect');
  if (sel) {
    const groups = new Set();
    (state.schedule?.lessons || []).forEach((l) => { if (l.group && l.group !== '—') groups.add(l.group); });
    (state.journalEntries || []).forEach((e) => {
      if ((!currentTeacher || matchesJournalTeacher(e, currentTeacher)) && e.group) groups.add(e.group);
    });
    Object.keys(state.studentsByGroup || {}).forEach((g) => groups.add(g));
    sel.innerHTML = '';
    const unique = uniqueGroupNames(groups);
    Array.from(unique.values()).sort().forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g;
      opt.textContent = `Группа ${g}`;
      sel.appendChild(opt);
    });
    const selectedGroup = unique.get(normalizeGroup(group));
    if (selectedGroup) sel.value = selectedGroup;
  }
  const subSel = document.getElementById('summarySubgroupSelect');
  const formSub = document.getElementById('journalSubgroupSelect')?.value || 'all';
  if (subSel) subSel.value = formSub;

  renderSummaryTable(sel?.value || group || '51ф', subSel?.value);
  modal.classList.remove('hidden');
}

export function refreshOpenJournalSummary() {
  const modal = document.getElementById('journalSummaryModal');
  const group = document.getElementById('summaryGroupSelect')?.value;
  const sub = document.getElementById('summarySubgroupSelect')?.value;
  if (modal && !modal.classList.contains('hidden') && group) renderSummaryTable(group, sub);
}

export const closeJournalSummary = () => document.getElementById('journalSummaryModal')?.classList.add('hidden');
export const printSummarySheet = () => window.print();

export function setupSummaryListeners() {
  const groupSel = document.getElementById('summaryGroupSelect');
  const subSel = document.getElementById('summarySubgroupSelect');
  groupSel?.addEventListener('change', () => renderSummaryTable(groupSel.value, subSel?.value));
  subSel?.addEventListener('change', () => renderSummaryTable(groupSel?.value || '51ф', subSel.value));
  document.getElementById('closeSummaryModalBtn')?.addEventListener('click', closeJournalSummary);
  document.getElementById('printSummaryBtn')?.addEventListener('click', printSummarySheet);
  document.getElementById('exportCsvSummaryBtn')?.addEventListener('click', () => {
    exportSummaryToCsv(groupSel?.value || 'group', subSel?.value);
  });
}
