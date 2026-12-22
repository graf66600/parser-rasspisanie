// ==========================================================================
// STATE MANAGEMENT & CORE UI HELPERS
// ==========================================================================
import { PWA_VERSION, isStaticHost, safeFetchJson, clearPwaCacheAndReload, compareGroupNames } from './cacheHelper.js';
import { scheduleDate, scheduleWeek, scheduleWeekday, scheduleCoversDate } from './scheduleDates.js';
import { matchesJournalTeacher, normalizeGroup, uniqueGroupNames } from './lessonProgress.js';
export { PWA_VERSION, isStaticHost, safeFetchJson, clearPwaCacheAndReload, compareGroupNames };
export { loadTeachers, loadSchedule, loadStudents, loadCurriculum } from './stateLoaders.js';

export const DAY_NAMES = {
  1: 'Понедельник', 2: 'Вторник', 3: 'Среда', 4: 'Четверг',
  5: 'Пятница', 6: 'Суббота', 7: 'Воскресенье',
};

const createDefaultState = () => ({
  currentTeacher: '',
  teachersList: [],
  schedulesAll: {},
  schedule: null,
  activeDay: 'today',
  bells: [
    { lessonNumber: 1, startTime: '08:00', endTime: '09:20' },
    { lessonNumber: 2, startTime: '09:30', endTime: '10:50' },
    { lessonNumber: 3, startTime: '11:00', endTime: '12:20' },
    { lessonNumber: 4, startTime: '13:00', endTime: '14:20' },
    { lessonNumber: 5, startTime: '14:30', endTime: '15:50' },
    { lessonNumber: 6, startTime: '16:00', endTime: '17:20' },
    { lessonNumber: 7, startTime: '17:30', endTime: '18:50' },
  ],
  studentsByGroup: {},
  studentSubgroups: {},
  journalEntries: [],
  curriculumPrograms: [],
  currentUser: null,
  currentProfile: null,
  isGuestMode: true,
  canUseJournal: false,
});

if (typeof window !== 'undefined' && !window.__PWA_STATE__) {
  window.__PWA_STATE__ = createDefaultState();
}

export const state = typeof window !== 'undefined' ? window.__PWA_STATE__ : createDefaultState();

export function updateHeaderStatus() {
  const statusEl = document.getElementById('headerCurrentStatus');
  if (!statusEl) return;

  const titleEl = document.getElementById('headerTeacherTitle');
  if (titleEl) titleEl.textContent = state.currentTeacher || 'Расписание';

  const badgeEl = document.getElementById('headerSubjectBadge');
  if (badgeEl) {
    badgeEl.textContent = state.schedule?.subject || (state.currentTeacher ? 'Преподаватель' : 'Колледж');
  }

  if (!state.currentTeacher) {
    statusEl.textContent = 'Выберите преподавателя в списке';
    return;
  }
  if (!state.schedule?.lessons) {
    statusEl.textContent = 'Расписание загружается...';
    return;
  }

  const today = scheduleDate();
  if (!scheduleCoversDate(scheduleWeek(state.schedule), today)) {
    statusEl.textContent = 'Расписание на сегодня не опубликовано';
    return;
  }
  const day = scheduleWeekday(today);
  const todayLessons = state.schedule.lessons.filter((l) => Number(l.dayOfWeek) === day);
  const tName = state.currentTeacher;
  statusEl.textContent = todayLessons.length === 0
    ? `Пар нет (${tName}) • ${DAY_NAMES[day] || ''}`
    : `Сегодня ${todayLessons.length} пар(ы) (${tName}) • ${DAY_NAMES[day] || ''}`;
}

export function updateTeacherDisplay() {
  const titleEl = document.getElementById('headerTeacherTitle');
  if (titleEl) titleEl.textContent = state.currentTeacher || 'Расписание';

  const subtitle = document.getElementById('selectedTeacherSubtitle');
  if (subtitle) subtitle.textContent = state.schedule?.subject || 'Занятия';

  const select = document.getElementById('teacherSelect');
  if (select && select.value !== state.currentTeacher) select.value = state.currentTeacher;
}

export function populateGroupSelects(onGroupChange) {
  const groups = uniqueGroupNames([
    ...Object.keys(state.studentsByGroup),
    ...(state.schedule?.lessons || []).map(lesson => lesson.group),
    ...(state.journalEntries || []).filter(entry => matchesJournalTeacher(entry, state.currentTeacher)).map(entry => entry.group),
  ]);

  [document.getElementById('journalGroupSelect'), document.getElementById('manageGroupSelect')].forEach((sel) => {
    if (!sel) return;
    const currentVal = sel.value;
    sel.innerHTML = '';
    Array.from(groups.values()).sort(compareGroupNames).forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g;
      opt.textContent = `Группа ${g}`;
      sel.appendChild(opt);
    });
    const selected = groups.get(normalizeGroup(currentVal));
    if (selected) sel.value = selected;
  });

  if (typeof onGroupChange === 'function') onGroupChange();
}

export function formatLocalDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function initLocalState() {
  try {
    if (localStorage.getItem('pwa_version') !== PWA_VERSION) {
      localStorage.removeItem('pwa_custom_schedule');
      localStorage.removeItem('pwa_teachers_list');
      localStorage.removeItem('pwa_kiosk_schedules_all');
      localStorage.removeItem('pwa_kiosk_groups_cache');
      localStorage.setItem('pwa_version', PWA_VERSION);
    }
  } catch {}

  try {
    const savedT = localStorage.getItem('pwa_current_teacher');
    if (savedT) state.currentTeacher = savedT;
  } catch {}

  try {
    const savedList = localStorage.getItem('pwa_teachers_list');
    if (savedList) {
      const parsed = JSON.parse(savedList);
      if (Array.isArray(parsed) && parsed.length > 0) state.teachersList = parsed;
    }
  } catch {}

  try {
    const cachedAll = localStorage.getItem('pwa_kiosk_schedules_all');
    if (cachedAll) {
      const parsed = JSON.parse(cachedAll);
      if (parsed && typeof parsed === 'object') {
        state.schedulesAll = parsed;
        const keys = Object.keys(parsed).filter(k => k && k.length > 2);
        if (keys.length > 0 && state.teachersList.length === 0) state.teachersList = keys;
      }
    }
  } catch {}

  try {
    const cached = localStorage.getItem('pwa_custom_schedule');
    if (cached) {
      const parsed = JSON.parse(cached);
      const target = Array.isArray(parsed)
        ? (parsed.find((s) => s.userId === 1 && s.lessons?.length) || parsed[0])
        : parsed;
      if (target?.lessons?.length) {
        state.schedule = target;
        state.bells = target.bells || target.settings?.bellsSchedule || state.bells;
      }
    }
  } catch {}

  try {
    const cached = localStorage.getItem('pwa_custom_curriculum');
    if (cached) state.curriculumPrograms = JSON.parse(cached);
  } catch {}
}
