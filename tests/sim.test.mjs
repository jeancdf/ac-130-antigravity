// Tests unitaires et de simulation headless — AC-130 : Veille sur Saint-Val
// Exécutable directement avec Node 24 (`node tests/sim.test.mjs`).

import assert from 'node:assert/strict';
import { RULES, SAFE_ZONE, WEAPONS } from '../src/config.js';
import {
  generateWorldLayout,
  getTerrainHeight,
  raycastWorld,
  segmentHitsBuilding,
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

const layout = generateWorldLayout(130042);

test('Terrain déterministe et zone urbaine plate vs collines rurales', () => {
  const h1 = getTerrainHeight(-250, 240);
  const h2 = getTerrainHeight(-250, 240);
  assert.equal(h1, h2, 'La hauteur doit être déterministe');

  // Zone sûre très plate
  const szCenter = getTerrainHeight(SAFE_ZONE.x, SAFE_ZONE.z);
  const szEdge = getTerrainHeight(SAFE_ZONE.x + 25, SAFE_ZONE.z - 25);
  assert.ok(Math.abs(szCenter - szEdge) < 1.2, 'La zone sûre doit rester plate');

  // Campagne plus vallonnée que le centre urbain
  const urbanDiff = Math.abs(getTerrainHeight(80, -80) - getTerrainHeight(220, -180));
  assert.ok(urbanDiff < 3.0, 'Le quartier urbain doit être peu accidenté');

  const ruralMin = Math.min(getTerrainHeight(-300, 120), getTerrainHeight(-220, 260), getTerrainHeight(-360, 280));
  const ruralMax = Math.max(getTerrainHeight(-300, 120), getTerrainHeight(-220, 260), getTerrainHeight(-360, 280));
  assert.ok(ruralMax - ruralMin > 1.5 || ruralMax > szCenter + 2.0, 'La campagne doit présenter du relief');
});

test('Layout valide : aucun bâtiment dans la zone sûre, collisions AABB exactes', () => {
  assert.ok(layout.buildings.length >= 45, `Attendu >= 45 bâtiments, obtenu ${layout.buildings.length}`);
  for (const b of layout.buildings) {
    const d = Math.hypot(b.x - SAFE_ZONE.x, b.z - SAFE_ZONE.z);
    assert.ok(d > SAFE_ZONE.radius, `Bâtiment ${b.id} trop proche de la zone sûre`);
  }

  const targetB = layout.buildings[0];
  const hitWall = segmentHitsBuilding(
    { x: targetB.x - targetB.w, y: targetB.baseY + 2, z: targetB.z },
    { x: targetB.x + targetB.w, y: targetB.baseY + 2, z: targetB.z },
    layout.buildings
  );
  assert.ok(hitWall && hitWall.building.id === targetB.id, 'Le segment doit détecter la collision murale');

  const rayDown = raycastWorld(
    { x: targetB.x, y: targetB.maxY + 120, z: targetB.z },
    { x: 0, y: -1, z: 0 },
    layout.buildings,
    400
  );
  assert.ok(rayDown && rayDown.hitType === 'building', 'Le raycast vertical doit frapper le toit');
  assert.ok(Math.abs(rayDown.point.y - targetB.maxY) < 0.5, 'Impact attendu sur le toit exact');
});

test('Solveur balistique : précision cible fixe, temps de vol visible et avance requise', () => {
  const muzzle = { x: 180, y: 235, z: 160 };
  const acVel = { x: 24, y: 0, z: -26 };
  const target = { x: 0, y: getTerrainHeight(0, 0), z: 0 };

  for (const wKey of ['cannon25', 'cannon40', 'cannon105']) {
    const spec = WEAPONS[wKey];
    const sol = solveBallisticAim(muzzle, acVel, target, spec, []);
    assert.ok(sol.tof > 0.55, `${wKey} : TdV doit être visible (${sol.tof.toFixed(2)}s)`);

    // Tir sans dispersion
    const proj = createProjectile({
      id: 1,
      weaponKey: wKey,
      muzzlePos: muzzle,
      dir: sol.dir,
      aircraftVel: acVel,
      weaponSpec: spec,
      spreadMult: 0,
    });

    let impact = null;
    for (let i = 0; i < 400 && !impact; i++) {
      impact = stepProjectile(proj, 0.02, [], []);
    }
    assert.ok(impact, `${wKey} : le projectile doit toucher le sol`);
    const err = Math.hypot(impact.hitPos.x - target.x, impact.hitPos.z - target.z);
    assert.ok(err < 1.2, `${wKey} : erreur d'impact trop grande (${err.toFixed(2)}m)`);
  }

  // Test d'avance de tir : un coureur (11.4 m/s) aura quitté la zone du 105 mm si on vise son ancienne position
  const sol105 = solveBallisticAim(muzzle, acVel, target, WEAPONS.cannon105, []);
  const runnerMoved = 11.4 * sol105.tof;
  assert.ok(runnerMoved > 12, `Le coureur doit parcourir > 12m durant le vol 105 mm (${runnerMoved.toFixed(1)}m)`);
});

test('Détection d’obstruction par un immeuble sur la trajectoire balistique', () => {
  const b = { id: 'wall_test', x: 0, z: 0, w: 20, d: 20, h: 45, baseY: 0, maxY: 45 };
  const muzzle = { x: -120, y: 20, z: 0 };
  const target = { x: 80, y: 1, z: 0 };
  const sol = solveBallisticAim(muzzle, { x: 0, y: 0, z: 0 }, target, WEAPONS.cannon25, [b]);
  assert.equal(sol.obstructed, true, 'La trajectoire rasant un immeuble haut doit être signalée OBSTACLE');
});

test('Matrice de pénétration / armure et détonation proximité hélico', () => {
  const dmg25Tank = computeSplashDamage(0.5, WEAPONS.cannon25, 'tank', 1.0);
  const dmg105Tank = computeSplashDamage(0.5, WEAPONS.cannon105, 'tank', 1.0);
  assert.ok(dmg25Tank < 12, `25 mm ne doit presque pas percer un char (${dmg25Tank})`);
  assert.ok(dmg105Tank > 500, `105 mm doit écraser un char (${dmg105Tank})`);

  const heli = { id: 99, alive: true, crashing: false, x: 0, y: 50, z: 0 };
  const proj40 = createProjectile({
    id: 2,
    weaponKey: 'cannon40',
    muzzlePos: { x: -20, y: 50, z: 0 },
    dir: { x: 1, y: 0, z: 0 },
    aircraftVel: { x: 0, y: 0, z: 0 },
    weaponSpec: WEAPONS.cannon40,
    spreadMult: 0,
  });
  let hitHeli = null;
  for (let i = 0; i < 40 && !hitHeli; i++) {
    hitHeli = stepProjectile(proj40, 0.015, [], [heli]);
  }
  assert.ok(hitHeli && hitHeli.hitType === 'airburst', 'Le 40 mm doit déclencher en proximité sur un hélicoptère');
});

test('Économie base RTB : courbe risque/récompense, plafond, combat accéléré et achats', () => {
  const bm = new BaseManager();
  bm.tick(30);
  const rateEarly = bm.getCurrentCreditRate();
  bm.tick(120); // 150s cumulés
  const rateLate = bm.getCurrentCreditRate();
  assert.ok(rateLate > rateEarly * 2.0, 'Rester en zone doit augmenter nettement le taux de crédit');

  bm.tick(400);
  assert.ok(bm.sortieCredit <= RULES.maxCreditPerSortie, 'Le crédit de sortie ne doit pas dépasser le plafond');

  const lullReport = bm.simulateAcceleratedGroundCombat({ inLull: true, activeAlliesCount: 8, activeHostilesCount: 10 });
  assert.equal(lullReport.safeZoneDamage, 0, 'Aucun dégât au sol pendant une accalmie');

  const activeReport = bm.simulateAcceleratedGroundCombat({
    inLull: false,
    activeAlliesCount: 8,
    activeHostilesCount: 16,
    heavyHostilesCount: 2,
    exposedCiviliansCount: 4,
  });
  assert.ok(activeReport.safeZoneDamage > 0 && activeReport.safeZoneDamage <= 18, 'Dégâts RTB mesurés attendus');

  bm.landAtBase();
  const mockState = {
    weapons: {
      cannon25: { ammo: 100 },
      cannon40: { ammo: 20 },
      cannon105: { ammo: 4 },
    },
    dropsAvailable: 1,
    safeZoneIntegrity: 70,
  };
  const buyOk = bm.buyAmmoPack('pack_25', mockState);
  assert.equal(buyOk.ok, true);
  assert.equal(mockState.weapons.cannon25.ammo, 260);

  const upOk = bm.buyUpgrade('up_optics', mockState);
  assert.equal(upOk.ok, true);
  assert.equal(bm.upgradeLevels.up_optics, 1);

  bm.bankedCredits = 10;
  const buyFail = bm.buyAmmoPack('pack_105', mockState);
  assert.equal(buyFail.ok, false, 'Achat refusé sans crédits suffisants');
});

test('Directeur de vagues : progression 1 -> 5, rebelles dès V3, chars/hélicos en V4-V5', () => {
  const wd = new WaveDirector();
  let sawRebelsWave = 0;
  let sawTankWave = 0;
  let sawHeliWave = 0;
  let victory = false;

  for (let tick = 0; tick < 8000 && !victory; tick++) {
    const res = wd.update(0.25, 0);
    for (const s of res.spawns) {
      if (s.type.startsWith('rebel_')) {
        if (!sawRebelsWave) sawRebelsWave = wd.waveNumber;
      }
      if (s.type === 'rebel_tank' && !sawTankWave) sawTankWave = wd.waveNumber;
      if (s.type === 'rebel_heli' && !sawHeliWave) sawHeliWave = wd.waveNumber;
    }
    if (res.victory) victory = true;
  }

  assert.equal(sawRebelsWave, 3, 'Les rebelles doivent apparaître dès la vague 3');
  assert.equal(sawTankWave, 4, 'Les chars doivent apparaître dès la vague 4');
  assert.equal(sawHeliWave, 4, 'Les hélicoptères doivent apparaître dès la vague 4');
  assert.equal(victory, true, 'Les 5 vagues doivent se conclure par une victoire');
});

console.log(`\nTOUS LES TESTS ONT RÉUSSI (${passed}/${passed}).`);
