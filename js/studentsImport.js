// Student roster file parsing (XLSX/XLS/CSV/TXT) with UTF-8/Windows-1251 detection
export const MAX_STUDENT_FILE_BYTES = 5 * 1024 * 1024;
const HEADER_RE = /^(№|п\/п|фио|студент|список|фамилия|имя|отчество|группа)/i;
const SINGLE_SURNAME_RE = /^[а-яёa-z][а-яёa-z'\u2010-]{1,}$/i;

export function cleanStudentCell(raw) {
  return String(raw || '').trim().replace(/^[\d\s.,\-()[\]]+/, '').trim();
}

export function isValidStudentName(name) {
  if (!name || name.length < 2 || HEADER_RE.test(name)) return false;
  if (name.includes(' ')) return name.length >= 3;
  return SINGLE_SURNAME_RE.test(name);
}

export function decodeStudentText(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD')) return utf8.replace(/^\uFEFF/, '');
  try {
    return new TextDecoder('windows-1251').decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return utf8.replace(/^\uFEFF/, '');
  }
}

export function parseStudentTextLines(text) {
  const names = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = /[;\t]/.test(line) ? line.split(/[;\t]/) : (line.includes(',') ? line.split(',') : [line]);
    for (const col of cols) {
      const cleaned = cleanStudentCell(col.replace(/^["']|["']$/g, ''));
      if (isValidStudentName(cleaned)) {
        names.push(cleaned);
        break;
      }
    }
  }
  return Array.from(new Set(names));
}

export function parseStudentRows(rows) {
  const names = [];
  for (const row of (rows || [])) {
    for (const cell of (row || [])) {
      const cleaned = cleanStudentCell(cell);
      if (isValidStudentName(cleaned)) {
        names.push(cleaned);
        break;
      }
    }
  }
  return Array.from(new Set(names));
}

export function isAllowedStudentFile(file) {
  const name = String(file?.name || '').toLowerCase();
  if (!/\.(xlsx|xls|csv|txt)$/.test(name)) {
    return { ok: false, error: 'Поддерживаются только файлы .xlsx, .xls, .csv, .txt.' };
  }
  if ((file?.size || 0) > MAX_STUDENT_FILE_BYTES) {
    return { ok: false, error: 'Файл слишком большой (максимум 5 МБ).' };
  }
  return { ok: true, isExcel: /\.(xlsx|xls)$/.test(name) };
}
