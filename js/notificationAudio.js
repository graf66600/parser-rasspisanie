// ==========================================================================
// NOTIFICATION AUDIO & VIBRATION HELPER
// ==========================================================================

let audioContext = null;
let isAudioUnlocked = false;
let unlockBound = false;
const unlockEvents = ['click', 'touchstart', 'keydown'];

function bindUnlockListeners() {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  unlockEvents.forEach((ev) => window.addEventListener(ev, handleUserGesture, { passive: true }));
}

function unbindUnlockListeners() {
  if (typeof window === 'undefined' || !unlockBound) return;
  unlockBound = false;
  unlockEvents.forEach((ev) => window.removeEventListener(ev, handleUserGesture));
}

async function handleUserGesture() {
  if (await unlockAudio()) unbindUnlockListeners();
}

export async function unlockAudio() {
  if (isAudioUnlocked && audioContext?.state === 'running') return true;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    if (!audioContext) {
      audioContext = new AudioContextClass();
      audioContext.addEventListener?.('statechange', () => {
        if (audioContext.state !== 'running') {
          isAudioUnlocked = false;
          bindUnlockListeners();
        }
      });
    }
    if (audioContext.state !== 'running') await audioContext.resume();
    isAudioUnlocked = audioContext.state === 'running';
    if (!isAudioUnlocked) bindUnlockListeners();
    return isAudioUnlocked;
  } catch {
    isAudioUnlocked = false;
    bindUnlockListeners();
    return false;
  }
}

if (typeof window !== 'undefined') {
  bindUnlockListeners();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && audioContext && audioContext.state !== 'running') {
      isAudioUnlocked = false;
      bindUnlockListeners();
    }
  });
}

export async function playNotificationSound() {
  if (localStorage.getItem('pwa_notif_sound') === 'false') return;
  try {
    if (!await unlockAudio()) return;
    const ctx = audioContext;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1); gain1.connect(ctx.destination);
    osc1.start(now); osc1.stop(now + 0.35);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.12);
    gain2.gain.setValueAtTime(0.3, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc2.connect(gain2); gain2.connect(ctx.destination);
    osc2.start(now + 0.12); osc2.stop(now + 0.6);
  } catch {}
}

export function triggerVibration(pattern = [180, 80, 180]) {
  if (localStorage.getItem('pwa_notif_vibrate') === 'false') return;
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate(pattern); } catch {}
  }
}
