/**
 * Игровой объект «Болид» (Car).
 * Содержит физическое состояние, входные сигналы управления и гоночную телеметрию.
 */
class Car {
  constructor({ id, name, color, isBot = false, isHost = false, slotIndex = 0 }) {
    this.id = id;
    this.name = name;
    this.color = color;
    this.isBot = isBot;
    this.isHost = isHost;
    this.ready = isBot; // Боты всегда готовы
    this.slotIndex = slotIndex;

    // Физические параметры (обновляются на 60 Гц)
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.speed = 0;
    this.radius = 10;

    // Входные команды от игрока или AI
    this.input = {
      up: false,
      down: false,
      left: false,
      right: false,
      boost: false,
      drift: false
    };

    // Телеметрия состояния
    this.nitro = 100;
    this.boostTimer = 0;
    this.surface = 'asphalt';
    this.drifting = false;
    this.braking = false;
    this.boosting = false;
    this.wrongWay = false;

    // Прогресс по трассе
    this.segIndex = 0;
    this.trackS = 0;
    this.nextCheckpoint = 1;
    this.completedLaps = 0;
    this.totalProgress = 0;
    this.rank = slotIndex + 1;

    // Тайминг кругов
    this.lapStartMs = 0;
    this.lastLapMs = null;
    this.bestLapMs = null;
    this.lapTimes = [];
    this.finished = false;
    this.finishTimeMs = null;

    // Служебные таймеры
    this.lastResetAt = 0;
    this.stuckTimer = 0;
    this.botLaneOffset = (Math.random() - 0.5) * 0.52;
    this.botSkill = 0.88 + Math.random() * 0.14;
  }

  /**
   * Постановка болида на стартовую решётку трассы.
   */
  placeOnGrid(track, slotIndex) {
    this.slotIndex = slotIndex;
    const slot = track.startGrid[slotIndex % track.startGrid.length];
    this.x = slot.x;
    this.y = slot.y;
    this.angle = slot.angle;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;

    this.nitro = 100;
    this.boostTimer = 0;
    this.surface = 'asphalt';
    this.drifting = false;
    this.braking = false;
    this.boosting = false;
    this.wrongWay = false;

    this.segIndex = slot.segIndex;
    this.trackS = slot.s;
    this.nextCheckpoint = 1;
    this.completedLaps = 0;
    this.totalProgress = slot.s - track.totalLength;
    this.rank = slotIndex + 1;

    this.lapStartMs = 0;
    this.lastLapMs = null;
    this.bestLapMs = null;
    this.lapTimes = [];
    this.finished = false;
    this.finishTimeMs = null;
    this.stuckTimer = 0;
    this.input = {
      up: false,
      down: false,
      left: false,
      right: false,
      boost: false,
      drift: false
    };
  }

  /**
   * Возврат болида на осевую линию трассы по текущему сегменту.
   */
  resetToTrack(track, nowMs) {
    if (nowMs - this.lastResetAt < 1800) return false;
    this.lastResetAt = nowMs;
    const pt = track.sampleAtS(this.trackS);
    this.x = pt.x;
    this.y = pt.y;
    this.angle = pt.angle;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.stuckTimer = 0;
    this.wrongWay = false;
    return true;
  }

  /**
   * Компактное состояние для передачи клиентам 30 раз в секунду по WebSocket.
   */
  toNetState() {
    return {
      id: this.id,
      name: this.name,
      color: this.color,
      isBot: this.isBot,
      x: Math.round(this.x * 10) / 10,
      y: Math.round(this.y * 10) / 10,
      vx: Math.round(this.vx),
      vy: Math.round(this.vy),
      angle: Math.round(this.angle * 1000) / 1000,
      speed: Math.round(this.speed),
      nitro: Math.round(this.nitro),
      surface: this.surface,
      drifting: this.drifting,
      braking: this.braking,
      boosting: this.boosting,
      wrongWay: this.wrongWay,
      lap: this.completedLaps + 1,
      completedLaps: this.completedLaps,
      nextCheckpoint: this.nextCheckpoint,
      rank: this.rank,
      bestLapMs: this.bestLapMs ? Math.round(this.bestLapMs) : null,
      lastLapMs: this.lastLapMs ? Math.round(this.lastLapMs) : null,
      finished: this.finished,
      finishTimeMs: this.finishTimeMs ? Math.round(this.finishTimeMs) : null
    };
  }

  toLobbyInfo() {
    return {
      id: this.id,
      name: this.name,
      color: this.color,
      isBot: this.isBot,
      isHost: this.isHost,
      ready: this.ready
    };
  }
}

module.exports = { Car };
