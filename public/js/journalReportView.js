import { state } from './state.js';
import { journalReport, normalizeGroup, normalizeSubgroup, solePracticeSubgroup } from './lessonProgress.js';
import { scheduleDate } from './scheduleDates.js';
import { scheduledReportEntries } from './scheduleArchive.js';
import { normalizeStudentName } from './attendanceUtils.js';
import { getStudentSubgroup } from './studentSubgroups.js';

export function reportForGroup(group, explicitSubgroup) {
  const formGroup = document.getElementById('journalGroupSelect')?.value;
  const selected = explicitSubgroup !== undefined
    ? normalizeSubgroup(explicitSubgroup)
    : (normalizeGroup(formGroup) === normalizeGroup(group)
      ? normalizeSubgroup(document.getElementById('journalSubgroupSelect')?.value) : '');
  const subgroup = solePracticeSubgroup(state, group) || selected || null;
  const date = document.getElementById('journalDateInput')?.value || scheduleDate();
  return journalReport(state, group, subgroup, date);
}

export function summaryForGroup(group, explicitSubgroup) {
  const report = reportForGroup(group, explicitSubgroup);
  const { entries, subgroup, date } = report;
  const planned = scheduledReportEntries(state, group, subgroup, date, entries);
  const columns = [...entries, ...planned]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || Number(a.lessonNumber) - Number(b.lessonNumber));
  return { report, columns, students: getGroupStudents(group, report) };
}

function getGroupStudents(group, { subgroup, entries }) {
  const key = normalizeGroup(group);
  const found = new Set();
  const roster = [...new Set(Object.entries(state.studentsByGroup || {})
    .filter(([name]) => normalizeGroup(name) === key)
    .flatMap(([, students]) => students))];
  const soleSubgroup = solePracticeSubgroup(state, group);
  roster.forEach((student, index) => {
    if (!subgroup || String(getStudentSubgroup(group, student, index, roster.length)) === subgroup) {
      found.add(normalizeStudentName(student));
    }
  });
  entries.forEach((e) => {
    if (subgroup && !soleSubgroup && normalizeSubgroup(e.subgroup) !== subgroup) return;
    const names = Object.keys(e.attendance || {});
    names.forEach(name => {
      const normalized = normalizeStudentName(name);
      const ambiguous = names.filter(value => normalizeStudentName(value) === normalized).length > 1;
      found.add(ambiguous ? name : normalized);
    });
  });
  return Array.from(found);
}
