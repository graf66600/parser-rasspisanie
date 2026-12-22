const CACHE_NAME = 'schedule-pwa-v95';
const CRITICAL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles.css',
  './css/tailwind-base.css',
  './css/tailwind-utilities.css',
  './css/base.css',
  './vendor/supabase.min.js',
  './app.js',
  './js/swUpdater.js',
  './js/state.js',
  './js/stateLoaders.js',
  './js/cacheHelper.js',
];

const OPTIONAL_ASSETS = [
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './vendor/xlsx.full.min.js',
  './css/accounts.css',
  './css/scheduleDock.css',
  './css/schedule.css',
  './css/scheduleCalendar.css',
  './css/notifications.css',
  './css/journal.css',
  './css/journalWorkspace.css',
  './css/journalStats.css',
  './css/attendance.css',
  './css/history.css',
  './css/modals.css',
  './css/journalSummary.css',
  './css/kiosk.css',
  './css/kioskCards.css',
  './css/kioskSchedule.css',
  './js/modalA11y.js',
  './js/tabNav.js',
  './js/scheduleFreshness.js',
  './js/kioskView.js',
  './js/kioskCards.js',
  './js/kioskSubjects.js',
  './js/kioskData.js',
  './js/authView.js',
  './js/accountStorage.js',
  './js/accountState.js',
  './js/staffApi.js',
  './js/staffView.js',
  './js/legacyAccountData.js',
  './js/supabaseSync.js',
  './js/scheduleView.js',
  './js/scheduleOverrideDialog.js',
  './js/scheduleSlots.js',
  './js/scheduleCompletion.js',
  './js/scheduleCompletionView.js',
  './js/scheduleDates.js',
  './js/notifications.js',
  './js/notificationScheduler.js',
  './js/notificationAudio.js',
  './js/notificationToast.js',
  './js/journalView.js',
  './js/journalEdit.js',
  './js/journalCard.js',
  './js/journalHistory.js',
  './js/journalReportView.js',
  './js/journalSummaryView.js',
  './js/journalSummaryExport.js',
  './js/summaryGrading.js',
  './js/journalStats.js',
  './js/journalAttendance.js',
  './js/topicHelper.js',
  './js/lessonProgress.js',
  './js/scheduleArchive.js',
  './js/teachingLoad.js',
  './js/studentsView.js',
  './js/studentsImport.js',
  './js/studentSubgroups.js',
  './js/uploadView.js',
  './js/photoStorage.js',
  './js/syncQueue.js',
  './js/syncStorage.js',
  './js/syncTransport.js',
  './js/supabaseClient.js',
  './js/supabaseAuth.js',
  './js/cloudRecords.js',
  './js/journalMerge.js',
  './js/journalRecovery.js',
  './js/journalSafetyView.js',
  './js/journalDraft.js',
  './js/attendanceUtils.js',
  './js/formGuard.js',
  './js/bellsPresets.js',
  './data/schedule.json',
  './data/schedule-source.json',
  './data/schedules.json',
  './data/curriculum.json',
  './data/teachers.json',
  './data/schedules_all.json',
];

function normalizeCacheKey(request) {
  const url = new URL(typeof request === 'string' ? request : request.url, self.location.origin);
  return `${url.origin}${url.pathname}`;
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Атомарное кэширование ядра: сбой прерывает установку, сохраняя старый рабочий кэш
      await Promise.all(
        CRITICAL_ASSETS.map(async (asset) => {
          const res = await fetch(new Request(asset, { cache: 'reload' }));
          if (!res.ok) throw new Error(`Critical asset failed: ${asset} (${res.status})`);
          await cache.put(normalizeCacheKey(asset), res);
        })
      );
      await Promise.allSettled(
        OPTIONAL_ASSETS.map(async (asset) => {
          try {
            const res = await fetch(new Request(asset, { cache: 'reload' }));
            if (res.ok) await cache.put(normalizeCacheKey(asset), res);
          } catch (err) {
            console.warn('Не удалось предварительно закэшировать:', asset, err);
          }
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : undefined)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (event.request.url.includes('/api/')) return;
  if (!event.request.url.startsWith(self.location.origin)) return;

  const url = new URL(event.request.url);
  const cacheKey = normalizeCacheKey(event.request);

  // 1. Навигация HTML: Network-First с таймаутом 1.2с и fallback
  if (event.request.mode === 'navigate' || event.request.destination === 'document') {
    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetchWithTimeout(event.request, 1200);
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(normalizeCacheKey('./index.html'), clone));
            return networkRes;
          }
        } catch {}
        const cached = await caches.match(normalizeCacheKey('./index.html'));
        return cached || new Response('<h1>Нет подключения к сети</h1>', {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      })()
    );
    return;
  }

  // 2. Данные расписания ./data/*.json: Network-First с таймаутом 2.5с
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetchWithTimeout(event.request, 2500);
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone));
            return networkRes;
          }
        } catch {}
        const cached = await caches.match(cacheKey);
        return cached || new Response('{"error":"offline"}', {
          status: 503,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      })()
    );
    return;
  }

  // 3. Остальная статика: Stale-While-Revalidate по нормализованному ключу
  event.respondWith(
    caches.match(cacheKey).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse || new Response('', { status: 503 }));

      return cachedResponse || fetchPromise;
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('push', (event) => {
  let data = { title: '🔔 Расписание', body: 'Напоминание о занятии' };
  if (event.data) {
    try { data = event.data.json(); } catch { data.body = event.data.text(); }
  }
  event.waitUntil(self.registration.showNotification(data.title || '🔔 Расписание', {
    body: data.body,
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: data.tag || 'schedule-alert',
    renotify: true,
    silent: false,
    data: data.data || { url: './' },
  }));
});

self.addEventListener('message', (event) => {
  if (event.data && (event.data.action === 'skipWaiting' || event.data === 'skipWaiting')) {
    self.skipWaiting();
  }
});
