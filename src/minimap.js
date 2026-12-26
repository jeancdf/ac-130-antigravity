// Mini-carte tactique interactive (rivière, ponts, îlots urbains, foyers thermiques)
// Extensible en grande carte tactique avec [M] — clic pour déplacer le point d'orbite.

import { MAP_HALF_SIZE, RIVER_HALF_WIDTH, SAFE_ZONE } from './config.js';
import { getRiverCenterX } from './terrain.js';

export class Minimap {
  constructor(canvas, layout, onOrbitClick) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.onOrbitClick = onOrbitClick;

    this.size = 196;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.hotspots = [];
    this.time = 0;
    this.expanded = false;

    this.bgCanvas = document.createElement('canvas');
    this.setSize(196);
    this._bindEvents();
  }

  setSize(px) {
    this.size = px;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = px * this.dpr;
    this.canvas.height = px * this.dpr;
    this.canvas.style.width = `${px}px`;
    this.canvas.style.height = `${px}px`;
    this.bgCanvas.width = px * this.dpr;
    this.bgCanvas.height = px * this.dpr;
    this._renderStaticMap();
  }

  toggleExpanded() {
    this.expanded = !this.expanded;
    this.setSize(this.expanded ? Math.min(480, window.innerHeight - 180) : 196);
    return this.expanded;
  }

  worldToMap(x, z) {
    return {
      mx: ((x + MAP_HALF_SIZE) / (MAP_HALF_SIZE * 2)) * this.size,
      my: ((z + MAP_HALF_SIZE) / (MAP_HALF_SIZE * 2)) * this.size,
    };
  }

  mapToWorld(mx, my) {
    return {
      x: (mx / this.size) * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE,
      z: (my / this.size) * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE,
    };
  }

  _bindEvents() {
    const pick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = this.canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * this.size;
      const my = ((e.clientY - rect.top) / rect.height) * this.size;
      const world = this.mapToWorld(mx, my);
      this.onOrbitClick?.(world.x, world.z);
    };
    this.canvas.addEventListener('pointerdown', pick);
    this.canvas.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }

  _renderStaticMap() {
    const ctx = this.bgCanvas.getContext('2d');
    const s = this.size;
    const scale = s / (MAP_HALF_SIZE * 2);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = '#0e1112';
    ctx.fillRect(0, 0, s, s);

    // Champs
    ctx.fillStyle = '#181e16';
    for (const f of this.layout.fields) {
      const p = this.worldToMap(f.x - f.w * 0.5, f.z - f.d * 0.5);
      ctx.fillRect(p.mx, p.my, f.w * scale, f.d * scale);
    }

    // Emprise urbaine
    const urb = this.worldToMap(-20, -270);
    ctx.fillStyle = '#1a1e20';
    ctx.fillRect(urb.mx, urb.my, 435 * scale, 490 * scale);

    // Rivière sinueuse
    ctx.strokeStyle = '#1d3240';
    ctx.lineWidth = Math.max(3, RIVER_HALF_WIDTH * 2 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let wz = -MAP_HALF_SIZE; wz <= MAP_HALF_SIZE; wz += 18) {
      const m = this.worldToMap(getRiverCenterX(wz), wz);
      if (wz === -MAP_HALF_SIZE) ctx.moveTo(m.mx, m.my); else ctx.lineTo(m.mx, m.my);
    }
    ctx.stroke();

    // Routes
    ctx.lineJoin = 'round';
    for (const r of this.layout.roads) {
      ctx.strokeStyle = r.paved ? '#474f52' : '#3a342c';
      ctx.lineWidth = Math.max(1.2, r.width * scale);
      ctx.beginPath();
      r.points.forEach((pt, idx) => {
        const m = this.worldToMap(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(m.mx, m.my); else ctx.lineTo(m.mx, m.my);
      });
      ctx.stroke();
    }

    // Bâtiments
    ctx.fillStyle = '#33393b';
    for (const b of this.layout.buildings) {
      const p = this.worldToMap(b.x - b.w * 0.5, b.z - b.d * 0.5);
      ctx.fillRect(p.mx, p.my, Math.max(1.2, b.w * scale), Math.max(1.2, b.d * scale));
    }

    // Zone sûre sobre
    const sz = this.worldToMap(SAFE_ZONE.x, SAFE_ZONE.z);
    ctx.fillStyle = 'rgba(220, 240, 230, 0.14)';
    ctx.beginPath();
    ctx.arc(sz.mx, sz.my, SAFE_ZONE.radius * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 245, 240, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();
  }

  addHotspot(x, z, intensity = 0.6) {
    for (const h of this.hotspots) {
      if (Math.hypot(h.x - x, h.z - z) < 38) {
        h.intensity = Math.min(2.4, h.intensity + intensity * 0.6);
        h.life = 0;
        return;
      }
    }
    this.hotspots.push({ x, z, intensity: Math.min(2.2, intensity), life: 0, maxLife: 4.5 });
    if (this.hotspots.length > 26) this.hotspots.shift();
  }

  reset() {
    this.hotspots = [];
  }

  render(dt, aircraft, units, aimPoint) {
    this.time += dt;
    const ctx = this.ctx;
    const s = this.size;
    const scale = s / (MAP_HALF_SIZE * 2);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.bgCanvas, 0, 0, s, s);

    // Foyers de combat pulsants
    for (let i = this.hotspots.length - 1; i >= 0; i--) {
      const h = this.hotspots[i];
      h.life += dt;
      if (h.life >= h.maxLife) { this.hotspots.splice(i, 1); continue; }
      const fade = 1 - h.life / h.maxLife;
      const p = this.worldToMap(h.x, h.z);
      const r = (4 + Math.sin(this.time * 7 + i) * 2 + h.intensity * 6) * (0.65 + fade * 0.35);
      const g = ctx.createRadialGradient(p.mx, p.my, 0.5, p.mx, p.my, r);
      g.addColorStop(0, `rgba(255, 110, 50, ${0.72 * fade})`);
      g.addColorStop(1, 'rgba(255, 60, 25, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Unités lisibles par forme & teinte
    for (const u of units) {
      if (!u.alive || u.evacuated) continue;
      const p = this.worldToMap(u.x, u.z);
      if (u.faction === 'civilian') {
        ctx.fillStyle = '#e8f5ff';
        ctx.fillRect(p.mx - 1.1, p.my - 1.1, 2.2, 2.2);
      } else if (u.faction === 'ally') {
        ctx.fillStyle = '#75c4ff';
        ctx.beginPath();
        ctx.moveTo(p.mx, p.my - 2.6); ctx.lineTo(p.mx + 2.6, p.my);
        ctx.lineTo(p.mx, p.my + 2.6); ctx.lineTo(p.mx - 2.6, p.my);
        ctx.closePath(); ctx.fill();
      } else if (u.type === 'rebel_sam') {
        ctx.strokeStyle = '#ff3b2f';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 4.2 + Math.sin(this.time * 8) * 1.1, 0, Math.PI * 2);
        ctx.stroke();
      } else if (u.type === 'rebel_tank' || u.type === 'rebel_apc') {
        ctx.fillStyle = '#ff8c38';
        const w = u.type === 'rebel_tank' ? 4.8 : 3.6;
        ctx.fillRect(p.mx - w * 0.5, p.my - w * 0.5, w, w);
      } else if (u.type === 'rebel_heli') {
        ctx.strokeStyle = '#ff7b29';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p.mx, p.my - 3.8); ctx.lineTo(p.mx + 3.4, p.my + 2.8); ctx.lineTo(p.mx - 3.4, p.my + 2.8);
        ctx.closePath(); ctx.stroke();
      } else if (u.type === 'mutant') {
        ctx.fillStyle = '#ff2957';
        ctx.beginPath(); ctx.arc(p.mx, p.my, 3.2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = u.faction === 'rebel' ? '#ff9445' : u.type === 'zombie_fast' ? '#ff4440' : '#cc6652';
        ctx.fillRect(p.mx - 1.2, p.my - 1.2, 2.4, 2.4);
      }
    }

    // Orbite AC-130 + ligne de visée du capteur
    const oc = this.worldToMap(aircraft.targetOrbitCenter.x, aircraft.targetOrbitCenter.z);
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(oc.mx, oc.my, aircraft.targetRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const ac = this.worldToMap(aircraft.position.x, aircraft.position.z);
    if (aimPoint) {
      const ap = this.worldToMap(aimPoint.x, aimPoint.z);
      ctx.strokeStyle = 'rgba(255,255,255,0.52)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ac.mx, ac.my);
      ctx.lineTo(ap.mx, ap.my);
      ctx.stroke();
      ctx.strokeRect(ap.mx - 2.5, ap.my - 2.5, 5, 5);
    }

    // Silhouette AC-130
    const heading = Math.atan2(aircraft.velocity.x, -aircraft.velocity.z);
    ctx.save();
    ctx.translate(ac.mx, ac.my);
    ctx.rotate(heading);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(0, 5);
    ctx.moveTo(-7, -1); ctx.lineTo(7, -1);
    ctx.moveTo(-3, 4); ctx.lineTo(3, 4);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 9px ui-monospace, Consolas, monospace';
    ctx.fillText('N', s - 12, 11);

    ctx.restore();
  }
}
