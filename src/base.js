// Économie, retour à la base (RTB), améliorations et combat accéléré hors zone
// JS pur (aucune dépendance Three.js) pour tests headless.

import { AMMO_PACKS, RULES, UPGRADES, WEAPON_ORDER, WEAPONS } from './config.js';

export class BaseManager {
  constructor() {
    this.reset();
  }

  reset() {
    this.sortieNumber = 1;
    this.timeOnStation = 0;
    this.fuelRemaining = RULES.fuelMaxSeconds;
    this.sortieCredit = 0;
    this.bankedCredits = RULES.initialCredits;
    this.rtbReminderSent = false;
    this.rtbReminderDue = false;
    this.upgradeLevels = {
      up_25: 0,
      up_40: 0,
      up_105: 0,
      up_optics: 0,
      up_squad: 0,
    };
  }

  /**
   * Multiplicateur de crédit de station issu de l'amélioration Optique.
   */
  getCreditMultiplier() {
    const lvl = this.upgradeLevels.up_optics || 0;
    if (lvl >= 3) return 1.22;
    if (lvl === 2) return 1.1;
    return 1.0;
  }

  /**
   * Courbe de crédit risque / récompense :
   * 0-60s : 1.6 CR/s | 60-130s : 2.6 CR/s | >130s : 3.8 CR/s
   */
  getCurrentCreditRate() {
    let rate = 1.6;
    if (this.timeOnStation >= 130) rate = 3.8;
    else if (this.timeOnStation >= 60) rate = 2.6;
    return rate * this.getCreditMultiplier();
  }

  /**
   * Met à jour le temps sur zone, le carburant et le crédit accumulé.
   * Retourne les alertes éventuelles ('reminder' | 'low_fuel' | null).
   */
  tick(dt, lowAmmoFlag = false) {
    this.timeOnStation += dt;
    this.fuelRemaining = Math.max(0, this.fuelRemaining - dt);

    const rate = this.getCurrentCreditRate();
    const nextCredit = this.sortieCredit + rate * dt;
    this.sortieCredit = Math.min(RULES.maxCreditPerSortie, nextCredit);

    let alert = null;
    if (
      !this.rtbReminderSent &&
      (this.timeOnStation >= RULES.rtbReminderInterval || lowAmmoFlag)
    ) {
      this.rtbReminderSent = true;
      this.rtbReminderDue = true;
      alert = lowAmmoFlag ? 'low_ammo' : 'reminder';
    }

    if (this.fuelRemaining <= 0) {
      alert = 'fuel_empty';
    }

    return alert;
  }

  addCombatCredit(amount) {
    if (amount <= 0) return;
    this.sortieCredit = Math.min(
      RULES.maxCreditPerSortie,
      this.sortieCredit + amount
    );
  }

  spendPenalty(amount) {
    if (amount <= 0) return;
    const fromSortie = Math.min(this.sortieCredit, amount);
    this.sortieCredit -= fromSortie;
    const rem = amount - fromSortie;
    if (rem > 0) {
      this.bankedCredits = Math.max(0, this.bankedCredits - rem);
    }
  }

  getTotalSpendableCredits() {
    return Math.floor(this.bankedCredits + this.sortieCredit);
  }

  /**
   * Encaisse le crédit de sortie à l'atterrissage sur la base.
   */
  landAtBase() {
    const earned = Math.floor(this.sortieCredit);
    this.bankedCredits += earned;
    this.sortieCredit = 0;
    return earned;
  }

  /**
   * Prépare le redécollage vers la zone de combat.
   */
  launchNextSortie() {
    this.sortieNumber += 1;
    this.timeOnStation = 0;
    this.fuelRemaining = RULES.fuelMaxSeconds;
    this.sortieCredit = 0;
    this.rtbReminderSent = false;
    this.rtbReminderDue = false;
  }

  /**
   * Retourne les modificateurs actifs calculés depuis les améliorations achetées.
   */
  getModifiers() {
    const u25 = this.upgradeLevels.up_25;
    const u40 = this.upgradeLevels.up_40;
    const u105 = this.upgradeLevels.up_105;
    const uOpt = this.upgradeLevels.up_optics;
    const uSq = this.upgradeLevels.up_squad;

    return {
      cannon25: {
        fireRateMult: [1.0, 1.15, 1.3, 1.45][u25],
        heatMult: [1.0, 0.82, 0.68, 0.55][u25],
        ammoBonusMax: [0, 60, 120, 200][u25],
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
        ammoBonusMax: [0, 5, 10, 16][u105],
        splashMult: [1.0, 1.15, 1.28, 1.4][u105],
        reloadMult: [1.0, 0.84, 0.72, 0.62][u105],
      },
      spreadMult: [1.0, 0.78, 0.62, 0.48][uOpt],
      opticsLevel: uOpt,
      squadSize: RULES.dropSquadSize + (uSq >= 3 ? 2 : uSq >= 1 ? 1 : 0),
      dropsMaxBonus: uSq >= 2 ? 2 : uSq >= 1 ? 1 : 0,
      allyDamageMult: uSq >= 2 ? 1.2 : 1.0,
      allyHpMult: uSq >= 3 ? 1.4 : 1.0,
    };
  }

  getWeaponMaxAmmo(weaponId) {
    const base = WEAPONS[weaponId].ammoMax;
    const mods = this.getModifiers();
    return base + (mods[weaponId]?.ammoBonusMax || 0);
  }

  getMaxDrops() {
    return RULES.dropsMax + this.getModifiers().dropsMaxBonus;
  }

