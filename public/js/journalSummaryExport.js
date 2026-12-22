// Safe RFC 4180 CSV export with formula-injection protection & Russian Excel formatting
import { formatScheduleDate, scheduleDate } from './scheduleDates.js';
import { studentAttendance, attendanceText } from './attendanceUtils.js';
import { summaryForGroup } from './journalReportView.js';
import { lessonType } from './lessonProgress.js';
import { calculateStudentStats, isAttestationEntry } from './summaryGrading.js';
import { showInAppToast } from './notificationToast.js';

const shortTypes = { theory: 'Л', practice: 'П', exam: 'Экз.' };

export function sanitizeCsvFormula(value) {
  const s = String(value ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function csvEscapeCell(value, protectFormula = true) {
  const raw = protectFormula ? sanitizeCsvFormula(value) : String(value ?? '');
  const escaped = raw.replace(/"/g, '""');
  return /[;"\r\n]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function sanitizeFilenameSegment(name) {
  return String(name || 'group').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'group';
}

export function buildSummaryCsvContent(group, explicitSubgroup) {
  const { report, columns: entries, students } = summaryForGroup(group, explicitSubgroup);
  const { program } = report;
  if (!entries.length || !students.length) return null;

  const hasAttestation = entries.some((e) => !e.scheduleOnly && isAttestationEntry(e, program));
  const header = ['№', 'ФИО Студента'];
  entries.forEach((e, idx) => {
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || ''));
    const dateLabel = validDate ? formatScheduleDate(e.date) : `Урок_${idx + 1}`;
    const type = lessonType(e, program);
    const subTag = e.subgroup ? ` ${e.subgroup}п/г` : '';
    const attTag = !e.scheduleOnly && isAttestationEntry(e, program) && type !== 'exam' ? ', Атт.' : '';
    const planTag = e.scheduleOnly ? ', план' : '';
    header.push(`${dateLabel} (${shortTypes[type] || '—'}${subTag}${attTag}${planTag})`);
  });
  header.push('Пропусков Н (пар)', 'Уважительных У (пар)', 'Всего пропусков (пар)', 'Пропуски (%)', 'Текущие оценки');
  if (hasAttestation) header.push('Аттестация (50%)');
  header.push('Расчётный балл', 'Итоговая оценка');

  const csvRows = [header.map((h) => csvEscapeCell(h, false)).join(';')];
  students.forEach((student, idx) => {
    const stats = calculateStudentStats(student, entries, program);
    const row = [String(idx + 1), csvEscapeCell(student, true)];
    entries.forEach((e) => {
      const att = studentAttendance(e, student);
      row.push(att ? csvEscapeCell(attendanceText(att), true) : '');
    });
    row.push(
      String(stats.absentCount),
      String(stats.excusedCount),
      String(stats.totalAbsences),
      csvEscapeCell(`${stats.absencePercent}%`, false),
      csvEscapeCell(stats.currentGrades.join(', '), false)
    );
    if (hasAttestation) row.push(csvEscapeCell(stats.examGrades.join(', '), false));
    row.push(
      stats.avgGrade ? csvEscapeCell(stats.avgGrade.replace('.', ','), false) : '',
      stats.finalGrade !== null ? csvEscapeCell(stats.finalGrade, false) : ''
    );
    csvRows.push(row.join(';'));
  });
  return '\uFEFF' + csvRows.join('\r\n');
}

export function exportSummaryToCsv(group, explicitSubgroup) {
  const csvContent = buildSummaryCsvContent(group, explicitSubgroup);
  if (!csvContent) { showInAppToast({ title: 'Ведомость', body: 'Нет данных для выгрузки', icon: '⚠️', duration: 4000 }); return; }
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeGroup = sanitizeFilenameSegment(group);
  link.setAttribute('href', url);
  link.setAttribute('download', `Vedomost_${safeGroup}_${scheduleDate()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
