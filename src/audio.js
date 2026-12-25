// Synthétiseur audio Web Audio API (aucun fichier audio externe requis)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.droneGain = null;
    this.noiseBuffer = null;
    this.initialized = false;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.initialized = true;

    // Buffer de bruit blanc pour détonations et fumées
    const sr = this.ctx.sampleRate;
    const len = sr * 1.6;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Bourdonnement turbopropulseur continu discret en cabine
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    this.droneGain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.value = 54;
    osc2.type = 'triangle';
    osc2.frequency.value = 108;

    filter.type = 'lowpass';
    filter.frequency.value = 140;

    this.droneGain.gain.value = this.muted ? 0 : 0.032;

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
      this.droneGain.gain.setTargetAtTime(muted ? 0 : 0.032, this.ctx.currentTime, 0.12);
    }
  }

  setInFlight(inFlight) {
    if (!this.droneGain || !this.ctx) return;
    const target = this.muted || !inFlight ? 0 : 0.032;
    this.droneGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _noiseBurst(duration, cutoff, gainVal, startDelay = 0) {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + startDelay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, cutoff * 0.2), now + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  _tone(freqStart, freqEnd, duration, type, gainVal, startDelay = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + startDelay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  playShot(weaponKey) {
    if (!this.ctx || this.muted) return;
    if (weaponKey === 'cannon25') {
      this._tone(160, 48, 0.07, 'square', 0.06);
      this._noiseBurst(0.06, 1200, 0.07);
    } else if (weaponKey === 'cannon40') {
      this._tone(135, 36, 0.22, 'sawtooth', 0.14);
      this._noiseBurst(0.2, 680, 0.14);
    } else if (weaponKey === 'cannon105') {
      this._tone(110, 26, 0.55, 'triangle', 0.26);
      this._noiseBurst(0.48, 420, 0.22);
      // Claquement métallique de culasse
      this._tone(620, 210, 0.09, 'square', 0.05, 0.35);
    }
  }

  playImpact(weaponKey) {
    if (!this.ctx || this.muted) return;
    if (weaponKey === 'cannon105') {
      this._noiseBurst(0.95, 360, 0.19);
      this._tone(78, 22, 0.65, 'sine', 0.18);
    } else if (weaponKey === 'cannon40') {
      this._noiseBurst(0.42, 620, 0.11);
    } else {
      this._noiseBurst(0.11, 1400, 0.04);
    }
  }

  playRadioBeep() {
    if (!this.ctx || this.muted) return;
    this._tone(1320, 1260, 0.05, 'sine', 0.045);
    this._tone(1560, 1480, 0.04, 'sine', 0.035, 0.065);
  }

  playOpticsClick() {
    if (!this.ctx || this.muted) return;
    this._tone(900, 420, 0.04, 'square', 0.035);
  }

  playFriendlyFireWarning() {
    if (!this.ctx || this.muted) return;
    this._tone(420, 310, 0.16, 'sawtooth', 0.11);
    this._tone(310, 240, 0.18, 'sawtooth', 0.1, 0.18);
  }

  playDropFlare() {
    if (!this.ctx || this.muted) return;
    this._noiseBurst(0.55, 1800, 0.08);
    this._tone(520, 880, 0.25, 'sine', 0.05);
  }
}
