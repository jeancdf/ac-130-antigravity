// Monde 3D haute fidélité — Saint-Val (textures aériennes 2K, ombres douces dynamiques,
// rivière & ponts en pierre, 135+ bâtiments destructibles, base militaire réaliste).

import * as THREE from '../vendor/three.module.min.js';
import { SAFE_ZONE, VISUAL_HALF_SIZE } from './config.js';
import { getTerrainHeight, WATER_LEVEL } from './terrain.js';
import { buildAerialGroundTexture, buildFacadeTexture, buildRoofTexture } from './textures.js';
import { applyThermal, setThermalMode } from './thermal.js';

export class WorldScene {
  constructor(layout) {
    this.layout = layout;
    this.scene = new THREE.Scene();
    this.opticsMode = 'WHOT';
    this.buildingMeshes = new Map();
    this.time = 0;

    this.scene.background = new THREE.Color(0x1f2630);
    this.scene.fog = new THREE.FogExp2(0x3a3e46, 0.00072);

    this.facadeTexWarm = buildFacadeTexture(1, true);
    this.facadeTexCool = buildFacadeTexture(3, false);
    this.roofTileTex = buildRoofTexture('tile');
    this.roofFlatTex = buildRoofTexture('flat');

    this._buildSky();
    this._buildLights();
    this._buildTerrain();
    this._buildRiverAndBridges();
    this._buildSafeZone();
    this._buildBuildings();
    this._buildTrees();
    this._buildParkedCars();
    this._buildImpactRing();

    setThermalMode(this.opticsMode);
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(1600, 24, 16);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const top = new THREE.Color(0x182438);
    const mid = new THREE.Color(0xb87654);
    const low = new THREE.Color(0x282d35);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(-1, Math.min(1, pos.getY(i) / 1600));
      if (t >= 0) c.copy(mid).lerp(top, Math.pow(t, 0.5));
      else c.copy(mid).lerp(low, Math.min(1, -t * 3.5));
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = applyThermal(
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
      { heat: 0.08, detail: 0.0, light: 0.0 }
    );
    this.skyMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.skyMesh);
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight(0xc8dcf5, 0x625644, 2.25);
    this.scene.add(this.hemiLight);

