// Économie en euros (€), retour base (RTB), réparations cellule, leurres, améliorations
// et combat accéléré hors zone (100% JS pur).

import { AMMO_PACKS, RULES, UPGRADES, WEAPON_ORDER, WEAPONS } from './config.js';

export class BaseManager {
  constructor() {
    this.reset();
  }

  reset() {
    this.sortieNumber = 1;
    this.timeOnStation = 0;
    this.fuelRemaining = RULES.fuelMaxSeconds;
    this.sortieCash = 0;
    this.bankedCash = RULES.initialCash;
    this.rtbReminderSent = false;
    this.rtbReminderDue = false;
    this.upgradeLevels = {
      up_25: 0,
      up_40: 0,
      up_105: 0,
      up_optics: 0,
      up_hull: 0,
      up_squad: 0,
    };
  }

  getCashMultiplier() {
    const lvl = this.upgradeLevels.up_optics || 0;
    if (lvl >= 3) return 1.3;
    if (lvl === 2) return 1.15;
    return 1.0;
  }

  /**
   * Prime d'endurance sur zone (€/s) : rester plus longtemps paie davantage.
   */
  getCurrentCashRate() {
    let rate = 18;
    if (this.timeOnStation >= 150) rate = 44;
    else if (this.timeOnStation >= 75) rate = 30;
    return rate * this.getCashMultiplier();
  }

  tick(dt, lowAmmoFlag = false) {
    this.timeOnStation += dt;
    this.fuelRemaining = Math.max(0, this.fuelRemaining - dt);
    this.sortieCash = Math.min(RULES.maxCashPerSortie, this.sortieCash + this.getCurrentCashRate() * dt);

    let alert = null;
    if (!this.rtbReminderSent && (this.timeOnStation >= RULES.rtbReminderInterval || lowAmmoFlag)) {
      this.rtbReminderSent = true;
      this.rtbReminderDue = true;
      alert = lowAmmoFlag ? 'low_ammo' : 'reminder';
    }
    if (this.fuelRemaining <= 0) alert = 'fuel_empty';
    return alert;
  }

  addCombatCash(amount) {
    if (amount <= 0) return;
    this.sortieCash = Math.min(RULES.maxCashPerSortie, this.sortieCash + amount);
  }

  spendPenalty(amount) {
    if (amount <= 0) return;
    const fromSortie = Math.min(this.sortieCash, amount);
    this.sortieCash -= fromSortie;
    const rem = amount - fromSortie;
    if (rem > 0) this.bankedCash = Math.max(0, this.bankedCash - rem);
  }

  landAtBase() {
    const earned = Math.round(this.sortieCash);
    this.bankedCash += earned;
    this.sortieCash = 0;
    return earned;
  }

  launchNextSortie() {
    this.sortieNumber += 1;
    this.timeOnStation = 0;
    this.fuelRemaining = RULES.fuelMaxSeconds;
    this.sortieCash = 0;
    this.rtbReminderSent = false;
    this.rtbReminderDue = false;
  }

  getModifiers() {
    const u25 = this.upgradeLevels.up_25 || 0;
    const u40 = this.upgradeLevels.up_40 || 0;
    const u105 = this.upgradeLevels.up_105 || 0;
    const uOpt = this.upgradeLevels.up_optics || 0;
    const uHull = this.upgradeLevels.up_hull || 0;
    const uSq = this.upgradeLevels.up_squad || 0;

    return {
      cannon25: {
        fireRateMult: [1.0, 1.15, 1.3, 1.45][u25],
        heatMult: [1.0, 0.8, 0.65, 0.52][u25],
        ammoBonusMax: [0, 80, 160, 240][u25],
        splashMult: 1.0,
        reloadMult: 1.0,
      },
      cannon40: {
        fireRateMult: 1.0,
        heatMult: 1.0,
        ammoBonusMax: [0, 20, 40, 65][u40],
        splashMult: [1.0, 1.18, 1.32, 1.48][u40],
        reloadMult: [1.0, 0.82, 0.68, 0.58][u40],
      },
      cannon105: {
        fireRateMult: 1.0,
        heatMult: 1.0,
        ammoBonusMax: [0, 6, 12, 18][u105],
        splashMult: [1.0, 1.15, 1.28, 1.42][u105],
        reloadMult: [1.0, 0.84, 0.72, 0.62][u105],
      },
      spreadMult: [1.0, 0.78, 0.62, 0.48][uOpt],
      opticsLevel: uOpt,
      hullMax: RULES.hullMax + (uHull >= 2 ? 2 : uHull >= 1 ? 1 : 0),
      flaresMax: RULES.flaresMax + (uHull >= 3 ? 4 : uHull >= 1 ? 2 : 0),
      flareWindow: RULES.flareDistractWindow + (uHull >= 2 ? 1.0 : 0),
      squadSize: RULES.dropSquadSize + (uSq >= 3 ? 2 : uSq >= 1 ? 1 : 0),
      dropsMaxBonus: uSq >= 2 ? 2 : uSq >= 1 ? 1 : 0,
      allyDamageMult: uSq >= 2 ? 1.2 : 1.0,
      allyHpMult: uSq >= 3 ? 1.4 : 1.0,
    };
  }

  getWeaponMaxAmmo(weaponId) {
    return WEAPONS[weaponId].ammoMax + (this.getModifiers()[weaponId]?.ammoBonusMax || 0);
  }

  getMaxDrops() {
    return RULES.dropsMax + this.getModifiers().dropsMaxBonus;
  }

