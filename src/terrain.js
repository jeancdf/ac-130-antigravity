// Terrain, layout procédural déterministe et collisions AABB / sol
// 100% JS pur (aucune dépendance Three.js) pour tests headless.

import { MAP_HALF_SIZE, SAFE_ZONE } from './config.js';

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
 * Hauteur déterministe du terrain (en mètres).
 * - Quartier urbain (x > -20, z < 40) et Zone sûre : quasiment plat (0.6m - 1.6m).
 * - Campagne (sud / ouest) : douces collines (2m - 14m).
 */
export function getTerrainHeight(x, z) {
  const dxSafe = x - SAFE_ZONE.x;
  const dzSafe = z - SAFE_ZONE.z;
  const distSafe = Math.hypot(dxSafe, dzSafe);

  // Masque de platitude pour la zone sûre
  const safeFlat = smoothstep(55, 115, distSafe);

  // Masque urbain (nord-est)
  const urbanX = smoothstep(-50, 20, x);
  const urbanZ = 1 - smoothstep(10, 95, z);
  const urbanMask = urbanX * urbanZ;
  const flatFactor = safeFlat * (1 - urbanMask * 0.92);

  // Ondulations rurales douces
  const hills =
    Math.sin(x * 0.011 + 0.4) * Math.cos(z * 0.012 - 0.3) * 5.2 +
    Math.sin((x + z) * 0.0072 + 1.1) * 3.8 +
    Math.cos((x - z * 0.8) * 0.018) * 1.4;

  // Légère élévation vers l'extrême périphérie pour encadrer la cuvette
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rim = smoothstep(380, 620, edgeDist) * 18;

  // Légère surélévation au sud-ouest (campagne vallonnée)
  const ruralBias =
    smoothstep(40, -260, x) * 3.5 + smoothstep(-20, 280, z) * 3.0;

  const base = 0.85 + (Math.max(-0.5, hills + 3.0) + ruralBias) * flatFactor + rim;
  return base;
}

/**
 * Définit le réseau routier sous forme de polylignes.
 */
