// Terrain, rivière sinueuse, ponts de pierre, layout dense de Saint-Val (135+ bâtiments),
// voitures garées, destruction dynamique des bâtiments et collisions AABB / sol.
// 100% JS pur (aucune dépendance Three.js).

import { MAP_HALF_SIZE, RIVER_HALF_WIDTH, SAFE_ZONE } from './config.js';

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Centre X de la rivière sinueuse traversant la bordure ouest de Saint-Val.
 */
export function getRiverCenterX(z) {
  return -135 + Math.sin(z * 0.0052 + 0.6) * 34 + Math.cos(z * 0.011 - 0.8) * 14;
}

export const WATER_LEVEL = -0.35;

/**
 * Hauteur déterministe du terrain (mètres).
 * - Ville & zone sûre : quasiment plate (~0.8–1.8m)
 * - Lit de la rivière : creusé sous WATER_LEVEL
 * - Campagne ouest / sud : douces collines (2–14m)
 */
export function getTerrainHeight(x, z) {
  const dxSafe = x - SAFE_ZONE.x;
  const dzSafe = z - SAFE_ZONE.z;
  const distSafe = Math.hypot(dxSafe, dzSafe);
  const safeFlat = smoothstep(58, 120, distSafe);

  const urbanX = smoothstep(-75, 10, x);
  const urbanZ = 1 - smoothstep(45, 165, z);
  const urbanMask = urbanX * urbanZ;
  const flatFactor = safeFlat * (1 - urbanMask * 0.94);

  const hills =
    Math.sin(x * 0.009 + 0.3) * Math.cos(z * 0.010 - 0.4) * 5.0 +
    Math.sin((x + z) * 0.0062 + 1.0) * 3.5 +
    Math.cos((x - z * 0.7) * 0.014) * 1.4;

  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rim = smoothstep(470, 780, edgeDist) * 20;
  const ruralBias = smoothstep(0, -340, x) * 2.8 + smoothstep(20, 340, z) * 2.4;

  let h = 1.0 + (Math.max(-0.4, hills + 2.8) + ruralBias) * flatFactor + rim;

  // Lit de la rivière (sauf sous les tabliers de pont gérés en géométrie)
  const rDist = Math.abs(x - getRiverCenterX(z));
  if (rDist < RIVER_HALF_WIDTH + 10) {
    const bank = smoothstep(RIVER_HALF_WIDTH - 2, RIVER_HALF_WIDTH + 10, rDist);
    h = -2.2 + (h + 2.2) * bank;
  }

  return h;
}

function buildRoads() {
  return [
    // Avenue principale Est-Ouest (traverse la rivière via le pont sud)
    {
      id: 'main_ew',
      width: 14,
      paved: true,
      points: [
        { x: -560, z: 45 },
        { x: -300, z: 45 },
        { x: -135, z: 45 },
        { x: -20, z: 45 },
        { x: 110, z: 40 },
        { x: 250, z: 32 },
        { x: 400, z: 24 },
        { x: 560, z: 20 },
      ],
    },
    // Avenue Nord-Ouest (traverse la rivière via le pont nord)
    {
      id: 'north_ew',
      width: 12,
      paved: true,
      points: [
        { x: -560, z: -120 },
        { x: -290, z: -120 },
        { x: -135, z: -120 },
        { x: -20, z: -120 },
        { x: 115, z: -120 },
        { x: 255, z: -120 },
        { x: 400, z: -120 },
        { x: 520, z: -120 },
      ],
    },
    // Axe vertical central (passe par la Zone Sûre)
    {
      id: 'main_ns',
      width: 14,
      paved: true,
      points: [
        { x: -20, z: -560 },
        { x: -20, z: -260 },
        { x: -20, z: -120 },
        { x: -20, z: 45 },
        { x: -24, z: 210 },
        { x: -32, z: 560 },
      ],
    },
    // Rue urbaine haute
    {
      id: 'urban_n2',
      width: 11,
      paved: true,
      points: [
        { x: -20, z: -260 },
        { x: 115, z: -260 },
        { x: 255, z: -260 },
        { x: 400, z: -260 },
      ],
    },
    // Rue commerçante est
    {
      id: 'urban_e1',
      width: 11,
      paved: true,
      points: [
        { x: 115, z: -430 },
        { x: 115, z: -260 },
        { x: 115, z: -120 },
        { x: 110, z: 40 },
        { x: 105, z: 230 },
      ],
    },
    // Boulevard est
    {
      id: 'urban_e2',
      width: 11,
      paved: true,
      points: [
        { x: 255, z: -410 },
        { x: 255, z: -260 },
        { x: 255, z: -120 },
        { x: 250, z: 32 },
        { x: 250, z: 220 },
      ],
    },
    // Ceinture est
    {
      id: 'urban_e3',
      width: 10,
      paved: true,
      points: [
        { x: 400, z: -310 },
        { x: 400, z: -120 },
        { x: 400, z: 24 },
        { x: 390, z: 210 },
      ],
    },
    // Rocade rurale sud-ouest
    {
      id: 'rural_sw',
      width: 9,
      paved: false,
      points: [
        { x: -460, z: 300 },
        { x: -330, z: 230 },
        { x: -240, z: 145 },
        { x: -240, z: 45 },
      ],
    },
    // Liaison sud-est
    {
      id: 'rural_se',
      width: 9,
      paved: false,
      points: [
        { x: -24, z: 220 },
        { x: 105, z: 230 },
        { x: 250, z: 220 },
        { x: 390, z: 210 },
        { x: 500, z: 280 },
      ],
    },
    // Chemin nord-ouest
    {
      id: 'rural_nw',
      width: 8,
      paved: false,
      points: [
        { x: -460, z: -260 },
        { x: -310, z: -210 },
        { x: -245, z: -120 },
      ],
    },
  ];
}