  buyAmmoPack(packId, state) {
    const pack = AMMO_PACKS.find((p) => p.id === packId);
    if (!pack) return { ok: false, reason: 'Pack inconnu.' };
    if (this.bankedCredits < pack.cost) {
      return { ok: false, reason: 'Crédits insuffisants.' };
    }

    if (pack.weaponId) {
      const maxAmmo = this.getWeaponMaxAmmo(pack.weaponId);
      const curr = state.weapons[pack.weaponId].ammo;
      if (curr >= maxAmmo) {
        return { ok: false, reason: 'Stock déjà au maximum.' };
      }
      state.weapons[pack.weaponId].ammo = Math.min(maxAmmo, curr + pack.amount);
      this.bankedCredits -= pack.cost;
      return { ok: true, pack };
    }

    if (pack.type === 'drop') {
      const maxDrops = this.getMaxDrops();
      if (state.dropsAvailable >= maxDrops) {
        return { ok: false, reason: 'Largages déjà au maximum.' };
      }
      state.dropsAvailable = Math.min(maxDrops, state.dropsAvailable + pack.amount);
      this.bankedCredits -= pack.cost;
      return { ok: true, pack };
    }

    if (pack.type === 'repair') {
      if (state.safeZoneIntegrity >= 100) {
        return { ok: false, reason: 'Zone sûre intacte.' };
      }
      state.safeZoneIntegrity = Math.min(100, state.safeZoneIntegrity + pack.amount);
      this.bankedCredits -= pack.cost;
      return { ok: true, pack };
    }

    return { ok: false, reason: 'Type non supporté.' };
  }

  buyUpgrade(upgradeId, state) {
    const up = UPGRADES.find((u) => u.id === upgradeId);
    if (!up) return { ok: false, reason: 'Amélioration inconnue.' };
    const currLvl = this.upgradeLevels[upgradeId] || 0;
    if (currLvl >= up.levels.length) {
      return { ok: false, reason: 'Niveau maximal atteint.' };
    }
    const nextTier = up.levels[currLvl];
    if (this.bankedCredits < nextTier.cost) {
      return { ok: false, reason: 'Crédits insuffisants.' };
    }

    this.bankedCredits -= nextTier.cost;
    this.upgradeLevels[upgradeId] = currLvl + 1;

    // Bonus d'achat immédiat : léger appoint munitions ou largage débloqué
    if (upgradeId === 'up_25') {
      const max = this.getWeaponMaxAmmo('cannon25');
      state.weapons.cannon25.ammo = Math.min(max, state.weapons.cannon25.ammo + 40);
    } else if (upgradeId === 'up_40') {
      const max = this.getWeaponMaxAmmo('cannon40');
      state.weapons.cannon40.ammo = Math.min(max, state.weapons.cannon40.ammo + 10);
    } else if (upgradeId === 'up_105') {
      const max = this.getWeaponMaxAmmo('cannon105');
      state.weapons.cannon105.ammo = Math.min(max, state.weapons.cannon105.ammo + 3);
    } else if (upgradeId === 'up_squad') {
      const maxD = this.getMaxDrops();
      state.dropsAvailable = Math.min(maxD, state.dropsAvailable + 1);
    }

    return { ok: true, level: this.upgradeLevels[upgradeId], upgrade: up };
  }

  /**
   * Ravitaillement rapide équilibré : achète en priorité 25 mm, 40 mm et 105 mm.
   */
  quickResupply(state) {
    const bought = [];
    for (const wId of WEAPON_ORDER) {
      const pack = AMMO_PACKS.find((p) => p.weaponId === wId);
      if (!pack) continue;
      let tries = 0;
      while (tries < 2 && state.weapons[wId].ammo < this.getWeaponMaxAmmo(wId) && this.bankedCredits >= pack.cost) {
        const res = this.buyAmmoPack(pack.id, state);
        if (!res.ok) break;
        bought.push(pack.label);
        tries++;
      }
    }
    return bought;
  }

  /**
   * Simule un combat accéléré au sol pendant le transit vers/depuis la base.
   * Pendant une accalmie inter-vague, aucun dégât n'est infligé.
   * Pendant une vague active, le retour a un vrai coût mesuré (sans défaite injuste instantanée).
   */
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

    const allyPower = Math.max(1, simState.activeAlliesCount || 0) * (1 + this.upgradeLevels.up_squad * 0.15);
    const hostileCount = Math.max(0, simState.activeHostilesCount || 0);
    const heavyCount = Math.max(0, simState.heavyHostilesCount || 0);

    // Les troupes au sol abattent une fraction réaliste des menaces légères
    const killCap = Math.max(0, Math.round((allyPower * durationSec) / 28));
    const hostilesKilledByAllies = Math.min(hostileCount, killCap);

    // Les hostiles restants exercent une pression sur la zone sûre
    const remaining = Math.max(0, hostileCount - hostilesKilledByAllies);
    const rawPressure = remaining * 0.35 + heavyCount * 2.1;
    const rawDamage = (rawPressure * durationSec) / 14;
    const safeZoneDamage = Math.min(18, Math.max(0, Math.round(rawDamage)));

    // Civils exposés hors de la zone sûre
    const exposedCivs = Math.max(0, simState.exposedCiviliansCount || 0);
    let civiliansEndangered = 0;
    if (exposedCivs > 0 && remaining >= 4) {
      civiliansEndangered = Math.min(exposedCivs, Math.min(2, Math.floor(remaining / 10)));
    }

    return {
      duringLull: false,
      durationSec,
      hostilesKilledByAllies,
      safeZoneDamage,
      civiliansEndangered,
    };
  }
}
