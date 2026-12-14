/**
 * Менеджер ввода: клавиатура (WASD / Стрелки / Shift / Space / R) и сенсорные кнопки.
 */
class InputManager {
  constructor({ onChange, onReset }) {
    this.onChange = onChange;
    this.onReset = onReset;
    this.enabled = false;
    this.state = {
      up: false,
      down: false,
      left: false,
      right: false,
      boost: false,
      drift: false
    };

    this.keyMap = {
      KeyW: 'up',
      ArrowUp: 'up',
      KeyS: 'down',
      ArrowDown: 'down',
      KeyA: 'left',
      ArrowLeft: 'left',
      KeyD: 'right',
      ArrowRight: 'right',
      ShiftLeft: 'boost',
      ShiftRight: 'boost',
      Space: 'drift'
    };

    this.bindEvents();
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) {
      this.clearAll();
    }
  }

  clearAll() {
    let changed = false;
    for (const k of Object.keys(this.state)) {
      if (this.state[k]) {
        this.state[k] = false;
        changed = true;
      }
    }
    if (changed && this.onChange) {
      this.onChange({ ...this.state });
    }
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

      if (e.code === 'KeyR') {
        e.preventDefault();
        if (this.onReset) this.onReset();
        return;
      }

      const action = this.keyMap[e.code];
      if (!action) return;
      e.preventDefault();

      if (!this.state[action]) {
        this.state[action] = true;
        if (this.onChange) this.onChange({ ...this.state });
      }
    });

    window.addEventListener('keyup', (e) => {
      const action = this.keyMap[e.code];
      if (!action) return;
      if (this.state[action]) {
        this.state[action] = false;
        if (this.onChange) this.onChange({ ...this.state });
      }
    });

    window.addEventListener('blur', () => this.clearAll());

    // Сенсорные кнопки для мобильных экранов
    const touchBtns = document.querySelectorAll('#touchControls button[data-key]');
    touchBtns.forEach((btn) => {
      const action = btn.dataset.key;
      const press = (ev) => {
        ev.preventDefault();
        if (!this.enabled) return;
        if (!this.state[action]) {
          this.state[action] = true;
          if (this.onChange) this.onChange({ ...this.state });
        }
      };
      const release = (ev) => {
        ev.preventDefault();
        if (this.state[action]) {
          this.state[action] = false;
          if (this.onChange) this.onChange({ ...this.state });
        }
      };
      btn.addEventListener('touchstart', press, { passive: false });
      btn.addEventListener('touchend', release, { passive: false });
      btn.addEventListener('touchcancel', release, { passive: false });
      btn.addEventListener('mousedown', press);
      btn.addEventListener('mouseup', release);
      btn.addEventListener('mouseleave', release);
    });
  }
}

window.InputManager = InputManager;
