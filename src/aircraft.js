// Cinématique AC-130 réaliste : orbite lente (~100s), altitude élevée (460m),
// nacelle optique EO/IR stabilisée au sol (mode Pointer Lock centré + fallback curseur fluide).

import * as THREE from '../vendor/three.module.min.js';
import { MAP_HALF_SIZE, ORBIT_LIMITS, SAFE_ZONE, SIGHT_CFG } from './config.js';
import { getTerrainHeight } from './terrain.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class AircraftController {
  constructor(camera) {
    this.camera = camera;
    this.reset();
  }

  reset() {
    this.orbitCenter = new THREE.Vector3(SAFE_ZONE.x + 25, getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z), SAFE_ZONE.z - 20);
    this.targetOrbitCenter = this.orbitCenter.clone();

    // Point visé stabilisé au sol par la caméra EO/IR
    this.lookPoint = new THREE.Vector3(SAFE_ZONE.x + 20, getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z), SAFE_ZONE.z - 15);
    this.targetLookPoint = this.lookPoint.clone();

    this.radius = ORBIT_LIMITS.defaultRadius;
    this.targetRadius = ORBIT_LIMITS.defaultRadius;
    this.altitude = ORBIT_LIMITS.defaultAltitude;
    this.targetAltitude = ORBIT_LIMITS.defaultAltitude;
    this.angle = 0.85; // décroît = virage à gauche authentique (bâbord vers l'intérieur)

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.muzzlePos = new THREE.Vector3();

    this.currentFov = SIGHT_CFG.fovStart;
    this.targetFov = SIGHT_CFG.fovStart;

    this.recoilAmount = 0;
    this.recoilPitch = 0;
    this.recoilRoll = 0;

    this.aimCamera = this.camera.clone();
    this._syncPositions();
    this._syncCameras();
  }

  setOrbitTarget(x, z) {
    const cx = clamp(x, -ORBIT_LIMITS.centerMaxCoord, ORBIT_LIMITS.centerMaxCoord);
    const cz = clamp(z, -ORBIT_LIMITS.centerMaxCoord, ORBIT_LIMITS.centerMaxCoord);
    this.targetOrbitCenter.set(cx, getTerrainHeight(cx, cz), cz);
    // Déplacer doucement le regard avec la nouvelle orbite si loin
    const dLook = Math.hypot(this.targetLookPoint.x - cx, this.targetLookPoint.z - cz);
    if (dLook > 280) {
      this.targetLookPoint.set(cx, getTerrainHeight(cx, cz), cz);
    }
  }

  setLookPoint(x, z) {
    const lx = clamp(x, -MAP_HALF_SIZE + 25, MAP_HALF_SIZE - 25);
    const lz = clamp(z, -MAP_HALF_SIZE + 25, MAP_HALF_SIZE - 25);
    this.targetLookPoint.set(lx, getTerrainHeight(lx, lz), lz);
  }

  /**
   * Oriente la nacelle stabilisée par delta souris (mode Pointer Lock).
   * La sensibilité s'adapte automatiquement au zoom (précision chirurgicale à 8x–12x).
   */
  slewLookByPixels(dx, dy) {
    const fwd = new THREE.Vector3();
    this.aimCamera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

    const dist = this.position.distanceTo(this.lookPoint);
    const metersPerPx = (2 * dist * Math.tan((this.currentFov * Math.PI) / 360)) / Math.max(400, window.innerHeight);
    const sens = 1.15;

    const nx = this.targetLookPoint.x + (right.x * dx - fwd.x * dy) * metersPerPx * sens;
    const nz = this.targetLookPoint.z + (right.z * dx - fwd.z * dy) * metersPerPx * sens;
    this.setLookPoint(nx, nz);
  }

  panOrbitCameraRelative(rightInput, forwardInput, dt) {
    if (rightInput === 0 && forwardInput === 0) return;
    const fwd = new THREE.Vector3();
    this.aimCamera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

    const move = new THREE.Vector3()
      .addScaledVector(right, rightInput)
      .addScaledVector(fwd, forwardInput);
    if (move.lengthSq() > 1) move.normalize();

    const speed = ORBIT_LIMITS.panSpeed * dt;
    this.setOrbitTarget(
      this.targetOrbitCenter.x + move.x * speed,
      this.targetOrbitCenter.z + move.z * speed
    );
    this.setLookPoint(
      this.targetLookPoint.x + move.x * speed,
      this.targetLookPoint.z + move.z * speed
    );
  }

  centerOrbitOnLook() {
    this.setOrbitTarget(this.lookPoint.x, this.lookPoint.z);
  }

  adjustRadius(delta) {
    this.targetRadius = clamp(this.targetRadius + delta, ORBIT_LIMITS.minRadius, ORBIT_LIMITS.maxRadius);
  }

  adjustAltitude(delta) {
    this.targetAltitude = clamp(this.targetAltitude + delta, ORBIT_LIMITS.minAltitude, ORBIT_LIMITS.maxAltitude);
  }

  getMinFov(opticsLevel = 0) {
    return opticsLevel >= 1 ? SIGHT_CFG.fovMinUpgraded : SIGHT_CFG.fovMin;
  }

  zoomSmooth(deltaDir, opticsLevel = 0) {
    const minFov = this.getMinFov(opticsLevel);
    this.targetFov = clamp(this.targetFov * Math.exp(deltaDir * 0.18), minFov, SIGHT_CFG.fovMax);
  }

  cycleZoom(opticsLevel = 0) {
    const minFov = this.getMinFov(opticsLevel);
    const steps = [SIGHT_CFG.fovStart, 12.5, Math.max(minFov, 4.8)];
    const nextIdx = (steps.findIndex((f) => this.targetFov > f - 1.2) + 1) % steps.length;
    this.targetFov = steps[nextIdx] ?? steps[0];
  }

  getZoomLabel() {
    const z = SIGHT_CFG.fovStart / Math.max(2, this.currentFov);
    return `${z.toFixed(1).replace('.', ',')}×`;
  }

  addRecoil(amount) {
    this.recoilAmount = Math.min(2.4, this.recoilAmount + amount);
  }

  _syncPositions() {
    const px = this.orbitCenter.x + Math.cos(this.angle) * this.radius;
    const pz = this.orbitCenter.z + Math.sin(this.angle) * this.radius;
    const groundY = getTerrainHeight(this.orbitCenter.x, this.orbitCenter.z);
    const py = groundY + this.altitude;

    this.position.set(px, py, pz);

    const omega = ORBIT_LIMITS.angularSpeed * (ORBIT_LIMITS.defaultRadius / Math.max(220, this.radius));
    this.velocity.set(
      Math.sin(this.angle) * this.radius * omega,
      0,
      -Math.cos(this.angle) * this.radius * omega
    );

    const toCenter = new THREE.Vector3(
      this.orbitCenter.x - this.position.x,
      0,
      this.orbitCenter.z - this.position.z
    ).normalize();
    this.muzzlePos.copy(this.position).addScaledVector(toCenter, 4.5);
    this.muzzlePos.y -= 2.5;
  }

  _syncCameras() {
    this.aimCamera.position.copy(this.position);
    this.aimCamera.fov = this.currentFov;
    this.aimCamera.aspect = this.camera.aspect;
    this.aimCamera.lookAt(this.lookPoint);
    this.aimCamera.updateMatrixWorld(true);
    this.aimCamera.updateProjectionMatrix();

    this.camera.position.copy(this.position);
    this.camera.fov = this.currentFov;
    this.camera.lookAt(this.lookPoint);
    if (this.recoilAmount > 0.001) {
      this.camera.rotateX(this.recoilPitch);
      this.camera.rotateZ(this.recoilRoll);
    }
    this.camera.updateMatrixWorld(true);
    this.camera.updateProjectionMatrix();
  }

  getAimRay(ndcX, ndcY) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.aimCamera);
    return {
      origin: { x: raycaster.ray.origin.x, y: raycaster.ray.origin.y, z: raycaster.ray.origin.z },
      dir: { x: raycaster.ray.direction.x, y: raycaster.ray.direction.y, z: raycaster.ray.direction.z },
    };
  }

  update(dt, ndcX = 0, ndcY = 0, pointerLocked = false) {
    const lerpSlow = 1 - Math.exp(-2.6 * dt);
    this.orbitCenter.lerp(this.targetOrbitCenter, lerpSlow);
    this.lookPoint.lerp(this.targetLookPoint, 1 - Math.exp(-10.5 * dt));

    this.radius += (this.targetRadius - this.radius) * (1 - Math.exp(-3.2 * dt));
    this.altitude += (this.targetAltitude - this.altitude) * (1 - Math.exp(-2.8 * dt));

    const omega = ORBIT_LIMITS.angularSpeed * (ORBIT_LIMITS.defaultRadius / Math.max(220, this.radius));
    this.angle -= omega * dt;

    this._syncPositions();

    this.currentFov += (this.targetFov - this.currentFov) * (1 - Math.exp(-10.5 * dt));

    // Hors Pointer Lock, la caméra accompagne doucement le bord quand on zoome
    if (!pointerLocked) {
      const edge = Math.max(Math.abs(ndcX), Math.abs(ndcY));
      if (edge > 0.72) {
        this.slewLookByPixels(ndcX * 4.5, -ndcY * 4.5);
      }
    }

    if (this.recoilAmount > 0.001) {
      this.recoilAmount *= Math.exp(-11.0 * dt);
      this.recoilPitch = (Math.random() - 0.5) * 0.0045 * this.recoilAmount;
      this.recoilRoll = (Math.random() - 0.5) * 0.0038 * this.recoilAmount;
    } else {
      this.recoilAmount = 0;
      this.recoilPitch = 0;
      this.recoilRoll = 0;
    }

    this._syncCameras();
  }

  getHeadingDeg() {
    const h = (Math.atan2(this.velocity.x, -this.velocity.z) * 180) / Math.PI;
    return (h + 360) % 360;
  }

  getSensorHeadingDeg() {
    const dx = this.lookPoint.x - this.position.x;
    const dz = this.lookPoint.z - this.position.z;
    const h = (Math.atan2(dx, -dz) * 180) / Math.PI;
    return (h + 360) % 360;
  }
}
