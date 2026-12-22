// Run: node --experimental-vm-modules --test tests/student-subgroups.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { SourceTextModule, SyntheticModule, createContext } = require('node:vm');

async function loadSubgroupsModule() {
  const storage = new Map();
  const context = createContext({
    console,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
  });

  const stateModule = {
    state: { studentSubgroups: {} },
  };

  const code = readFileSync('js/studentSubgroups.js', 'utf8');
  const module = new SourceTextModule(code, { context });

  const dependencies = new Map();
  await module.link((specifier) => {
    if (specifier === './state.js') {
      return new SyntheticModule(['state'], function () {
        this.setExport('state', stateModule.state);
      }, { context });
    }
    if (specifier === './supabaseClient.js') {
      return new SyntheticModule(['SUPABASE_URL', 'getSessionHeaders'], function () {
        this.setExport('SUPABASE_URL', 'https://example.supabase.co');
        this.setExport('getSessionHeaders', async () => null);
      }, { context });
    }
    if (!dependencies.has(specifier)) {
      dependencies.set(specifier, new SourceTextModule(readFileSync('js/' + specifier.slice(2), 'utf8'), { context }));
    }
    return dependencies.get(specifier);
  });

  await module.evaluate();
  return { ...module.namespace, state: stateModule.state };
}

test('first-year students already listed by Трипольский default to 2 unless manually assigned', async () => {
  const { state, getStudentSubgroup, setStudentSubgroup } = await loadSubgroupsModule();
  state.currentTeacher = 'Трипольский';
  for (const group of ['11ф', '11ФМ', '11МС']) {
    assert.equal(getStudentSubgroup(group, 'А', 0, 14), 2);
    setStudentSubgroup(group, 'А', 1);
    assert.equal(getStudentSubgroup(group, 'А', 0, 14), 1);
  }
  state.currentTeacher = 'Иванова';
  assert.equal(getStudentSubgroup('11ф', 'Б', 1, 14), 1);
});

test('Default split assigns students equally and ignores mutations when locked', async () => {
  const { state, getStudentSubgroup, setStudentSubgroup, splitGroupSubgroupsEqually } = await loadSubgroupsModule();
  assert.equal(getStudentSubgroup('31фм', 'Студент А', 0, 10), 1);
  assert.equal(getStudentSubgroup('31фм', 'Студент Б', 6, 10), 2);
  state.canUseJournal = false;
  setStudentSubgroup('31фм', 'Студент А', 2);
  splitGroupSubgroupsEqually('31фм', ['Студент А', 'Студент Б']);
  assert.equal(getStudentSubgroup('31фм', 'Студент А', 0, 10), 1);
});

test('Student subgroup can be changed and persisted', async () => {
  const { getStudentSubgroup, setStudentSubgroup } = await loadSubgroupsModule();
  setStudentSubgroup('31фм', 'Иванов Иван', 2);
  const sub = getStudentSubgroup('31фм', 'Иванов Иван', 0, 10);
  assert.equal(sub, 2, 'Иванов Иван should now be in subgroup 2');

  setStudentSubgroup('31фм', 'Иванов Иван', 1);
  const subAfterChange = getStudentSubgroup('31фм', 'Иванов Иван', 0, 10);
  assert.equal(subAfterChange, 1, 'Manual override should allow moving back to 1');
});

test('Mass actions: split equally, invert and set all', async () => {
  const {
    getStudentSubgroup,
    splitGroupSubgroupsEqually,
    setAllToSubgroup,
    invertGroupSubgroups,
  } = await loadSubgroupsModule();

  const students = ['Алексеев', 'Борисов', 'Васильев', 'Григорьев'];
  splitGroupSubgroupsEqually('тест1', students);
  assert.equal(getStudentSubgroup('тест1', 'Алексеев', 0, 4), 1);
  assert.equal(getStudentSubgroup('тест1', 'Григорьев', 3, 4), 2);

  invertGroupSubgroups('тест1', students);
  assert.equal(getStudentSubgroup('тест1', 'Алексеев', 0, 4), 2);
  assert.equal(getStudentSubgroup('тест1', 'Григорьев', 3, 4), 1);

  setAllToSubgroup('тест1', students, 1);
  assert.equal(getStudentSubgroup('тест1', 'Григорьев', 3, 4), 1);
});
