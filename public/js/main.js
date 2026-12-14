/**
 * Главный контроллер клиентского приложения TurboTrack Online.
 * Связывает DOM-интерфейс, REST API, WebSocket, InputManager, RaceRenderer и SoundEngine.
 */
(function () {
  'use strict';

  const COLORS = [
    '#ef4444',
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#a855f7',
    '#06b6d4',
    '#ec4899',
    '#f8fafc'
  ];

  // Состояние клиента
  const state = {
    playerId: null,
    playerName: localStorage.getItem('tt_name') || `Пилот_${Math.floor(10 + Math.random() * 89)}`,
    playerColor: localStorage.getItem('tt_color') || COLORS[0],
    currentRoom: null,
    screen: 'browser', // browser | room | race
    bannerTimer: null,
    lastFrameMs: performance.now(),
    rafId: null
  };

  // DOM-элементы
  const el = {
    topBar: document.getElementById('topBar'),
    wsBadge: document.getElementById('wsBadge'),
    wsStatusText: document.getElementById('wsStatusText'),
    headerPing: document.getElementById('headerPing'),
    lanUrlCode: document.getElementById('lanUrlCode'),
    toastContainer: document.getElementById('toastContainer'),

    screenBrowser: document.getElementById('screenBrowser'),
    screenRoom: document.getElementById('screenRoom'),
    screenRace: document.getElementById('screenRace'),

    playerNameInput: document.getElementById('playerNameInput'),
    profileColorPicker: document.getElementById('profileColorPicker'),
    createRoomForm: document.getElementById('createRoomForm'),
    roomNameInput: document.getElementById('roomNameInput'),
    browserTrackPreview: document.getElementById('browserTrackPreview'),
    browserTrackDesc: document.getElementById('browserTrackDesc'),
    lapsInput: document.getElementById('lapsInput'),
    maxPlayersInput: document.getElementById('maxPlayersInput'),
    refreshRoomsBtn: document.getElementById('refreshRoomsBtn'),
    roomsList: document.getElementById('roomsList'),
    miniLeaderboard: document.getElementById('miniLeaderboard'),

    roomTitle: document.getElementById('roomTitle'),
    roomMeta: document.getElementById('roomMeta'),
    leaveRoomBtn: document.getElementById('leaveRoomBtn'),
    roomTrackPreview: document.getElementById('roomTrackPreview'),
    roomLapsInput: document.getElementById('roomLapsInput'),
    roomColorPicker: document.getElementById('roomColorPicker'),
    roomPlayersCount: document.getElementById('roomPlayersCount'),
    hostBotControls: document.getElementById('hostBotControls'),
    addBotBtn: document.getElementById('addBotBtn'),
    removeBotBtn: document.getElementById('removeBotBtn'),
    playersList: document.getElementById('playersList'),
    readyBtn: document.getElementById('readyBtn'),
    startRaceBtn: document.getElementById('startRaceBtn'),
    chatMessages: document.getElementById('chatMessages'),
    chatForm: document.getElementById('chatForm'),
    chatInput: document.getElementById('chatInput'),

    gameCanvas: document.getElementById('gameCanvas'),
    hudRank: document.getElementById('hudRank'),
    hudTotalCars: document.getElementById('hudTotalCars'),
    hudLap: document.getElementById('hudLap'),
    hudTotalLaps: document.getElementById('hudTotalLaps'),
    hudTimer: document.getElementById('hudTimer'),
    hudBestLap: document.getElementById('hudBestLap'),
    hudPing: document.getElementById('hudPing'),
    hudFps: document.getElementById('hudFps'),
    hudLeaderboard: document.getElementById('hudLeaderboard'),
    hudSpeed: document.getElementById('hudSpeed'),
    hudNitroFill: document.getElementById('hudNitroFill'),
    hudSurface: document.getElementById('hudSurface'),
    muteBtn: document.getElementById('muteBtn'),
    resetCarBtn: document.getElementById('resetCarBtn'),
    exitRaceBtn: document.getElementById('exitRaceBtn'),

    countdownOverlay: document.getElementById('countdownOverlay'),
    countdownText: document.getElementById('countdownText'),
    wrongWayBanner: document.getElementById('wrongWayBanner'),
    raceBanner: document.getElementById('raceBanner'),

    finishOverlay: document.getElementById('finishOverlay'),
    finishSubtitle: document.getElementById('finishSubtitle'),
    finishResultsBody: document.getElementById('finishResultsBody'),
    rematchBtn: document.getElementById('rematchBtn'),
    backToRoomBtn: document.getElementById('backToRoomBtn'),
    finishLeaveBtn: document.getElementById('finishLeaveBtn')
  };

  // Подсистемы
  const sound = new window.SoundEngine();
  const net = new window.NetworkClient();
  const renderer = new window.RaceRenderer(el.gameCanvas);
  const input = new window.InputManager({
    onChange: (inp) => net.send({ type: 'input', input: inp }),
    onReset: () => net.send({ type: 'reset_car' })
  });

  // ===== Утилиты =====
  function formatMs(ms) {
    if (!ms || ms <= 0) return '—';
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    const millis = Math.floor(ms % 1000);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  }

  function showToast(text, isError = false) {
    const node = document.createElement('div');
    node.className = `toast${isError ? ' error' : ''}`;
    node.textContent = text;
    el.toastContainer.appendChild(node);
    setTimeout(() => node.remove(), 3500);
  }

  function showRaceBanner(text, duration = 2200) {
    clearTimeout(state.bannerTimer);
    el.raceBanner.textContent = text;
    el.raceBanner.classList.remove('hidden');
    state.bannerTimer = setTimeout(() => {
      el.raceBanner.classList.add('hidden');
    }, duration);
  }

  function switchScreen(name) {
    state.screen = name;
    el.screenBrowser.classList.toggle('active', name === 'browser');
    el.screenRoom.classList.toggle('active', name === 'room');
    el.screenRace.classList.toggle('active', name === 'race');
    el.topBar.classList.toggle('hidden', name === 'race');

    if (name === 'race') {
      renderer.handleResize();
      input.setEnabled(true);
      startRenderLoop();
    } else {
      input.setEnabled(false);
      stopRenderLoop();
      sound.stopEngine();
      el.finishOverlay.classList.add('hidden');
      el.countdownOverlay.classList.add('hidden');
      el.wrongWayBanner.classList.add('hidden');
    }
  }

  function renderColorPicker(container, selectedColor, onSelect) {
    container.innerHTML = '';
    for (const color of COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch${color === selectedColor ? ' selected' : ''}`;
      btn.style.background = color;
      btn.title = color;
      btn.addEventListener('click', () => onSelect(color));
      container.appendChild(btn);
    }
  }

  function updateBrowserTrackPreview() {
    const track = window.TurboTracks.getTrack(window.TurboTracks.DEFAULT_TRACK_ID);
    window.renderTrackPreview(el.browserTrackPreview, track);
    if (el.browserTrackDesc) el.browserTrackDesc.textContent = track.description;
    loadMiniLeaderboard(track.id);
  }

  // ===== REST API вызовы =====
  async function loadRooms() {
    try {
      const resp = await fetch('/api/rooms');
      const data = await resp.json();
      renderRoomsList(data.rooms || []);
    } catch {
      el.roomsList.innerHTML = '<div class="empty-state">Не удалось загрузить комнаты</div>';
    }
  }

  async function loadMiniLeaderboard(trackId) {
    try {
      const resp = await fetch(`/api/leaderboard/${trackId}?limit=5`);
      const data = await resp.json();
      const rows = data.records || [];
      if (rows.length === 0) {
        el.miniLeaderboard.innerHTML = '<div class="empty-state small">Для этой трассы пока нет рекордов</div>';
        return;
      }
      el.miniLeaderboard.innerHTML = '';
      rows.forEach((r, idx) => {
        const div = document.createElement('div');
        div.className = 'mini-lb-row';
        div.innerHTML = `
          <span><strong>${idx + 1}.</strong> <span class="color-dot" style="background:${r.car_color}"></span> ${escapeHtml(r.player_name)}</span>
          <span class="mono accent-text">${formatMs(r.best_lap_ms)}</span>
        `;
        el.miniLeaderboard.appendChild(div);
      });
    } catch {}
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderRoomsList(rooms) {
    if (!rooms.length) {
      el.roomsList.innerHTML = '<div class="empty-state">Нет активных комнат — создайте свою слева!</div>';
      return;
    }
    el.roomsList.innerHTML = '';
    for (const r of rooms) {
      const item = document.createElement('div');
      item.className = 'room-item';
      const stateLabel =
        r.state === 'lobby' ? 'Ожидание' : r.state === 'finished' ? 'Финиш' : 'Идёт заезд';
      const canJoin = r.state === 'lobby' && r.playersCount < r.maxPlayers;

      item.innerHTML = `
        <div>
          <div class="room-item-title">
            ${escapeHtml(r.name)}
            <span class="room-state-pill ${r.state}">${stateLabel}</span>
          </div>
          <div class="room-item-meta">
            Трасса: <strong>${escapeHtml(r.trackName)}</strong> • Кругов: ${r.laps} • Игроков: ${r.playersCount}/${r.maxPlayers}
          </div>
        </div>
        <button class="btn ${canJoin ? 'btn-primary' : 'btn-secondary'} btn-sm" ${canJoin ? '' : 'disabled'}>
          ${canJoin ? 'Войти' : 'Занято'}
        </button>
      `;

      const joinBtn = item.querySelector('button');
      if (canJoin) {
        joinBtn.addEventListener('click', () => joinRoom(r.id));
      }
      el.roomsList.appendChild(item);
    }
  }

  function joinRoom(roomId) {
    const cleanName = el.playerNameInput.value.trim().slice(0, 18) || 'Пилот';
    state.playerName = cleanName;
    localStorage.setItem('tt_name', cleanName);
    net.send({
      type: 'join_room',
      roomId,
      name: state.playerName,
      color: state.playerColor
    });
  }

  // ===== Рендер комнаты ожидания =====
  function renderRoomLobby(room) {
    state.currentRoom = room;
    const me = room.players.find((p) => p.id === state.playerId);
    const isHost = Boolean(me && me.isHost);

    el.roomTitle.textContent = room.name;
    el.roomMeta.textContent = `Трасса: ${room.trackName} • Кругов: ${room.laps} • Макс. болидов: ${room.maxPlayers}`;
    el.roomPlayersCount.textContent = `${room.players.length}/${room.maxPlayers}`;

    el.roomLapsInput.value = room.laps;
    el.roomLapsInput.disabled = !isHost;
    el.hostBotControls.style.display = isHost ? 'flex' : 'none';
    el.startRaceBtn.style.display = isHost ? 'inline-flex' : 'none';

    const track = window.TurboTracks.getTrack(room.trackId);
    window.renderTrackPreview(el.roomTrackPreview, track);

    if (me) {
      renderColorPicker(el.roomColorPicker, me.color, (col) => {
        state.playerColor = col;
        localStorage.setItem('tt_color', col);
        net.send({ type: 'set_color', color: col });
      });
      el.readyBtn.textContent = me.ready ? 'Готов (отменить)' : 'Готов';
      el.readyBtn.className = `btn ${me.ready ? 'btn-success' : 'btn-secondary'}`;
    }

    el.playersList.innerHTML = '';
    for (const p of room.players) {
      const row = document.createElement('div');
      row.className = 'player-row';
      row.innerHTML = `
        <div class="player-info">
          <span class="color-dot" style="background:${p.color}"></span>
          <strong>${escapeHtml(p.name)}${p.id === state.playerId ? ' (вы)' : ''}</strong>
          ${p.isHost ? '<span class="tag tag-host">хост</span>' : ''}
          ${p.isBot ? '<span class="tag tag-bot">бот</span>' : ''}
        </div>
        <span class="tag ${p.ready ? 'tag-ready' : 'tag-wait'}">
          ${p.ready ? 'готов' : 'ожидание'}
        </span>
      `;
      el.playersList.appendChild(row);
    }

    // Обновляем чат
    renderChatHistory(room.chat || []);
  }

  function renderChatHistory(messages) {
    el.chatMessages.innerHTML = '';
    for (const m of messages) {
      appendChatMessage(m);
    }
  }

  function appendChatMessage(m) {
    const div = document.createElement('div');
    div.className = `chat-msg${m.system ? ' system' : ''}`;
    if (m.system) {
      div.innerHTML = `<span class="chat-time">${m.time}</span> ${escapeHtml(m.text)}`;
    } else {
      div.innerHTML = `<span class="chat-time">${m.time}</span> <strong style="color:${m.color}">${escapeHtml(m.sender)}:</strong> ${escapeHtml(m.text)}`;
    }
    el.chatMessages.appendChild(div);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  // ===== Игровой цикл отрисовки (60 FPS) =====
  function startRenderLoop() {
    stopRenderLoop();
    state.lastFrameMs = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - state.lastFrameMs) / 1000);
      state.lastFrameMs = now;
      renderer.renderFrame(dt);
      el.hudFps.textContent = String(renderer.fps);
      state.rafId = requestAnimationFrame(step);
    };
    state.rafId = requestAnimationFrame(step);
  }

  function stopRenderLoop() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  }

  // ===== Обновление HUD во время гонки =====
  function updateRaceHud(msg) {
    const room = state.currentRoom;
    const totalLaps = room ? room.laps : 3;
    const cars = msg.cars || [];
    const me = cars.find((c) => c.id === state.playerId);

    el.hudTotalCars.textContent = String(cars.length);
    el.hudTotalLaps.textContent = String(totalLaps);
    el.hudTimer.textContent = formatMs(msg.elapsedMs);

    if (me) {
      el.hudRank.textContent = String(me.rank);
      el.hudLap.textContent = String(Math.min(me.lap, totalLaps));
      el.hudBestLap.textContent = formatMs(me.bestLapMs);

      const kmh = Math.round(me.speed * 0.62);
      el.hudSpeed.textContent = String(kmh);
      el.hudNitroFill.style.width = `${Math.max(0, Math.min(100, me.nitro))}%`;

      const surfNames = {
        asphalt: 'Асфальт',
        kerb: 'Поребрик',
        grass: 'Обочина (медленнее)',
        wall: 'Ограждение'
      };
      el.hudSurface.textContent = surfNames[me.surface] || 'Асфальт';
      el.hudSurface.className = `surface-badge ${me.surface}`;

      el.wrongWayBanner.classList.toggle('hidden', !me.wrongWay || msg.phase !== 'racing');

      if (msg.phase === 'racing' && !me.finished) {
        sound.updateEngine(me.speed / 435, me.boosting);
      } else {
        sound.stopEngine();
      }
    }

    // Live-таблица лидеров справа
    const sorted = [...cars].sort((a, b) => a.rank - b.rank);
    el.hudLeaderboard.innerHTML = '';
    for (const c of sorted) {
      const row = document.createElement('div');
      row.className = `hud-lb-row${c.id === state.playerId ? ' me' : ''}`;
      const lapStr = c.finished ? 'Финиш' : `${Math.min(c.lap, totalLaps)}/${totalLaps}`;
      row.innerHTML = `
        <span><strong>${c.rank}.</strong> <span class="color-dot" style="background:${c.color}"></span> ${escapeHtml(c.name)}</span>
        <span class="muted">${lapStr}</span>
      `;
      el.hudLeaderboard.appendChild(row);
    }

    if (msg.phase === 'countdown') {
      el.countdownOverlay.classList.remove('hidden');
      el.countdownText.textContent = String(msg.countdown);
    }
  }

  function showFinishModal(results) {
    sound.stopEngine();
    sound.playFinish();
    input.setEnabled(false);

    const room = state.currentRoom;
    const me = room && room.players.find((p) => p.id === state.playerId);
    const isHost = Boolean(me && me.isHost);

    el.rematchBtn.style.display = isHost ? 'inline-flex' : 'none';
    el.backToRoomBtn.style.display = isHost ? 'inline-flex' : 'none';
    el.finishSubtitle.textContent = room
      ? `${room.trackName} (${room.laps} кр.)`
      : 'Результаты заезда';

    el.finishResultsBody.innerHTML = '';
    results.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${r.rank}</strong></td>
        <td>
          <span class="color-dot" style="background:${r.color}"></span>
          ${escapeHtml(r.name)}${r.id === state.playerId ? ' <strong>(вы)</strong>' : ''}${r.isBot ? ' <span class="tag tag-bot">бот</span>' : ''}
        </td>
        <td class="mono">${r.dnf ? 'Не финишировал' : formatMs(r.finishTimeMs)}</td>
        <td class="mono accent-text">${formatMs(r.bestLapMs)}</td>
      `;
      el.finishResultsBody.appendChild(tr);
    });

    el.finishOverlay.classList.remove('hidden');
  }

  // ===== Обработка WebSocket событий =====
  net.on('status', ({ connected }) => {
    el.wsBadge.className = `status-badge ${connected ? 'online' : 'offline'}`;
    el.wsStatusText.textContent = connected ? 'Подключено' : 'Нет связи';
    if (!connected && state.screen !== 'browser') {
      showToast('Соединение с сервером потеряно', true);
    }
  });

  net.on('ping', (ms) => {
    el.headerPing.textContent = String(ms);
    el.hudPing.textContent = String(ms);
  });

  net.on('welcome', (msg) => {
    state.playerId = msg.playerId;
    renderRoomsList(msg.rooms || []);
  });

  net.on('rooms_list', (msg) => {
    renderRoomsList(msg.rooms || []);
  });

  net.on('joined_room', () => {
    switchScreen('room');
  });

  net.on('left_room', (msg) => {
    state.currentRoom = null;
    switchScreen('browser');
    renderRoomsList(msg.rooms || []);
    updateBrowserTrackPreview();
  });

  net.on('room_state', (msg) => {
    const room = msg.room;
    const prevPhase = state.currentRoom ? state.currentRoom.state : null;
    state.currentRoom = room;

    if (room.state === 'lobby') {
      if (state.screen !== 'room') switchScreen('room');
      renderRoomLobby(room);
    } else if (room.state === 'countdown' || room.state === 'racing') {
      if (state.screen !== 'race' || prevPhase === 'lobby' || prevPhase === 'finished') {
        const track = window.TurboTracks.getTrack(room.trackId);
        renderer.setTrack(track, state.playerId);
        el.finishOverlay.classList.add('hidden');
        switchScreen('race');
      }
    }
  });

  net.on('race_state', (msg) => {
    renderer.pushServerState(msg.cars || []);
    if (state.screen === 'race') {
      updateRaceHud(msg);
    }
  });

  net.on('race_event', ({ event }) => {
    if (!event) return;
    if (event.type === 'countdown') {
      sound.playCountdown(event.value);
    } else if (event.type === 'go') {
      sound.playCountdown(0);
      el.countdownText.textContent = 'СТАРТ!';
      setTimeout(() => el.countdownOverlay.classList.add('hidden'), 650);
    } else if (event.type === 'boost' && event.carId === state.playerId) {
      sound.playBoost();
    } else if (event.type === 'lap' && event.carId === state.playerId) {
      sound.playLap();
      showRaceBanner(
        `Круг ${event.lap}/${event.totalLaps}: ${formatMs(event.lapTimeMs)}${event.isBest ? ' (лучший)' : ''}`
      );
    } else if (event.type === 'finish') {
      if (event.carId === state.playerId) {
        showRaceBanner(`Финиш! Время: ${formatMs(event.finishTimeMs)}`, 3000);
      } else {
        showRaceBanner(`${event.name} финишировал`, 1800);
      }
    }
  });

  net.on('race_finished', (msg) => {
    showFinishModal(msg.results || []);
  });

  net.on('chat_message', ({ message }) => {
    appendChatMessage(message);
  });

  net.on('error', ({ message }) => {
    showToast(message || 'Ошибка сервера', true);
  });

  // ===== Привязка DOM-событий =====
  el.playerNameInput.value = state.playerName;
  el.playerNameInput.addEventListener('change', () => {
    state.playerName = el.playerNameInput.value.trim().slice(0, 18) || 'Пилот';
    localStorage.setItem('tt_name', state.playerName);
  });

  function selectProfileColor(col) {
    state.playerColor = col;
    localStorage.setItem('tt_color', col);
    renderColorPicker(el.profileColorPicker, col, selectProfileColor);
  }
  renderColorPicker(el.profileColorPicker, state.playerColor, selectProfileColor);

  el.refreshRoomsBtn.addEventListener('click', loadRooms);

  el.createRoomForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const resp = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: el.roomNameInput.value.trim() || 'Новый заезд',
          trackId: window.TurboTracks.DEFAULT_TRACK_ID,
          laps: Number(el.lapsInput.value) || 2,
          maxPlayers: Number(el.maxPlayersInput.value) || 6
        })
      });
      const data = await resp.json();
      if (resp.ok && data.room) {
        joinRoom(data.room.id);
      } else {
        showToast(data.error || 'Не удалось создать комнату', true);
      }
    } catch {
      showToast('Ошибка сети при создании комнаты', true);
    }
  });

  el.leaveRoomBtn.addEventListener('click', () => net.send({ type: 'leave_room' }));
  el.readyBtn.addEventListener('click', () => net.send({ type: 'toggle_ready' }));
  el.addBotBtn.addEventListener('click', () => net.send({ type: 'add_bot' }));
  el.removeBotBtn.addEventListener('click', () => net.send({ type: 'remove_bot' }));
  el.startRaceBtn.addEventListener('click', () => net.send({ type: 'start_race' }));

  el.roomLapsInput.addEventListener('change', () => {
    net.send({ type: 'update_settings', laps: Number(el.roomLapsInput.value) || 2 });
  });

  el.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const txt = el.chatInput.value.trim();
    if (!txt) return;
    net.send({ type: 'chat', text: txt });
    el.chatInput.value = '';
  });

  el.muteBtn.addEventListener('click', () => {
    const muted = sound.toggleMute();
    el.muteBtn.textContent = muted ? 'Звук: выкл' : 'Звук: вкл';
  });
  el.resetCarBtn.addEventListener('click', () => net.send({ type: 'reset_car' }));
  el.exitRaceBtn.addEventListener('click', () => net.send({ type: 'leave_room' }));

  el.rematchBtn.addEventListener('click', () => net.send({ type: 'start_race' }));
  el.backToRoomBtn.addEventListener('click', () => net.send({ type: 'return_to_lobby' }));
  el.finishLeaveBtn.addEventListener('click', () => net.send({ type: 'leave_room' }));

  // Периодическое обновление списка комнат на главном экране
  setInterval(() => {
    if (state.screen === 'browser' && net.connected) {
      net.send({ type: 'list_rooms' });
    }
  }, 5000);

  // Старт
  updateBrowserTrackPreview();
  loadRooms();
  net.connect();
})();
