// Overlay HUD tactique HiDPI (réticule spécifique par canon, IFF alliés,
// indicateur de temps de vol, avertissement OBSTACLE, alerte tir ami et marqueurs hors écran).

import * as THREE from '../vendor/three.module.min.js';
import { RULES, SAFE_ZONE, WEAPON_ORDER, WEAPONS } from './config.js';
import { getTerrainHeight } from './terrain.js';

export class HudRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.friendlyFlashTimer = 0;
    this.resize();
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  triggerFriendlyFireFlash() {
    this.friendlyFlashTimer = 0.85;
  }

  _project(x, y, z, camera) {
    const v = new THREE.Vector3(x, y, z);
    v.project(camera);
    const inFront = v.z >= -1 && v.z <= 1;
    return {
      sx: (v.x * 0.5 + 0.5) * this.width,
      sy: (-v.y * 0.5 + 0.5) * this.height,
      nx: v.x,
      ny: v.y,
      inFront,
    };
  }

  drawCanvasOverlay(dt, state) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (state.phase !== 'playing') {
      ctx.restore();
      return;
    }

    const optics = state.opticsMode;
    const ink =
      optics === 'BHOT'
        ? 'rgba(18, 22, 24, 0.88)'
        : optics === 'WHOT'
          ? 'rgba(240, 246, 242, 0.88)'
          : 'rgba(110, 245, 188, 0.88)';
    const inkDim =
      optics === 'BHOT'
        ? 'rgba(18, 22, 24, 0.36)'
        : optics === 'WHOT'
          ? 'rgba(240, 246, 242, 0.32)'
          : 'rgba(110, 245, 188, 0.28)';

    // 1. Cadre optique d'angle subtil
    const pad = 28;
    const arm = 26;
    ctx.strokeStyle = inkDim;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, pad + arm); ctx.lineTo(pad, pad); ctx.lineTo(pad + arm, pad);
    ctx.moveTo(w - pad - arm, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + arm);
    ctx.moveTo(pad, h - pad - arm); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + arm, h - pad);
    ctx.moveTo(w - pad - arm, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - arm);
    ctx.stroke();

    // 2. Losanges IFF alliés & marqueur Zone Sûre
    const camera = state.camera;
    const szPos = this._project(SAFE_ZONE.x, getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z) + 4, SAFE_ZONE.z, camera);
    if (szPos.inFront && szPos.sx > 20 && szPos.sx < w - 20 && szPos.sy > 20 && szPos.sy < h - 20) {
      ctx.strokeStyle = optics === 'BHOT' ? '#0f5c41' : '#58ffbc';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(szPos.sx, szPos.sy, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '600 10px ui-monospace, Consolas, monospace';
      ctx.fillStyle = optics === 'BHOT' ? '#0f5c41' : '#7affc9';
      ctx.fillText('ZONE SÛRE', szPos.sx + 14, szPos.sy + 3);
    }

    for (const u of state.units) {
      if (!u.alive || u.evacuated) continue;
      if (u.faction === 'ally') {
        const p = this._project(u.x, u.y + 3.4, u.z, camera);
        if (!p.inFront || p.sx < 0 || p.sx > w || p.sy < 0 || p.sy > h) continue;
        ctx.strokeStyle = u.type === 'paratrooper' ? '#4ef09c' : '#69b8ff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy - 5);
        ctx.lineTo(p.sx + 5, p.sy);
        ctx.lineTo(p.sx, p.sy + 5);
        ctx.lineTo(p.sx - 5, p.sy);
        ctx.closePath();
        ctx.stroke();
      } else if (u.type === 'rebel_tank' || u.type === 'mutant' || u.type === 'rebel_heli') {
        const p = this._project(u.x, u.y + 4, u.z, camera);
        // Marqueur bord d'écran pour menace lourde hors champ
        if (!p.inFront || p.sx < 24 || p.sx > w - 24 || p.sy < 24 || p.sy > h - 24) {
          let ex = p.sx - w * 0.5;
          let ey = p.sy - h * 0.5;
          if (!p.inFront) { ex = -ex; ey = -ey; }
          const len = Math.max(1, Math.hypot(ex, ey));
          const cx = w * 0.5 + (ex / len) * Math.min(w * 0.44, h * 0.44);
          const cy = h * 0.5 + (ey / len) * Math.min(w * 0.42, h * 0.42);
          ctx.fillStyle = u.type === 'mutant' ? '#ff2d66' : '#ff8c38';
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Réticule de tir ou de largage suivant le curseur souris
    const mx = state.mouseX;
    const my = state.mouseY;

    if (state.dropMode) {
      ctx.strokeStyle = '#4ef09c';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(mx, my, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(mx - 10, my); ctx.lineTo(mx + 10, my);
      ctx.moveTo(mx, my - 10); ctx.lineTo(mx, my + 10);
      ctx.stroke();
      ctx.font = '700 11px ui-monospace, Consolas, monospace';
      ctx.fillStyle = '#4ef09c';
      ctx.textAlign = 'center';
      ctx.fillText('CLIC GAUCHE : LARGUER ESCOUADE | ÉCHAP : ANNULER', mx, my + 50);
      ctx.textAlign = 'left';
    } else {
      const wId = state.activeWeapon;
      const wState = state.weapons[wId];
      const spec = WEAPONS[wId];
      const isEmpty = wState.ammo <= 0;
      const isObstructed = state.aimSolution?.obstructed;
      const retColor = isEmpty
        ? '#ff5555'
        : isObstructed
          ? '#ff9d42'
          : ink;

      ctx.strokeStyle = retColor;
      ctx.fillStyle = retColor;
      ctx.lineWidth = 1.6;

      if (wId === 'cannon25') {
        const gap = 8;
        const len = 18;
        ctx.beginPath();
        ctx.moveTo(mx - gap - len, my); ctx.lineTo(mx - gap, my);
        ctx.moveTo(mx + gap, my); ctx.lineTo(mx + gap + len, my);
        ctx.moveTo(mx, my - gap - len); ctx.lineTo(mx, my - gap);
        ctx.moveTo(mx, my + gap); ctx.lineTo(mx, my + gap + len);
        ctx.stroke();
        // Arc de chauffe du canon 25 mm
        const heat = wState.heat || 0;
        if (heat > 0.02) {
          ctx.strokeStyle = wState.overheated ? '#ff4444' : heat > 0.7 ? '#ffaa38' : retColor;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(mx, my, 24, -Math.PI * 0.5, -Math.PI * 0.5 + heat * Math.PI * 2);
          ctx.stroke();
        }
      } else if (wId === 'cannon40') {
        const r = 24;
        ctx.beginPath();
        ctx.moveTo(mx - r, my - 10); ctx.lineTo(mx - r, my - r); ctx.lineTo(mx - 10, my - r);
        ctx.moveTo(mx + 10, my - r); ctx.lineTo(mx + r, my - r); ctx.lineTo(mx + r, my - 10);
        ctx.moveTo(mx - r, my + 10); ctx.lineTo(mx - r, my + r); ctx.lineTo(mx - 10, my + r);
        ctx.moveTo(mx + 10, my + r); ctx.lineTo(mx + r, my + r); ctx.lineTo(mx + r, my + 10);
        ctx.stroke();
        // Point central
        ctx.beginPath();
        ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
        ctx.fill();
        // Indicateur chargeur / rechargement
        if (wState.reloading) {
          const p = 1 - wState.reloadTimer / wState.reloadTotal;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(mx, my, 32, -Math.PI * 0.5, -Math.PI * 0.5 + p * Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // 105 mm : grand cadre d'artillerie
        const r = 34;
        ctx.strokeRect(mx - r, my - r, r * 2, r * 2);
        ctx.beginPath();
        ctx.moveTo(mx - r - 12, my); ctx.lineTo(mx - 10, my);
        ctx.moveTo(mx + 10, my); ctx.lineTo(mx + r + 12, my);
        ctx.moveTo(mx, my - r - 12); ctx.lineTo(mx, my - 10);
        ctx.moveTo(mx, my + 10); ctx.lineTo(mx, my + r + 12);
        ctx.stroke();
        if (wState.reloading) {
          const p = 1 - wState.reloadTimer / wState.reloadTotal;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(mx, my, 42, -Math.PI * 0.5, -Math.PI * 0.5 + p * Math.PI * 2);
          ctx.stroke();
        }
      }

      // Données balistiques près du réticule
      ctx.font = '600 11px ui-monospace, Consolas, monospace';
      if (state.aimSolution) {
        ctx.fillText(`TdV ${state.aimSolution.tof.toFixed(2)}s`, mx + 38, my - 6);
        ctx.fillText(`${Math.round(state.aimSolution.slantDist)}m`, mx + 38, my + 9);
        if (isObstructed) {
          ctx.fillStyle = '#ff6b4a';
          ctx.fillText('OBSTACLE', mx + 38, my + 24);
        }
      }
      if (isEmpty) {
        ctx.fillStyle = '#ff5555';
        ctx.textAlign = 'center';
        ctx.fillText('MUNITIONS ÉPUISÉES — [B] BASE', mx, my - 42);
        ctx.textAlign = 'left';
      } else if (wState.overheated) {
        ctx.fillStyle = '#ff5555';
        ctx.textAlign = 'center';
        ctx.fillText('SURCHAUFFE', mx, my - 34);
        ctx.textAlign = 'left';
      } else if (spec.magSize > 1 && wState.reloading) {
        ctx.textAlign = 'center';
        ctx.fillText('RECHARGEMENT…', mx, my - 38);
        ctx.textAlign = 'left';
      }
    }

    // 4. Flash de bordure rouge en cas de tir ami
    if (this.friendlyFlashTimer > 0) {
      this.friendlyFlashTimer = Math.max(0, this.friendlyFlashTimer - dt);
      const alpha = Math.min(0.65, this.friendlyFlashTimer * 0.8);
      ctx.strokeStyle = `rgba(255, 50, 50, ${alpha})`;
      ctx.lineWidth = 14;
      ctx.strokeRect(0, 0, w, h);
      ctx.fillStyle = `rgba(255, 80, 80, ${Math.min(1, this.friendlyFlashTimer * 1.4)})`;
      ctx.font = '700 16px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('⚠ ATTENTION — TIR AMI !', w * 0.5, 92);
      ctx.textAlign = 'left';
    }

    ctx.restore();
  }

  updateDomHud(state, dom) {
    dom.waveLabel.textContent = state.inLull
      ? `ACCALMIE → V${Math.min(5, state.waveNumber + 1)}`
      : `VAGUE ${state.waveNumber} / ${state.totalWaves}`;
    dom.hostileCount.textContent = String(state.counts.hostiles);
    dom.safeZoneText.textContent = `${Math.round(state.safeZoneIntegrity)}%`;
    dom.safeZoneBar.style.width = `${Math.max(0, Math.min(100, state.safeZoneIntegrity))}%`;
    dom.safeZoneBar.classList.toggle('danger', state.safeZoneIntegrity < 35);

    dom.civEvac.textContent = String(state.civiliansEvacuated);
    dom.civLost.textContent = `${state.civiliansLost}/${RULES.maxCivilianDeaths}`;
    dom.scoreText.textContent = String(state.score);

    dom.opticsText.textContent = state.opticsMode;
    dom.zoomText.textContent = state.zoomLabel;
    dom.altText.textContent = `${Math.round(state.altitude)}m`;
    dom.radText.textContent = `${Math.round(state.radius)}m`;

    const mm = Math.floor(state.fuelRemaining / 60);
    const ss = String(Math.floor(state.fuelRemaining % 60)).padStart(2, '0');
    dom.fuelText.textContent = `${mm}:${ss}`;
    const fuelPct = (state.fuelRemaining / RULES.fuelMaxSeconds) * 100;
    dom.fuelBar.style.width = `${Math.max(0, fuelPct)}%`;
    dom.fuelBar.classList.toggle('danger', state.fuelRemaining < 45);

    dom.creditText.textContent = `${Math.floor(state.sortieCredit)} CR (+${state.creditRate.toFixed(1)}/s)`;
    dom.dropText.textContent = `${state.dropsAvailable}`;
    dom.dropBtn.classList.toggle('active', state.dropMode);
    dom.rtbBtn.classList.toggle('pulse', state.rtbReminderDue);

    // Slots des 3 canons
    for (const wId of WEAPON_ORDER) {
      const el = dom.weaponSlots[wId];
      const ws = state.weapons[wId];
      const spec = WEAPONS[wId];
      el.classList.toggle('active', state.activeWeapon === wId);
      el.classList.toggle('empty', ws.ammo <= 0);
      const countEl = el.querySelector('.ammo-count');
      if (spec.magSize > 1) {
        countEl.textContent = `${ws.mag}/${ws.ammo}`;
      } else {
        countEl.textContent = `${ws.ammo}`;
      }
      const statusEl = el.querySelector('.ammo-status');
      if (ws.ammo <= 0) statusEl.textContent = 'VIDE';
      else if (ws.overheated) statusEl.textContent = 'CHAUD';
      else if (ws.reloading) statusEl.textContent = 'RECH.';
      else statusEl.textContent = '';
    }
  }
}
