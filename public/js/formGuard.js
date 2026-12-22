// ==========================================================================
// FORM GUARD: PREVENT ACCIDENTAL LOSS OF UNSAVED JOURNAL EDITS
// ==========================================================================
import { hasUnsavedJournalMarks } from './journalDraft.js';

const NAV_CONTROL_IDS = new Set([
  'journalGroupSelect',
  'journalLessonNumSelect',
  'journalSubgroupSelect',
  'journalDateInput',
]);

let isFormDirty = false;

export function isJournalDirty() {
  return Boolean(isFormDirty || hasUnsavedJournalMarks());
}

export function markJournalDirty() {
  isFormDirty = true;
}

export function markJournalClean() {
  isFormDirty = false;
}

export function setupFormGuard() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeunload', (e) => {
    if (isJournalDirty()) {
      e.preventDefault();
      e.returnValue = 'У вас есть несохранённые оценки в журнале!';
      return e.returnValue;
    }
  });

  const formEl = document.getElementById('tabJournal');
  if (formEl) {
    formEl.addEventListener('input', (e) => {
      if (NAV_CONTROL_IDS.has(e.target?.id)) return;
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        markJournalDirty();
      }
    });

    formEl.addEventListener('click', (e) => {
      if (e.target?.closest('.status-btn') || e.target?.closest('.grade-select') || e.target?.closest('.subgroup-toggle-badge')) {
        markJournalDirty();
      }
    });
  }
}

export function checkCanSwitchTab(targetTabId, currentTabId) {
  if (currentTabId === 'tabJournal' && targetTabId !== 'tabJournal' && isJournalDirty()) {
    const ok = confirm('⚠️ В журнале есть несохранённые оценки или изменения.\nВы уверены, что хотите уйти без сохранения?');
    if (!ok) return false;
    markJournalClean();
  }
  return true;
}
