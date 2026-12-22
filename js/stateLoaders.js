// ==========================================================================
// STATE DATA LOADERS (API / Supabase / Static JSON)
// ==========================================================================
import { state, updateHeaderStatus, updateTeacherDisplay } from './state.js';
import { PWA_VERSION, isStaticHost, safeFetchJson } from './cacheHelper.js';
import { rememberScheduleWeek } from './scheduleArchive.js';
import { loadPublishedScheduleMetadata } from './scheduleFreshness.js';
import { fetchRemoteStudents, fetchRemoteScheduleData } from './supabaseSync.js';
import { getSyncQueue } from './syncStorage.js';
import { accountCanSync, accountStorageVersion, writeAccountValue } from './accountStorage.js';
import { getSessionHeaders } from './supabaseClient.js';
import { getActiveBellsPresetId } from './bellsPresets.js';

let scheduleLoadVersion = 0;
let studentLoadVersion = 0;

function applyBellsIfStandard(incomingBells) {
  if (!incomingBells?.length) return;
  if (getActiveBellsPresetId() === 'standard') state.bells = incomingBells;
}

export async function loadTeachers(onTeachersLoaded) {
  try {
    const remote = await fetchRemoteScheduleData();
    if (remote?.teachersList?.length > 0) state.teachersList = remote.teachersList;

    if (!state.teachersList || state.teachersList.length === 0) {
      let list = null;
      if (!isStaticHost) {
        const res = await safeFetchJson('./api/teachers', 1500);
        if (res?.success && Array.isArray(res.teachers)) list = res.teachers;
      }
      if (!list) list = await safeFetchJson(`./data/teachers.json?v=${PWA_VERSION}`, 2000);
      if (Array.isArray(list) && list.length > 0) state.teachersList = list;
    }

    if (!state.currentTeacher && state.teachersList.length > 0) {
      state.currentTeacher = state.teachersList[0];
      try { localStorage.setItem('pwa_current_teacher', state.currentTeacher); } catch {}
    }
  } catch (e) {
    console.warn('loadTeachers error:', e);
  }

  const select = document.getElementById('teacherSelect');
  if (select) {
    select.innerHTML = '';
    state.teachersList.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      select.appendChild(opt);
    });
    if (state.currentTeacher) select.value = state.currentTeacher;
  }

  updateTeacherDisplay();
  if (typeof onTeachersLoaded === 'function') onTeachersLoaded();
}

export async function loadSchedule(onScheduleLoaded, targetTeacher = state.currentTeacher) {
  const version = ++scheduleLoadVersion;
  try {
    if (targetTeacher) {
      state.currentTeacher = targetTeacher;
      try { localStorage.setItem('pwa_current_teacher', targetTeacher); } catch {}
    } else if (state.teachersList.length > 0) {
      state.currentTeacher = state.teachersList[0];
      targetTeacher = state.currentTeacher;
    }

    updateTeacherDisplay();
    let freshData = null;
    const metadata = await loadPublishedScheduleMetadata();
    if (version !== scheduleLoadVersion) return;

    if (targetTeacher && state.schedulesAll?.[targetTeacher]) {
      freshData = {
        success: true,
        teacher: targetTeacher,
        lessons: state.schedulesAll[targetTeacher],
        weekStart: state.scheduleMeta?.weekStart || metadata?.weekStart,
        weekEnd: state.scheduleMeta?.weekEnd || metadata?.weekEnd,
        bells: state.bells,
      };
    }

    if (!freshData) {
      const remote = await fetchRemoteScheduleData();
      if (version !== scheduleLoadVersion) return;
      if (remote?.schedulesAll?.[targetTeacher]) {
        freshData = {
          success: true,
          teacher: targetTeacher,
          lessons: remote.schedulesAll[targetTeacher],
          weekStart: remote.weekStart || metadata?.weekStart,
          weekEnd: remote.weekEnd || metadata?.weekEnd,
          bells: remote.bells || state.bells,
        };
      }
    }

    if (!freshData && !isStaticHost) {
      const apiData = await safeFetchJson(`./api/schedule?teacher=${encodeURIComponent(targetTeacher)}`, 1500);
      if (version !== scheduleLoadVersion) return;
      if (apiData?.success && apiData.lessons) {
        freshData = {
          ...apiData,
          weekStart: apiData.weekStart || metadata?.weekStart,
          weekEnd: apiData.weekEnd || metadata?.weekEnd,
        };
      }
    }

    if (!freshData) {
      const [allByTeacher, singleSchedule] = await Promise.all([
        safeFetchJson(`./data/schedules_all.json?v=${PWA_VERSION}`, 3000),
        safeFetchJson(`./data/schedule.json?v=${PWA_VERSION}`, 2000),
      ]);
      if (version !== scheduleLoadVersion) return;
      if (singleSchedule?.teacher === targetTeacher && singleSchedule.lessons) {
        freshData = {
          ...singleSchedule,
          weekStart: singleSchedule.weekStart || metadata?.weekStart,
          weekEnd: singleSchedule.weekEnd || metadata?.weekEnd,
        };
      } else if (allByTeacher?.[targetTeacher]) {
        freshData = {
          success: true,
          teacher: targetTeacher,
          lessons: allByTeacher[targetTeacher],
          weekStart: metadata?.weekStart,
          weekEnd: metadata?.weekEnd,
          bells: state.bells,
          hasCurriculum: false,
        };
      }
    }

    if (freshData?.lessons && version === scheduleLoadVersion) {
      rememberScheduleWeek(state.schedule);
      rememberScheduleWeek(freshData);
      if (!freshData.weekStart) {
        const published = await safeFetchJson(`./data/schedule.json?v=${PWA_VERSION}`, 2000);
        if (version !== scheduleLoadVersion) return;
        if (published?.teacher === targetTeacher) rememberScheduleWeek(published);
      }
      state.schedule = freshData;
      applyBellsIfStandard(freshData.bells || freshData.settings?.bellsSchedule);
      try { localStorage.setItem('pwa_custom_schedule', JSON.stringify(freshData)); } catch {}
    }
  } catch (err) {
    console.warn('Использованы локальные данные расписания:', err);
  }

  if (version !== scheduleLoadVersion) return;
  updateTeacherDisplay();
  updateHeaderStatus();
  if (typeof onScheduleLoaded === 'function') onScheduleLoaded();
}

