// Balistique AC-130 (JS pur, sans Three.js)
// Inclut gravité, traînée quadratique simplifiée, héritage de vitesse avion,
// dispersion conique, collision bâtiments (AABB) / sol et détonation de proximité hélico.

import { BALLISTICS } from './config.js';
import { getTerrainHeight, segmentHitsBuilding } from './terrain.js';

function normalize(v) {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= 1e-8) return { x: 0, y: -1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function integrateZeroDispersion(muzzlePos, dir, aircraftVel, v0, maxT, stepDt = 0.04, targetY = 0) {
  const inh = BALLISTICS.aircraftVelInheritance;
  let px = muzzlePos.x;
  let py = muzzlePos.y;
  let pz = muzzlePos.z;
  let vx = dir.x * v0 + aircraftVel.x * inh;
  let vy = dir.y * v0 + aircraftVel.y * inh;
  let vz = dir.z * v0 + aircraftVel.z * inh;

  const g = BALLISTICS.gravity;
  const drag = BALLISTICS.drag;
  const points = [{ x: px, y: py, z: pz }];

  let t = 0;
  while (t < maxT) {
    const dt = Math.min(stepDt, maxT - t);
    const prevY = py;
    const speed = Math.hypot(vx, vy, vz);
    const dragFactor = Math.max(0, 1 - drag * speed * dt);
    vx *= dragFactor;
    vy = (vy - g * dt) * dragFactor;
    vz *= dragFactor;
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    t += dt;
    points.push({ x: px, y: py, z: pz });

    if (py <= targetY && t > 0.05 && prevY > targetY) {
      const frac = (prevY - targetY) / Math.max(1e-5, prevY - py);
      const prev = points[points.length - 2];
      return {
        x: prev.x + (px - prev.x) * frac,
        y: targetY,
        z: prev.z + (pz - prev.z) * frac,
        t: t - dt + dt * frac,
        points,
      };
    }
  }

  return { x: px, y: py, z: pz, t, points };
}

/**
 * Résout itérativement la direction de tir pour que le projectile sans dispersion
 * (soumis à gravité, traînée et héritage de vitesse avion) atteigne `targetPos`.
 * Vérifie aussi si un bâtiment intercepte la trajectoire balistique courbe.
 */
export function solveBallisticAim(muzzlePos, aircraftVel, targetPos, weaponSpec, buildings = []) {
  const dx0 = targetPos.x - muzzlePos.x;
  const dy0 = targetPos.y - muzzlePos.y;
  const dz0 = targetPos.z - muzzlePos.z;
  const slantDist = Math.hypot(dx0, dy0, dz0);
  const v0 = weaponSpec.v0;
  const inh = BALLISTICS.aircraftVelInheritance;

  let tof = Math.max(0.08, slantDist / v0);
  let aimX = targetPos.x;
  let aimY = targetPos.y;
  let aimZ = targetPos.z;
  let launchDir = normalize({ x: dx0, y: dy0, z: dz0 });

  // 5 itérations point fixe sur la trajectoire intégrée réelle (gravité + traînée + héritage)
  for (let i = 0; i < 5; i++) {
    // Vecteur initial compensant la dérive d'héritage avion et la gravité estimée
    const rx = aimX - muzzlePos.x - aircraftVel.x * inh * tof;
    const ry = aimY - muzzlePos.y - aircraftVel.y * inh * tof + 0.5 * BALLISTICS.gravity * tof * tof;
    const rz = aimZ - muzzlePos.z - aircraftVel.z * inh * tof;
    launchDir = normalize({ x: rx, y: ry, z: rz });

    const sim = integrateZeroDispersion(
      muzzlePos,
      launchDir,
      aircraftVel,
      v0,
      Math.min(BALLISTICS.maxFlightTime, tof + 1.2),
      0.035,
      targetPos.y
    );

    const errX = targetPos.x - sim.x;
    const errY = targetPos.y - sim.y;
    const errZ = targetPos.z - sim.z;

    tof = Math.max(0.06, sim.t);
    aimX += errX * 0.92;
    aimY += errY * 0.5;
    aimZ += errZ * 0.92;

    if (Math.hypot(errX, errZ) < 0.25 && Math.abs(errY) < 0.4) break;
  }

  // Vérification d'obstruction courbe le long de 12 segments échantillonnés
  let obstructed = false;
  let obstructionPoint = null;
  let obstructionBuilding = null;

  if (buildings && buildings.length > 0) {
    const checkSim = integrateZeroDispersion(
      muzzlePos,
      launchDir,
      aircraftVel,
      v0,
      Math.max(0.05, tof - 0.02),
      Math.max(0.05, tof / 12),
      -999
    );
    const pts = checkSim.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const hit = segmentHitsBuilding(pts[i], pts[i + 1], buildings);
      if (hit) {
        const dToTarget = Math.hypot(
          hit.point.x - targetPos.x,
          hit.point.y - targetPos.y,
          hit.point.z - targetPos.z
        );
        // Ignorer si la collision est littéralement le point visé (ex: toit d'un immeuble)
        if (dToTarget > 2.2) {
          obstructed = true;
          obstructionPoint = hit.point;
          obstructionBuilding = hit.building;
        }
        break;
      }
    }
  }

  return {
    dir: launchDir,
    tof,
    slantDist,
    obstructed,
    obstructionPoint,
    obstructionBuilding,
  };
}

function randomConeOffset(maxRad, rng) {
  // Distribution concentrée au centre (somme de 2 uniformes)
  const r = ((rng() + rng()) * 0.5) * maxRad;
  const theta = rng() * Math.PI * 2;
  return { u: Math.cos(theta) * r, v: Math.sin(theta) * r };
}

