// Tab navigation controller with ARIA aria-current="page" updates
import { state } from './state.js';
import { checkCanSwitchTab } from './formGuard.js';
import { canOpenUsers, openUsers } from './staffView.js';
import { renderBells } from './scheduleView.js';
import { renderManageStudents } from './studentsView.js';
import { updateJournalStudents, autoFillTopicForGroup, loadJournalHistory } from './journalView.js';

export function getTabElements() {
  return {
    tabSchedule: document.getElementById('tabSchedule'),
    tabJournal: document.getElementById('tabJournal'),
    tabStudents: document.getElementById('tabStudents'),
    tabUpload: document.getElementById('tabUpload'),
    tabBells: document.getElementById('tabBells'),
    tabUsers: document.getElementById('tabUsers'),
  };
}

export function switchTab(tabId, tabs = getTabElements()) {
  if (tabId === 'tabUsers' && !canOpenUsers()) return;
  if (['tabJournal', 'tabStudents', 'tabUpload'].includes(tabId) && !state.canUseJournal) return;
  const currentTab = Object.keys(tabs).find((id) => tabs[id] && !tabs[id].classList.contains('hidden'));
  if (!checkCanSwitchTab(tabId, currentTab)) return;

  Object.keys(tabs).forEach((id) => {
    tabs[id]?.classList.toggle('hidden', id !== tabId);
  });

  document.querySelectorAll('.tab-nav-btn').forEach((btn) => {
    const isTarget = btn.getAttribute('data-tab') === tabId;
    btn.classList.toggle('text-blue-500', isTarget);
    btn.classList.toggle('active-tab-nav', isTarget);
    btn.classList.toggle('text-slate-400', !isTarget);
    if (isTarget) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (tabId === 'tabJournal') {
    loadJournalHistory();
    updateJournalStudents();
    const g = document.getElementById('journalGroupSelect')?.value;
    const l = document.getElementById('journalLessonNumSelect')?.value;
    const topicInput = document.getElementById('journalTopicInput');
    if (topicInput && (!topicInput.value || topicInput.value.trim() === '')) autoFillTopicForGroup(g, l);
  } else if (tabId === 'tabStudents') {
    renderManageStudents(updateJournalStudents);
  } else if (tabId === 'tabBells') {
    renderBells();
  } else if (tabId === 'tabUsers') {
    void openUsers();
  }
}

export function setupTabNavigation(tabs = getTabElements()) {
  document.querySelectorAll('.tab-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab'), tabs));
  });
}
