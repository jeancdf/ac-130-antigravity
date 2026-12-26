// Unités 3D articulées avec signatures thermiques authentiques :
// - Humains animés (jambes/bras oscillants, posture coureur, arme portée, strobes IR alliés)
// - Véhicules multi-pièces (APC 8x8 déployant 4 rebelles, char à tourelle + pot d'échappement chaud,
//   hélicoptère avec crash en spirale, camion lanceur SAM avec radar et verrouillage missile)

import * as THREE from '../vendor/three.module.min.js';
import { MAP_HALF_SIZE, RIVER_HALF_WIDTH, RULES, SAFE_ZONE, UNIT_STATS } from './config.js';
import { getRiverCenterX, getTerrainHeight, pushOutOfBuildings } from './terrain.js';
import { applyThermal } from './thermal.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class EntityManager {
  constructor(scene, layout, projectileMgr) {
    this.scene = scene;
    this.layout = layout;
    this.projectileMgr = projectileMgr;
    this.opticsMode = 'WHOT';

    this.units = [];
    this.wrecks = [];
    this.nextId = 1;
    this.time = 0;

    // Géométries partagées haute lisibilité
    this.torsoGeo = new THREE.BoxGeometry(0.95, 1.35, 0.55);
    this.headGeo = new THREE.SphereGeometry(0.36, 7, 6);
    this.limbGeo = new THREE.BoxGeometry(0.32, 0.95, 0.32);
    this.gunGeo = new THREE.BoxGeometry(0.18, 0.22, 1.15);
    this.strobeGeo = new THREE.SphereGeometry(0.45, 6, 5);
    this.chuteGeo = new THREE.SphereGeometry(3.8, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);

    this._initSharedMaterials();
  }

  _initSharedMaterials() {
    this.mats = {
      civBody: applyThermal(new THREE.MeshLambertMaterial({ color: 0xe6f0fa }), { heat: 0.96, detail: 0.15, light: 0.2 }),
      civSkin: applyThermal(new THREE.MeshLambertMaterial({ color: 0xf2c9a6 }), { heat: 1.12, detail: 0.1, light: 0.15 }),
      allyBody: applyThermal(new THREE.MeshLambertMaterial({ color: 0x4b7454 }), { heat: 0.88, detail: 0.15, light: 0.2 }),
      allyGear: applyThermal(new THREE.MeshLambertMaterial({ color: 0x2d382f }), { heat: 0.45, detail: 0.1, light: 0.2 }),
      allyStrobe: applyThermal(new THREE.MeshBasicMaterial({ color: 0x8dffcf }), { heat: 2.15, detail: 0, light: 0, pulse: 7.5 }),
      zSlow: applyThermal(new THREE.MeshLambertMaterial({ color: 0x8f6659 }), { heat: 0.88, detail: 0.22, light: 0.2 }),
      zFast: applyThermal(new THREE.MeshLambertMaterial({ color: 0xb8524a }), { heat: 1.05, detail: 0.2, light: 0.18 }),
      mutant: applyThermal(new THREE.MeshLambertMaterial({ color: 0xaa2e49 }), { heat: 1.32, detail: 0.18, light: 0.16 }),
      rebelBody: applyThermal(new THREE.MeshLambertMaterial({ color: 0x6b5c49 }), { heat: 0.98, detail: 0.18, light: 0.2 }),
      rebelDark: applyThermal(new THREE.MeshLambertMaterial({ color: 0x2d2926 }), { heat: 0.42, detail: 0.1, light: 0.15 }),
      vehHull: applyThermal(new THREE.MeshLambertMaterial({ color: 0x5c5749 }), { heat: 0.72, detail: 0.22, light: 0.24 }),
      vehHot: applyThermal(new THREE.MeshLambertMaterial({ color: 0x3b3532 }), { heat: 1.48, detail: 0.08, light: 0.12 }), // moteur/échappement chaud
      vehWheel: applyThermal(new THREE.MeshLambertMaterial({ color: 0x1e2022 }), { heat: 0.35, detail: 0.1, light: 0.2 }),
      samRadar: applyThermal(new THREE.MeshLambertMaterial({ color: 0x8c8778 }), { heat: 1.05, detail: 0.15, light: 0.22 }),
      chute: applyThermal(new THREE.MeshLambertMaterial({ color: 0xdff5e8, side: THREE.DoubleSide }), { heat: 0.55, detail: 0.1, light: 0.25 }),
      wreck: applyThermal(new THREE.MeshLambertMaterial({ color: 0x23201e }), { heat: 1.25, detail: 0.2, light: 0.15 }),
    };
  }

  reset() {
    for (const u of this.units) this.scene.remove(u.mesh);
    for (const w of this.wrecks) this.scene.remove(w.group);
    this.units = [];
    this.wrecks = [];
    this.nextId = 1;
  }

  setOpticsMode(mode) {
    this.opticsMode = mode;
  }

  _buildHumanoid(bodyMat, headMat, opts = {}) {
    const group = new THREE.Group();

    const torso = new THREE.Mesh(this.torsoGeo, bodyMat);
    torso.position.y = 1.65;
    torso.castShadow = true;
    if (opts.lean) torso.rotation.x = opts.lean;
    group.add(torso);

    const head = new THREE.Mesh(this.headGeo, headMat);
    head.position.set(0, 2.58, opts.lean ? 0.22 : 0);
    group.add(head);

    const legL = new THREE.Mesh(this.limbGeo, bodyMat);
    legL.position.set(-0.24, 0.55, 0);
    const legR = new THREE.Mesh(this.limbGeo, bodyMat);
    legR.position.set(0.24, 0.55, 0);
    group.add(legL, legR);

    const armL = new THREE.Mesh(this.limbGeo, headMat);
    armL.scale.set(0.82, 0.85, 0.82);
    armL.position.set(-0.62, 1.65, 0);
    const armR = new THREE.Mesh(this.limbGeo, headMat);
    armR.scale.set(0.82, 0.85, 0.82);
    armR.position.set(0.62, 1.65, 0);
    group.add(armL, armR);

    if (opts.hasGun) {
      const gun = new THREE.Mesh(this.gunGeo, this.mats.rebelDark);
      gun.position.set(0.35, 1.72, 0.65);
      group.add(gun);
    }

    let strobe = null;
    if (opts.strobe) {
      strobe = new THREE.Mesh(this.strobeGeo, this.mats.allyStrobe);
      strobe.position.y = 3.25;
      group.add(strobe);
    }

    let chute = null;
    if (opts.chute) {
      chute = new THREE.Mesh(this.chuteGeo, this.mats.chute);
      chute.position.y = 6.4;
      group.add(chute);
    }

    group.scale.setScalar(opts.scale || 1.35);
    return { group, legL, legR, armL, armR, strobe, chute };
  }

  _buildUnitMesh(type) {
    if (type === 'civilian') {
      return this._buildHumanoid(this.mats.civBody, this.mats.civSkin, { scale: 1.35 });
    }
    if (type === 'military' || type === 'paratrooper') {
      return this._buildHumanoid(this.mats.allyBody, this.mats.allyGear, {
        hasGun: true,
        strobe: true,
        chute: type === 'paratrooper',
        scale: 1.45,
      });
    }
    if (type === 'zombie_slow') {
      return this._buildHumanoid(this.mats.zSlow, this.mats.civSkin, { lean: 0.14, scale: 1.35 });
    }
    if (type === 'zombie_fast') {
      return this._buildHumanoid(this.mats.zFast, this.mats.civSkin, { lean: 0.36, scale: 1.38 });
    }
    if (type === 'rebel_infantry') {
      return this._buildHumanoid(this.mats.rebelBody, this.mats.rebelDark, { hasGun: true, scale: 1.4 });
    }
    if (type === 'mutant') {
      const h = this._buildHumanoid(this.mats.mutant, this.mats.mutant, { lean: 0.22, scale: 2.8 });
      const hump = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.9), this.mats.mutant);
      hump.position.set(0, 2.25, -0.15);
      h.group.add(hump);
      return h;
    }

    const group = new THREE.Group();
    let turret = null;
    let mainRotor = null;
    let tailRotor = null;
    let radar = null;

    if (type === 'rebel_apc') {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.3, 8.2), this.mats.vehHull);
      hull.position.y = 1.65;
      hull.castShadow = true;
      group.add(hull);

      // Bloc moteur brûlant (signature thermique très nette)
      const eng = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.5, 2.2), this.mats.vehHot);
      eng.position.set(0, 2.75, 2.2);
      group.add(eng);

      // 8 roues
      for (const z of [-2.8, -1.0, 1.0, 2.8]) {
        for (const s of [-2.15, 2.15]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.55, 8), this.mats.vehWheel);
          w.rotation.z = Math.PI * 0.5;
          w.position.set(s, 0.75, z);
          group.add(w);
        }
      }

      turret = new THREE.Group();
      turret.position.set(0, 3.05, -0.5);
      turret.add(new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.05, 2.2), this.mats.vehHull));
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 3.6), this.mats.vehWheel);
      barrel.position.set(0, 0, 2.2);
      turret.add(barrel);
      group.add(turret);
    } else if (type === 'rebel_tank') {
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.1, 9.8), this.mats.vehHull);
      chassis.position.y = 1.6;
      chassis.castShadow = true;
      group.add(chassis);

      // Chenilles + jupes latérales
      for (const s of [-3.0, 3.0]) {
        const track = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.35, 9.4), this.mats.vehWheel);
        track.position.set(s, 0.75, 0);
        group.add(track);
      }

      // Plage arrière moteur très chaude en IR
      const eng = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.65, 2.8), this.mats.vehHot);
      eng.position.set(0, 2.65, -2.9);
      group.add(eng);

      turret = new THREE.Group();
      turret.position.set(0, 3.1, 0.3);
      const tMesh = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.45, 4.6), this.mats.vehHull);
      tMesh.castShadow = true;
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 7.2, 8), this.mats.vehWheel);
      gun.rotation.x = Math.PI * 0.5;
      gun.position.set(0, 0.1, 5.2);
      turret.add(tMesh, gun);
      group.add(turret);
    } else if (type === 'rebel_sam') {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.8, 8.6), this.mats.vehHull);
      bed.position.y = 1.4;
      bed.castShadow = true;
      group.add(bed);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.4, 2.8), this.mats.vehHot);
      cab.position.set(0, 2.3, 2.7);
      group.add(cab);

      // Rampe double de missiles sol-air inclinée
      const rack = new THREE.Group();
      rack.position.set(0, 2.9, -1.6);
      rack.rotation.x = -0.58;
      for (const s of [-0.95, 0.95]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 5.2, 8), this.mats.samRadar);
        tube.rotation.x = Math.PI * 0.5;
        tube.position.set(s, 0, 0);
        rack.add(tube);
      }
      group.add(rack);

      radar = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 0.4), this.mats.samRadar);
      radar.position.set(0, 4.5, -0.1);
      group.add(radar);
    } else if (type === 'rebel_heli') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 9.2), this.mats.vehHull);
      body.castShadow = true;
      group.add(body);
      const turbine = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 3.0), this.mats.vehHot);
      turbine.position.set(0, 1.3, 0);
      group.add(turbine);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.2, 7.2), this.mats.vehHull);
      tail.position.set(0, 0.55, -7.2);
      group.add(tail);

      mainRotor = new THREE.Group();
      mainRotor.position.set(0, 2.3, 0);
      mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(16, 0.16, 0.65), this.mats.vehWheel));
      mainRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 16), this.mats.vehWheel));
      group.add(mainRotor);

      tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.1, 0.45), this.mats.vehWheel);
      tailRotor.position.set(0.7, 0.8, -10.6);
      group.add(tailRotor);
    }

    return { group, turret, mainRotor, tailRotor, radar };
  }

  spawnUnit(type, x, z, opts = {}) {
    const stats = UNIT_STATS[type];
    const hpMult = opts.hpMult || 1.0;
    const isHeli = type === 'rebel_heli';
    const baseY = getTerrainHeight(x, z);
    const startY = isHeli ? baseY + (stats.altitude || 58) : opts.parachute ? baseY + 75 : baseY;

    const parts = this._buildUnitMesh(type);
    parts.group.position.set(x, startY, z);
    this.scene.add(parts.group);

    const u = {
      id: this.nextId++,
      type,
      faction: stats.faction,
      armorType: stats.armorType,
      x, y: startY, z,
      vx: 0, vz: 0,
      hp: Math.round(stats.hp * hpMult),
      maxHp: Math.round(stats.hp * hpMult),
      speed: stats.speed,
      radius: stats.radius,
      range: stats.range || 0,
      fireCooldown: Math.random() * 0.7,
      lockProgress: 0,
      samCooldown: 2.5,
      alive: true,
      evacuated: false,
      crashing: false,
      crashVelY: 0,
      deployed: false,
      parachute: !!opts.parachute,
      dropTargetY: baseY,
      homeX: opts.homeX ?? x,
      homeZ: opts.homeZ ?? z,
      orbitAngle: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      mesh: parts.group,
      legL: parts.legL || null,
      legR: parts.legR || null,
      armL: parts.armL || null,
      armR: parts.armR || null,
      strobe: parts.strobe || null,
      chute: parts.chute || null,
      turret: parts.turret || null,
      mainRotor: parts.mainRotor || null,
      tailRotor: parts.tailRotor || null,
      radar: parts.radar || null,
    };

    this.units.push(u);
    return u;
  }

  spawnInitialGarrison() {
    for (const post of this.layout.safeZonePosts) {
      for (let k = 0; k < 2; k++) {
        const ox = (k === 0 ? -1 : 1) * 5.0;
        const oz = (k === 0 ? 1 : -1) * 4.0;
        this.spawnUnit('military', post.x + ox, post.z + oz, { homeX: post.x + ox, homeZ: post.z + oz });
      }
    }
  }

  spawnParatrooperSquad(x, z, squadSize, hpMult = 1.0) {
    this.projectileMgr.spawnDropFlare(x, z, 3.8);
    for (let i = 0; i < squadSize; i++) {
      const ang = (i / squadSize) * Math.PI * 2;
      const dist = 5 + Math.random() * 5;
      const p = pushOutOfBuildings(x + Math.cos(ang) * dist, z + Math.sin(ang) * dist, 1.4, this.layout.buildings);
      this.spawnUnit('paratrooper', p.x, p.z, { parachute: true, hpMult, homeX: p.x, homeZ: p.z });
    }
  }

  getActiveHelicopters() {
    return this.units.filter((u) => u.alive && u.type === 'rebel_heli' && !u.crashing);
  }

  getCounts() {
    let hostiles = 0;
    let heavyHostiles = 0;
    let allies = 0;
    let exposedCivs = 0;
    for (const u of this.units) {
      if (!u.alive || u.evacuated) continue;
      if (u.faction === 'zombie' || u.faction === 'rebel') {
        hostiles++;
        if (['mutant', 'rebel_apc', 'rebel_tank', 'rebel_heli', 'rebel_sam'].includes(u.type)) heavyHostiles++;
      } else if (u.faction === 'ally') {
        allies++;
      } else if (u.faction === 'civilian') {
        if (Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z) > SAFE_ZONE.radius) exposedCivs++;
      }
    }
    return { hostiles, heavyHostiles, allies, exposedCivs };
  }

  removeRandomHostiles(count) {
    let removed = 0;
    for (let i = this.units.length - 1; i >= 0 && removed < count; i--) {
      const u = this.units[i];
      if (u.alive && (u.type === 'zombie_slow' || u.type === 'zombie_fast' || u.type === 'rebel_infantry')) {
        this._killUnit(u, null);
        removed++;
      }
    }
    return removed;
  }

  _spawnWreck(u) {
    const group = new THREE.Group();
    const gy = getTerrainHeight(u.x, u.z);
    group.position.set(u.x, gy, u.z);
    const sz = u.type === 'rebel_tank' ? [5.4, 2.0, 9.2] : u.type === 'rebel_heli' ? [3.6, 2.0, 7.6] : [4.0, 2.0, 7.4];
    const hulk = new THREE.Mesh(new THREE.BoxGeometry(...sz), this.mats.wreck);
    hulk.position.y = 1.0;
    hulk.rotation.y = u.mesh.rotation.y;
    hulk.rotation.z = (Math.random() - 0.5) * 0.22;
    group.add(hulk);
    this.scene.add(group);
    this.wrecks.push({ group, x: u.x, y: gy + 1.5, z: u.z, life: 0, maxLife: 55, smokeTick: 0 });
  }

  _killUnit(u, callbacks) {
    if (!u.alive) return;
    if (u.type === 'rebel_heli' && !u.crashing) {
      u.crashing = true;
      u.crashVelY = -10;
      callbacks?.onHotspot?.(u.x, u.z, 1.5);
      return;
    }
    u.alive = false;
    if (['rebel_apc', 'rebel_tank', 'rebel_heli', 'rebel_sam'].includes(u.type)) {
      this._spawnWreck(u);
    }
    this.scene.remove(u.mesh);
  }

  damageUnit(u, amount, isPlayerShot, callbacks) {
    if (!u.alive || amount <= 0) return false;
    u.hp -= amount;
    if (isPlayerShot && (u.faction === 'civilian' || u.faction === 'ally')) {
      callbacks?.onFriendlyFireHit?.(u, amount);
    }
    const killed = u.hp <= 0;
    if (killed) {
      const wasAlive = u.alive;
      const wasCrashing = u.crashing;
      this._killUnit(u, callbacks);
      if (wasAlive && !wasCrashing) callbacks?.onUnitKilled?.(u, isPlayerShot);
    }
    return killed;
  }

  _findNearest(x, z, predicate, maxDist = Infinity) {
    let best = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.units.length; i++) {
      const o = this.units[i];
      if (!o.alive || o.evacuated || o.crashing || !predicate(o)) continue;
      const dx = o.x - x;
      const dz = o.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) { bestSq = dSq; best = o; }
    }
    return best ? { unit: best, dist: Math.sqrt(bestSq) } : null;
  }

  _steerAroundRiver(u, destX, destZ) {
    const rNow = u.x - getRiverCenterX(u.z);
    const rDest = destX - getRiverCenterX(destZ);
    // Si l'unité doit traverser la rivière, elle vise le pont le plus proche
    if ((rNow < -RIVER_HALF_WIDTH && rDest > RIVER_HALF_WIDTH) || (rNow > RIVER_HALF_WIDTH && rDest < -RIVER_HALF_WIDTH)) {
      let bestBr = this.layout.bridges[0];
      let bestD = Infinity;
      for (const br of this.layout.bridges) {
        const d = Math.hypot(br.x - u.x, br.z - u.z);
        if (d < bestD) { bestD = d; bestBr = br; }
      }
      if (Math.abs(u.z - bestBr.z) > 6.5) {
        return { x: bestBr.x + (rNow < 0 ? -24 : 24), z: bestBr.z };
      }
      return { x: bestBr.x, z: bestBr.z };
    }
    return { x: destX, z: destZ };
  }

  update(dt, allyDamageMult, callbacks) {
    this.time += dt;
    let maxSamLock = 0;
    let activeSamUnit = null;

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (!u.alive) { this.units.splice(i, 1); continue; }

      if (u.parachute) {
        u.y -= 18 * dt;
        u.x += Math.sin(this.time * 2.2 + u.phase) * 1.4 * dt;
        if (u.y <= u.dropTargetY) {
          u.y = u.dropTargetY;
          u.parachute = false;
          if (u.chute) { u.mesh.remove(u.chute); u.chute = null; }
          callbacks?.onHotspot?.(u.x, u.z, 0.7);
        }
        u.mesh.position.set(u.x, u.y, u.z);
        continue;
      }

      if (u.crashing) {
        u.crashVelY -= 26 * dt;
        u.y += u.crashVelY * dt;
        u.x += u.vx * dt;
        u.z += u.vz * dt;
        u.mesh.rotation.y += 5.4 * dt;
        u.mesh.rotation.z += 2.2 * dt;
        if (u.mainRotor) u.mainRotor.rotation.y += 22 * dt;
        this.projectileMgr.emit({ x: u.x, y: u.y, z: u.z, life: 1.6, size: 4.5, grow: 10, r: 0.2, g: 0.18, b: 0.16, alpha: 0.65, heat: 1.6, heatEnd: 0.3 });
        const gy = getTerrainHeight(u.x, u.z);
        if (u.y <= gy + 1.2) {
          this.projectileMgr.spawnArtilleryImpact({ x: u.x, y: gy, z: u.z }, 'cannon105', 'ground');
          callbacks?.onHotspot?.(u.x, u.z, 1.8);
          callbacks?.onUnitKilled?.(u, true);
          u.alive = false;
          this._spawnWreck(u);
          this.scene.remove(u.mesh);
          this.units.splice(i, 1);
          continue;
        }
        u.mesh.position.set(u.x, u.y, u.z);
        continue;
      }

      if (u.type === 'civilian') {
        if (Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z) <= SAFE_ZONE.evacRadius) {
          u.evacuated = true; u.alive = false;
          this.scene.remove(u.mesh);
          callbacks?.onCivilianEvacuated?.(u);
          this.units.splice(i, 1);
          continue;
        }
        const threat = this._findNearest(u.x, u.z, (o) => o.faction === 'zombie', 36);
        const speed = threat ? UNIT_STATS.civilian.sprintSpeed : UNIT_STATS.civilian.speed;
        const steer = this._steerAroundRiver(u, SAFE_ZONE.x, SAFE_ZONE.z);
        this._headToward(u, steer.x, steer.z, speed, dt);
      } else if (u.type === 'military' || u.type === 'paratrooper') {
        const stats = UNIT_STATS[u.type];
        const tInfo = this._findNearest(u.x, u.z, (o) => o.faction === 'zombie' || o.faction === 'rebel', stats.range);
        u.fireCooldown -= dt;
        if (tInfo) {
          u.vx = 0; u.vz = 0;
          u.mesh.rotation.y = Math.atan2(tInfo.unit.x - u.x, tInfo.unit.z - u.z);
          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            this.projectileMgr.spawnGroundTracer(
              { x: u.x, y: u.y + 2.4, z: u.z },
              { x: tInfo.unit.x, y: tInfo.unit.y + 1.8, z: tInfo.unit.z },
              true, false
            );
            this.damageUnit(tInfo.unit, stats.damage * allyDamageMult, false, callbacks);
            callbacks?.onHotspot?.(u.x, u.z, 0.25);
          }
        } else if (Math.hypot(u.homeX - u.x, u.homeZ - u.z) > 4) {
          this._headToward(u, u.homeX, u.homeZ, stats.speed * 0.65, dt);
        } else {
          u.vx = 0; u.vz = 0;
        }
      } else if (u.faction === 'zombie') {
        const stats = UNIT_STATS[u.type];
        const tInfo = this._findNearest(u.x, u.z, (o) => o.faction === 'civilian' || o.faction === 'ally', u.type === 'zombie_fast' ? 105 : 68);
        u.fireCooldown -= dt;

        if (tInfo && tInfo.dist <= stats.range) {
          u.vx = 0; u.vz = 0;
          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            if (u.type === 'mutant') {
              this.projectileMgr.spawnArtilleryImpact({ x: u.x, y: u.y, z: u.z }, 'cannon25', 'ground');
              for (const other of this.units) {
                if (other.alive && other.faction !== 'zombie' && Math.hypot(other.x - u.x, other.z - u.z) <= stats.slamRadius) {
                  this.damageUnit(other, stats.damage, false, callbacks);
                }
              }
              callbacks?.onHotspot?.(u.x, u.z, 1.0);
            } else {
              this.damageUnit(tInfo.unit, stats.damage, false, callbacks);
              callbacks?.onHotspot?.(u.x, u.z, 0.35);
            }
          }
        } else {
          const dSafe = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
          if (dSafe <= SAFE_ZONE.radius - 1) {
            u.vx = 0; u.vz = 0;
            callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * dt);
            if (Math.random() < dt * 1.4) callbacks?.onHotspot?.(u.x, u.z, 0.4);
          } else {
            const rawX = tInfo ? tInfo.unit.x : SAFE_ZONE.x;
            const rawZ = tInfo ? tInfo.unit.z : SAFE_ZONE.z;
            const steer = this._steerAroundRiver(u, rawX, rawZ);
            this._headToward(u, steer.x, steer.z, u.speed, dt);
          }
        }
      } else if (u.type === 'rebel_sam') {
        const stats = UNIT_STATS.rebel_sam;
        if (u.radar) u.radar.rotation.y += 2.6 * dt;
        u.samCooldown -= dt;
        if (u.samCooldown <= 0 && this.projectileMgr.samMissiles.length < 2) {
          u.lockProgress += dt / stats.lockTime;
          if (u.lockProgress > maxSamLock) {
            maxSamLock = u.lockProgress;
            activeSamUnit = u;
          }
          if (u.lockProgress >= 1.0) {
            u.lockProgress = 0;
            u.samCooldown = stats.reloadTime;
            this.projectileMgr.launchSamMissile({ x: u.x, y: u.y, z: u.z }, RULES.samFlightSeconds);
            callbacks?.onSamLaunched?.(u);
            callbacks?.onHotspot?.(u.x, u.z, 1.8);
          }
        }
      } else if (u.type === 'rebel_infantry' || u.type === 'rebel_apc' || u.type === 'rebel_tank') {
        const stats = UNIT_STATS[u.type];
        const tInfo = this._findNearest(
          u.x, u.z,
          (o) =>
            o.faction === 'ally' ||
            (o.faction === 'zombie' && Math.hypot(o.x - u.x, o.z - u.z) < 38) ||
            (u.type !== 'rebel_tank' && o.faction === 'civilian' && Math.hypot(o.x - u.x, o.z - u.z) < 46),
          stats.range
        );
        const dSafe = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
        u.fireCooldown -= dt;

        if (u.type === 'rebel_apc' && !u.deployed && (dSafe <= stats.range + 15 || u.hp <= u.maxHp * 0.55)) {
          u.deployed = true;
          for (let k = 0; k < stats.deployCount; k++) {
            const a = (k / stats.deployCount) * Math.PI * 2;
            this.spawnUnit('rebel_infantry', u.x + Math.cos(a) * 6, u.z + Math.sin(a) * 6);
          }
          callbacks?.onHotspot?.(u.x, u.z, 0.75);
        }

        if (tInfo || dSafe <= stats.range) {
          u.vx = 0; u.vz = 0;
          const ax = tInfo ? tInfo.unit.x : SAFE_ZONE.x;
          const ay = tInfo ? tInfo.unit.y + 1.5 : getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z) + 2;
          const az = tInfo ? tInfo.unit.z : SAFE_ZONE.z;
          const aimAng = Math.atan2(ax - u.x, az - u.z);
          if (u.turret) u.turret.rotation.y = aimAng - u.mesh.rotation.y;
          else u.mesh.rotation.y = aimAng;

          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            this.projectileMgr.spawnGroundTracer({ x: u.x, y: u.y + 2.8, z: u.z }, { x: ax, y: ay, z: az }, false, u.type === 'rebel_tank');
            if (tInfo) this.damageUnit(tInfo.unit, stats.damage, false, callbacks);
            else callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * stats.fireRate * 1.1);
            if (u.type === 'rebel_tank') this.projectileMgr.spawnArtilleryImpact({ x: ax, y: ay, z: az }, 'cannon25', 'ground');
            callbacks?.onHotspot?.(u.x, u.z, u.type === 'rebel_tank' ? 0.95 : 0.45);
          }
        } else {
          const steer = this._steerAroundRiver(u, SAFE_ZONE.x, SAFE_ZONE.z);
          this._headToward(u, steer.x, steer.z, u.speed, dt);
        }
      } else if (u.type === 'rebel_heli') {
        const stats = UNIT_STATS.rebel_heli;
        if (u.mainRotor) u.mainRotor.rotation.y += 24 * dt;
        if (u.tailRotor) u.tailRotor.rotation.x += 28 * dt;
        u.orbitAngle += 0.25 * dt;
        const tx = SAFE_ZONE.x + Math.cos(u.orbitAngle) * 130;
        const tz = SAFE_ZONE.z + Math.sin(u.orbitAngle) * 130;
        const dx = tx - u.x;
        const dz = tz - u.z;
        const dl = Math.max(1, Math.hypot(dx, dz));
        u.vx = (dx / dl) * stats.speed;
        u.vz = (dz / dl) * stats.speed;
        u.x += u.vx * dt; u.z += u.vz * dt;
        u.y = getTerrainHeight(u.x, u.z) + stats.altitude + Math.sin(this.time * 1.5 + u.phase) * 3;
        u.mesh.position.set(u.x, u.y, u.z);
        u.mesh.rotation.y = Math.atan2(u.vx, u.vz);
        u.mesh.rotation.z = -0.14;

        u.fireCooldown -= dt;
        if (dl < 110 && u.fireCooldown <= 0) {
          const tInfo = this._findNearest(u.x, u.z, (o) => o.faction === 'ally', stats.range);
          u.fireCooldown = stats.fireRate;
          const ax = tInfo ? tInfo.unit.x : SAFE_ZONE.x + (Math.random() - 0.5) * 26;
          const az = tInfo ? tInfo.unit.z : SAFE_ZONE.z + (Math.random() - 0.5) * 26;
          this.projectileMgr.spawnGroundTracer({ x: u.x, y: u.y - 1.4, z: u.z }, { x: ax, y: getTerrainHeight(ax, az) + 1.4, z: az }, false, false);
          if (tInfo) this.damageUnit(tInfo.unit, stats.damage, false, callbacks);
          else callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * stats.fireRate);
          callbacks?.onHotspot?.(u.x, u.z, 0.55);
        }
      }

      // Animation procédurale de marche / course sur les silhouettes articulées
      if (u.legL && u.legR) {
        const spd = Math.hypot(u.vx, u.vz);
        if (spd > 0.4) {
          const freq = u.type === 'zombie_fast' ? 14 : 8.5;
          const swing = Math.sin(this.time * freq + u.phase) * (u.type === 'zombie_fast' ? 0.8 : 0.55);
          u.legL.rotation.x = swing;
          u.legR.rotation.x = -swing;
          if (u.armL && u.armR && u.type !== 'military' && u.type !== 'paratrooper' && u.type !== 'rebel_infantry') {
            u.armL.rotation.x = u.faction === 'zombie' ? -1.1 + swing * 0.25 : -swing * 0.65;
            u.armR.rotation.x = u.faction === 'zombie' ? -1.1 - swing * 0.25 : swing * 0.65;
          }
        } else {
          u.legL.rotation.x = 0;
          u.legR.rotation.x = 0;
        }
      }
    }

    // Fumée continue sur épaves de véhicules
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.life += dt;
      w.smokeTick += dt;
      if (w.smokeTick >= 0.35) {
        w.smokeTick = 0;
        this.projectileMgr.emit({
          x: w.x + (Math.random() - 0.5) * 2.5, y: w.y + 1.5, z: w.z + (Math.random() - 0.5) * 2.5,
          vx: 3.5, vy: 6.5, vz: 1.4, life: 4.2, size: 4.5, grow: 11,
          r: 0.16, g: 0.14, b: 0.13, alpha: 0.48, heat: 1.15, heatEnd: 0.32, drag: 0.5,
        });
      }
      if (w.life >= w.maxLife) {
        this.scene.remove(w.group);
        this.wrecks.splice(i, 1);
      }
    }

    callbacks?.onSamLockState?.(maxSamLock, activeSamUnit);
  }

  _headToward(u, tx, tz, speed, dt) {
    const dx = tx - u.x;
    const dz = tz - u.z;
    const dl = Math.max(1, Math.hypot(dx, dz));
    u.vx = (dx / dl) * speed;
    u.vz = (dz / dl) * speed;
    let nx = clamp(u.x + u.vx * dt, -MAP_HALF_SIZE + 12, MAP_HALF_SIZE - 12);
    let nz = clamp(u.z + u.vz * dt, -MAP_HALF_SIZE + 12, MAP_HALF_SIZE - 12);
    const pushed = pushOutOfBuildings(nx, nz, u.radius + 0.45, this.layout.buildings);
    u.x = pushed.x;
    u.z = pushed.z;
    u.y = getTerrainHeight(u.x, u.z);
    // Garder les unités sur le tablier lorsqu'elles franchissent un pont
    if (Math.abs(u.x - getRiverCenterX(u.z)) < RIVER_HALF_WIDTH + 2) {
      u.y = Math.max(u.y, 1.8);
    }
    u.mesh.position.set(u.x, u.y, u.z);
    u.mesh.rotation.y = Math.atan2(u.vx, u.vz);
  }
}
