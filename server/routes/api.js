const express = require('express');
const { getTrackSummaries, TRACKS, DEFAULT_TRACK_ID } = require('../../shared/tracks');
const db = require('../db/database');

/**
 * REST API маршрутизатор (ЧПУ, HTTP-методы GET/POST/DELETE, JSON-ответы).
 */
function createApiRouter(roomManager) {
  const router = express.Router();

  // Список всех трасс
  router.get('/tracks', (req, res) => {
    res.status(200).json({ tracks: getTrackSummaries() });
  });

  // Список активных комнат
  router.get('/rooms', (req, res) => {
    res.status(200).json({ rooms: roomManager.listRooms() });
  });

  // Создание новой комнаты
  router.post('/rooms', (req, res) => {
    const { name, trackId, laps, maxPlayers } = req.body || {};

    const cleanName = String(name || 'Заезд')
      .trim()
      .slice(0, 32);
    const validTrackId = TRACKS[trackId] ? trackId : DEFAULT_TRACK_ID;
    const validLaps = Math.max(1, Math.min(10, parseInt(laps, 10) || 2));
    const validMaxPlayers = Math.max(2, Math.min(8, parseInt(maxPlayers, 10) || 6));

    const room = roomManager.createRoom({
      name: cleanName || 'Быстрый заезд',
      trackId: validTrackId,
      laps: validLaps,
      maxPlayers: validMaxPlayers
    });

    res.status(201).json({ room: room.getSummary() });
  });

  // Таблица рекордов (все трассы)
  router.get('/leaderboard', (req, res) => {
    const limit = req.query.limit || 25;
    res.status(200).json({
      records: db.getLeaderboard(null, limit),
      recentRaces: db.getRecentRaces(10)
    });
  });

  // Таблица рекордов по конкретной трассе
  router.get('/leaderboard/:trackId', (req, res) => {
    const { trackId } = req.params;
    if (!TRACKS[trackId]) {
      return res.status(404).json({ error: 'Трасса не найдена' });
    }
    const limit = req.query.limit || 25;
    res.status(200).json({
      trackId,
      records: db.getLeaderboard(trackId, limit)
    });
  });

  // Удаление рекорда по ID (CRUD: DELETE)
  router.delete('/leaderboard/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Некорректный идентификатор записи' });
    }
    const deleted = db.deleteRecord(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Запись не найдена' });
    }
    res.status(200).json({ deleted: true, id });
  });

  // Агрегированная статистика из SQLite
  router.get('/stats', (req, res) => {
    res.status(200).json(db.getStats());
  });

  return router;
}

module.exports = { createApiRouter };
