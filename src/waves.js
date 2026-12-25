// Directeur des 5 vagues de Saint-Val (JS pur, sans Three.js)

import { RULES, WAVES } from './config.js';

export class WaveDirector {
  constructor() {
    this.reset();
  }

  reset() {
    this.currentWaveIndex = 0; // 0..4 (vague 1..5)
    this.waveTime = 0;
    this.inLull = false;
    this.lullTimer = 0;
    this.firedEventIndices = new Set();
    this.allWavesCleared = false;
  }

  get currentWave() {
    return WAVES[Math.min(this.currentWaveIndex, WAVES.length - 1)];
  }

  get waveNumber() {
    return Math.min(this.currentWaveIndex + 1, WAVES.length);
  }

  get totalWaves() {
    return WAVES.length;
  }

  getPendingEventCount() {
    if (this.inLull || this.allWavesCleared) return 0;
    const wave = this.currentWave;
    return wave.events.length - this.firedEventIndices.size;
  }

  getNextWaveIntel() {
    const idx = this.inLull ? Math.min(this.currentWaveIndex + 1, WAVES.length - 1) : this.currentWaveIndex;
    return WAVES[idx];
  }

  /**
   * Avance le chronomètre de vague et déclenche les spawns dus.
   * Retourne { spawns, radioMessages, waveCleared, waveStarted, victory }.
   */
  update(dt, activeHostilesCount) {
    const spawns = [];
    const radioMessages = [];
    let waveCleared = false;
    let waveStarted = null;
    let victory = false;

    if (this.allWavesCleared) {
      return { spawns, radioMessages, waveCleared, waveStarted, victory };
    }

    // Accalmie inter-vague
    if (this.inLull) {
      this.lullTimer -= dt;
      if (this.lullTimer <= 0) {
        this.inLull = false;
        this.currentWaveIndex += 1;
        this.waveTime = 0;
        this.firedEventIndices.clear();
        waveStarted = this.currentWave;
        radioMessages.push(this.currentWave.radioStart);
      }
      return { spawns, radioMessages, waveCleared, waveStarted, victory };
    }

    // Vague active
    const wave = this.currentWave;
    if (this.waveTime === 0 && this.firedEventIndices.size === 0) {
      waveStarted = wave;
      radioMessages.push(wave.radioStart);
    }
    this.waveTime += dt;

    for (let i = 0; i < wave.events.length; i++) {
      if (this.firedEventIndices.has(i)) continue;
      const ev = wave.events[i];
      if (this.waveTime >= ev.t) {
        this.firedEventIndices.add(i);
        spawns.push(ev);
        if (ev.radio) radioMessages.push(ev.radio);
      }
    }

    // Vérification de fin de vague
    const pending = wave.events.length - this.firedEventIndices.size;
    if (pending === 0 && activeHostilesCount === 0 && this.waveTime > 2.5) {
      waveCleared = true;
      if (this.currentWaveIndex >= WAVES.length - 1) {
        this.allWavesCleared = true;
        victory = true;
        radioMessages.push('Toutes les vagues sont repoussées ! Saint-Val tient bon.');
      } else {
        this.inLull = true;
        this.lullTimer = RULES.betweenWaveLullSeconds;
        radioMessages.push(
          `Vague ${this.waveNumber} contenue (+${wave.bonusCredits} CR). Courte accalmie avant la vague ${this.waveNumber + 1}.`
        );
      }
    }

    return { spawns, radioMessages, waveCleared, waveStarted, victory };
  }
}
