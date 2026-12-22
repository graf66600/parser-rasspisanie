import {
  matchesJournalTeacher, normalizeGroup, normalizeTeacher,
  isParserTestGroup, effectiveSubgroup, lessonType, findProgram,
} from './lessonProgress.js';
import { scheduleDate, scheduleWeek, shiftScheduleDate } from './scheduleDates.js';
import { isExcludedLesson, lessonSlot, overrideKey } from './scheduleSlots.js';
import { semesterForDate } from './teachingLoad.js';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function slotId(date, lesson) {
  return [date, normalizeGroup(lesson.group), Number(lesson.lessonNumber)].join('|');
}

function recordedLessons(state) {
  const records = new Map();
  for (const entry of state.journalEntries || []) {
    if (entry.scheduleOnly || !matchesJournalTeacher(entry, state.currentTeacher)) continue;
    const key = slotId(entry.date, entry);
    if (!records.has(key)) records.set(key, []);
    records.get(key).push(entry);
  }
  return records;
}

// Use the same lesson identity as the editor, including older whole-group records.
function recordedFor(state, entries, lesson, sub) {
  return entries?.some(entry => {
    const recorded = effectiveSubgroup(state, entry);
    if (sub === recorded) return true;
    if (recorded || !sub) return false;
    return lessonType(entry, findProgram(state.curriculumPrograms, lesson.group), state.currentTeacher) === 'theory';
  });
}

function finished(date, today, time, endTime) {
  if (date !== today) return date < today;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(endTime || '');
  // No reliable finishing time (e.g. an exam): wait until the next day.
  return Boolean(match && Number(match[1]) < 24 && endTime.padStart(5, '0') <= time);
}

export function scheduleCompletion(state, archived = [], overrides = {}, now = new Date()) {
  const today = scheduleDate(0, now);
  const time = clock.format(now);
  const teacher = normalizeTeacher(state.currentTeacher);
  const days = new Map();
  const missing = [];
  if (!teacher || state.isGuestMode || state.canUseJournal === false) return { days, missing };

  const records = recordedLessons(state);
  const seen = new Set();
  const weeks = new Map();
  for (const schedule of [...archived, state.schedule]) {
    if (!Array.isArray(schedule?.lessons) || (schedule.teacher && normalizeTeacher(schedule.teacher) !== teacher)) continue;
    const week = scheduleWeek(schedule);
    if (week.weekStart) weeks.set(week.weekStart, { schedule, week });
  }

  for (const { schedule, week } of weeks.values()) {
    for (const lesson of schedule.lessons) {
      const day = Number(lesson.dayOfWeek);
      const number = Number(lesson.lessonNumber);
      if (!Number.isInteger(day) || day < 1 || day > 7 || !Number.isInteger(number) || number < 1
        || !normalizeGroup(lesson.group) || isParserTestGroup(lesson.group)) continue;
      const date = shiftScheduleDate(week.weekStart, day - 1);
      if (date > week.weekEnd) continue;
      const active = schedule === state.schedule;
      if (date <= today && (date.slice(0, 4) !== today.slice(0, 4)
        || semesterForDate(date) !== semesterForDate(today))) continue;
      if (!active && date > today) continue;
      const key = overrideKey(lesson, date, state.currentTeacher, week, overrides);
      if (isExcludedLesson(overrides[key], state.currentTeacher)) continue;
      const subgroup = effectiveSubgroup(state, lesson);
      const id = slotId(date, lesson);
      const unique = id + '|' + subgroup;
      if (seen.has(unique)) continue;
      seen.add(unique);

      const slot = lessonSlot(lesson, state.bells);
      const stats = days.get(date) || { saved: 0, missing: 0, total: 0 };
      stats.total++;
      if (recordedFor(state, records.get(id), lesson, subgroup)) {
        stats.saved++;
      } else if (finished(date, today, time, slot.endTime)) {
        stats.missing++;
        missing.push({ date, group: lesson.group, subgroup, lessonNumber: number,
          subject: lesson.subject || '', startTime: slot.startTime || '' });
      }
      stats.status = stats.missing ? 'missing' : stats.saved === stats.total ? 'saved' : 'pending';
      if (active) days.set(date, stats);
    }
  }
  missing.sort((a, b) => b.date.localeCompare(a.date) || a.lessonNumber - b.lessonNumber
    || a.group.localeCompare(b.group, 'ru'));
  return { days, missing };
}
