// Gestionnaire visuel des projectiles AC-130, explosions, cratères,
// traceurs d'unités au sol et fusées de largage aéroporté.

import * as THREE from '../vendor/three.module.min.js';
import { WEAPONS } from './config.js';
import { createProjectile, stepProjectile } from './ballistics.js';
import { getTerrainHeight } from './terrain.js';

const MAX_CRATERS = 42;
const MAX_FLASH_LIGHTS = 5;

export class ProjectileManager {
  constructor(scene, buildings) {
    this.scene = scene;
    this.buildings = buildings;
    this.opticsMode = 'TV';

    this.projectiles = [];
    this.explosions = [];
    this.groundTracers = [];
    this.flares = [];
    this.craters = [];
    this.nextId = 1;

    // Géométries partagées
    this.tracerGeo = new THREE.BoxGeometry(1, 1, 1);
    this.sphereGeo = new THREE.SphereGeometry(1, 10, 8);
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 24);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.craterGeo = new THREE.CircleGeometry(1, 16);
    this.craterGeo.rotateX(-Math.PI / 2);
    this.smokeGeo = new THREE.DodecahedronGeometry(1, 0);

    // Pool de lumières flash pour explosions
    this.flashPool = [];
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffb866, 0, 110, 1.5);
      l.visible = false;
      this.scene.add(l);
      this.flashPool.push({ light: l, life: 0, maxLife: 0.2, peak: 0 });
    }
  }

  setOpticsMode(mode) {
    this.opticsMode = mode;
  }

  reset() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const ex of this.explosions) this.scene.remove(ex.group);
    for (const tr of this.groundTracers) this.scene.remove(tr.mesh);
    for (const fl of this.flares) this.scene.remove(fl.group);
    for (const c of this.craters) this.scene.remove(c.mesh);
    this.projectiles = [];
    this.explosions = [];
    this.groundTracers = [];
    this.flares = [];
    this.craters = [];
    for (const f of this.flashPool) {
      f.light.visible = false;
      f.life = 0;
    }
  }

  fireCannon(weaponKey, muzzlePos, dir, aircraftVel, spreadMult = 1.0) {
    const spec = WEAPONS[weaponKey];
    const state = createProjectile({
      id: this.nextId++,
      weaponKey,
      muzzlePos,
      dir,
      aircraftVel,
      weaponSpec: spec,
      spreadMult,
    });

    const color =
      this.opticsMode === 'BHOT'
        ? 0x111111
        : this.opticsMode === 'WHOT'
          ? 0xffffff
          : spec.tracerColor;

    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.scale.set(spec.tracerWidth, spec.tracerWidth, spec.tracerLength);
    mesh.position.set(state.x, state.y, state.z);
    this.scene.add(mesh);

    this.projectiles.push({ state, mesh, weaponKey });
  }

  spawnGroundTracer(fromPos, toPos, isFriendly = true, heavy = false) {
    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const dz = toPos.z - fromPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1) return;

    let color = isFriendly ? 0x62f5c5 : 0xff623b;
    if (this.opticsMode === 'WHOT') color = isFriendly ? 0xf2f2f2 : 0xffd0c0;
    if (this.opticsMode === 'BHOT') color = isFriendly ? 0x222222 : 0x050505;

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    const width = heavy ? 0.55 : 0.24;
    const segLen = Math.min(dist, heavy ? 12 : 6.5);
    mesh.scale.set(width, width, segLen);
    mesh.position.set(fromPos.x, fromPos.y, fromPos.z);
    mesh.lookAt(toPos.x, toPos.y, toPos.z);
    this.scene.add(mesh);

    this.groundTracers.push({
      mesh,
      from: new THREE.Vector3(fromPos.x, fromPos.y, fromPos.z),
      to: new THREE.Vector3(toPos.x, toPos.y, toPos.z),
      speed: heavy ? 185 : 220,
      progress: 0,
      dist,
    });
  }

  spawnDropFlare(x, z, duration = 3.5) {
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y + 0.3, z);

    const ringMat = new THREE.MeshBasicMaterial({
      color: this.opticsMode === 'BHOT' ? 0x111111 : 0x4ef09c,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.scale.set(10, 1, 10);
    group.add(ring);

    const smokePuffs = [];
    for (let i = 0; i < 4; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        color: this.opticsMode === 'BHOT' ? 0x222222 : this.opticsMode === 'WHOT' ? 0xf5f5f5 : 0x62f5aa,
        transparent: true,
        opacity: 0.55,
      });
      const puff = new THREE.Mesh(this.smokeGeo, sMat);
      puff.scale.setScalar(1.4 + i * 0.4);
      puff.position.set((Math.random() - 0.5) * 1.5, i * 2.2, (Math.random() - 0.5) * 1.5);
      group.add(puff);
      smokePuffs.push({ mesh: puff, phase: i * 1.4 });
    }

    this.scene.add(group);
    this.flares.push({ group, ring, smokePuffs, life: 0, duration });
  }

  spawnExplosion(pos, radius, kind = 'medium') {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y + 0.3, pos.z);

    const isBlackHot = this.opticsMode === 'BHOT';
    const isWhiteHot = this.opticsMode === 'WHOT';

    // Boule de feu
    const coreColor = isBlackHot ? 0x050505 : isWhiteHot ? 0xffffff : kind === 'heavy' ? 0xfff0be : 0xffa644;
    const coreMat = new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: true,
      opacity: 0.95,
    });
    const core = new THREE.Mesh(this.sphereGeo, coreMat);
    core.scale.setScalar(Math.max(1.2, radius * 0.25));
    group.add(core);

    // Onde de choc au sol
    const ringColor = isBlackHot ? 0x202020 : isWhiteHot ? 0xe6e6e6 : 0xffd288;
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.scale.set(1, 1, 1);
    ring.position.y = 0.25;
    group.add(ring);

    // Panache de fumée
    const smokeColor = isBlackHot ? 0x333333 : isWhiteHot ? 0xc0c0c0 : 0x3b3532;
    const smokePuffs = [];
    const puffCount = kind === 'heavy' ? 7 : kind === 'medium' ? 4 : 2;
    for (let i = 0; i < puffCount; i++) {
      const sMat = new THREE.MeshLambertMaterial({
        color: smokeColor,
        transparent: true,
        opacity: 0.72,
      });
      const puff = new THREE.Mesh(this.smokeGeo, sMat);
      const ang = (i / puffCount) * Math.PI * 2 + Math.random() * 0.6;
      const spd = radius * (0.28 + Math.random() * 0.45);
      puff.scale.setScalar(Math.max(0.8, radius * 0.16));
      group.add(puff);
      smokePuffs.push({
        mesh: puff,
        vx: Math.cos(ang) * spd,
        vy: radius * (0.35 + Math.random() * 0.65),
        vz: Math.sin(ang) * spd,
      });
    }

    // Débris / étincelles
    const sparks = [];
    const sparkCount = kind === 'heavy' ? 8 : 4;
    for (let i = 0; i < sparkCount; i++) {
      const spMat = new THREE.MeshBasicMaterial({
        color: isBlackHot ? 0x0a0a0a : 0xffdf99,
      });
      const sp = new THREE.Mesh(this.tracerGeo, spMat);
      sp.scale.set(0.35, 0.35, 1.4);
      const ang = Math.random() * Math.PI * 2;
      const hSpd = radius * (0.8 + Math.random() * 1.4);
      group.add(sp);
      sparks.push({
        mesh: sp,
        vx: Math.cos(ang) * hSpd,
        vy: radius * (0.9 + Math.random() * 1.1),
        vz: Math.sin(ang) * hSpd,
      });
    }

    this.scene.add(group);
    const maxLife = kind === 'heavy' ? 2.4 : kind === 'medium' ? 1.4 : 0.65;
    this.explosions.push({ group, core, ring, smokePuffs, sparks, radius, life: 0, maxLife });

    // Flash dynamique poolé
    if (this.opticsMode === 'TV' && (kind === 'medium' || kind === 'heavy')) {
      const slot = this.flashPool.find((f) => f.life <= 0) || this.flashPool[0];
      slot.light.position.set(pos.x, pos.y + 4.5, pos.z);
      slot.light.distance = kind === 'heavy' ? 150 : 90;
      slot.peak = kind === 'heavy' ? 260 : 120;
      slot.light.intensity = slot.peak;
      slot.maxLife = kind === 'heavy' ? 0.34 : 0.18;
      slot.life = slot.maxLife;
      slot.light.visible = true;
    }

    // Cratère persistant pour 40 mm et 105 mm au sol
    if (radius >= 8 && kind !== 'airburst') {
      this._addCrater(pos, radius * 0.28);
    }
  }

  _addCrater(pos, craterR) {
    const gy = getTerrainHeight(pos.x, pos.z);
    if (Math.abs(pos.y - gy) > 2.5) return; // pas sur un toit élevé

    const mat = new THREE.MeshBasicMaterial({
      color: this.opticsMode === 'BHOT' ? 0x2a2a2a : 0x1c1816,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.craterGeo, mat);
    mesh.scale.set(craterR, 1, craterR);
    mesh.position.set(pos.x, gy + 0.22, pos.z);
    this.scene.add(mesh);
    this.craters.push({ mesh });

    if (this.craters.length > MAX_CRATERS) {
      const oldest = this.craters.shift();
      this.scene.remove(oldest.mesh);
    }
  }

  update(dt, helicopters, onImpact) {
    // 1. Projectiles AC-130
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const hit = stepProjectile(p.state, dt, this.buildings, helicopters);

      if (hit) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);

        const kind =
          p.weaponKey === 'cannon105'
            ? 'heavy'
            : p.weaponKey === 'cannon40'
              ? 'medium'
              : 'small';
        this.spawnExplosion(
          hit.hitPos,
          p.state.spec.aoeRadius,
          hit.hitType === 'airburst' ? 'medium' : kind
        );

        if (onImpact) {
          onImpact(p.weaponKey, hit);
        }
        continue;
      }

      if (!p.state.alive) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.mesh.position.set(p.state.x, p.state.y, p.state.z);
      p.mesh.lookAt(
        p.state.x + p.state.vx,
        p.state.y + p.state.vy,
        p.state.z + p.state.vz
      );
    }

    // 2. Explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.life += dt;
      const t = Math.min(1, ex.life / ex.maxLife);

      // Boule de feu rapide puis dissipation
      const fireT = Math.min(1, ex.life / (ex.maxLife * 0.28));
      const coreScale = Math.max(0.1, ex.radius * 0.52 * Math.sin(fireT * Math.PI));
      ex.core.scale.setScalar(coreScale);
      ex.core.material.opacity = Math.max(0, 1 - fireT * 1.15);
      ex.core.visible = fireT < 1;

      // Onde de choc
      const ringT = Math.min(1, ex.life / (ex.maxLife * 0.55));
      ex.ring.scale.set(1 + ex.radius * ringT * 1.05, 1, 1 + ex.radius * ringT * 1.05);
      ex.ring.material.opacity = Math.max(0, (1 - ringT) * 0.72);
      ex.ring.visible = ringT < 1;

      // Fumée
      for (const s of ex.smokePuffs) {
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        s.vx *= Math.exp(-1.9 * dt);
        s.vz *= Math.exp(-1.9 * dt);
        s.vy *= Math.exp(-0.7 * dt);
        s.mesh.scale.addScalar(dt * ex.radius * 0.16);
        s.mesh.material.opacity = Math.max(0, (1 - t) * 0.68);
      }

      // Étincelles
      for (const sp of ex.sparks) {
        sp.vy -= 30 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        if (sp.mesh.position.y < -0.3) sp.mesh.visible = false;
      }

      if (ex.life >= ex.maxLife) {
        this.scene.remove(ex.group);
        this.explosions.splice(i, 1);
      }
    }

    // 3. Lumières flash
    for (const f of this.flashPool) {
      if (f.life > 0) {
        f.life -= dt;
        f.light.intensity = f.peak * Math.max(0, f.life / f.maxLife);
        if (f.life <= 0) f.light.visible = false;
      }
    }

    // 4. Traceurs des unités au sol
    for (let i = this.groundTracers.length - 1; i >= 0; i--) {
      const tr = this.groundTracers[i];
      tr.progress += (tr.speed * dt) / Math.max(1, tr.dist);
      if (tr.progress >= 1) {
        this.scene.remove(tr.mesh);
        this.groundTracers.splice(i, 1);
        continue;
      }
      tr.mesh.position.lerpVectors(tr.from, tr.to, tr.progress);
    }

    // 5. Fusées de largage
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const fl = this.flares[i];
      fl.life += dt;
      const pulse = 8 + Math.sin(fl.life * 8) * 2.5;
      fl.ring.scale.set(pulse, 1, pulse);
      for (const s of fl.smokePuffs) {
        s.mesh.position.y += dt * 3.8;
        s.mesh.position.x += Math.sin(fl.life * 2 + s.phase) * dt * 1.2;
      }
      if (fl.life >= fl.duration) {
        this.scene.remove(fl.group);
        this.flares.splice(i, 1);
      }
    }
  }
}
