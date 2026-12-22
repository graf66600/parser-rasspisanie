import { escapeHtml } from './attendanceUtils.js';
import { accountStorageVersion, writeAccountValue } from './accountStorage.js';
// ==========================================================================
// STUDENTS MANAGEMENT VIEW
// ==========================================================================
import { state } from './state.js';
import { enqueueStudentMutation, enqueueBulkStudents } from './syncQueue.js';
import {
  getStudentSubgroup,
  setStudentSubgroup,
  splitGroupSubgroupsEqually,
  setAllToSubgroup,
  invertGroupSubgroups,
  removeStudentSubgroup,
} from './studentSubgroups.js';
import {
  isAllowedStudentFile,
  decodeStudentText,
  parseStudentTextLines,
  parseStudentRows,
} from './studentsImport.js';
import { showInAppToast } from './notificationToast.js';
const notify = (msg, icon = 'ℹ️') => showInAppToast({ title: 'Студенты', body: msg, icon, duration: 4000 });

async function ensureXLSX() {
  if (window.XLSX) return window.XLSX;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/xlsx.full.min.js';
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => reject(new Error('Не удалось загрузить локальную библиотеку обработки Excel'));
    document.head.appendChild(script);
  });
}

function applyImportedStudents(group, rawNames, replaceMode, onStudentsChanged) {
  const incoming = Array.from(new Set(rawNames.map((n) => String(n || '').trim()).filter((n) => n.length > 0)));
  if (!incoming.length) return false;
  const previous = state.studentsByGroup[group] || [];
  if (replaceMode && previous.length > 0) {
    const incomingSet = new Set(incoming);
    const removedCount = previous.filter((n) => !incomingSet.has(n)).length;
    if (!confirm(`Заменить весь список группы ${group} (${previous.length} студ.) на новый (${incoming.length} студ.)?\nБудет удалено: ${removedCount}.`)) {
      return false;
    }
  }
  const prevSet = new Set(previous);
  const next = replaceMode
    ? incoming
    : Array.from(new Set([...previous, ...incoming])).sort((a, b) => a.localeCompare(b, 'ru'));
  const nextSet = new Set(next);
  const added = next.filter((n) => !prevSet.has(n));
  const removed = replaceMode ? previous.filter((n) => !nextSet.has(n)) : [];
  state.studentsByGroup[group] = next;
  writeAccountValue('pwa_custom_students', JSON.stringify(state.studentsByGroup));
  enqueueBulkStudents(group, replaceMode ? next : added, removed);
  renderManageStudents(onStudentsChanged);
  if (typeof onStudentsChanged === 'function') onStudentsChanged();
  return { count: next.length, added: added.length, removed: removed.length };
}

