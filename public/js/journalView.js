import { readAccountValue, writeAccountValue } from './accountStorage.js';
// ==========================================================================
// JOURNAL VIEW: LESSON ENTRY, TOPIC AUTOFILL & FORM LOGIC
// ==========================================================================
import { scheduleOnDate, findProgram, lessonType, solePracticeSubgroup, normalizeGroup, isPlaceholderSubject, programMatchesSubject } from './lessonProgress.js';
import { state } from './state.js';
import { scheduleDate } from './scheduleDates.js';
import { findDatedLesson } from './scheduleArchive.js';
import { getRecommendedLesson, renderTopicSuggestions } from './topicHelper.js';
import { renderJournalStats } from './journalStats.js';
import { updateJournalStudents } from './journalAttendance.js';
import { loadJournalHistory, renderJournalHistory, deleteJournalEntry } from './journalHistory.js';
import { loadEntryToForm, findExistingJournalEntry } from './journalEdit.js';
import { enqueueJournalEntry, flushSyncQueue } from './syncQueue.js';
import { clearJournalTombstone } from './syncStorage.js';
import { captureJournalMarks, boundJournalEntry, getJournalDraft, resetJournalDraft, markJournalMarksEdited } from './journalDraft.js';
import { mergeJournalEntry } from './journalMerge.js';
import { ensureJournalRecovery, archiveJournalConflicts, readLocalJournal } from './journalRecovery.js';
import { markJournalClean, markJournalDirty, isJournalDirty } from './formGuard.js';
import { showInAppToast } from './notificationToast.js';
const notify = (msg, icon = 'ℹ️') => showInAppToast({ title: 'Журнал', body: msg, icon, duration: 4000 });

export { updateJournalStudents, loadJournalHistory, renderJournalHistory, deleteJournalEntry };
export { loadEntryToForm, findExistingJournalEntry };

export function autoFillTopicForGroup(group, lessonNum) {
  if (!group) group = document.getElementById('journalGroupSelect')?.value;
  if (!group) return;

  const date = document.getElementById('journalDateInput')?.value || scheduleDate();
  const topicInput = document.getElementById('journalTopicInput');
  const notesInput = document.getElementById('journalNotesInput');
  const courseBadge = document.getElementById('coursePairBadge');

  renderTopicSuggestions(group, (chosenTopic, chosenHw, chosenNum, chosenType) => {
    if (topicInput) topicInput.value = chosenTopic;
    if (notesInput && chosenHw) notesInput.value = chosenHw;
    if (courseBadge && chosenNum) {
      const typeLbl = chosenType === 'theory' ? 'Лекция' : chosenType === 'exam' ? 'Аттестация' : 'Практика';
      courseBadge.textContent = `${typeLbl} №${chosenNum} (по программе)`;
    }
    markJournalDirty();
  });

  const rec = getRecommendedLesson(group, lessonNum, date, { subgroup: document.getElementById('journalSubgroupSelect')?.value });
  if (rec?.text) {
    if (topicInput) topicInput.value = rec.text;
    if (notesInput) notesInput.value = rec.homework || '';
    if (courseBadge) {
      const typeLabel = rec.type === 'theory' ? 'Лекция' : 'Практика';
      courseBadge.textContent = rec.number
        ? `${typeLabel} №${rec.number} (${rec.estimated ? 'предварительно, по доступным записям' : 'по программе'})`
        : 'Номер по программе не указан';
    }
  } else {
    const foundLesson = findDatedLesson(state, group, lessonNum, date, document.getElementById('journalSubgroupSelect')?.value);
    if (topicInput) topicInput.value = foundLesson?.subject ? `Тема: ${foundLesson.subject}` : 'Тема занятия';
    if (notesInput) notesInput.value = '';
    if (courseBadge) courseBadge.textContent = rec?.completed ? 'Список тем исчерпан — проверьте программу' : 'Уточните тип и тему занятия';
    document.getElementById('topicSuggestions')?.classList.add('hidden');
  }
  renderJournalStats(group);
}

function setBulkAttendance(status, badgeClass, badgeText) {
  if (state.isGuestMode || state.canUseJournal === false) return;
  document.querySelectorAll('#journalStudentsList .student-row').forEach((row) => {
    row.querySelectorAll('.status-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-val') === status));
    const badge = row.querySelector('[data-badge]');
    if (badge) { badge.className = badgeClass; badge.textContent = badgeText; }
  });
  captureJournalMarks();
  markJournalDirty();
  markJournalMarksEdited();
}

