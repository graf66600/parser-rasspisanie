import { state } from './state.js';
import { findProgram, lessonType } from './lessonProgress.js';
import { escapeHtml } from './attendanceUtils.js';

// ==========================================================================
// JOURNAL CARD: RENDER INDIVIDUAL LESSON RECORD IN HISTORY
// ==========================================================================

const safeGradeClass = (grade) => ['2', '3', '4', '5'].includes(String(grade)) ? String(grade) : '';
let historyCardCounter = 0;

export function formatShortName(fullName) {
  if (!fullName) return '';
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

export function createHistoryCardElement(entry, { onDelete, onEdit }) {
  const card = document.createElement('div');
  card.className = 'history-card';

  const type = lessonType(entry, findProgram(state.curriculumPrograms, entry.group), state.currentTeacher);
  const typeLabel = { theory: 'Лекция', practice: 'Практика', exam: 'Экзамен' }[type] || 'Тип не указан';
  const typeClass = type === 'theory' ? 'badge-theory' : 'badge-practice';

  const attendance = entry.attendance || {};
  const attendKeys = Object.keys(attendance);

  const absentList = [];
  const excusedList = [];
  const gradeList = [];

  attendKeys.forEach((name) => {
    const att = attendance[name];
    if (!att) return;
    if (att.status === 'absent') absentList.push(name);
    else if (att.status === 'excused') excusedList.push(name);
    if (att.grade && att.grade !== '') gradeList.push({ name, grade: att.grade });
  });

  const totalStudents = attendKeys.length;
  const cardId = `history_entry_${++historyCardCounter}`;
  const isLocked = state.canUseJournal === false || Boolean(state.isGuestMode);

  card.innerHTML = `
    <div class="history-card-top">
      <div class="history-card-date">
        <span class="history-badge-num">${entry.calculatedCourseNum ? `По программе №${escapeHtml(entry.calculatedCourseNum)}` : 'Номер по программе не указан'}</span>
        <span class="history-type-badge ${typeClass}">${typeLabel}</span>
        <span class="history-date-text">${escapeHtml(entry.dateFormatted || entry.date)} (${escapeHtml(entry.lessonNumber)} пара)</span>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="history-group-badge">Гр. ${escapeHtml(entry.group)}${entry.subgroup ? ` (${escapeHtml(entry.subgroup)} п/г)` : ''}</span>
        ${isLocked ? '' : `
          <button type="button" class="history-edit-btn" title="Загрузить пару в форму для просмотра или редактирования">✏️ Изменить</button>
          <button type="button" class="history-del-btn" title="Удалить запись">🗑️</button>
        `}
      </div>
    </div>

    <div class="history-topic">${escapeHtml(entry.topic || 'Без темы')}</div>
    ${entry.notes ? `<div class="history-notes">📝 ${escapeHtml(entry.notes)}</div>` : ''}

    <div class="history-details-summary">
      ${absentList.length > 0 ? `
        <div class="history-tag-row tag-row-absent">
          <span class="tag-title">✕ Не были (${absentList.length}):</span>
          <span class="tag-names">${absentList.map((n) => escapeHtml(formatShortName(n))).join(', ')}</span>
        </div>
      ` : `
        <div class="history-tag-row tag-row-present">
          <span class="tag-title">${totalStudents ? '✓ Все были' : 'Посещаемость не отмечена'}</span>
        </div>
      `}

      ${excusedList.length > 0 ? `
        <div class="history-tag-row tag-row-excused">
          <span class="tag-title">📋 Уважительные (${excusedList.length}):</span>
          <span class="tag-names">${excusedList.map((n) => escapeHtml(formatShortName(n))).join(', ')}</span>
        </div>
      ` : ''}

      ${gradeList.length > 0 ? `
        <div class="history-tag-row tag-row-grades">
          <span class="tag-title">⭐ Оценки (${gradeList.length}):</span>
          <div class="grade-pills-wrap">
            ${gradeList.map((g) => `<span class="history-grade-pill ${safeGradeClass(g.grade) ? `grade-pill-${safeGradeClass(g.grade)}` : ''}">${escapeHtml(formatShortName(g.name))}: <b>${escapeHtml(g.grade)}</b></span>`).join('')}
          </div>
        </div>
      ` : ''}
    </div>

    <div class="history-card-footer">
      <span class="history-stat-all">👥 Всего в записи: <b>${totalStudents}</b></span>
      <button type="button" class="history-expand-btn" data-target="${cardId}" aria-expanded="false" aria-controls="${cardId}">
        <span>Список группы</span>
        <span class="expand-icon">▼</span>
      </button>
    </div>

    <div id="${cardId}" class="history-full-list hidden">
      <div class="history-table-header">
        <span>Студент</span>
        <span>Статус</span>
        <span>Оценка</span>
      </div>
      ${totalStudents === 0 ? '<div class="text-xs text-slate-500 py-2 text-center">Список студентов не был сохранен для этой пары</div>' : ''}
      ${attendKeys.map((name, idx) => {
        const att = attendance[name] || { status: 'present' };
        let statusText = 'Был';
        let statusClass = 'text-emerald-400';
        if (att.status === 'absent') {
          statusText = '✕ Не был';
          statusClass = 'text-rose-400 font-bold';
        } else if (att.status === 'excused') {
          statusText = '📋 Уважит.';
          statusClass = 'text-amber-400 font-medium';
        }
        const gCls = safeGradeClass(att.grade);
        return `
          <div class="history-student-item">
            <span class="item-name"><span class="item-idx">${idx + 1}.</span> ${escapeHtml(name)}</span>
            <span class="item-status ${statusClass}">${statusText}</span>
            <span class="item-grade">${att.grade ? `<b class="${gCls ? `grade-badge-${gCls}` : ''}">${escapeHtml(att.grade)}</b>` : '—'}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;

  card.querySelector('.history-del-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isLocked) return;
    if (typeof onDelete === 'function') onDelete(entry.id);
  });

  card.querySelector('.history-edit-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isLocked) return;
    if (typeof onEdit === 'function') onEdit(entry);
  });

  const expandBtn = card.querySelector('.history-expand-btn');
  const fullList = card.querySelector(`#${cardId}`);
  expandBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!fullList) return;
    const isHidden = fullList.classList.toggle('hidden');
    expandBtn.setAttribute('aria-expanded', String(!isHidden));
    const icon = expandBtn.querySelector('.expand-icon');
    if (icon) icon.textContent = isHidden ? '▼' : '▲';
    expandBtn.classList.toggle('active', !isHidden);
  });

  return card;
}
