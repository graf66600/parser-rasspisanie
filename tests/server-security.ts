import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import type http from 'node:http';
import { handleJournalRoutes } from '../src/server/routes/journalRoutes';
import { JournalService } from '../src/services/journalService';
import { StudentService } from '../src/services/studentService';
import { cleanSubjectName, extractDayFromText, fillSheetDataMerges, looksLikeGroupName } from '../src/services/parser/parserUtils';
import { parseAsGridMatrix } from '../src/services/parser/gridMatrixStrategy';
import { DEFAULT_BELLS } from '../src/config/config';
import { allowedOrigin } from '../src/server/httpUtils';

function mockReq(method: string): http.IncomingMessage {
  return Object.assign(Readable.from([]), { method, headers: {} }) as http.IncomingMessage;
}
function mockRes() {
  const result = { status: 0, data: undefined as any };
  const res = {
    writeHead(status: number) { result.status = status; },
    end(body: string) { result.data = JSON.parse(body); },
  } as unknown as http.ServerResponse;
  return { result, res };
}

test('DELETE /api/journal with malformed percent-encoding returns 400', async () => {
  const { result, res } = mockRes();
  const url = new URL('http://localhost/api/journal/%E0%A4%A');
  await handleJournalRoutes(mockReq('DELETE'), res, '/api/journal/%E0%A4%A', url, JournalService.getInstance(), {} as any);
  assert.equal(result.status, 400);
  assert.equal(result.data.success, false);
});

test('JournalService and StudentService isolate 11ф from 11фм and guard prototype keys', () => {
  const journal = JournalService.getInstance();
  const e1 = journal.recordLesson({
    syncCloud: false, date: '2026-10-01', group: '11ф', subject: 'Информатика',
    lessonNumber: 1, startTime: '08:00', endTime: '09:20', topic: 'Урок 11ф',
  });
  const e2 = journal.recordLesson({
    syncCloud: false, date: '2026-10-01', group: '11фм', subject: 'Информатика',
    lessonNumber: 2, startTime: '09:30', endTime: '10:50', topic: 'Урок 11фм',
  });
  const h11fm = journal.getGroupHistory('11фм');
  assert.ok(h11fm.some((e) => e.id === e2.id));
  assert.ok(!h11fm.some((e) => e.id === e1.id));
  journal.deleteEntry(e1.id);
  journal.deleteEntry(e2.id);

  const students = StudentService.getInstance();
  students.setStudents('11ф', ['Студент 11ф']);
  students.setStudents('11фм', ['Студент 11фм']);
  assert.deepEqual(students.getStudents('11ф'), ['Студент 11ф']);
  assert.deepEqual(students.getStudents('11фм'), ['Студент 11фм']);
  students.setStudents('__proto__', ['Bad']);
  students.setStudents('toString', ['Bad']);
  assert.equal(({} as any).polluted, undefined);
});

test('Parser helpers escape regex, bound merges, avoid false day matches and accept 5th-year groups', () => {
  assert.doesNotThrow(() => cleanSubjectName('Информатика [(Иванов)]', '[(Иванов)]'));
  assert.equal(extractDayFromText('Автоматика и средства'), null);
  assert.equal(extractDayFromText('Вт'), 2);
  assert.equal(looksLikeGroupName('51ф'), true);

  const gridLessons = parseAsGridMatrix([['День', 'Предмет'], ['Пн', 'Химия Петров']], '', '', DEFAULT_BELLS, 'Лист1');
  assert.equal(gridLessons.length, 0);

  const hugeSheet: any = { A3: { v: 'X' }, '!merges': [{ s: { r: 2, c: 0 }, e: { r: 100000, c: 0 } }] };
  fillSheetDataMerges(hugeSheet);
  assert.equal(hugeSheet.A10, undefined);
});

test('CORS allows localhost and GitHub Pages origins while rejecting arbitrary origins', () => {
  assert.equal(allowedOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(allowedOrigin('https://graf66600.github.io'), 'https://graf66600.github.io');
  assert.equal(allowedOrigin('https://evil.example'), null);
});
