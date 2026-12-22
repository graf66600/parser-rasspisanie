import { state } from './state.js';
import { formatScheduleDate } from './scheduleDates.js';
import { savedTeacherWeeks } from './scheduleArchive.js';
import { getScheduleOverrides } from './bellsPresets.js';
import { scheduleCompletion } from './scheduleCompletion.js';

function markDay(button, stats) {
  if (!stats) {
    delete button.dataset.completion;
    button.removeAttribute('title');
    button.removeAttribute('aria-label');
    return;
  }
  const { status, saved, total, missing } = stats;
  const detail = status === 'missing' ? ' · Без записи: ' + missing
    : status === 'pending' ? ' · Есть предстоящие или текущие пары' : ' · Всё заполнено';
  button.dataset.completion = status;
  button.title = 'В журнале: ' + saved + ' из ' + total + detail;
  button.setAttribute('aria-label', button.textContent.trim() + '. ' + button.title);
}

function rowFor(lesson) {
  const { group, lessonNumber, date, startTime, subgroup, subject } = lesson;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'missing-lesson';
  Object.assign(button.dataset, { group, lessonNumber, date, subgroup });
  const info = document.createElement('span');
  const heading = document.createElement('strong');
  heading.textContent = [formatScheduleDate(date, false), 'Пара ' + lessonNumber, startTime].filter(Boolean).join(' · ');
  const description = document.createElement('span');
  description.textContent = [group, subgroup && subgroup + ' п/г', subject].filter(Boolean).join(' · ');
  info.append(heading, description);
  const action = document.createElement('span');
  action.textContent = 'В журнал →';
  button.append(info, action);
  return button;
}

let previousList;
export function renderScheduleCompletion() {
  const panel = document.getElementById('scheduleCompletion');
  if (!panel) return;
  const list = document.getElementById('missingLessonsList');
  const teacher = state.currentTeacher;
  panel.hidden = Boolean(state.isGuestMode || state.canUseJournal === false || !teacher);
  const { days, missing } = panel.hidden ? { days: new Map(), missing: [] }
    : scheduleCompletion(state, savedTeacherWeeks(teacher), getScheduleOverrides());
  for (const button of document.querySelectorAll('.day-btn')) {
    markDay(button, days.get(button.querySelector('time')?.dateTime));
  }
  const signature = JSON.stringify([teacher, panel.hidden, missing]);
  if (signature === previousList) return;
  previousList = signature;
  const details = panel.querySelector('details');
  if (details.dataset.teacher !== teacher || panel.hidden) details.open = false;
  details.dataset.teacher = teacher;
  document.getElementById('missingLessonsCount').textContent = String(missing.length);
  details.classList.toggle('has-missing', missing.length > 0);
  list.replaceChildren(...missing.map(rowFor));
  if (!missing.length) {
    list.textContent = 'В сохранённых расписаниях нет завершённых пар без записи.';
  }
}

export function setupMissingLessons(onOpenJournal) {
  document.getElementById('missingLessonsList')?.addEventListener('click', event => {
    const button = event.target.closest('.missing-lesson');
    if (!button || state.isGuestMode || state.canUseJournal === false) return;
    const { group, lessonNumber, date, subgroup } = button.dataset;
    onOpenJournal(group, lessonNumber, date, subgroup);
  });
}
