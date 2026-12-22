import { WebAppServer } from './server.js';

async function bootstrap() {
  console.log('🚀 Инициализация системы расписания...');

  // Запуск PWA веб-сервера
  const port = Number(process.env.PORT) || 3000;
  const webAppServer = new WebAppServer();
  await webAppServer.start(port);
  console.log(`📱 PWA приложение доступно по ссылке: http://localhost:${port}`);

  // Graceful shutdown
  const stopHandler = (signal: string) => {
    console.log(`\n🛑 Получен сигнал ${signal}. Завершение работы...`);
    webAppServer.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => stopHandler('SIGINT'));
  process.once('SIGTERM', () => stopHandler('SIGTERM'));
}

bootstrap();
