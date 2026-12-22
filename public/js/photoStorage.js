// Compressed local stand-photo storage (IndexedDB with safe localStorage fallback)
const DB_NAME = 'schedule_pwa_media';
const STORE_NAME = 'photos';
const PHOTO_KEY = 'stand_photo';
const LEGACY_LS_KEY = 'pwa_saved_timetable_photo';
const MAX_LS_FALLBACK_LEN = 360 * 1024;

function openMediaDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function saveStandPhoto(dataUrl) {
  const db = await openMediaDb();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(dataUrl, PHOTO_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
    try { localStorage.removeItem(LEGACY_LS_KEY); } catch {}
    return true;
  }
  if (dataUrl && dataUrl.length <= MAX_LS_FALLBACK_LEN) {
    try { localStorage.setItem(LEGACY_LS_KEY, dataUrl); return true; } catch {}
  }
  return false;
}

export async function loadStandPhoto() {
  const db = await openMediaDb();
  if (db) {
    const stored = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(PHOTO_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    if (stored) return stored;
  }
  try {
    const legacy = localStorage.getItem(LEGACY_LS_KEY);
    if (legacy && db) {
      await saveStandPhoto(legacy);
      return legacy;
    }
    return legacy;
  } catch { return null; }
}

export async function deleteStandPhoto() {
  try { localStorage.removeItem(LEGACY_LS_KEY); } catch {}
  const db = await openMediaDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(PHOTO_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

export async function compressImageToJpeg(file, maxDim = 1600, quality = 0.78) {
  if (!file || !String(file.type || '').startsWith('image/')) {
    throw new Error('Выберите файл изображения (JPEG, PNG, WebP).');
  }
  const rawUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
    reader.readAsDataURL(file);
  });
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(rawUrl); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}
