import { accountStorageVersion, readAccountValue, writeAccountValue } from './accountStorage.js';
// ==========================================================================
// STUDENT SUBGROUPS MANAGEMENT & CLOUD SYNC
// ==========================================================================
import { state } from './state.js';
import { solePracticeSubgroup } from './lessonProgress.js';
import { SUPABASE_URL, getSessionHeaders } from './supabaseClient.js';
import { enqueueMutation, getSyncQueue } from './syncStorage.js';

const STORAGE_KEY = 'pwa_student_subgroups';

function normalizeGroupName(group) {
  return String(group || '').trim().toLowerCase().replace(/[^0-9а-яёa-z]/gi, '');
}

export function initStudentSubgroups() {
  if (!state.studentSubgroups) {
    try {
      const stored = readAccountValue(STORAGE_KEY);
      state.studentSubgroups = stored ? JSON.parse(stored) : {};
    } catch (e) {
      state.studentSubgroups = {};
    }
  }
  return state.studentSubgroups;
}

export function getStudentSubgroup(group, studentName, originalIndex = 0, totalStudents = 1) {
  initStudentSubgroups();
  const cleanGroup = normalizeGroupName(group);
  const matchedKey = Object.keys(state.studentSubgroups).find(
    (k) => normalizeGroupName(k) === cleanGroup
  );

  const groupMap = matchedKey ? state.studentSubgroups[matchedKey] : null;
  if (groupMap) {
    if (groupMap[studentName] === 1 || groupMap[studentName] === 2) {
      return groupMap[studentName];
    }
    const lowerName = String(studentName || '').toLowerCase();
    for (const [key, sub] of Object.entries(groupMap)) {
      const lowerKey = key.toLowerCase();
      if ((lowerName.includes(lowerKey) || lowerKey.includes(lowerName)) && (sub === 1 || sub === 2)) {
        return sub;
      }
    }
  }

  const teacherSubgroup = solePracticeSubgroup(state, group);
  if (teacherSubgroup) return Number(teacherSubgroup);
  const mid = Math.ceil(Math.max(totalStudents, 1) / 2);
  return originalIndex < mid ? 1 : 2;
}

export function setStudentSubgroup(group, studentName, subgroup) {
  if (state.canUseJournal === false || state.isGuestMode) return;
  initStudentSubgroups();
  const subNum = Number(subgroup) === 1 ? 1 : 2;
  const cleanGroup = normalizeGroupName(group);
  let targetKey = Object.keys(state.studentSubgroups).find(
    (k) => normalizeGroupName(k) === cleanGroup
  ) || group;

  if (!state.studentSubgroups[targetKey]) {
    state.studentSubgroups[targetKey] = {};
  }

  state.studentSubgroups[targetKey][studentName] = subNum;
  saveSubgroupsLocally();
  queueSubgroupsSync();

  return subNum;
}

export function splitGroupSubgroupsEqually(group, studentsList = []) {
  if (state.canUseJournal === false || state.isGuestMode) return;
  initStudentSubgroups();
  const cleanGroup = normalizeGroupName(group);
  let targetKey = Object.keys(state.studentSubgroups).find(
    (k) => normalizeGroupName(k) === cleanGroup
  ) || group;

  if (!state.studentSubgroups[targetKey]) {
    state.studentSubgroups[targetKey] = {};
  }

  const mid = Math.ceil(studentsList.length / 2);
  studentsList.forEach((s, idx) => {
    state.studentSubgroups[targetKey][s] = idx < mid ? 1 : 2;
  });

  saveSubgroupsLocally();
  queueSubgroupsSync();
}

export function setAllToSubgroup(group, studentsList = [], subNum = 1) {
  if (state.canUseJournal === false || state.isGuestMode) return;
  initStudentSubgroups();
  const cleanGroup = normalizeGroupName(group);
  let targetKey = Object.keys(state.studentSubgroups).find(
    (k) => normalizeGroupName(k) === cleanGroup
  ) || group;

  if (!state.studentSubgroups[targetKey]) {
    state.studentSubgroups[targetKey] = {};
  }

  studentsList.forEach((s) => {
    state.studentSubgroups[targetKey][s] = Number(subNum) === 2 ? 2 : 1;
  });

  saveSubgroupsLocally();
  queueSubgroupsSync();
}

export function invertGroupSubgroups(group, studentsList = []) {
  if (state.canUseJournal === false || state.isGuestMode) return;
  initStudentSubgroups();
  const cleanGroup = normalizeGroupName(group);
  let targetKey = Object.keys(state.studentSubgroups).find(
    (k) => normalizeGroupName(k) === cleanGroup
  ) || group;

  if (!state.studentSubgroups[targetKey]) {
    state.studentSubgroups[targetKey] = {};
  }

  studentsList.forEach((s, idx) => {
    const current = getStudentSubgroup(group, s, idx, studentsList.length);
    state.studentSubgroups[targetKey][s] = current === 1 ? 2 : 1;
  });

  saveSubgroupsLocally();
  queueSubgroupsSync();
}

function saveSubgroupsLocally() {
  try {
    writeAccountValue(STORAGE_KEY, JSON.stringify(state.studentSubgroups));
  } catch (e) {}
}

function queueSubgroupsSync() {
  try {
    enqueueMutation({
      id: 'student_subgroups',
      type: 'subgroups',
      action: 'save',
      data: JSON.parse(JSON.stringify(state.studentSubgroups || {})),
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('pwa_sync_requested'));
    }
  } catch {}
}

export async function pushSubgroupsToCloud() {
  if (state.canUseJournal === false || typeof window === 'undefined' || !navigator.onLine) return;
  const accountVersion = accountStorageVersion();
  const headers = await getSessionHeaders(state.currentUser?.id);
  if (!headers || accountVersion !== accountStorageVersion()) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/app_metadata?on_conflict=key`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({
      key: 'student_subgroups',
      data: state.studentSubgroups,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function fetchRemoteSubgroups() {
  if (state.canUseJournal === false || typeof window === 'undefined' || !navigator.onLine) return null;
  try {
    const accountVersion = accountStorageVersion();
    const headers = await getSessionHeaders(state.currentUser?.id);
    if (!headers || accountVersion !== accountStorageVersion()) return null;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/app_metadata?key=eq.student_subgroups&select=data`, { headers });
    if (!res.ok) return null;
    const rows = await res.json();
    if (accountVersion === accountStorageVersion() && Array.isArray(rows) && rows[0]?.data) {
      const remote = rows[0].data;
      initStudentSubgroups();
      let hasPendingSubgroups = false;
      try { hasPendingSubgroups = getSyncQueue().some(item => item?.type === 'subgroups'); } catch {}
      // При наличии локальных несинхронизированных правок не затираем их удалённым снимком
      Object.keys(remote).forEach((g) => {
        if (!state.studentSubgroups[g]) state.studentSubgroups[g] = {};
        if (hasPendingSubgroups) {
          for (const [student, sub] of Object.entries(remote[g] || {})) {
            if (state.studentSubgroups[g][student] === undefined) {
              state.studentSubgroups[g][student] = sub;
            }
          }
        } else {
          Object.assign(state.studentSubgroups[g], remote[g]);
        }
      });
      saveSubgroupsLocally();
      return state.studentSubgroups;
    }
  } catch (e) {}
  return null;
}