function buildRoads() {
  return [
    // Avenue principale Est-Ouest (passe près de la zone sûre)
    {
      id: 'main_ew',
      width: 14,
      paved: true,
      points: [
        { x: -460, z: 26 },
        { x: -160, z: 28 },
        { x: -30, z: 30 },
        { x: 130, z: 18 },
        { x: 260, z: 10 },
        { x: 460, z: 6 },
      ],
    },
    // Avenue principale Nord-Sud
    {
      id: 'main_ns',
      width: 14,
      paved: true,
      points: [
        { x: -24, z: -460 },
        { x: -28, z: -180 },
        { x: -30, z: 30 },
        { x: -40, z: 180 },
        { x: -55, z: 460 },
      ],
    },
    // Rue urbaine Nord
    {
      id: 'urban_n1',
      width: 11,
      paved: true,
      points: [
        { x: -28, z: -120 },
        { x: 110, z: -120 },
        { x: 250, z: -120 },
        { x: 420, z: -120 },
      ],
    },
    // Rue urbaine Extrême Nord
    {
      id: 'urban_n2',
      width: 10,
      paved: true,
      points: [
        { x: -26, z: -255 },
        { x: 120, z: -255 },
        { x: 260, z: -255 },
        { x: 390, z: -255 },
      ],
    },
    // Axe vertical urbain central
    {
      id: 'urban_e1',
      width: 11,
      paved: true,
      points: [
        { x: 125, z: -380 },
        { x: 125, z: -120 },
        { x: 125, z: 18 },
        { x: 120, z: 210 },
      ],
    },
    // Axe vertical urbain est
    {
      id: 'urban_e2',
      width: 10,
      paved: true,
      points: [
        { x: 265, z: -360 },
        { x: 265, z: -120 },
        { x: 265, z: 10 },
        { x: 260, z: 180 },
      ],
    },
    // Chemin rural sud-ouest
    {
      id: 'rural_sw',
      width: 9,
      paved: false,
      points: [
        { x: -390, z: 280 },
        { x: -265, z: 215 },
        { x: -165, z: 140 },
        { x: -40, z: 165 },
      ],
    },
    // Chemin rural nord-ouest
    {
      id: 'rural_nw',
      width: 8,
      paved: false,
      points: [
        { x: -410, z: -185 },
        { x: -275, z: -150 },
        { x: -140, z: -145 },
        { x: -28, z: -120 },
      ],
    },
    // Liaison sud-est
    {
      id: 'rural_se',
      width: 9,
      paved: false,
      points: [
        { x: -45, z: 215 },
        { x: 120, z: 210 },
        { x: 260, z: 180 },
        { x: 400, z: 230 },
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
 * Génère l'intégralité du layout de Saint-Val (bâtiments, routes, champs, arbres,
 * bastions de la zone sûre, points de spawn).
 */
export function generateWorldLayout(seed = 130042) {
  const rng = createRng(seed);
  const roads = buildRoads();
  const buildings = [];
  let nextId = 1;

  const canPlaceBuilding = (cand, roadPad = 5.5, bldPad = 4.5, safePad = 8) => {
    const halfDiag = Math.hypot(cand.w, cand.d) * 0.5;
    // Hors zone sûre (le centre reste dégagé pour civils & militaires)
    const dSafe = Math.hypot(cand.x - SAFE_ZONE.x, cand.z - SAFE_ZONE.z);
    if (dSafe < SAFE_ZONE.radius + halfDiag + safePad) return false;

    // Dans les limites jouables
    if (
      Math.abs(cand.x) > MAP_HALF_SIZE - 45 ||
      Math.abs(cand.z) > MAP_HALF_SIZE - 45
    ) {
      return false;
    }

    // Dégagement des routes
    const corners = [
      [cand.x, cand.z],
      [cand.x - cand.w * 0.5, cand.z - cand.d * 0.5],
      [cand.x + cand.w * 0.5, cand.z - cand.d * 0.5],
      [cand.x - cand.w * 0.5, cand.z + cand.d * 0.5],
      [cand.x + cand.w * 0.5, cand.z + cand.d * 0.5],
    ];
    for (const [cx, cz] of corners) {
      if (distanceToRoads(cx, cz, roads) < roadPad) return false;
    }

    for (const existing of buildings) {
      if (rectsOverlap(cand, existing, bldPad)) return false;
    }
    return true;
  };

  const pushBuilding = (spec) => {
    const baseY = getTerrainHeight(spec.x, spec.z) - 0.6;
    const b = {
      id: `bld_${nextId++}`,
      x: spec.x,
      z: spec.z,
      w: spec.w,
      d: spec.d,
      h: spec.h,
      baseY,
      maxY: baseY + spec.h,
      zone: spec.zone,
      kind: spec.kind,
      color: spec.color,
      roofColor: spec.roofColor,
    };
    buildings.push(b);
    return b;
  };

  // --- 1. Îlots urbains (quartier nord-est de Saint-Val) ---
  const urbanBlocks = [
    { x0: 8, x1: 108, z0: -102, z1: -10, maxH: 22 },
    { x0: 146, x1: 248, z0: -102, z1: -10, maxH: 28 },
    { x0: 286, x1: 382, z0: -102, z1: -12, maxH: 20 },
    { x0: 8, x1: 108, z0: -238, z1: -138, maxH: 26 },
    { x0: 146, x1: 248, z0: -238, z1: -138, maxH: 32 },
    { x0: 286, x1: 375, z0: -238, z1: -138, maxH: 18 },
    { x0: 146, x1: 246, z0: 36, z1: 132, maxH: 17 },
  ];

  // Église emblématique sur la bordure ouest du quartier urbain
  const churchCand = { x: 46, z: -55, w: 18, d: 28, h: 24 };
  if (canPlaceBuilding(churchCand, 4, 4, 6)) {
    pushBuilding({
      ...churchCand,
      zone: 'urban',
      kind: 'church',
      color: 0xc9c0b2,
      roofColor: 0x4b4e57,
    });
  }

  const urbanColors = [0x9c9a92, 0xb2a696, 0x8e9396, 0xa89b8d, 0x7e8388];
  const urbanRoofs = [0x4c5156, 0x5c5852, 0x464b52];

  for (const blk of urbanBlocks) {
    const attempts = 20;
    for (let i = 0; i < attempts; i++) {
      const isApt = rng() < 0.58;
      const w = isApt ? 16 + rng() * 14 : 12 + rng() * 10;
      const d = isApt ? 16 + rng() * 14 : 12 + rng() * 10;
      const h = isApt ? 14 + rng() * (blk.maxH - 12) : 7 + rng() * 6;
      const x = blk.x0 + w * 0.5 + rng() * Math.max(1, blk.x1 - blk.x0 - w);
      const z = blk.z0 + d * 0.5 + rng() * Math.max(1, blk.z1 - blk.z0 - d);
      const cand = { x, z, w, d, h };
      if (canPlaceBuilding(cand, 4.5, 4.2, 6)) {
        pushBuilding({
          ...cand,
          zone: 'urban',
          kind: isApt ? 'apartment' : 'shop',
          color: urbanColors[Math.floor(rng() * urbanColors.length)],
          roofColor: urbanRoofs[Math.floor(rng() * urbanRoofs.length)],
        });
      }
    }
  }

  // --- 2. Fermes, granges et silos de campagne (ouest / sud / nord-ouest) ---
  const farmClusters = [
    { x: -245, z: 145 },
    { x: -305, z: -65 },
    { x: -195, z: -265 },
    { x: -175, z: 280 },
    { x: -335, z: 265 },
    { x: 42, z: 165 },
    { x: 240, z: 255 },
  ];

  const ruralColors = [0xc2b29b, 0xb8a38d, 0xa89d8b, 0xcabca4];
  const ruralRoofs = [0x8b4636, 0x733b2e, 0x5c4738, 0x6e4f3c];

  for (const fc of farmClusters) {
    // Grange principale
    const barn = { x: fc.x, z: fc.z, w: 20 + rng() * 6, d: 12 + rng() * 4, h: 8.5 + rng() * 2.5 };
    if (canPlaceBuilding(barn, 5, 4, 10)) {
      pushBuilding({
        ...barn,
        zone: 'rural',
        kind: 'barn',
        color: 0x8f5243,
        roofColor: 0x4b3b34,
      });
    }
    // Corps de ferme
    const fh = {
      x: fc.x + (rng() > 0.5 ? 24 : -24),
      z: fc.z + (rng() - 0.5) * 28,
      w: 13 + rng() * 4,
      d: 11 + rng() * 4,
      h: 7 + rng() * 3,
    };
    if (canPlaceBuilding(fh, 5, 4, 10)) {
      pushBuilding({
        ...fh,
        zone: 'rural',
        kind: 'farmhouse',
        color: ruralColors[Math.floor(rng() * ruralColors.length)],
        roofColor: ruralRoofs[Math.floor(rng() * ruralRoofs.length)],
      });
    }
    // Silo cylindrique (approximé en AABB carré)
    if (rng() < 0.72) {
      const silo = {
        x: fc.x + (rng() > 0.5 ? 16 : -16),
        z: fc.z + (rng() > 0.5 ? 14 : -14),
        w: 7,
        d: 7,
        h: 15 + rng() * 5,
      };
      if (canPlaceBuilding(silo, 4, 3, 10)) {
        pushBuilding({
          ...silo,
          zone: 'rural',
          kind: 'silo',
          color: 0x9aa0a6,
          roofColor: 0x6f757c,
        });
      }
    }
  }

  // Petites maisons rurales isolées
  for (let i = 0; i < 42; i++) {
    const x = -380 + rng() * 420;
    const z = -340 + rng() * 680;
    // Éviter de surcharger le quartier urbain déjà peuplé
    if (x > -20 && z < 40) continue;
    const cand = {
      x,
      z,
      w: 9 + rng() * 5,
      d: 8 + rng() * 5,
      h: 5.5 + rng() * 3.0,
    };
    if (canPlaceBuilding(cand, 6.5, 9, 14)) {
      pushBuilding({
        ...cand,
        zone: 'rural',
        kind: 'farmhouse',
        color: ruralColors[Math.floor(rng() * ruralColors.length)],
        roofColor: ruralRoofs[Math.floor(rng() * ruralRoofs.length)],
      });
    }
  }

  // --- 3. Champs cultivés en campagne ---
  const fields = [
    { x: -240, z: -20, w: 120, d: 88, color: 0x6b6f3b },
    { x: -290, z: 110, w: 110, d: 78, color: 0x857540 },
    { x: -165, z: 225, w: 96, d: 74, color: 0x556436 },
    { x: -240, z: -210, w: 130, d: 95, color: 0x7d6c3d },
    { x: -140, z: -320, w: 125, d: 84, color: 0x5d683b },
    { x: -320, z: 320, w: 135, d: 92, color: 0x726438 },
    { x: 55, z: 270, w: 125, d: 88, color: 0x646e38 },
    { x: 255, z: 300, w: 130, d: 80, color: 0x807241 },
    { x: 350, z: 115, w: 90, d: 96, color: 0x546236 },
  ];

  // --- 4. Arbres (haies rurales, lisières, parcs urbains) ---
  const trees = [];
  for (let i = 0; i < 240 && trees.length < 145; i++) {
    const x = -430 + rng() * 860;
    const z = -430 + rng() * 860;
    const dSafe = Math.hypot(x - SAFE_ZONE.x, z - SAFE_ZONE.z);
    if (dSafe < SAFE_ZONE.radius + 10) continue;
    if (distanceToRoads(x, z, roads) < 5.2) continue;

    // Moins d'arbres en plein centre urbain dense
    if (x > 5 && x < 340 && z < 15 && z > -260 && rng() < 0.72) continue;

    let blocked = false;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 4.5 && Math.abs(z - b.z) < b.d * 0.5 + 4.5) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    trees.push({
      x,
      z,
      y: getTerrainHeight(x, z),
      scale: 0.8 + rng() * 0.65,
      pine: rng() < 0.45,
    });
  }

  // --- 5. Bastions défensifs de la Zone Sûre ---
  const safeZonePosts = [];
  const postAngles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75];
  for (let i = 0; i < postAngles.length; i++) {
    const a = postAngles[i];
    const px = SAFE_ZONE.x + Math.cos(a) * (SAFE_ZONE.radius - 11);
    const pz = SAFE_ZONE.z + Math.sin(a) * (SAFE_ZONE.radius - 11);
    safeZonePosts.push({
      id: `post_${i + 1}`,
      x: px,
      z: pz,
      y: getTerrainHeight(px, pz),
      angle: a,
    });
  }

  // --- 6. Points de spawn nommés ---
  const spawnPoints = {
    rural_west: { x: -375, z: 36, spread: 48 },
    rural_south: { x: -65, z: 365, spread: 56 },
    north_road: { x: -24, z: -365, spread: 44 },
    urban_north: { x: 185, z: -335, spread: 52 },
    urban_east: { x: 355, z: -72, spread: 48 },
    east_road: { x: 395, z: 8, spread: 24 },
    south_road: { x: -50, z: 390, spread: 26 },
    heli_ne: { x: 430, z: -390, spread: 30 },
    heli_sw: { x: -430, z: 360, spread: 30 },
  };

  return {
    roads,
    buildings,
    fields,
    trees,
    safeZonePosts,
    spawnPoints,
  };
}

/**
 * Vérifie si un point (x, z) se trouve à l'intérieur d'un bâtiment (+ marge).
 */
export function pointInBuilding(x, z, buildings, margin = 0) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      Math.abs(x - b.x) <= b.w * 0.5 + margin &&
      Math.abs(z - b.z) <= b.d * 0.5 + margin
    ) {
      return b;
    }
  }
  return null;
}

