// ==========================================================================
// PWA NOTIFICATIONS: BROWSER PUSH, TIMERS, IN-APP TOASTS & ALERTS
// ==========================================================================
import { playNotificationSound, triggerVibration, unlockAudio } from './notificationAudio.js';
import { showInAppToast } from './notificationToast.js';
import { findUpcomingNotifications, buildScheduleChangeSummary } from './notificationScheduler.js';

let notificationTimer = null;

async function getSafeSWRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg && reg.active) return reg;
  } catch {}
  try {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1200));
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } catch { return null; }
}

export async function showNotification(title, body, tag = 'general', customData = {}) {
  void playNotificationSound();
  triggerVibration();
  showInAppToast({ title, body, icon: '🔔', duration: 8000 });

  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return true;
  }

  const iconUrl = new URL('./icon-192.png', window.location.href).href;
  const options = {
    body, icon: iconUrl, badge: iconUrl, tag: String(tag),
    renotify: true, silent: false, vibrate: [200, 100, 200],
    data: { url: './', ...customData },
  };
  try {
    const reg = await getSafeSWRegistration();
    if (reg?.showNotification) { await reg.showNotification(title, options); return true; }
  } catch (swErr) { console.warn('SW notification fallback:', swErr); }
  try { new Notification(title, options); } catch {}
  return true;
}

export function isNotificationsEnabled() {
  const pref = localStorage.getItem('pwa_notifications_enabled');
  if (pref === 'false') return false;
  if (pref === 'true') return true;
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

async function requestBrowserPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try { return await Notification.requestPermission(); }
  catch {
    return new Promise((resolve) => {
      try { Notification.requestPermission((res) => resolve(res)); } catch { resolve('denied'); }
    });
  }
}

export async function toggleNotifications() {
  unlockAudio();
  if (isNotificationsEnabled()) {
    localStorage.setItem('pwa_notifications_enabled', 'false');
    if (notificationTimer) { clearInterval(notificationTimer); notificationTimer = null; }
    updateNotificationUI();
    showInAppToast({ title: '🔕 Уведомления отключены', body: 'Напоминания о парах приостановлены.', icon: '🔕', duration: 3500 });
    return false;
  }

  let perm = 'unsupported';
  if ('Notification' in window) {
    perm = Notification.permission;
    if (perm !== 'granted') perm = await requestBrowserPermission();
  }

  localStorage.setItem('pwa_notifications_enabled', 'true');
  updateNotificationUI();
  startNotificationScheduler();

  const leadMin = getLeadMinutes();
  const leadText = leadMin === 0 ? 'в момент звонка' : `за ${leadMin} мин до начала`;
  await showNotification(
    '🔔 Уведомления активированы!',
    `Напоминания настроены (${leadText}). На iOS/Android работают при открытом приложении.`,
    'notif_enabled'
  );
  if (perm === 'denied') {
    showInAppToast({ title: 'Системные уведомления заблокированы', body: 'Звуковые и визуальные напоминания будут работать внутри приложения.', icon: '⚠️', duration: 6000 });
  }
  return true;
}

export async function sendTestNotification() {
  unlockAudio();
  if ('Notification' in window && Notification.permission !== 'granted') {
    const perm = await requestBrowserPermission();
    if (perm === 'granted') {
      localStorage.setItem('pwa_notifications_enabled', 'true');
      updateNotificationUI();
      startNotificationScheduler();
    }
  }
  await showNotification('🔔 Тест напоминания о паре', 'Пара №4 (13:00) | Гр. 51ф | Ауд. 230\nТема: Диспансерный прием в МИС', `test_${Date.now()}`);
}

export function getLeadMinutes() {
  const saved = localStorage.getItem('pwa_notif_lead_min');
  if (saved !== null) {
    const val = Number(saved);
    return Number.isNaN(val) ? 10 : Math.max(0, val);
  }
  return 10;
}

export function setLeadMinutes(minutes) {
  const val = Math.max(0, Number(minutes) || 0);
  localStorage.setItem('pwa_notif_lead_min', String(val));
  updateNotificationUI();
}

export function checkUpcomingLessons(now = new Date()) {
  findUpcomingNotifications({
    enabled: isNotificationsEnabled(),
    leadMinutes: getLeadMinutes(),
    now,
    notifyFn: (title, body, key) => { void showNotification(title, body, key); },
  });
}

export function startNotificationScheduler() {
  if (notificationTimer) clearInterval(notificationTimer);
  notificationTimer = setInterval(() => checkUpcomingLessons(), 30000);
  checkUpcomingLessons();
}

export function updateNotificationUI() {
  const enabled = isNotificationsEnabled();
  const leadMin = getLeadMinutes();

  const headerBtn = document.getElementById('toggleNotificationsBtn');
  if (headerBtn) {
    headerBtn.innerHTML = enabled
      ? '<span>🔔</span><span class="hidden sm:inline">Уведомления вкл.</span>'
      : '<span>🔔</span><span class="hidden sm:inline">Уведомления</span>';
    headerBtn.className = `notification-toggle-btn ${enabled ? 'btn-notif-active' : 'btn-notif-inactive'}`;
    headerBtn.title = enabled ? 'Уведомления включены' : 'Уведомления выключены';
    headerBtn.setAttribute('aria-pressed', String(enabled));
  }
  const bannerBtn = document.getElementById('bannerToggleNotifBtn');
  if (bannerBtn) {
    bannerBtn.textContent = enabled ? 'Включены' : 'Включить';
    bannerBtn.className = `notif-toggle-pill ${enabled ? 'notif-toggle-on' : 'notif-toggle-off'}`;
    bannerBtn.setAttribute('aria-pressed', String(enabled));
  }
  const leadSelect = document.getElementById('notifLeadTimeSelect');
  if (leadSelect && leadSelect.value !== String(leadMin)) leadSelect.value = String(leadMin);
  const statusEl = document.getElementById('notifStatusText');
  if (statusEl) {
    const timeDesc = leadMin === 0 ? 'в момент звонка' : `за ${leadMin} мин`;
    statusEl.textContent = enabled
      ? `Напоминание ${timeDesc} (работает при открытом приложении)`
      : 'Нажмите, чтобы включить напоминания (на iOS/Android — при открытой вкладке)';
  }
}

export const updateNotificationButtonState = updateNotificationUI;

export async function notifyScheduleChanges(oldLessons = [], newLessons = [], teacherName = '') {
  if (!isNotificationsEnabled()) return;
  const changes = buildScheduleChangeSummary(oldLessons, newLessons);
  if (changes.length > 0) {
    const title = `⚡ Изменение в расписании (${teacherName || 'Ваша пара'})`;
    const body = changes.slice(0, 3).join('\n') + (changes.length > 3 ? `\n...и еще ${changes.length - 3}` : '');
    await showNotification(title, body, `sched_change_${Date.now()}`);
  }
}

export function setupNotifications() {
  updateNotificationUI();
  document.getElementById('toggleNotificationsBtn')?.addEventListener('click', () => toggleNotifications());
  document.getElementById('bannerToggleNotifBtn')?.addEventListener('click', () => toggleNotifications());
  document.getElementById('notifLeadTimeSelect')?.addEventListener('change', (e) => setLeadMinutes(e.target.value));
  document.getElementById('testNotificationBtn')?.addEventListener('click', () => sendTestNotification());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkUpcomingLessons();
  });
  window.addEventListener('pwa_schedule_updated', () => checkUpcomingLessons());
  if (isNotificationsEnabled()) startNotificationScheduler();
}