    // Soleil rasant de crépuscule : ombres longues ultra-lisibles depuis 460 m d'altitude
    this.sunLight = new THREE.DirectionalLight(0xffd2a4, 4.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 240;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 120;
    this.sunLight.shadow.camera.far = 1150;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.08;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.sunOffset = new THREE.Vector3(-420, 265, -240);
    this.updateShadowFocus(SAFE_ZONE.x, SAFE_ZONE.z);

    const szY = getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z);
    this.safeFlood = new THREE.PointLight(0xffdca0, 260, 210, 1.3);
    this.safeFlood.position.set(SAFE_ZONE.x, szY + 26, SAFE_ZONE.z);
    this.scene.add(this.safeFlood);
  }

  /**
   * Aligne la caméra d'ombres sur le point visé (snappée sur texels pour éviter tout scintillement).
   */
  updateShadowFocus(tx, tz) {
    const step = 4.0;
    const sx = Math.round(tx / step) * step;
    const sz = Math.round(tz / step) * step;
    this.sunLight.target.position.set(sx, 0, sz);
    this.sunLight.position.set(sx + this.sunOffset.x, this.sunOffset.y, sz + this.sunOffset.z);
  }

  _buildTerrain() {
    const size = VISUAL_HALF_SIZE * 2;
    const segs = 148;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, getTerrainHeight(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();

    const aerialTex = buildAerialGroundTexture(this.layout);
    const mat = applyThermal(
      new THREE.MeshLambertMaterial({ map: aerialTex }),
      { heat: 0.34, detail: 0.62, light: 0.36 }
    );

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);
  }

  _buildRiverAndBridges() {
    // Plan d'eau froid en continu (noir profond en WHOT, blanc froid en BHOT)
    const waterGeo = new THREE.PlaneGeometry(VISUAL_HALF_SIZE * 2, VISUAL_HALF_SIZE * 2, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x162936 }),
      { heat: 0.05, detail: 0.05, light: 0.14 }
    );
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = WATER_LEVEL;
    waterMesh.receiveShadow = true;
    this.scene.add(waterMesh);

    // Ponts en pierre franchissant la rivière
    const stoneMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x8d887c }),
      { heat: 0.42, detail: 0.28, light: 0.32 }
    );
    const asphaltMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x2f3235 }),
      { heat: 0.38, detail: 0.20, light: 0.24 }
    );

    for (const br of this.layout.bridges) {
      const g = new THREE.Group();
      const deckY = 1.65;
      g.position.set(br.x, deckY, br.z);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(br.length, 0.9, br.width), asphaltMat);
      deck.receiveShadow = true;
      deck.castShadow = true;
      g.add(deck);

      const p1 = new THREE.Mesh(new THREE.BoxGeometry(br.length, 1.8, 1.2), stoneMat);
      p1.position.set(0, 0.9, -br.width * 0.5 + 0.6);
      p1.castShadow = true;
      const p2 = p1.clone();
      p2.position.z = br.width * 0.5 - 0.6;
      g.add(p1, p2);

      // Piles en pierre
      const pier1 = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.5, br.width + 1.5), stoneMat);
      pier1.position.set(-10, -2.2, 0);
      const pier2 = pier1.clone();
      pier2.position.x = 10;
      g.add(pier1, pier2);

      this.scene.add(g);
    }
  }

  _buildSafeZone() {
    const baseY = getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z);
    const group = new THREE.Group();
    group.position.set(SAFE_ZONE.x, baseY, SAFE_ZONE.z);

    // Barrières Hesco / sacs de sable (réalistes, zéro néon d'arcade)
    const wallMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x9b8f74 }),
      { heat: 0.44, detail: 0.24, light: 0.36 }
    );
    const segCount = 20;
    for (let i = 0; i < segCount; i++) {
      if (i % 5 === 0) continue; // 4 entrées pour civils et véhicules
      const a = (i / segCount) * Math.PI * 2;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(12.5, 2.8, 2.6), wallMat);
      seg.position.set(Math.cos(a) * (SAFE_ZONE.radius - 1.5), 1.4, Math.sin(a) * (SAFE_ZONE.radius - 1.5));
      seg.rotation.y = -a + Math.PI * 0.5;
      seg.castShadow = true;
      seg.receiveShadow = true;
      group.add(seg);
    }

    // Tentes militaires camouflées
    const tentMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x5c664e }),
      { heat: 0.48, detail: 0.22, light: 0.34 }
    );
    for (const to of [
      { x: -18, z: -15, ry: 0.28 },
      { x: 16, z: -16, ry: -0.35 },
      { x: -16, z: 18, ry: 0.9 },
    ]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(11, 3.8, 6.2), tentMat);
      base.position.set(to.x, 1.9, to.z);
      base.rotation.y = to.ry;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const ridge = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.4, 4), tentMat);
      ridge.scale.set(1.7, 1, 0.95);
      ridge.rotation.y = to.ry + Math.PI * 0.25;
      ridge.position.set(to.x, 4.9, to.z);
      ridge.castShadow = true;
      group.add(ridge);
    }

    // Camions logistiques alliés (moteurs tièdes)
    const truckMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x4b5542 }),
      { heat: 0.62, detail: 0.22, light: 0.32 }
    );
    for (const tk of [{ x: 18, z: 18, ry: -0.7 }, { x: 24, z: 6, ry: 0.15 }]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.0, 8.2), truckMat);
      truck.position.set(tk.x, 1.5, tk.z);
      truck.rotation.y = tk.ry;
      truck.castShadow = true;
      group.add(truck);
    }

    // 4 miradors / mâts projecteurs avec balises IR discrètes
    const towerMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x676b66 }),
      { heat: 0.28, detail: 0.2, light: 0.32 }
    );
    const beaconMat = applyThermal(
      new THREE.MeshBasicMaterial({ color: 0xc2ffdf }),
      { heat: 1.55, detail: 0.0, light: 0.0, pulse: 4.8 }
    );

    for (const post of this.layout.safeZonePosts) {
      const lx = post.x - SAFE_ZONE.x;
      const lz = post.z - SAFE_ZONE.z;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(5.5, 8.5, 5.5), towerMat);
      tower.position.set(lx, 4.25, lz);
      tower.castShadow = true;
      group.add(tower);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), beaconMat);
      beacon.position.set(lx, 9.6, lz);
      group.add(beacon);
    }

    this.scene.add(group);
  }

  _buildBuildings() {
    const chimneyMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x6b5b52 }),
      { heat: 0.34, detail: 0.18, light: 0.28 }
    );

    for (let i = 0; i < this.layout.buildings.length; i++) {
      const b = this.layout.buildings[i];
      const group = new THREE.Group();
      group.position.set(b.x, b.baseY, b.z);

      const isUrban = b.zone === 'urban';
      const wallMat = applyThermal(
        new THREE.MeshLambertMaterial({
          color: b.color,
          map: b.kind === 'silo' || b.kind === 'barn' ? null : isUrban ? this.facadeTexWarm : this.facadeTexCool,
        }),
        { heat: isUrban ? 0.44 : 0.39, detail: 0.34, light: 0.42 }
      );
      const roofMat = applyThermal(
        new THREE.MeshLambertMaterial({
          color: b.roofColor,
          map: b.kind === 'apartment' || b.kind === 'warehouse' ? this.roofFlatTex : this.roofTileTex,
        }),
        { heat: 0.31, detail: 0.34, light: 0.36 }
      );

      if (b.kind === 'silo') {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(b.w * 0.48, b.w * 0.5, b.h, 12), wallMat);
        cyl.position.y = b.h * 0.5;
        cyl.castShadow = true;
        cyl.receiveShadow = true;
        group.add(cyl);

        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(b.w * 0.49, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
          roofMat
        );
        cap.position.y = b.h;
        group.add(cap);
      } else {
        const bodyH = b.kind === 'barn' || b.kind === 'farmhouse' || b.kind === 'townhouse' ? b.h * 0.72 : b.h;
        const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, bodyH, b.d), wallMat);
        body.position.y = bodyH * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        if (b.kind === 'church') {
          const steeple = new THREE.Mesh(new THREE.BoxGeometry(8, b.h * 0.9, 8), wallMat);
          steeple.position.set(0, b.h + b.h * 0.25, -b.d * 0.28);
          steeple.castShadow = true;
          group.add(steeple);

          const spire = new THREE.Mesh(new THREE.ConeGeometry(5.5, 16, 4), roofMat);
          spire.position.set(0, b.h + b.h * 0.7 + 8, -b.d * 0.28);
          spire.rotation.y = Math.PI * 0.25;
          spire.castShadow = true;
          group.add(spire);
        } else if (b.kind === 'barn' || b.kind === 'farmhouse' || b.kind === 'townhouse') {
          // Toit à deux pans
          const roofH = b.h * 0.36;
          const rGeo = new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.72, roofH, 4);
          const roof = new THREE.Mesh(rGeo, roofMat);
          roof.rotation.y = Math.PI * 0.25;
          roof.scale.set(b.w / Math.max(b.w, b.d), 1, b.d / Math.max(b.w, b.d));
          roof.position.y = bodyH + roofH * 0.46;
          roof.castShadow = true;
          roof.receiveShadow = true;
          group.add(roof);

          if (i % 3 === 0) {
            const ch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.8, 1.1), chimneyMat);
            ch.position.set(b.w * 0.22, bodyH + roofH * 0.6, -b.d * 0.15);
            group.add(ch);
          }
        } else {
          // Immeuble / entrepôt avec acrotère + blocs CVC
          const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.5, 0.85, b.d + 0.5), roofMat);
          cap.position.y = bodyH + 0.35;
          cap.receiveShadow = true;
          group.add(cap);

          if (b.h > 12) {
            const hvac = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 2.8), chimneyMat);
            hvac.position.set(b.w * 0.18, bodyH + 1.4, -b.d * 0.14);
            hvac.castShadow = true;
            group.add(hvac);
          }
        }
      }

      this.scene.add(group);
      this.buildingMeshes.set(b.id, { group, building: b, rubble: null });
    }
  }

  /**
   * Transforme visuellement un bâtiment effondré en tas de gravats calcinés fumants.
   */
  collapseBuildingVisual(b) {
    const entry = this.buildingMeshes.get(b.id);
    if (!entry || entry.rubble) return;

    this.scene.remove(entry.group);
    const rubbleGroup = new THREE.Group();
    rubbleGroup.position.set(b.x, b.baseY, b.z);

    const charMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x35312e }),
      { heat: 0.62, detail: 0.3, light: 0.25 } // gravats encore chauds !
    );
    const dustMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x5c5750 }),
      { heat: 0.36, detail: 0.25, light: 0.28 }
    );

    const mound = new THREE.Mesh(new THREE.BoxGeometry(b.w * 1.05, 2.4, b.d * 1.05), dustMat);
    mound.position.y = 1.1;
    mound.receiveShadow = true;
    rubbleGroup.add(mound);

    for (let k = 0; k < 5; k++) {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(b.w * (0.25 + Math.random() * 0.25), 1.4 + Math.random() * 1.6, b.d * (0.22 + Math.random() * 0.22)),
        k % 2 === 0 ? charMat : dustMat
      );
      slab.position.set((Math.random() - 0.5) * b.w * 0.55, 1.8, (Math.random() - 0.5) * b.d * 0.55);
      slab.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 3, (Math.random() - 0.5) * 0.5);
      rubbleGroup.add(slab);
    }

    this.scene.add(rubbleGroup);
    entry.rubble = rubbleGroup;
  }

  resetDestructibleBuildings() {
    for (const entry of this.buildingMeshes.values()) {
      const b = entry.building;
      if (b.destroyed || entry.rubble) {
        b.destroyed = false;
        b.hp = b.maxHp;
        b.maxY = b.origMaxY;
        if (entry.rubble) {
          this.scene.remove(entry.rubble);
          entry.rubble = null;
        }
        this.scene.add(entry.group);
      }
    }
  }

  _buildTrees() {
    const trunkMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x4b3826 }),
      { heat: 0.19, detail: 0.15, light: 0.22 }
    );
    const pineMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x264222 }),
      { heat: 0.22, detail: 0.22, light: 0.30 }
    );
    const leafMat = applyThermal(
      new THREE.MeshLambertMaterial({ color: 0x355427 }),
      { heat: 0.25, detail: 0.22, light: 0.32 }
    );

    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.65, 3.8, 5);
    const pineGeo = new THREE.ConeGeometry(3.6, 10.5, 6);
    const leafGeo = new THREE.DodecahedronGeometry(3.8, 0);

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, this.layout.trees.length);
    const pines = this.layout.trees.filter((t) => t.pine);
    const leaves = this.layout.trees.filter((t) => !t.pine);

    const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, Math.max(1, pines.length));
    const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, Math.max(1, leaves.length));
    pineInst.castShadow = true;
    leafInst.castShadow = true;

    const dummy = new THREE.Object3D();
    let pi = 0;
    let li = 0;

    for (let i = 0; i < this.layout.trees.length; i++) {
      const t = this.layout.trees[i];
      dummy.position.set(t.x, t.y + 1.8 * t.scale, t.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, t.y + (t.pine ? 7.2 : 5.5) * t.scale, t.z);
      dummy.updateMatrix();
      if (t.pine) pineInst.setMatrixAt(pi++, dummy.matrix);
      else leafInst.setMatrixAt(li++, dummy.matrix);
    }

    this.scene.add(trunkInst);
    if (pines.length > 0) this.scene.add(pineInst);
    if (leaves.length > 0) this.scene.add(leafInst);
  }

  _buildParkedCars() {
    const bodyGeo = new THREE.BoxGeometry(2.1, 1.4, 4.4);
    const cabGeo = new THREE.BoxGeometry(1.85, 0.85, 2.2);
    for (const car of this.layout.parkedCars) {
      const mat = applyThermal(
        new THREE.MeshLambertMaterial({ color: car.color }),
        { heat: 0.36, detail: 0.22, light: 0.32 } // voitures éteintes = tièdes/froides
      );
      const body = new THREE.Mesh(bodyGeo, mat);
      body.position.set(car.x, car.y + 0.72, car.z);
      body.rotation.y = car.rotY;
      body.castShadow = true;
      this.scene.add(body);

      const cab = new THREE.Mesh(cabGeo, mat);
      cab.position.set(car.x, car.y + 1.65, car.z);
      cab.rotation.y = car.rotY;
      this.scene.add(cab);
    }
  }

  _buildImpactRing() {
    this.impactRingGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.90, 1.0, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.impactRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.impactRing = new THREE.Mesh(ringGeo, this.impactRingMat);
    this.impactRingGroup.add(this.impactRing);
    this.scene.add(this.impactRingGroup);
  }

  updateImpactRing(point, radius, mode = 'weapon', obstructed = false) {
    if (!point) {
      this.impactRingGroup.visible = false;
      return;
    }
    this.impactRingGroup.visible = true;
    this.impactRingGroup.position.set(point.x, point.y + 0.45, point.z);
    const r = Math.max(2.5, radius);
    this.impactRing.scale.set(r, 1, r);
    if (mode === 'drop') {
      this.impactRingMat.color.setHex(0x62ffb8);
      this.impactRingMat.opacity = 0.75;
    } else if (obstructed) {
      this.impactRingMat.color.setHex(0xff3b2f);
      this.impactRingMat.opacity = 0.75;
    } else if (this.opticsMode === 'BHOT') {
      this.impactRingMat.color.setHex(0x111111);
      this.impactRingMat.opacity = 0.45;
    } else {
      this.impactRingMat.color.setHex(0xffffff);
      this.impactRingMat.opacity = 0.36;
    }
  }

  setOpticsMode(mode) {
    this.opticsMode = mode;
    setThermalMode(mode);
    if (mode === 'TV') {
      this.scene.background.setHex(0x6e7b8a);
      this.scene.fog.color.setHex(0x9aa3ab);
      this.scene.fog.density = 0.00052;
      this.skyMesh.visible = true;
      this.safeFlood.intensity = 260;
    } else {
      this.scene.background.setHex(0x181a1c);
      this.scene.fog.color.setHex(0x1d2023);
      this.scene.fog.density = 0.00038;
      this.skyMesh.visible = false;
      this.safeFlood.intensity = 0;
    }
  }

  update(dt) {
    this.time += dt;
  }
}
