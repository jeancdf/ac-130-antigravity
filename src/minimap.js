// Mini-carte tactique interactive 220x220 HiDPI
// Montre instantanément où ça se bat via des foyers thermiques pulsants + clic pour déplacer l'orbite.

import { MAP_HALF_SIZE, SAFE_ZONE } from './config.js';

export class Minimap {
  constructor(canvas, layout, onOrbitClick) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.onOrbitClick = onOrbitClick;

    this.size = 220;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.size * this.dpr;
    this.canvas.height = this.size * this.dpr;
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;

    this.hotspots = [];
    this.time = 0;

    // Cache hors-écran de la carte statique (champs, routes, bâtiments, zone sûre)
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = this.size * this.dpr;
    this.bgCanvas.height = this.size * this.dpr;
    this._renderStaticMap();

    this._bindEvents();
  }

  worldToMap(x, z) {
    const s = this.size;
    return {
      mx: ((x + MAP_HALF_SIZE) / (MAP_HALF_SIZE * 2)) * s,
      my: ((z + MAP_HALF_SIZE) / (MAP_HALF_SIZE * 2)) * s,
    };
  }

  mapToWorld(mx, my) {
    const s = this.size;
    return {
      x: (mx / s) * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE,
      z: (my / s) * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE,
    };
  }

  _bindEvents() {
    const handlePointer = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = this.canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * this.size;
      const my = ((e.clientY - rect.top) / rect.height) * this.size;
      const world = this.mapToWorld(mx, my);
      this.onOrbitClick?.(world.x, world.z);
    };
    this.canvas.addEventListener('pointerdown', handlePointer);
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

    // Fond campagne sombre
    ctx.fillStyle = '#111918';
    ctx.fillRect(0, 0, s, s);

    // Quartier urbain (nord-est)
    const urb = this.worldToMap(-24, -295);
    ctx.fillStyle = '#1e2528';
    ctx.fillRect(urb.mx, urb.my, 434 * scale, 340 * scale);

    // Champs ruraux
    ctx.fillStyle = '#1c2419';
    for (const f of this.layout.fields) {
      const p = this.worldToMap(f.x - f.w * 0.5, f.z - f.d * 0.5);
      ctx.fillRect(p.mx, p.my, f.w * scale, f.d * scale);
    }

    // Grille tactique subtile
    ctx.strokeStyle = 'rgba(130, 175, 155, 0.08)';
    ctx.lineWidth = 0.75;
    for (let i = 1; i < 6; i++) {
      const pos = (i / 6) * s;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, s);
      ctx.moveTo(0, pos);
      ctx.lineTo(s, pos);
      ctx.stroke();
    }

    // Routes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of this.layout.roads) {
      ctx.strokeStyle = road.paved ? '#404c50' : '#3d372c';
      ctx.lineWidth = Math.max(1.5, road.width * scale);
      ctx.beginPath();
      road.points.forEach((pt, idx) => {
        const m = this.worldToMap(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(m.mx, m.my);
        else ctx.lineTo(m.mx, m.my);
      });
      ctx.stroke();
    }

    // Empreintes des bâtiments
    ctx.fillStyle = '#333e42';
    for (const b of this.layout.buildings) {
      const p = this.worldToMap(b.x - b.w * 0.5, b.z - b.d * 0.5);
      ctx.fillRect(p.mx, p.my, Math.max(1.5, b.w * scale), Math.max(1.5, b.d * scale));
    }

    // Zone sûre
    const sz = this.worldToMap(SAFE_ZONE.x, SAFE_ZONE.z);
    ctx.fillStyle = 'rgba(78, 240, 178, 0.14)';
    ctx.beginPath();
    ctx.arc(sz.mx, sz.my, SAFE_ZONE.radius * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4ef0b2';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();
  }

  addHotspot(x, z, intensity = 0.6) {
    // Regrouper avec un foyer existant proche
    for (const h of this.hotspots) {
      if (Math.hypot(h.x - x, h.z - z) < 32) {
        h.intensity = Math.min(2.2, h.intensity + intensity * 0.65);
        h.life = 0;
        return;
      }
    }
    this.hotspots.push({ x, z, intensity: Math.min(2.0, intensity), life: 0, maxLife: 4.2 });
    if (this.hotspots.length > 24) this.hotspots.shift();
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

    // 1. Fond statique
    ctx.drawImage(this.bgCanvas, 0, 0, s, s);

    // 2. Foyers de combat pulsants ("où ça se bat")
    for (let i = this.hotspots.length - 1; i >= 0; i--) {
      const h = this.hotspots[i];
      h.life += dt;
      if (h.life >= h.maxLife) {
        this.hotspots.splice(i, 1);
        continue;
      }
      const fade = 1 - h.life / h.maxLife;
      const p = this.worldToMap(h.x, h.z);
      const r = (5 + Math.sin(this.time * 7 + i) * 2.5 + h.intensity * 6) * (0.6 + fade * 0.4);

      const grad = ctx.createRadialGradient(p.mx, p.my, 1, p.mx, p.my, r);
      grad.addColorStop(0, `rgba(255, 110, 48, ${0.65 * fade})`);
      grad.addColorStop(1, 'rgba(255, 65, 30, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Unités par teinte et silhouette distinctes
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u.alive || u.evacuated) continue;
      const p = this.worldToMap(u.x, u.z);

      if (u.faction === 'civilian') {
        ctx.fillStyle = '#e8f7ff';
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.faction === 'ally') {
        ctx.fillStyle = u.type === 'paratrooper' ? '#48ffaf' : '#58aeff';
        ctx.beginPath();
        ctx.moveTo(p.mx, p.my - 2.6);
        ctx.lineTo(p.mx + 2.6, p.my);
        ctx.lineTo(p.mx, p.my + 2.6);
        ctx.lineTo(p.mx - 2.6, p.my);
        ctx.closePath();
        ctx.fill();
      } else if (u.type === 'mutant') {
        ctx.fillStyle = '#ff2965';
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.type === 'rebel_tank' || u.type === 'rebel_apc') {
        ctx.fillStyle = u.type === 'rebel_tank' ? '#ff5b1f' : '#ff9c38';
        const w = u.type === 'rebel_tank' ? 5.2 : 4.0;
        ctx.fillRect(p.mx - w * 0.5, p.my - w * 0.5, w, w);
      } else if (u.type === 'rebel_heli') {
        ctx.strokeStyle = '#ff7b29';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.mx, p.my - 4.2);
        ctx.lineTo(p.mx + 3.8, p.my + 3.2);
        ctx.lineTo(p.mx - 3.8, p.my + 3.2);
        ctx.closePath();
        ctx.stroke();
      } else if (u.faction === 'rebel') {
        ctx.fillStyle = '#ff8b38';
        ctx.fillRect(p.mx - 1.5, p.my - 1.5, 3, 3);
      } else {
        ctx.fillStyle = u.type === 'zombie_fast' ? '#ff3f3f' : '#d65a47';
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Cercle d'orbite et consigne cible de l'AC-130
    const oc = this.worldToMap(aircraft.targetOrbitCenter.x, aircraft.targetOrbitCenter.z);
    ctx.strokeStyle = 'rgba(130, 240, 195, 0.48)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(oc.mx, oc.my, aircraft.targetRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Croix du point d'orbite
    ctx.strokeStyle = '#7dffcb';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(oc.mx - 4, oc.my);
    ctx.lineTo(oc.mx + 4, oc.my);
    ctx.moveTo(oc.mx, oc.my - 4);
    ctx.lineTo(oc.mx, oc.my + 4);
    ctx.stroke();

    // Cône / ligne de visée
    const ac = this.worldToMap(aircraft.position.x, aircraft.position.z);
    if (aimPoint) {
      const ap = this.worldToMap(aimPoint.x, aimPoint.z);
      ctx.strokeStyle = 'rgba(255, 220, 120, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ac.mx, ac.my);
      ctx.lineTo(ap.mx, ap.my);
      ctx.stroke();
    }

    // 5. Silhouette de l'AC-130 orientée selon son cap
    const heading = Math.atan2(aircraft.velocity.x, -aircraft.velocity.z);
    ctx.save();
    ctx.translate(ac.mx, ac.my);
    ctx.rotate(heading);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#d4ffea';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(0, 5);
    ctx.moveTo(-7, -1);
    ctx.lineTo(7, -1);
    ctx.moveTo(-3, 4);
    ctx.lineTo(3, 4);
    ctx.stroke();
    ctx.restore();

    // Libellé discret nord
    ctx.fillStyle = 'rgba(180, 230, 210, 0.72)';
    ctx.font = '600 9px ui-monospace, Consolas, monospace';
    ctx.fillText('N', s - 12, 11);

    ctx.restore();
  }
}
