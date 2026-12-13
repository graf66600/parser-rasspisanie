const practiceGroups = new Map([
  ['31лм', [7, 7, 7, 7, 7, 6]],
  ['41лм', [7, 7, 7, 7, 7, 6]],
  ['41ф', [7, 7, 7, 7, 7, 6]],
  ['42ф', [7, 7, 7, 7, 7, 7]],
  ['43ф', [6, 7, 7, 7, 7, 6]],
  ['51ф', [7, 7, 7, 7, 7, 6]],
]);

module.exports = [...practiceGroups].flatMap(([group, days]) => [
  `@${group}`,
  ...days.map((last, index) => `${index + 1}|1-${last}|пп`),
]).join('\n');
