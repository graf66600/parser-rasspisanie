// ==========================================================================
import { scheduleDate, scheduleWeekday, shiftScheduleDate } from './scheduleDates.js';
import { rememberScheduleWeek } from './scheduleArchive.js';
import { state } from './state.js';
import { isStaticHost } from './cacheHelper.js';
import { getSessionHeaders } from './supabaseClient.js';
import { compressImageToJpeg, saveStandPhoto, loadStandPhoto, deleteStandPhoto } from './photoStorage.js';
// SCHEDULE UPLOAD VIEW (MULTI-FILE EXCEL, PDF & CAMERA PHOTO SUPPORT)
// ==========================================================================

export async function handleFiles(filesList, onUploadSuccess) {
  const sStatus = document.getElementById('uploadStatusBox');
  if (!sStatus) return;

  if (state.canUseJournal === false || state.isGuestMode) {
    sStatus.classList.remove('hidden');
    sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; font-size: 12px;';
    sStatus.textContent = 'Импорт расписания доступен только владельцу системы.';
    return;
  }

  if (isStaticHost) {
    sStatus.classList.remove('hidden');
    sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #93c5fd; font-size: 12px;';
    sStatus.innerHTML = `
      <div class="font-bold">ℹ️ Демонстрационный режим (GitHub Pages)</div>
      <div class="mt-1 text-slate-300">
        На GitHub Pages серверный парсинг Excel/PDF отключен. Запустите приложение локально (<code>npm start</code>) для автоматической обработки и слияния файлов.
      </div>
    `;
    return;
  }

  const files = Array.from(filesList || []);
  if (files.length === 0) return;
  const maxBytes = 25 * 1024 * 1024;
  const invalidExt = files.find((f) => !/\.(xlsx|xls|pdf)$/i.test(f.name || ''));
  if (invalidExt) {
    sStatus.classList.remove('hidden');
    sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; font-size: 12px;';
    sStatus.textContent = `Недопустимый формат файла: ${invalidExt.name}. Допустимы .xlsx, .xls, .pdf.`;
    return;
  }
  const tooLarge = files.find((f) => f.size > maxBytes);
  if (tooLarge) {
    sStatus.classList.remove('hidden');
    sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; font-size: 12px;';
    sStatus.textContent = `Файл слишком большой (${Math.round(tooLarge.size / 1024 / 1024)} МБ). Максимум — 25 МБ.`;
    return;
  }

  const mergeCheckbox = document.getElementById('mergeScheduleCheckbox');
  const isMerge = mergeCheckbox ? mergeCheckbox.checked : true;
  const mode = isMerge ? 'append' : 'replace';
  const weekStart = document.getElementById('scheduleUploadWeek')?.value;
  if (!weekStart || scheduleWeekday(weekStart) !== 1) {
    sStatus.classList.remove('hidden');
    sStatus.textContent = 'Выберите понедельник той недели, к которой относится расписание.';
    return;
  }

  const fileNames = files.map((f) => f.name).join(', ');
  sStatus.classList.remove('hidden');
  sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(37, 99, 235, 0.15); border: 1px solid rgba(37, 99, 235, 0.3); color: #60a5fa; font-size: 12px;';
  sStatus.textContent = `⏳ Обработка и слияние файлов (${files.length}): ${fileNames}...`;

  try {
    const formData = new FormData();
    formData.append('mode', mode);
    formData.append('weekStart', weekStart);
    formData.append('weekEnd', shiftScheduleDate(weekStart, 5));
    files.forEach((file) => {
      formData.append('files', file, file.name);
    });

    const session = await getSessionHeaders();
    const res = await fetch('./api/upload-schedule', {
      method: 'POST',
      headers: session ? { Authorization: session.Authorization } : {},
      body: formData,
    });

    const data = await res.json().catch(() => ({}));
    if (data.success || data.localSaved) {
      for (const [teacher, lessons] of Object.entries(data.uploadedLessons || {})) {
        rememberScheduleWeek({ teacher, lessons, weekStart, updatedAt: data.updatedAt }, isMerge);
      }
    }
    if (res.ok && data.success) {
      sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; font-size: 12px;';
      const tripCount = data.lessons?.length ?? 0;
      sStatus.innerHTML = `
        <div class="font-bold">✅ Расписание успешно обновлено и объединено!</div>
        <div class="mt-1 text-slate-200">
          Файлов обработано: <b>${data.processedFiles?.length || files.length}</b> • 
          Преподавателей: <b>${data.teachersCount}</b> • 
          Всего пар: <b>${data.totalLessons}</b> • 
          Пар Трипольского: <b>${tripCount}</b>
        </div>
      `;
      if (typeof onUploadSuccess === 'function') onUploadSuccess();
      return;
    }
    if (data.localSaved) {
      sStatus.textContent = data.message;
      if (typeof onUploadSuccess === 'function') onUploadSuccess();
      return;
    }
    sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; font-size: 12px;';
    sStatus.textContent = data.error || data.message || `Ошибка сервера (HTTP ${res.status}).`;
    return;
  } catch (e) {
    console.warn('Серверный API загрузки недоступен:', e);
  }

  sStatus.style.cssText = 'padding: 12px; border-radius: 12px; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24; font-size: 12px;';
  sStatus.innerHTML = `
    <div class="font-bold">ℹ️ Внимание: режим GitHub Pages</div>
    <div class="mt-1 text-slate-300">
      В облачном PWA расписание читается из репозитория. Для применения новых файлов (${files.length} шт.):<br>
      • Запустите локальный сервер: <code>npm run dev</code> или <code>npm start</code>.
    </div>
  `;
}

