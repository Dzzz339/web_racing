/**
 * Движок 2D-визуализации поверх реального спутникового снимка кампуса НГТУ (HTML5 Canvas):
 *  - спутниковое превью трассы с наложенным маршрутом в лобби
 *  - полноэкранный рендер гонки 60 FPS с плавной интерполяцией болидов
 *  - полупрозрачная гоночная разметка поверх реальных улиц, ориентиры кампуса,
 *    направляющие стрелки поворотов, клетчатый старт/финиш, бусты, следы шин, частицы,
 *    спутниковая мини-карта
 */
(function (root) {
  'use strict';

  const imageCache = new Map();

  function loadImage(src, onLoad) {
    if (!src) return null;
    let entry = imageCache.get(src);
    if (!entry) {
      const img = new Image();
      entry = { img, loaded: false, listeners: [] };
      img.onload = () => {
        entry.loaded = true;
        entry.listeners.forEach((fn) => fn(img));
        entry.listeners = [];
      };
      img.src = src;
      imageCache.set(src, entry);
    }
    if (entry.loaded) {
      if (onLoad) onLoad(entry.img);
    } else if (onLoad) {
      entry.listeners.push(onLoad);
    }
    return entry;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  function buildOffsetPath(points, offset) {
    const p = new Path2D();
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const x = pt.x + pt.nx * offset;
      const y = pt.y + pt.ny * offset;
      if (i === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  }

  /**
   * Отрисовка спутникового превью трассы с контуром Большого кольца НГТУ.
   */
  function renderTrackPreview(canvas, track) {
    if (!canvas || !track) return;
    const drawNow = () => {
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#0d1420';
      ctx.fillRect(0, 0, w, h);

      const scale = Math.min(w / track.mapWidth, h / track.mapHeight);
      const drawW = track.mapWidth * scale;
      const drawH = track.mapHeight * scale;
      const ox = (w - drawW) * 0.5;
      const oy = (h - drawH) * 0.5;

      const thumbEntry = loadImage(track.mapThumb || track.mapImage);
      if (thumbEntry && thumbEntry.loaded) {
        ctx.drawImage(thumbEntry.img, ox, oy, drawW, drawH);
        // Лёгкое затемнение спутника, чтобы неоновый маршрут ярко выделялся
        ctx.fillStyle = 'rgba(8, 14, 24, 0.32)';
        ctx.fillRect(ox, oy, drawW, drawH);
      }

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      ctx.beginPath();
      track.points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.35)';
      ctx.lineWidth = track.trackWidth + 32;
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 34;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.setLineDash([45, 45]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Точки буста
      for (const padObj of track.boostPads) {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(padObj.x, padObj.y, 44, 0, Math.PI * 2);
        ctx.fill();
      }

      // Маркер старта/финиша
      const sf = track.checkpoints[0];
      ctx.save();
      ctx.translate(sf.x, sf.y);
      ctx.rotate(sf.angle);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-26, -72, 52, 144);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-26, -72, 26, 72);
      ctx.fillRect(0, 0, 26, 72);
      ctx.restore();

      ctx.restore();
    };

    loadImage(track.mapThumb || track.mapImage, drawNow);
    drawNow();
  }

  /**
   * Полноэкранный рендерер гонки поверх спутниковой карты кампуса НГТУ.
   */
  class RaceRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.track = null;
      this.myId = null;

      this.centerPath = null;
      this.leftEdgePath = null;
      this.rightEdgePath = null;
      this.leftBarrierPath = null;
      this.rightBarrierPath = null;
      this.mapEntry = null;
      this.thumbEntry = null;

      this.renderCars = new Map();
      this.camera = { x: 0, y: 0, zoom: 1.48, initialized: false };

      this.skidMarks = [];
      this.particles = [];
      this.maxSkids = 420;
      this.maxParticles = 240;

      this.fps = 60;
      this._fpsFrames = 0;
      this._fpsLast = performance.now();
      this.animTime = 0;

      this.handleResize = this.handleResize.bind(this);
      window.addEventListener('resize', this.handleResize);
      this.handleResize();
    }

    handleResize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.width = w;
      this.height = h;
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    setTrack(track, myId) {
      this.track = track;
      this.myId = myId;
      this.skidMarks = [];
      this.particles = [];
      this.renderCars.clear();
      this.camera.initialized = false;

      // Кэшируем векторные пути трассы и её кромок
      this.centerPath = buildOffsetPath(track.points, 0);
      this.leftEdgePath = buildOffsetPath(track.points, -track.halfWidth);
      this.rightEdgePath = buildOffsetPath(track.points, track.halfWidth);
      this.leftBarrierPath = buildOffsetPath(track.points, -track.outerLimit);
      this.rightBarrierPath = buildOffsetPath(track.points, track.outerLimit);

      // Загружаем спутниковый снимок высокого разрешения + превью для миникарты
      this.mapEntry = loadImage(track.mapImage);
      this.thumbEntry = loadImage(track.mapThumb || track.mapImage);
    }

    pushServerState(cars) {
      const seen = new Set();
      for (const c of cars) {
        seen.add(c.id);
        let rc = this.renderCars.get(c.id);
        if (!rc) {
          rc = {
            ...c,
            rx: c.x,
            ry: c.y,
            rAngle: c.angle,
            prevRx: c.x,
            prevRy: c.y
          };
          this.renderCars.set(c.id, rc);
        } else {
          Object.assign(rc, c);
          if (Math.hypot(c.x - rc.rx, c.y - rc.ry) > 160) {
            rc.rx = c.x;
            rc.ry = c.y;
            rc.rAngle = c.angle;
          }
        }
      }
      for (const id of [...this.renderCars.keys()]) {
        if (!seen.has(id)) this.renderCars.delete(id);
      }
    }

    renderFrame(dt) {
      if (!this.track) return;
      this.animTime += dt;

      this._fpsFrames++;
      const now = performance.now();
      if (now - this._fpsLast >= 500) {
        this.fps = Math.round((this._fpsFrames * 1000) / (now - this._fpsLast));
        this._fpsFrames = 0;
        this._fpsLast = now;
      }

      // 1. Интерполяция болидов и генерация эффектов
      const blend = Math.min(1, dt * 16);
      for (const car of this.renderCars.values()) {
        car.prevRx = car.rx;
        car.prevRy = car.ry;
        car.rx = lerp(car.rx, car.x, blend);
        car.ry = lerp(car.ry, car.y, blend);
        car.rAngle = lerpAngle(car.rAngle, car.angle, Math.min(1, dt * 18));

        if (car.drifting && car.speed > 95) {
          const cos = Math.cos(car.rAngle);
          const sin = Math.sin(car.rAngle);
          const rearX = car.rx - cos * 9;
          const rearY = car.ry - sin * 9;
          const prevRearX = car.prevRx - cos * 9;
          const prevRearY = car.prevRy - sin * 9;
          const sideX = -sin * 5;
          const sideY = cos * 5;

          this.skidMarks.push({
            x1: prevRearX + sideX,
            y1: prevRearY + sideY,
            x2: rearX + sideX,
            y2: rearY + sideY,
            alpha: 0.55
          });
          this.skidMarks.push({
            x1: prevRearX - sideX,
            y1: prevRearY - sideY,
            x2: rearX - sideX,
            y2: rearY - sideY,
            alpha: 0.55
          });

          if (Math.random() < 0.55) {
            this.spawnParticle(
              rearX + (Math.random() - 0.5) * 9,
              rearY + (Math.random() - 0.5) * 9,
              -cos * 24 + (Math.random() - 0.5) * 20,
              -sin * 24 + (Math.random() - 0.5) * 20,
              3.5 + Math.random() * 3.5,
              'rgba(226, 232, 240, 0.52)',
              0.42
            );
          }
        }

        if (car.surface === 'grass' && car.speed > 65 && Math.random() < 0.5) {
          const cos = Math.cos(car.rAngle);
          const sin = Math.sin(car.rAngle);
          this.spawnParticle(
            car.rx - cos * 12 + (Math.random() - 0.5) * 10,
            car.ry - sin * 12 + (Math.random() - 0.5) * 10,
            (Math.random() - 0.5) * 26,
            (Math.random() - 0.5) * 26,
            3 + Math.random() * 3,
            'rgba(180, 148, 102, 0.6)',
            0.38
          );
        }

        if (car.boosting && car.speed > 40) {
          const cos = Math.cos(car.rAngle);
          const sin = Math.sin(car.rAngle);
          this.spawnParticle(
            car.rx - cos * 15,
            car.ry - sin * 15,
            -cos * 95 + (Math.random() - 0.5) * 24,
            -sin * 95 + (Math.random() - 0.5) * 24,
            3.5 + Math.random() * 2.5,
            Math.random() < 0.5 ? 'rgba(56, 189, 248, 0.9)' : 'rgba(249, 115, 22, 0.9)',
            0.22
          );
        }
      }

      if (this.skidMarks.length > this.maxSkids) {
        this.skidMarks.splice(0, this.skidMarks.length - this.maxSkids);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.size += dt * 7;
      }

      // 2. Плавная камера с упреждением и адаптивным зумом (показывает масштаб кампуса)
      const myCar = this.renderCars.get(this.myId) || this.renderCars.values().next().value;
      if (myCar) {
        const lookX = myCar.rx + myCar.vx * 0.24;
        const lookY = myCar.ry + myCar.vy * 0.24;
        const targetZoom = Math.max(1.16, 1.54 - (myCar.speed / 580) * 0.36);
        if (!this.camera.initialized) {
          this.camera.x = myCar.rx;
          this.camera.y = myCar.ry;
          this.camera.zoom = targetZoom;
          this.camera.initialized = true;
        } else {
          this.camera.x = lerp(this.camera.x, lookX, Math.min(1, dt * 7));
          this.camera.y = lerp(this.camera.y, lookY, Math.min(1, dt * 7));
          this.camera.zoom = lerp(this.camera.zoom, targetZoom, Math.min(1, dt * 3.2));
        }
      }

      // 3. Отрисовка мира
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = '#0e1319';
      ctx.fillRect(0, 0, this.width, this.height);

      ctx.translate(this.width * 0.5, this.height * 0.5);
      ctx.scale(this.camera.zoom, this.camera.zoom);
      ctx.translate(-this.camera.x, -this.camera.y);

      this.drawWorld(ctx, myCar);
      ctx.restore();

      // 4. Спутниковая мини-карта
      this.drawMinimap(ctx, myCar);
    }

    spawnParticle(x, y, vx, vy, size, color, life) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      this.particles.push({ x, y, vx, vy, size, color, life, maxLife: life });
    }

    drawWorld(ctx, myCar) {
      const tr = this.track;

      // 1. Спутниковая подложка кампуса НГТУ (отрисовываем только видимый фрагмент для 60 FPS)
      const imgObj =
        this.mapEntry && this.mapEntry.loaded
          ? this.mapEntry.img
          : this.thumbEntry && this.thumbEntry.loaded
            ? this.thumbEntry.img
            : null;

      if (imgObj) {
        const halfW = (this.width * 0.5) / this.camera.zoom + 64;
        const halfH = (this.height * 0.5) / this.camera.zoom + 64;
        const vx0 = Math.max(0, Math.floor(this.camera.x - halfW));
        const vy0 = Math.max(0, Math.floor(this.camera.y - halfH));
        const vx1 = Math.min(tr.mapWidth, Math.ceil(this.camera.x + halfW));
        const vy1 = Math.min(tr.mapHeight, Math.ceil(this.camera.y + halfH));
        const vw = vx1 - vx0;
        const vh = vy1 - vy0;
        if (vw > 0 && vh > 0) {
          const sxScale = imgObj.naturalWidth / tr.mapWidth;
          const syScale = imgObj.naturalHeight / tr.mapHeight;
          ctx.drawImage(
            imgObj,
            vx0 * sxScale,
            vy0 * syScale,
            vw * sxScale,
            vh * syScale,
            vx0,
            vy0,
            vw,
            vh
          );
        }
      } else {
        ctx.fillStyle = '#1b242c';
        ctx.fillRect(0, 0, tr.mapWidth, tr.mapHeight);
      }

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 2. Полупрозрачный акцент проезжей части — реальный асфальт спутника виден насквозь!
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.26)';
      ctx.lineWidth = tr.trackWidth;
      ctx.stroke(this.centerPath);

      // 3. Внешние барьеры безопасности (тонкая пунктирная граница коридора)
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([12, 12]);
      ctx.stroke(this.leftBarrierPath);
      ctx.stroke(this.rightBarrierPath);
      ctx.setLineDash([]);

      // 4. Чёткие гоночные поребрики по краям реальных улиц (красно-белые)
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 5;
      ctx.stroke(this.leftEdgePath);
      ctx.stroke(this.rightEdgePath);

      ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
      ctx.lineWidth = 5;
      ctx.setLineDash([14, 14]);
      ctx.stroke(this.leftEdgePath);
      ctx.stroke(this.rightEdgePath);
      ctx.setLineDash([]);

      // 5. Тонкая осевая разметка и стрелки направления движения
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([16, 22]);
      ctx.stroke(this.centerPath);
      ctx.setLineDash([]);

      // Стрелки направления на поворотах и вдоль прямых
      const pts = tr.points;
      for (let i = 0; i < pts.length; i += 10) {
        const pt = pts[i];
        const isSharpTurn = pt.curvature > 0.003;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(Math.atan2(pt.ty, pt.tx));
        ctx.strokeStyle = isSharpTurn ? 'rgba(250, 204, 21, 0.85)' : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = isSharpTurn ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(-6, -8);
        ctx.lineTo(5, 0);
        ctx.lineTo(-6, 8);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Контрольные точки (следующий чекпоинт игрока светится бирюзовым)
      for (let i = 1; i < tr.checkpoints.length; i++) {
        const cp = tr.checkpoints[i];
        const isNext = myCar && !myCar.finished && myCar.nextCheckpoint === cp.index;
        ctx.save();
        ctx.translate(cp.x, cp.y);
        ctx.rotate(cp.angle);
        ctx.strokeStyle = isNext ? 'rgba(56, 189, 248, 0.92)' : 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = isNext ? 5 : 2;
        ctx.setLineDash(isNext ? [8, 6] : [6, 10]);
        ctx.beginPath();
        ctx.moveTo(0, -tr.halfWidth);
        ctx.lineTo(0, tr.halfWidth);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 7. Клетчатая линия Старт / Финиш на пр. Карла Маркса
      const sf = tr.checkpoints[0];
      ctx.save();
      ctx.translate(sf.x, sf.y);
      ctx.rotate(sf.angle);
      const cols = 2;
      const cell = 8;
      const rows = Math.ceil(tr.trackWidth / cell);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
          ctx.fillRect(-cols * cell * 0.5 + c * cell, -tr.halfWidth + r * cell, cell, cell);
        }
      }
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-6, -tr.halfWidth - 12, 12, 8);
      ctx.fillRect(-6, tr.halfWidth + 4, 12, 8);
      ctx.restore();

      // 8. Зоны ускорения (Boost Pads)
      const pulse = (this.animTime * 4) % 1;
      for (const pad of tr.boostPads) {
        ctx.save();
        ctx.translate(pad.x, pad.y);
        ctx.rotate(pad.angle);
        ctx.fillStyle = 'rgba(14, 165, 233, 0.32)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 2;
        ctx.fillRect(-pad.length * 0.5, -pad.width * 0.5, pad.length, pad.width);
        ctx.strokeRect(-pad.length * 0.5, -pad.width * 0.5, pad.length, pad.width);

        for (let k = -1; k <= 1; k++) {
          const offset = k * 16 + (pulse - 0.5) * 10;
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(offset - 6, -8);
          ctx.lineTo(offset + 4, 0);
          ctx.lineTo(offset - 6, 8);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 9. Ориентиры кампуса НГТУ (корпуса, библиотека, Су-24, Дворец Спорта, общежития)
      this.drawLandmarks(ctx, tr.landmarks || []);

      // 10. Следы шин от дрифта
      ctx.lineWidth = 2.2;
      for (const sm of this.skidMarks) {
        ctx.strokeStyle = `rgba(12, 15, 22, ${sm.alpha})`;
        ctx.beginPath();
        ctx.moveTo(sm.x1, sm.y1);
        ctx.lineTo(sm.x2, sm.y2);
        ctx.stroke();
      }

      // 11. Частицы
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 12. Болиды
      for (const car of this.renderCars.values()) {
        this.drawCar(ctx, car, car.id === this.myId);
      }
    }

    drawLandmarks(ctx, landmarks) {
      ctx.save();
      ctx.font = '700 11px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const lm of landmarks) {
        const text = lm.label;
        const tw = ctx.measureText(text).width + 10;
        const th = 18;
        ctx.fillStyle = 'rgba(17, 24, 39, 0.72)';
        ctx.fillRect(lm.x - tw * 0.5, lm.y - th * 0.5, tw, th);

        ctx.fillStyle = '#f3f4f6';
        ctx.fillText(text, lm.x, lm.y + 0.5);
      }
      ctx.restore();
    }

    drawCar(ctx, car, isMe) {
      ctx.save();
      ctx.translate(car.rx, car.ry);
      ctx.rotate(car.rAngle);

      // Тень
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      this.roundRect(ctx, -13, -6.5, 29, 16, 4);
      ctx.fill();

      // Колёса
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-10.5, -8.5, 7, 2.8);
      ctx.fillRect(-10.5, 5.7, 7, 2.8);
      ctx.fillRect(4.5, -8.5, 7, 2.8);
      ctx.fillRect(4.5, 5.7, 7, 2.8);

      // Кузов болида (28x15 в мировых координатах -> ~42x22 на экране)
      ctx.fillStyle = car.color;
      this.roundRect(ctx, -14, -7.5, 28, 15, 4);
      ctx.fill();
      ctx.strokeStyle = isMe ? '#ffffff' : 'rgba(0,0,0,0.65)';
      ctx.lineWidth = isMe ? 1.6 : 1;
      ctx.stroke();

      // Гоночная полоса
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.fillRect(-12, -1.6, 24, 3.2);

      // Кокпит
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, -4, -4.8, 10.5, 9.6, 2.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.fillRect(2, -3.5, 3.5, 7);

      // Заднее антикрыло
      ctx.fillStyle = '#111827';
      ctx.fillRect(-14.8, -7.5, 3.2, 15);

      // Фары
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(12.8, -5.5, 2, 2.8);
      ctx.fillRect(12.8, 2.7, 2, 2.8);

      // Стоп-сигналы
      if (car.braking) {
        ctx.fillStyle = '#ff2222';
        ctx.shadowColor = '#ff2222';
        ctx.shadowBlur = 8;
        ctx.fillRect(-15.5, -5.5, 2.2, 3.5);
        ctx.fillRect(-15.5, 2, 2.2, 3.5);
        ctx.shadowBlur = 0;
      }

      // Пламя нитро
      if (car.boosting) {
        const fl = 9 + Math.random() * 10;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(-14.8, -3);
        ctx.lineTo(-14.8 - fl, 0);
        ctx.lineTo(-14.8, 3);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();

      // Плашка с позицией и именем над болидом
      ctx.save();
      ctx.font = isMe ? '700 9.5px Segoe UI, sans-serif' : '600 9px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      const label = `#${car.rank} ${car.name}`;
      const tw = ctx.measureText(label).width + 8;
      ctx.fillStyle = isMe ? 'rgba(14, 165, 233, 0.9)' : 'rgba(15, 23, 42, 0.8)';
      this.roundRect(ctx, car.rx - tw * 0.5, car.ry - 24, tw, 13.5, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, car.rx, car.ry - 14);
      ctx.restore();
    }

    drawMinimap(ctx, myCar) {
      const tr = this.track;
      const boxSize = 196;
      const mx = this.width - boxSize - 16;
      const my = this.height - boxSize - 16;

      ctx.save();
      ctx.beginPath();
      this.roundRect(ctx, mx, my, boxSize, boxSize, 12);
      ctx.save();
      ctx.clip();

      // Спутниковый фон мини-карты
      if (this.thumbEntry && this.thumbEntry.loaded) {
        ctx.drawImage(this.thumbEntry.img, mx, my, boxSize, boxSize);
        ctx.fillStyle = 'rgba(10, 15, 24, 0.42)';
        ctx.fillRect(mx, my, boxSize, boxSize);
      } else {
        ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
        ctx.fillRect(mx, my, boxSize, boxSize);
      }

      const scale = boxSize / tr.mapWidth;
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(scale, scale);

      // Контур Большого кольца НГТУ на мини-карте
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
      ctx.lineWidth = 72;
      ctx.lineJoin = 'round';
      ctx.stroke(this.centerPath);

      // Линия старта
      const sf = tr.checkpoints[0];
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sf.x, sf.y, 75, 0, Math.PI * 2);
      ctx.fill();

      // Болиды на мини-карте
      for (const car of this.renderCars.values()) {
        const isMe = myCar && car.id === myCar.id;
        ctx.fillStyle = car.color;
        ctx.beginPath();
        ctx.arc(car.rx, car.ry, isMe ? 105 : 78, 0, Math.PI * 2);
        ctx.fill();
        if (isMe) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 36;
          ctx.stroke();
        }
      }

      ctx.restore();
      ctx.restore();

      // Рамка мини-карты
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, mx, my, boxSize, boxSize, 12);
      ctx.stroke();

      // Подпись «НГТУ»
      ctx.font = '700 10px Segoe UI, sans-serif';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.fillText('КАМПУС НГТУ', mx + 10, my + 16);

      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  root.renderTrackPreview = renderTrackPreview;
  root.RaceRenderer = RaceRenderer;
})(window);
