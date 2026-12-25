// Cinématique AC-130 (virage à gauche en orbite), caméra stabilisée, zoom et recul visuel

import * as THREE from '../vendor/three.module.min.js';
import { ORBIT_LIMITS, SAFE_ZONE, ZOOM_LEVELS } from './config.js';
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
    this.orbitCenter = new THREE.Vector3(SAFE_ZONE.x + 15, getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z), SAFE_ZONE.z);
    this.targetOrbitCenter = this.orbitCenter.clone();
    this.lookTarget = this.orbitCenter.clone();

    this.radius = ORBIT_LIMITS.defaultRadius;
    this.targetRadius = ORBIT_LIMITS.defaultRadius;
    this.altitude = ORBIT_LIMITS.defaultAltitude;
    this.targetAltitude = ORBIT_LIMITS.defaultAltitude;
    this.angle = 0.9; // rad — croît pour un virage à gauche (aile gauche vers le centre)

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.muzzlePos = new THREE.Vector3();

    this.zoomIndex = 0;
    this.currentFov = ZOOM_LEVELS[0].fov;

    this.recoilAmount = 0;
    this.recoilPitch = 0;
    this.recoilRoll = 0;

    // Direction caméra pure (sans recul) pour le raycast de visée
    this.aimCamera = this.camera.clone();
    this._syncPositions();
    this._syncCameras();
  }

  setOrbitTarget(x, z) {
    const cx = clamp(x, -ORBIT_LIMITS.centerMaxCoord, ORBIT_LIMITS.centerMaxCoord);
    const cz = clamp(z, -ORBIT_LIMITS.centerMaxCoord, ORBIT_LIMITS.centerMaxCoord);
    this.targetOrbitCenter.set(cx, getTerrainHeight(cx, cz), cz);
  }

  panOrbitCameraRelative(rightInput, forwardInput, dt) {
    if (rightInput === 0 && forwardInput === 0) return;
    // Projection XZ de l'orientation caméra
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
  }

  adjustRadius(delta) {
    this.targetRadius = clamp(
      this.targetRadius + delta,
      ORBIT_LIMITS.minRadius,
      ORBIT_LIMITS.maxRadius
    );
  }

  adjustAltitude(delta) {
    this.targetAltitude = clamp(
      this.targetAltitude + delta,
      ORBIT_LIMITS.minAltitude,
      ORBIT_LIMITS.maxAltitude
    );
  }

  stepZoom(deltaDir, opticsLevel = 0) {
    const maxIdx = this.getMaxZoomIndex(opticsLevel);
    this.zoomIndex = clamp(this.zoomIndex + deltaDir, 0, maxIdx);
  }

  getMaxZoomIndex(opticsLevel = 0) {
    let maxIdx = 0;
    for (let i = 0; i < ZOOM_LEVELS.length; i++) {
      if (opticsLevel >= ZOOM_LEVELS[i].maxLevel) maxIdx = i;
    }
    return maxIdx;
  }

  getZoomLabel() {
    return ZOOM_LEVELS[this.zoomIndex]?.label || '1.0×';
  }

  addRecoil(amount) {
    this.recoilAmount = Math.min(2.2, this.recoilAmount + amount);
  }

  /**
   * Calcule la position de l'avion, sa vitesse tangentielle et la bouche du canon bâbord.
   */
  _syncPositions() {
    const px = this.orbitCenter.x + Math.cos(this.angle) * this.radius;
    const pz = this.orbitCenter.z + Math.sin(this.angle) * this.radius;
    const groundY = getTerrainHeight(this.orbitCenter.x, this.orbitCenter.z);
    const py = groundY + this.altitude;

    this.position.set(px, py, pz);

    // Vitesse tangentielle : d/dt (R cos(a), R sin(a)) = (-R w sin(a), R w cos(a))
    // En repère main droite XZ : Y en haut, donc angle décroissant = virage à gauche !
    const w = ORBIT_LIMITS.angularSpeed * (ORBIT_LIMITS.defaultRadius / Math.max(120, this.radius));
    this.velocity.set(
      Math.sin(this.angle) * this.radius * w,
      0,
      -Math.cos(this.angle) * this.radius * w
    );

    // Bouche des canons légèrement sous le fuselage, vers le centre d'orbite (flanc gauche)
    const toCenter = new THREE.Vector3(
      this.orbitCenter.x - this.position.x,
      0,
      this.orbitCenter.z - this.position.z
    ).normalize();
    this.muzzlePos.copy(this.position).addScaledVector(toCenter, 3.2);
    this.muzzlePos.y -= 2.0;
  }

  _syncCameras() {
    // Caméra de visée pure (stabilisée au sol, aucun tremblement de recul)
    this.aimCamera.position.copy(this.position);
    this.aimCamera.fov = this.currentFov;
    this.aimCamera.aspect = this.camera.aspect;
    this.aimCamera.lookAt(this.lookTarget);
    this.aimCamera.updateMatrixWorld(true);
    this.aimCamera.updateProjectionMatrix();

    // Caméra de rendu (copie + shake de recul purement visuel)
    this.camera.position.copy(this.position);
    this.camera.fov = this.currentFov;
    this.camera.lookAt(this.lookTarget);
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
      origin: {
        x: raycaster.ray.origin.x,
        y: raycaster.ray.origin.y,
        z: raycaster.ray.origin.z,
      },
      dir: {
        x: raycaster.ray.direction.x,
        y: raycaster.ray.direction.y,
        z: raycaster.ray.direction.z,
      },
    };
  }

  update(dt, ndcX = 0, ndcY = 0) {
    // Interpolation douce vers les consignes
    const lerpOrbit = 1 - Math.exp(-3.4 * dt);
    this.orbitCenter.lerp(this.targetOrbitCenter, lerpOrbit);
    this.radius += (this.targetRadius - this.radius) * (1 - Math.exp(-4.0 * dt));
    this.altitude += (this.targetAltitude - this.altitude) * (1 - Math.exp(-3.2 * dt));

    // Virage à gauche continu : angle décroît (flanc gauche / bâbord orienté vers l'intérieur)
    const omega = ORBIT_LIMITS.angularSpeed * (ORBIT_LIMITS.defaultRadius / Math.max(120, this.radius));
    this.angle -= omega * dt;

    this._syncPositions();

    // Stabilisation optique avec léger glissement vers le réticule quand le zoom est serré
    const targetFov = ZOOM_LEVELS[this.zoomIndex].fov;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-9.0 * dt));

    const zoomNudge = Math.max(0, (46 - this.currentFov) / 40);
    const toCenter = new THREE.Vector3(
      this.orbitCenter.x - this.position.x,
      0,
      this.orbitCenter.z - this.position.z
    ).normalize();
    const rightVec = new THREE.Vector3(-toCenter.z, 0, toCenter.x);
    const desiredLook = this.orbitCenter.clone();
    if (zoomNudge > 0.05) {
      desiredLook.addScaledVector(rightVec, ndcX * 42 * zoomNudge);
      desiredLook.addScaledVector(toCenter, ndcY * 32 * zoomNudge);
      desiredLook.y = getTerrainHeight(desiredLook.x, desiredLook.z);
    }
    this.lookTarget.lerp(desiredLook, 1 - Math.exp(-5.0 * dt));

    // Décroissance du shake purement visuel
    if (this.recoilAmount > 0.001) {
      this.recoilAmount *= Math.exp(-11.5 * dt);
      this.recoilPitch = (Math.random() - 0.5) * 0.0065 * this.recoilAmount;
      this.recoilRoll = (Math.random() - 0.5) * 0.005 * this.recoilAmount;
    } else {
      this.recoilAmount = 0;
      this.recoilPitch = 0;
      this.recoilRoll = 0;
    }

    this._syncCameras();
  }

  getHeadingDeg() {
    // Direction de vol (vitesse XZ)
    const h = (Math.atan2(this.velocity.x, -this.velocity.z) * 180) / Math.PI;
    return (h + 360) % 360;
  }
}
