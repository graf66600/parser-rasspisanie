import { escapeHtml } from './attendanceUtils.js';
// ==========================================================================
// SCHEDULE VIEW & BELLS RENDERING
// ==========================================================================
import { DAY_NAMES, state } from './state.js';
import {
  formatLessonTime, formatScheduleDate, formatWeekPeriod, scheduleDate, scheduleWeek,
  scheduleWeekday, scheduleCoversDate, shiftScheduleDate,
} from './scheduleDates.js';
import { getRecommendedLesson } from './topicHelper.js';
import { renderScheduleCompletion } from './scheduleCompletionView.js';
import { overrideKey, lessonSlot } from './scheduleSlots.js';
import {
  getScheduleOverrides,
  setLessonOverride,
  renderBellsPresetSelector,
  initBellsPreset,
} from './bellsPresets.js';



function renderCalendar(week, today) {
  const period = document.getElementById('scheduleWeekPeriod');
  if (!period) return;
  period.textContent = state.schedule?.lessons ? formatWeekPeriod(week) : '';
  document.querySelectorAll('.day-btn').forEach(btn => {
    const day = btn.dataset.day;
    const relative = day === 'today' || day === 'tomorrow';
    const date = relative ? shiftScheduleDate(today, day === 'tomorrow' ? 1 : 0)
      : week.weekStart && shiftScheduleDate(week.weekStart, Number(day) - 1);
    const time = btn.querySelector('time');
    btn.setAttribute('aria-pressed', String(day === String(state.activeDay)));
    if (!date) {
      time.textContent = '';
      time.removeAttribute('datetime');
      return;
    }
    time.dateTime = date;
    time.textContent = relative ? formatScheduleDate(date, false) : date.slice(-2);
  });
}

function formatLessonsCount(count) {
  if (count === 0) return '0 пар';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} пара`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} пары`;
  return `${count} пар`;
}

