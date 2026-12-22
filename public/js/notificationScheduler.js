// Moscow-time upcoming lesson reminders & subgroup-aware schedule change diffs
import { state } from './state.js';
import { getRecommendedLesson } from './topicHelper.js';
import { scheduleDate, scheduleWeekday, scheduleWeek, scheduleCoversDate, shiftScheduleDate } from './scheduleDates.js';
import { lessonSlot, overrideKey, isExcludedLesson } from './scheduleSlots.js';
import { getScheduleOverrides } from './bellsPresets.js';

const SENT_STORAGE_KEY = 'pwa_sent_notifs_v2';
const TIME_RE = /^(\d{1,2}):(\d{2})$/;
const moscowTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function parseHHMM(value) {
  const m = TIME_RE.exec(String(value || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function getMoscowMinutes(now = new Date()) {
  const parts = moscowTimeFmt.format(now);
  return parseHHMM(parts) ?? 0;
}

function readSentMap(todayStr) {
  try {
    const raw = JSON.parse(localStorage.getItem(SENT_STORAGE_KEY) || '{}') || {};
    const minKeepDate = shiftScheduleDate(todayStr, -2);
    const cleaned = {};
    for (const [dateKey, keys] of Object.entries(raw)) {
      if (dateKey >= minKeepDate && Array.isArray(keys)) cleaned[dateKey] = keys;
    }
    return cleaned;
  } catch { return {}; }
}

function markSent(todayStr, key) {
  try {
    const map = readSentMap(todayStr);
    const set = new Set(map[todayStr] || []);
    set.add(key);
    map[todayStr] = [...set];
    localStorage.setItem(SENT_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export function findUpcomingNotifications({ enabled, leadMinutes, notifyFn, now = new Date() }) {
  if (!enabled || !state.schedule?.lessons?.length) return [];
  const todayStr = scheduleDate(0, now);
  const week = scheduleWeek(state.schedule);
  if (!scheduleCoversDate(week, todayStr)) return [];

  const currentDay = scheduleWeekday(todayStr);
  const curMinutes = getMoscowMinutes(now);
  const overrides = getScheduleOverrides();
  const teacher = state.currentTeacher || state.schedule.teacher || '';
  const sentToday = new Set(readSentMap(todayStr)[todayStr] || []);
  const fired = [];

  state.schedule.lessons
    .filter((l) => Number(l.dayOfWeek) === currentDay)
    .forEach((lesson) => {
      const keyForOverride = overrideKey(lesson, todayStr, teacher, week, overrides);
      if (isExcludedLesson(overrides[keyForOverride], teacher)) return;

      const slot = lessonSlot(lesson, state.bells);
      const lessonMinutes = parseHHMM(slot?.startTime);
      if (lessonMinutes === null) return;

      const reminderStart = Math.max(0, lessonMinutes - leadMinutes);
      if (curMinutes < reminderStart || curMinutes > lessonMinutes) return;

      const subKey = lesson.subgroup || '';
      const key = `notif_${todayStr}_${teacher}_${lesson.id || lesson.lessonNumber}_${subKey}_${slot.startTime}`;
      if (sentToday.has(key)) return;

      markSent(todayStr, key);
      sentToday.add(key);
      const rec = lesson.group ? getRecommendedLesson(lesson.group, lesson.lessonNumber, todayStr, lesson) : null;
      const topicStr = rec?.text ? `\nТема: ${rec.number ? `#${rec.number} ` : ''}${rec.text}` : '';
      const subStr = lesson.subgroup ? ` (${lesson.subgroup} п/г)` : '';
      const groupStr = lesson.group ? ` | Гр. ${lesson.group}${subStr}` : '';
      const roomStr = lesson.classroom ? ` | Ауд. ${lesson.classroom}` : '';
      const leadPrefix = leadMinutes > 0 ? `Скоро (${leadMinutes} мин)` : 'Начало';
      const title = `🔔 ${leadPrefix}: ${lesson.lessonNumber} пара (${slot.startTime})`;
      const body = `${lesson.subject || 'Занятие'}${groupStr}${roomStr}${topicStr}`;
      fired.push({ title, body, key });
      notifyFn?.(title, body, key);
    });

  return fired;
}

export function buildScheduleChangeSummary(oldLessons = [], newLessons = []) {
  if (!Array.isArray(oldLessons) || !Array.isArray(newLessons) || !oldLessons.length || !newLessons.length) return [];
  const lessonKey = (l) => `${l.dayOfWeek}_${l.lessonNumber}_${(l.group || '').trim()}_${l.subgroup || ''}`;
  const oldMap = new Map();
  oldLessons.forEach((l) => oldMap.set(lessonKey(l), l));

  const changes = [];
  newLessons.forEach((nl) => {
    const ol = oldMap.get(lessonKey(nl));
    const subStr = nl.subgroup ? ` (${nl.subgroup} п/г)` : '';
    if (!ol) {
      changes.push(`Добавлена пара №${nl.lessonNumber} (${nl.group || ''}${subStr}): ${nl.subject}, ауд. ${nl.classroom || '—'}`);
    } else {
      if (ol.classroom && nl.classroom && ol.classroom.trim() !== nl.classroom.trim()) {
        changes.push(`Пара №${nl.lessonNumber}${subStr}: кабинет изменён на «${nl.classroom}»`);
      }
      if (ol.subject && nl.subject && ol.subject.trim() !== nl.subject.trim()) {
        changes.push(`Пара №${nl.lessonNumber}${subStr}: предмет «${nl.subject}»`);
      }
    }
  });
  return changes;
}
