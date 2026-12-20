const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { shiftScheduleDate } = require('../../../../js/scheduleDates.js');

const subjects = {
  ...require('../20261116/subjects.cjs'),
  конс: 'Консультация',
  защита: 'Защита курсовых работ',
  экзОП07: 'Экзамен ОП.07',
  экзОП02: 'Экзамен ОП.02',
  экз0201: 'Экзамен МДК.02.01',
  экз0101: 'Экзамен МДК.01.01',
  экз0102: 'Экзамен МДК.01.02 — Розничная торговля',
  экзПМ01: 'Экзамен ПМ.01',
  экзПМ04: 'Экзамен ПМ.04',
  экзПМ05: 'Экзамен ПМ.05',
};

const root = path.resolve(__dirname, '../../../..');
const readData = name => JSON.parse(fs.readFileSync(path.join(root, 'data', name), 'utf8'));
const previous = readData('schedule.json');
const weekStart = '2026-12-21';
const weekEnd = '2026-12-26';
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
      assert(bell, `Нет звонка для ${line}`);
      const cell = `photo_20261221_${group}_${day}_${lessonNumber}`;
      const id = `${cell}_${subgroup || 'all'}`;
      const conflictingIds = subgroup ? [id, `${cell}_all`] : [id, `${cell}_1`, `${cell}_2`];
      assert(conflictingIds.every(candidate => !occupied.has(candidate)), `Повтор ячейки ${id}`);
      occupied.add(id);

      assert(teacher && typeof subject === 'string', `Нет преподавателя или предмета в строке ${line}`);
      const lesson = {
        id, dayOfWeek: Number(day), dayName: dayNames[day], lessonNumber, subject, group, teacher, classroom,
        startTime: exactStart || bell?.startTime || '',
        endTime: exactStart ? '' : bell?.endTime || '',
        ...(exactStart || !bell ? { fixedTime: true } : {}),
        ...(subgroup ? { subgroup } : {}),
        weekType: 'all',
      };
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
assert.deepEqual(lessons.map(lesson => `${lesson.dayOfWeek}/${lesson.lessonNumber}/${lesson.group}/${lesson.subgroup}`), [
  '1/1/11МС/2', '2/1/11ф/2', '2/2/11фм/2', '3/1/11фм/2', '3/2/11ф/2',
]);

const publication = { weekStart, weekEnd, updatedAt };
const storedUsers = readData('schedules.json');
const publicUsers = storedUsers.filter(user => user.userId === 1 && user.chatId === 1);
assert.equal(publicUsers.length, 1, 'Нужна публичная шаблонная запись расписания');
if (storedUsers.length !== publicUsers.length) {
  const backupDirectory = path.join(root, '.local-backups');
  fs.mkdirSync(backupDirectory, { recursive: true });
  const backupName = `schedules-${updatedAt.replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(path.join(backupDirectory, backupName), JSON.stringify(storedUsers, null, 2) + '\n', { flag: 'wx' });
}
const users = publicUsers.map(user => ({
  ...user, ...publication, lessons: sortedSchedules[user.settings.teacherFilter || previous.teacher] || [],
}));
const metadata = {
  ...publication,
  source: 'Фотографии пользователя (папка 22.12): 12 файлов, 12 уникальных листов',
  groups: [...groups],
  lessons: lessonCount,
  teachers: new Set(teachers.filter(teacher => teacher !== 'Без преподавателя').flatMap(teacher => teacher.split(', '))).size,
  notes: [
    'У заочных групп 23МС, 33МС и 41МС на листе нет занятий. Производственная практика групп 31лм и 41лм развёрнута по строкам сетки.',
    'У 11фм в среду опечатка в номере второй пары исправлена по порядку строк.',
    'Экзамены и защиты курсовых с явно указанным временем внесены отдельными событиями с точным началом. Время окончания не указано.',
    'Аудитории информатики 11МС в понедельник восстановлены по аналогичным занятиям (ГЛ, 6/230): запись на фото обрезана.',
    'Прочие отсутствующие номера аудиторий и корпусов оставлены пустыми.',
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