function pointToSegmentDistSq(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return wx * wx + wz * wz;
  const t = clamp((wx * vx + wz * vz) / lenSq, 0, 1);
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

export function distanceToRoads(x, z, roads) {
  let minEdge = Infinity;
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    const half = r.width * 0.5;
    for (let j = 0; j < r.points.length - 1; j++) {
      const a = r.points[j];
      const b = r.points[j + 1];
      const d = Math.sqrt(pointToSegmentDistSq(x, z, a.x, a.z, b.x, b.z)) - half;
      if (d < minEdge) minEdge = d;
    }
  }
  return minEdge;
}

function rectsOverlap(a, b, pad = 0) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) * 0.5 + pad &&
    Math.abs(a.z - b.z) < (a.d + b.d) * 0.5 + pad
  );
}

/**
 * Génère la ville réaliste de Saint-Val : rivière, 2 ponts, 135+ bâtiments,
 * champs labourés, haies, voitures garées, incendies d'ambiance et zone sûre.
 */
export function generateWorldLayout(seed = 130084) {
  const rng = createRng(seed);
  const roads = buildRoads();
  const bridges = [
    { id: 'bridge_south', x: getRiverCenterX(45), z: 45, width: 16, length: 48 },
    { id: 'bridge_north', x: getRiverCenterX(-120), z: -120, width: 14, length: 46 },
  ];

  const buildings = [];
  let nextId = 1;

  const canPlace = (cand, roadPad = 3.8, bldPad = 2.6, safePad = 10) => {
    const halfDiag = Math.hypot(cand.w, cand.d) * 0.5;
    if (Math.hypot(cand.x - SAFE_ZONE.x, cand.z - SAFE_ZONE.z) < SAFE_ZONE.radius + halfDiag + safePad) {
      return false;
    }
    if (Math.abs(cand.x) > MAP_HALF_SIZE - 45 || Math.abs(cand.z) > MAP_HALF_SIZE - 45) {
      return false;
    }
    // Hors rivière
    if (Math.abs(cand.x - getRiverCenterX(cand.z)) < RIVER_HALF_WIDTH + halfDiag + 8) {
      return false;
    }

    const pts = [
      [cand.x, cand.z],
      [cand.x - cand.w * 0.5, cand.z - cand.d * 0.5],
      [cand.x + cand.w * 0.5, cand.z - cand.d * 0.5],
      [cand.x - cand.w * 0.5, cand.z + cand.d * 0.5],
      [cand.x + cand.w * 0.5, cand.z + cand.d * 0.5],
    ];
    for (const [cx, cz] of pts) {
      if (distanceToRoads(cx, cz, roads) < roadPad) return false;
    }

    for (const ex of buildings) {
      if (rectsOverlap(cand, ex, bldPad)) return false;
    }
    return true;
  };

  const pushBld = (spec) => {
    const baseY = getTerrainHeight(spec.x, spec.z) - 0.6;
    const maxHp =
      spec.kind === 'church'
        ? 360
        : spec.kind === 'apartment'
          ? 240
          : spec.kind === 'barn' || spec.kind === 'warehouse'
            ? 190
            : 130;
    const b = {
      id: `bld_${nextId++}`,
      x: spec.x,
      z: spec.z,
      w: spec.w,
      d: spec.d,
      h: spec.h,
      baseY,
      origMaxY: baseY + spec.h,
      maxY: baseY + spec.h,
      hp: maxHp,
      maxHp,
      destroyed: false,
      zone: spec.zone,
      kind: spec.kind,
      color: spec.color,
      roofColor: spec.roofColor,
    };
    buildings.push(b);
    return b;
  };

  const urbanWalls = [0xc9c2b5, 0xbdb4a5, 0xaba498, 0xd4ccbe, 0x999ea3, 0xb5aba0];
  const urbanRoofs = [0x42474f, 0x5c3e35, 0x6e4234, 0x4b4f56, 0x3b4047];

  // --- 1. Église emblématique sur la place centrale ---
  pushBld({
    x: 42,
    z: -42,
    w: 20,
    d: 32,
    h: 22,
    zone: 'urban',
    kind: 'church',
    color: 0xd0c6b5,
    roofColor: 0x3e444e,
  });

  // --- 2. Îlots urbains denses (maisons mitoyennes, immeubles, commerces) ---
  const urbanBlocks = [
    { x0: -6, x1: 98, z0: -104, z1: 24, maxH: 18, density: 28 },
    { x0: 130, x1: 238, z0: -104, z1: 18, maxH: 25, density: 30 },
    { x0: 270, x1: 382, z0: -104, z1: 12, maxH: 20, density: 26 },
    { x0: -6, x1: 98, z0: -244, z1: -136, maxH: 22, density: 28 },
    { x0: 130, x1: 238, z0: -244, z1: -136, maxH: 28, density: 30 },
    { x0: 270, x1: 382, z0: -244, z1: -136, maxH: 19, density: 26 },
    { x0: 126, x1: 236, z0: 54, z1: 202, maxH: 16, density: 26 },
    { x0: 268, x1: 374, z0: 48, z1: 195, maxH: 15, density: 20 },
  ];

  // Place du marché (vide devant l'église)
  const marketPlaza = { x: 46, z: -4, w: 38, d: 34 };

  for (const blk of urbanBlocks) {
    for (let i = 0; i < blk.density; i++) {
      const r = rng();
      const kind = r < 0.42 ? 'apartment' : r < 0.78 ? 'townhouse' : 'shop';
      const w = kind === 'apartment' ? 14 + rng() * 11 : 10 + rng() * 9;
      const d = kind === 'apartment' ? 13 + rng() * 10 : 9 + rng() * 8;
      const h =
        kind === 'apartment'
          ? 13 + rng() * (blk.maxH - 11)
          : kind === 'townhouse'
            ? 8.5 + rng() * 5
            : 6.5 + rng() * 3.5;
      const x = blk.x0 + w * 0.5 + rng() * Math.max(1, blk.x1 - blk.x0 - w);
      const z = blk.z0 + d * 0.5 + rng() * Math.max(1, blk.z1 - blk.z0 - d);
      const cand = { x, z, w, d, h };
      if (rectsOverlap(cand, marketPlaza, 3)) continue;
      if (canPlace(cand, 3.6, 2.4, 9)) {
        pushBld({
          ...cand,
          zone: 'urban',
          kind,
          color: urbanWalls[Math.floor(rng() * urbanWalls.length)],
          roofColor: urbanRoofs[Math.floor(rng() * urbanRoofs.length)],
        });
      }
    }
  }

  // --- 3. Zone industrielle / entrepôts (est / nord) ---
  const depots = [
    { x: 455, z: -45, w: 34, d: 18, h: 10 },
    { x: 455, z: -78, w: 28, d: 16, h: 9 },
    { x: 185, z: -330, w: 32, d: 18, h: 11 },
    { x: 315, z: -325, w: 28, d: 16, h: 10 },
  ];
  for (const dp of depots) {
    if (canPlace(dp, 3.5, 3, 10)) {
      pushBld({ ...dp, zone: 'urban', kind: 'warehouse', color: 0x8a9196, roofColor: 0x4b5359 });
    }
  }

  // --- 4. Fermes rurales, granges & silos (ouest & sud) ---
  const farmClusters = [
    { x: -290, z: 130 },
    { x: -370, z: -30 },
    { x: -295, z: -210 },
    { x: -380, z: 270 },
    { x: -195, z: 290 },
    { x: 40, z: 310 },
    { x: 205, z: 315 },
    { x: 365, z: 285 },
    { x: 30, z: -360 },
  ];
  const ruralWalls = [0xc9bba4, 0xbba891, 0xad9d8a, 0xd4c8b5];
  const ruralRoofs = [0x854333, 0x6b3a2e, 0x5c4637, 0x484d54];

  for (const fc of farmClusters) {
    const barn = { x: fc.x, z: fc.z, w: 22 + rng() * 6, d: 13 + rng() * 4, h: 8.5 + rng() * 2.5 };
    if (canPlace(barn, 4, 3, 10)) {
      pushBld({ ...barn, zone: 'rural', kind: 'barn', color: 0x915545, roofColor: 0x4c3a32 });
    }
    const fh = {
      x: fc.x + (rng() > 0.5 ? 26 : -26),
      z: fc.z + (rng() - 0.5) * 24,
      w: 13 + rng() * 4,
      d: 10 + rng() * 4,
      h: 7 + rng() * 2.5,
    };
    if (canPlace(fh, 4, 3, 10)) {
      pushBld({
        ...fh,
        zone: 'rural',
        kind: 'farmhouse',
        color: ruralWalls[Math.floor(rng() * ruralWalls.length)],
        roofColor: ruralRoofs[Math.floor(rng() * ruralRoofs.length)],
      });
    }
    if (rng() < 0.78) {
      const silo = { x: fc.x + 16, z: fc.z + 15, w: 7.5, d: 7.5, h: 16 + rng() * 5 };
      if (canPlace(silo, 4, 2.5, 10)) {
        pushBld({ ...silo, zone: 'rural', kind: 'silo', color: 0xa2a9b0, roofColor: 0x6d747b });
      }
    }
  }

  // Petites maisons rurales dispersées
  for (let i = 0; i < 60; i++) {
    const x = -480 + rng() * 560;
    const z = -440 + rng() * 880;
    if (x > -30 && z < 60) continue;
    const cand = { x, z, w: 9 + rng() * 5, d: 8 + rng() * 5, h: 5.5 + rng() * 3 };
    if (canPlace(cand, 5.5, 7, 14)) {
      pushBld({
        ...cand,
        zone: 'rural',
        kind: 'farmhouse',
        color: ruralWalls[Math.floor(rng() * ruralWalls.length)],
        roofColor: ruralRoofs[Math.floor(rng() * ruralRoofs.length)],
      });
    }
  }

  // --- 5. Champs labourés (campagne) ---
  const fields = [
    { x: -340, z: -20, w: 140, d: 95, angle: 0.08, tone: '#4c5433' },
    { x: -390, z: 160, w: 155, d: 105, angle: -0.06, tone: '#5c5534' },
    { x: -320, z: 360, w: 160, d: 110, angle: 0.04, tone: '#44502e' },
    { x: -310, z: -310, w: 170, d: 115, angle: -0.05, tone: '#564e32' },
    { x: -450, z: -180, w: 120, d: 120, angle: 0.12, tone: '#3f4b2b' },
    { x: -165, z: 390, w: 130, d: 105, angle: 0.02, tone: '#545231' },
    { x: 95, z: 390, w: 165, d: 115, angle: -0.04, tone: '#4b5230' },
    { x: 315, z: 375, w: 175, d: 120, angle: 0.06, tone: '#5e5636' },
    { x: 455, z: 155, w: 115, d: 145, angle: -0.07, tone: '#434d2d' },
    { x: -65, z: -415, w: 140, d: 110, angle: 0.03, tone: '#515032' },
  ];

  // --- 6. Haies & arbres (lisières, bosquets, bords de rivière) ---
  const trees = [];
  for (let i = 0; i < 420 && trees.length < 245; i++) {
    const x = -530 + rng() * 1060;
    const z = -530 + rng() * 1060;
    if (Math.hypot(x - SAFE_ZONE.x, z - SAFE_ZONE.z) < SAFE_ZONE.radius + 14) continue;
    if (Math.abs(x - getRiverCenterX(z)) < RIVER_HALF_WIDTH + 4) continue;
    if (distanceToRoads(x, z, roads) < 4.5) continue;

    // Éviter d'encombrer les rues urbaines denses
    if (x > -8 && x < 385 && z < 45 && z > -265 && rng() < 0.78) continue;

    let blocked = false;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 3.8 && Math.abs(z - b.z) < b.d * 0.5 + 3.8) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    trees.push({
      x,
      z,
      y: getTerrainHeight(x, z),
      scale: 0.8 + rng() * 0.75,
      pine: rng() < 0.38,
    });
  }

  // --- 7. Voitures garées le long des rues urbaines ---
  const parkedCars = [];
  const carColors = [0xd8d8d4, 0x2b3036, 0x6b727a, 0x8b3a34, 0x3b5370, 0xb5aa92, 0x4b5c50];
  for (const r of roads) {
    if (!r.paved) continue;
    for (let j = 0; j < r.points.length - 1; j++) {
      const a = r.points[j];
      const b = r.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dx, dz);
      const nx = -dz / Math.max(1, len);
      const nz = dx / Math.max(1, len);
      for (let d = 24; d < len - 24; d += 34 + rng() * 26) {
        if (rng() < 0.45) continue;
        const side = rng() > 0.5 ? 1 : -1;
        const cx = a.x + (dx / len) * d + nx * side * (r.width * 0.5 - 2.1);
        const cz = a.z + (dz / len) * d + nz * side * (r.width * 0.5 - 2.1);
        if (Math.hypot(cx - SAFE_ZONE.x, cz - SAFE_ZONE.z) < SAFE_ZONE.radius + 14) continue;
        if (Math.abs(cx - getRiverCenterX(cz)) < RIVER_HALF_WIDTH + 12) continue;
        parkedCars.push({
          x: cx,
          z: cz,
          y: getTerrainHeight(cx, cz),
          rotY: ang,
          color: carColors[Math.floor(rng() * carColors.length)],
        });
      }
    }
  }

  // --- 8. Bastions défensifs de la Zone Sûre ---
  const safeZonePosts = [];
  const angles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const px = SAFE_ZONE.x + Math.cos(a) * (SAFE_ZONE.radius - 11);
    const pz = SAFE_ZONE.z + Math.sin(a) * (SAFE_ZONE.radius - 11);
    safeZonePosts.push({ id: `post_${i + 1}`, x: px, z: pz, y: getTerrainHeight(px, pz), angle: a });
  }

  // --- 9. Foyers d'incendie persistants (panaches de fumée dès l'arrivée sur zone) ---
  const ambientFires = [
    { x: 185, z: -65 },
    { x: -275, z: 145 },
    { x: 295, z: -195 },
  ];

  // --- 10. Points de spawn ---
  const spawnPoints = {
    rural_west: { x: -420, z: 52, spread: 58 },
    rural_south: { x: -50, z: 430, spread: 65 },
    north_road: { x: -20, z: -435, spread: 48 },
    urban_north: { x: 195, z: -385, spread: 62 },
    urban_east: { x: 430, z: -65, spread: 56 },
    east_road: { x: 465, z: 22, spread: 24 },
    south_road: { x: -34, z: 460, spread: 26 },
    sam_se: { x: 355, z: 325, spread: 22 },
    sam_nw: { x: -345, z: -275, spread: 22 },
    heli_ne: { x: 520, z: -470, spread: 34 },
    heli_sw: { x: -510, z: 420, spread: 34 },
  };

  return {
    roads,
    bridges,
    buildings,
    fields,
    trees,
    parkedCars,
    safeZonePosts,
    ambientFires,
    marketPlaza,
    spawnPoints,
  };
}

