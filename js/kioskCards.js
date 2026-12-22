import { escapeHtml } from './attendanceUtils.js';
// ==========================================================================
// KIOSK CARDS & SCHEDULE RENDERERS (Отрисовка карточек табло, пар и групп)
// ==========================================================================
import { DAY_NAMES } from './state.js';
import { formatLessonTime } from './scheduleDates.js';
import { lessonSlot } from './scheduleSlots.js';
import { formatKioskSubject } from './kioskSubjects.js';
import {
  getLiveSchedule,
  getBellsSchedule,
  getCurrentBellStatus,
} from './kioskData.js';

export { formatKioskSubject };

const subgroupBadge = (lesson) => lesson.subgroup
  ? `<span class="kiosk-subgroup-badge">${escapeHtml(lesson.subgroup)} п/г</span>`
  : '';

export function renderKioskLiveCards() {
  const container = document.getElementById('kioskLiveGrid');
  const titleEl = document.getElementById('kioskLiveTitle');
  if (!container) return;

  const bells = getBellsSchedule();
  const { bellStatus, targetLessonNum, lessons } = getLiveSchedule(new Date());

  if (titleEl) {
    if (bellStatus.status === 'lesson') {
      titleEl.textContent = `Пары прямо сейчас (${targetLessonNum}-я пара • ${bellStatus.bell?.startTime || ''} - ${bellStatus.bell?.endTime || ''}):`;
    } else if (bellStatus.status === 'break') {
      titleEl.textContent = `Следующие пары (${targetLessonNum}-я пара • начнётся в ${bellStatus.bell?.startTime || ''}):`;
    } else if (bellStatus.status === 'before' && targetLessonNum) {
      titleEl.textContent = `Первые пары сегодня (${targetLessonNum}-я пара • в ${bellStatus.bell?.startTime || ''}):`;
    } else if (bellStatus.status === 'after') {
      titleEl.textContent = 'Занятия на сегодня завершены:';
    } else if (bellStatus.status === 'weekend') {
      titleEl.textContent = 'Сегодня выходной день:';
    } else {
      titleEl.textContent = 'Расписание на сегодня:';
    }
  }

  if (lessons.length === 0) {
    const emptyTitle = bellStatus.status === 'after'
      ? 'Все занятия на сегодня окончены'
      : bellStatus.status === 'weekend'
      ? 'Сегодня выходной день'
      : 'Сейчас пары не проводятся';
    container.innerHTML = `
      <div class="kiosk-empty-box kiosk-empty-span-full">
        <div class="kiosk-empty-icon">${bellStatus.status === 'weekend' ? '🏖' : bellStatus.status === 'after' ? '✓' : '☕'}</div>
        <div class="kiosk-empty-title">${emptyTitle}</div>
        <p class="kiosk-empty-text">Выберите группу или преподавателя в нижнем меню, чтобы посмотреть расписание на день.</p>
      </div>`;
    return;
  }

  container.innerHTML = lessons.map((l) => {
    const fullSubj = formatKioskSubject(l.subject);
    const slot = lessonSlot(l, bells);
    const lessonTag = l.fixedTime ? 'По времени' : `#${escapeHtml(l.lessonNumber)} пара`;
    return `
    <div class="kiosk-live-card">
      <div class="kiosk-live-header">
        <span class="kiosk-group-badge">Группа ${escapeHtml(l.group || '—')}</span>
        ${subgroupBadge(l)}
        <span class="kiosk-room-badge">📍 ${escapeHtml(l.classroom || 'Кабинет не указан')}</span>
      </div>
      <h3 class="kiosk-live-subject" title="${escapeHtml(fullSubj)}">${escapeHtml(fullSubj)}</h3>
      <div class="kiosk-live-teacher">
        <span>👨‍🏫</span>
        <span>${escapeHtml(l.teacher)}</span>
      </div>
      <div class="kiosk-live-time">
        <span>⏰ ${escapeHtml(formatLessonTime(slot))}</span>
        <span class="kiosk-lesson-num">${lessonTag}</span>
      </div>
    </div>`;
  }).join('');
}

