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
export const readAccountValue = key => accountHasRecords() ? localStorage.getItem(scopedKey(key)) : null;
export function writeAccountValue(key, value) {
  if (accountHasRecords()) localStorage.setItem(scopedKey(key), value);
}
export function removeAccountValue(key) {
  if (accountHasRecords()) localStorage.removeItem(scopedKey(key));
}
export function clearAccountStorage() {
  if (!accountHasRecords() || typeof localStorage === 'undefined') return;
  const suffix = `:account:${namespace}`;
  const toRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.endsWith(suffix)) toRemove.push(key);
  }
  for (const key of toRemove) localStorage.removeItem(key);
}
