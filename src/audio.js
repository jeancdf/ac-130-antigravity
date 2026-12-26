// Synthétiseur audio militaire Web Audio API — bruits multicouches + écho de vallée + alerte RWR SAM

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.droneGain = null;
    this.noiseBuffer = null;
    this.convolver = null;
    this.initialized = false;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.initialized = true;
    const sr = this.ctx.sampleRate;

    // Buffer de bruit blanc (2.2 s)
    const len = Math.floor(sr * 2.2);
    this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Réverbération d'écho de vallée (impulsion synthétisée)
    const irLen = Math.floor(sr * 1.35);
    const irBuf = this.ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.4) * 0.42;
      }
    }
    this.convolver = this.ctx.createConvolver();
    this.convolver.buffer = irBuf;
    const revGain = this.ctx.createGain();
    revGain.gain.value = 0.28;
    this.convolver.connect(revGain);
    revGain.connect(this.ctx.destination);

    // Bourdonnement lourd quadrimoteur turboprop en cabine
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    this.droneGain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.value = 48;
    osc2.type = 'triangle';
    osc2.frequency.value = 96.5;
    filter.type = 'lowpass';
    filter.frequency.value = 115;
    this.droneGain.gain.value = this.muted ? 0 : 0.036;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(this.droneGain);
    this.droneGain.connect(this.ctx.destination);
    osc1.start();
    osc2.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.droneGain && this.ctx) {
      this.droneGain.gain.setTargetAtTime(muted ? 0 : 0.036, this.ctx.currentTime, 0.12);
    }
  }

  setInFlight(inFlight) {
    if (!this.droneGain || !this.ctx) return;
    this.droneGain.gain.setTargetAtTime(this.muted || !inFlight ? 0 : 0.036, this.ctx.currentTime, 0.25);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _noise(duration, cutoff, gainVal, delay = 0, reverb = false) {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(45, cutoff * 0.22), now + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    if (reverb && this.convolver) g.connect(this.convolver);
    src.start(now);
    src.stop(now + duration + 0.08);
  }

  _tone(f0, f1, dur, type, gainVal, delay = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  playShot(weaponKey) {
    if (!this.ctx || this.muted) return;
    if (weaponKey === 'cannon25') {
      this._tone(138, 42, 0.065, 'square', 0.055);
      this._noise(0.055, 1100, 0.065);
    } else if (weaponKey === 'cannon40') {
      this._tone(118, 32, 0.24, 'sawtooth', 0.14);
      this._noise(0.22, 620, 0.14, 0, true);
    } else if (weaponKey === 'cannon105') {
      this._tone(96, 22, 0.58, 'triangle', 0.28);
      this._noise(0.55, 380, 0.24, 0, true);
      // Rechargement culasse métallique
      this._tone(680, 220, 0.08, 'square', 0.045, 0.42);
      this._tone(340, 140, 0.09, 'sawtooth', 0.04, 0.56);
    }
  }

  playImpact(weaponKey, distMeters = 550) {
    if (!this.ctx || this.muted) return;
    const atten = Math.max(0.32, Math.min(1.0, 480 / Math.max(180, distMeters)));
    if (weaponKey === 'cannon105') {
      this._noise(1.15, 340, 0.22 * atten, 0, true);
      this._tone(68, 18, 0.72, 'sine', 0.20 * atten);
    } else if (weaponKey === 'cannon40') {
      this._noise(0.45, 560, 0.12 * atten, 0, true);
    } else {
      this._noise(0.09, 1300, 0.032 * atten);
    }
  }

  playHitmarker(killed = false) {
    if (!this.ctx || this.muted) return;
    this._tone(killed ? 1850 : 1280, killed ? 980 : 880, 0.035, 'triangle', killed ? 0.065 : 0.038);
  }

  playSamWarning(launched = false) {
    if (!this.ctx || this.muted) return;
    if (launched) {
      this._tone(1680, 1220, 0.09, 'sawtooth', 0.085);
      this._tone(1680, 1220, 0.09, 'sawtooth', 0.085, 0.12);
    } else {
      this._tone(980, 920, 0.06, 'sine', 0.05);
    }
  }

  playFlares() {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < 4; i++) {
      this._noise(0.18, 2200, 0.07, i * 0.08);
      this._tone(420, 180, 0.09, 'triangle', 0.05, i * 0.08);
    }
  }

  playRadioBeep() {
    if (!this.ctx || this.muted) return;
    this._tone(1320, 1280, 0.045, 'sine', 0.04);
    this._tone(1580, 1520, 0.04, 'sine', 0.03, 0.06);
  }

  playOpticsClick() {
    if (!this.ctx || this.muted) return;
    this._tone(860, 440, 0.035, 'square', 0.03);
  }

  playFriendlyFireWarning() {
    if (!this.ctx || this.muted) return;
    this._tone(420, 300, 0.15, 'sawtooth', 0.11);
    this._tone(310, 220, 0.18, 'sawtooth', 0.10, 0.17);
  }

  playDropFlare() {
    if (!this.ctx || this.muted) return;
    this._noise(0.55, 1900, 0.08, 0, true);
    this._tone(520, 860, 0.22, 'sine', 0.05);
  }
}