export function renderKioskGroupsGrid(grid, groups, status) {
  if (!grid) return;
  if (!groups?.length) {
    if (status === 'error') {
      grid.innerHTML = `<div class="kiosk-empty-box kiosk-empty-span-full"><div class="kiosk-empty-icon">⚠️</div><div class="kiosk-empty-title">Не удалось загрузить группы</div><div class="kiosk-empty-text">Проверьте подключение к сети и попробуйте снова.</div><button type="button" class="kiosk-retry-btn" data-kiosk-retry="groups">↻ Повторить</button></div>`;
    } else {
      grid.innerHTML = `<div class="kiosk-empty-box kiosk-empty-span-full"><div class="kiosk-empty-icon">⏳</div><div class="kiosk-empty-title">Загрузка групп...</div><div class="kiosk-empty-text">Данные расписания обновляются...</div></div>`;
    }
    return;
  }
  grid.innerHTML = groups.map((g) => `<button type="button" class="kiosk-group-tile" data-group="${escapeHtml(g)}"><span class="kiosk-group-tile-sub">Группа</span><span class="kiosk-group-tile-name">${escapeHtml(g)}</span></button>`).join('');
}

export function renderKioskTeachersGrid(grid, teachers, status) {
  if (!grid) return;
  if (!teachers?.length) {
    if (status === 'error') {
      grid.innerHTML = `<div class="kiosk-empty-box kiosk-empty-span-full"><div class="kiosk-empty-icon">⚠️</div><div class="kiosk-empty-title">Не удалось загрузить преподавателей</div><div class="kiosk-empty-text">Проверьте подключение к сети и попробуйте снова.</div><button type="button" class="kiosk-retry-btn" data-kiosk-retry="teachers">↻ Повторить</button></div>`;
    } else {
      grid.innerHTML = `<div class="kiosk-empty-box kiosk-empty-span-full"><div class="kiosk-empty-icon">⏳</div><div class="kiosk-empty-title">Загрузка преподавателей...</div><div class="kiosk-empty-text">Данные расписания обновляются...</div></div>`;
    }
    return;
  }
  grid.innerHTML = teachers.map((t) => `<button type="button" class="kiosk-teacher-tile" data-teacher="${escapeHtml(t)}"><span class="kiosk-teacher-icon">👨‍🏫</span><span class="kiosk-teacher-name">${escapeHtml(t)}</span></button>`).join('');
}

