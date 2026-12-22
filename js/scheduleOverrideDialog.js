// Accessible <dialog> replacing prompt() for lesson cancellations, moves & replacements
import { setLessonOverride } from './bellsPresets.js';

export function openScheduleOverrideDialog(lessonKey, currentOverride, onSaved) {
  document.getElementById('scheduleOverrideDialog')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'scheduleOverrideDialog';
  dialog.className = 'account-dialog';
  dialog.setAttribute('aria-labelledby', 'overrideDialogTitle');

  const curType = currentOverride?.type || 'cancelled';
  dialog.innerHTML = `
    <form method="dialog" class="account-panel" style="min-width: min(320px, 90vw);">
      <h2 id="overrideDialogTitle">Замена / отмена пары</h2>
      <label>Действие
        <select name="type" class="form-input custom-select">
          <option value="cancelled" ${curType === 'cancelled' ? 'selected' : ''}>Отменить пару</option>
          <option value="moved" ${curType === 'moved' ? 'selected' : ''}>Перенести в другой кабинет</option>
          <option value="replaced" ${curType === 'replaced' ? 'selected' : ''}>Замена преподавателя</option>
        </select>
      </label>
      <label data-field="classroom">Новый кабинет
        <input name="classroom" type="text" class="form-input" maxlength="80" placeholder="ауд. 230">
      </label>
      <label data-field="teacher">Преподаватель замены
        <input name="teacher" type="text" class="form-input" maxlength="120" placeholder="Фамилия И.О.">
      </label>
      <label>Причина или комментарий
        <input name="notes" type="text" class="form-input" maxlength="200" placeholder="Необязательно">
      </label>
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:8px;">
        ${currentOverride ? '<button type="button" data-action="clear">Сбросить</button>' : ''}
        <button type="button" data-action="cancel">Отмена</button>
        <button type="submit" value="save">Сохранить</button>
      </div>
    </form>
  `;

  const form = dialog.querySelector('form');
  const typeSel = form.elements.type;
  const roomInput = form.elements.classroom;
  const teacherInput = form.elements.teacher;
  const notesInput = form.elements.notes;
  roomInput.value = currentOverride?.classroom || '';
  teacherInput.value = currentOverride?.teacher || '';
  notesInput.value = currentOverride?.notes || '';

  const syncFields = () => {
    const t = typeSel.value;
    dialog.querySelector('[data-field="classroom"]').hidden = t !== 'moved';
    dialog.querySelector('[data-field="teacher"]').hidden = t !== 'replaced';
  };
  typeSel.addEventListener('change', syncFields);
  syncFields();

  dialog.querySelector('[data-action="cancel"]')?.addEventListener('click', () => dialog.close('cancel'));
  dialog.querySelector('[data-action="clear"]')?.addEventListener('click', () => {
    setLessonOverride(lessonKey, null);
    dialog.close('clear');
    onSaved?.();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = typeSel.value;
    const notes = notesInput.value.trim();
    if (t === 'cancelled') {
      setLessonOverride(lessonKey, { type: 'cancelled', notes });
    } else if (t === 'moved') {
      const classroom = roomInput.value.trim();
      if (!classroom) { roomInput.focus(); return; }
      setLessonOverride(lessonKey, { type: 'moved', classroom, notes });
    } else if (t === 'replaced') {
      const teacher = teacherInput.value.trim();
      if (!teacher) { teacherInput.focus(); return; }
      setLessonOverride(lessonKey, { type: 'replaced', teacher, notes });
    }
    dialog.close('save');
    onSaved?.();
  });

  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
}
