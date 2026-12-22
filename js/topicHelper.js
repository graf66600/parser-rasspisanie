import { teacherLoad, semesterForDate } from './teachingLoad.js';
import { state, formatLocalDate } from './state.js';
import { recommendLesson, findProgram } from './lessonProgress.js';
import { savedTeacherWeeks } from './scheduleArchive.js';
import { escapeHtml } from './attendanceUtils.js';

export function findProgramForGroup(group) {
  return findProgram(state.curriculumPrograms, group);
}

export function getRecommendedLesson(group, bellLessonNum, date, context = {}) {
  let scheduleOverrides = {};
  try { scheduleOverrides = JSON.parse(localStorage.getItem('pwa_schedule_overrides') || '{}'); } catch {}
  const archivedWeeks = savedTeacherWeeks(context.teacher || state.currentTeacher);
  return recommendLesson({ ...state, scheduleOverrides, archivedWeeks }, group, bellLessonNum, date || formatLocalDate(), context);
}

function suggestedLessons(group) {
  const prog = findProgramForGroup(group);
  const date = document.getElementById('journalDateInput')?.value || formatLocalDate();
  const load = teacherLoad(state.currentTeacher, group, semesterForDate(date));
  const counters = {};
  return (prog?.lessons || []).map(l => ({ ...l, number: (counters[l.type] = (counters[l.type] || 0) + 1) }))
    .filter(l => l.type === 'exam' || !load || (l.type === 'theory' ? load.theoryHours > 0 : l.type === 'practice' && load.practiceHours > 0));
}

export function updateTopicDatalist() {
  // <datalist> is not supported by <textarea>; kept as a no-op for compatibility.
}

export function renderTopicSuggestions(group, onSelect) {
  const container = document.getElementById('topicSuggestions');
  if (!container) return;

  const prog = findProgramForGroup(group);
  if (!prog || !prog.lessons || prog.lessons.length === 0) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'topic-suggestions-header';
  title.innerHTML = `<span>📚 ${prog.topicsVerified ? 'Темы из рабочей программы' : 'Список тем (нужна сверка порядка с КТП)'}:</span>`;
  container.appendChild(title);

  const scrollBox = document.createElement('div');
  scrollBox.className = 'topic-chips-wrapper';

  suggestedLessons(group).forEach((lesson, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'topic-chip-btn';
    const num = lesson.number || idx + 1;
    const isTheory = lesson.type === 'theory';
    const isExam = lesson.type === 'exam';
    chip.innerHTML = `
      <span class="topic-chip-num ${isTheory ? 'chip-theory' : isExam ? 'chip-exam' : 'chip-practice'}">#${num}</span>
      <span class="topic-chip-text">${escapeHtml(lesson.text || lesson.topic)}</span>
    `;
    chip.addEventListener('click', () => {
      if (typeof onSelect === 'function') {
        onSelect(lesson.text || lesson.topic, lesson.homework, num, lesson.type);
      }
      container.classList.add('hidden');
    });
    scrollBox.appendChild(chip);
  });

  container.appendChild(scrollBox);
}
