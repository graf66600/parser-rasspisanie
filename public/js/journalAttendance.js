// ==========================================================================
// JOURNAL ATTENDANCE: STUDENT LIST & ATTENDANCE CONTROLS
// ==========================================================================
import { state } from './state.js';
import { getStudentSubgroup, setStudentSubgroup } from './studentSubgroups.js';
import { captureJournalMarks, getJournalDraft, journalStudents, attendanceKey, markJournalMarksEdited } from './journalDraft.js';
import { normalizeGroup } from './lessonProgress.js';
import { markJournalDirty } from './formGuard.js';
import { escapeHtml } from './attendanceUtils.js';

export function updateJournalStudents() {
  const groupSel = document.getElementById('journalGroupSelect');
  if (!groupSel) return;
  const group = groupSel.value;
  const listEl = document.getElementById('journalStudentsList');
  const countEl = document.getElementById('studentsCountLabel');
  const subgSel = document.getElementById('journalSubgroupSelect');
  const chosenSubgroup = subgSel?.value || 'all';
  if (!listEl) return;

  const currentMarks = captureJournalMarks();
  const draft = getJournalDraft();

  const rosterKey = Object.keys(state.studentsByGroup || {}).find(k => normalizeGroup(k) === normalizeGroup(group));
  const allStudents = journalStudents(group, (rosterKey && state.studentsByGroup[rosterKey]) || []);
  const explicitOverrides = new Set();
  const subKey = Object.keys(state.studentSubgroups || {}).find(k => normalizeGroup(k) === normalizeGroup(group));
  const subMap = subKey ? state.studentSubgroups[subKey] : null;
  const recorded = draft.entry?.attendance;
  const recordedSubgroup = Number(draft.entry?.subgroup);
  let filteredStudents = allStudents.map((s, idx) => {
    const manualSub = getStudentSubgroup(group, s, idx, allStudents.length);
    const hasManual = subMap && (subMap[s] === 1 || subMap[s] === 2);
    const wasMarked = recorded && Object.hasOwn(recorded, attendanceKey(recorded, s));
    const sub = wasMarked && !hasManual && !explicitOverrides.has(s) && (recordedSubgroup === 1 || recordedSubgroup === 2)
      ? recordedSubgroup : manualSub;
    return { name: s, subgroup: sub, originalIndex: idx };
  });

  if (chosenSubgroup === '1') {
    filteredStudents = filteredStudents.filter((s) => s.subgroup === 1);
  } else if (chosenSubgroup === '2') {
    filteredStudents = filteredStudents.filter((s) => s.subgroup === 2);
  }

  if (countEl) {
    const subLabel = chosenSubgroup === 'all' ? '' : ` (${chosenSubgroup} п/г)`;
    countEl.textContent = `${filteredStudents.length}${subLabel}`;
  }

  if (filteredStudents.length === 0) {
    listEl.innerHTML = `
      <div style="text-align: center; color: #64748b; padding: 16px 12px; font-size: 12px; background: rgba(15,23,42,0.4); border-radius: 12px; border: 1px dashed #334155;">
        В выбранной подгруппе группы ${escapeHtml(group)} пока нет студентов.<br>
        <span style="color: #94a3b8; font-size: 11px;">Перейдите во вкладку «Студенты», чтобы настроить список и распределение по подгруппам.</span>
      </div>`;
    return;
  }

  listEl.innerHTML = '';
  filteredStudents.forEach((item, idx) => {
    const student = item.name;
    const cell = currentMarks[attendanceKey(currentMarks, student)];
    const initialStatus = cell?.status || 'present';
    const initialGrade = String(cell?.grade || '');

    const row = document.createElement('div');
    row.className = 'student-row';
    row.setAttribute('data-student', student);
    row.setAttribute('data-draft-key', draft.key);
    row.setAttribute('data-subgroup', String(item.subgroup));

    const isSub1 = item.subgroup === 1;
    const badgeClass = isSub1
      ? 'bg-blue-950/80 text-blue-300 border-blue-700/60 hover:bg-blue-900'
      : 'bg-purple-950/80 text-purple-300 border-purple-700/60 hover:bg-purple-900';

    let initialBadgeText = 'Был';
    let initialBadgeClass = 'student-badge badge-present';
    if (initialStatus === 'absent') {
      initialBadgeText = '✕ Не был';
      initialBadgeClass = 'student-badge badge-absent';
    } else if (initialStatus === 'excused') {
      initialBadgeText = '📋 Уважит.';
      initialBadgeClass = 'student-badge badge-excused';
    }

    const disabled = state.isGuestMode || state.canUseJournal === false ? 'disabled' : '';
    row.innerHTML = `
      <div class="student-header">
        <div class="student-info">
          <span class="student-num">${idx + 1}</span>
          <span class="student-name"></span>
          <button ${disabled} type="button" class="subgroup-toggle-badge text-[10px] font-semibold px-2 py-0.5 rounded border transition cursor-pointer ${badgeClass}" title="Подгруппа ${item.subgroup}. Нажмите, чтобы переключить в ${isSub1 ? '2-ю' : '1-ю'}">${item.subgroup} п/г ⇄</button>
        </div>
        <span class="${initialBadgeClass}" data-badge>${initialBadgeText}</span>
      </div>

      <div class="student-controls">
        <div class="attendance-toggle" role="group">
          <button ${disabled} type="button" data-val="present" class="status-btn ${initialStatus === 'present' ? 'active' : ''} status-present" title="Присутствовал">
            <span class="status-icon">✓</span> <span>Был</span>
          </button>
          <button ${disabled} type="button" data-val="absent" class="status-btn ${initialStatus === 'absent' ? 'active' : ''} status-absent" title="Отсутствовал">
            <span class="status-icon">✕</span> <span>Н</span>
          </button>
          <button ${disabled} type="button" data-val="excused" class="status-btn ${initialStatus === 'excused' ? 'active' : ''} status-excused" title="Уважительная причина (справка)">
            <span class="status-icon">📋</span> <span>У</span>
          </button>
        </div>

        <div class="grade-wrapper">
          <label class="grade-label">Оценка:</label>
          <select ${disabled} class="grade-select" title="Оценка за занятие">
            <option value="" ${initialGrade === '' ? 'selected' : ''}>—</option>
            <option value="5" ${initialGrade === '5' ? 'selected' : ''}>5</option>
            <option value="4" ${initialGrade === '4' ? 'selected' : ''}>4</option>
            <option value="3" ${initialGrade === '3' ? 'selected' : ''}>3</option>
            <option value="2" ${initialGrade === '2' ? 'selected' : ''}>2</option>
          </select>
        </div>
      </div>
    `;

    row.querySelector('.student-name').textContent = student;
    if (initialGrade && !['2', '3', '4', '5'].includes(initialGrade)) {
      const option = document.createElement('option'); option.value = initialGrade; option.textContent = initialGrade;
      row.querySelector('.grade-select').appendChild(option); row.querySelector('.grade-select').value = initialGrade;
    }

    row.querySelector('.subgroup-toggle-badge')?.addEventListener('click', (e) => {
      if (state.isGuestMode || state.canUseJournal === false) return;
      e.preventDefault();
      e.stopPropagation();
      const nextSub = item.subgroup === 1 ? 2 : 1;
      setStudentSubgroup(group, student, nextSub);
      updateJournalStudents();
    });

    const badge = row.querySelector('[data-badge]');
    const btns = row.querySelectorAll('.status-btn');
    btns.forEach((b) => {
      b.addEventListener('click', () => {
        if (state.isGuestMode || state.canUseJournal === false) return;
        btns.forEach((other) => other.classList.remove('active'));
        b.classList.add('active');
        const val = b.getAttribute('data-val');
        if (badge) {
          if (val === 'present') {
            badge.className = 'student-badge badge-present';
            badge.textContent = 'Был';
          } else if (val === 'absent') {
            badge.className = 'student-badge badge-absent';
            badge.textContent = '✕ Не был';
          } else if (val === 'excused') {
            badge.className = 'student-badge badge-excused';
            badge.textContent = '📋 Уважит.';
          }
        }
        captureJournalMarks();
        markJournalDirty();
        markJournalMarksEdited();
      });
    });

    row.querySelector('.grade-select')?.addEventListener('change', () => {
        if (state.isGuestMode || state.canUseJournal === false) return;
      captureJournalMarks();
      markJournalDirty();
      markJournalMarksEdited();
    });

    listEl.appendChild(row);
  });
}
