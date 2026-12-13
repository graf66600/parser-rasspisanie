const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { LessonSchema } = require('../../../types/schedule.ts');
const { shiftScheduleDate } = require('../../../../js/scheduleDates.js');

const subjects = {
  ...require('../20261116/subjects.cjs'),
  психнарк: 'Диагностика и лечение заболеваний по профилю психиатрия и наркология',
  конс: 'Консультация',
  экз: 'Экзамен',
  экзЛат: 'Экзамен: основы латинского языка',
  экзХим: 'Экзамен: общая и неорганическая химия',
  экзАнал: 'Экзамен: аналитическая химия',
  экз0402: 'Экзамен МДК.04.02',
  экз0404: 'Экзамен МДК.04.04',
  экзПМ01: 'Экзамен ПМ.01',
  экзПМ04: 'Экзамен ПМ.04',
};

const root = path.resolve(__dirname, '../../../..');
const readData = name => JSON.parse(fs.readFileSync(path.join(root, 'data', name), 'utf8'));
const previous = readData('schedule.json');
const weekStart = '2026-12-14';
const weekEnd = '2026-12-19';
const updatedAt = new Date().toISOString();
const dayNames = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const groups = new Set();
const occupied = new Set();
const byTeacher = Object.create(null);
const events = [];
let lessonCount = 0;

for (const file of ['first-year', 'second-year', 'senior', 'extramural', 'practice']) {
  let group;
  for (const line of require(`./${file}.cjs`).trim().split('\n')) {
    if (!line) continue;
    if (line.startsWith('@')) {
      group = line.slice(1);
      assert(group && !groups.has(group), `Повтор группы ${group}`);
      groups.add(group);
      continue;
    }

    const [day, numbers, key, teacher = 'Без преподавателя', room = '', subgroup, exactStart] = line.split('|');
    const subject = subjects[key];
    const [building, audience] = room.split(':');
    const classroom = [building, audience ? `ауд. ${audience}` : ''].filter(Boolean).join(', ');
    const [first, last = first] = numbers.split('-').map(Number);
    assert(group && dayNames[day] && Object.hasOwn(subjects, key), `Ошибка в строке ${line}`);
    assert(Number.isInteger(first) && Number.isInteger(last) && first >= 1 && first <= last && last <= 8, `Номер пары в строке ${line}`);
    assert(!subgroup || subgroup === '1' || subgroup === '2', `Подгруппа в строке ${line}`);

    let slots = Array.from({ length: last - first + 1 }, (_, index) => first + index);
    if (exactStart) {
      assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(exactStart), `Время в строке ${line}`);
      const slot = previous.bells.find(bell => bell.startTime <= exactStart && exactStart < bell.endTime);
      slots = [slot?.lessonNumber || first];
      events.push({ date: shiftScheduleDate(weekStart, Number(day) - 1), startTime: exactStart, subject, classroom, groups: [group] });
    }

    for (const lessonNumber of slots) {
      const bell = previous.bells.find(entry => entry.lessonNumber === lessonNumber);
      assert(bell || (group === '41ФМ' && day === '2' && lessonNumber === 8), `Нет звонка для ${line}`);
      const cell = `photo_20261214_${group}_${day}_${lessonNumber}`;
      const id = `${cell}_${subgroup || 'all'}`;
      const conflictingIds = subgroup ? [id, `${cell}_all`] : [id, `${cell}_1`, `${cell}_2`];
      assert(conflictingIds.every(candidate => !occupied.has(candidate)), `Повтор ячейки ${id}`);
      occupied.add(id);

      const lesson = LessonSchema.parse({
        id, dayOfWeek: Number(day), dayName: dayNames[day], lessonNumber, subject, group, teacher, classroom,
        startTime: exactStart || bell?.startTime || '',
        endTime: exactStart ? '' : bell?.endTime || '',
        ...(exactStart || !bell ? { fixedTime: true } : {}),
        ...(subgroup ? { subgroup } : {}),
        weekType: 'all',
      });
      (byTeacher[teacher] ||= []).push(lesson);
      lessonCount++;
    }
  }
}

assert.equal(groups.size, 26);
const teachers = Object.keys(byTeacher).sort((a, b) =>
  a === 'Трипольский' ? -1 : b === 'Трипольский' ? 1 : a.localeCompare(b, 'ru'));
const sortedSchedules = Object.fromEntries(teachers.map(teacher => [
  teacher,
  byTeacher[teacher].sort((a, b) =>
    a.dayOfWeek - b.dayOfWeek || a.lessonNumber - b.lessonNumber || a.group.localeCompare(b.group, 'ru')),
]));
const lessons = sortedSchedules[previous.teacher] || [];
assert.equal(lessons.length, 12);

const publication = { weekStart, weekEnd, updatedAt };
const users = readData('schedules.json').map(user => ({
  ...user, ...publication, lessons: sortedSchedules[user.settings.teacherFilter || previous.teacher] || [],
}));
const metadata = {
  ...publication,
  source: 'Фотографии пользователя (папка 14.12): 14 файлов, 12 уникальных листов',
  groups: [...groups],
  lessons: lessonCount,
  teachers: new Set(teachers.filter(teacher => teacher !== 'Без преподавателя').flatMap(teacher => teacher.split(', '))).size,
  notes: [
    'У 23МС на заочном листе нет занятий. Блоки производственной практики развёрнуты по строкам сетки.',
    'У 11фм в среду и 32ф в четверг повторяющиеся печатные номера исправлены по порядку строк.',
    'Экзамены и консультация с явно указанным временем внесены отдельными событиями с точным началом. Время окончания не указано.',
    'На заочном листе у 41ФМ во вторник заполнена 8-я пара, но время для неё не указано.',
  ],
  events: events.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
};
const outputs = {
  'schedule.json': { ...previous, ...publication, lessons },
  'schedules.json': users,
  'schedules_all.json': sortedSchedules,
  'teachers.json': teachers,
  'schedule-source.json': metadata,
};

for (const [name, data] of Object.entries(outputs)) {
  const json = JSON.stringify(data, null, 2) + '\n';
  for (const directory of ['data', 'public/data']) fs.writeFileSync(path.join(root, directory, name), json);
}

console.log(JSON.stringify({ groups: groups.size, lessons: lessonCount, teachers: metadata.teachers, trip: lessons.length, events: events.length }));
