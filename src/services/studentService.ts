import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { CONFIG } from '../config/config.js';
import { writeJsonAtomic } from './atomicJson.js';

export interface GroupStudentsMap {
  [group: string]: string[];
}

const isForbiddenKey = (key: string) => key === '__proto__' || key === 'constructor' || key === 'prototype';

export class StudentService {
  private static instance: StudentService;
  private studentsFile: string;
  private data: GroupStudentsMap = Object.create(null);
  private loadFailed = false;

  private constructor() {
    this.studentsFile = path.resolve(CONFIG.DATA_DIR, 'students.json');
    this.load();
  }

  public static getInstance(): StudentService {
    if (!StudentService.instance) {
      StudentService.instance = new StudentService();
    }
    return StudentService.instance;
  }

  private load(): void {
    try {
      const next: GroupStudentsMap = Object.create(null);
      if (fs.existsSync(this.studentsFile)) {
        const raw = fs.readFileSync(this.studentsFile, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Некорректный формат файла студентов');
        }
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (isForbiddenKey(key) || !Array.isArray(value)) continue;
          next[key] = value.map((item) => String(item));
        }
      }
      this.data = next;
    } catch (err) {
      this.loadFailed = true;
      console.error('Ошибка загрузки студентов (запись заблокирована для сохранности данных):', err);
      this.data = Object.create(null);
    }
  }

  private save(): void {
    if (this.loadFailed) {
      throw new Error('Исходный файл студентов не прочитан. Перезапись запрещена до восстановления.');
    }
    writeJsonAtomic(this.studentsFile, this.data);
  }

  public normalizeGroup(group: string): string {
    return group.toLowerCase().replace(/[^0-9а-яёa-z]/gi, '').trim();
  }

  public getGroups(): string[] {
    return Object.keys(this.data);
  }

  public getStudents(group: string): string[] {
    const clean = this.normalizeGroup(group);
    if (!clean) return [];
    const key = Object.keys(this.data).find((k) => this.normalizeGroup(k) === clean);
    return key ? [...this.data[key]] : [];
  }

  public setStudents(group: string, students: string[]): void {
    const groupKey = group.trim();
    if (!groupKey || isForbiddenKey(groupKey)) return;
    const cleanList = students
      .map((s) => s.trim().replace(/^[\d\s\.\,\-\)\(\]]+/, '').trim())
      .filter((s) => s.length > 0);

    // Удаляем дубликаты
    const unique = Array.from(new Set(cleanList));
    this.data[groupKey] = unique;
    this.save();
  }

  public addStudent(group: string, studentName: string): void {
    const trimmed = studentName.trim().replace(/^[\d\s\.\,\-\)\(\]]+/, '').trim();
    const groupKey = group.trim();
    if (!trimmed || !groupKey || isForbiddenKey(groupKey)) return;

    if (!Object.prototype.hasOwnProperty.call(this.data, groupKey)) {
      this.data[groupKey] = [];
    }

    if (!this.data[groupKey].includes(trimmed)) {
      this.data[groupKey].push(trimmed);
      this.data[groupKey].sort((a, b) => a.localeCompare(b, 'ru'));
      this.save();
    }
  }

  public removeStudent(group: string, studentName: string): boolean {
    const groupKey = Object.keys(this.data).find(
      (k) => this.normalizeGroup(k) === this.normalizeGroup(group)
    );
    if (!groupKey || !this.data[groupKey]) return false;

    const initialLen = this.data[groupKey].length;
    this.data[groupKey] = this.data[groupKey].filter((s) => s !== studentName.trim());
    if (this.data[groupKey].length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  /**
   * Парсинг файла со студентами (Excel, TXT или CSV)
   */
  public parseStudentFile(buffer: Buffer, filename: string): string[] {
    const ext = path.extname(filename).toLowerCase();
    const students: string[] = [];

    if (ext === '.xlsx' || ext === '.xls') {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const firstSheetName = workbook.SheetNames[0];
      if (firstSheetName) {
        const sheet = workbook.Sheets[firstSheetName];
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

        for (const row of rows) {
          if (!row || row.length === 0) continue;
          // Ищем текстовую ячейку, похожую на ФИО
          for (const cell of row) {
            const val = String(cell || '').trim();
            if (val && !val.match(/^(№|п\/п|фио|студент|список|группа|дата)/i)) {
              const cleaned = val.replace(/^[\d\s\.\,\-\)\(\]]+/, '').trim();
              if (cleaned.length >= 3 && cleaned.includes(' ')) {
                students.push(cleaned);
                break;
              } else if (cleaned.length >= 2 && !cell.toString().match(/^\d+$/)) {
                students.push(cleaned);
                break;
              }
            }
          }
        }
      }
    } else {
      // Текстовый файл или CSV
      const content = buffer.toString('utf8');
      const lines = content.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.match(/^(№|п\/п|фио|студент|список|группа)/i)) continue;
        const cleaned = trimmed.replace(/^[\d\s\.\,\-\)\(\]]+/, '').trim();
        if (cleaned) {
          students.push(cleaned);
        }
      }
    }

    return Array.from(new Set(students));
  }
}
