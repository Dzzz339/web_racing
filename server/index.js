const path = require('path');
const os = require('os');
const express = require('express');
const expressWs = require('express-ws');
const hbs = require('hbs');

const { initDatabase, getLeaderboard, getRecentRaces, getStats } = require('./db/database');
const { getTrackSummaries, TRACKS } = require('../shared/tracks');
const { RoomManager } = require('./game/RoomManager');
const { createApiRouter } = require('./routes/api');
const { setupWebSocket } = require('./ws/socketHandler');

const PORT = Number(process.env.PORT) || 3000;

// 1. Инициализация SQLite БД
initDatabase();

// 2. Инициализация Express и WebSockets (express-ws)
const app = express();
expressWs(app);

// 3. Шаблонизатор Handlebars (hbs)
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, '..', 'views'));

hbs.registerHelper('formatMs', (ms) => {
  if (!ms || ms <= 0) return '—';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const millis = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
});

hbs.registerHelper('trackName', (trackId) => {
  return TRACKS[trackId] ? TRACKS[trackId].name : trackId;
});

hbs.registerHelper('inc', (val) => Number(val) + 1);

// 4. Middleware: парсинг JSON и раздача статики
app.use(express.json());
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));
app.use(express.static(path.join(__dirname, '..', 'public')));

// 5. Игровой менеджер комнат, REST API и WebSocket-маршрут
const roomManager = new RoomManager();
app.use('/api', createApiRouter(roomManager));
setupWebSocket(app, roomManager);

// Вспомогательная функция: локальный IPv4 адрес для игры по локальной сети
function getLocalIp() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        candidates.push(iface.address);
      }
    }
  }
  const preferred = candidates.find(
    (ip) => ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.')
  );
  return preferred || candidates[0] || 'localhost';
}

// 6. Страницы (SSR через Handlebars)
app.get('/', (req, res) => {
  const tracks = getTrackSummaries();
  res.render('index', {
    title: 'Гонки по кампусу НГТУ',
    tracks,
    mainTrack: tracks[0],
    lanUrl: `http://${getLocalIp()}:${PORT}`
  });
});

app.get('/records', (req, res) => {
  const tracks = getTrackSummaries();
  const mainTrack = tracks[0];
  const records = getLeaderboard(mainTrack.id, 50);
  const recentRaces = getRecentRaces(15);
  const stats = getStats();

  res.render('records', {
    title: 'Таблица рекордов — Гонки НГТУ',
    tracks,
    mainTrack,
    records,
    recentRaces,
    stats
  });
});

// 7. Запуск сервера
const server = app.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  console.log(`Локальная сеть: http://${ip}:${PORT}`);
  console.log(`Рекорды:        http://localhost:${PORT}/records`);
});

module.exports = { app, server };
