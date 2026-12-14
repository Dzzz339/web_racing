/**
 * Интеллектуальный бот-соперник (алгоритм Pure Pursuit для городской трассы НГТУ).
 */
function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function updateBotInput(car, track, allCars, dt, nowMs) {
  if (car.finished) {
    car.input = { up: false, down: false, left: false, right: false, boost: false, drift: false };
    return;
  }

  if (car.speed < 20) {
    car.stuckTimer += dt;
    if (car.stuckTimer > 2.2) {
      car.resetToTrack(track, nowMs);
      car.stuckTimer = 0;
    }
  } else {
    car.stuckTimer = 0;
  }

  const lookAhead = 78 + Math.min(160, car.speed * 0.38);
  const targetPt = track.sampleAtS(car.trackS + lookAhead);

  let laneOffset = car.botLaneOffset * track.halfWidth;
  for (const other of allCars) {
    if (other.id === car.id) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 72) {
      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);
      const ahead = dx * fx + dy * fy;
      if (ahead > 6) {
        const side = dx * -fy + dy * fx;
        laneOffset += side >= 0 ? -24 : 24;
      }
    }
  }
  laneOffset = Math.max(-track.halfWidth * 0.62, Math.min(track.halfWidth * 0.62, laneOffset));

  const tx = targetPt.x + targetPt.nx * laneOffset;
  const ty = targetPt.y + targetPt.ny * laneOffset;

  const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
  const angleError = normalizeAngle(desiredAngle - car.angle);

  // Оцениваем кривизну ближайших перекрёстков для своевременного торможения
  let maxCurv = 0;
  const pts = track.points;
  const m = pts.length;
  for (let step = 3; step <= 14; step += 1) {
    const c = pts[(car.segIndex + step) % m].curvature;
    if (c > maxCurv) maxCurv = c;
  }

  const cornerSpeedLimit = maxCurv > 0.0036 ? Math.max(170, 510 - maxCurv * 42000) : 520;
  const needBrake =
    (car.speed > cornerSpeedLimit && Math.abs(angleError) > 0.22) || Math.abs(angleError) > 1.1;

  car.input = {
    up: !needBrake,
    down: needBrake && car.speed > 175,
    left: angleError < -0.06,
    right: angleError > 0.06,
    drift: Math.abs(angleError) > 0.65 && car.speed > 195,
    boost: maxCurv < 0.002 && Math.abs(angleError) < 0.14 && car.nitro > 45
  };
}

module.exports = { updateBotInput };
