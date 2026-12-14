/**
 * Общий модуль геометрии гоночной трассы «Большое кольцо НГТУ» (UMD: Node.js + браузер).
 * Трасса уложена строго по реальным дорогам кампуса НГТУ поверх спутникового снимка (zoom 18, 3328x3328):
 * пр. Карла Маркса -> пл. Лыщинского -> ул. Немировича-Данченко -> ул. Лыщинского ->
 * ул. Новогодняя (вдоль корпусов НГТУ и библиотеки) -> ул. Космическая (мимо общежитий) ->
 * ул. Блюхера (мимо Дворца Спорта) -> ул. Геодезическая (м. Студенческая) -> пр. Карла Маркса.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TurboTracks = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TRACK_DEFS = [
    {
      id: 'nstu_campus',
      name: 'Большое кольцо НГТУ',
      difficulty: 'Городская трасса',
      description:
        'Реальный круг вокруг кампуса НГТУ: пр. Карла Маркса, пл. Лыщинского, ул. Немировича-Данченко, ул. Лыщинского, ул. Новогодняя (корпуса и библиотека), ул. Космическая (общежития), ул. Блюхера (Дворец Спорта) и ул. Геодезическая (м. «Студенческая»).',
      mapImage: '/img/nstu_satellite.jpg',
      mapThumb: '/img/nstu_satellite_thumb.jpg',
      mapWidth: 3328,
      mapHeight: 3328,
      trackWidth: 86,
      kerbWidth: 7,
      runoffWidth: 28,
      theme: {
        grass: '#18211b',
        grassAlt: '#141c17',
        asphalt: '#2c3038',
        kerbA: '#ef4444',
        kerbB: '#f8fafc',
        barrier: '#38bdf8',
        accent: '#38bdf8'
      },
      // Контрольные точки строго по центрам реальных дорог на спутнике 3328x3328.
      // Старт (индекс 0) — на широкой прямой пр. Карла Маркса у м. «Студенческая».
      controlPoints: [
        // 1. Старт/Финиш: пр. Карла Маркса -> на северо-восток к пл. Лыщинского
        [2060, 975],
        [2320, 705],
        [2580, 435],
        // 2. Правый вираж у пл. Лыщинского -> выход на ул. Немировича-Данченко
        [2795, 245],
        [2940, 265],
        [3000, 425],
        // 3. Скоростная прямая: ул. Немировича-Данченко (на юг)
        [3008, 780],
        [3022, 1260],
        [3038, 1760],
        [3050, 2120],
        // 4. Поворот направо -> ул. Лыщинского (на запад)
        [3040, 2235],
        [2920, 2242],
        [2620, 2212],
        [2420, 2205],
        // 5. Выход налево -> ул. Новогодняя (вдоль корпусов НГТУ и Научной библиотеки)
        [2320, 2225],
        [2232, 2322],
        [1998, 2588],
        [1748, 2848],
        // 6. Поворот направо -> ул. Космическая (мимо 6 корп., пр. Маркса и общаг №7, №10, №3)
        [1618, 2950],
        [1520, 2878],
        [1240, 2585],
        [960, 2295],
        [660, 1985],
        [360, 1680],
        // 7. Поворот направо -> ул. Блюхера (мимо общаги №3, Дворца Спорта и общаги №6)
        [175, 1485],
        [245, 1385],
        [520, 1100],
        [775, 835],
        // 8. Поворот направо -> ул. Геодезическая (мимо общаги №6 к м. «Студенческая»)
        [875, 745],
        [975, 845],
        [1245, 1125],
        [1505, 1395],
        // 9. Поворот налево у м. «Студенческая» обратно на пр. Карла Маркса
        [1600, 1490],
        [1725, 1335]
      ],
      // 4 зоны ускорения на ключевых прямых кампуса
      boostFractions: [0.04, 0.21, 0.44, 0.66],
      // Знаковые ориентиры кампуса НГТУ
      landmarks: [
        { x: 1680, y: 1810, label: '1 корп. НГТУ' },
        { x: 1455, y: 2045, label: 'Сквер Су-24' },
        { x: 1815, y: 2375, label: 'Библиотека НГТУ' },
        { x: 1510, y: 2395, label: 'Корпуса 2-6' },
        { x: 845, y: 1445, label: 'Дворец Спорта' },
        { x: 750, y: 1795, label: 'Общежития' },
        { x: 1625, y: 1525, label: 'м. Студенческая' },
        { x: 2845, y: 175, label: 'пл. Лыщинского' }
      ]
    }
  ];

  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    const x =
      0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
    const y =
      0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
    return { x, y };
  }

  function buildTrack(def) {
    const cps = def.controlPoints;
    const n = cps.length;
    const raw = [];
    const subSteps = 20;

    for (let i = 0; i < n; i++) {
      const p0 = cps[(i - 1 + n) % n];
      const p1 = cps[i];
      const p2 = cps[(i + 1) % n];
      const p3 = cps[(i + 2) % n];
      for (let j = 0; j < subSteps; j++) {
        raw.push(catmullRom(p0, p1, p2, p3, j / subSteps));
      }
    }

    const cumLen = [0];
    let totalRaw = 0;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const b = raw[(i + 1) % raw.length];
      totalRaw += Math.hypot(b.x - a.x, b.y - a.y);
      cumLen.push(totalRaw);
    }

    const targetStep = 22;
    const sampleCount = Math.max(240, Math.round(totalRaw / targetStep));
    const stepLen = totalRaw / sampleCount;
    const points = [];
    let rawIdx = 0;

    for (let k = 0; k < sampleCount; k++) {
      const targetS = k * stepLen;
      while (rawIdx < raw.length - 1 && cumLen[rawIdx + 1] < targetS) {
        rawIdx++;
      }
      const s0 = cumLen[rawIdx];
      const s1 = cumLen[rawIdx + 1];
      const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
      const a = raw[rawIdx];
      const b = raw[(rawIdx + 1) % raw.length];
      points.push({
        x: a.x + (b.x - a.x) * frac,
        y: a.y + (b.y - a.y) * frac,
        s: targetS,
        tx: 1,
        ty: 0,
        nx: 0,
        ny: 1,
        curvature: 0
      });
    }

    const m = points.length;
    for (let i = 0; i < m; i++) {
      const prev = points[(i - 1 + m) % m];
      const curr = points[i];
      const next = points[(i + 1) % m];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      curr.tx = dx / len;
      curr.ty = dy / len;
      curr.nx = -curr.ty;
      curr.ny = curr.tx;
    }

    for (let i = 0; i < m; i++) {
      const prev = points[(i - 2 + m) % m];
      const next = points[(i + 2) % m];
      const dot = Math.max(-1, Math.min(1, prev.tx * next.tx + prev.ty * next.ty));
      points[i].curvature = Math.acos(dot) / (4 * stepLen);
    }

    const totalLength = totalRaw;

    function sampleAtS(sVal) {
      let s = ((sVal % totalLength) + totalLength) % totalLength;
      const exactIdx = (s / totalLength) * m;
      const i0 = Math.floor(exactIdx) % m;
      const i1 = (i0 + 1) % m;
      const f = exactIdx - Math.floor(exactIdx);
      const a = points[i0];
      const b = points[i1];
      const tx = a.tx + (b.tx - a.tx) * f;
      const ty = a.ty + (b.ty - a.ty) * f;
      const tLen = Math.hypot(tx, ty) || 1;
      const utx = tx / tLen;
      const uty = ty / tLen;
      return {
        s,
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        tx: utx,
        ty: uty,
        nx: -uty,
        ny: utx,
        angle: Math.atan2(uty, utx),
        segIndex: i0
      };
    }

    // 6 контрольных точек по периметру большого кольца (исключают срезку через кварталы)
    const checkpointCount = 6;
    const checkpoints = [];
    for (let c = 0; c < checkpointCount; c++) {
      const pt = sampleAtS((c / checkpointCount) * totalLength);
      checkpoints.push({
        index: c,
        s: pt.s,
        x: pt.x,
        y: pt.y,
        tx: pt.tx,
        ty: pt.ty,
        nx: pt.nx,
        ny: pt.ny,
        angle: pt.angle
      });
    }

    const boostPads = (def.boostFractions || []).map((frac, idx) => {
      const pt = sampleAtS(frac * totalLength);
      return {
        id: idx,
        s: pt.s,
        x: pt.x,
        y: pt.y,
        tx: pt.tx,
        ty: pt.ty,
        nx: pt.nx,
        ny: pt.ny,
        angle: pt.angle,
        length: 64,
        width: 32
      };
    });

    // Стартовая решётка (8 болидов в шахматном порядке на пр. Карла Маркса)
    const startGrid = [];
    const lateralOffset = def.trackWidth * 0.21;
    for (let slot = 0; slot < 8; slot++) {
      const backDist = 42 + slot * 30;
      const pt = sampleAtS(totalLength - backDist);
      const side = slot % 2 === 0 ? -1 : 1;
      startGrid.push({
        x: pt.x + pt.nx * lateralOffset * side,
        y: pt.y + pt.ny * lateralOffset * side,
        angle: pt.angle,
        s: pt.s,
        segIndex: pt.segIndex
      });
    }

    return {
      id: def.id,
      name: def.name,
      difficulty: def.difficulty,
      description: def.description,
      mapImage: def.mapImage,
      mapThumb: def.mapThumb,
      mapWidth: def.mapWidth,
      mapHeight: def.mapHeight,
      trackWidth: def.trackWidth,
      halfWidth: def.trackWidth * 0.5,
      kerbWidth: def.kerbWidth,
      runoffWidth: def.runoffWidth,
      outerLimit: def.trackWidth * 0.5 + def.kerbWidth + def.runoffWidth,
      theme: def.theme,
      landmarks: def.landmarks || [],
      points,
      stepLen,
      totalLength,
      bounds: {
        minX: 0,
        maxX: def.mapWidth,
        minY: 0,
        maxY: def.mapHeight
      },
      checkpoints,
      boostPads,
      startGrid,
      sampleAtS
    };
  }

  const TRACKS = {};
  const TRACK_LIST = [];

  for (const def of TRACK_DEFS) {
    const built = buildTrack(def);
    TRACKS[built.id] = built;
    TRACK_LIST.push(built);
  }

  const DEFAULT_TRACK_ID = TRACK_LIST[0].id;

  function queryTrack(track, x, y, hintIndex) {
    const pts = track.points;
    const m = pts.length;

    let bestDistSq = Infinity;
    let bestIdx = 0;
    let bestT = 0;
    let bestPx = 0;
    let bestPy = 0;

    function testSegment(i) {
      const a = pts[i];
      const b = pts[(i + 1) % m];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby || 1;
      let t = ((x - a.x) * abx + (y - a.y) * aby) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = a.x + abx * t;
      const py = a.y + aby * t;
      const dx = x - px;
      const dy = y - py;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
        bestT = t;
        bestPx = px;
        bestPy = py;
      }
    }

    if (typeof hintIndex === 'number' && hintIndex >= 0 && hintIndex < m) {
      const windowRadius = 18;
      for (let off = -windowRadius; off <= windowRadius; off++) {
        testSegment((hintIndex + off + m) % m);
      }
      if (bestDistSq > (track.outerLimit + 60) * (track.outerLimit + 60)) {
        for (let i = 0; i < m; i++) {
          testSegment(i);
        }
      }
    } else {
      for (let i = 0; i < m; i++) {
        testSegment(i);
      }
    }

    const a = pts[bestIdx];
    const b = pts[(bestIdx + 1) % m];
    const txRaw = a.tx + (b.tx - a.tx) * bestT;
    const tyRaw = a.ty + (b.ty - a.ty) * bestT;
    const tLen = Math.hypot(txRaw, tyRaw) || 1;
    const tx = txRaw / tLen;
    const ty = tyRaw / tLen;
    const nx = -ty;
    const ny = tx;

    const dx = x - bestPx;
    const dy = y - bestPy;
    const dist = Math.sqrt(bestDistSq);
    const signedDist = dx * nx + dy * ny;

    const s = (a.s + track.stepLen * bestT) % track.totalLength;

    let surface = 'asphalt';
    if (dist > track.outerLimit) {
      surface = 'wall';
    } else if (dist > track.halfWidth + track.kerbWidth) {
      surface = 'grass';
    } else if (dist > track.halfWidth) {
      surface = 'kerb';
    }

    return {
      dist,
      signedDist,
      s,
      segIndex: bestIdx,
      px: bestPx,
      py: bestPy,
      tx,
      ty,
      nx,
      ny,
      surface
    };
  }

  function getTrack(id) {
    return TRACKS[id] || TRACKS[DEFAULT_TRACK_ID];
  }

  function getTrackSummaries() {
    return TRACK_LIST.map((t) => ({
      id: t.id,
      name: t.name,
      difficulty: t.difficulty,
      description: t.description,
      trackWidth: t.trackWidth,
      // На широте 55° при zoom 18 масштаб ~0.343 м/пиксель -> реальная длина круга в метрах!
      lengthMeters: Math.round(t.totalLength * 0.343),
      checkpoints: t.checkpoints.length,
      boostPads: t.boostPads.length
    }));
  }

  return {
    DEFAULT_TRACK_ID,
    TRACKS,
    TRACK_LIST,
    getTrack,
    getTrackSummaries,
    queryTrack
  };
});
