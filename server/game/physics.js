const { queryTrack } = require('../../shared/tracks');

/**
 * Физическая модель 2D-болидов для городской трассы «Большое кольцо НГТУ»
 * (масштаб спутникового снимка zoom 18: 1 px ≈ 0.343 м, ширина полотна 86 px).
 */
const SURFACE_PARAMS = {
  asphalt: { maxSpeed: 435, accel: 420, brake: 560, lateralGrip: 7.8, drag: 0.72 },
  kerb: { maxSpeed: 410, accel: 390, brake: 520, lateralGrip: 6.6, drag: 0.85 },
  grass: { maxSpeed: 225, accel: 245, brake: 430, lateralGrip: 3.9, drag: 2.55 },
  wall: { maxSpeed: 200, accel: 220, brake: 430, lateralGrip: 3.9, drag: 2.8 }
};

function stepCarPhysics(car, track, dt, raceElapsedMs, totalLaps) {
  const events = [];
  const inp = car.input;
  const prevS = car.trackS;

  const qBefore = queryTrack(track, car.x, car.y, car.segIndex);
  car.surface = qBefore.surface;
  const surf = SURFACE_PARAMS[car.surface] || SURFACE_PARAMS.asphalt;

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;

  let forwardSpeed = car.vx * fx + car.vy * fy;
  let lateralSpeed = car.vx * rx + car.vy * ry;

  if (car.boostTimer > 0) {
    car.boostTimer = Math.max(0, car.boostTimer - dt);
  }
  const wantNitro = inp.boost && inp.up && car.nitro > 2 && !car.finished;
  const isBoosting = wantNitro || car.boostTimer > 0;
  car.boosting = isBoosting;

  if (wantNitro) {
    car.nitro = Math.max(0, car.nitro - 38 * dt);
  } else {
    car.nitro = Math.min(100, car.nitro + 9.0 * dt);
  }

  const speedMult = isBoosting ? 1.3 : 1.0;
  const accelMult = isBoosting ? 1.55 : 1.0;
  const maxSpeed = surf.maxSpeed * speedMult * (car.isBot ? car.botSkill : 1);
  const maxReverse = -140;

  car.braking = false;
  if (inp.up && !car.finished) {
    if (forwardSpeed < -10) {
      forwardSpeed += surf.brake * dt;
      car.braking = true;
    } else {
      forwardSpeed += surf.accel * accelMult * dt;
    }
  } else if (inp.down && !car.finished) {
    if (forwardSpeed > 15) {
      forwardSpeed -= surf.brake * dt;
      car.braking = true;
    } else {
      forwardSpeed -= surf.accel * 0.55 * dt;
    }
  } else {
    forwardSpeed *= Math.exp(-surf.drag * 1.15 * dt);
  }

  forwardSpeed *= Math.exp(-surf.drag * 0.45 * dt);

  if (forwardSpeed > maxSpeed) {
    forwardSpeed += (maxSpeed - forwardSpeed) * Math.min(1, 5 * dt);
  } else if (forwardSpeed < maxReverse) {
    forwardSpeed = maxReverse;
  }

  const driftHeld = Boolean(inp.drift) && Math.abs(forwardSpeed) > 95 && !car.finished;
  if (driftHeld) {
    forwardSpeed *= Math.exp(-0.7 * dt);
  }

  const steerInput = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  if (steerInput !== 0 && Math.abs(forwardSpeed) > 6) {
    const lowSpeedFactor = Math.min(1, Math.abs(forwardSpeed) / 72);
    const highSpeedFactor = 1 - 0.22 * Math.min(1, Math.abs(forwardSpeed) / 520);
    const driftSteerMult = driftHeld ? 1.26 : 1.0;
    const dirSign = forwardSpeed >= 0 ? 1 : -1;
    const turnRate = 3.35 * lowSpeedFactor * highSpeedFactor * driftSteerMult;
    car.angle += steerInput * turnRate * dirSign * dt;
  }

  const grip = driftHeld ? Math.min(surf.lateralGrip, 2.4) : surf.lateralGrip;
  lateralSpeed *= Math.exp(-grip * dt);

  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  const nrx = -nfy;
  const nry = nfx;

  car.vx = nfx * forwardSpeed + nrx * lateralSpeed;
  car.vy = nfy * forwardSpeed + nry * lateralSpeed;

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  const q = queryTrack(track, car.x, car.y, car.segIndex);
  car.segIndex = q.segIndex;
  car.trackS = q.s;
  car.surface = q.surface;

  const wallMax = track.outerLimit - car.radius;
  if (q.dist > wallMax) {
    const sign = q.signedDist >= 0 ? 1 : -1;
    const outNx = q.nx * sign;
    const outNy = q.ny * sign;

    car.x = q.px + outNx * wallMax;
    car.y = q.py + outNy * wallMax;

    const vOut = car.vx * outNx + car.vy * outNy;
    if (vOut > 0) {
      car.vx -= 1.35 * vOut * outNx;
      car.vy -= 1.35 * vOut * outNy;
      car.vx *= 0.84;
      car.vy *= 0.84;
    }
  }

  car.speed = Math.hypot(car.vx, car.vy);
  car.drifting = (driftHeld || Math.abs(lateralSpeed) > 62) && car.speed > 90;

  const forwardDotTrack = nfx * q.tx + nfy * q.ty;
  car.wrongWay = car.speed > 45 && forwardDotTrack < -0.35;

  // Зоны ускорения (Boost Pads)
  if (!car.finished) {
    for (const pad of track.boostPads) {
      const dx = car.x - pad.x;
      const dy = car.y - pad.y;
      if (dx * dx + dy * dy < 38 * 38) {
        if (car.boostTimer < 0.4) {
          car.boostTimer = 0.8;
          car.nitro = Math.min(100, car.nitro + 40);
          events.push({ type: 'boost', carId: car.id, padId: pad.id });
        }
      }
    }
  }

  // Последовательные чекпоинты и подсчёт кругов
  if (!car.finished) {
    const len = track.totalLength;
    const newS = car.trackS;

    if (car.nextCheckpoint > 0) {
      const cp = track.checkpoints[car.nextCheckpoint];
      const distAhead = (newS - cp.s + len) % len;
      const prevBehind = (cp.s - prevS + len) % len;
      const passedCp =
        (distAhead < 220 && prevBehind < 340) ||
        (Math.abs(newS - cp.s) < 120 && q.dist <= track.outerLimit);

      if (passedCp) {
        car.nextCheckpoint = (car.nextCheckpoint + 1) % track.checkpoints.length;
      }
    } else {
      const crossedFinish = prevS > len * 0.72 && newS < len * 0.28;
      if (crossedFinish) {
        car.completedLaps += 1;
        const lapTimeMs = Math.max(1000, raceElapsedMs - car.lapStartMs);
        car.lastLapMs = lapTimeMs;
        car.lapTimes.push(lapTimeMs);
        if (car.bestLapMs === null || lapTimeMs < car.bestLapMs) {
          car.bestLapMs = lapTimeMs;
        }
        car.lapStartMs = raceElapsedMs;
        car.nextCheckpoint = 1;

        if (car.completedLaps >= totalLaps) {
          car.finished = true;
          car.finishTimeMs = raceElapsedMs;
          events.push({
            type: 'finish',
            carId: car.id,
            name: car.name,
            finishTimeMs: Math.round(raceElapsedMs),
            bestLapMs: Math.round(car.bestLapMs)
          });
        } else {
          events.push({
            type: 'lap',
            carId: car.id,
            name: car.name,
            lap: car.completedLaps,
            totalLaps,
            lapTimeMs: Math.round(lapTimeMs),
            isBest: lapTimeMs === car.bestLapMs
          });
        }
      }
    }

    let effectiveS = newS;
    if (car.nextCheckpoint === 1 && newS > len * 0.72) {
      effectiveS = newS - len;
    } else if (car.nextCheckpoint === 0 && newS < len * 0.28) {
      effectiveS = len + newS;
    }
    car.totalProgress = car.completedLaps * len + effectiveS;
  }

  return events;
}

function resolveCarCollisions(cars) {
  const n = cars.length;
  for (let i = 0; i < n; i++) {
    const a = cars[i];
    for (let j = i + 1; j < n; j++) {
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = a.radius + b.radius;
      const distSq = dx * dx + dy * dy;

      if (distSq > 0.0001 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const restitution = 0.48;
          const impulse = (-(1 + restitution) * velAlongNormal) * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
        }
      }
    }
  }
}

module.exports = {
  stepCarPhysics,
  resolveCarCollisions
};