export function setupJournalListeners() {
  const groupSel = document.getElementById('journalGroupSelect');
  const lessonSel = document.getElementById('journalLessonNumSelect');
  const topicInput = document.getElementById('journalTopicInput');
  const suggestionsBox = document.getElementById('topicSuggestions');
  const subgSel = document.getElementById('journalSubgroupSelect');
  const dateInput = document.getElementById('journalDateInput');

  const prev = { group: groupSel?.value || '', lesson: lessonSel?.value || '', sub: subgSel?.value || 'all', date: dateInput?.value || '' };
  const rememberPrev = () => {
    prev.group = groupSel?.value || ''; prev.lesson = lessonSel?.value || '';
    prev.sub = subgSel?.value || 'all'; prev.date = dateInput?.value || '';
  };
  const confirmSwitch = (control, key) => {
    if (isJournalDirty() && !confirm('⚠️ Есть несохранённые изменения в журнале.\nПереключиться без сохранения?')) {
      if (control) control.value = prev[key];
      return false;
    }
    markJournalClean();
    resetJournalDraft();
    return true;
  };
  const reloadSelection = () => {
    const group = groupSel?.value;
    if (!group) return;
    const existing = findExistingJournalEntry(group, lessonSel?.value, dateInput?.value, subgSel?.value);
    if (existing) loadEntryToForm(existing);
    else {
      document.getElementById('journalEditNotice')?.classList.add('hidden');
      updateJournalStudents();
      autoFillTopicForGroup(group, lessonSel?.value);
    }
    rememberPrev();
  };

  groupSel?.addEventListener('change', () => {
    if (!confirmSwitch(groupSel, 'group')) return;
    if (subgSel) subgSel.value = solePracticeSubgroup(state, groupSel.value) || 'all';
    reloadSelection();
  });
  lessonSel?.addEventListener('change', () => { if (confirmSwitch(lessonSel, 'lesson')) reloadSelection(); });
  subgSel?.addEventListener('change', () => {
    const loaded = getJournalDraft().entry;
    if (loaded && !Number(loaded.subgroup)) {
      captureJournalMarks();
      updateJournalStudents();
      renderJournalStats(groupSel?.value);
      rememberPrev();
      return;
    }
    if (confirmSwitch(subgSel, 'sub')) reloadSelection();
  });
  dateInput?.addEventListener('change', () => { if (confirmSwitch(dateInput, 'date')) reloadSelection(); });
  topicInput?.addEventListener('click', () => suggestionsBox?.classList.toggle('hidden'));
  document.getElementById('todayDateBtn')?.addEventListener('click', () => {
    if (!dateInput || !confirmSwitch(dateInput, 'date')) return;
    dateInput.value = scheduleDate();
    reloadSelection();
  });
  document.getElementById('markAllPresentBtn')?.addEventListener('click', () => setBulkAttendance('present', 'student-badge badge-present', 'Был'));
  document.getElementById('resetAttendanceBtn')?.addEventListener('click', () => setBulkAttendance('absent', 'student-badge badge-absent', '✕ Не был'));
  document.getElementById('autoFillTopicBtn')?.addEventListener('click', () => {
    autoFillTopicForGroup(groupSel?.value, lessonSel?.value);
    suggestionsBox?.classList.remove('hidden');
  });
  document.getElementById('saveJournalBtn')?.addEventListener('click', async () => { await saveCurrentJournalEntry({ silent: false }); });
}

