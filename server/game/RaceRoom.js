const { getTrack, TRACKS, DEFAULT_TRACK_ID } = require('../../shared/tracks');
const { Car } = require('./Car');
const { stepCarPhysics, resolveCarCollisions } = require('./physics');
const { updateBotInput } = require('./BotAI');
const db = require('../db/database');

const CAR_COLORS = [
  '#ef4444', // Ferrari Red
  '#3b82f6', // Racing Blue
  '#10b981', // Emerald Green
  '#f59e0b', // Amber Gold
  '#a855f7', // Violet
  '#06b6d4', // Cyan
  '#ec4899', // Magenta
  '#f8fafc'  // Pearl White
];

const BOT_NAMES = ['Бот Макс', 'Бот Льюис', 'Бот Шарль', 'Бот Ландо', 'Бот Карлос', 'Бот Оскар'];

const PHYSICS_HZ = 60;
const BROADCAST_HZ = 30;
const PHYSICS_DT = 1 / PHYSICS_HZ;

/**
 * Игровой мир одной гоночной комнаты.
 * Управляет фазами: lobby -> countdown -> racing -> finished.
 */
class RaceRoom {
  constructor({ id, name, trackId = DEFAULT_TRACK_ID, laps = 2, maxPlayers = 6, persistent = false, onEmpty = null }) {
    this.id = id;
    this.name = name;
    this.trackId = TRACKS[trackId] ? trackId : DEFAULT_TRACK_ID;
    this.track = getTrack(this.trackId);
    this.laps = Math.max(1, Math.min(10, laps));
    this.maxPlayers = Math.max(2, Math.min(8, maxPlayers));
    this.persistent = persistent;
    this.onEmpty = onEmpty;

    this.state = 'lobby'; // lobby | countdown | racing | finished
    this.cars = new Map(); // id -> Car
    this.sockets = new Map(); // playerId -> ws
    this.chatHistory = [];
    this.botCounter = 0;

    this.countdownStartMs = 0;
    this.countdownSec = 3;
    this.raceStartMs = 0;
    this.firstFinishMs = null;
    this.results = [];
    this.tickCounter = 0;
    this.loopHandle = null;
    this.emptyTimeout = null;
  }

  getHumanCount() {
    let c = 0;
    for (const car of this.cars.values()) {
      if (!car.isBot) c++;
    }
    return c;
  }

  pickAvailableColor(preferredColor) {
    if (preferredColor && CAR_COLORS.includes(preferredColor)) {
      return preferredColor;
    }
    const used = new Set([...this.cars.values()].map((c) => c.color));
    return CAR_COLORS.find((col) => !used.has(col)) || CAR_COLORS[this.cars.size % CAR_COLORS.length];
  }

  addPlayer(playerId, name, preferredColor, ws) {
    if (this.cars.size >= this.maxPlayers) {
      return { ok: false, error: 'Комната переполнена' };
    }
    if (this.state !== 'lobby') {
      return { ok: false, error: 'Заезд уже идёт, дождитесь окончания или создайте новую комнату' };
    }

    if (this.emptyTimeout) {
      clearTimeout(this.emptyTimeout);
      this.emptyTimeout = null;
    }

    const isHost = this.getHumanCount() === 0;
    const color = this.pickAvailableColor(preferredColor);
    const car = new Car({
      id: playerId,
      name: String(name || 'Гонщик').trim().slice(0, 18) || 'Гонщик',
      color,
      isBot: false,
      isHost,
      slotIndex: this.cars.size
    });
    car.placeOnGrid(this.track, this.cars.size);

    this.cars.set(playerId, car);
    this.sockets.set(playerId, ws);

    this.addSystemChat(`${car.name} присоединился к заезду`);
    this.broadcastRoomState();
    return { ok: true, car };
  }