  buyAmmoPack(packId, state) {
    const pack = AMMO_PACKS.find((p) => p.id === packId);
    if (!pack) return { ok: false, reason: 'Lot inconnu.' };
    if (this.bankedCash < pack.cost) return { ok: false, reason: 'Fonds insuffisants.' };

    if (pack.weaponId) {
      const maxAmmo = this.getWeaponMaxAmmo(pack.weaponId);
      const curr = state.weapons[pack.weaponId].ammo;
      if (curr >= maxAmmo) return { ok: false, reason: 'Stock déjà maximal.' };
      state.weapons[pack.weaponId].ammo = Math.min(maxAmmo, curr + pack.amount);
      this.bankedCash -= pack.cost;
      return { ok: true, pack };
    }
    if (pack.type === 'flares') {
      const maxF = this.getModifiers().flaresMax;
      if (state.flares >= maxF) return { ok: false, reason: 'Leurres au maximum.' };
      state.flares = Math.min(maxF, state.flares + pack.amount);
      this.bankedCash -= pack.cost;
      return { ok: true, pack };
    }
    if (pack.type === 'hull') {
      const maxH = this.getModifiers().hullMax;
      if (state.hullHp >= maxH) return { ok: false, reason: 'Cellule intacte.' };
      state.hullHp = Math.min(maxH, state.hullHp + pack.amount);
      this.bankedCash -= pack.cost;
      return { ok: true, pack };
    }
    if (pack.type === 'drop') {
      const maxD = this.getMaxDrops();
      if (state.dropsAvailable >= maxD) return { ok: false, reason: 'Sections au maximum.' };
      state.dropsAvailable = Math.min(maxD, state.dropsAvailable + pack.amount);
      this.bankedCash -= pack.cost;
      return { ok: true, pack };
    }
    if (pack.type === 'repair') {
      if (state.safeZoneIntegrity >= 100) return { ok: false, reason: 'Zone sûre intacte.' };
      state.safeZoneIntegrity = Math.min(100, state.safeZoneIntegrity + pack.amount);
      this.bankedCash -= pack.cost;
      return { ok: true, pack };
    }
    return { ok: false, reason: 'Type non géré.' };
  }

  buyUpgrade(upgradeId, state) {
    const up = UPGRADES.find((u) => u.id === upgradeId);
    if (!up) return { ok: false, reason: 'Amélioration inconnue.' };
    const currLvl = this.upgradeLevels[upgradeId] || 0;
    if (currLvl >= up.levels.length) return { ok: false, reason: 'Niveau maximal atteint.' };
    const tier = up.levels[currLvl];
    if (this.bankedCash < tier.cost) return { ok: false, reason: 'Fonds insuffisants.' };

    this.bankedCash -= tier.cost;
    this.upgradeLevels[upgradeId] = currLvl + 1;

    if (upgradeId === 'up_25') {
      state.weapons.cannon25.ammo = Math.min(this.getWeaponMaxAmmo('cannon25'), state.weapons.cannon25.ammo + 60);
    } else if (upgradeId === 'up_40') {
      state.weapons.cannon40.ammo = Math.min(this.getWeaponMaxAmmo('cannon40'), state.weapons.cannon40.ammo + 12);
    } else if (upgradeId === 'up_105') {
      state.weapons.cannon105.ammo = Math.min(this.getWeaponMaxAmmo('cannon105'), state.weapons.cannon105.ammo + 4);
    } else if (upgradeId === 'up_hull') {
      state.hullHp = Math.min(this.getModifiers().hullMax, state.hullHp + 1);
      state.flares = Math.min(this.getModifiers().flaresMax, state.flares + 2);
    } else if (upgradeId === 'up_squad') {
      state.dropsAvailable = Math.min(this.getMaxDrops(), state.dropsAvailable + 1);
    }
    return { ok: true, level: this.upgradeLevels[upgradeId], upgrade: up };
  }

  quickResupply(state) {
    const bought = [];
    for (const wId of WEAPON_ORDER) {
      const pack = AMMO_PACKS.find((p) => p.weaponId === wId);
      if (!pack) continue;
      for (let i = 0; i < 2; i++) {
        if (state.weapons[wId].ammo >= this.getWeaponMaxAmmo(wId) || this.bankedCash < pack.cost) break;
        const r = this.buyAmmoPack(pack.id, state);
        if (r.ok) bought.push(pack.label);
      }
    }
    if (state.flares < this.getModifiers().flaresMax && this.bankedCash >= 550) {
      const r = this.buyAmmoPack('pack_flares', state);
      if (r.ok) bought.push(r.pack.label);
    }
    return bought;
  }

  simulateAcceleratedGroundCombat(simState, durationSec = RULES.rtbFastForwardSeconds) {
    if (simState.inLull) {
      return {
        duringLull: true,
        durationSec,
        hostilesKilledByAllies: 0,
        safeZoneDamage: 0,
        civiliansEndangered: 0,
      };
    }

    const allyPower = Math.max(1, simState.activeAlliesCount || 0) * (1 + (this.upgradeLevels.up_squad || 0) * 0.15);
    const hostileCount = Math.max(0, simState.activeHostilesCount || 0);
    const heavyCount = Math.max(0, simState.heavyHostilesCount || 0);

    const killCap = Math.max(0, Math.round((allyPower * durationSec) / 26));
    const hostilesKilledByAllies = Math.min(hostileCount, killCap);
    const remaining = Math.max(0, hostileCount - hostilesKilledByAllies);
    const rawDamage = ((remaining * 0.3 + heavyCount * 2.0) * durationSec) / 15;
    const safeZoneDamage = Math.min(18, Math.max(0, Math.round(rawDamage)));
    const exposed = Math.max(0, simState.exposedCiviliansCount || 0);
    const civiliansEndangered = exposed > 0 && remaining >= 6 ? Math.min(exposed, Math.min(2, Math.floor(remaining / 12))) : 0;

    return { duringLull: false, durationSec, hostilesKilledByAllies, safeZoneDamage, civiliansEndangered };
  }
}