export async function saveCurrentJournalEntry({ silent = false } = {}) {
  const group = document.getElementById('journalGroupSelect')?.value;
  if (!group?.trim()) {
    if (!silent) notify('Выберите группу перед сохранением.', '⚠️');
    return { saved: false, reason: 'missing-group' };
  }
  if (state.isGuestMode || state.canUseJournal === false) {
    if (!silent) notify('Для изменения отметок войдите как преподаватель.', '🔒');
    return { saved: false, reason: 'guest' };
  }
  const lessonNumber = Number(document.getElementById('journalLessonNumSelect')?.value || 1);
  const date = document.getElementById('journalDateInput')?.value || scheduleDate();
  const topic = (document.getElementById('journalTopicInput')?.value || '').trim() || 'Без темы';
  const notes = document.getElementById('journalNotesInput')?.value || '';
  const currentTeacher = state.currentTeacher || 'Преподаватель';
  const subgroupSel = document.getElementById('journalSubgroupSelect')?.value;
  const loaded = getJournalDraft().entry;
  const selectedSubgroup = (subgroupSel === '1' || subgroupSel === '2') ? Number(subgroupSel) : null;
  const subgroupVal = loaded ? Number(loaded.subgroup) || null : selectedSubgroup;
  const dayLessons = scheduleOnDate(state, date).filter(l => normalizeGroup(l.group) === normalizeGroup(group) && Number(l.lessonNumber) === lessonNumber);
  const foundLesson = dayLessons.find(l => (Number(l.subgroup) || null) === subgroupVal) || findDatedLesson(state, group, lessonNumber, date, subgroupVal) || dayLessons[0];
  const existing = loaded || boundJournalEntry(group, lessonNumber, date, subgroupSel) || findExistingJournalEntry(group, lessonNumber, date, subgroupSel);
  const program = findProgram(state.curriculumPrograms, group);
  const existingSubject = existing?.subject && !isPlaceholderSubject(existing.subject) ? existing.subject : '';
  const scheduleSubject = foundLesson?.subject && !isPlaceholderSubject(foundLesson.subject) ? foundLesson.subject : '';
  const rootSubject = state.schedule?.subject && !isPlaceholderSubject(state.schedule.subject) ? state.schedule.subject : '';
  const programSubject = program && (!rootSubject || programMatchesSubject(program, rootSubject)) ? program.title : '';
  const currentSubject = existingSubject || scheduleSubject || programSubject || rootSubject || '';
  const rec = getRecommendedLesson(group, lessonNumber, date, { subgroup: subgroupSel, subject: currentSubject });
  const selectedLesson = program?.lessons?.find(l => (l.text || l.topic) === topic);
  const entryType = selectedLesson?.type || (rec?.text === topic ? rec.type : null) || existing?.type
    || lessonType({ group, date, topic, subject: currentSubject }, program, currentTeacher) || 'other';
  const courseLessonNumber = rec?.text === topic ? rec.number : selectedLesson
    ? program.lessons.filter(l => l.type === selectedLesson.type).indexOf(selectedLesson) + 1 : existing?.courseLessonNumber ?? null;

  const subg = subgroupVal ? `_sub${subgroupVal}` : '';
  const entryId = existing?.id || `${group}${subg}_${date}_${lessonNumber}_${encodeURIComponent(currentTeacher)}`;

  let saved;
  try { saved = readLocalJournal(); } catch {
    if (!silent) notify('Локальный журнал повреждён. Скачайте резервную копию перед сохранением.', '⚠️');
    return { saved: false, reason: 'storage' };
  }
  const collision = !existing ? saved.find((e) => e.id === entryId) : null;
  const baseEntry = existing || collision || null;
  const latest = baseEntry?.id ? (state.journalEntries || []).find((e) => e.id === baseEntry.id) : undefined;
  const reconciled = mergeJournalEntry({ ...(baseEntry || {}), attendance: captureJournalMarks() }, latest, baseEntry || undefined, true);
  if (reconciled.fields.length) {
    archiveJournalConflicts([{ id: entryId, local: reconciled.entry, remote: latest, fields: reconciled.fields, paths: reconciled.paths }]);
  }
  const entry = {
    ...(baseEntry || {}),
    id: entryId, date, dateFormatted: baseEntry?.dateFormatted || date, group, subgroup: subgroupVal,
    teacher: currentTeacher, subject: currentSubject, lessonNumber, courseLessonNumber,
    type: entryType, topic, notes, attendance: reconciled.entry.attendance,
  };
  const idx = saved.findIndex((e) => e.id === entry.id);
  if (idx !== -1) saved[idx] = entry; else saved.push(entry);
  try {
    ensureJournalRecovery();
    enqueueJournalEntry(entry);
    clearJournalTombstone(entry.id);
    writeAccountValue('pwa_journal', JSON.stringify(saved));
  } catch {
    if (!silent) notify('Не удалось сохранить занятие на устройстве. Освободите место и повторите сохранение.', '⚠️');
    return { saved: false, reason: 'storage' };
  }
  state.journalEntries = saved;
  markJournalClean();
  void flushSyncQueue();
  loadEntryToForm(entry);
  renderJournalHistory();
  if (!silent) notify(`Занятие (${currentTeacher}) сохранено на устройстве.`, '✅');
  return { saved: true, entry };
}
