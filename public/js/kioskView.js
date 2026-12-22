// ==========================================================================
// KIOSK VIEW CONTROLLER (Управление интерактивным табло 43″)
// ==========================================================================
import {
  loadAllSchedulesData, invalidateKioskCache, getAllGroupsList,
  getAllTeachersList, getCurrentBellStatus, getLessonsForGroup, getLessonsForTeacher,
} from './kioskData.js';
import {
  renderKioskLiveCards, renderKioskGroupsGrid, renderKioskTeachersGrid,
  renderKioskScheduleModalContent, renderKioskBellsCards,
} from './kioskCards.js';

let isKioskActive = false;
let currentKioskSubtab = 'live';
let modalEntity = null;
let activeDayFilter = 'today';
let inactivityTimer = null;
let clockInterval = null;
let bgRefreshInterval = null;
let lastMinuteKey = '';
let listenersInitialized = false;
let activityListenersBound = false;
let loadAttempted = false;
let loadFailed = false;
const INACTIVITY_TIMEOUT_SEC = 60;
const BG_REFRESH_MS = 5 * 60 * 1000;
let secondsUntilReset = INACTIVITY_TIMEOUT_SEC;
let lastActivityTime = 0;

export const isKioskMode = () => isKioskActive;

const onPointerDown = () => resetInactivityTimer();
const onKeyDown = (e) => {
  resetInactivityTimer();
  if (e.key === 'Escape') {
    if (modalEntity) closeKioskScheduleModal();
    else if (isKioskActive) exitKioskMode();
  }
};
const onUserActivity = () => {
  const now = Date.now();
  if (now - lastActivityTime > 2000) { lastActivityTime = now; resetInactivityTimer(); }
};

function setActivityListeners(bind) {
  if (bind === activityListenersBound) return;
  activityListenersBound = bind;
  const method = bind ? 'addEventListener' : 'removeEventListener';
  const opts = bind ? { passive: true } : undefined;
  window[method]('pointerdown', onPointerDown, opts);
  window[method]('keydown', onKeyDown, opts);
  window[method]('mousemove', onUserActivity, opts);
  window[method]('scroll', onUserActivity, opts);
}

function refreshActiveKioskView() {
  if (!isKioskActive) return;
  if (currentKioskSubtab === 'live') renderKioskLiveCards();
  else if (currentKioskSubtab === 'groups') renderKioskGroups();
  else if (currentKioskSubtab === 'teachers') renderKioskTeachers();
  else if (currentKioskSubtab === 'bells') renderKioskBellsCards();
  if (modalEntity) updateKioskModalContent();
}

async function fetchKioskData(forceRefresh = false) {
  loadAttempted = true;
  try {
    const list = await loadAllSchedulesData(forceRefresh);
    loadFailed = !list || list.length === 0;
  } catch (err) {
    loadFailed = true;
    console.warn('Ошибка загрузки данных расписания:', err);
  }
  refreshActiveKioskView();
}

export async function enterKioskMode() {
  isKioskActive = true;
  document.querySelectorAll('dialog[open]').forEach((d) => { try { d.close(); } catch {} });
  document.getElementById('journalSummaryModal')?.classList.add('hidden');
  document.getElementById('pinCodeModal')?.classList.add('hidden');
  document.body.classList.add('kiosk-mode');
  document.getElementById('kioskContainer')?.classList.remove('hidden');
  const params = new URLSearchParams(window.location.search);
  const exitBtn = document.getElementById('kioskExitBtn');
  if (exitBtn) exitBtn.hidden = params.has('kiosk') || params.get('mode') === 'kiosk';

  setActivityListeners(true);
  switchKioskSubtab('live');
  startKioskClock();
  resetInactivityTimer();
  if (bgRefreshInterval) clearInterval(bgRefreshInterval);
  bgRefreshInterval = setInterval(() => { if (isKioskActive) void fetchKioskData(true); }, BG_REFRESH_MS);
  await fetchKioskData(false);
}

export function exitKioskMode() {
  isKioskActive = false;
  closeKioskScheduleModal();
  setActivityListeners(false);
  document.body.classList.remove('kiosk-mode');
  document.getElementById('kioskContainer')?.classList.add('hidden');
  if (clockInterval) { clearInterval(clockInterval); clockInterval = null; }
  if (inactivityTimer) { clearInterval(inactivityTimer); inactivityTimer = null; }
  if (bgRefreshInterval) { clearInterval(bgRefreshInterval); bgRefreshInterval = null; }
  lastMinuteKey = '';
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}

export const toggleKioskMode = () => (isKioskActive ? exitKioskMode() : void enterKioskMode());

