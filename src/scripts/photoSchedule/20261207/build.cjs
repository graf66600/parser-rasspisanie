const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { LessonSchema } = require('../../../types/schedule.ts');
const subjects = {
  ...require('../20261116/subjects.cjs'),
  береж: 'Основы бережливого производства',
  оргАптек: 'Организация деятельности аптек',
  психнарк: 'Диагностика и лечение заболеваний по профилю психиатрия и наркология',
  экзОП03: 'Экзамен ОП.03 Основы латинского языка',
  экзПМ03: 'Экзамен ПМ.03 Проведение мероприятий по профилактике инфекционных и неинфекционных заболеваний, формирование здорового образа жизни',
};

const root = path.resolve(__dirname, '../../../..');
const readData = name => JSON.parse(fs.readFileSync(path.join(root, 'data', name), 'utf8'));
const previous = readData('schedule.json');
const weekStart = '2026-12-07';
const weekEnd = '2026-12-12';
const updatedAt = new Date().toISOString();
const dayNames = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const groups = new Set();
const occupied = new Set();
const byTeacher = Object.create(null);
let lessonCount = 0;

for (const file of ['first-year', 'second-year', 'senior', 'extramural', 'practice']) {
  let group;
  for (const line of require(`./${file}.cjs`).trim().split('\n')) {
    if (!line) continue;
    if (line.startsWith('@')) {
      group = line.slice(1);
      assert(group && !groups.has(group), `Повтор группы: ${group}`);
      groups.add(group);
      continue;
    }

    const [day, numbers, key, teacher = 'Без преподавателя', room = '', subgroup] = line.split('|');
    const [building, audience] = room.split(':');
    const classroom = [building, audience ? `ауд. ${audience}` : ''].filter(Boolean).join(', ');
    const [first, last = first] = numbers.split('-').map(Number);
    assert(group && dayNames[day] && Object.hasOwn(subjects, key), `Ошибка в строке: ${line}`);
    assert(Number.isInteger(first) && Number.isInteger(last) && first <= last, `Номер пары: ${line}`);
    assert(!subgroup || subgroup === '1' || subgroup === '2', `Подгруппа: ${line}`);

    for (let number = first; number <= last; number++) {
      const time = previous.bells.find(bell => bell.lessonNumber === number);
      const cell = `photo_20261207_${group}_${day}_${number}`;
      const id = `${cell}_${subgroup || 'all'}`;
      const conflictingIds = subgroup ? [id, `${cell}_all`] : [id, `${cell}_1`, `${cell}_2`];
      assert(time && conflictingIds.every(candidate => !occupied.has(candidate)), `Ошибка ячейки: ${id}`);
      occupied.add(id);

      const lesson = LessonSchema.parse({
        id, dayOfWeek: Number(day), dayName: dayNames[day], lessonNumber: number,
        startTime: time.startTime, endTime: time.endTime, subject: subjects[key],
        group, ...(subgroup ? { subgroup } : {}), teacher: teacher || 'Без преподавателя', classroom,
        weekType: 'all',
      });
      (byTeacher[lesson.teacher] ||= []).push(lesson);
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
assert.equal(lessons.length, 10);

const publication = { weekStart, weekEnd, updatedAt };
const users = readData('schedules.json').map(user => ({
  ...user, ...publication, lessons: sortedSchedules[user.settings.teacherFilter || previous.teacher] || [],
}));
const metadata = {
  ...publication,
  source: 'Фотографии пользователя (папка 07.12): 13 файлов (12 уникальных листов + обновлённый лист 31ф с зелёными правками)',
  groups: [...groups],
  lessons: lessonCount,
  teachers: teachers.filter(teacher => teacher !== 'Без преподавателя').length,
  notes: [
    'Для группы 31ф применены изменения с отдельного листа с зелёным выделением (010b8065): снята офтальмология во вторник (1–4) и физкультура в пятницу (4), добавлена физкультура в среду (5) и офтальмология в пятницу (3–4, 2 подгр.) и субботу (3–4, 1 подгр.).',
    'Объединённые блоки производственной практики развёрнуты по строкам дневной сетки; группы 31лм и 41лм на листе пустые.',
    'В строках информатики 11МС обрезанные номера аудиторий (/23) восстановлены по читаемым ячейкам той же недели (6 и 230).',
    'У 11фм в среду и пятницу во второй строке напечатан повторяющийся номер 4; занятия отнесены ко 2-й паре по порядку сетки. Во вторник на 2-й паре по печатной таблице указана Литература (Мацкив).',
    'У 21мс и 22мс в общих строках с учебной практикой и предметными парами занятия разнесены по подгруппам согласно столбцам и преподавателям.',
    'У 33МС во вторник объединённая ячейка экзамена ПМ.03 (15.00, Шевченко В.В., Игнатовская Е.В., О, ауд. ММ) развёрнута на пары 1–7, а у 23МС в четверг экзамен ОП.03 (14.30, Бородина И.В., Грекова А.Н., ГЛ, ауд. 3) развёрнут на пары 5–7; оба экзамена и «Разговоры о важном» (11ф) добавлены в события.',
  ],
  events: [
    { date: weekStart, startTime: '12:20', subject: 'Разговоры о важном', classroom: 'Актовый зал', groups: ['11ф'] },
    {
      date: '2026-12-08',
      startTime: '15:00',
      subject: subjects.экзПМ03,
      classroom: 'О, ауд. ММ',
      groups: ['33МС'],
    },
    { date: '2026-12-10', startTime: '14:30', subject: subjects.экзОП03, classroom: 'ГЛ, ауд. 3', groups: ['23МС'] },
  ],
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

console.log(JSON.stringify({ groups: groups.size, lessons: lessonCount, teachers: metadata.teachers, trip: lessons.length }));
