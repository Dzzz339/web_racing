/**
 * Клиент WebSocket-протокола с измерением RTT (пинга) и автопереподключением.
 */
class NetworkClient {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.pingMs = null;
    this.pingInterval = null;
    this.reconnectTimer = null;
  }

  on(event, fn) {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, []);
    }
    this.handlers.get(event).push(fn);
  }

  emit(event, payload) {
    const list = this.handlers.get(event);
    if (!list) return;
    for (const fn of list) fn(payload);
  }

  connect() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    this.ws = new WebSocket(url);

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.emit('status', { connected: true });
      this.startPingLoop();
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(Date.now() - msg.clientTime));
        this.emit('ping', this.pingMs);
        return;
      }

      this.emit(msg.type, msg);
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.stopPingLoop();
      this.emit('status', { connected: false });
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), 2000);
    });

    this.ws.addEventListener('error', () => {
      // Обрабатывается в close
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  startPingLoop() {
    this.stopPingLoop();
    const doPing = () => this.send({ type: 'ping', clientTime: Date.now() });
    doPing();
    this.pingInterval = setInterval(doPing, 2000);
  }

  stopPingLoop() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }
}

window.NetworkClient = NetworkClient;
