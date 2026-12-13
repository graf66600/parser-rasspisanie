const { readFileSync } = require('node:fs');
const { SourceTextModule, SyntheticModule, createContext } = require('node:vm');

async function load(state, document = { getElementById: () => null }) {
  const context = createContext({ console, document });
  const modules = new Map();
  modules.set('./state.js', new SyntheticModule(['state', 'formatLocalDate'], function () {
    this.setExport('state', state);
    this.setExport('formatLocalDate', () => '2026-11-09');
  }, { context }));
  const get = name => {
    if (!modules.has(name)) modules.set(name, new SourceTextModule(readFileSync(`js/${name.slice(2)}`, 'utf8'), { context }));
    return modules.get(name);
  };
  for (const name of ['./lessonProgress.js', './topicHelper.js', './journalStats.js', './journalSummaryView.js',
    './scheduleCompletion.js']) {
    const module = get(name);
    if (module.status === 'unlinked') await module.link(get);
    if (module.status === 'linked') await module.evaluate();
  }
  return Object.assign({}, ...[...modules.values()].map(m => m.namespace));
}

function fixture() {
  return { currentTeacher: 'Трипольский',
    curriculumPrograms: JSON.parse(readFileSync('data/curriculum.json', 'utf8')),
    schedule: JSON.parse(readFileSync('tests/fixtures/schedule-20261109.json', 'utf8')), journalEntries: [] };
}
const entry = overrides => ({ group: '11фм', teacher: 'Трипольский', subject: 'Информатика',
  subgroup: 2, date: '2026-11-02', lessonNumber: 3, type: 'practice', ...overrides });

module.exports = { load, fixture, entry };