/**
 * Endommage un bâtiment. S'il s'effondre, sa boîte AABB est abaissée à hauteur de gravats (2,4 m)
 * afin d'ouvrir de véritables lignes de vue balistiques.
 */
export function damageBuilding(building, damage) {
  if (!building || building.destroyed || damage <= 0) return false;
  building.hp -= damage;
  if (building.hp <= 0) {
    building.hp = 0;
    building.destroyed = true;
    building.maxY = building.baseY + 2.4;
    return true; // vient de s'effondrer
  }
  return false;
}

export function pointInBuilding(x, z, buildings, margin = 0) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.destroyed) continue;
    if (Math.abs(x - b.x) <= b.w * 0.5 + margin && Math.abs(z - b.z) <= b.d * 0.5 + margin) {
      return b;
    }
  }
  return null;
}

export function pushOutOfBuildings(x, z, radius, buildings) {
  let outX = x;
  let outZ = z;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.destroyed) continue;
    const hw = b.w * 0.5 + radius;
    const hd = b.d * 0.5 + radius;
    const dx = outX - b.x;
    const dz = outZ - b.z;
    if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
      const penX = hw - Math.abs(dx);
      const penZ = hd - Math.abs(dz);
      if (penX < penZ) outX += dx >= 0 ? penX : -penX;
      else outZ += dz >= 0 ? penZ : -penZ;
    }
  }
  return { x: outX, z: outZ };
}

