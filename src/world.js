// Monde 3D Three.js — Saint-Val (campagne + quartier urbain + zone sûre)
// Inclut bascule optique temps réel : TV couleur crépuscule, WHOT (blanc chaud), BHOT (noir chaud).

import * as THREE from '../vendor/three.module.min.js';
import { SAFE_ZONE, VISUAL_HALF_SIZE } from './config.js';
import { getTerrainHeight } from './terrain.js';

function createColorEntry(mat, tvColor, whotColor, bhotColor, tvEmissive = 0x000000, whotEmissive = 0x000000, bhotEmissive = 0x000000, tvEmInt = 0, whotEmInt = 0, bhotEmInt = 0) {
  return {
    mat,
    tvColor: new THREE.Color(tvColor),
    whotColor: new THREE.Color(whotColor),
    bhotColor: new THREE.Color(bhotColor),
    tvEmissive: new THREE.Color(tvEmissive),
    whotEmissive: new THREE.Color(whotEmissive),
    bhotEmissive: new THREE.Color(bhotEmissive),
    tvEmInt,
    whotEmInt,
    bhotEmInt,
  };
}

export class WorldScene {
  constructor(layout) {
    this.layout = layout;
    this.scene = new THREE.Scene();
    this.opticsMode = 'TV';
    this.materialPalette = [];
    this.vertexColorMeshes = [];
    this.beacons = [];
    this.time = 0;

    this.scene.fog = new THREE.FogExp2(0x283244, 0.0014);
    this.scene.background = new THREE.Color(0x1f2839);

    this._buildSky();
    this._buildLights();
    this._buildTerrain();
    this._buildFields();
    this._buildRoads();
    this._buildSafeZone();
    this._buildBuildings();
    this._buildTrees();
    this._buildUrbanProps();
    this._buildImpactRing();
  }

  _registerMat(mat, whotColor, bhotColor, opts = {}) {
    this.materialPalette.push(
      createColorEntry(
        mat,
        mat.color ? mat.color.getHex() : 0xffffff,
        whotColor,
        bhotColor,
        mat.emissive ? mat.emissive.getHex() : 0x000000,
        opts.whotEmissive ?? 0x000000,
        opts.bhotEmissive ?? 0x000000,
        mat.emissiveIntensity ?? 0,
        opts.whotEmInt ?? 0,
        opts.bhotEmInt ?? 0
      )
    );
    return mat;
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(1100, 24, 16);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const tvTop = new THREE.Color(0x131d32);
    const tvHorizon = new THREE.Color(0xc8744a);
    const tvLow = new THREE.Color(0x242c38);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(-1, Math.min(1, y / 1100));
      if (t >= 0) {
        c.copy(tvHorizon).lerp(tvTop, Math.pow(t, 0.55));
      } else {
        c.copy(tvHorizon).lerp(tvLow, Math.min(1, -t * 3));
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(geo, this.skyMat);
    this.scene.add(this.skyMesh);
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight(0x9fb3d9, 0x3b3328, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb47a, 1.45);
    this.sunLight.position.set(-280, 195, -240);
    this.scene.add(this.sunLight);

    // Éclairage de sécurité chaleureux sur la zone sûre
    const szY = getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z);
    this.safeFlood = new THREE.PointLight(0xffe1a8, 120, 160, 1.4);
    this.safeFlood.position.set(SAFE_ZONE.x, szY + 26, SAFE_ZONE.z);
    this.scene.add(this.safeFlood);
  }

