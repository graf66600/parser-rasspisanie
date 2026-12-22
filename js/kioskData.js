// ==========================================================================
// KIOSK DATA SERVICE (расчёт текущих пар, фильтрация по группам и аудиториям)
// ==========================================================================
import { state, PWA_VERSION, compareGroupNames } from './state.js';

export { compareGroupNames };

let allLessonsCache = null;
let allGroupsCache = null;
let allTeachersCache = null;

const PSEUDO_TEACHERS = new Set([
  'Безопасность', 'Лекарствоведен', 'Лекарствоведени', 'Оптовая',
  'Организация', 'Производствен', 'Профилактика', 'Психология', 'Сестринский',
]);

function isExcludedTeacher(name) {
  const clean = String(name || '').trim();
  return !clean || PSEUDO_TEACHERS.has(clean) || /^без преподавателя$/i.test(clean);
}

export function invalidateKioskCache() {
  allLessonsCache = null;
  allGroupsCache = null;
  allTeachersCache = null;
}

export async function loadAllSchedulesData(forceRefresh = false) {
  if (!forceRefresh && allLessonsCache && allLessonsCache.length > 0) return allLessonsCache;

  let rawData = null;

  // 1. Быстрое чтение из кэша localStorage (0мс), если не запрошено обновление
  if (!forceRefresh) {
    try {
      const local = localStorage.getItem('pwa_kiosk_schedules_all');
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          rawData = parsed;
        }
      }
    } catch {}
  }

  // 2. Сетевая загрузка schedules_all.json
  if (!rawData) {
    const query = forceRefresh ? `?v=${PWA_VERSION}&t=${Date.now()}` : `?v=${PWA_VERSION}`;
    try {
      const res = await fetch(`./data/schedules_all.json${query}`, forceRefresh ? { cache: 'no-cache' } : undefined);
      if (res.ok) rawData = await res.json();
    } catch {}
  }
  if (!rawData) {
    try {
      const res = await fetch('./data/schedules_all.json');
      if (res.ok) rawData = await res.json();
    } catch {}
  }

  // 3. При сбое фонового обновления сохраняем уже загруженный кэш
  if (!rawData && forceRefresh && allLessonsCache && allLessonsCache.length > 0) {
    return allLessonsCache;
  }

  // 4. Fallback на текущее расписание из state или localStorage
  if (!rawData) {
    if (state.schedule?.lessons?.length) {
      rawData = { [state.currentTeacher || 'Преподаватель']: state.schedule.lessons };
    } else {
      try {
        const custom = localStorage.getItem('pwa_custom_schedule');
        if (custom) {
          const parsed = JSON.parse(custom);
          if (parsed?.lessons?.length) {
            rawData = { [state.currentTeacher || 'Преподаватель']: parsed.lessons };
          }
        }
      } catch {}
    }
  }

  const lessons = [];
  const groupsSet = new Set();
  const teachersSet = new Set();

  if (rawData && typeof rawData === 'object') {
    Object.entries(rawData).forEach(([teacher, teacherLessons]) => {
      if (Array.isArray(teacherLessons)) {
        if (!isExcludedTeacher(teacher)) teachersSet.add(teacher.trim());
        teacherLessons.forEach((l) => {
          lessons.push({ ...l, teacher: l.teacher || teacher });
          if (l.group && l.group !== '—' && l.group.trim()) groupsSet.add(l.group.trim());
        });
      }
    });

    try {
      localStorage.setItem('pwa_kiosk_schedules_all', JSON.stringify(rawData));
    } catch {}
  }

  if (lessons.length > 0) {
    allLessonsCache = lessons;
    allGroupsCache = Array.from(groupsSet).sort(compareGroupNames);
    allTeachersCache = Array.from(teachersSet).sort((a, b) => a.localeCompare(b, 'ru'));
  }

  return allLessonsCache || [];
}

export function getAllLessonsList() { return allLessonsCache || []; }
export function getAllGroupsList() { return allGroupsCache || []; }
export function getAllTeachersList() { return allTeachersCache || []; }

export function getLessonsForGroup(groupName, dayOfWeek = null) {
  if (!allLessonsCache) return [];
  return allLessonsCache
    .filter((l) => l.group === groupName && (dayOfWeek === null || l.dayOfWeek === Number(dayOfWeek)))
    .sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.lessonNumber !== b.lessonNumber) return a.lessonNumber - b.lessonNumber;
      return String(a.startTime || '').localeCompare(String(b.startTime || ''));
    });
}

