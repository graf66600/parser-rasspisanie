import http from 'http';
import fs from 'fs';
import path from 'path';
import { URL } from 'url';
import { StorageService } from './services/storageService.js';
import { CurriculumService } from './services/curriculumService.js';
import { JournalService } from './services/journalService.js';
import { StudentService } from './services/studentService.js';
import { CONFIG, DEFAULT_BELLS } from './config/config.js';
import { serveStaticFile, sendError, errorStatus, HttpError, corsHeaders } from './server/httpUtils.js';
import { handleScheduleRoutes } from './server/routes/scheduleRoutes.js';
import { handleStudentRoutes } from './server/routes/studentRoutes.js';
import { handleJournalRoutes } from './server/routes/journalRoutes.js';
import { findLatestScheduleFile, parseScheduleBuffer } from './services/scheduleFileHelper.js';
import { canAccessRecords, protectedRoute } from './server/recordAccess.js';

export class WebAppServer {
  private server: http.Server;
  private storage: StorageService;
  private curriculum: CurriculumService;
  private journal: JournalService;
  private students: StudentService;
  private publicDir: string;
  private defaultUserId = 1;

  constructor() {
    this.storage = StorageService.getInstance();
    this.curriculum = CurriculumService.getInstance();
    this.journal = JournalService.getInstance();
    this.students = StudentService.getInstance();
    this.publicDir = path.resolve(process.cwd(), 'public');

    void this.ensureInitialSchedule();
    this.server = http.createServer(this.handleRequest.bind(this));
  }

  private async ensureInitialSchedule(): Promise<void> {
    const existing = this.storage.getUserSchedule(this.defaultUserId);
    if (!existing || existing.lessons.length === 0) {
      const latest = findLatestScheduleFile();
      const candidates = latest ? [latest] : [];
      for (const file of candidates) {
        if (fs.existsSync(file)) {
          try {
            console.log(`📄 Загрузка начального расписания из ${file}...`);
            const buffer = fs.readFileSync(file);
            const res = await parseScheduleBuffer(buffer, DEFAULT_BELLS, CONFIG.DEFAULT_TEACHER, CONFIG.DEFAULT_SUBJECT);
            if (res.lessons.length > 0) {
              this.storage.saveUserSchedule(this.defaultUserId, this.defaultUserId, res.lessons);
              console.log(`✅ Найдено и загружено ${res.lessons.length} пар для преподавателя ${CONFIG.DEFAULT_TEACHER}`);
              break;
            }
          } catch (e) {
            console.error(`Ошибка чтения ${file}:`, e);
          }
        }
      }
    }
  }

  public start(port = 3000): Promise<number> {
    const host = process.env.HOST || (process.env.STAFF_NODE_OWNER_UID ? '0.0.0.0' : '127.0.0.1');
    return new Promise((resolve) => {
      this.server.listen(port, host, () => {
        console.log(`🌐 Веб-приложение (PWA) запущено: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
        resolve(port);
      });
    });
  }

  public stop(): void {
    this.server.close();
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      } catch {
        throw new HttpError(400, 'Некорректный URL или заголовок Host');
      }
      const pathname = parsedUrl.pathname;

      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders(req.headers.origin));
        res.end();
        return;
      }

      if (pathname.startsWith('/api/')) {
        if (protectedRoute(pathname, req.method)) {
          res.setHeader('Cache-Control', 'private, no-store');
          if (!await canAccessRecords(req)) {
            sendError(res, 'Требуется доступ владельца', 403);
            return;
          }
        }
        const scheduleHandled = await handleScheduleRoutes(req, res, pathname, parsedUrl, this.storage, this.defaultUserId);
        if (scheduleHandled) return;

        const studentHandled = await handleStudentRoutes(req, res, pathname, parsedUrl, this.students);
        if (studentHandled) return;

        const journalHandled = await handleJournalRoutes(req, res, pathname, parsedUrl, this.journal, this.curriculum);
        if (journalHandled) return;

        sendError(res, 'API маршрут не найден', 404);
        return;
      }

      serveStaticFile(res, this.publicDir, pathname);
    } catch (err: any) {
      console.error('Ошибка обработки запроса:', err);
      const status = errorStatus(err);
      const message = err instanceof HttpError ? err.message : 'Внутренняя ошибка сервера';
      sendError(res, message, status);
    }
  }
}