  _buildTerrain() {
    const size = VISUAL_HALF_SIZE * 2;
    const segs = 128;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const tvColors = new Float32Array(pos.count * 3);
    const whotColors = new Float32Array(pos.count * 3);
    const bhotColors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      // Teinte TV par zone (campagne verte/ocre, quartier urbain gris-asphalte, zone sûre béton)
      const dSafe = Math.hypot(x - SAFE_ZONE.x, z - SAFE_ZONE.z);
      const inUrban = x > -24 && x < 410 && z < 45 && z > -295;
      const noise = Math.sin(x * 0.045) * Math.cos(z * 0.04) * 0.06;

      if (dSafe < SAFE_ZONE.radius + 3) {
        c.setRGB(0.36 + noise * 0.3, 0.38 + noise * 0.3, 0.35 + noise * 0.3);
        whotColors[i * 3] = 0.24;
        whotColors[i * 3 + 1] = 0.24;
        whotColors[i * 3 + 2] = 0.24;
        bhotColors[i * 3] = 0.72;
        bhotColors[i * 3 + 1] = 0.72;
        bhotColors[i * 3 + 2] = 0.72;
      } else if (inUrban) {
        c.setRGB(0.28 + noise * 0.4, 0.29 + noise * 0.4, 0.30 + noise * 0.4);
        whotColors[i * 3] = 0.19 + noise * 0.2;
        whotColors[i * 3 + 1] = 0.19 + noise * 0.2;
        whotColors[i * 3 + 2] = 0.19 + noise * 0.2;
        bhotColors[i * 3] = 0.77 + noise * 0.2;
        bhotColors[i * 3 + 1] = 0.77 + noise * 0.2;
        bhotColors[i * 3 + 2] = 0.77 + noise * 0.2;
      } else {
        const altTint = Math.min(0.12, Math.max(0, (y - 3) * 0.01));
        c.setRGB(0.24 + altTint + noise, 0.30 + altTint * 0.5 + noise, 0.18 + noise * 0.5);
        const w = 0.12 + altTint * 0.35 + noise * 0.2;
        whotColors[i * 3] = w;
        whotColors[i * 3 + 1] = w;
        whotColors[i * 3 + 2] = w;
        const b = 0.85 - altTint * 0.3 - noise * 0.2;
        bhotColors[i * 3] = b;
        bhotColors[i * 3 + 1] = b;
        bhotColors[i * 3 + 2] = b;
      }

      tvColors[i * 3] = c.r;
      tvColors[i * 3 + 1] = c.g;
      tvColors[i * 3 + 2] = c.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(tvColors.slice(), 3));
    geo.computeVertexNormals();

    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.terrainMesh = new THREE.Mesh(geo, this.terrainMat);
    this.scene.add(this.terrainMesh);