export function renderManageStudents(onStudentsChanged) {
  const groupSel = document.getElementById('manageGroupSelect');
  if (!groupSel) return;
  const group = groupSel.value;
  const listEl = document.getElementById('manageStudentsList');
  if (!listEl) return;

  const students = state.studentsByGroup[group] || [];
  if (students.length === 0) {
    listEl.innerHTML = `<div style="text-align: center; color: #64748b; font-size: 12px; padding: 12px;">В этой группе пока нет студентов</div>`;
    return;
  }

  listEl.innerHTML = '';

  const sub1Count = students.filter((s, i) => getStudentSubgroup(group, s, i, students.length) === 1).length;
  const sub2Count = students.length - sub1Count;

  const summary = document.createElement('div');
  summary.className = 'flex items-center justify-between text-xs text-slate-400 bg-slate-950/40 border border-slate-800/80 rounded-xl px-3 py-2 mb-2';
  summary.innerHTML = `
    <span>Всего: <b class="text-white">${students.length}</b></span>
    <span class="text-blue-400">1-я п/г: <b class="text-white">${sub1Count}</b></span>
    <span class="text-purple-400">2-я п/г: <b class="text-white">${sub2Count}</b></span>
  `;
  listEl.appendChild(summary);

  const isLocked = state.canUseJournal === false || Boolean(state.isGuestMode);
  const disabledAttr = isLocked ? 'disabled' : '';
  const massActions = document.createElement('div');
  massActions.className = 'subgroup-mass-actions mb-3';
  massActions.innerHTML = `
    <button type="button" ${disabledAttr} class="mass-action-btn" id="massSplitHalfBtn" title="Разделить студентов группы поровну (1 и 2 п/г)">⚖️ Пополам (1 и 2)</button>
    <button type="button" ${disabledAttr} class="mass-action-btn" id="massAllSub1Btn" title="Назначить всех студентов в 1-ю подгруппу">1️⃣ Все в 1 п/г</button>
    <button type="button" ${disabledAttr} class="mass-action-btn" id="massInvertBtn" title="Поменять подгруппы местами">🔄 Инвертировать (1 ⇄ 2)</button>
  `;
  listEl.appendChild(massActions);

  massActions.querySelector('#massSplitHalfBtn')?.addEventListener('click', () => {
    if (isLocked) return;
    splitGroupSubgroupsEqually(group, students);
    renderManageStudents(onStudentsChanged);
    if (typeof onStudentsChanged === 'function') onStudentsChanged();
  });

  massActions.querySelector('#massAllSub1Btn')?.addEventListener('click', () => {
    if (isLocked) return;
    setAllToSubgroup(group, students, 1);
    renderManageStudents(onStudentsChanged);
    if (typeof onStudentsChanged === 'function') onStudentsChanged();
  });

  massActions.querySelector('#massInvertBtn')?.addEventListener('click', () => {
    if (isLocked) return;
    invertGroupSubgroups(group, students);
    renderManageStudents(onStudentsChanged);
    if (typeof onStudentsChanged === 'function') onStudentsChanged();
  });

  students.forEach((student, idx) => {
    const sub = getStudentSubgroup(group, student, idx, students.length);
    const item = document.createElement('div');
    item.className = 'student-manage-item';
    item.innerHTML = `
      <span class="student-manage-name"><b style="color: #64748b; margin-right: 6px;">${idx + 1}.</b>${escapeHtml(student)}</span>
      <div class="student-subgroup-controls">
        <button type="button" ${disabledAttr} class="subgroup-pill-btn ${sub === 1 ? 'active-sub1' : ''}" data-sub="1" title="Назначить в 1-ю подгруппу">1 п/г</button>
        <button type="button" ${disabledAttr} class="subgroup-pill-btn ${sub === 2 ? 'active-sub2' : ''}" data-sub="2" title="Назначить во 2-ю подгруппу">2 п/г</button>
      </div>
      <button type="button" ${disabledAttr} class="student-del-btn" title="Удалить студента">✕</button>
    `;

    item.querySelectorAll('.subgroup-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isLocked) return;
        const targetSub = Number(btn.getAttribute('data-sub'));
        setStudentSubgroup(group, student, targetSub);
        renderManageStudents(onStudentsChanged);
        if (typeof onStudentsChanged === 'function') onStudentsChanged();
      });
    });

    item.querySelector('.student-del-btn')?.addEventListener('click', () => {
      if (isLocked) return;
      if (confirm(`Удалить студента ${student}?`)) {
        state.studentsByGroup[group] = state.studentsByGroup[group].filter((s) => s !== student);
        removeStudentSubgroup(group, student);
        writeAccountValue('pwa_custom_students', JSON.stringify(state.studentsByGroup));
        enqueueStudentMutation(group, student, 'delete');
        renderManageStudents(onStudentsChanged);
        if (typeof onStudentsChanged === 'function') onStudentsChanged();
      }
    });

    listEl.appendChild(item);
  });
}

