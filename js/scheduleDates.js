const moscowCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });
const dayMonth = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && shiftScheduleDate(value, 0) === value;
}

// В кэше отдельных преподавателей может сохраниться только список пар.
export function scheduleWeek(schedule) {
  let start = schedule?.weekStart;
  if (!start && schedule?.lessons?.length) {
    const prefix = /^photo_(\d{4})(\d{2})(\d{2})_/.exec(schedule.lessons[0].id);
    if (prefix && schedule.lessons.every(item => item.id?.startsWith(prefix[0]))) {
      start = prefix.slice(1).join('-');
    }
  }
  if (!validDate(start) || scheduleWeekday(start) !== 1) return {};
  const end = schedule.weekEnd;
  const weekEnd = validDate(end) && end >= start && end <= shiftScheduleDate(start, 6)
    ? end : shiftScheduleDate(start, 5);
  return { weekStart: start, weekEnd };
}

export function formatWeekPeriod({ weekStart, weekEnd }) {
  if (!weekStart) return 'Даты недели не указаны';
  const startYear = weekStart.slice(0, 4);
  const endYear = weekEnd.slice(0, 4);
  const last = dayMonth.format(new Date(weekEnd)) + ' ' + endYear;
  if (weekStart === weekEnd) return last;
  if (weekStart.slice(0, 7) === weekEnd.slice(0, 7)) return Number(weekStart.slice(-2)) + '–' + last;
  const first = dayMonth.format(new Date(weekStart)) + (startYear === endYear ? '' : ' ' + startYear);
  return first + ' – ' + last;
}

export function shiftScheduleDate(date, offset) {
  const calendarDay = new Date(date + 'T00:00:00Z');
  calendarDay.setUTCDate(calendarDay.getUTCDate() + offset);
  return calendarDay.toISOString().slice(0, 10);
}

export function scheduleDate(offset = 0, now = new Date()) {
  return shiftScheduleDate(moscowCalendar.format(now), offset);
}

export function scheduleWeekday(date) {
  return new Date(date + 'T00:00:00Z').getUTCDay() || 7;
}

export function scheduleCoversDate(schedule, date) {
  return !schedule.weekStart || (date >= schedule.weekStart
    && date <= (schedule.weekEnd || shiftScheduleDate(schedule.weekStart, 6)));
}

export function formatScheduleDate(isoDate, includeYear = true) {
  const [year, month, day] = isoDate.split('-');
  return includeYear ? [day, month, year].join('.') : [day, month].join('.');
}

export function formatLessonTime({ startTime, endTime }) {
  if (!startTime) return 'Время не указано';
  return endTime ? `${startTime} – ${endTime}` : `Начало в ${startTime}`;
}