    this.vertexColorMeshes.push({
      mesh: this.terrainMesh,
      tv: tvColors,
      whot: whotColors,
      bhot: bhotColors,
    });
  }

  _buildFields() {
    for (const f of this.layout.fields) {
      const segX = 8;
      const segZ = 8;
      const geo = new THREE.PlaneGeometry(f.w, f.d, segX, segZ);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const wx = f.x + pos.getX(i);
        const wz = f.z + pos.getZ(i);
        pos.setY(i, getTerrainHeight(wx, wz) + 0.12);
      }
      geo.computeVertexNormals();
      const mat = this._registerMat(
        new THREE.MeshLambertMaterial({ color: f.color }),
        0x262626,
        0xc4c4c4
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(f.x, 0, f.z);
      this.scene.add(mesh);
    }
  }

  _buildRoads() {
    const pavedMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x3b3e42 }),
      0x343434,
      0xa8a8a8
    );
    const dirtMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x6b5840 }),
      0x292929,
      0xb6b6b6
    );
    const stripeMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0xd0c8a8 }),
      0x585858,
      0x909090
    );

    for (const road of this.layout.roads) {
      const mat = road.paved ? pavedMat : dirtMat;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const totalLen = Math.hypot(dx, dz);
        const steps = Math.max(2, Math.ceil(totalLen / 18));
        const ang = Math.atan2(dx, dz);

        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const mx = a.x + dx * (t0 + t1) * 0.5;
          const mz = a.z + dz * (t0 + t1) * 0.5;
          const segLen = totalLen / steps + 0.6;
          const y0 = getTerrainHeight(a.x + dx * t0, a.z + dz * t0);
          const y1 = getTerrainHeight(a.x + dx * t1, a.z + dz * t1);
          const my = (y0 + y1) * 0.5 + 0.16;
          const pitch = Math.atan2(y1 - y0, totalLen / steps);

          const g = new THREE.BoxGeometry(road.width, 0.12, segLen);
          const m = new THREE.Mesh(g, mat);
          m.position.set(mx, my, mz);
          m.rotation.order = 'YXZ';
          m.rotation.y = ang;
          m.rotation.x = -pitch;
          this.scene.add(m);

          if (road.paved && s % 2 === 0) {
            const sg = new THREE.BoxGeometry(0.45, 0.14, segLen * 0.45);
            const sm = new THREE.Mesh(sg, stripeMat);
            sm.position.set(mx, my + 0.03, mz);
            sm.rotation.order = 'YXZ';
            sm.rotation.y = ang;
            sm.rotation.x = -pitch;
            this.scene.add(sm);
          }
        }
      }
    }
  }

  _buildSafeZone() {
    const baseY = getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z);
    const group = new THREE.Group();
    group.position.set(SAFE_ZONE.x, baseY, SAFE_ZONE.z);

    // Dalle d'évacuation centrale
    const padMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x454c46 }),
      0x2c2c2c,
      0xc2c2c2
    );
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(SAFE_ZONE.radius - 2, SAFE_ZONE.radius, 0.35, 32), padMat);
    pad.position.y = 0.12;
    group.add(pad);

    // Anneau lumineux vert-cyan marquant clairement la Zone Sûre
    const ringMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0x4ef0b2, transparent: true, opacity: 0.72 }),
      0xd8d8d8,
      0x282828
    );
    const ring = new THREE.Mesh(new THREE.RingGeometry(SAFE_ZONE.radius - 1.8, SAFE_ZONE.radius + 0.8, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.38;
    group.add(ring);

    // Croix héliport / zone de rassemblement civil
    const crossMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0x62f2ba }),
      0xc8c8c8,
      0x343434
    );
    const c1 = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.2), crossMat);
    c1.rotation.x = -Math.PI / 2;
    c1.position.y = 0.4;
    const c2 = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 18), crossMat);
    c2.rotation.x = -Math.PI / 2;
    c2.position.y = 0.4;
    group.add(c1, c2);

    // Tentes médicales et abris
    const tentMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x6f7d64 }),
      0x4f4f4f,
      0x9a9a9a
    );
    const tentOffsets = [
      { x: -15, z: -12, ry: 0.3 },
      { x: 14, z: -14, ry: -0.4 },
      { x: -14, z: 16, ry: 0.9 },
    ];
    for (const to of tentOffsets) {
      const tent = new THREE.Mesh(new THREE.BoxGeometry(10, 4.2, 6), tentMat);
      tent.position.set(to.x, 2.1, to.z);
      tent.rotation.y = to.ry;
      group.add(tent);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 4.4, 10.2, 4), tentMat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.y = to.ry + Math.PI * 0.25;
      roof.position.set(to.x, 4.8, to.z);
      roof.scale.set(0.45, 1, 1);
      group.add(roof);
    }

    // Murets de sacs de sable + miradors d'angle
    const wallMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x9b8c6f }),
      0x444444,
      0xa6a6a6
    );
    const segCount = 16;
    for (let i = 0; i < segCount; i++) {
      // Laisser 4 ouvertures cardinales pour les civils
      if (i % 4 === 0) continue;
      const a = (i / segCount) * Math.PI * 2;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(13, 2.6, 2.2), wallMat);
      seg.position.set(Math.cos(a) * (SAFE_ZONE.radius - 1.5), 1.3, Math.sin(a) * (SAFE_ZONE.radius - 1.5));
      seg.rotation.y = -a + Math.PI * 0.5;
      group.add(seg);
    }

    // 4 balises clignotantes aux bastions défensifs
    const towerMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x676b66 }),
      0x545454,
      0x8a8a8a
    );
    for (const post of this.layout.safeZonePosts) {
      const lx = post.x - SAFE_ZONE.x;
      const lz = post.z - SAFE_ZONE.z;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(5.5, 9, 5.5), towerMat);
      tower.position.set(lx, 4.5, lz);
      group.add(tower);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x56ffc4 });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 8), beaconMat);
      beacon.position.set(lx, 10.2, lz);
      group.add(beacon);
      this.beacons.push({ mesh: beacon, phase: Math.random() * Math.PI * 2 });
    }

    this.scene.add(group);
  }

  _buildBuildings() {
    const winMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0xffd185 }),
      0xd8d8d8,
      0x202020
    );

    for (const b of this.layout.buildings) {
      const wallMat = this._registerMat(
        new THREE.MeshLambertMaterial({ color: b.color }),
        b.zone === 'urban' ? 0x454545 : 0x3b3b3b,
        b.zone === 'urban' ? 0x6d6d6d : 0x7b7b7b
      );
      const roofMat = this._registerMat(
        new THREE.MeshLambertMaterial({ color: b.roofColor }),
        0x363636,
        0x868686
      );

      if (b.kind === 'silo') {
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(b.w * 0.48, b.w * 0.5, b.h, 12),
          wallMat
        );
        cyl.position.set(b.x, b.baseY + b.h * 0.5, b.z);
        this.scene.add(cyl);

        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(b.w * 0.49, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
          roofMat
        );
        cap.position.set(b.x, b.baseY + b.h, b.z);
        this.scene.add(cap);
        continue;
      }

      const bodyH = b.kind === 'barn' || b.kind === 'farmhouse' ? b.h * 0.72 : b.h;
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, bodyH, b.d), wallMat);
      body.position.set(b.x, b.baseY + bodyH * 0.5, b.z);
      this.scene.add(body);

      if (b.kind === 'church') {
        // Nef + clocher distinctif
        const steeple = new THREE.Mesh(new THREE.BoxGeometry(7, b.h * 0.75, 7), wallMat);
        steeple.position.set(b.x, b.baseY + b.h + b.h * 0.25, b.z - b.d * 0.28);
        this.scene.add(steeple);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(4.8, 12, 4), roofMat);
        spire.position.set(b.x, b.baseY + b.h + b.h * 0.62 + 6, b.z - b.d * 0.28);
        spire.rotation.y = Math.PI * 0.25;
        this.scene.add(spire);
      } else if (b.kind === 'barn' || b.kind === 'farmhouse') {
        // Toit à deux pans
        const roofH = b.h * 0.34;
        const rGeo = new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.66, roofH, 4);
        const roof = new THREE.Mesh(rGeo, roofMat);
        roof.rotation.y = Math.PI * 0.25;
        roof.scale.set(b.w / Math.max(b.w, b.d), 1, b.d / Math.max(b.w, b.d));
        roof.position.set(b.x, b.baseY + bodyH + roofH * 0.48, b.z);
        this.scene.add(roof);
      } else {
        // Immeuble urbain avec parapet et blocs techniques
        const roofCap = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 0.5, 0.9, b.d + 0.5),
          roofMat
        );
        roofCap.position.set(b.x, b.baseY + bodyH + 0.35, b.z);
        this.scene.add(roofCap);

        if (b.h > 13) {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.1, 3.0), roofMat);
          ac.position.set(b.x + b.w * 0.18, b.baseY + bodyH + 1.4, b.z - b.d * 0.15);
          this.scene.add(ac);
        }

        // Bandes de fenêtres allumées au crépuscule
        const rows = Math.max(1, Math.min(4, Math.floor(b.h / 6)));
        for (let r = 0; r < rows; r++) {
          const wy = b.baseY + 3.8 + r * 5.2;
          if (wy >= b.baseY + bodyH - 1.5) break;
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(b.w + 0.22, 1.1, b.d * 0.68),
            winMat
          );
          strip.position.set(b.x, wy, b.z);
          this.scene.add(strip);
        }
      }
    }
  }

  _buildTrees() {
    const trunkMat = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x4f3b28 }),
      0x222222,
      0xb2b2b2
    );
    const foliageMat1 = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x2f4d28 }),
      0x282828,
      0xababab
    );
    const foliageMat2 = this._registerMat(
      new THREE.MeshLambertMaterial({ color: 0x3a5c2c }),
      0x2c2c2c,
      0xa4a4a4
    );

    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.7, 3.8, 5);
    const pineGeo = new THREE.ConeGeometry(3.4, 9.5, 6);
    const leafGeo = new THREE.IcosahedronGeometry(3.6, 0);

    for (const t of this.layout.trees) {
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.scale.setScalar(t.scale);
      trunk.position.set(t.x, t.y + 1.8 * t.scale, t.z);
      this.scene.add(trunk);

      const crown = new THREE.Mesh(
        t.pine ? pineGeo : leafGeo,
        t.pine ? foliageMat1 : foliageMat2
      );
      crown.scale.setScalar(t.scale);
      crown.position.set(
        t.x,
        t.y + (t.pine ? 7.0 : 5.4) * t.scale,
        t.z
      );
      this.scene.add(crown);
    }
  }

  _buildUrbanProps() {
    // Lampadaires discrets sur les deux axes principaux
    const poleMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0x4d5157 }),
      0x3a3a3a,
      0x999999
    );
    const lampMat = this._registerMat(
      new THREE.MeshBasicMaterial({ color: 0xffd592 }),
      0xededed,
      0x141414
    );

    for (let x = 20; x <= 320; x += 60) {
      const z = 25;
      const y = getTerrainHeight(x, z);
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.35, 8.5, 0.35), poleMat);
      pole.position.set(x, y + 4.25, z - 8.5);
      this.scene.add(pole);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.75, 6, 6), lampMat);
      bulb.position.set(x, y + 8.6, z - 8.5);
      this.scene.add(bulb);
    }
  }

  _buildImpactRing() {
    this.impactRingGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.86, 1.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.impactRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.impactRing = new THREE.Mesh(ringGeo, this.impactRingMat);
    this.impactRingGroup.add(this.impactRing);

    const centerGeo = new THREE.CircleGeometry(0.18, 12);
    centerGeo.rotateX(-Math.PI / 2);
    this.impactCenterMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.impactCenter = new THREE.Mesh(centerGeo, this.impactCenterMat);
    this.impactRingGroup.add(this.impactCenter);

    this.scene.add(this.impactRingGroup);
  }

  updateImpactRing(point, radius, mode = 'weapon', obstructed = false) {
    if (!point) {
      this.impactRingGroup.visible = false;
      return;
    }
    this.impactRingGroup.visible = true;
    this.impactRingGroup.position.set(point.x, point.y + 0.45, point.z);
    const r = Math.max(2.2, radius);
    this.impactRing.scale.set(r, 1, r);
    this.impactCenter.scale.set(Math.max(1.2, r * 0.25), 1, Math.max(1.2, r * 0.25));

    if (mode === 'drop') {
      this.impactRingMat.color.setHex(0x4ef09c);
      this.impactCenterMat.color.setHex(0x4ef09c);
    } else if (obstructed) {
      this.impactRingMat.color.setHex(0xff5555);
      this.impactCenterMat.color.setHex(0xff8888);
    } else if (this.opticsMode === 'WHOT') {
      this.impactRingMat.color.setHex(0xffffff);
      this.impactCenterMat.color.setHex(0xffffff);
    } else if (this.opticsMode === 'BHOT') {
      this.impactRingMat.color.setHex(0x111111);
      this.impactCenterMat.color.setHex(0x111111);
    } else {
      this.impactRingMat.color.setHex(0xffd27a);
      this.impactCenterMat.color.setHex(0xfff5d8);
    }
  }

  setOpticsMode(mode) {
    if (this.opticsMode === mode) return;
    this.opticsMode = mode;

    // 1. Ciel, brouillard, lumières
    if (mode === 'TV') {
      this.scene.background.setHex(0x1f2839);
      this.scene.fog.color.setHex(0x283244);
      this.scene.fog.density = 0.0014;
      this.skyMesh.visible = true;
      this.hemiLight.color.setHex(0x9fb3d9);
      this.hemiLight.groundColor.setHex(0x3b3328);
      this.hemiLight.intensity = 0.85;
      this.sunLight.color.setHex(0xffb47a);
      this.sunLight.intensity = 1.45;
      this.safeFlood.intensity = 120;
    } else if (mode === 'WHOT') {
      this.scene.background.setHex(0x121417);
      this.scene.fog.color.setHex(0x16191d);
      this.scene.fog.density = 0.0011;
      this.skyMesh.visible = false;
      this.hemiLight.color.setHex(0x9a9a9a);
      this.hemiLight.groundColor.setHex(0x222222);
      this.hemiLight.intensity = 1.1;
      this.sunLight.color.setHex(0xcccccc);
      this.sunLight.intensity = 0.9;
      this.safeFlood.intensity = 35;
    } else {
      // BHOT
      this.scene.background.setHex(0xd2d5d8);
      this.scene.fog.color.setHex(0xc8ccd0);
      this.scene.fog.density = 0.0011;
      this.skyMesh.visible = false;
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0x999999);
      this.hemiLight.intensity = 1.15;
      this.sunLight.color.setHex(0xffffff);
      this.sunLight.intensity = 0.7;
      this.safeFlood.intensity = 0;
    }

    // 2. Matériaux enregistrés
    for (const entry of this.materialPalette) {
      if (mode === 'TV') {
        entry.mat.color?.copy(entry.tvColor);
        entry.mat.emissive?.copy(entry.tvEmissive);
        if ('emissiveIntensity' in entry.mat) entry.mat.emissiveIntensity = entry.tvEmInt;
      } else if (mode === 'WHOT') {
        entry.mat.color?.copy(entry.whotColor);
        entry.mat.emissive?.copy(entry.whotEmissive);
        if ('emissiveIntensity' in entry.mat) entry.mat.emissiveIntensity = entry.whotEmInt;
      } else {
        entry.mat.color?.copy(entry.bhotColor);
        entry.mat.emissive?.copy(entry.bhotEmissive);
        if ('emissiveIntensity' in entry.mat) entry.mat.emissiveIntensity = entry.bhotEmInt;
      }
    }

    // 3. Couleurs par sommet du terrain
    for (const vc of this.vertexColorMeshes) {
      const src = mode === 'TV' ? vc.tv : mode === 'WHOT' ? vc.whot : vc.bhot;
      const attr = vc.mesh.geometry.attributes.color;
      attr.array.set(src);
      attr.needsUpdate = true;
    }
  }

  update(dt) {
    this.time += dt;
    for (const b of this.beacons) {
      const pulse = 0.7 + 0.5 * Math.sin(this.time * 4.5 + b.phase);
      b.mesh.scale.setScalar(pulse);
    }
  }
}
