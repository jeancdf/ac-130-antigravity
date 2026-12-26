// Moteur d'effets spéciaux GPU (THREE.Points organique) :
// - Impacts d'artillerie réalistes (colonne de terre centrale déchiquetée, poussière granuleuse, mottes, flash thermique, cratères refroidissants)
// - Traceurs lents brillants AC-130 & tirs sol
// - Colonnes de fumée persistantes d'incendies d'ambiance
// - Leurres thermiques en cascade (F) et missiles sol-air (SAM) visibles

import * as THREE from '../vendor/three.module.min.js';
import { RULES, WEAPONS } from './config.js';
import { createProjectile, stepProjectile } from './ballistics.js';
import { getTerrainHeight, WATER_LEVEL } from './terrain.js';
import { buildDustSprite } from './textures.js';
import { applyThermal, thermalUniforms } from './thermal.js';

const MAX_PARTICLES = 3400;
const MAX_CRATERS = 55;
const MAX_FLASH_LIGHTS = 5;

const PARTICLE_VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aHeat;
  attribute vec3 aColor;
  varying float vAlpha;
  varying float vHeat;
  varying vec3 vColor;
  uniform float uPixelScale;

  void main() {
    vAlpha = aAlpha;
    vHeat = aHeat;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPixelScale / max(15.0, -mvPosition.z), 1.5, 165.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAG = `
  precision mediump float;
  uniform sampler2D tSprite;
  uniform float uIR;
  varying float vAlpha;
  varying float vHeat;
  varying vec3 vColor;

  void main() {
    vec4 tex = texture2D(tSprite, gl_PointCoord);
    float a = tex.a * vAlpha;
    if (a < 0.02) discard;
    if (uIR > 0.5) {
      gl_FragColor = vec4(vec3(vHeat), a);
    } else {
      gl_FragColor = vec4(vColor, a);
    }
  }
`;

export class ProjectileManager {
  constructor(scene, buildings, ambientFires = []) {
    this.scene = scene;
    this.buildings = buildings;
    this.ambientFires = ambientFires;
    this.opticsMode = 'WHOT';

    this.projectiles = [];
    this.groundTracers = [];
    this.flares = [];
    this.samMissiles = [];
    this.dropFlares = [];
    this.craters = [];
    this.smokeTimer = 0;
    this.nextId = 1;

    this.tracerGeo = new THREE.BoxGeometry(1, 1, 1);
    this.craterGeo = new THREE.CircleGeometry(1, 20);
    this.craterGeo.rotateX(-Math.PI / 2);

    this._initParticles();
    this._initFlashLights();
  }

  _initParticles() {
    this.pCount = MAX_PARTICLES;
    this.pPos = new Float32Array(MAX_PARTICLES * 3);
    this.pCol = new Float32Array(MAX_PARTICLES * 3);
    this.pSize = new Float32Array(MAX_PARTICLES);
    this.pAlpha = new Float32Array(MAX_PARTICLES);
    this.pHeat = new Float32Array(MAX_PARTICLES);

    this.pMeta = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pMeta[i] = { active: false, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size0: 1, grow: 0, gravity: 0, drag: 1, alpha0: 0, heat0: 0.5, heatEnd: 0.3 };
    }
    this.pCursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.pAlpha, 1));
    geo.setAttribute('aHeat', new THREE.BufferAttribute(this.pHeat, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        tSprite: { value: buildDustSprite() },
        uIR: thermalUniforms.uIR,
        uPixelScale: { value: window.innerHeight * 0.9 },
      },
    });

    this.particleMat = mat;
    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);
  }

  _initFlashLights() {
    this.flashPool = [];
    for (let i = 0; i < MAX_FLASH_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffcb82, 0, 180, 1.5);
      l.visible = false;
      this.scene.add(l);
      this.flashPool.push({ light: l, life: 0, maxLife: 0.25, peak: 0 });
    }
  }

  resize() {
    this.particleMat.uniforms.uPixelScale.value = window.innerHeight * 1.15;
  }

  setOpticsMode(mode) {
    this.opticsMode = mode;
  }

  reset() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const tr of this.groundTracers) this.scene.remove(tr.mesh);
    for (const fl of this.flares) this.scene.remove(fl.mesh);
    for (const m of this.samMissiles) this.scene.remove(m.mesh);
    for (const df of this.dropFlares) this.scene.remove(df.group);
    for (const c of this.craters) this.scene.remove(c.mesh);

    this.projectiles = [];
    this.groundTracers = [];
    this.flares = [];
    this.samMissiles = [];
    this.dropFlares = [];
    this.craters = [];

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pMeta[i].active = false;
      this.pAlpha[i] = 0;
    }
    this.particlePoints.geometry.attributes.aAlpha.needsUpdate = true;
    for (const f of this.flashPool) { f.light.visible = false; f.life = 0; }
  }

  emit({ x, y, z, vx = 0, vy = 0, vz = 0, life = 1.2, size = 3, grow = 3, r = 0.5, g = 0.45, b = 0.4, alpha = 0.7, gravity = 0, drag = 1.1, heat = 0.5, heatEnd = 0.25 }) {
    const i = this.pCursor;
    this.pCursor = (this.pCursor + 1) % MAX_PARTICLES;

    const m = this.pMeta[i];
    m.active = true;
    m.vx = vx; m.vy = vy; m.vz = vz;
    m.life = 0; m.maxLife = life;
    m.size0 = size; m.grow = grow;
    m.gravity = gravity; m.drag = drag;
    m.alpha0 = alpha;
    m.heat0 = heat; m.heatEnd = heatEnd;

    this.pPos[i * 3] = x;
    this.pPos[i * 3 + 1] = y;
    this.pPos[i * 3 + 2] = z;
    this.pCol[i * 3] = r;
    this.pCol[i * 3 + 1] = g;
    this.pCol[i * 3 + 2] = b;
    this.pSize[i] = size;
    this.pAlpha[i] = alpha;
    this.pHeat[i] = heat;
  }

  fireCannon(weaponKey, muzzlePos, dir, aircraftVel, targetPos, expectedTof, spreadMult = 1.0, extraSpreadRad = 0) {
    const spec = WEAPONS[weaponKey];
    const state = createProjectile({
      id: this.nextId++,
      weaponKey,
      muzzlePos,
      dir,
      aircraftVel,
      weaponSpec: spec,
      targetPos,
      expectedTof,
      spreadMult,
      extraSpreadRad,
    });

    const mat = applyThermal(
      new THREE.MeshBasicMaterial({ color: spec.tracerColor }),
      { heat: 2.1, detail: 0, light: 0 }
    );
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.scale.set(spec.tracerWidth, spec.tracerWidth, spec.tracerLength);
    mesh.position.set(state.x, state.y, state.z);
    this.scene.add(mesh);

    this.projectiles.push({ state, mesh, weaponKey });
  }

  spawnGroundTracer(fromPos, toPos, isFriendly = true, heavy = false) {
    const dist = Math.hypot(toPos.x - fromPos.x, toPos.y - fromPos.y, toPos.z - fromPos.z);
    if (dist < 1) return;

    const mat = applyThermal(
      new THREE.MeshBasicMaterial({ color: isFriendly ? 0x62f5c5 : 0xff623b }),
      { heat: isFriendly ? 1.45 : 1.75, detail: 0, light: 0 }
    );
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.scale.set(heavy ? 0.65 : 0.28, heavy ? 0.65 : 0.28, Math.min(dist, heavy ? 16 : 8));
    mesh.position.set(fromPos.x, fromPos.y, fromPos.z);
    mesh.lookAt(toPos.x, toPos.y, toPos.z);
    this.scene.add(mesh);

    this.groundTracers.push({
      mesh,
      from: new THREE.Vector3(fromPos.x, fromPos.y, fromPos.z),
      to: new THREE.Vector3(toPos.x, toPos.y, toPos.z),
      speed: heavy ? 200 : 250,
      progress: 0,
      dist,
    });
  }

  /**
   * Salve de leurres thermiques en cascade depuis les ailes de l'AC-130.
   */
  launchFlareSalvo(aircraftPos, aircraftVel) {
    const right = new THREE.Vector3(-aircraftVel.z, 0, aircraftVel.x).normalize();
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const mat = applyThermal(
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
        { heat: 2.35, detail: 0, light: 0 }
      );
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 5), mat);
      const offset = side * (10 + i * 2.5);
      mesh.position.set(
        aircraftPos.x + right.x * offset,
        aircraftPos.y - 2 - (i % 3) * 1.5,
        aircraftPos.z + right.z * offset
      );
      this.scene.add(mesh);

      this.flares.push({
        mesh,
        vx: aircraftVel.x * 0.6 + right.x * side * (16 + Math.random() * 14) + (Math.random() - 0.5) * 6,
        vy: -14 - Math.random() * 10,
        vz: aircraftVel.z * 0.6 + right.z * side * (16 + Math.random() * 14) + (Math.random() - 0.5) * 6,
        life: 0,
        maxLife: RULES.flareBurnSeconds + Math.random() * 0.8,
      });
    }
  }

  hasActiveFlares() {
    return this.flares.length > 0;
  }

  launchSamMissile(fromPos, flightTime = RULES.samFlightSeconds) {
    const mat = applyThermal(
      new THREE.MeshBasicMaterial({ color: 0xffd27a }),
      { heat: 2.4, detail: 0, light: 0 }
    );
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5.2, 6), mat);
    mesh.position.set(fromPos.x, fromPos.y + 4, fromPos.z);
    this.scene.add(mesh);

    this.samMissiles.push({
      id: this.nextId++,
      mesh,
      x: fromPos.x,
      y: fromPos.y + 4,
      z: fromPos.z,
      age: 0,
      eta: flightTime,
      distracted: false,
      flareTarget: null,
      alive: true,
    });
  }

  spawnDropFlare(x, z, duration = 3.6) {
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y + 0.3, z);

    const ringGeo = new THREE.RingGeometry(8.5, 10.2, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = applyThermal(
      new THREE.MeshBasicMaterial({ color: 0x5effb8, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
      { heat: 1.5, detail: 0, light: 0 }
    );
    group.add(new THREE.Mesh(ringGeo, ringMat));
    this.scene.add(group);
    this.dropFlares.push({ group, x, y, z, life: 0, duration });
  }

  /**
   * Impacts photo-inspirés : colonne de terre centrale déchiquetée, épaules asymétriques,
   * mottes lourdes, filaments chauds, poussière granuleuse et cratère thermique refroidissant.
   */
  spawnArtilleryImpact(pos, gunKey, hitType = 'ground') {
    const isWater = hitType === 'water';
    const scale = gunKey === 'cannon105' ? 1.85 : gunKey === 'cannon40' ? 1.0 : 0.42;
    const dustBase = isWater ? [0.76, 0.80, 0.84] : [0.44, 0.39, 0.32];
    const darkBase = isWater ? [0.38, 0.44, 0.50] : [0.18, 0.16, 0.13];

    // Humeur asymétrique par obus (aucun impact identique)
    const favAng = Math.random() * Math.PI * 2;
    const dirX = Math.cos(favAng);
    const dirZ = Math.sin(favAng);

    // 1. Flash / cœur thermique brûlant bref (105 mm / 40 mm)
    if (gunKey !== 'cannon25') {
      const flashCount = gunKey === 'cannon105' ? 7 : 3;
      for (let i = 0; i < flashCount; i++) {
        this.emit({
          x: pos.x + (Math.random() - 0.5) * 4 * scale,
          y: pos.y + 1.5 + Math.random() * 4 * scale,
          z: pos.z + (Math.random() - 0.5) * 4 * scale,
          vx: (Math.random() - 0.5) * 14 * scale,
          vy: 10 + Math.random() * 14 * scale,
          vz: (Math.random() - 0.5) * 14 * scale,
          life: 0.24 + Math.random() * 0.2,
          size: (gunKey === 'cannon105' ? 16 : 9) * (0.7 + Math.random() * 0.5),
          grow: 18 * scale,
          r: 1.0, g: 0.82, b: 0.45,
          alpha: 0.95,
          heat: 2.35, heatEnd: 0.9,
          drag: 2.4,
        });
      }
    }

    // 2. Colonne centrale de terre déchiquetée (pied sombre + sommet étiré)
    const plumeCount = gunKey === 'cannon105' ? 28 : gunKey === 'cannon40' ? 14 : 5;
    for (let i = 0; i < plumeCount; i++) {
      const hFrac = i / plumeCount;
      const spread = (1.5 + Math.random() * 6.5) * scale;
      const ang = Math.random() * Math.PI * 2;
      const vy = (14 + (1 - hFrac * 0.35) * 44) * scale * (0.75 + Math.random() * 0.45);
      const isDark = hFrac < 0.45;
      const col = isDark ? darkBase : dustBase;
      this.emit({
        x: pos.x + Math.cos(ang) * spread * 0.45,
        y: pos.y + 0.8 + hFrac * 2.5,
        z: pos.z + Math.sin(ang) * spread * 0.45,
        vx: Math.cos(ang) * spread * 1.4 + dirX * (3.5 * scale),
        vy,
        vz: Math.sin(ang) * spread * 1.4 + dirZ * (3.5 * scale),
        life: (gunKey === 'cannon105' ? 3.8 : gunKey === 'cannon40' ? 2.4 : 0.95) * (0.75 + Math.random() * 0.45),
        size: (isDark ? 4.8 : 6.2) * scale * (0.75 + Math.random() * 0.5),
        grow: (isDark ? 7 : 12) * scale,
        r: col[0], g: col[1], b: col[2],
        alpha: isDark ? 0.82 : 0.56,
        heat: hFrac < 0.25 && !isWater ? 1.35 : 0.62,
        heatEnd: 0.26,
        gravity: 16,
        drag: 1.45,
      });
    }

    // 3. Épaules de poussière basses asymétriques roulant sur le sol
    const rollCount = gunKey === 'cannon105' ? 22 : gunKey === 'cannon40' ? 11 : 4;
    for (let i = 0; i < rollCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const asym = 0.65 + 0.7 * Math.max(0, Math.cos(a - favAng));
      const spd = (10 + Math.random() * 20) * scale * asym;
      this.emit({
        x: pos.x + Math.cos(a) * 1.8 * scale,
        y: pos.y + 0.9,
        z: pos.z + Math.sin(a) * 1.8 * scale,
        vx: Math.cos(a) * spd,
        vy: (2 + Math.random() * 7) * scale,
        vz: Math.sin(a) * spd,
        life: (gunKey === 'cannon105' ? 4.8 : gunKey === 'cannon40' ? 2.9 : 1.0) * (0.75 + Math.random() * 0.4),
        size: (5.8 + Math.random() * 4.5) * scale,
        grow: 13.5 * scale,
        r: dustBase[0] * 1.08, g: dustBase[1] * 1.05, b: dustBase[2] * 1.02,
        alpha: 0.46,
        heat: gunKey === 'cannon105' ? 0.88 : 0.52,
        heatEnd: 0.24,
        gravity: 0.8,
        drag: 1.75,
      });
    }

    // 4. Mottes et débris lourds en cloche balistique
    const clodCount = gunKey === 'cannon105' ? 16 : gunKey === 'cannon40' ? 8 : 3;
    for (let i = 0; i < clodCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (12 + Math.random() * 28) * scale;
      this.emit({
        x: pos.x,
        y: pos.y + 1.2,
        z: pos.z,
        vx: Math.cos(a) * spd,
        vy: (18 + Math.random() * 34) * scale,
        vz: Math.sin(a) * spd,
        life: 1.2 + Math.random() * 1.4,
        size: 1.7 * scale * (0.6 + Math.random() * 0.7),
        grow: 0,
        r: 0.14, g: 0.12, b: 0.10,
        alpha: 0.95,
        heat: isWater ? 0.2 : 1.15,
        heatEnd: 0.35,
        gravity: 28,
        drag: 0.28,
      });
    }

    // 5. Lumière flash dynamique (visible surtout en mode TV crépuscule)
    if (gunKey !== 'cannon25') {
      const slot = this.flashPool.find((f) => f.life <= 0) || this.flashPool[0];
      slot.light.position.set(pos.x, pos.y + 7, pos.z);
      slot.light.distance = gunKey === 'cannon105' ? 210 : 120;
      slot.peak = gunKey === 'cannon105' ? 320 : 150;
      slot.light.intensity = slot.peak;
      slot.maxLife = gunKey === 'cannon105' ? 0.40 : 0.22;
      slot.life = slot.maxLife;
      slot.light.visible = true;
    }

    // 6. Cratère noir persistant refroidissant au sol
    if (!isWater && hitType !== 'airburst' && gunKey !== 'cannon25') {
      this._addCrater(pos, WEAPONS[gunKey].craterRadius);
    }
  }

  _addCrater(pos, craterR) {
    const gy = getTerrainHeight(pos.x, pos.z);
    if (Math.abs(pos.y - gy) > 3.0) return;
    const mat = applyThermal(
      new THREE.MeshBasicMaterial({ color: 0x161412, transparent: true, opacity: 0.78, depthWrite: false }),
      { heat: 1.18, detail: 0, light: 0 } // cratère chaud en thermique !
    );
    const mesh = new THREE.Mesh(this.craterGeo, mat);
    mesh.scale.set(craterR, 1, craterR);
    mesh.position.set(pos.x, gy + 0.22, pos.z);
    this.scene.add(mesh);
    this.craters.push({ mesh, mat, age: 0 });

    if (this.craters.length > MAX_CRATERS) {
      const old = this.craters.shift();
      this.scene.remove(old.mesh);
    }
  }

  update(dt, aircraft, helicopters, callbacks) {
    // 1. Colonnes de fumée persistantes des incendies urbains / fermiers
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.22) {
      this.smokeTimer = 0;
      for (const f of this.ambientFires) {
        const y = getTerrainHeight(f.x, f.z);
        this.emit({
          x: f.x + (Math.random() - 0.5) * 4,
          y: y + 2,
          z: f.z + (Math.random() - 0.5) * 4,
          vx: 4.5 + (Math.random() - 0.5) * 2.5,
          vy: 7.5 + Math.random() * 4.5,
          vz: 1.8 + (Math.random() - 0.5) * 2.2,
          life: 6.5,
          size: 7 + Math.random() * 5,
          grow: 18,
          r: 0.16, g: 0.15, b: 0.14,
          alpha: 0.42,
          heat: 0.92,
          heatEnd: 0.30,
          drag: 0.4,
        });
      }
    }

    // 2. Projectiles AC-130
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const hit = stepProjectile(p.state, dt, this.buildings, helicopters);

      // Fine traînée de fumée derrière les obus de 105 mm
      if (p.weaponKey === 'cannon105' && Math.random() < 0.7) {
        this.emit({
          x: p.state.x, y: p.state.y, z: p.state.z,
          life: 0.9, size: 2.2, grow: 5.5,
          r: 0.78, g: 0.76, b: 0.70, alpha: 0.28, heat: 0.9, heatEnd: 0.25,
        });
      }

      if (hit) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        this.spawnArtilleryImpact(hit.hitPos, p.weaponKey, hit.hitType);
        callbacks?.onImpact?.(p.weaponKey, hit);
        continue;
      }

      if (!p.state.alive) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.mesh.position.set(p.state.x, p.state.y, p.state.z);
      p.mesh.lookAt(p.state.x + p.state.vx, p.state.y + p.state.vy, p.state.z + p.state.vz);
    }

    // 3. Leurres thermiques
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const fl = this.flares[i];
      fl.life += dt;
      fl.vy -= 14 * dt;
      fl.vx *= Math.exp(-0.6 * dt);
      fl.vz *= Math.exp(-0.6 * dt);
      fl.mesh.position.x += fl.vx * dt;
      fl.mesh.position.y += fl.vy * dt;
      fl.mesh.position.z += fl.vz * dt;

      if (Math.random() < 0.85) {
        this.emit({
          x: fl.mesh.position.x, y: fl.mesh.position.y, z: fl.mesh.position.z,
          life: 1.4, size: 3.0, grow: 7.5,
          r: 0.92, g: 0.90, b: 0.85, alpha: 0.52, heat: 1.65, heatEnd: 0.35, drag: 1.2,
        });
      }

      if (fl.life >= fl.maxLife || fl.mesh.position.y < WATER_LEVEL) {
        this.scene.remove(fl.mesh);
        this.flares.splice(i, 1);
      }
    }

    // 4. Missiles sol-air (SAM) visant l'AC-130 (déviés si leurres actifs dans la fenêtre)
    for (let i = this.samMissiles.length - 1; i >= 0; i--) {
      const m = this.samMissiles[i];
      m.age += dt;
      const tRemain = m.eta - m.age;

      if (!m.distracted && this.flares.length > 0 && tRemain < (callbacks?.flareWindow || RULES.flareDistractWindow)) {
        m.distracted = true;
        m.flareTarget = this.flares[0].mesh.position;
        callbacks?.onSamDistracted?.();
      }

      const tgt = m.distracted && m.flareTarget ? m.flareTarget : aircraft.position;
      const frac = clampDt(dt / Math.max(0.25, tRemain));
      m.x += (tgt.x - m.x) * frac * (m.distracted ? 2.2 : 1.0);
      m.y += (tgt.y - m.y) * frac * (m.distracted ? 2.2 : 1.0);
      m.z += (tgt.z - m.z) * frac * (m.distracted ? 2.2 : 1.0);
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.lookAt(tgt.x, tgt.y, tgt.z);
      m.mesh.rotateX(Math.PI * 0.5);

      this.emit({
        x: m.x, y: m.y, z: m.z,
        life: 1.8, size: 3.4, grow: 9.0,
        r: 0.90, g: 0.88, b: 0.82, alpha: 0.58, heat: 1.75, heatEnd: 0.35, drag: 0.7,
      });

      if (m.age >= m.eta) {
        this.scene.remove(m.mesh);
        this.samMissiles.splice(i, 1);
        if (m.distracted) {
          this.spawnArtilleryImpact({ x: m.x, y: m.y, z: m.z }, 'cannon40', 'airburst');
        } else {
          callbacks?.onSamHitAircraft?.();
        }
      }
    }

    // 5. Fusées vertes de largage
    for (let i = this.dropFlares.length - 1; i >= 0; i--) {
      const df = this.dropFlares[i];
      df.life += dt;
      if (Math.random() < 0.55) {
        this.emit({
          x: df.x + (Math.random() - 0.5) * 1.5, y: df.y + 1, z: df.z + (Math.random() - 0.5) * 1.5,
          vx: 2.2, vy: 8.5, vz: 1.0, life: 2.1, size: 3.2, grow: 7.5,
          r: 0.35, g: 0.95, b: 0.62, alpha: 0.45, heat: 1.35, heatEnd: 0.35, drag: 0.9,
        });
      }
      if (df.life >= df.duration) {
        this.scene.remove(df.group);
        this.dropFlares.splice(i, 1);
      }
    }

    // 6. Traceurs des unités au sol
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

    // 7. Mise à jour des particules GPU
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const m = this.pMeta[i];
      if (!m.active) continue;
      m.life += dt;
      if (m.life >= m.maxLife) {
        m.active = false;
        this.pAlpha[i] = 0;
        continue;
      }
      const t = m.life / m.maxLife;
      const damp = Math.exp(-m.drag * dt);
      m.vx *= damp;
      m.vz *= damp;
      m.vy = (m.vy - m.gravity * dt) * (m.gravity > 10 ? Math.exp(-0.25 * dt) : damp);

      this.pPos[i * 3] += m.vx * dt;
      this.pPos[i * 3 + 1] += m.vy * dt;
      this.pPos[i * 3 + 2] += m.vz * dt;
      this.pSize[i] = m.size0 + m.grow * Math.sqrt(t);
      this.pAlpha[i] = m.alpha0 * (1 - t * t);
      this.pHeat[i] = m.heat0 + (m.heatEnd - m.heat0) * t;
    }

    const geo = this.particlePoints.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
    geo.attributes.aHeat.needsUpdate = true;

    // 8. Refroidissement progressif des cratères thermiques
    for (const c of this.craters) {
      if (c.age < 24) {
        c.age += dt;
        const heat = 1.18 - Math.min(0.86, (c.age / 24) * 0.86);
        if (c.mat.userData.thermalHeat) c.mat.userData.thermalHeat.x = heat;
      }
    }

    // 9. Lumières flash
    for (const f of this.flashPool) {
      if (f.life > 0) {
        f.life -= dt;
        f.light.intensity = f.peak * Math.max(0, f.life / f.maxLife);
        if (f.life <= 0) f.light.visible = false;
      }
    }
  }
}

function clampDt(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
