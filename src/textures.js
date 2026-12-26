// Générateur de textures procédurales haute résolution (Canvas 2D -> THREE.CanvasTexture)
// - Carte aérienne 2048x2048 sans coutures (champs labourés, haies, rivière, rues, passages piétons, place, zone sûre)
// - Façades pierre/crépi avec fenêtres et volets
// - Toitures tuiles/ardoises/gravier
// - Sprites organiques pour panaches de terre, fumée et flammes

import * as THREE from '../vendor/three.module.min.js';
import { RIVER_HALF_WIDTH, SAFE_ZONE, VISUAL_HALF_SIZE } from './config.js';
import { getRiverCenterX } from './terrain.js';

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildAerialGroundTexture(layout) {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRng(77113);

  const half = VISUAL_HALF_SIZE;
  const toPx = (wx, wz) => [
    ((wx + half) / (half * 2)) * size,
    ((wz + half) / (half * 2)) * size,
  ];
  const meter = size / (half * 2);

  // 1. Base prairies rurales texturées
  ctx.fillStyle = '#364129';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 6 + rng() * 28;
    const shade = Math.floor(rng() * 18) - 9;
    ctx.fillStyle = `rgba(${52 + shade}, ${64 + shade}, ${38 + shade}, 0.22)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Parcelles de champs labourés avec sillons parallèles et bordures sombres (haies)
  for (const f of layout.fields) {
    const [cx, cy] = toPx(f.x, f.z);
    const pw = f.w * meter;
    const pd = f.d * meter;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(f.angle || 0);
    ctx.fillStyle = f.tone;
    ctx.fillRect(-pw * 0.5, -pd * 0.5, pw, pd);

    // Sillons de labour
    ctx.strokeStyle = 'rgba(20, 22, 12, 0.24)';
    ctx.lineWidth = 1.6;
    for (let lx = -pw * 0.5 + 4; lx < pw * 0.5; lx += 5.5) {
      ctx.beginPath();
      ctx.moveTo(lx, -pd * 0.5);
      ctx.lineTo(lx, pd * 0.5);
      ctx.stroke();
    }
    // Bordure haie / fossé
    ctx.strokeStyle = 'rgba(26, 34, 18, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-pw * 0.5, -pd * 0.5, pw, pd);
    ctx.restore();
  }

  // 3. Emprise urbaine (cours intérieures, trottoirs, parkings, béton clair/sombre)
  const [ux0, uy0] = toPx(-20, -270);
  ctx.fillStyle = '#4f4e4a';
  ctx.fillRect(ux0, uy0, 435 * meter, 490 * meter);

  // Variation d'îlots / jardins urbains
  for (let i = 0; i < 650; i++) {
    const wx = -10 + rng() * 415;
    const wz = -260 + rng() * 470;
    const [px, py] = toPx(wx, wz);
    const w = (10 + rng() * 24) * meter;
    const d = (10 + rng() * 24) * meter;
    ctx.fillStyle = rng() < 0.35 ? 'rgba(58, 70, 44, 0.45)' : 'rgba(92, 88, 82, 0.36)';
    ctx.fillRect(px - w * 0.5, py - d * 0.5, w, d);
  }

  // Place du marché pavée devant l'église
  if (layout.marketPlaza) {
    const mp = layout.marketPlaza;
    const [mx, my] = toPx(mp.x - mp.w * 0.5, mp.z - mp.d * 0.5);
    ctx.fillStyle = '#736d62';
    ctx.fillRect(mx, my, mp.w * meter, mp.d * meter);
    ctx.strokeStyle = 'rgba(40, 36, 30, 0.35)';
    ctx.lineWidth = 1.5;
    for (let x = mx; x < mx + mp.w * meter; x += 6) {
      ctx.beginPath(); ctx.moveTo(x, my); ctx.lineTo(x, my + mp.d * meter); ctx.stroke();
    }
  }

  // 4. Rivière sinueuse (lit + berges humides)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const traceRiver = () => {
    ctx.beginPath();
    for (let wz = -half; wz <= half; wz += 14) {
      const [rx, ry] = toPx(getRiverCenterX(wz), wz);
      if (wz === -half) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
  };
  ctx.strokeStyle = '#3f3d30';
  ctx.lineWidth = (RIVER_HALF_WIDTH * 2 + 12) * meter;
  traceRiver();
  ctx.stroke();

  ctx.strokeStyle = '#18242b';
  ctx.lineWidth = (RIVER_HALF_WIDTH * 2 + 2) * meter;
  traceRiver();
  ctx.stroke();
  ctx.restore();

  // 5. Réseau routier continu SANS AUCUN JOINT (trottoirs + asphalte + marquages + passages piétons)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Trottoirs / accotements
  for (const r of layout.roads) {
    ctx.strokeStyle = r.paved ? '#78746d' : '#574a38';
    ctx.lineWidth = (r.width + (r.paved ? 4.4 : 2.6)) * meter;
    ctx.beginPath();
    r.points.forEach((pt, idx) => {
      const [px, py] = toPx(pt.x, pt.z);
      if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  // Chaussée principale
  for (const r of layout.roads) {
    ctx.strokeStyle = r.paved ? '#2d3033' : '#63533d';
    ctx.lineWidth = r.width * meter;
    ctx.beginPath();
    r.points.forEach((pt, idx) => {
      const [px, py] = toPx(pt.x, pt.z);
      if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  // Bandes médianes discontinues
  ctx.setLineDash([7 * meter, 7 * meter]);
  ctx.strokeStyle = 'rgba(220, 214, 195, 0.55)';
  ctx.lineWidth = Math.max(1, 0.55 * meter);
  for (const r of layout.roads) {
    if (!r.paved) continue;
    ctx.beginPath();
    r.points.forEach((pt, idx) => {
      const [px, py] = toPx(pt.x, pt.z);
      if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 6. Empreintes de gravier/terre sous la Zone Sûre (sobre, militaire — zéro cercle néon!)
  const [szx, szy] = toPx(SAFE_ZONE.x, SAFE_ZONE.z);
  const szR = SAFE_ZONE.radius * meter;
  ctx.fillStyle = '#57544a';
  ctx.beginPath();
  ctx.arc(szx, szy, szR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3c3a32';
  ctx.lineWidth = 3 * meter;
  ctx.stroke();

  // Marquages tactiques sobres de la zone d'évacuation
  ctx.strokeStyle = 'rgba(225, 225, 210, 0.55)';
  ctx.lineWidth = 1.6 * meter;
  ctx.beginPath();
  ctx.arc(szx, szy, 14 * meter, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(szx - 6 * meter, szy - 8 * meter);
  ctx.lineTo(szx - 6 * meter, szy + 8 * meter);
  ctx.moveTo(szx + 6 * meter, szy - 8 * meter);
  ctx.lineTo(szx + 6 * meter, szy + 8 * meter);
  ctx.moveTo(szx - 6 * meter, szy);
  ctx.lineTo(szx + 6 * meter, szy);
  ctx.stroke();

  // 7. Ombres ambiantes douces sous les bâtiments
  for (const b of layout.buildings) {
    const [bx, by] = toPx(b.x, b.z);
    const bw = (b.w + 4) * meter;
    const bd = (b.d + 4) * meter;
    ctx.fillStyle = 'rgba(10, 12, 10, 0.34)';
    ctx.fillRect(bx - bw * 0.5, by - bd * 0.5, bw, bd);
  }

  // 8. Grain photographique fin pour éviter l'aspect plastique
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function buildFacadeTexture(seed = 1, warmLit = true) {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = createRng(seed * 97 + 13);

  ctx.fillStyle = '#ddd8ce';
  ctx.fillRect(0, 0, w, h);

  // Grain pierre / enduit
  for (let i = 0; i < 1600; i++) {
    const v = rng() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.04)`;
    ctx.fillRect(rng() * w, rng() * h, 3, 2);
  }

  // Bandes d'étages
  const rows = 4;
  const cols = 4;
  const padX = 18;
  const padY = 18;
  const cellW = (w - padX * 2) / cols;
  const cellH = (h - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, padY + r * cellH - 3, w, 3);
    for (let c = 0; c < cols; c++) {
      const wx = padX + c * cellW + 9;
      const wy = padY + r * cellH + 8;
      const ww = cellW - 18;
      const wh = cellH - 20;
      const lit = warmLit && rng() < 0.24;
      ctx.fillStyle = lit ? '#ffcf82' : '#242930';
      ctx.fillRect(wx, wy, ww, wh);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, ww, wh);
      // Appui de fenêtre
      ctx.fillStyle = 'rgba(70,65,60,0.55)';
      ctx.fillRect(wx - 2, wy + wh, ww + 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function buildRoofTexture(style = 'tile') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRng(style === 'tile' ? 311 : 719);

  ctx.fillStyle = style === 'tile' ? '#cfccc6' : '#c8cacd';
  ctx.fillRect(0, 0, size, size);

  if (style === 'tile') {
    for (let y = 0; y < size; y += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, y, size, 2);
      for (let x = 0; x < size; x += 12) {
        const shift = (y / 16) % 2 === 0 ? 0 : 6;
        ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + shift, y + 2, 10, 12);
      }
    }
  } else {
    for (let i = 0; i < 2400; i++) {
      const a = 0.04 + rng() * 0.08;
      ctx.fillStyle = rng() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
      ctx.fillRect(rng() * size, rng() * size, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function buildDustSprite() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;

  const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx - 2);
  grad.addColorStop(0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.32, 'rgba(245,242,235,0.85)');
  grad.addColorStop(0.68, 'rgba(210,206,198,0.34)');
  grad.addColorStop(1, 'rgba(180,176,170,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Lobes organiques irréguliers pour éviter un disque parfait
  const rng = createRng(9941);
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2;
    const d = 10 + rng() * 24;
    const r = 18 + rng() * 22;
    const g2 = ctx.createRadialGradient(
      cx + Math.cos(a) * d, cx + Math.sin(a) * d, 2,
      cx + Math.cos(a) * d, cx + Math.sin(a) * d, r
    );
    g2.addColorStop(0, 'rgba(255,255,255,0.28)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cx + Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
