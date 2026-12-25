// Unités procédurales low-poly, IA des 10 archétypes, hélicoptères,
// parachutistes, véhicules blindés avec déploiement, épaves et détection tir ami.

import * as THREE from '../vendor/three.module.min.js';
import { MAP_HALF_SIZE, SAFE_ZONE, UNIT_STATS } from './config.js';
import { getTerrainHeight, pushOutOfBuildings } from './terrain.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class EntityManager {
  constructor(scene, layout, projectileMgr) {
    this.scene = scene;
    this.layout = layout;
    this.projectileMgr = projectileMgr;
    this.opticsMode = 'TV';

    this.units = [];
    this.wrecks = [];
    this.nextId = 1;
    this.time = 0;

    // Géométries partagées
    this.bodyGeo = new THREE.BoxGeometry(1.1, 2.0, 0.85);
    this.headGeo = new THREE.SphereGeometry(0.45, 7, 6);
    this.strobeGeo = new THREE.SphereGeometry(0.42, 6, 6);
    this.chuteGeo = new THREE.SphereGeometry(3.2, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
    this.smokeGeo = new THREE.DodecahedronGeometry(1.3, 0);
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
    for (const u of this.units) this._applyUnitOptics(u);
  }

  _applyUnitOptics(u) {
    const mode = this.opticsMode;
    for (const p of u.paintTargets) {
      if (mode === 'TV') {
        p.mat.color.setHex(p.tv);
        if (p.mat.emissive) p.mat.emissive.setHex(p.tvEm || 0x000000);
      } else if (mode === 'WHOT') {
        p.mat.color.setHex(p.whot);
        if (p.mat.emissive) p.mat.emissive.setHex(p.whot);
      } else {
        p.mat.color.setHex(p.bhot);
        if (p.mat.emissive) p.mat.emissive.setHex(0x000000);
      }
    }
  }

  _buildUnitMesh(type) {
    const group = new THREE.Group();
    const paintTargets = [];
    let strobe = null;
    let chute = null;
    let turret = null;
    let mainRotor = null;
    let tailRotor = null;

    const addPainted = (mesh, tv, whot, bhot, tvEm = 0x000000) => {
      paintTargets.push({ mat: mesh.material, tv, whot, bhot, tvEm });
      group.add(mesh);
      return mesh;
    };

    if (type === 'civilian') {
      const m = new THREE.MeshLambertMaterial({ color: 0xe6f2ff, emissive: 0x22384c });
      const body = new THREE.Mesh(this.bodyGeo, m);
      body.position.y = 1.1;
      addPainted(body, 0xe6f2ff, 0xf2f2f2, 0x101010, 0x22384c);
      const head = new THREE.Mesh(this.headGeo, new THREE.MeshLambertMaterial({ color: 0xffd5b0 }));
      head.position.y = 2.4;
      addPainted(head, 0xffd5b0, 0xffffff, 0x080808);
      group.scale.setScalar(1.15);
    } else if (type === 'military' || type === 'paratrooper') {
      const isPara = type === 'paratrooper';
      const tvCol = isPara ? 0x3bf5a8 : 0x56aaff;
      const body = new THREE.Mesh(
        this.bodyGeo,
        new THREE.MeshLambertMaterial({ color: tvCol, emissive: isPara ? 0x114d36 : 0x123254 })
      );
      body.position.y = 1.1;
      addPainted(body, tvCol, 0xeaeaea, 0x141414, isPara ? 0x114d36 : 0x123254);

      const helm = new THREE.Mesh(
        this.headGeo,
        new THREE.MeshLambertMaterial({ color: isPara ? 0x268f64 : 0x2f5a87 })
      );
      helm.position.y = 2.45;
      addPainted(helm, isPara ? 0x268f64 : 0x2f5a87, 0xd8d8d8, 0x1a1a1a);

      // Balise IR pulsante immanquable
      strobe = new THREE.Mesh(
        this.strobeGeo,
        new THREE.MeshBasicMaterial({ color: isPara ? 0x70ffbf : 0x80d4ff })
      );
      strobe.position.y = 3.2;
      group.add(strobe);

      if (isPara) {
        chute = new THREE.Mesh(
          this.chuteGeo,
          new THREE.MeshLambertMaterial({ color: 0xdff5e8, side: THREE.DoubleSide })
        );
        chute.position.y = 6.2;
        group.add(chute);
      }
      group.scale.setScalar(1.22);
    } else if (type === 'zombie_slow' || type === 'zombie_fast') {
      const isFast = type === 'zombie_fast';
      const tvCol = isFast ? 0xff4b4b : 0xb56d57;
      const body = new THREE.Mesh(
        this.bodyGeo,
        new THREE.MeshLambertMaterial({ color: tvCol, emissive: isFast ? 0x3b0808 : 0x1a0a06 })
      );
      body.position.y = 1.05;
      if (isFast) body.rotation.x = 0.28; // posture penchée de coureur
      addPainted(body, tvCol, isFast ? 0xf5f5f5 : 0xcfcfcf, isFast ? 0x0b0b0b : 0x282828, isFast ? 0x3b0808 : 0x1a0a06);

      const head = new THREE.Mesh(this.headGeo, new THREE.MeshLambertMaterial({ color: isFast ? 0xff705c : 0x8c5545 }));
      head.position.set(0, 2.35, isFast ? 0.3 : 0);
      addPainted(head, isFast ? 0xff705c : 0x8c5545, 0xe8e8e8, 0x141414);
      group.scale.setScalar(isFast ? 1.18 : 1.15);
    } else if (type === 'mutant') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 4.6, 2.4),
        new THREE.MeshLambertMaterial({ color: 0xd92652, emissive: 0x450618 })
      );
      body.position.y = 2.6;
      addPainted(body, 0xd92652, 0xffffff, 0x050505, 0x450618);

      const shoulder = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 1.5, 2.2),
        new THREE.MeshLambertMaterial({ color: 0x8f1938 })
      );
      shoulder.position.y = 4.4;
      addPainted(shoulder, 0x8f1938, 0xe8e8e8, 0x121212);

      const head = new THREE.Mesh(new THREE.SphereGeometry(1.0, 8, 6), new THREE.MeshLambertMaterial({ color: 0xff5470 }));
      head.position.y = 5.6;
      addPainted(head, 0xff5470, 0xffffff, 0x040404);
    } else if (type === 'rebel_infantry') {
      const body = new THREE.Mesh(
        this.bodyGeo,
        new THREE.MeshLambertMaterial({ color: 0xff8c38, emissive: 0x3b1c04 })
      );
      body.position.y = 1.1;
      addPainted(body, 0xff8c38, 0xe8e8e8, 0x121212, 0x3b1c04);

      const head = new THREE.Mesh(this.headGeo, new THREE.MeshLambertMaterial({ color: 0x5c361c }));
      head.position.y = 2.4;
      addPainted(head, 0x5c361c, 0xc8c8c8, 0x222222);
      group.scale.setScalar(1.22);
    } else if (type === 'rebel_apc') {
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 2.4, 7.6),
        new THREE.MeshLambertMaterial({ color: 0xd97324, emissive: 0x2d1300 })
      );
      hull.position.y = 1.6;
      addPainted(hull, 0xd97324, 0xf2f2f2, 0x0a0a0a, 0x2d1300);

      turret = new THREE.Group();
      turret.position.set(0, 3.0, 0.5);
      const tBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 2.2), new THREE.MeshLambertMaterial({ color: 0x994916 }));
      paintTargets.push({ mat: tBox.material, tv: 0x994916, whot: 0xe6e6e6, bhot: 0x141414 });
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 3.2), new THREE.MeshLambertMaterial({ color: 0x333333 }));
      barrel.position.set(0, 0, 2.1);
      turret.add(tBox, barrel);
      group.add(turret);
    } else if (type === 'rebel_tank') {
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 2.1, 9.2),
        new THREE.MeshLambertMaterial({ color: 0xcc4418, emissive: 0x3b1000 })
      );
      chassis.position.y = 1.5;
      addPainted(chassis, 0xcc4418, 0xffffff, 0x040404, 0x3b1000);

      const tracks = new THREE.Mesh(
        new THREE.BoxGeometry(6.3, 1.25, 9.0),
        new THREE.MeshLambertMaterial({ color: 0x2b2926 })
      );
      tracks.position.y = 0.7;
      addPainted(tracks, 0x2b2926, 0x9c9c9c, 0x3a3a3a);

      turret = new THREE.Group();
      turret.position.set(0, 2.9, -0.2);
      const tMesh = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.4, 4.4), new THREE.MeshLambertMaterial({ color: 0xe65c26 }));
      paintTargets.push({ mat: tMesh.material, tv: 0xe65c26, whot: 0xffffff, bhot: 0x050505 });
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 6.2, 6), new THREE.MeshLambertMaterial({ color: 0x222222 }));
      gun.rotation.x = Math.PI * 0.5;
      gun.position.set(0, 0.1, 4.6);
      turret.add(tMesh, gun);
      group.add(turret);
    } else if (type === 'rebel_heli') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.6, 8.6),
        new THREE.MeshLambertMaterial({ color: 0xff6224, emissive: 0x451200 })
      );
      addPainted(body, 0xff6224, 0xffffff, 0x040404, 0x451200);

      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 1.1, 6.6),
        new THREE.MeshLambertMaterial({ color: 0xc24317 })
      );
      tail.position.set(0, 0.5, -6.5);
      addPainted(tail, 0xc24317, 0xededed, 0x111111);

      mainRotor = new THREE.Group();
      mainRotor.position.set(0, 1.9, 0);
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.16, 0.65), bladeMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 14.5), bladeMat);
      mainRotor.add(b1, b2);
      group.add(mainRotor);

      tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.8, 0.4), bladeMat);
      tailRotor.position.set(0.7, 0.7, -9.6);
      group.add(tailRotor);
    }

    return { group, paintTargets, strobe, chute, turret, mainRotor, tailRotor };
  }

  spawnUnit(type, x, z, opts = {}) {
    const stats = UNIT_STATS[type];
    const hpMult = opts.hpMult || 1.0;
    const isHeli = type === 'rebel_heli';
    const baseY = getTerrainHeight(x, z);
    const startY = isHeli
      ? baseY + (stats.altitude || 46)
      : opts.parachute
        ? baseY + 58
        : baseY;

    const parts = this._buildUnitMesh(type);
    parts.group.position.set(x, startY, z);
    this.scene.add(parts.group);

    const u = {
      id: this.nextId++,
      type,
      faction: stats.faction,
      armorType: stats.armorType,
      x,
      y: startY,
      z,
      vx: 0,
      vz: 0,
      hp: Math.round(stats.hp * hpMult),
      maxHp: Math.round(stats.hp * hpMult),
      speed: stats.speed,
      radius: stats.radius,
      range: stats.range || 0,
      fireCooldown: Math.random() * 0.6,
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
      paintTargets: parts.paintTargets,
      strobe: parts.strobe,
      chute: parts.chute,
      turret: parts.turret,
      mainRotor: parts.mainRotor,
      tailRotor: parts.tailRotor,
    };

    this._applyUnitOptics(u);
    this.units.push(u);
    return u;
  }

  spawnInitialGarrison() {
    // 8 gardes loyalistes répartis sur les 4 bastions de la zone sûre
    for (const post of this.layout.safeZonePosts) {
      for (let k = 0; k < 2; k++) {
        const ox = (k === 0 ? -1 : 1) * 4.5;
        const oz = (k === 0 ? 1 : -1) * 3.5;
        this.spawnUnit('military', post.x + ox, post.z + oz, {
          homeX: post.x + ox,
          homeZ: post.z + oz,
        });
      }
    }
  }

  spawnParatrooperSquad(x, z, squadSize, hpMult = 1.0) {
    this.projectileMgr.spawnDropFlare(x, z, 3.6);
    for (let i = 0; i < squadSize; i++) {
      const ang = (i / squadSize) * Math.PI * 2;
      const dist = 4 + Math.random() * 4.5;
      const px = x + Math.cos(ang) * dist;
      const pz = z + Math.sin(ang) * dist;
      const clamped = pushOutOfBuildings(px, pz, 1.5, this.layout.buildings);
      this.spawnUnit('paratrooper', clamped.x, clamped.z, {
        parachute: true,
        hpMult,
        homeX: clamped.x,
        homeZ: clamped.z,
      });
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
        if (u.type === 'mutant' || u.type === 'rebel_apc' || u.type === 'rebel_tank' || u.type === 'rebel_heli') {
          heavyHostiles++;
        }
      } else if (u.faction === 'ally') {
        allies++;
      } else if (u.faction === 'civilian') {
        const d = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
        if (d > SAFE_ZONE.radius) exposedCivs++;
      }
    }
    return { hostiles, heavyHostiles, allies, exposedCivs };
  }

  removeRandomHostiles(count) {
    let removed = 0;
    for (let i = this.units.length - 1; i >= 0 && removed < count; i--) {
      const u = this.units[i];
      if (!u.alive) continue;
      if (u.type === 'zombie_slow' || u.type === 'zombie_fast' || u.type === 'rebel_infantry') {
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

    const charMat = new THREE.MeshLambertMaterial({ color: 0x24211f });
    const sz = u.type === 'rebel_tank' ? [5.4, 2.0, 8.8] : u.type === 'rebel_heli' ? [3.6, 2.0, 7.2] : [4.0, 2.0, 7.0];
    const hulk = new THREE.Mesh(new THREE.BoxGeometry(...sz), charMat);
    hulk.position.y = 1.0;
    hulk.rotation.y = u.mesh.rotation.y;
    hulk.rotation.z = (Math.random() - 0.5) * 0.18;
    group.add(hulk);

    const puffs = [];
    for (let i = 0; i < 3; i++) {
      const pMat = new THREE.MeshBasicMaterial({
        color: this.opticsMode === 'BHOT' ? 0x1a1a1a : this.opticsMode === 'WHOT' ? 0xdcdcdc : 0x2f2d2c,
        transparent: true,
        opacity: 0.65,
      });
      const puff = new THREE.Mesh(this.smokeGeo, pMat);
      puff.position.set(0, 2.2 + i * 2.5, 0);
      group.add(puff);
      puffs.push(puff);
    }

    this.scene.add(group);
    this.wrecks.push({ group, puffs, life: 0, maxLife: 45 });
  }

  _killUnit(u, callbacks) {
    if (!u.alive) return;
    if (u.type === 'rebel_heli' && !u.crashing) {
      u.crashing = true;
      u.crashVelY = -8;
      if (callbacks?.onHotspot) callbacks.onHotspot(u.x, u.z, 1.4);
      return;
    }

    u.alive = false;
    if (u.type === 'rebel_apc' || u.type === 'rebel_tank' || u.type === 'rebel_heli') {
      this._spawnWreck(u);
    }
    this.scene.remove(u.mesh);
  }

  damageUnit(u, amount, isPlayerShot, callbacks) {
    if (!u.alive || amount <= 0) return;
    u.hp -= amount;
    if (isPlayerShot && (u.faction === 'civilian' || u.faction === 'ally')) {
      callbacks?.onFriendlyFireHit?.(u, amount);
    }
    if (u.hp <= 0) {
      const wasAlive = u.alive;
      const wasCrashing = u.crashing;
      this._killUnit(u, callbacks);
      if (wasAlive && !wasCrashing) {
        callbacks?.onUnitKilled?.(u, isPlayerShot);
      }
    }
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
      if (dSq < bestSq) {
        bestSq = dSq;
        best = o;
      }
    }
    return best ? { unit: best, dist: Math.sqrt(bestSq) } : null;
  }

  update(dt, allyDamageMult, callbacks) {
    this.time += dt;

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (!u.alive) {
        this.units.splice(i, 1);
        continue;
      }

      // Animation des balises IR alliées
      if (u.strobe) {
        const pulse = Math.sin(this.time * 6.5 + u.phase) > 0.35;
        u.strobe.visible = pulse;
      }

      // Descente en parachute des commandos largués
      if (u.parachute) {
        u.y -= 16.5 * dt;
        u.x += Math.sin(this.time * 2 + u.phase) * 1.4 * dt;
        if (u.y <= u.dropTargetY) {
          u.y = u.dropTargetY;
          u.parachute = false;
          if (u.chute) {
            u.mesh.remove(u.chute);
            u.chute = null;
          }
          callbacks?.onHotspot?.(u.x, u.z, 0.7);
        }
        u.mesh.position.set(u.x, u.y, u.z);
        continue;
      }

      // Crash en spirale d'un hélicoptère détruit
      if (u.crashing) {
        u.crashVelY -= 26 * dt;
        u.y += u.crashVelY * dt;
        u.x += u.vx * dt;
        u.z += u.vz * dt;
        u.mesh.rotation.y += 5.2 * dt;
        u.mesh.rotation.z += 2.2 * dt;
        if (u.mainRotor) u.mainRotor.rotation.y += 22 * dt;
        const gy = getTerrainHeight(u.x, u.z);
        if (u.y <= gy + 1.2) {
          this.projectileMgr.spawnExplosion({ x: u.x, y: gy, z: u.z }, 16, 'heavy');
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

      // --- Comportements par archétype ---
      if (u.type === 'civilian') {
        const dSafe = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
        if (dSafe <= SAFE_ZONE.evacRadius) {
          u.evacuated = true;
          u.alive = false;
          this.scene.remove(u.mesh);
          callbacks?.onCivilianEvacuated?.(u);
          this.units.splice(i, 1);
          continue;
        }
        const threat = this._findNearest(u.x, u.z, (o) => o.faction === 'zombie', 32);
        const speed = threat ? UNIT_STATS.civilian.sprintSpeed : UNIT_STATS.civilian.speed;
        const tx = SAFE_ZONE.x - u.x;
        const tz = SAFE_ZONE.z - u.z;
        const tl = Math.max(1, Math.hypot(tx, tz));
        u.vx = (tx / tl) * speed;
        u.vz = (tz / tl) * speed;
        this._moveGroundUnit(u, dt);
      } else if (u.type === 'military' || u.type === 'paratrooper') {
        const stats = UNIT_STATS[u.type];
        const targetInfo = this._findNearest(
          u.x,
          u.z,
          (o) => o.faction === 'zombie' || o.faction === 'rebel',
          stats.range
        );
        u.fireCooldown -= dt;
        if (targetInfo) {
          const t = targetInfo.unit;
          u.mesh.rotation.y = Math.atan2(t.x - u.x, t.z - u.z);
          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            this.projectileMgr.spawnGroundTracer(
              { x: u.x, y: u.y + 2.0, z: u.z },
              { x: t.x, y: t.y + (t.type === 'rebel_heli' ? 0 : 1.5), z: t.z },
              true,
              false
            );
            this.damageUnit(t, stats.damage * allyDamageMult, false, callbacks);
            callbacks?.onHotspot?.(u.x, u.z, 0.25);
          }
        } else {
          // Retour calme près de la position assignée
          const hx = u.homeX - u.x;
          const hz = u.homeZ - u.z;
          const hd = Math.hypot(hx, hz);
          if (hd > 3) {
            u.vx = (hx / hd) * stats.speed * 0.6;
            u.vz = (hz / hd) * stats.speed * 0.6;
            this._moveGroundUnit(u, dt);
          } else {
            u.vx = 0;
            u.vz = 0;
          }
        }
      } else if (u.faction === 'zombie') {
        const stats = UNIT_STATS[u.type];
        const targetInfo = this._findNearest(
          u.x,
          u.z,
          (o) => o.faction === 'civilian' || o.faction === 'ally',
          u.type === 'zombie_fast' ? 95 : 65
        );
        u.fireCooldown -= dt;

        if (targetInfo && targetInfo.dist <= stats.range) {
          u.vx = 0;
          u.vz = 0;
          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            if (u.type === 'mutant') {
              // Onde de zone du mutant
              this.projectileMgr.spawnExplosion({ x: u.x, y: u.y, z: u.z }, stats.slamRadius, 'small');
              for (const other of this.units) {
                if (!other.alive || other.faction === 'zombie') continue;
                const d = Math.hypot(other.x - u.x, other.z - u.z);
                if (d <= stats.slamRadius) {
                  this.damageUnit(other, stats.damage, false, callbacks);
                }
              }
              callbacks?.onHotspot?.(u.x, u.z, 0.9);
            } else {
              this.damageUnit(targetInfo.unit, stats.damage, false, callbacks);
              callbacks?.onHotspot?.(u.x, u.z, 0.35);
            }
          }
        } else {
          const destX = targetInfo ? targetInfo.unit.x : SAFE_ZONE.x;
          const destZ = targetInfo ? targetInfo.unit.z : SAFE_ZONE.z;
          const dSafe = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
          if (dSafe <= SAFE_ZONE.radius - 1) {
            u.vx = 0;
            u.vz = 0;
            callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * dt);
            if (Math.random() < dt * 1.4) callbacks?.onHotspot?.(u.x, u.z, 0.4);
          } else {
            const dx = destX - u.x;
            const dz = destZ - u.z;
            const dl = Math.max(1, Math.hypot(dx, dz));
            u.vx = (dx / dl) * u.speed;
            u.vz = (dz / dl) * u.speed;
            this._moveGroundUnit(u, dt);
          }
        }
      } else if (u.type === 'rebel_infantry' || u.type === 'rebel_apc' || u.type === 'rebel_tank') {
        const stats = UNIT_STATS[u.type];
        // Priorité : alliés/zombies très proches, sinon zone sûre
        const targetInfo = this._findNearest(
          u.x,
          u.z,
          (o) =>
            o.faction === 'ally' ||
            (o.faction === 'zombie' && Math.hypot(o.x - u.x, o.z - u.z) < 35) ||
            (u.type !== 'rebel_tank' && o.faction === 'civilian' && Math.hypot(o.x - u.x, o.z - u.z) < 42),
          stats.range
        );
        const dSafe = Math.hypot(u.x - SAFE_ZONE.x, u.z - SAFE_ZONE.z);
        u.fireCooldown -= dt;

        // Déploiement d'escouade rebelle par le blindé léger (APC)
        if (
          u.type === 'rebel_apc' &&
          !u.deployed &&
          (dSafe <= stats.range + 12 || u.hp <= u.maxHp * 0.55)
        ) {
          u.deployed = true;
          for (let k = 0; k < stats.deployCount; k++) {
            const a = (k / stats.deployCount) * Math.PI * 2;
            this.spawnUnit('rebel_infantry', u.x + Math.cos(a) * 6, u.z + Math.sin(a) * 6);
          }
          callbacks?.onHotspot?.(u.x, u.z, 0.7);
        }

        const canHitSafe = dSafe <= stats.range;
        if (targetInfo || canHitSafe) {
          u.vx = 0;
          u.vz = 0;
          const aimX = targetInfo ? targetInfo.unit.x : SAFE_ZONE.x;
          const aimY = targetInfo ? targetInfo.unit.y + 1.4 : getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z) + 2;
          const aimZ = targetInfo ? targetInfo.unit.z : SAFE_ZONE.z;
          const aimAng = Math.atan2(aimX - u.x, aimZ - u.z);
          if (u.turret) {
            u.turret.rotation.y = aimAng - u.mesh.rotation.y;
          } else {
            u.mesh.rotation.y = aimAng;
          }

          if (u.fireCooldown <= 0) {
            u.fireCooldown = stats.fireRate;
            this.projectileMgr.spawnGroundTracer(
              { x: u.x, y: u.y + 2.8, z: u.z },
              { x: aimX, y: aimY, z: aimZ },
              false,
              u.type === 'rebel_tank'
            );
            if (targetInfo) {
              this.damageUnit(targetInfo.unit, stats.damage, false, callbacks);
            } else {
              callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * stats.fireRate * 1.1);
            }
            if (u.type === 'rebel_tank') {
              this.projectileMgr.spawnExplosion({ x: aimX, y: aimY, z: aimZ }, 8, 'small');
            }
            callbacks?.onHotspot?.(u.x, u.z, u.type === 'rebel_tank' ? 0.9 : 0.45);
          }
        } else {
          const dx = SAFE_ZONE.x - u.x;
          const dz = SAFE_ZONE.z - u.z;
          const dl = Math.max(1, Math.hypot(dx, dz));
          u.vx = (dx / dl) * u.speed;
          u.vz = (dz / dl) * u.speed;
          this._moveGroundUnit(u, dt);
        }
      } else if (u.type === 'rebel_heli') {
        const stats = UNIT_STATS.rebel_heli;
        if (u.mainRotor) u.mainRotor.rotation.y += 24 * dt;
        if (u.tailRotor) u.tailRotor.rotation.x += 28 * dt;

        u.orbitAngle += 0.28 * dt;
        const targetX = SAFE_ZONE.x + Math.cos(u.orbitAngle) * 108;
        const targetZ = SAFE_ZONE.z + Math.sin(u.orbitAngle) * 108;
        const dx = targetX - u.x;
        const dz = targetZ - u.z;
        const dl = Math.max(1, Math.hypot(dx, dz));
        u.vx = (dx / dl) * stats.speed;
        u.vz = (dz / dl) * stats.speed;
        u.x += u.vx * dt;
        u.z += u.vz * dt;
        u.y = getTerrainHeight(u.x, u.z) + stats.altitude + Math.sin(this.time * 1.6 + u.phase) * 2.5;
        u.mesh.position.set(u.x, u.y, u.z);
        u.mesh.rotation.y = Math.atan2(u.vx, u.vz);
        u.mesh.rotation.z = -0.14;

        u.fireCooldown -= dt;
        if (dl < 95 && u.fireCooldown <= 0) {
          const targetInfo = this._findNearest(u.x, u.z, (o) => o.faction === 'ally', stats.range);
          u.fireCooldown = stats.fireRate;
          const aimX = targetInfo ? targetInfo.unit.x : SAFE_ZONE.x + (Math.random() - 0.5) * 24;
          const aimZ = targetInfo ? targetInfo.unit.z : SAFE_ZONE.z + (Math.random() - 0.5) * 24;
          const aimY = getTerrainHeight(aimX, aimZ) + 1.2;
          this.projectileMgr.spawnGroundTracer(
            { x: u.x, y: u.y - 1.2, z: u.z },
            { x: aimX, y: aimY, z: aimZ },
            false,
            false
          );
          if (targetInfo) {
            this.damageUnit(targetInfo.unit, stats.damage, false, callbacks);
          } else {
            callbacks?.onSafeZoneDamage?.(stats.safeZoneDps * stats.fireRate);
          }
          callbacks?.onHotspot?.(u.x, u.z, 0.55);
        }
      }
    }

    // Fumée des épaves fumantes
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.life += dt;
      for (let k = 0; k < w.puffs.length; k++) {
        const p = w.puffs[k];
        p.position.y += dt * (2.6 + k * 0.4);
        p.position.x = Math.sin(w.life * 1.4 + k) * 1.5;
        if (p.position.y > 11) p.position.y = 2.0;
      }
      if (w.life >= w.maxLife) {
        this.scene.remove(w.group);
        this.wrecks.splice(i, 1);
      }
    }
  }

  _moveGroundUnit(u, dt) {
    let nx = u.x + u.vx * dt;
    let nz = u.z + u.vz * dt;
    nx = clamp(nx, -MAP_HALF_SIZE + 8, MAP_HALF_SIZE - 8);
    nz = clamp(nz, -MAP_HALF_SIZE + 8, MAP_HALF_SIZE - 8);

    const pushed = pushOutOfBuildings(nx, nz, u.radius + 0.5, this.layout.buildings);
    u.x = pushed.x;
    u.z = pushed.z;
    u.y = getTerrainHeight(u.x, u.z);
    u.mesh.position.set(u.x, u.y, u.z);

    if (Math.hypot(u.vx, u.vz) > 0.3) {
      u.mesh.rotation.y = Math.atan2(u.vx, u.vz);
    }
  }
}
