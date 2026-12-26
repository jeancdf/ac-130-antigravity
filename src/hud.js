// Symbologie capteur EO/IR militaire (style AC-130 réel)
// Traits blancs cernés de noir (inversés automatiquement en BHOT), ruban de cap,
// coordonnées GPS Saint-Val, horloge REC, obus en vol avec ETA, hitmarker, alertes SAM rouges.

import * as THREE from '../vendor/three.module.min.js';
import { RULES, SAFE_ZONE, WEAPON_ORDER, WEAPONS } from './config.js';
import { getTerrainHeight } from './terrain.js';

const NIGHT = { ink: '#ffffff', dim: 'rgba(255,255,255,0.46)', edge: 'rgba(0,0,0,0.78)' };
const DAY = { ink: '#0f1214', dim: 'rgba(15,18,20,0.48)', edge: 'rgba(255,255,255,0.78)' };
const RED = '#ff3b2f';

export const euros = (n) => `${Math.round(n).toLocaleString('fr-FR')} €`;

function fmtClock(elapsed) {
  const s = 2 * 3600 + 14 * 60 + 36 + Math.floor(elapsed);
  return [s / 3600, (s / 60) % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
}

function fmtGeo(x, z) {
  const lat = 48.1815 - z / 111320;
  const lon = 1.3865 + x / (111320 * Math.cos((48.1815 * Math.PI) / 180));
  const f = (v, pos, neg) => {
    const a = Math.abs(v);
    const deg = Math.floor(a);
    const m = Math.floor((a - deg) * 60);
    const sec = Math.floor(((a - deg) * 60 - m) * 60);
    return `${String(deg).padStart(2, '0')}°${String(m).padStart(2, '0')}′${String(sec).padStart(2, '0')}″${v >= 0 ? pos : neg}`;
  };
  return `${f(lat, 'N', 'S')}  ${f(lon, 'E', 'O')}`;
}

export class HudRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.friendlyFlash = 0;
    this.hitAlpha = 0;
    this.killAlpha = 0;
    this.cashPop = 0;
    this.cashPopAge = 9;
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
    this.friendlyFlash = 0.9;
  }

  triggerHitmarker(killed = false) {
    this.hitAlpha = 1.0;
    if (killed) this.killAlpha = 1.0;
  }

  triggerCash(amount) {
    this.cashPop = this.cashPopAge < 1.5 ? this.cashPop + amount : amount;
    this.cashPopAge = 0;
  }

  _project(x, y, z, camera) {
    const v = new THREE.Vector3(x, y, z);
    v.project(camera);
    return {
      sx: (v.x * 0.5 + 0.5) * this.width,
      sy: (-v.y * 0.5 + 0.5) * this.height,
      inFront: v.z >= -1 && v.z <= 1,
    };
  }

  _strokePath(color, width) {
    const c = this.ctx;
    c.strokeStyle = color === RED ? NIGHT.edge : this.skin.edge;
    c.lineWidth = width + 2;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }

  _drawText(text, x, y, color, align = 'left', size = 11) {
    const c = this.ctx;
    c.font = `600 ${size}px ui-monospace, "Cascadia Code", Consolas, monospace`;
    c.textAlign = align;
    c.strokeStyle = color === RED ? NIGHT.edge : this.skin.edge;
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeText(text, x, y);
    c.fillStyle = color;
    c.fillText(text, x, y);
  }

  drawCanvasOverlay(dt, state) {
    const c = this.ctx;
    const w = this.width;
    const h = this.height;
    this.skin = state.opticsMode === 'BHOT' ? DAY : NIGHT;

    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    if (state.phase !== 'playing') { c.restore(); return; }

    this.hitAlpha = Math.max(0, this.hitAlpha - dt * 5.2);
    this.killAlpha = Math.max(0, this.killAlpha - dt * 3.0);
    this.cashPopAge += dt;

    const ink = this.skin.ink;
    const dim = this.skin.dim;

    // 1. Coins d'optique fins
    const pad = 26;
    const arm = 22;
    c.beginPath();
    c.moveTo(pad, pad + arm); c.lineTo(pad, pad); c.lineTo(pad + arm, pad);
    c.moveTo(w - pad - arm, pad); c.lineTo(w - pad, pad); c.lineTo(w - pad, pad + arm);
    c.moveTo(pad, h - pad - arm); c.lineTo(pad, h - pad); c.lineTo(pad + arm, h - pad);
    c.moveTo(w - pad - arm, h - pad); c.lineTo(w - pad, h - pad); c.lineTo(w - pad, h - pad - arm);
    this._strokePath(dim, 1.2);

    // 2. Ruban de cap (boussole capteur en haut centre, abaissé sur écran étroit)
    const cx = w * 0.5;
    const isNarrow = w < 1040;
    const tapeY = isNarrow ? 82 : 34;
    const recY = isNarrow ? 104 : 58;
    const tapeW = Math.min(280, w - 80);
    const hdg = state.sensorHeadingDeg || 0;
    c.beginPath();
    c.moveTo(cx - tapeW * 0.5, tapeY);
    c.lineTo(cx + tapeW * 0.5, tapeY);
    this._strokePath(dim, 1.0);

    for (let degOff = -45; degOff <= 45; degOff += 15) {
      const deg = (Math.round((hdg + degOff) / 15) * 15 + 360) % 360;
      const diff = ((deg - hdg + 540) % 360) - 180;
      const tx = cx + (diff / 45) * (tapeW * 0.5);
      if (tx < cx - tapeW * 0.5 || tx > cx + tapeW * 0.5) continue;
      c.beginPath(); c.moveTo(tx, tapeY - 6); c.lineTo(tx, tapeY);
      this._strokePath(ink, 1.1);
      const lbl = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'O' : String(deg).padStart(3, '0');
      this._drawText(lbl, tx, tapeY - 10, ink, 'center', 9);
    }
    // Index triangulaire cap courant
    c.beginPath();
    c.moveTo(cx, tapeY + 2); c.lineTo(cx - 4, tapeY + 8); c.lineTo(cx + 4, tapeY + 8); c.closePath();
    this._strokePath(ink, 1.1);

    // 3. Horloge REC & coordonnées GPS du point visé
    this._drawText(`● REC  ${fmtClock(state.missionTime)}`, 28, recY, ink, 'left', 10);
    if (state.aimPoint) {
      this._drawText(fmtGeo(state.aimPoint.x, state.aimPoint.z), w - 28, recY, ink, 'right', 10);
    }

    // 4. Repère sobre Zone Sûre + IFF alliés + chevrons menaces lourdes hors champ
    const camera = state.camera;
    const sz = this._project(SAFE_ZONE.x, getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z) + 5, SAFE_ZONE.z, camera);
    if (sz.inFront && sz.sx > 30 && sz.sx < w - 30 && sz.sy > 30 && sz.sy < h - 30) {
      c.beginPath(); c.arc(sz.sx, sz.sy, 9, 0, Math.PI * 2);
      this._strokePath(ink, 1.1);
      this._drawText(`ZONE SÛRE ${Math.round(state.safeZoneIntegrity)}%`, sz.sx + 13, sz.sy + 3, ink, 'left', 9);
    }

    for (const u of state.units) {
      if (!u.alive || u.evacuated) continue;
      if (u.faction === 'ally') {
        const p = this._project(u.x, u.y + 4.5, u.z, camera);
        if (!p.inFront || p.sx < 0 || p.sx > w || p.sy < 0 || p.sy > h) continue;
        c.beginPath();
        c.moveTo(p.sx, p.sy - 5); c.lineTo(p.sx + 5, p.sy);
        c.lineTo(p.sx, p.sy + 5); c.lineTo(p.sx - 5, p.sy);
        c.closePath();
        this._strokePath(ink, 1.0);
      } else if (u.type === 'rebel_tank' || u.type === 'rebel_sam' || u.type === 'rebel_heli') {
        const p = this._project(u.x, u.y + 4, u.z, camera);
        if (p.inFront && p.sx > 34 && p.sx < w - 34 && p.sy > 54 && p.sy < h - 64) {
          if (u.type === 'rebel_sam') {
            c.beginPath(); c.arc(p.sx, p.sy, 14, 0, Math.PI * 2);
            this._strokePath(RED, 1.4);
            this._drawText('SAM', p.sx, p.sy - 18, RED, 'center', 9);
          }
        } else {
          let ex = p.sx - w * 0.5;
          let ey = p.sy - h * 0.5;
          if (!p.inFront) { ex = -ex; ey = -ey; }
          const len = Math.max(1, Math.hypot(ex, ey));
          const cxEdge = w * 0.5 + (ex / len) * Math.min(w * 0.44, h * 0.42);
          const cyEdge = h * 0.5 + (ey / len) * Math.min(w * 0.42, h * 0.40);
          c.beginPath(); c.arc(cxEdge, cyEdge, 4, 0, Math.PI * 2);
          this._strokePath(u.type === 'rebel_sam' ? RED : ink, 1.3);
        }
      }
    }

    // 5. Repères ETA d'impact des obus actuellement en vol !
    for (const pr of state.flyingProjectiles) {
      if (!pr.state.targetPos || pr.weaponKey === 'cannon25') continue;
      const p = this._project(pr.state.targetPos.x, pr.state.targetPos.y + 1, pr.state.targetPos.z, camera);
      if (!p.inFront) continue;
      const rem = Math.max(0, pr.state.expectedTof - pr.state.age);
      const r = 6 + Math.min(18, rem * 6);
      c.beginPath(); c.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      this._strokePath(dim, 1.0);
      this._drawText(`${rem.toFixed(1).replace('.', ',')}s`, p.sx, p.sy + r + 10, dim, 'center', 9);
    }

    // 6. Réticule de tir (centré en mode Pointer Lock, ou sur le curseur)
    const rx = state.aimScreenX;
    const ry = state.aimScreenY;

    if (state.dropMode) {
      c.beginPath(); c.arc(rx, ry, 28, 0, Math.PI * 2);
      this._strokePath(ink, 1.6);
      c.beginPath(); c.moveTo(rx - 10, ry); c.lineTo(rx + 10, ry); c.moveTo(rx, ry - 10); c.lineTo(rx, ry + 10);
      this._strokePath(ink, 1.3);
      this._drawText('CLIC : LARGUER SECTION  ·  ÉCHAP : ANNULER', rx, ry + 46, ink, 'center', 10);
    } else {
      const wId = state.activeWeapon;
      const ws = state.weapons[wId];
      const spec = WEAPONS[wId];
      const col = ws.ammo <= 0 || state.aimSolution?.obstructed ? RED : ink;

      if (wId === 'cannon25') {
        const g = 7; const l = 17;
        c.beginPath();
        c.moveTo(rx - g - l, ry); c.lineTo(rx - g, ry);
        c.moveTo(rx + g, ry); c.lineTo(rx + g + l, ry);
        c.moveTo(rx, ry - g - l); c.lineTo(rx, ry - g);
        c.moveTo(rx, ry + g); c.lineTo(rx, ry + g + l);
        this._strokePath(col, 1.4);
        if (ws.heat > 0.03) {
          c.beginPath();
          c.arc(rx, ry, 22, -Math.PI * 0.5, -Math.PI * 0.5 + ws.heat * Math.PI * 2);
          this._strokePath(ws.overheated ? RED : ink, 2.2);
        }
      } else if (wId === 'cannon40') {
        const r = 24;
        c.beginPath();
        c.moveTo(rx - r, ry - 9); c.lineTo(rx - r, ry - r); c.lineTo(rx - 9, ry - r);
        c.moveTo(rx + 9, ry - r); c.lineTo(rx + r, ry - r); c.lineTo(rx + r, ry - 9);
        c.moveTo(rx - r, ry + 9); c.lineTo(rx - r, ry + r); c.lineTo(rx - 9, ry + r);
        c.moveTo(rx + 9, ry + r); c.lineTo(rx + r, ry + r); c.lineTo(rx + r, ry + 9);
        this._strokePath(col, 1.5);
        c.beginPath(); c.arc(rx, ry, 1.8, 0, Math.PI * 2);
        this._strokePath(col, 1.2);
        if (ws.reloading) {
          const p = 1 - ws.reloadTimer / ws.reloadTotal;
          c.beginPath(); c.arc(rx, ry, 32, -Math.PI * 0.5, -Math.PI * 0.5 + p * Math.PI * 2);
          this._strokePath(ink, 2.2);
        }
      } else {
        // 105 mm : grand cadre AC-130 iconique
        const r = 40;
        c.beginPath(); c.rect(rx - r, ry - r, r * 2, r * 2);
        this._strokePath(col, 1.5);
        c.beginPath();
        c.moveTo(rx - r - 18, ry); c.lineTo(rx - 10, ry);
        c.moveTo(rx + 10, ry); c.lineTo(rx + r + 18, ry);
        c.moveTo(rx, ry - r - 18); c.lineTo(rx, ry - 10);
        c.moveTo(rx, ry + 10); c.lineTo(rx, ry + r + 18);
        this._strokePath(col, 1.2);
        if (ws.reloading) {
          const p = 1 - ws.reloadTimer / ws.reloadTotal;
          c.beginPath(); c.arc(rx, ry, 50, -Math.PI * 0.5, -Math.PI * 0.5 + p * Math.PI * 2);
          this._strokePath(ink, 2.5);
        }
      }

      // Hitmarker (×) net
      if (this.hitAlpha > 0.02) {
        const hmCol = this.killAlpha > 0.05 ? RED : ink;
        c.save();
        c.globalAlpha = Math.max(this.hitAlpha, this.killAlpha);
        c.beginPath();
        c.moveTo(rx - 12, ry - 12); c.lineTo(rx - 5, ry - 5);
        c.moveTo(rx + 12, ry - 12); c.lineTo(rx + 5, ry - 5);
        c.moveTo(rx - 12, ry + 12); c.lineTo(rx - 5, ry + 5);
        c.moveTo(rx + 12, ry + 12); c.lineTo(rx + 5, ry + 5);
        this._strokePath(hmCol, 1.8);
        c.restore();
      }

      // Données balistiques sobres collées au réticule
      if (state.aimSolution) {
        this._drawText(`TdV ${state.aimSolution.tof.toFixed(1).replace('.', ',')}s`, rx + 46, ry - 4, ink, 'left', 10);
        this._drawText(`${Math.round(state.aimSolution.slantDist)}m`, rx + 46, ry + 10, dim, 'left', 9);
        if (state.aimSolution.obstructed) {
          this._drawText('OBSTACLE', rx + 46, ry + 24, RED, 'left', 10);
        }
      }
      if (ws.ammo <= 0) {
        this._drawText('VIDE — [B] BASE', rx, ry - 48, RED, 'center', 10);
      } else if (ws.overheated) {
        this._drawText('SURCHAUFFE', rx, ry - 38, RED, 'center', 10);
      } else if (spec.magSize > 1 && ws.reloading) {
        this._drawText('RECH.', rx, ry - 42, ink, 'center', 9);
      }

      // Gain argent fugace près du réticule
      if (this.cashPopAge < 1.35) {
        c.save();
        c.globalAlpha = 1 - this.cashPopAge / 1.35;
        this._drawText(`+${euros(this.cashPop)}`, rx - 46, ry - 14 - this.cashPopAge * 16, ink, 'right', 10);
        c.restore();
      }
    }

    // 7. Alerte SAM rouge (verrouillage ou missile en approche !)
    if (state.samMissiles.length > 0) {
      const soonest = state.samMissiles.reduce((a, b) => ((a.eta - a.age) < (b.eta - b.age) ? a : b));
      const tLeft = Math.max(0, soonest.eta - soonest.age);
      const label = soonest.distracted
        ? 'LEURRES EFFICACES — MISSILE DÉVIÉ'
        : `⚠ MISSILE SOL-AIR — IMPACT ${tLeft.toFixed(1).replace('.', ',')}s — [F] LEURRES`;
      this._drawText(label, cx, 78, soonest.distracted ? ink : RED, 'center', 14);
    } else if (state.samLock > 0.05) {
      this._drawText(`VERROUILLAGE RADAR SAM ${Math.round(state.samLock * 100)}%`, cx, 78, RED, 'center', 13);
    }

    // 8. Flash tir ami
    if (this.friendlyFlash > 0) {
      this.friendlyFlash = Math.max(0, this.friendlyFlash - dt);
      c.strokeStyle = `rgba(255, 59, 47, ${Math.min(0.65, this.friendlyFlash * 0.8)})`;
      c.lineWidth = 10;
      c.strokeRect(0, 0, w, h);
      this._drawText('⚠ TIR AMI — CESSEZ LE FEU', cx, 106, RED, 'center', 14);
    }

    c.restore();
  }

  updateDomHud(state, dom) {
    dom.waveText.textContent = state.inLull
      ? `ACCALMIE → V${Math.min(5, state.waveNumber + 1)}`
      : `VAGUE ${state.waveNumber}/${state.totalWaves}`;
    dom.hostilesText.textContent = String(state.counts.hostiles);
    dom.evacText.textContent = `${state.civiliansEvacuated} / -${state.civiliansLost}`;
    dom.hullText.textContent = `CELLULE ${state.hullHp}/${state.hullMax}`;
    dom.hullText.classList.toggle('danger', state.hullHp <= 1);

    dom.opticsText.textContent = `${state.opticsMode}  ${state.zoomLabel}`;
    dom.flightText.textContent = `ALT ${Math.round(state.altitude)}m · R ${Math.round(state.radius)}m`;

    const mm = Math.floor(state.fuelRemaining / 60);
    const ss = String(Math.floor(state.fuelRemaining % 60)).padStart(2, '0');
    dom.fuelText.textContent = `${mm}:${ss}`;
    dom.fuelText.classList.toggle('danger', state.fuelRemaining < 50);

    dom.cashText.textContent = euros(state.bankedCash + state.sortieCash);
    dom.flaresText.textContent = `[F] LEURRES ${state.flares}`;
    dom.dropText.textContent = `[G] SECT. ${state.dropsAvailable}`;
    dom.dropBtn.classList.toggle('active', state.dropMode);
    dom.rtbBtn.classList.toggle('pulse', state.rtbReminderDue);

    for (const wId of WEAPON_ORDER) {
      const el = dom.weaponSlots[wId];
      const ws = state.weapons[wId];
      const spec = WEAPONS[wId];
      el.classList.toggle('active', state.activeWeapon === wId);
      el.classList.toggle('empty', ws.ammo <= 0);
      el.querySelector('.ammo-count').textContent =
        spec.magSize > 1 ? `${ws.mag}/${ws.ammo}` : String(ws.ammo);
    }
  }
}
