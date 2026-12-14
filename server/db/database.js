const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'racing.sqlite');

let db = null;

function initDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS races (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_name TEXT NOT NULL,
      track_id TEXT NOT NULL,
      laps INTEGER NOT NULL,
      players_count INTEGER NOT NULL,
      winner_name TEXT NOT NULL,
      winner_time_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS lap_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      track_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      car_color TEXT NOT NULL,
      best_lap_ms INTEGER NOT NULL,
      total_time_ms INTEGER,
      laps INTEGER NOT NULL,
      is_bot INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_lap_records_track_time
      ON lap_records (track_id, best_lap_ms ASC);
  `);

  return db;
}

function getDb() {
  if (!db) {
    initDatabase();
  }
  return db;
}

/**
 * Сохранение результатов завершённого заезда в рамках ACID-транзакции.
 */
function saveRaceResult({ roomName, trackId, laps, results }) {
  const conn = getDb();
  if (!results || results.length === 0) return;

  const winner = results[0];
  const insertRace = conn.prepare(`
    INSERT INTO races (room_name, track_id, laps, players_count, winner_name, winner_time_ms)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertRecord = conn.prepare(`
    INSERT INTO lap_records (track_id, player_name, car_color, best_lap_ms, total_time_ms, laps, is_bot)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  conn.exec('BEGIN TRANSACTION;');
  try {
    insertRace.run(
      roomName,
      trackId,
      laps,
      results.length,
      winner.name,
      Math.round(winner.finishTimeMs || 0)
    );

    for (const r of results) {
      if (r.bestLapMs && r.bestLapMs > 0 && !r.isBot) {
        insertRecord.run(
          trackId,
          r.name,
          r.color,
          Math.round(r.bestLapMs),
          r.finishTimeMs ? Math.round(r.finishTimeMs) : null,
          laps,
          r.isBot ? 1 : 0
        );
      }
    }

    conn.exec('COMMIT;');
  } catch (err) {
    conn.exec('ROLLBACK;');
    throw err;
  }
}

/**
 * Получить таблицу рекордов (всех или по конкретной трассе).
 */
function getLeaderboard(trackId = null, limit = 25) {
  const conn = getDb();
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));

  if (trackId) {
    const stmt = conn.prepare(`
      SELECT id, track_id, player_name, car_color, best_lap_ms, total_time_ms, laps, created_at
      FROM lap_records
      WHERE track_id = ? AND is_bot = 0
      ORDER BY best_lap_ms ASC
      LIMIT ?
    `);
    return stmt.all(trackId, safeLimit);
  }

  const stmt = conn.prepare(`
    SELECT id, track_id, player_name, car_color, best_lap_ms, total_time_ms, laps, created_at
    FROM lap_records
    WHERE is_bot = 0
    ORDER BY best_lap_ms ASC
    LIMIT ?
  `);
  return stmt.all(safeLimit);
}

/**
 * Получить историю последних заездов.
 */
function getRecentRaces(limit = 15) {
  const conn = getDb();
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
  const stmt = conn.prepare(`
    SELECT id, room_name, track_id, laps, players_count, winner_name, winner_time_ms, created_at
    FROM races
    ORDER BY id DESC
    LIMIT ?
  `);
  return stmt.all(safeLimit);
}

/**
 * Агрегированная статистика по трассам (COUNT, MIN, GROUP BY).
 */
function getStats() {
  const conn = getDb();
  const totalRaces = conn.prepare('SELECT COUNT(*) AS count FROM races').get().count;
  const totalRecords = conn
    .prepare('SELECT COUNT(*) AS count FROM lap_records WHERE is_bot = 0')
    .get().count;

  const byTrack = conn
    .prepare(`
      SELECT
        track_id,
        COUNT(*) AS races_count,
        MIN(winner_time_ms) AS fastest_race_ms
      FROM races
      GROUP BY track_id
    `)
    .all();

  const bestLaps = conn
    .prepare(`
      SELECT
        track_id,
        MIN(best_lap_ms) AS record_lap_ms,
        COUNT(*) AS laps_recorded
      FROM lap_records
      WHERE is_bot = 0
      GROUP BY track_id
    `)
    .all();

  return {
    totalRaces,
    totalRecords,
    byTrack,
    bestLaps
  };
}

/**
 * Удаление рекорда по ID (CRUD: Delete).
 */
function deleteRecord(id) {
  const conn = getDb();
  const stmt = conn.prepare('DELETE FROM lap_records WHERE id = ?');
  const result = stmt.run(Number(id));
  return result.changes > 0;
}

module.exports = {
  initDatabase,
  saveRaceResult,
  getLeaderboard,
  getRecentRaces,
  getStats,
  deleteRecord
};
