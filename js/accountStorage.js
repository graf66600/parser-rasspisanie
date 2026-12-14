let namespace = 'guest';
let version = 0;

export function selectAccountStorage(next) {
  if (namespace !== next) {
    namespace = next;
    version++;
  }
}

export const accountStorageVersion = () => version;
export const accountCanSync = () => namespace.startsWith('cloud:');
export const accountHasRecords = () => namespace !== 'guest';
const scopedKey = key => `${key}:account:${namespace}`;
export function readAccountValue(key) {
  if (!accountHasRecords()) return null;
  const value = localStorage.getItem(scopedKey(key));
  // An already authorised device can consult its old journal locally. The old outbox never follows it.
  if (value === null && namespace === 'local:legacy-owner'
    && ['pwa_journal', 'pwa_custom_students', 'pwa_student_subgroups'].includes(key)) {
    return localStorage.getItem(key);
  }
  return value;
}
export function writeAccountValue(key, value) {
  if (accountHasRecords()) localStorage.setItem(scopedKey(key), value);
}
export function removeAccountValue(key) {
  if (accountHasRecords()) localStorage.removeItem(scopedKey(key));
}