export function renderSchedule(onOpenJournal) {
  const container = document.getElementById('scheduleLessonsList') || document.getElementById('lessonsList');
  if (!container) return;

  initBellsPreset();
  renderBellsPresetSelector('bellsPresetContainer', () => renderSchedule(onOpenJournal));
  const today = scheduleDate();
  const week = scheduleWeek(state.schedule);
  renderCalendar(week, today);
  renderScheduleCompletion();

  if (!state.schedule?.lessons) {
    container.innerHTML = `
      <div class="space-y-3">
        <div class="skeleton-card">
          <div class="skeleton-header">
            <div class="skeleton-pill" style="width: 36px; height: 36px; border-radius: 10px;"></div>
            <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
              <div class="skeleton-line" style="width: 45%; height: 12px; border-radius: 6px;"></div>
              <div class="skeleton-line" style="width: 75%; height: 16px; border-radius: 6px;"></div>
            </div>
            <div class="skeleton-pill" style="width: 52px; height: 24px; border-radius: 8px;"></div>
          </div>
          <div class="skeleton-line" style="width: 90%; height: 14px; margin-top: 14px; border-radius: 6px;"></div>
        </div>
      </div>
    `;
    return;
  }

  const activeDay = state.activeDay || 'all';
  const relative = activeDay === 'today' || activeDay === 'tomorrow';
  const date = activeDay === 'tomorrow' ? shiftScheduleDate(today, 1) : today;
  const day = relative ? scheduleWeekday(date) : Number(activeDay);
  const titleEl = document.getElementById('scheduleDayTitle');
  const countEl = document.getElementById('scheduleTotalLessons');
  if (titleEl) titleEl.textContent = activeDay === 'all' ? 'Вся неделя' : (DAY_NAMES[day] || 'День');

  const weekStart = week.weekStart || shiftScheduleDate(date, 1 - scheduleWeekday(date));
  const selectedDate = relative || activeDay === 'all' ? date : shiftScheduleDate(weekStart, day - 1);
  if (activeDay !== 'all' && !scheduleCoversDate(week, selectedDate)) {
    if (countEl) countEl.textContent = '';
    container.innerHTML = '<div class="empty-state"><div class="empty-title">Расписание на эту дату не опубликовано</div></div>';
    return;
  }

  const filtered = activeDay === 'all' ? state.schedule.lessons
    : state.schedule.lessons.filter((lesson) => Number(lesson.dayOfWeek) === day);
  if (countEl) {
    countEl.textContent = formatLessonsCount(filtered.length);
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🏖️</div>
        <div class="empty-title">Занятий нет</div>
        <div class="empty-desc">В этот день у преподавателя нет запланированных пар в расписании</div>
      </div>
    `;
    return;
  }

  container.innerHTML = '';
  const overrides = getScheduleOverrides();
  const canEditJournal = state.canUseJournal !== false && !state.isGuestMode;
  filtered.forEach((lesson) => {
    const card = document.createElement('div');
    card.className = 'lesson-card';

    const dayPrefix = activeDay === 'all'
      ? `<span class="lesson-day-badge">${DAY_NAMES[lesson.dayOfWeek]?.slice(0, 2) || ''}</span>`
      : '';

    const lessonDate = shiftScheduleDate(weekStart, Number(lesson.dayOfWeek) - 1);
    const rec = getRecommendedLesson(lesson.group, lesson.lessonNumber, lessonDate, lesson);

    const lessonTime = formatLessonTime(lessonSlot(lesson, state.bells));

    const lessonKey = overrideKey(lesson, lessonDate, state.currentTeacher, week, overrides);
    const override = overrides[lessonKey];

    let overrideBanner = '';
    if (override?.type === 'cancelled') {
      overrideBanner = `
        <div class="px-3 py-1.5 mb-2 bg-red-950/80 border border-red-700/60 rounded-xl text-red-200 text-xs flex items-center justify-between">
          <span>🚫 <b>Пара отменена</b>${override.notes ? `: ${escapeHtml(override.notes)}` : ''}</span>
          <button type="button" class="clear-override-btn text-[11px] underline text-red-300 cursor-pointer" data-key="${escapeHtml(lessonKey)}">Сбросить</button>
        </div>
      `;
    } else if (override?.type === 'moved') {
      overrideBanner = `
        <div class="px-3 py-1.5 mb-2 bg-amber-950/80 border border-amber-700/60 rounded-xl text-amber-200 text-xs flex items-center justify-between">
          <span>🔄 <b>Перенос</b>: ${escapeHtml(override.classroom || '')}${override.notes ? ` (${escapeHtml(override.notes)})` : ''}</span>
          <button type="button" class="clear-override-btn text-[11px] underline text-amber-300 cursor-pointer" data-key="${escapeHtml(lessonKey)}">Сбросить</button>
        </div>
      `;
    } else if (override?.type === 'replaced') {
      overrideBanner = `
        <div class="px-3 py-1.5 mb-2 bg-purple-950/80 border border-purple-700/60 rounded-xl text-purple-200 text-xs flex items-center justify-between">
          <span>⚠️ <b>Замена</b>: ${escapeHtml(override.teacher || '')}${override.notes ? ` (${escapeHtml(override.notes)})` : ''}</span>
          <button type="button" class="clear-override-btn text-[11px] underline text-purple-300 cursor-pointer" data-key="${escapeHtml(lessonKey)}">Сбросить</button>
        </div>
      `;
    }

    const groupText = lesson.group ? `${lesson.group}${lesson.subgroup ? ` (${lesson.subgroup} п/г)` : ''}` : '';
    const classroomText = override?.type === 'moved' ? `${override.classroom} (перенос)` : (lesson.classroom || 'Кабинет не указан');

    const topicPreview = rec?.text ? `
      <div class="lesson-topic-preview">
        <span class="topic-label">${rec.type === 'theory' ? 'Лекция' : 'Практика'}${rec.number ? ` №${escapeHtml(rec.number)}` : ''}${rec.estimated ? ' (предварительно)' : ''}${rec.topicUnverified ? ' • тема требует сверки с КТП' : ''}:</span>
        <span class="topic-text">${escapeHtml(rec.text)}</span>
      </div>
    ` : '';

    card.innerHTML = `
      ${overrideBanner}
      <div class="lesson-card-header">
        <div class="lesson-main-info">
          <div class="lesson-num-badge">#${escapeHtml(lesson.lessonNumber)}</div>
          <div class="lesson-title-box">
            <div class="lesson-time-row">
              ${dayPrefix}
              <span class="lesson-time">${escapeHtml(lessonTime)}</span>
            </div>
            <h3 class="lesson-subject">${escapeHtml(lesson.subject)}</h3>
          </div>
        </div>

        ${groupText ? `<span class="lesson-group-badge">${escapeHtml(groupText)}</span>` : ''}
      </div>

      ${topicPreview}

      <div class="lesson-card-footer">
        <div class="lesson-classroom flex items-center gap-1.5">
          <span class="classroom-icon">📍</span>
          <span class="classroom-text">${escapeHtml(classroomText)}</span>
          ${canEditJournal ? `<button type="button" class="lesson-override-btn text-[10px] text-slate-400 hover:text-amber-300 px-2 py-0.5 rounded-md border border-slate-700/60 transition cursor-pointer" data-key="${escapeHtml(lessonKey)}" title="Указать замену или отмену пары">⚡ Замена</button>` : ''}
        </div>
        ${canEditJournal ? `<button class="open-journal-btn"
          data-group="${escapeHtml(lesson.group || '')}"
          data-lesson="${escapeHtml(lesson.lessonNumber)}"
          data-subgroup="${escapeHtml(lesson.subgroup || '')}"
          data-date="${escapeHtml(lessonDate)}"
          title="Открыть эту пару в журнале">
          <span>📝 В журнал</span>
        </button>` : ''}
      </div>
    `;

    container.appendChild(card);
  });

  document.querySelectorAll('.open-journal-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.getAttribute('data-group');
      const lessonNum = btn.getAttribute('data-lesson');
      const date = btn.getAttribute('data-date');
      const subgroup = btn.getAttribute('data-subgroup');
      if (typeof onOpenJournal === 'function') {
        onOpenJournal(group, lessonNum, date, subgroup);
      }
    });
  });

  document.querySelectorAll('.lesson-override-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.getAttribute('data-key');
      const action = prompt('Управление заменой / отменой пары:\n1 — Отменить пару\n2 — Перенести в другой кабинет\n3 — Замена преподавателя\n0 — Сбросить замену');
      if (action === '1') {
        const reason = prompt('Причина или комментарий (необязательно):', 'по расписанию');
        setLessonOverride(key, { type: 'cancelled', notes: reason });
        renderSchedule(onOpenJournal);
      } else if (action === '2') {
        const room = prompt('Новый кабинет:', 'ауд. 230');
        if (room) {
          setLessonOverride(key, { type: 'moved', classroom: room });
          renderSchedule(onOpenJournal);
        }
      } else if (action === '3') {
        const teacher = prompt('ФИО преподавателя замены:');
        if (teacher) {
          setLessonOverride(key, { type: 'replaced', teacher });
          renderSchedule(onOpenJournal);
        }
      } else if (action === '0') {
        setLessonOverride(key, null);
        renderSchedule(onOpenJournal);
      }
    });
  });

  document.querySelectorAll('.clear-override-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.getAttribute('data-key');
      setLessonOverride(key, null);
      renderSchedule(onOpenJournal);
    });
  });
}

export function setupDayFilterButtons(onDayChanged) {
  let today = scheduleDate();
  const refreshDay = () => {
    const current = scheduleDate();
    if (current === today) return renderScheduleCompletion();
    today = current;
    onDayChanged?.();
  };
  document.addEventListener('visibilitychange', refreshDay);
  setInterval(refreshDay, 60000);
  document.querySelectorAll('.day-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeDay = btn.getAttribute('data-day');
      if (typeof onDayChanged === 'function') onDayChanged();
    });
  });
}

export function renderBells() {
  const container = document.getElementById('bellsList');
  if (!container || !state.bells) return;
  container.innerHTML = '';
  state.bells.forEach((bell) => {
    const item = document.createElement('div');
    item.className = 'bell-item';
    item.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px;">
        <span class="bell-badge">${escapeHtml(bell.lessonNumber)}</span>
        <span style="font-weight: 600; color: #f1f5f9;">${escapeHtml(bell.lessonNumber)} пара</span>
      </div>
      <span class="bell-time-badge">${escapeHtml(bell.startTime)} — ${escapeHtml(bell.endTime)}</span>
    `;
    container.appendChild(item);
  });
}