  removePlayer(playerId) {
    const car = this.cars.get(playerId);
    if (!car) return;

    this.cars.delete(playerId);
    this.sockets.delete(playerId);

    this.addSystemChat(`${car.name} покинул комнату`);

    // Передача прав хоста следующему живому игроку
    if (car.isHost) {
      for (const other of this.cars.values()) {
        if (!other.isBot) {
          other.isHost = true;
          this.addSystemChat(`${other.name} теперь организатор комнаты`);
          break;
        }
      }
    }

    // Если людей не осталось — останавливаем цикл и планируем очистку
    if (this.getHumanCount() === 0) {
      this.stopLoop();
      this.state = 'lobby';
      this.results = [];
      // Убираем ботов, чтобы пустая комната не занимала слоты
      for (const [id, c] of [...this.cars.entries()]) {
        if (c.isBot) this.cars.delete(id);
      }
      if (!this.persistent && typeof this.onEmpty === 'function') {
        this.emptyTimeout = setTimeout(() => {
          if (this.getHumanCount() === 0) {
            this.onEmpty(this.id);
          }
        }, 45000);
      }
    } else {
      this.broadcastRoomState();
    }
  }

  addBot(requesterId) {
    const reqCar = this.cars.get(requesterId);
    if (!reqCar || !reqCar.isHost) return { ok: false, error: 'Только хост может добавлять ботов' };
    if (this.state !== 'lobby') return { ok: false, error: 'Нельзя добавлять ботов во время гонки' };
    if (this.cars.size >= this.maxPlayers) return { ok: false, error: 'Нет свободных мест' };

    const botId = `bot_${++this.botCounter}`;
    const usedNames = new Set([...this.cars.values()].map((c) => c.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Бот #${this.botCounter}`;
    const color = this.pickAvailableColor();

    const bot = new Car({
      id: botId,
      name: botName,
      color,
      isBot: true,
      isHost: false,
      slotIndex: this.cars.size
    });
    bot.placeOnGrid(this.track, this.cars.size);
    this.cars.set(botId, bot);

    this.addSystemChat(`Добавлен бот: ${bot.name}`);
    this.broadcastRoomState();
    return { ok: true };
  }

  removeBot(requesterId) {
    const reqCar = this.cars.get(requesterId);
    if (!reqCar || !reqCar.isHost) return { ok: false, error: 'Только хост может удалять ботов' };
    if (this.state !== 'lobby') return { ok: false, error: 'Нельзя удалять ботов во время гонки' };

    const bots = [...this.cars.values()].filter((c) => c.isBot);
    if (bots.length === 0) return { ok: false, error: 'В комнате нет ботов' };
    const lastBot = bots[bots.length - 1];
    this.cars.delete(lastBot.id);

    this.addSystemChat(`Удалён бот: ${lastBot.name}`);
    this.broadcastRoomState();
    return { ok: true };
  }

  updateSettings(requesterId, { trackId, laps }) {
    const reqCar = this.cars.get(requesterId);
    if (!reqCar || !reqCar.isHost) return;
    if (this.state !== 'lobby') return;

    if (trackId && TRACKS[trackId]) {
      this.trackId = trackId;
      this.track = getTrack(trackId);
    }
    if (laps !== undefined) {
      this.laps = Math.max(1, Math.min(10, parseInt(laps, 10) || 3));
    }
    this.broadcastRoomState();
  }

  setPlayerColor(playerId, color) {
    const car = this.cars.get(playerId);
    if (!car || this.state !== 'lobby') return;
    if (CAR_COLORS.includes(color)) {
      car.color = color;
      this.broadcastRoomState();
    }
  }

  toggleReady(playerId) {
    const car = this.cars.get(playerId);
    if (!car || this.state !== 'lobby') return;
    car.ready = !car.ready;
    this.broadcastRoomState();
  }

  setPlayerInput(playerId, input) {
    const car = this.cars.get(playerId);
    if (!car || car.isBot) return;
    car.input = {
      up: Boolean(input.up),
      down: Boolean(input.down),
      left: Boolean(input.left),
      right: Boolean(input.right),
      boost: Boolean(input.boost),
      drift: Boolean(input.drift)
    };
  }

  resetPlayerCar(playerId) {
    if (this.state !== 'racing') return;
    const car = this.cars.get(playerId);
    if (!car || car.isBot || car.finished) return;
    car.resetToTrack(this.track, Date.now());
  }

  addChatMessage(playerId, text) {
    const car = this.cars.get(playerId);
    if (!car) return;
    const clean = String(text || '').trim().slice(0, 160);
    if (!clean) return;
    const msg = {
      id: Date.now() + Math.random(),
      sender: car.name,
      color: car.color,
      text: clean,
      system: false,
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    };
    this.chatHistory.push(msg);
    if (this.chatHistory.length > 40) this.chatHistory.shift();
    this.broadcast({ type: 'chat_message', message: msg });
  }

  addSystemChat(text) {
    const msg = {
      id: Date.now() + Math.random(),
      sender: 'Система',
      color: '#94a3b8',
      text,
      system: true,
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    };
    this.chatHistory.push(msg);
    if (this.chatHistory.length > 40) this.chatHistory.shift();
    this.broadcast({ type: 'chat_message', message: msg });
  }

  /**
   * Запуск заезда (переход в фазу обратного отсчёта 3-2-1).
   */
  startRace(requesterId) {
    const reqCar = this.cars.get(requesterId);
    if (!reqCar || !reqCar.isHost) {
      return { ok: false, error: 'Только организатор может начать заезд' };
    }
    if (this.state !== 'lobby' && this.state !== 'finished') {
      return { ok: false, error: 'Заезд уже запущен' };
    }

    this.track = getTrack(this.trackId);
    let slot = 0;
    for (const car of this.cars.values()) {
      car.placeOnGrid(this.track, slot++);
    }

    this.state = 'countdown';
    this.countdownStartMs = Date.now();
    this.countdownSec = 3;
    this.raceStartMs = 0;
    this.firstFinishMs = null;
    this.results = [];
    this.tickCounter = 0;

    this.broadcastRoomState();
    this.broadcast({ type: 'race_event', event: { type: 'countdown', value: 3 } });
    this.broadcastRaceState();

    this.startLoop();
    return { ok: true };
  }

  returnToLobby(requesterId) {
    const reqCar = this.cars.get(requesterId);
    if (!reqCar || !reqCar.isHost) return;
    this.stopLoop();
    this.state = 'lobby';
    this.results = [];
    for (const car of this.cars.values()) {
      if (!car.isBot) car.ready = false;
    }
    this.broadcastRoomState();
  }

  startLoop() {
    this.stopLoop();
    this.loopHandle = setInterval(() => this.tick(), Math.round(1000 / PHYSICS_HZ));
  }

  stopLoop() {
    if (this.loopHandle) {
      clearInterval(this.loopHandle);
      this.loopHandle = null;
    }
  }

  tick() {
    const now = Date.now();
    this.tickCounter++;

    if (this.state === 'countdown') {
      const elapsed = now - this.countdownStartMs;
      const remain = 3 - Math.floor(elapsed / 1000);
      if (remain !== this.countdownSec && remain > 0) {
        this.countdownSec = remain;
        this.broadcast({ type: 'race_event', event: { type: 'countdown', value: remain } });
      }
      if (elapsed >= 3200) {
        this.state = 'racing';
        this.raceStartMs = now;
        for (const car of this.cars.values()) {
          car.lapStartMs = 0;
        }
        this.broadcastRoomState();
        this.broadcast({ type: 'race_event', event: { type: 'go' } });
      }
      if (this.tickCounter % 2 === 0) {
        this.broadcastRaceState();
      }
      return;
    }

    if (this.state !== 'racing') return;

    const raceElapsedMs = now - this.raceStartMs;
    const allCars = [...this.cars.values()];

    // 1. Обновление AI-ботов
    for (const car of allCars) {
      if (car.isBot) {
        updateBotInput(car, this.track, allCars, PHYSICS_DT, now);
      }
    }

    // 2. Шаг физики и проверка чекпоинтов/кругов
    for (const car of allCars) {
      const events = stepCarPhysics(car, this.track, PHYSICS_DT, raceElapsedMs, this.laps);
      for (const ev of events) {
        this.broadcast({ type: 'race_event', event: ev });
        if (ev.type === 'finish' && this.firstFinishMs === null) {
          this.firstFinishMs = now;
        }
      }
    }

    // 3. Столкновения между машинами
    resolveCarCollisions(allCars);

    // 4. Пересчёт текущих позиций (1..N)
    allCars.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    allCars.forEach((c, idx) => {
      c.rank = idx + 1;
    });

    // 5. Проверка условия завершения гонки
    const humans = allCars.filter((c) => !c.isBot);
    const allHumansFinished = humans.length > 0 && humans.every((c) => c.finished);
    const allCarsFinished = allCars.every((c) => c.finished);
    const postFinishExpired = this.firstFinishMs !== null && now - this.firstFinishMs > 18000;

    if (allCarsFinished || allHumansFinished || postFinishExpired) {
      this.finishRace(allCars, raceElapsedMs);
      return;
    }

    // 6. Рассылка снапшота состояния на частоте BROADCAST_HZ (30 Гц)
    if (this.tickCounter % Math.round(PHYSICS_HZ / BROADCAST_HZ) === 0) {
      this.broadcastRaceState();
    }
  }

  finishRace(sortedCars, raceElapsedMs) {
    this.stopLoop();
    this.state = 'finished';

    this.results = sortedCars.map((c, idx) => ({
      rank: idx + 1,
      id: c.id,
      name: c.name,
      color: c.color,
      isBot: c.isBot,
      finished: c.finished,
      completedLaps: c.completedLaps,
      finishTimeMs: c.finishTimeMs ? Math.round(c.finishTimeMs) : null,
      bestLapMs: c.bestLapMs ? Math.round(c.bestLapMs) : null,
      dnf: !c.finished
    }));

    // Сохранение результатов в SQLite
    try {
      db.saveRaceResult({
        roomName: this.name,
        trackId: this.trackId,
        laps: this.laps,
        results: this.results
      });
    } catch (err) {
      console.error('Ошибка сохранения результатов в БД:', err);
    }

    this.broadcastRaceState();
    this.broadcastRoomState();
    this.broadcast({
      type: 'race_finished',
      elapsedMs: Math.round(raceElapsedMs),
      results: this.results
    });
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    for (const ws of this.sockets.values()) {
      if (ws.readyState === 1) {
        ws.send(raw);
      }
    }
  }

  broadcastRoomState() {
    this.broadcast({
      type: 'room_state',
      room: this.getDetailedState()
    });
  }

  broadcastRaceState() {
    const now = Date.now();
    const elapsedMs = this.state === 'racing' ? now - this.raceStartMs : 0;
    const finishTimeoutRemainMs =
      this.firstFinishMs !== null && this.state === 'racing'
        ? Math.max(0, 18000 - (now - this.firstFinishMs))
        : null;

    this.broadcast({
      type: 'race_state',
      serverTime: now,
      phase: this.state,
      elapsedMs,
      countdown: this.state === 'countdown' ? this.countdownSec : 0,
      finishTimeoutRemainMs,
      cars: [...this.cars.values()].map((c) => c.toNetState())
    });
  }

  getSummary() {
    return {
      id: this.id,
      name: this.name,
      trackId: this.trackId,
      trackName: this.track.name,
      laps: this.laps,
      state: this.state,
      playersCount: this.cars.size,
      humansCount: this.getHumanCount(),
      maxPlayers: this.maxPlayers
    };
  }

  getDetailedState() {
    return {
      ...this.getSummary(),
      players: [...this.cars.values()].map((c) => c.toLobbyInfo()),
      chat: this.chatHistory,
      results: this.results,
      availableColors: CAR_COLORS
    };
  }
}

module.exports = { RaceRoom, CAR_COLORS };