/**
 * Repousse proprement une unité au sol hors des bâtiments.
 */
export function pushOutOfBuildings(x, z, radius, buildings) {
  let outX = x;
  let outZ = z;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const hw = b.w * 0.5 + radius;
    const hd = b.d * 0.5 + radius;
    const dx = outX - b.x;
    const dz = outZ - b.z;
    if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
      const penX = hw - Math.abs(dx);
      const penZ = hd - Math.abs(dz);
      if (penX < penZ) {
        outX += dx >= 0 ? penX : -penX;
      } else {
        outZ += dz >= 0 ? penZ : -penZ;
      }
    }
  }
  return { x: outX, z: outZ };
}

/**
 * Test exact segment 3D contre AABB de tous les bâtiments (méthode des dalles / slabs).
 * Retourne la collision la plus proche { t, point, normal, building } ou null.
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

    // Axe X
    if (Math.abs(dx) < 1e-8) {
      if (p0.x < minX || p0.x > maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - p0.x) * inv;
      let t2 = (maxX - p0.x) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = sign;
        ny = 0;
        nz = 0;
      }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Axe Y
    if (Math.abs(dy) < 1e-8) {
      if (p0.y < minY || p0.y > maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - p0.y) * inv;
      let t2 = (maxY - p0.y) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = 0;
        ny = sign;
        nz = 0;
      }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Axe Z
    if (Math.abs(dz) < 1e-8) {
      if (p0.z < minZ || p0.z > maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - p0.z) * inv;
      let t2 = (maxZ - p0.z) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = 0;
        ny = 0;
        nz = sign;
      }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (tmin >= 0 && tmin <= 1 && tmin < bestT) {
      bestT = tmin;
      bestHit = {
        t: tmin,
        point: {
          x: p0.x + dx * tmin,
          y: p0.y + dy * tmin,
          z: p0.z + dz * tmin,
        },
        normal: { x: nx, y: ny, z: nz },
        building: b,
      };
    }
  }

  return bestHit;
}

/**
 * Raycast complet caméra/optique contre les bâtiments et le relief du terrain.
 */
