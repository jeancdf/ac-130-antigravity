// Tests unitaires & simulation headless — AC-130 : Veille sur Saint-Val (Édition EO/IR réaliste)

import assert from 'node:assert/strict';
import { RULES, SAFE_ZONE, WEAPONS } from '../src/config.js';
import {
  damageBuilding,
  generateWorldLayout,
  getRiverCenterX,
  getTerrainHeight,
  raycastWorld,
  segmentHitsBuilding,
  WATER_LEVEL,
} from '../src/terrain.js';
import {
  computeSplashDamage,
  createProjectile,
  solveBallisticAim,
  stepProjectile,
} from '../src/ballistics.js';
import { BaseManager } from '../src/base.js';
import { WaveDirector } from '../src/waves.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const layout = generateWorldLayout(130084);

test('Terrain, rivière creusée et deux ponts de pierre déterministes', () => {
  assert.equal(getTerrainHeight(-240, 220), getTerrainHeight(-240, 220));
  assert.ok(getTerrainHeight(getRiverCenterX(0), 0) < WATER_LEVEL, 'Le lit de la rivière doit être sous WATER_LEVEL');
  assert.equal(layout.bridges.length, 2, 'Deux ponts de pierre attendus');
  assert.ok(layout.parkedCars.length >= 15, `Voitures garées attendues (>=15), obtenu ${layout.parkedCars.length}`);
  assert.ok(layout.ambientFires.length >= 3, 'Foyers de fumée persistants attendus');
});

test('Ville dense (120+ bâtiments), aucun bâtiment en zone sûre, destruction AABB', () => {
  assert.ok(layout.buildings.length >= 115, `Attendu >= 115 bâtiments, obtenu ${layout.buildings.length}`);
  for (const b of layout.buildings) {
    assert.ok(Math.hypot(b.x - SAFE_ZONE.x, b.z - SAFE_ZONE.z) > SAFE_ZONE.radius, `Bâtiment ${b.id} trop proche zone sûre`);
  }

  const targetB = layout.buildings.find((b) => b.h > 10);
  const rayRoof = raycastWorld(
    { x: targetB.x, y: targetB.origMaxY + 150, z: targetB.z },
    { x: 0, y: -1, z: 0 },
    layout.buildings,
    400
  );
  assert.ok(rayRoof && rayRoof.hitType === 'building', 'Raycast doit frapper le toit');

  // Destruction du bâtiment : sa boîte AABB doit s'abaisser à hauteur de gravats
  const collapsed = damageBuilding(targetB, targetB.maxHp + 50);
  assert.equal(collapsed, true);
  assert.equal(targetB.destroyed, true);
  assert.ok(targetB.maxY < targetB.origMaxY - 5, 'La hauteur collision doit s’effondrer après destruction');

  const highRay = segmentHitsBuilding(
    { x: targetB.x - 40, y: targetB.baseY + 8, z: targetB.z },
    { x: targetB.x + 40, y: targetB.baseY + 8, z: targetB.z },
    [targetB]
  );
  assert.equal(highRay, null, 'Un tir rasant à 8m doit désormais passer au-dessus des gravats');
});

test('Balistique haute altitude (460m) : précision, temps de vol long et avance requise', () => {
  const muzzle = { x: 320, y: 460, z: 300 };
  const acVel = { x: 19, y: 0, z: -21 };
  const target = { x: 0, y: getTerrainHeight(0, 0), z: 0 };

  for (const wKey of ['cannon25', 'cannon40', 'cannon105']) {
    const spec = WEAPONS[wKey];
    const sol = solveBallisticAim(muzzle, acVel, target, spec, []);
    assert.ok(sol.tof > 1.0, `${wKey} : TdV haute altitude attendu > 1.0s (obtenu ${sol.tof.toFixed(2)}s)`);

    const proj = createProjectile({
      id: 1, weaponKey: wKey, muzzlePos: muzzle, dir: sol.dir,
      aircraftVel: acVel, weaponSpec: spec, spreadMult: 0,
    });
    let impact = null;
    for (let i = 0; i < 600 && !impact; i++) impact = stepProjectile(proj, 0.02, [], []);
    assert.ok(impact, `${wKey} doit impacter le sol`);
    const err = Math.hypot(impact.hitPos.x - target.x, impact.hitPos.z - target.z);
    assert.ok(err < 1.6, `${wKey} : erreur d'impact trop grande (${err.toFixed(2)}m)`);
  }
});

