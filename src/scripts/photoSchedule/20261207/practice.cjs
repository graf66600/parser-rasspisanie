const sevenDaysGroups = ['31фм', '41ф', '51ф'];

const sevenSixBlocks = sevenDaysGroups.map(group => {
  const days = Array.from({ length: 6 }, (_, index) => {
    const day = index + 1;
    return `${day}|1-${day === 6 ? 6 : 7}|пп`;
  });
  return [`@${group}`, ...days].join('\n');
});

const g42f = [
  '@42ф',
  ...Array.from({ length: 6 }, (_, index) => `${index + 1}|1-7|пп`),
].join('\n');

const g43f = [
  '@43ф',
  '1|1-6|пп',
  '2|1-7|пп',
  '3|1-7|пп',
  '4|1-7|пп',
  '5|1-7|пп',
  '6|1-6|пп',
].join('\n');

module.exports = [sevenSixBlocks[0], sevenSixBlocks[1], g42f, g43f, sevenSixBlocks[2]].join('\n');