export function setupStudentsListeners(onStudentsChanged) {
  document.getElementById('manageGroupSelect')?.addEventListener('change', () => {
    renderManageStudents(onStudentsChanged);
  });

  const addSingleStudent = () => {
    if (state.canUseJournal === false || state.isGuestMode) return;
    const input = document.getElementById('newStudentNameInput');
    const group = document.getElementById('manageGroupSelect')?.value;
    const name = input?.value.trim();
    if (!name || !group) return;

    if (!state.studentsByGroup[group]) state.studentsByGroup[group] = [];
    if (!state.studentsByGroup[group].includes(name)) {
      state.studentsByGroup[group].push(name);
      state.studentsByGroup[group].sort((a, b) => a.localeCompare(b, 'ru'));
      writeAccountValue('pwa_custom_students', JSON.stringify(state.studentsByGroup));
      enqueueStudentMutation(group, name);
    }

    input.value = '';
    renderManageStudents(onStudentsChanged);
    if (typeof onStudentsChanged === 'function') onStudentsChanged();
  };

  document.getElementById('addStudentBtn')?.addEventListener('click', addSingleStudent);
  document.getElementById('newStudentNameInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addSingleStudent(); }
  });

  const handleBulkText = (replaceMode) => {
    if (state.canUseJournal === false || state.isGuestMode) return;
    const textarea = document.getElementById('bulkStudentsText');
    const group = document.getElementById('manageGroupSelect')?.value;
    const text = textarea?.value.trim();
    if (!text || !group) return;
    const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/^[\d\s\.\,\-\)\(\]]+/, '').trim()).filter((l) => l.length > 0);
    const result = applyImportedStudents(group, lines, replaceMode, onStudentsChanged);
    if (!result) return;
    textarea.value = '';
    notify(replaceMode
      ? `Список группы ${group} заменён (${result.count} студ., удалено: ${result.removed}).`
      : `В группу ${group} добавлено: ${result.added} (всего: ${result.count}).`, '✅');
  };

  document.getElementById('appendBulkStudentsBtn')?.addEventListener('click', () => handleBulkText(false));
  document.getElementById('saveBulkStudentsBtn')?.addEventListener('click', () => handleBulkText(true));

  const handleStudentFile = async (file) => {
    if (state.canUseJournal === false || state.isGuestMode) return;
    const accountVersion = accountStorageVersion();
    const group = document.getElementById('manageGroupSelect')?.value;
    if (!file || !group) return;
    const check = isAllowedStudentFile(file);
    if (!check.ok) { notify(check.error, '⚠️'); return; }
    if (check.isExcel) {
      try { await ensureXLSX(); } catch { notify('Не удалось загрузить библиотеку для чтения Excel', '⚠️'); return; }
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      if (accountVersion !== accountStorageVersion()) return;
      try {
        const data = evt.target.result;
        let names = [];
        if (check.isExcel && window.XLSX) {
          const wb = window.XLSX.read(data, { type: 'binary' });
          const firstSheet = wb.Sheets[wb.SheetNames[0]];
          names = parseStudentRows(window.XLSX.utils.sheet_to_json(firstSheet, { header: 1 }));
        } else {
          names = parseStudentTextLines(decodeStudentText(data));
        }
        if (names.length > 0) {
          const replaceMode = Boolean(document.getElementById('studentsImportReplaceCheckbox')?.checked);
          const result = applyImportedStudents(group, names, replaceMode, onStudentsChanged);
          if (result) {
            notify(replaceMode
              ? `Список группы ${group} заменён (${result.count} студ., удалено: ${result.removed}).`
              : `Добавлено ${result.added} студ. в группу ${group} (всего: ${result.count}).`, '✅');
          }
        } else notify('В файле не найдено ФИО студентов', '⚠️');
      } catch { notify('Ошибка парсинга файла со студентами', '⚠️'); }
    };
    if (check.isExcel) reader.readAsBinaryString(file);
    else reader.readAsArrayBuffer(file);
  };

  const dropZone = document.getElementById('studentsDropZone');
  dropZone?.addEventListener('click', () => {
    if (state.canUseJournal === false || state.isGuestMode) return;
    document.getElementById('studentsFileInput')?.click();
  });
  ['dragenter', 'dragover'].forEach((ev) => {
    dropZone?.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation();
      dropZone.classList.add('border-blue-500', 'bg-blue-950/20');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dropZone?.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation();
      dropZone.classList.remove('border-blue-500', 'bg-blue-950/20');
    });
  });
  dropZone?.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleStudentFile(file);
  });

  document.getElementById('studentsFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) void handleStudentFile(file);
    e.target.value = '';
  });
}
