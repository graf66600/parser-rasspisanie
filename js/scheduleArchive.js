import { normalizeGroup, normalizeSubgroup, normalizeTeacher, effectiveSubgroup } from './lessonProgress.js';
import { scheduleCoversDate, scheduleWeekday, scheduleWeek, shiftScheduleDate } from './scheduleDates.js';
import { semesterForDate } from './teachingLoad.js';

const key = 'pwa_dated_schedules';
const memory = {};

function readArchive() {
  try { return JSON.parse(globalThis.localStorage?.getItem(key) || '{}') || {}; }
  catch { return {}; }
}

function validWeek(schedule) {
  return Array.isArray(schedule?.lessons) && /^\d{4}-\d\d-\d\d$/.test(schedule.weekStart)
    && scheduleWeekday(schedule.weekStart) === 1;
}

const lessonKey = lesson => [lesson.dayOfWeek, lesson.lessonNumber, normalizeGroup(lesson.group),
  normalizeSubgroup(lesson.subgroup), String(lesson.subject || '').trim().toLowerCase()].join('|');

export function rememberScheduleWeek(schedule, append = false) {
  if (!validWeek(schedule) || !schedule.teacher) return;
  const id = [normalizeTeacher(schedule.teacher), schedule.weekStart].join('|');
  const archive = { ...readArchive(), ...memory };
  const current = archive[id];
  const curTs = Date.parse(current?.updatedAt || '');
  const nextTs = Date.parse(schedule.updatedAt || '');
  if (Number.isFinite(curTs) && Number.isFinite(nextTs) && curTs > nextTs) return;
  const lessons = append && current
    ? [...new Map([...current.lessons, ...schedule.lessons].map(lesson => [lessonKey(lesson), lesson])).values()]
    : schedule.lessons;
  memory[id] = { ...schedule, lessons };
  const nextArchive = { ...archive, [id]: memory[id] };
  const cutoff = Date.parse(schedule.weekStart) - 400 * 24 * 60 * 60 * 1000;
  for (const [k, item] of Object.entries(nextArchive)) {
    const startMs = Date.parse(item?.weekStart || '');
    if (k !== id && Number.isFinite(cutoff) && Number.isFinite(startMs) && startMs < cutoff) {
      delete nextArchive[k];
      delete memory[k];
    }
  }
  try { globalThis.localStorage?.setItem(key, JSON.stringify(nextArchive)); }
  catch { /* The current session can still use the dated schedule. */ }
}

export function savedTeacherWeeks(teacher) {
  const name = normalizeTeacher(teacher);
  return Object.values({ ...readArchive(), ...memory })
    .filter(schedule => name && validWeek(schedule) && normalizeTeacher(schedule.teacher) === name);
}

export function findDatedLesson(state, group, number, date, subgroup) {
  if (!date || !group) return;
  const week = scheduleWeek(state.schedule);
  const schedule = week.weekStart && scheduleCoversDate(week, date)
    ? state.schedule : savedTeacherWeeks(state.currentTeacher).find(item => scheduleCoversDate(item, date));
  const sub = effectiveSubgroup(state, { group, subgroup });
  return schedule?.lessons?.find(item => Number(item.dayOfWeek) === scheduleWeekday(date)
    && Number(item.lessonNumber) === Number(number) && normalizeGroup(item.group) === normalizeGroup(group)
    && effectiveSubgroup(state, item) === sub);
}

export function scheduledReportEntries(state, group, subgroup, date, recorded) {
  const teacher = normalizeTeacher(state.currentTeacher);
  const groupKey = normalizeGroup(group);
  if (!teacher || !groupKey) return [];
  rememberScheduleWeek(state.schedule);
  const entries = new Map();
  for (const schedule of savedTeacherWeeks(teacher)) {
    for (const lesson of schedule.lessons) {
      const day = Number(lesson.dayOfWeek);
      const number = Number(lesson.lessonNumber);
      if (!Number.isInteger(day) || day < 1 || day > 7 || !Number.isInteger(number) || number < 1
        || normalizeGroup(lesson.group) !== groupKey) continue;
      const lessonDate = shiftScheduleDate(schedule.weekStart, day - 1);
      if (!scheduleCoversDate(schedule, lessonDate) || lessonDate.slice(0, 4) !== date.slice(0, 4)
        || semesterForDate(lessonDate) !== semesterForDate(date)) continue;
      const sub = effectiveSubgroup(state, lesson);
      if (subgroup && sub && sub !== subgroup) continue;
      if (recorded.some(entry => entry.date === lessonDate && Number(entry.lessonNumber) === number
        && (!sub || !normalizeSubgroup(entry.subgroup) || normalizeSubgroup(entry.subgroup) === sub))) continue;
      const id = [lessonDate, number, sub].join('|');
      entries.set(id, { id, date: lessonDate, lessonNumber: number, group, subgroup: sub,
        type: lesson.type || (sub ? 'practice' : null), attendance: {}, scheduleOnly: true });
    }
  }
  return [...entries.values()];
}