export function getLessonsForTeacher(teacherName, dayOfWeek = null) {
  if (!allLessonsCache) return [];
  return allLessonsCache
    .filter((l) => l.teacher === teacherName && (dayOfWeek === null || l.dayOfWeek === Number(dayOfWeek)))
    .sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.lessonNumber !== b.lessonNumber) return a.lessonNumber - b.lessonNumber;
      return compareGroupNames(a.group, b.group);
    });
}

export function getBellsSchedule() {
  return state.bells || [
    { lessonNumber: 1, startTime: '08:00', endTime: '09:20' },
    { lessonNumber: 2, startTime: '09:30', endTime: '10:50' },
    { lessonNumber: 3, startTime: '11:00', endTime: '12:20' },
    { lessonNumber: 4, startTime: '13:00', endTime: '14:20' },
    { lessonNumber: 5, startTime: '14:30', endTime: '15:50' },
    { lessonNumber: 6, startTime: '16:00', endTime: '17:20' },
    { lessonNumber: 7, startTime: '17:30', endTime: '18:50' },
  ];
}

function timeToMinutes(str) {
  if (!str) return 0;
  const [h, m] = str.split(':').map(Number);
  return h * 60 + m;
}

export function getCurrentBellStatus(now = new Date()) {
  const jsDay = now.getDay();
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;
  if (dayOfWeek === 7) return { status: 'weekend', message: 'Сегодня воскресенье — выходной день', dayOfWeek };

  const bells = getBellsSchedule();
  if (!bells.length) return { status: 'idle', message: 'Расписание звонков не настроено', dayOfWeek };

  const curMinutes = now.getHours() * 60 + now.getMinutes();
  const firstBell = bells[0];
  const lastBell = bells[bells.length - 1];

  if (curMinutes < timeToMinutes(firstBell.startTime)) {
    return { status: 'before', targetLessonNum: firstBell.lessonNumber || 1, bell: firstBell, message: `Занятия начнутся в ${firstBell.startTime}`, dayOfWeek };
  }
  if (curMinutes >= timeToMinutes(lastBell.endTime)) {
    return { status: 'after', message: 'Все занятия на сегодня окончены', dayOfWeek };
  }

  for (let i = 0; i < bells.length; i++) {
    const b = bells[i];
    const startM = timeToMinutes(b.startTime);
    const endM = timeToMinutes(b.endTime);

    if (curMinutes >= startM && curMinutes < endM) {
      const diff = endM - curMinutes;
      return {
        status: 'lesson',
        currentLessonNum: b.lessonNumber,
        bell: b,
        minutesLeft: diff,
        message: `Идёт ${b.lessonNumber} пара (до ${b.endTime}, осталось ${diff} мин)`,
        dayOfWeek,
      };
    }
    if (i < bells.length - 1) {
      const nextB = bells[i + 1];
      const nextStartM = timeToMinutes(nextB.startTime);
      if (curMinutes >= endM && curMinutes < nextStartM) {
        const diff = nextStartM - curMinutes;
        return {
          status: 'break',
          targetLessonNum: nextB.lessonNumber,
          bell: nextB,
          minutesLeft: diff,
          message: `Перемена (до начала ${nextB.lessonNumber} пары в ${nextB.startTime} осталось ${diff} мин)`,
          dayOfWeek,
        };
      }
    }
  }

  return { status: 'idle', message: 'Расписание на сегодня', dayOfWeek };
}

export function getLiveSchedule(now = new Date()) {
  const bellStatus = getCurrentBellStatus(now);
  if (!allLessonsCache || bellStatus.status === 'weekend' || bellStatus.status === 'after' || bellStatus.status === 'idle') {
    return { bellStatus, targetLessonNum: null, lessons: [] };
  }

  const curMinutes = now.getHours() * 60 + now.getMinutes();
  const targetNum = bellStatus.status === 'lesson'
    ? bellStatus.currentLessonNum
    : (bellStatus.targetLessonNum || 1);

  const regularLessons = allLessonsCache
    .filter((l) => !l.fixedTime && l.dayOfWeek === bellStatus.dayOfWeek && l.lessonNumber === targetNum);

  const fixedLessons = allLessonsCache.filter((l) => {
    if (!l.fixedTime || l.dayOfWeek !== bellStatus.dayOfWeek) return false;
    const startM = timeToMinutes(l.startTime);
    const endM = timeToMinutes(l.endTime || l.startTime);
    if (bellStatus.status === 'lesson') return curMinutes >= startM && curMinutes < endM;
    return curMinutes < startM && startM - curMinutes <= 60;
  });

  const lessons = [...regularLessons, ...fixedLessons]
    .sort((a, b) => compareGroupNames(a.group, b.group));

  return { bellStatus, targetLessonNum: targetNum, lessons };
}