export function raycastWorld(origin, dir, buildings, maxDist = 1400) {
  const step = 12;
  let prev = { x: origin.x, y: origin.y, z: origin.z };
  let prevDist = 0;

  for (let d = step; d <= maxDist; d += step) {
    const curr = {
      x: origin.x + dir.x * d,
      y: origin.y + dir.y * d,
      z: origin.z + dir.z * d,
    };

    const bHit = segmentHitsBuilding(prev, curr, buildings);
    const groundY = getTerrainHeight(curr.x, curr.z);
    const hitsGround = curr.y <= groundY;

    if (bHit && hitsGround) {
      const gDist = d;
      const bDist = prevDist + bHit.t * step;
      if (bDist <= gDist) {
        return {
          point: bHit.point,
          dist: bDist,
          hitType: 'building',
          building: bHit.building,
        };
      }
    } else if (bHit) {
      return {
        point: bHit.point,
        dist: prevDist + bHit.t * step,
        hitType: 'building',
        building: bHit.building,
      };
    }

    if (hitsGround) {
      // Raffinement binaire entre prevDist et d
      let lo = prevDist;
      let hi = d;
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) * 0.5;
        const mx = origin.x + dir.x * mid;
        const my = origin.y + dir.y * mid;
        const mz = origin.z + dir.z * mid;
        if (my <= getTerrainHeight(mx, mz)) hi = mid;
        else lo = mid;
      }
      const fx = origin.x + dir.x * hi;
      const fz = origin.z + dir.z * hi;
      return {
        point: { x: fx, y: getTerrainHeight(fx, fz), z: fz },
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