/**
 * Exact 3D segment vs AABB (méthode des dalles). Ignore les bâtiments détruits (hors gravats bas).
 */
export function segmentHitsBuilding(p0, p1, buildings) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let bestT = Infinity;
  let bestHit = null;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const minX = b.x - b.w * 0.5;
    const maxX = b.x + b.w * 0.5;
    const minY = b.baseY;
    const maxY = b.maxY;
    const minZ = b.z - b.d * 0.5;
    const maxZ = b.z + b.d * 0.5;

    let tmin = 0;
    let tmax = 1;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    if (Math.abs(dx) < 1e-8) {
      if (p0.x < minX || p0.x > maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - p0.x) * inv;
      let t2 = (maxX - p0.x) * inv;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = sign; ny = 0; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (Math.abs(dy) < 1e-8) {
      if (p0.y < minY || p0.y > maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - p0.y) * inv;
      let t2 = (maxY - p0.y) * inv;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = sign; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (Math.abs(dz) < 1e-8) {
      if (p0.z < minZ || p0.z > maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - p0.z) * inv;
      let t2 = (maxZ - p0.z) * inv;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sign; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (tmin >= 0 && tmin <= 1 && tmin < bestT) {
      bestT = tmin;
      bestHit = {
        t: tmin,
        point: { x: p0.x + dx * tmin, y: p0.y + dy * tmin, z: p0.z + dz * tmin },
        normal: { x: nx, y: ny, z: nz },
        building: b,
      };
    }
  }

  return bestHit;
}

export function raycastWorld(origin, dir, buildings, maxDist = 2000) {
  const step = 14;
  let prev = { x: origin.x, y: origin.y, z: origin.z };
  let prevDist = 0;

  for (let d = step; d <= maxDist; d += step) {
    const curr = {
      x: origin.x + dir.x * d,
      y: origin.y + dir.y * d,
      z: origin.z + dir.z * d,
    };

    const bHit = segmentHitsBuilding(prev, curr, buildings);
    const groundY = Math.max(WATER_LEVEL, getTerrainHeight(curr.x, curr.z));
    const hitsGround = curr.y <= groundY;

    if (bHit && hitsGround) {
      const bDist = prevDist + bHit.t * step;
      if (bDist <= d) {
        return { point: bHit.point, dist: bDist, hitType: 'building', building: bHit.building };
      }
    } else if (bHit) {
      return { point: bHit.point, dist: prevDist + bHit.t * step, hitType: 'building', building: bHit.building };
    }

    if (hitsGround) {
      let lo = prevDist;
      let hi = d;
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) * 0.5;
        const mx = origin.x + dir.x * mid;
        const my = origin.y + dir.y * mid;
        const mz = origin.z + dir.z * mid;
        if (my <= Math.max(WATER_LEVEL, getTerrainHeight(mx, mz))) hi = mid;
        else lo = mid;
      }
      const fx = origin.x + dir.x * hi;
      const fz = origin.z + dir.z * hi;
      return {
        point: { x: fx, y: Math.max(WATER_LEVEL, getTerrainHeight(fx, fz)), z: fz },
        dist: hi,
        hitType: 'ground',
        building: null,
      };
    }

    prev = curr;
    prevDist = d;
  }

  return null;
}
