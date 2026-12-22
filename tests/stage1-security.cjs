const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { SourceTextModule, SyntheticModule, createContext } = require('node:vm');
const { load, fixture, entry } = require('./journal-report-fixture.cjs');

const XSS = '<img src=x onerror=alert(1)>';

async function loadModule(file, deps = {}, globals = {}) {
  const context = createContext({ console, ...globals });
  const cache = new Map();
  const resolve = (specifier) => {
    if (cache.has(specifier)) return cache.get(specifier);
    if (deps[specifier]) {
      const mod = new SyntheticModule(Object.keys(deps[specifier]), function () {
        for (const [k, v] of Object.entries(deps[specifier])) this.setExport(k, v);
      }, { context });
      cache.set(specifier, mod);
      return mod;
    }
    const mod = new SourceTextModule(readFileSync('js/' + specifier.slice(2), 'utf8'), { context });
    cache.set(specifier, mod);
    return mod;
  };
  const root = resolve(file);
  await root.link(resolve);
  await root.evaluate();
  return root.namespace;
}

test('journalCard escapes XSS payloads and hides edit/delete when locked', async () => {
  const state = { currentTeacher: 'Трипольский', curriculumPrograms: [], canUseJournal: false, isGuestMode: false };
  const el = () => ({ className: '', innerHTML: '', querySelector: () => null, addEventListener: () => {} });
  const { createHistoryCardElement } = await loadModule('./journalCard.js', {
    './state.js': { state },
  }, { document: { createElement: el } });

  const card = createHistoryCardElement({
    id: 'xss-1',
    group: XSS,
    subgroup: XSS,
    date: XSS,
    lessonNumber: '1',
    topic: XSS,
    notes: XSS,
    attendance: { [XSS]: { status: 'absent', grade: '5" onclick="alert(1)' } },
  }, { onDelete: () => {}, onEdit: () => {} });

  assert.doesNotMatch(card.innerHTML, /<img\b/i);
  assert.doesNotMatch(card.innerHTML, /onclick="alert/i);
  assert.doesNotMatch(card.innerHTML, /history-edit-btn/);
  assert.doesNotMatch(card.innerHTML, /history-del-btn/);
});

test('summary escapes malformed date and subgroup in table headers', async () => {
  const state = fixture();
  state.studentsByGroup = { '11фм': [XSS] };
  state.journalEntries = [entry({
    id: 'xss-sum',
    date: `2026-10-01">${XSS}`,
    subgroup: `2">${XSS}`,
    topic: XSS,
    attendance: { [XSS]: { status: 'present', grade: '5" onclick="alert(1)' } },
  })];
  const container = {};
  const api = await load(state, { getElementById: (id) => id === 'summaryTableContainer' ? container : null });
  api.renderSummaryTable('11фм');
  assert.doesNotMatch(container.innerHTML, /<img\b/i);
  assert.doesNotMatch(container.innerHTML, /onclick="alert/i);
});

test('notificationToast escapes icon parameter', async () => {
  const container = { id: 'pwaToastContainer', innerHTML: '', appendChild: (node) => { container.last = node; } };
  const doc = {
    body: { contains: () => true, appendChild: () => {} },
    getElementById: () => container,
    createElement: () => ({ className: '', innerHTML: '', style: {}, querySelector: () => null, addEventListener: () => {} }),
  };
  const { showInAppToast } = await loadModule('./notificationToast.js', {}, {
    document: doc,
    requestAnimationFrame: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  showInAppToast({ title: 'Test', body: 'Line 1', icon: XSS });
  assert.doesNotMatch(container.last.innerHTML, /<img\b/i);
});

test('scheduleCompletion returns empty when canUseJournal is false even if not guest', async () => {
  const { scheduleCompletion } = await loadModule('./scheduleCompletion.js');
  const state = {
    currentTeacher: 'Трипольский',
    isGuestMode: false,
    canUseJournal: false,
    schedule: { weekStart: '2026-11-09', weekEnd: '2026-11-14', lessons: [{ dayOfWeek: 1, lessonNumber: 1, group: '11ф' }] },
    journalEntries: [],
  };
  const result = scheduleCompletion(state, [], {}, new Date('2026-11-15T12:00:00Z'));
  assert.equal(result.missing.length, 0);
  assert.equal(result.days.size, 0);
});

test('studentSubgroups contains no hardcoded surname and supabaseClient ignores localStorage URL override', () => {
  const subgroupsSrc = readFileSync('js/studentSubgroups.js', 'utf8');
  assert.doesNotMatch(subgroupsSrc, /кипарис/i);
  const clientSrc = readFileSync('js/supabaseClient.js', 'utf8');
  assert.doesNotMatch(clientSrc, /raspisanie-supabase-url/);
});
