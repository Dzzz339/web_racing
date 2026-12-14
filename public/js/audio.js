/**
 * Процедурный звуковой движок на Web Audio API (без внешних аудиофайлов).
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopEngine();
    }
    return this.muted;
  }

  playTone(freq, duration, type = 'sine', volume = 0.12) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  }

  playCountdown(step) {
    if (step > 0) {
      this.playTone(440, 0.18, 'triangle', 0.14);
    } else {
      this.playTone(880, 0.36, 'triangle', 0.18);
    }
  }

  playBoost() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.28);
  }

  playLap() {
    this.playTone(587, 0.12, 'sine', 0.12);
    setTimeout(() => this.playTone(880, 0.2, 'sine', 0.12), 110);
  }

  playFinish() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.24, 'triangle', 0.14), idx * 100);
    });
  }

  updateEngine(speedRatio, boosting) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.engineOsc) {
      this.engineOsc = ctx.createOscillator();
      this.engineGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      this.engineOsc.type = 'sawtooth';
      this.engineGain.gain.value = 0.025;
      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(ctx.destination);
      this.engineOsc.start();
    }

    const baseFreq = 58 + Math.min(1.4, speedRatio) * 145 + (boosting ? 45 : 0);
    const vol = 0.018 + Math.min(1, speedRatio) * 0.03;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.05);
  }

  stopEngine() {
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
        this.engineOsc.disconnect();
      } catch {}
      this.engineOsc = null;
      this.engineGain = null;
    }
  }
}

window.SoundEngine = SoundEngine;