function startKioskClock() {
  if (clockInterval) clearInterval(clockInterval);
  lastMinuteKey = '';
  const update = () => {
    if (!isKioskActive) return;
    const now = new Date();
    const clockEl = document.getElementById('kioskClockTime');
    const dateEl = document.getElementById('kioskClockDate');
    const pill = document.getElementById('kioskBellStatusPill');
    if (clockEl) clockEl.textContent = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (dateEl) {
      const s = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      dateEl.textContent = s.charAt(0).toUpperCase() + s.slice(1);
    }
    const bellStatus = getCurrentBellStatus(now);
    if (pill) {
      pill.textContent = bellStatus.message;
      pill.className = 'kiosk-bell-pill ' + (bellStatus.status === 'lesson' ? 'pill-active-lesson' : bellStatus.status === 'break' ? 'pill-break' : 'pill-idle');
    }
    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()} ${now.getHours()}:${now.getMinutes()}`;
    if (lastMinuteKey && minuteKey !== lastMinuteKey) {
      if (currentKioskSubtab === 'live') renderKioskLiveCards();
      else if (currentKioskSubtab === 'bells') renderKioskBellsCards();
      if (modalEntity) updateKioskModalContent();
    }
    lastMinuteKey = minuteKey;
  };
  update();
  clockInterval = setInterval(update, 1000);
}

export function resetInactivityTimer() {
  if (!isKioskActive) return;
  secondsUntilReset = INACTIVITY_TIMEOUT_SEC;
  updateResetIndicator();
  if (inactivityTimer) clearInterval(inactivityTimer);
  inactivityTimer = setInterval(() => {
    if (!isKioskActive) return;
    secondsUntilReset--;
    updateResetIndicator();
    if (secondsUntilReset <= 0) {
      if (currentKioskSubtab !== 'live' || modalEntity) { closeKioskScheduleModal(); switchKioskSubtab('live'); }
      secondsUntilReset = INACTIVITY_TIMEOUT_SEC;
      updateResetIndicator();
    }
  }, 1000);
}

function updateResetIndicator() {
  const el = document.getElementById('kioskResetTimer');
  if (!el) return;
  el.textContent = `${secondsUntilReset}с`;
  el.parentElement?.classList.toggle('hidden', currentKioskSubtab === 'live' && !modalEntity);
}

export function switchKioskSubtab(subtab) {
  currentKioskSubtab = subtab;
  closeKioskScheduleModal();
  resetInactivityTimer();
  ['live', 'groups', 'teachers', 'bells'].forEach((st) => {
    document.getElementById(`kioskSection_${st}`)?.classList.toggle('hidden', st !== subtab);
    document.getElementById(`kioskNavBtn_${st}`)?.classList.toggle('active-subtab', st === subtab);
  });
  refreshActiveKioskView();
}

function renderKioskGroups() {
  const groups = getAllGroupsList();
  renderKioskGroupsGrid(document.getElementById('kioskGroupsGrid'), groups, loadFailed ? 'error' : 'loading');
  if (!groups?.length && !loadAttempted) void fetchKioskData(false);
}

function renderKioskTeachers() {
  const teachers = getAllTeachersList();
  renderKioskTeachersGrid(document.getElementById('kioskTeachersGrid'), teachers, loadFailed ? 'error' : 'loading');
  if (!teachers?.length && !loadAttempted) void fetchKioskData(false);
}

export function openKioskScheduleModal(type, name) {
  modalEntity = { type, name };
  activeDayFilter = 'today';
  resetInactivityTimer();
  document.getElementById('kioskScheduleModal')?.classList.remove('hidden');
  updateKioskModalContent();
}

export function closeKioskScheduleModal() {
  modalEntity = null;
  document.getElementById('kioskScheduleModal')?.classList.add('hidden');
  resetInactivityTimer();
}

export function updateKioskModalContent() {
  if (!modalEntity) return;
  const { type, name } = modalEntity;
  const jsDay = new Date().getDay();
  const todayNum = jsDay === 0 ? 7 : jsDay;
  const tomorrowNum = todayNum === 7 ? 1 : todayNum + 1;
  const targetDay = activeDayFilter === 'tomorrow' ? tomorrowNum : activeDayFilter === 'all' ? null : todayNum;
  renderKioskScheduleModalContent({
    titleBadge: type === 'group' ? 'ГРУППА' : 'ПРЕПОДАВАТЕЛЬ',
    titleName: type === 'group' ? `Группа ${name}` : `👨‍🏫 ${name}`,
    entityType: type,
    lessons: type === 'group' ? getLessonsForGroup(name, targetDay) : getLessonsForTeacher(name, targetDay),
    activeDayFilter,
    onDayChange: (newDay) => { activeDayFilter = newDay; resetInactivityTimer(); updateKioskModalContent(); },
  });
}

export function setupKioskEventListeners() {
  if (listenersInitialized) return;
  listenersInitialized = true;

  ['live', 'groups', 'teachers', 'bells'].forEach((st) => {
    document.getElementById(`kioskNavBtn_${st}`)?.addEventListener('click', () => switchKioskSubtab(st));
  });
  for (const [id, sel, attr, type] of [
    ['kioskGroupsGrid', '.kiosk-group-tile', 'data-group', 'group'],
    ['kioskTeachersGrid', '.kiosk-teacher-tile', 'data-teacher', 'teacher'],
  ]) {
    document.getElementById(id)?.addEventListener('click', (e) => {
      if (e.target.closest('[data-kiosk-retry]')) { loadFailed = false; void fetchKioskData(true); return; }
      const val = e.target.closest(sel)?.getAttribute(attr);
      if (val) openKioskScheduleModal(type, val);
    });
  }
  document.getElementById('kioskModalCloseBtn')?.addEventListener('click', closeKioskScheduleModal);
  document.getElementById('kioskScheduleModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'kioskScheduleModal') closeKioskScheduleModal();
  });
  document.querySelectorAll('#kioskScheduleModal .kiosk-day-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const day = btn.getAttribute('data-day');
      if (day) { activeDayFilter = day; resetInactivityTimer(); updateKioskModalContent(); }
    });
  });
  document.getElementById('toggleKioskBtn')?.addEventListener('click', toggleKioskMode);
  document.getElementById('kioskExitBtn')?.addEventListener('click', exitKioskMode);
  const fsBtn = document.getElementById('kioskFullscreenBtn');
  fsBtn?.addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch(() => {});
    else document.exitFullscreen?.()?.catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    if (fsBtn) fsBtn.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  });
  window.addEventListener('pwa_schedule_updated', () => {
    invalidateKioskCache();
    loadAttempted = false;
    if (isKioskActive) void fetchKioskData(true);
  });
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('kiosk') || urlParams.get('mode') === 'kiosk') void enterKioskMode();
}
