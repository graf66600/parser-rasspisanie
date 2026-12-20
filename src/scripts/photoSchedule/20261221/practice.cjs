module.exports = ['31лм', '41лм'].flatMap(group => [
  `@${group}`,
  ...[7, 7, 7, 7, 7, 6].map((last, index) => `${index + 1}|1-${last}|пп`),
]).join('\n');