function buildModalLiveBanner(isToday, bellStatus, lessons, entityType) {
  if (!isToday) return '';
  if (bellStatus.status === 'lesson') {
    const liveLesson = lessons.find((l) => !l.fixedTime && l.lessonNumber === bellStatus.currentLessonNum);
    if (liveLesson) {
      const fullSubj = formatKioskSubject(liveLesson.subject);
      const otherInfo = entityType === 'group' ? `Преподаватель: ${liveLesson.teacher}` : `Группа: ${liveLesson.group}`;
      return `<div class="kiosk-live-banner is-active"><span class="kiosk-live-banner-pulse">🔴</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">СЕЙЧАС ИДЁТ ${escapeHtml(bellStatus.currentLessonNum)}-я ПАРА (до ${escapeHtml(bellStatus.bell?.endTime)}, осталось ${escapeHtml(bellStatus.minutesLeft)} мин)</div><div class="kiosk-live-banner-sub"><strong>${escapeHtml(fullSubj)}</strong> • ${escapeHtml(otherInfo)} • 📍 ${escapeHtml(liveLesson.classroom || 'Кабинет не указан')}</div></div></div>`;
    }
    return `<div class="kiosk-live-banner is-idle"><span>☕</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">СЕЙЧАС ИДЁТ ${escapeHtml(bellStatus.currentLessonNum)}-я ПАРА (до ${escapeHtml(bellStatus.bell?.endTime)})</div><div class="kiosk-live-banner-sub">Расписание на сегодня:</div></div></div>`;
  }
  if (bellStatus.status === 'break') {
    const nextLesson = lessons.find((l) => !l.fixedTime && l.lessonNumber === bellStatus.targetLessonNum);
    if (nextLesson) {
      const fullSubj = formatKioskSubject(nextLesson.subject);
      const otherInfo = entityType === 'group' ? `Преподаватель: ${nextLesson.teacher}` : `Группа: ${nextLesson.group}`;
      return `<div class="kiosk-live-banner is-break"><span class="kiosk-live-banner-pulse">⏳</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">СЕЙЧАС ПЕРЕМЕНА (до ${escapeHtml(bellStatus.bell?.startTime)}, осталось ${escapeHtml(bellStatus.minutesLeft)} мин)</div><div class="kiosk-live-banner-sub">СЛЕДУЮЩАЯ ПАРА #${escapeHtml(bellStatus.targetLessonNum)} (в ${escapeHtml(bellStatus.bell?.startTime)}): <strong>${escapeHtml(fullSubj)}</strong> • ${escapeHtml(otherInfo)} • 📍 ${escapeHtml(nextLesson.classroom || 'Кабинет не указан')}</div></div></div>`;
    }
    return `<div class="kiosk-live-banner is-break"><span>⏳</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">СЕЙЧАС ПЕРЕМЕНА (до ${escapeHtml(bellStatus.bell?.startTime)}, осталось ${escapeHtml(bellStatus.minutesLeft)} мин)</div><div class="kiosk-live-banner-sub">Следующая пара по расписанию звонков: #${escapeHtml(bellStatus.targetLessonNum)}.</div></div></div>`;
  }
  if (bellStatus.status === 'before') {
    return `<div class="kiosk-live-banner is-idle"><span>⏰</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">ЗАНЯТИЯ ЕЩЁ НЕ НАЧАЛИСЬ</div><div class="kiosk-live-banner-sub">Первая пара начнётся в ${escapeHtml(bellStatus.bell?.startTime || '08:00')}. Расписание на сегодня:</div></div></div>`;
  }
  if (bellStatus.status === 'after') {
    return `<div class="kiosk-live-banner is-idle"><span>✓</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">ВСЕ ЗАНЯТИЯ НА СЕГОДНЯ ОКОНЧЕНЫ</div><div class="kiosk-live-banner-sub">Вы можете посмотреть расписание на завтра или на всю неделю.</div></div></div>`;
  }
  if (bellStatus.status === 'weekend') {
    return `<div class="kiosk-live-banner is-idle"><span>🏖</span><div class="kiosk-live-banner-content"><div class="kiosk-live-banner-title">СЕГОДНЯ ВЫХОДНОЙ ДЕНЬ</div><div class="kiosk-live-banner-sub">Занятий нет. Посмотрите расписание на завтра или на всю неделю.</div></div></div>`;
  }
  return '';
}

