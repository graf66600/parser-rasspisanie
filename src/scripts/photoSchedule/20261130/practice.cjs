const fullWeekGroups = ['32ф', '33ф', '31фм', '41ф', '42ф', '43ф'];

const practiceBlocks = fullWeekGroups.map(group => {
  const days = Array.from({ length: 6 }, (_, index) => {
    const day = index + 1;
    let last = day === 6 && group !== '42ф' ? 6 : 7;
    if (day === 1 && group === '43ф') last = 6;
    return `${day}|1-${last}|пп`;
  });
  return [`@${group}`, ...days].join('\n');
});

const g31f = [
  '@31ф',
  '1|1-7|пп',
  '2|1-7|пп',
  '3|1-6|пп',
  '4|1-7|пп',
  '5|1-7|пп',
  '6|1-6|пп',
].join('\n');

const g51f = [
  '@51ф',
  '1|1-2|проф|Вацуро|ГЛ:10',
  '2|1-2|проф|Вацуро|ГЛ:10',
  '3|1-2|проф|Вацуро|ГЛ:10',
  '4|1-2|проф|Вацуро|ГЛ:10',
].join('\n');

module.exports = [g31f, ...practiceBlocks, g51f].join('\n');