/**
 * Crée un état de projectile balistique avec dispersion angulaire légère.
 */
export function createProjectile({
  id,
  weaponKey,
  muzzlePos,
  dir,
  aircraftVel,
  weaponSpec,
  spreadMult = 1.0,
  rng = Math.random,
}) {
  // Base orthonormée autour de dir
  const up = Math.abs(dir.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const right = normalize({
    x: dir.y * up.z - dir.z * up.y,
    y: dir.z * up.x - dir.x * up.z,
    z: dir.x * up.y - dir.y * up.x,
  });
  const orthoUp = normalize({
    x: right.y * dir.z - right.z * dir.y,
    y: right.z * dir.x - right.x * dir.z,
    z: right.x * dir.y - right.y * dir.x,
  });

  const spread = weaponSpec.spreadRad * spreadMult;
  const off = randomConeOffset(spread, rng);
  const finalDir = normalize({
    x: dir.x + right.x * off.u + orthoUp.x * off.v,
    y: dir.y + right.y * off.u + orthoUp.y * off.v,
    z: dir.z + right.z * off.u + orthoUp.z * off.v,
  });

  const inh = BALLISTICS.aircraftVelInheritance;
  const vx = finalDir.x * weaponSpec.v0 + aircraftVel.x * inh;
  const vy = finalDir.y * weaponSpec.v0 + aircraftVel.y * inh;
  const vz = finalDir.z * weaponSpec.v0 + aircraftVel.z * inh;

  return {
    id,
    weaponKey,
    x: muzzlePos.x,
    y: muzzlePos.y,
    z: muzzlePos.z,
    prevX: muzzlePos.x,
    prevY: muzzlePos.y,
    prevZ: muzzlePos.z,
    vx,
    vy,
    vz,
    age: 0,
    alive: true,
    spec: weaponSpec,
  };
}

/**
 * Avance un projectile avec sous-pas, traînée, gravité, proximité hélico,
 * collisions bâtiments AABB et sol.
 */
export function stepProjectile(proj, dt, buildings, helicopters = []) {
  if (!proj.alive) return null;

  const subSteps = dt > 0.025 ? 2 : 1;
  const h = dt / subSteps;
  const g = BALLISTICS.gravity;
  const drag = BALLISTICS.drag;
  const proxR = proj.spec.proximityRadius || 0;

  proj.prevX = proj.x;
  proj.prevY = proj.y;
  proj.prevZ = proj.z;

  for (let s = 0; s < subSteps; s++) {
    const p0 = { x: proj.x, y: proj.y, z: proj.z };

    const speed = Math.hypot(proj.vx, proj.vy, proj.vz);
    const dragFactor = Math.max(0, 1 - drag * speed * h);
    proj.vx *= dragFactor;
    proj.vy = (proj.vy - g * h) * dragFactor;
    proj.vz *= dragFactor;

    proj.x += proj.vx * h;
    proj.y += proj.vy * h;
    proj.z += proj.vz * h;
    proj.age += h;

    const p1 = { x: proj.x, y: proj.y, z: proj.z };

    // 1. Proximité aérienne contre hélicoptères rebelles
    if (proxR > 0 && helicopters && helicopters.length > 0) {
      for (let i = 0; i < helicopters.length; i++) {
        const heli = helicopters[i];
        if (!heli.alive || heli.crashing) continue;
        const d = Math.hypot(proj.x - heli.x, proj.y - heli.y, proj.z - heli.z);
        if (d <= proxR) {
          proj.alive = false;
          return {
            hitPos: { x: proj.x, y: proj.y, z: proj.z },
            hitType: 'airburst',
            targetId: heli.id,
            building: null,
          };
        }
      }
    }

    // 2. Collision exacte avec bâtiments
    if (buildings && buildings.length > 0) {
      const bHit = segmentHitsBuilding(p0, p1, buildings);
      if (bHit) {
        proj.alive = false;
        proj.x = bHit.point.x;
        proj.y = bHit.point.y;
        proj.z = bHit.point.z;
        return {
          hitPos: bHit.point,
          hitType: 'building',
          targetId: null,
          building: bHit.building,
        };
      }
    }

    // 3. Collision avec le terrain
    const groundY = getTerrainHeight(proj.x, proj.z);
    if (proj.y <= groundY) {
      const frac =
        p0.y > groundY ? (p0.y - groundY) / Math.max(1e-5, p0.y - proj.y) : 1;
      const hx = p0.x + (p1.x - p0.x) * frac;
      const hz = p0.z + (p1.z - p0.z) * frac;
      const hy = getTerrainHeight(hx, hz);
      proj.alive = false;
      proj.x = hx;
      proj.y = hy;
      proj.z = hz;
      return {
        hitPos: { x: hx, y: hy, z: hz },
        hitType: 'ground',
        targetId: null,
        building: null,
      };
    }

    // 4. Durée de vie maximale
    if (proj.age >= BALLISTICS.maxFlightTime) {
      proj.alive = false;
      return null;
    }
  }

  return null;
}

/**
 * Calcule les dégâts de souffle (splash) selon la distance, l'armure et le rayon amélioré.
 */
export function computeSplashDamage(dist, weaponSpec, armorType, splashMult = 1.0) {
  const effectiveRadius = weaponSpec.aoeRadius * splashMult;
  if (dist > effectiveRadius) return 0;

  const mult = weaponSpec.armorMult[armorType] ?? 1.0;
  // Coup direct quasi-ponctuel
  if (dist <= Math.max(1.3, effectiveRadius * 0.16)) {
    return weaponSpec.directDamage * mult;
  }
  const t = 1 - dist / effectiveRadius;
  const falloff = 0.25 + 0.75 * t * t;
  return weaponSpec.splashDamage * falloff * mult;
}