export function renderKioskScheduleModalContent({
  titleBadge,
  titleName,
  entityType,
  lessons,
  activeDayFilter,
  onDayChange,
}) {
  const badgeEl = document.getElementById('kioskModalTypeBadge');
  const titleEl = document.getElementById('kioskModalTitle');
  const bannerContainer = document.getElementById('kioskModalLiveBanner');
  const gridContainer = document.getElementById('kioskModalLessonsGrid');
  const modalWindow = document.getElementById('kioskScheduleModal');
  if (!modalWindow || !gridContainer) return;

  if (badgeEl) badgeEl.textContent = titleBadge;
  if (titleEl) titleEl.textContent = titleName;

  modalWindow.querySelectorAll('.kiosk-day-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-day') === activeDayFilter);
  });

  const bells = getBellsSchedule();
  const bellStatus = getCurrentBellStatus(new Date());
  const isToday = activeDayFilter === 'today';

  if (bannerContainer) bannerContainer.innerHTML = buildModalLiveBanner(isToday, bellStatus, lessons, entityType);

  if (lessons.length === 0) {
    gridContainer.innerHTML = `
      <div class="kiosk-empty-box kiosk-empty-span-full">
        <div class="kiosk-empty-icon">☕</div>
        <div class="kiosk-empty-title">Занятий нет</div>
        <p class="kiosk-empty-text">Для ${escapeHtml(titleName)} в выбранный период (${activeDayFilter === 'today' ? 'сегодня' : activeDayFilter === 'tomorrow' ? 'завтра' : 'на неделю'}) пар не запланировано.</p>
        <div class="kiosk-empty-actions">
          ${activeDayFilter !== 'tomorrow' ? '<button type="button" class="kiosk-day-pill" data-target-day="tomorrow">📅 На завтра</button>' : ''}
          ${activeDayFilter !== 'all' ? '<button type="button" class="kiosk-day-pill" data-target-day="all">🗓 На всю неделю</button>' : ''}
        </div>
      </div>`;
    gridContainer.querySelectorAll('.kiosk-empty-actions button').forEach((btn) => {
      btn.addEventListener('click', () => onDayChange(btn.getAttribute('data-target-day')));
    });
    return;
  }

  gridContainer.innerHTML = lessons.map((l) => {
    const fullSubj = formatKioskSubject(l.subject);
    const slot = lessonSlot(l, bells);
    const isLive = isToday && !l.fixedTime && bellStatus.status === 'lesson' && l.lessonNumber === bellStatus.currentLessonNum;
    const isNext = isToday && !l.fixedTime && bellStatus.status === 'break' && l.lessonNumber === bellStatus.targetLessonNum;
    const cardClass = isLive ? 'kiosk-lesson-card is-live-now' : isNext ? 'kiosk-lesson-card is-next-soon' : 'kiosk-lesson-card';
    const badgeLive = isLive
      ? `<span class="kiosk-live-tag-active">🔴 ИДЁТ СЕЙЧАС</span>`
      : isNext ? `<span class="kiosk-next-tag-active">⏳ СЛЕДУЮЩАЯ ПАРА</span>` : '';
    const lessonTag = l.fixedTime ? 'По времени' : `#${escapeHtml(l.lessonNumber)} пара`;
    const otherInfo = entityType === 'group'
      ? `<span class="kiosk-teacher-name">👨‍🏫 ${escapeHtml(l.teacher)}</span>`
      : `<span class="kiosk-group-badge">Группа ${escapeHtml(l.group)}</span>`;

    return `
      <div class="${cardClass}">
        <div class="kiosk-lesson-card-top">
          <div class="kiosk-lesson-badges-row">
            <span class="kiosk-lesson-badge">${lessonTag}</span>
            ${subgroupBadge(l)}
            ${badgeLive}
          </div>
          <span class="kiosk-lesson-time">${escapeHtml(formatLessonTime(slot))}</span>
          <span class="kiosk-room-badge">📍 ${escapeHtml(l.classroom || 'Кабинет не указан')}</span>
        </div>
        <h3 class="kiosk-lesson-subject" title="${escapeHtml(fullSubj)}">${escapeHtml(fullSubj)}</h3>
        <div class="kiosk-lesson-footer">
          ${otherInfo}
          ${activeDayFilter === 'all' ? `<span class="kiosk-day-badge">${escapeHtml(DAY_NAMES[l.dayOfWeek] || '')}</span>` : ''}
        </div>
      </div>`;
  }).join('');
}

export function renderKioskBellsCards() {
  const container = document.getElementById('kioskBellsContainer');
  if (!container) return;
  const bells = getBellsSchedule();
  const bellStatus = getCurrentBellStatus(new Date());

  container.innerHTML = `
    <div class="kiosk-bells-list">
      ${bells.map((b) => {
        const isActive = bellStatus.status === 'lesson' && bellStatus.currentLessonNum === b.lessonNumber;
        return `
          <div class="kiosk-bell-card ${isActive ? 'active-bell' : ''}">
            <div class="kiosk-bell-num">
              <span>Пара #${escapeHtml(b.lessonNumber)}</span>
              ${isActive ? '<span class="kiosk-bell-live-tag">🔴 ИДЁТ СЕЙЧАС</span>' : ''}
            </div>
            <div class="kiosk-bell-time-range">${escapeHtml(b.startTime)} — ${escapeHtml(b.endTime)}</div>
          </div>`;
      }).join('')}
    </div>`;
}
