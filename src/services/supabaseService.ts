// ==========================================================================
// SUPABASE SERVICE: облачное хранение данных расписания и журнала
// ==========================================================================
import { Lesson } from '../types/schedule.js';
import { JournalEntry } from '../types/journal.js';

export const SUPABASE_URL = process.env.SUPABASE_URL || 'https://pojegdivnkuvyiizmesa.supabase.co';
const SUPABASE_READ_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_WRITE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const FETCH_TIMEOUT_MS = 8000;

export class SupabaseService {
  private static instance: SupabaseService;
  private url: string;
  private readKey: string;
  private writeKey: string;

  private constructor() {
    this.url = SUPABASE_URL.replace(/\/+$/, '');
    this.readKey = SUPABASE_READ_KEY;
    this.writeKey = SUPABASE_WRITE_KEY;
  }

  public static getInstance(): SupabaseService {
    if (!SupabaseService.instance) {
      SupabaseService.instance = new SupabaseService();
    }
    return SupabaseService.instance;
  }

  private get headers(): Record<string, string> {
    return this.buildHeaders(this.readKey);
  }

  private buildHeaders(key: string): Record<string, string> {
    return {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };
  }

  private request(input: string, init: RequestInit = {}): Promise<Response> {
    return fetch(input, { ...init, signal: init.signal || AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  }

  /**
   * Сохранить список преподавателей
   */
  public async saveTeachers(teachers: string[]): Promise<boolean> {
    if (!this.writeKey) return false;
    try {
      const rows = teachers.map((name) => ({
        name: name.trim(),
        is_default: name.trim() === 'Трипольский',
      }));

      const res = await this.request(`${this.url}/rest/v1/teachers`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(this.writeKey),
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify(rows),
      });

      return res.ok;
    } catch (e) {
      console.warn('⚠️ Supabase: ошибка сохранения преподавателей:', e);
      return false;
    }
  }

  /**
   * Получить список всех преподавателей
   */
  public async getTeachers(): Promise<string[] | null> {
    if (!this.readKey) return null;
    try {
      const res = await this.request(
        `${this.url}/rest/v1/teachers?select=name,is_default&order=is_default.desc,name.asc`,
        { headers: this.headers }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data)) return null;
      return data.map((item: any) => item.name);
    } catch (e) {
      console.warn('⚠️ Supabase: ошибка получения преподавателей:', e);
      return null;
    }
  }

  /**
   * Получить пары конкретного преподавателя
   */
  public async getLessons(teacher: string): Promise<Lesson[] | null> {
    if (!this.readKey) return null;
    try {
      const res = await this.request(
        `${this.url}/rest/v1/lessons?teacher_name=eq.${encodeURIComponent(teacher)}&order=day_of_week.asc,lesson_number.asc`,
        { headers: this.headers }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data)) return null;

      return data.map((row: any) => ({
        id: row.id,
        dayOfWeek: row.day_of_week,
        dayName: row.day_name,
        lessonNumber: row.lesson_number,
        startTime: row.start_time,
        endTime: row.end_time,
        subject: row.subject,
        group: row.group_name,
        subgroup: row.subgroup || undefined,
        classroom: row.classroom || '',
        teacher: row.teacher_name,
        weekType: row.week_type,
      }));
    } catch (e) {
      console.warn(`⚠️ Supabase: ошибка получения пар для ${teacher}:`, e);
      return null;
    }
  }

  /**
   * Сохранить список студентов группы
   */
  public async saveStudents(group: string, students: string[]): Promise<boolean> {
    if (!this.writeKey) return false;
    try {
      const writeHeaders = this.buildHeaders(this.writeKey);
      const uniqueNames = Array.from(new Set(students.map((name) => name.trim()).filter(Boolean)));
      if (uniqueNames.length > 0) {
        const rows = uniqueNames.map((name) => ({ group_name: group, full_name: name }));
        const upsertRes = await this.request(`${this.url}/rest/v1/students`, {
          method: 'POST',
          headers: { ...writeHeaders, Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify(rows),
        });
        if (!upsertRes.ok) return false;
      }

      // Only delete stale rows AFTER upsert succeeded so students can never be wiped on failure.
      const existing = await this.getStudents(group);
      if (!existing) return true;
      const keep = new Set(uniqueNames);
      for (const stale of existing.filter((name) => !keep.has(name.trim()))) {
        const delRes = await this.request(
          `${this.url}/rest/v1/students?group_name=eq.${encodeURIComponent(group)}&full_name=eq.${encodeURIComponent(stale)}`,
          { method: 'DELETE', headers: writeHeaders }
        );
        if (!delRes.ok) return false;
      }
      return true;
    } catch (e) {
      console.warn(`⚠️ Supabase: ошибка сохранения студентов группы ${group}:`, e);
      return false;
    }
  }

  /**
   * Получить студентов группы
   */
  public async getStudents(group: string): Promise<string[] | null> {
    if (!this.readKey) return null;
    try {
      const res = await this.request(
        `${this.url}/rest/v1/students?group_name=eq.${encodeURIComponent(group)}&order=full_name.asc`,
        { headers: this.headers }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data)) return null;
      return data.map((s: any) => s.full_name);
    } catch (e) {
      console.warn(`⚠️ Supabase: ошибка получения студентов группы ${group}:`, e);
      return null;
    }
  }

  /**
   * Сохранить запись занятия в журнал
   */
  public async saveJournalEntry(entry: JournalEntry): Promise<boolean> {
    if (!this.writeKey) return false;
    try {
      const row = {
        id: entry.id,
        date: entry.date,
        date_formatted: entry.dateFormatted,
        group_name: entry.group,
        teacher_name: entry.teacher || 'Трипольский',
        lesson_number: entry.lessonNumber,
        subject: entry.subject,
        start_time: entry.startTime,
        end_time: entry.endTime,
        classroom: entry.classroom || null,
        topic: entry.topic || null,
        topic_index: entry.topicIndex || null,
        course_lesson_number: entry.courseLessonNumber || null,
        type: entry.type || 'theory',
        subgroup: entry.subgroup || null,
        notes: entry.notes || null,
        attendance: entry.attendance || {},
      };

      const res = await this.request(`${this.url}/rest/v1/journal_entries`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(this.writeKey),
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify(row),
      });

      return res.ok;
    } catch (e) {
      console.warn('⚠️ Supabase: ошибка записи в журнал:', e);
      return false;
    }
  }

  /**
   * Получить записи журнала из Supabase
   */
  public async getJournalEntries(teacher?: string): Promise<JournalEntry[] | null> {
    if (!this.readKey) return null;
    try {
      let q = `${this.url}/rest/v1/journal_entries?order=date.asc,lesson_number.asc`;
      if (teacher) {
        q += `&teacher_name=eq.${encodeURIComponent(teacher)}`;
      }
      const res = await this.request(q, { headers: this.headers });
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data)) return null;
      return data.map((r: any) => ({
        id: r.id, date: r.date, dateFormatted: r.date_formatted,
        group: r.group_name, teacher: r.teacher_name, lessonNumber: r.lesson_number,
        subject: r.subject, startTime: r.start_time, endTime: r.end_time,
        classroom: r.classroom || '', topic: r.topic || '', topicIndex: r.topic_index,
        courseLessonNumber: r.course_lesson_number, type: r.type || 'theory',
        subgroup: r.subgroup || null, notes: r.notes || '', attendance: r.attendance || {},
        status: 'completed', completedAt: r.created_at || new Date().toISOString(),
      }));
    } catch (e) {
      console.warn('⚠️ Supabase: ошибка чтения журнала:', e);
      return null;
    }
  }
}
