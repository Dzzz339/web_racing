const { RaceRoom } = require('./RaceRoom');
const { DEFAULT_TRACK_ID } = require('../../shared/tracks');

/**
 * Менеджер гоночных комнат (лобби).
 */
class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.seq = 1;

    // Создаём открытую комнату по умолчанию, чтобы можно было сразу зайти
    this.createRoom({
      name: 'Открытый заезд — Кампус НГТУ',
      trackId: DEFAULT_TRACK_ID,
      laps: 2,
      maxPlayers: 6,
      persistent: true
    });
  }

  createRoom({ name, trackId = DEFAULT_TRACK_ID, laps = 2, maxPlayers = 6, persistent = false }) {
    const id = `room_${this.seq++}`;
    const room = new RaceRoom({
      id,
      name,
      trackId,
      laps,
      maxPlayers,
      persistent,
      onEmpty: (roomId) => {
        this.rooms.delete(roomId);
      }
    });
    this.rooms.set(id, room);
    return room;
  }

  getRoom(roomId) {
    return this.rooms.get(roomId) || null;
  }

  listRooms() {
    return [...this.rooms.values()].map((r) => r.getSummary());
  }
}

module.exports = { RoomManager };