export async function loadStudents(onStudentsLoaded) {
  const version = ++studentLoadVersion;
  const accountVersion = accountStorageVersion();
  if (!accountCanSync()) {
    if (typeof onStudentsLoaded === 'function') onStudentsLoaded();
    return;
  }
  try {
    let fresh = null;
    if (!isStaticHost) {
      const headers = await getSessionHeaders(state.currentUser?.id);
      if (accountVersion !== accountStorageVersion()) return;
      const apiData = await safeFetchJson('./api/students', 1500, { headers: headers || {} });
      if (apiData?.success && apiData.studentsByGroup) fresh = apiData.studentsByGroup;
    }
    const remote = await fetchRemoteStudents();
    if (version !== studentLoadVersion || accountVersion !== accountStorageVersion()) return;
    const roster = remote ?? fresh ?? state.studentsByGroup;
    const merged = { ...roster };
    for (const item of getSyncQueue()) {
      if (item.type === 'student') {
        const names = (merged[item.group] || []).filter(student => student !== item.name);
        if (item.action === 'save') names.push(item.name);
        merged[item.group] = names.sort((a, b) => a.localeCompare(b, 'ru'));
      } else if (item.type === 'student_bulk' && Array.isArray(item.names)) {
        const set = new Set([...(merged[item.group] || []), ...item.names]);
        merged[item.group] = [...set].sort((a, b) => a.localeCompare(b, 'ru'));
      }
    }

    state.studentsByGroup = merged;
    writeAccountValue('pwa_custom_students', JSON.stringify(merged));
  } catch (err) {
    console.warn('Использованы локальные студенты:', err);
  }

  if (typeof onStudentsLoaded === 'function') onStudentsLoaded();
}

export async function loadCurriculum(onCurriculumLoaded) {
  try {
    let freshCurriculum = null;
    if (!isStaticHost) {
      const apiData = await safeFetchJson('./api/curriculum', 1500);
      if (apiData?.success && apiData.programs) freshCurriculum = apiData.programs;
    }
    if (!freshCurriculum) freshCurriculum = await safeFetchJson(`./data/curriculum.json?v=${PWA_VERSION}`, 3000);
    if (freshCurriculum) {
      state.curriculumPrograms = freshCurriculum;
      localStorage.setItem('pwa_custom_curriculum', JSON.stringify(freshCurriculum));
    }
  } catch (err) {
    console.warn('Ошибка загрузки КТП:', err);
  }
  if (typeof onCurriculumLoaded === 'function') onCurriculumLoaded();
}