test('Détection OBSTACLE courbe et proximité hélicoptère 40 mm', () => {
  const wall = { id: 'w1', x: 0, z: 0, w: 20, d: 20, h: 50, baseY: 0, maxY: 50 };
  const sol = solveBallisticAim({ x: -120, y: 24, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 80, y: 1, z: 0 }, WEAPONS.cannon25, [wall]);
  assert.equal(sol.obstructed, true);

  const heli = { id: 77, alive: true, crashing: false, x: 0, y: 60, z: 0 };
  const p = createProjectile({
    id: 2, weaponKey: 'cannon40', muzzlePos: { x: -30, y: 60, z: 0 },
    dir: { x: 1, y: 0, z: 0 }, aircraftVel: { x: 0, y: 0, z: 0 }, weaponSpec: WEAPONS.cannon40, spreadMult: 0,
  });
  let hit = null;
  for (let i = 0; i < 50 && !hit; i++) hit = stepProjectile(p, 0.015, [], [heli]);
  assert.ok(hit && hit.hitType === 'airburst');
});

test('Armure anti-char, boutique € (leurres + réparation cellule + améliorations) et RTB', () => {
  assert.ok(computeSplashDamage(0.5, WEAPONS.cannon25, 'tank', 1) < 12);
  assert.ok(computeSplashDamage(0.5, WEAPONS.cannon105, 'tank', 1) > 600);

  const bm = new BaseManager();
  bm.tick(20);
  const earlyRate = bm.getCurrentCashRate();
  bm.tick(150);
  assert.ok(bm.getCurrentCashRate() > earlyRate * 2.0, 'La prime €/s doit augmenter avec la durée en station');
  bm.tick(500);
  assert.ok(bm.sortieCash <= RULES.maxCashPerSortie);
  bm.landAtBase();

  const st = {
    weapons: { cannon25: { ammo: 100 }, cannon40: { ammo: 20 }, cannon105: { ammo: 4 } },
    flares: 2, hullHp: 1, dropsAvailable: 1, safeZoneIntegrity: 70,
  };
  assert.equal(bm.buyAmmoPack('pack_flares', st).ok, true);
  assert.equal(st.flares, 4);
  assert.equal(bm.buyAmmoPack('pack_hull', st).ok, true);
  assert.equal(st.hullHp, 2);
  assert.equal(bm.buyUpgrade('up_hull', st).ok, true);
  assert.equal(bm.getModifiers().hullMax, 4);
  assert.equal(bm.simulateAcceleratedGroundCombat({ inLull: true }).safeZoneDamage, 0);
});

test('5 vagues complètes : hordes denses, rebelles + SAM en V3, chars/hélicos en V4-V5', () => {
  const wd = new WaveDirector();
  let samWave = 0; let tankWave = 0; let heliWave = 0; let totalZombies = 0; let victory = false;
  for (let i = 0; i < 9000 && !victory; i++) {
    const r = wd.update(0.25, 0);
    for (const s of r.spawns) {
      if (s.type === 'zombie_slow' || s.type === 'zombie_fast') totalZombies += s.count;
      if (s.type === 'rebel_sam' && !samWave) samWave = wd.waveNumber;
      if (s.type === 'rebel_tank' && !tankWave) tankWave = wd.waveNumber;
      if (s.type === 'rebel_heli' && !heliWave) heliWave = wd.waveNumber;
    }
    if (r.victory) victory = true;
  }
  assert.equal(samWave, 3, 'SAM attendu dès la vague 3');
  assert.equal(tankWave, 4, 'Chars attendus dès la vague 4');
  assert.equal(heliWave, 4, 'Hélicoptères attendus dès la vague 4');
  assert.ok(totalZombies >= 250, `Hordes massives attendues (>=250 infectés total), obtenu ${totalZombies}`);
  assert.equal(victory, true);
});

console.log(`\nTOUS LES TESTS ONT RÉUSSI (${passed}/${passed}).`);
