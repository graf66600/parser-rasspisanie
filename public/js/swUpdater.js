// Safe Service Worker registration & non-destructive update banner
import { PWA_VERSION } from './cacheHelper.js';
import { hasUnsavedJournalMarks } from './journalDraft.js';
import { showInAppToast } from './notificationToast.js';

let reloading = false;
let notifiedWaiting = null;

function notifyUpdateAvailable(worker) {
  if (!worker || notifiedWaiting === worker) return;
  notifiedWaiting = worker;
  showInAppToast({
    title: 'Доступно обновление',
    body: 'Нажмите, чтобы применить новую версию приложения',
    icon: '✨',
    duration: 0,
    onClick: () => {
      if (hasUnsavedJournalMarks()) {
        showInAppToast({
          title: 'Сначала сохраните журнал',
          body: 'Есть несохранённые отметки. Сохраните занятие перед обновлением.',
          icon: '⚠️',
          duration: 6000,
        });
        notifiedWaiting = null;
        return;
      }
      worker.postMessage({ action: 'skipWaiting' });
    },
  });
}

export function initServiceWorkerUpdater() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    if (hasUnsavedJournalMarks()) {
      showInAppToast({
        title: 'Обновление готово',
        body: 'Сохраните отметки в журнале и обновите страницу позже.',
        icon: '⚠️',
        duration: 0,
      });
      return;
    }
    reloading = true;
    window.location.reload();
  });

  const watchRegistration = (reg) => {
    if (!reg) return;
    if (reg.waiting && navigator.serviceWorker.controller) {
      notifyUpdateAvailable(reg.waiting);
    }
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          notifyUpdateAvailable(installing);
        }
      });
    });
  };

  const registerServiceWorker = () => {
    navigator.serviceWorker.register('./sw.js?v=' + PWA_VERSION)
      .then((reg) => {
        watchRegistration(reg);
        reg.update().catch(() => {});
      })
      .catch(() => {});
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }
}
