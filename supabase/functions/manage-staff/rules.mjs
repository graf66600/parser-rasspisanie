export const internalDomain = 'staff.schedule.invalid';
const cyrillic = Object.fromEntries(Array.from('абвгдеёжзийклмнопрстуфхцчшщъыьэюяіїєґ')
  .map((letter, index) => [letter, 'a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya i yi ye g'
    .split(' ')[index]]));

export function loginBase(surname) {
  return Array.from(surname.toLowerCase().normalize('NFD').replace(/е\u0308/g, 'ё').replace(/и\u0306/g, 'й')
    .replace(/і\u0308/g, 'ї')).map(letter => cyrillic[letter] ?? letter).join('')
    .replace(/[^a-z]/g, '').slice(0, 45);
}

export function issuePassword() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*?+';
  const limit = 256 - (256 % alphabet.length);
  const bytes = new Uint8Array(8);
  while (true) {
    crypto.getRandomValues(bytes);
    if (bytes.some(byte => byte >= limit)) continue;
    const password = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
    // Reject whole candidates so every valid password is equally likely.
    if (/[A-Z]/.test(password) && /[a-z]/.test(password) &&
      /[0-9]/.test(password) && /[!@#$%^&*?+]/.test(password)) return password;
  }
}

export const isUuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const isOwner = (configured, user) => isUuid(configured) && user?.id === configured && !user.is_anonymous;

export function sessionId(token) {
  try {
    const raw = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = raw + '='.repeat((4 - (raw.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return isUuid(payload.session_id) ? payload.session_id : null;
  } catch {
    return null;
  }
}

export function accountFields(input) {
  const surname = typeof input.surname === 'string' ? input.surname.trim().normalize('NFC') : '';
  const scheduleLabel = input.scheduleLabel == null ? null : String(input.scheduleLabel).trim();
  if (!/^[\p{L}]+(?:[ ’'\u2010-][\p{L}]+)*$/u.test(surname)
    || surname.length > 120 || !loginBase(surname)
    || (input.role !== undefined && input.role !== 'teacher')
    || !validLabel(scheduleLabel)) return null;
  return { surname, scheduleLabel };
}

export const validLabel = value => value === null || (typeof value === 'string' &&
  value.length > 0 && value.length <= 120 && !/[,;/\p{Cc}]/u.test(value));
