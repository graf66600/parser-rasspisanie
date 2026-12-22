import * as xlsx from 'xlsx';
import { Lesson, LessonTime } from '../../types/schedule.js';
import { DAY_NAME_TO_NUMBER } from '../../config/config.js';

export function parseTimeRange(text: string): { startTime: string; endTime: string } | null {
  if (!text) return null;
  const match = text.match(/(\d{1,2})[.:](\d{2})\s*[-–—]\s*(\d{1,2})[.:](\d{2})/);
  if (!match) return null;
  const startH = match[1].padStart(2, '0');
  const startM = match[2];
  const endH = match[3].padStart(2, '0');
  const endM = match[4];
  return {
    startTime: `${startH}:${startM}`,
    endTime: `${endH}:${endM}`,
  };
}

export function extractLessonNumber(text: string): number | null {
  if (!text) return null;
  const clean = String(text).trim();
  if (/^\d{3,}$/.test(clean)) return null;
  // Standalone number 1-10 or "1 пара", "Пара 1", "№ 1"
  const match =
    clean.match(/^(?:[№#]\s*)?([1-9]|10)(?:\s*(?:пара|урок))?$/i) ||
    clean.match(/^(?:пара|урок)\s*([1-9]|10)$/i) ||
    clean.match(/\b([1-9]|10)\s*(?:пара|урок)\b/i);
  if (match) {
    const num = parseInt(match[1], 10);
    if (num >= 1 && num <= 10) return num;
  }
  return null;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractDayFromText(text: string): number | null {
  if (!text) return null;
  const clean = text.toLowerCase().trim();
  for (const [key, val] of Object.entries(DAY_NAME_TO_NUMBER)) {
    if (key.length <= 3) {
      const re = new RegExp(`(?:^|[^а-яёa-z])${escapeRegExp(key)}(?:$|[^а-яёa-z])`, 'i');
      if (re.test(clean)) return val;
    } else if (clean.includes(key)) {
      return val;
    }
  }
  return null;
}

export function looksLikeGroupName(text: string): boolean {
  if (!text || text.length > 20) return false;
  const lower = text.toLowerCase();
  if (lower.includes('день') || lower.includes('пара') || lower.includes('урок') || lower.includes('время')) {
    return false;
  }
  return /[0-5]\s?[а-яёa-z]{1,5}|[а-яёa-z]{2,4}-\d{2}/i.test(text);
}

export function extractClassroom(text: string): string {
  const match = text.match(/(?:каб\.?|ауд\.?|к\.)\s*([0-9а-яА-ЯёЁ\/-]+)/i);
  if (match) {
    return match[1].trim();
  }
  const roomMatch = text.match(/\b([1-9]\d{2}[а-яА-Я]?)\b/);
  if (roomMatch) {
    return roomMatch[1].trim();
  }
  return '';
}

export function findClassroomNearCell(matrix: any[][], r: number, c: number): string {
  if (c + 1 < (matrix[r]?.length || 0)) {
    const right = extractClassroom(String(matrix[r][c + 1] || ''));
    if (right) return right;
  }
  if (r + 1 < matrix.length) {
    const below = extractClassroom(String(matrix[r + 1][c] || ''));
    if (below) return below;
  }
  return '';
}

export function findLessonNumberNearCell(matrix: any[][], r: number, c: number): number {
  for (let col = Math.min(c, 3); col >= 0; col--) {
    const val = String(matrix[r][col] || '').trim();
    const num = extractLessonNumber(val);
    if (num) return num;
  }

  for (let row = 0; row < Math.min(r, 4); row++) {
    const val = String(matrix[row][c] || '').trim();
    const num = extractLessonNumber(val);
    if (num) return num;
  }

  const cellVal = String(matrix[r][c] || '').trim();
  const cellNum = extractLessonNumber(cellVal);
  if (cellNum) return cellNum;

  return 1;
}

export function findGroupNearCell(matrix: any[][], r: number, c: number): string {
  for (let row = 0; row < Math.min(r, 4); row++) {
    const val = String(matrix[row][c] || '').trim();
    if (looksLikeGroupName(val)) {
      return val;
    }
  }

  const cellVal = String(matrix[r][c] || '').trim();
  const groupInCell = cellVal.match(/\b([1-4]\s?[А-ЯЁA-Z]{2,6}[а-яё]?|[А-ЯЁA-Z]{2,4}-\d{2,3})\b/u);
  if (groupInCell) {
    return groupInCell[1].trim();
  }

  return '';
}

export function getLessonTimes(num: number, bells: LessonTime[]): { startTime: string; endTime: string } {
  const found = bells.find((b) => b.lessonNumber === num);
  if (found) {
    return { startTime: found.startTime, endTime: found.endTime };
  }
  return { startTime: '08:30', endTime: '10:00' };
}

export function cleanSubjectName(cellValue: string, teacherFilter: string): string {
  const withoutTeacher = teacherFilter
    ? cellValue.replace(new RegExp(`.*${escapeRegExp(teacherFilter)}[^\\n]*`, 'gi'), '')
    : cellValue;
  const cleaned = withoutTeacher
    .replace(/(?:каб\.?|ауд\.?|к\.)\s*[0-9а-яА-ЯёЁ\/-]+/gi, '')
    .replace(/\b[1-9]\d{2}[а-яА-Я]?\b/g, '')
    .trim();

  const lines = cleaned.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length > 0) {
    return lines[0];
  }
  return 'Информатика';
}

export function deduplicateLessons(lessons: Lesson[]): Lesson[] {
  const seen = new Set<string>();
  const result: Lesson[] = [];

  for (const l of lessons) {
    const key = `${(l.teacher || '').toLowerCase()}_${l.dayOfWeek}_${l.lessonNumber}_${l.subject.toLowerCase()}_${l.group.toLowerCase()}_${l.subgroup || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(l);
    }
  }

  return result;
}

const MAX_MERGE_ROWS = 500;
const MAX_MERGE_COLS = 50;
const MAX_TOTAL_MERGE_CELLS = 20_000;

export function fillSheetDataMerges(sheet: xlsx.WorkSheet, minRow: number = 2): void {
  if (!sheet || !sheet['!merges']) return;
  let filledCells = 0;
  for (const merge of sheet['!merges']) {
    if (merge.s.r < minRow) continue;
    if (merge.e.r - merge.s.r > MAX_MERGE_ROWS || merge.e.c - merge.s.c > MAX_MERGE_COLS) continue;
    const startCellAddress = xlsx.utils.encode_cell(merge.s);
    const startCell = sheet[startCellAddress];
    if (!startCell || startCell.v === undefined || startCell.v === '') continue;
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (filledCells >= MAX_TOTAL_MERGE_CELLS) return;
        const addr = xlsx.utils.encode_cell({ r, c });
        if (!sheet[addr] || sheet[addr].v === undefined || sheet[addr].v === '') {
          sheet[addr] = { ...startCell };
          filledCells++;
        }
      }
    }
  }
}
