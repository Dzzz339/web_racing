/**
 * Обработчик WebSocket-подключений (express-ws + Map подключённых клиентов — см. Лекцию 4).
 */
function setupWebSocket(app, roomManager) {
  const clients = new Map(); // playerId -> { ws, roomId, name }
  let nextClientId = 1;

  function sendJson(ws, data) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(data));
    }
  }

  app.ws('/ws', (ws, req) => {
    const playerId = `p_${nextClientId++}`;
    clients.set(playerId, { ws, roomId: null, name: 'Гонщик' });

    sendJson(ws, {
      type: 'welcome',
      playerId,
      rooms: roomManager.listRooms()
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return sendJson(ws, { type: 'error', message: 'Некорректный JSON-пакет' });
      }

      const client = clients.get(playerId);
      if (!client) return;

      switch (msg.type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
          break;
        }

        case 'list_rooms': {
          sendJson(ws, { type: 'rooms_list', rooms: roomManager.listRooms() });
          break;
        }

        case 'join_room': {
          // Если уже в другой комнате — выходим из неё
          if (client.roomId) {
            const oldRoom = roomManager.getRoom(client.roomId);
            if (oldRoom) oldRoom.removePlayer(playerId);
            client.roomId = null;
          }

          const room = roomManager.getRoom(msg.roomId);
          if (!room) {
            return sendJson(ws, { type: 'error', message: 'Комната не найдена' });
          }

          const res = room.addPlayer(playerId, msg.name, msg.color, ws);
          if (!res.ok) {
            return sendJson(ws, { type: 'error', message: res.error });
          }

          client.roomId = room.id;
          client.name = res.car.name;
          sendJson(ws, { type: 'joined_room', roomId: room.id, playerId });
          break;
        }

        case 'leave_room': {
          if (client.roomId) {
            const room = roomManager.getRoom(client.roomId);
            if (room) room.removePlayer(playerId);
            client.roomId = null;
          }
          sendJson(ws, { type: 'left_room', rooms: roomManager.listRooms() });
          break;
        }

        case 'toggle_ready': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.toggleReady(playerId);
          break;
        }

        case 'set_color': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.setPlayerColor(playerId, msg.color);
          break;
        }

        case 'update_settings': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.updateSettings(playerId, msg);
          break;
        }

        case 'add_bot': {
          const room = roomManager.getRoom(client.roomId);
          if (room) {
            const res = room.addBot(playerId);
            if (!res.ok) sendJson(ws, { type: 'error', message: res.error });
          }
          break;
        }

        case 'remove_bot': {
          const room = roomManager.getRoom(client.roomId);
          if (room) {
            const res = room.removeBot(playerId);
            if (!res.ok) sendJson(ws, { type: 'error', message: res.error });
          }
          break;
        }

        case 'start_race': {
          const room = roomManager.getRoom(client.roomId);
          if (room) {
            const res = room.startRace(playerId);
            if (!res.ok) sendJson(ws, { type: 'error', message: res.error });
          }
          break;
        }

        case 'return_to_lobby': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.returnToLobby(playerId);
          break;
        }

        case 'input': {
          const room = roomManager.getRoom(client.roomId);
          if (room && msg.input) {
            room.setPlayerInput(playerId, msg.input);
          }
          break;
        }

        case 'reset_car': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.resetPlayerCar(playerId);
          break;
        }

        case 'chat': {
          const room = roomManager.getRoom(client.roomId);
          if (room) room.addChatMessage(playerId, msg.text);
          break;
        }

        default:
          sendJson(ws, { type: 'error', message: `Неизвестный тип сообщения: ${msg.type}` });
      }
    });

    ws.on('error', (err) => {
      console.error(`[WS ${playerId}] Ошибка:`, err.message);
    });

    ws.on('close', () => {
      const client = clients.get(playerId);
      if (client && client.roomId) {
        const room = roomManager.getRoom(client.roomId);
        if (room) room.removePlayer(playerId);
      }
      clients.delete(playerId);
    });
  });

  return clients;
}

module.exports = { setupWebSocket };