export function setupPhotoCaptureListeners() {
  const cameraBtn = document.getElementById('openCameraBtn');
  const cameraInput = document.getElementById('cameraPhotoInput');
  const galleryBtn = document.getElementById('openGalleryBtn');
  const galleryInput = document.getElementById('galleryPhotoInput');
  const previewBox = document.getElementById('photoPreviewContainer');
  const previewImg = document.getElementById('photoPreviewImg');
  const previewInfo = document.getElementById('photoPreviewInfo');
  const clearBtn = document.getElementById('clearPhotoBtn');

  // Загружаем сохранённый снимок из IndexedDB (с миграцией из legacy localStorage)
  void loadStandPhoto().then((savedPhoto) => {
    if (savedPhoto && previewBox && previewImg) {
      previewImg.src = savedPhoto;
      previewBox.classList.remove('hidden');
      if (previewInfo) previewInfo.textContent = 'Сохранённый снимок стенда (локально, без распознавания)';
    }
  });

  cameraBtn?.addEventListener('click', () => cameraInput?.click());
  galleryBtn?.addEventListener('click', () => galleryInput?.click());

  async function handlePhotoSelected(file) {
    if (!file) return;
    if (!String(file.type || '').startsWith('image/')) {
      if (previewInfo) previewInfo.textContent = 'Выберите файл изображения.';
      return;
    }
    try {
      const dataUrl = await compressImageToJpeg(file, 1600, 0.78);
      if (previewImg) previewImg.src = dataUrl;
      if (previewBox) previewBox.classList.remove('hidden');
      const approxKb = Math.round((dataUrl.length * 0.75) / 1024);
      const saved = await saveStandPhoto(dataUrl);
      if (previewInfo) {
        previewInfo.textContent = saved
          ? `Снимок: ${file.name || 'камера'} (~${approxKb} КБ, локально)`
          : 'Снимок отображён, но хранилище переполнено.';
      }
    } catch (err) {
      if (previewInfo) previewInfo.textContent = err?.message || 'Ошибка обработки фото.';
    }
  }

  cameraInput?.addEventListener('change', (e) => void handlePhotoSelected(e.target.files?.[0]));
  galleryInput?.addEventListener('change', (e) => void handlePhotoSelected(e.target.files?.[0]));

  clearBtn?.addEventListener('click', () => {
    void deleteStandPhoto();
    if (previewBox) previewBox.classList.add('hidden');
    if (previewImg) previewImg.src = '';
    if (cameraInput) cameraInput.value = '';
    if (galleryInput) galleryInput.value = '';
  });
}

export function setupUploadListeners(onUploadSuccess) {
  const weekInput = document.getElementById('scheduleUploadWeek');
  const today = scheduleDate();
  if (weekInput && !weekInput.value) weekInput.value = shiftScheduleDate(today, 1 - scheduleWeekday(today));
  const sDrop = document.getElementById('scheduleDropZone');
  const sInput = document.getElementById('scheduleFileInput');

  sDrop?.addEventListener('click', () => sInput?.click());

  sInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files, onUploadSuccess);
      e.target.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    sDrop?.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      sDrop.classList.add('border-blue-500', 'bg-blue-950/20');
    });
  });

  ['dragleave', 'drop'].forEach((eventName) => {
    sDrop?.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      sDrop.classList.remove('border-blue-500', 'bg-blue-950/20');
    });
  });

  sDrop?.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (dt && dt.files && dt.files.length > 0) {
      handleFiles(dt.files, onUploadSuccess);
    }
  });

  setupPhotoCaptureListeners();
}
