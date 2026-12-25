// Orchestrateur principal — AC-130 : Veille sur Saint-Val

import * as THREE from '../vendor/three.module.min.js';
import {
  AMMO_PACKS,
  MAP_HALF_SIZE,
  RULES,
  SAFE_ZONE,
  UNIT_STATS,
  UPGRADES,
  WEAPON_ORDER,
  WEAPONS,
} from './config.js';
import { generateWorldLayout, getTerrainHeight, raycastWorld } from './terrain.js';
import { computeSplashDamage, solveBallisticAim } from './ballistics.js';
import { BaseManager } from './base.js';
import { WaveDirector } from './waves.js';
import { WorldScene } from './world.js';
import { AircraftController } from './aircraft.js';
import { ProjectileManager } from './projectiles.js';
import { EntityManager } from './entities.js';
import { Minimap } from './minimap.js';
import { HudRenderer } from './hud.js';
import { SoundEngine } from './audio.js';

const OPTICS_ORDER = ['TV', 'WHOT', 'BHOT'];

class GameApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.opticsOverlay = document.getElementById('optics-overlay');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 1, 1800);

    // Génération déterministe du monde de Saint-Val
    this.layout = generateWorldLayout(130042);
    this.world = new WorldScene(this.layout);
    this.aircraft = new AircraftController(this.camera);
    this.projectileMgr = new ProjectileManager(this.world.scene, this.layout.buildings);
    this.entities = new EntityManager(this.world.scene, this.layout, this.projectileMgr);
    this.baseMgr = new BaseManager();
    this.waveDirector = new WaveDirector();
    this.hud = new HudRenderer(document.getElementById('hud-canvas'));
    this.audio = new SoundEngine();

    this.minimap = new Minimap(
      document.getElementById('minimap-canvas'),
      this.layout,
      (x, z) => {
        if (this.phase === 'playing') {
          this.aircraft.setOrbitTarget(x, z);
          this._pushRadio('Nouveau point d’orbite confirmé.');
        }
      }
    );

    this._cacheDom();
    this.keys = new Set();
    this.mouseX = window.innerWidth * 0.5;
    this.mouseY = window.innerHeight * 0.5;
    this.ndcX = 0;
    this.ndcY = 0;
    this.isFiring = false;
    this.radioLines = [];
    this.lastAimPoint = null;
    this.lastAimSolution = null;
    this.lastFrameTime = performance.now();

    this.phase = 'title'; // 'title' | 'playing' | 'paused' | 'base' | 'victory' | 'defeat'
    this._resetRunState();
    this._bindEvents();
    this._loop(performance.now());
  }

  _cacheDom() {
    this.dom = {
      hudLayer: document.getElementById('hud-layer'),
      screenTitle: document.getElementById('screen-title'),
      screenBase: document.getElementById('screen-base'),
      screenPause: document.getElementById('screen-pause'),
      screenEnd: document.getElementById('screen-end'),

      waveLabel: document.getElementById('wave-label'),
      hostileCount: document.getElementById('hostile-count'),
      scoreText: document.getElementById('score-text'),
      safeZoneText: document.getElementById('safezone-text'),
      safeZoneBar: document.getElementById('safezone-bar'),
      civEvac: document.getElementById('civ-evac'),
      civLost: document.getElementById('civ-lost'),
      fuelText: document.getElementById('fuel-text'),
      fuelBar: document.getElementById('fuel-bar'),
      creditText: document.getElementById('credit-text'),
      opticsText: document.getElementById('optics-text'),
      zoomText: document.getElementById('zoom-text'),
      altText: document.getElementById('alt-text'),
      radText: document.getElementById('rad-text'),
      dropText: document.getElementById('drop-text'),
      dropBtn: document.getElementById('btn-drop'),
      rtbBtn: document.getElementById('btn-rtb'),
      muteBtn: document.getElementById('btn-mute'),
      radioLog: document.getElementById('radio-log'),

      weaponSlots: {
        cannon25: document.getElementById('slot-cannon25'),
        cannon40: document.getElementById('slot-cannon40'),
        cannon105: document.getElementById('slot-cannon105'),
      },

      baseTitle: document.getElementById('base-title'),
      baseReport: document.getElementById('base-report'),
      baseCredits: document.getElementById('base-credits'),
      ammoList: document.getElementById('ammo-packs-list'),
      upgradesList: document.getElementById('upgrades-list'),
      baseNextTitle: document.getElementById('base-next-wave-title'),
      baseNextBrief: document.getElementById('base-next-wave-brief'),

      endBadge: document.getElementById('end-badge'),
      endTitle: document.getElementById('end-title'),
      endReason: document.getElementById('end-reason'),
      endStats: document.getElementById('end-stats'),
    };
  }

  _resetRunState() {
    this.baseMgr.reset();
    this.waveDirector.reset();
    this.projectileMgr.reset();
    this.entities.reset();
    this.minimap.reset();
    this.aircraft.reset();
    this.setOpticsMode('TV', true);

    this.activeWeapon = 'cannon25';
    this.dropMode = false;
    this.dropsAvailable = RULES.dropsStart;
    this.safeZoneIntegrity = SAFE_ZONE.maxIntegrity;
    this.score = 0;
    this.kills = 0;
    this.civiliansEvacuated = 0;
    this.civiliansLost = 0;
    this.friendlyFireKills = 0;
    this.shotsFired = 0;
    this.radioLines = [];
    this._renderRadioLog();

    this.weapons = {
      cannon25: {
        ammo: WEAPONS.cannon25.ammoStart,
        mag: 0,
        cooldown: 0,
        heat: 0,
        overheated: false,
        overheatTimer: 0,
        reloading: false,
        reloadTimer: 0,
        reloadTotal: 0,
      },
      cannon40: {
        ammo: WEAPONS.cannon40.ammoStart,
        mag: WEAPONS.cannon40.magSize,
        cooldown: 0,
        heat: 0,
        overheated: false,
        overheatTimer: 0,
        reloading: false,
        reloadTimer: 0,
        reloadTotal: WEAPONS.cannon40.reloadTime,
      },
      cannon105: {
        ammo: WEAPONS.cannon105.ammoStart,
        mag: 1,
        cooldown: 0,
        heat: 0,
        overheated: false,
        overheatTimer: 0,
        reloading: false,
        reloadTimer: 0,
        reloadTotal: WEAPONS.cannon105.reloadTime,
      },
    };

    // Garnison loyaliste initiale autour de la Zone Sûre
    this.entities.spawnInitialGarrison();
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.hud.resize();
    });

    // Curseur & tir
    window.addEventListener('pointermove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.ndcX = (e.clientX / window.innerWidth) * 2 - 1;
      this.ndcY = -(e.clientY / window.innerHeight) * 2 + 1;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.phase !== 'playing') return;
      this.audio.unlock();
      if (this.dropMode) {
        this._executeDropAtCursor();
        return;
      }
      this.isFiring = true;
      this._tryFireActiveWeapon();
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.isFiring = false;
    });

    // Molette : Zoom (ou Maj+Molette : changer d'arme)
    window.addEventListener(
      'wheel',
      (e) => {
        if (this.phase !== 'playing') return;
        e.preventDefault();
        if (e.shiftKey) {
          const idx = WEAPON_ORDER.indexOf(this.activeWeapon);
          const dir = e.deltaY > 0 ? 1 : -1;
          const next = (idx + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length;
          this.selectWeapon(WEAPON_ORDER[next]);
        } else {
          const dir = e.deltaY < 0 ? 1 : -1;
          this.aircraft.stepZoom(dir, this.baseMgr.upgradeLevels.up_optics);
        }
      },
      { passive: false }
    );

    // Clavier (support AZERTY Z/S/Q/E & QWERTY W/S/Q/E)
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);

      if (e.code === 'Escape') {
        if (this.phase === 'playing' && this.dropMode) {
          this.dropMode = false;
          this._pushRadio('Largage annulé.');
        } else if (this.phase === 'playing') {
          this.setPhase('paused');
        } else if (this.phase === 'paused') {
          this.setPhase('playing');
        }
        return;
      }

      if (this.phase !== 'playing') return;
      this.audio.unlock();

      if (e.code === 'Digit1' || e.code === 'Numpad1') this.selectWeapon('cannon25');
      else if (e.code === 'Digit2' || e.code === 'Numpad2') this.selectWeapon('cannon40');
      else if (e.code === 'Digit3' || e.code === 'Numpad3') this.selectWeapon('cannon105');
      else if (e.code === 'KeyV') this.cycleOptics();
      else if (e.code === 'KeyG') this.toggleDropMode();
      else if (e.code === 'KeyB') this.enterBaseRtb(false);
      else if (e.code === 'KeyM') this._toggleMute();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Boutons HUD (stopPropagation pour éviter tout tir accidentel)
    const stopFire = (el, fn) => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        fn();
      });
    };

    stopFire(this.dom.weaponSlots.cannon25, () => this.selectWeapon('cannon25'));
    stopFire(this.dom.weaponSlots.cannon40, () => this.selectWeapon('cannon40'));
    stopFire(this.dom.weaponSlots.cannon105, () => this.selectWeapon('cannon105'));
    stopFire(this.dom.dropBtn, () => this.toggleDropMode());
    stopFire(this.dom.rtbBtn, () => this.enterBaseRtb(false));
    stopFire(this.dom.muteBtn, () => this._toggleMute());

    // Boutons modales
    document.getElementById('btn-start').addEventListener('click', () => {
      this.audio.unlock();
      this._resetRunState();
      this.setPhase('playing');
      this._pushRadio('AC-130 en station au-dessus de Saint-Val. Bonne chasse !');
    });
    document.getElementById('btn-resume').addEventListener('click', () => this.setPhase('playing'));
    document.getElementById('btn-pause-rtb').addEventListener('click', () => this.enterBaseRtb(false));
    document.getElementById('btn-restart').addEventListener('click', () => {
      this._resetRunState();
      this.setPhase('playing');
    });
    document.getElementById('btn-play-again').addEventListener('click', () => {
      this._resetRunState();
      this.setPhase('playing');
    });
    document.getElementById('btn-relaunch').addEventListener('click', () => {
      this.baseMgr.launchNextSortie();
      this.setPhase('playing');
      this._pushRadio(`Sortie ${this.baseMgr.sortieNumber} engagée — retour sur Saint-Val.`);
    });
    document.getElementById('btn-quick-resupply').addEventListener('click', () => {
      const bought = this.baseMgr.quickResupply(this);
      this._renderBaseScreen(
        bought.length > 0 ? `Ravitaillement rapide : ${bought.join(', ')}.` : 'Rien à acheter ou crédits insuffisants.'
      );
    });
  }

  _toggleMute() {
    const muted = this.audio.toggleMute();
    this.dom.muteBtn.textContent = muted ? '[M] MUET' : '[M] SON';
  }

  setPhase(next) {
    this.phase = next;
    this.isFiring = false;
    this.keys.clear();

    this.dom.hudLayer.classList.toggle('hidden', next !== 'playing');
    this.dom.screenTitle.classList.toggle('hidden', next !== 'title');
    this.dom.screenBase.classList.toggle('hidden', next !== 'base');
    this.dom.screenPause.classList.toggle('hidden', next !== 'paused');
    this.dom.screenEnd.classList.toggle('hidden', next !== 'victory' && next !== 'defeat');

    this.audio.setInFlight(next === 'playing');
  }

  selectWeapon(wId) {
    this.activeWeapon = wId;
    this.dropMode = false;
  }

  cycleOptics() {
    const idx = OPTICS_ORDER.indexOf(this.world.opticsMode);
    const next = OPTICS_ORDER[(idx + 1) % OPTICS_ORDER.length];
    this.setOpticsMode(next);
    this.audio.playOpticsClick();
  }

  setOpticsMode(mode, silent = false) {
    this.world.setOpticsMode(mode);
    this.projectileMgr.setOpticsMode(mode);
    this.entities.setOpticsMode(mode);
    this.opticsOverlay.className = mode === 'WHOT' ? 'whot' : mode === 'BHOT' ? 'bhot' : '';
    if (!silent) {
      this._pushRadio(`Optique commutée : ${mode}.`);
    }
  }

  toggleDropMode() {
    if (this.dropsAvailable <= 0) {
      this._pushRadio('Aucun largage disponible. Ravitaillez-vous à la base.');
      return;
    }
    this.dropMode = !this.dropMode;
    this._pushRadio(this.dropMode ? 'Mode largage actif : cliquez un point au sol.' : 'Largage annulé.');
  }

  _executeDropAtCursor() {
    if (this.dropsAvailable <= 0 || !this.lastAimPoint) return;
    const x = THREE.MathUtils.clamp(this.lastAimPoint.x, -MAP_HALF_SIZE + 18, MAP_HALF_SIZE - 18);
    const z = THREE.MathUtils.clamp(this.lastAimPoint.z, -MAP_HALF_SIZE + 18, MAP_HALF_SIZE - 18);
    const mods = this.baseMgr.getModifiers();
    this.entities.spawnParatrooperSquad(x, z, mods.squadSize, mods.allyHpMult);
    this.dropsAvailable -= 1;
    this.dropMode = false;
    this.audio.playDropFlare();
    this._pushRadio(`Largage d’une escouade de ${mods.squadSize} commandos confirmé !`);
  }

  _pushRadio(msg) {
    this.radioLines.push({ text: msg, t: 0 });
    if (this.radioLines.length > 4) this.radioLines.shift();
    this._renderRadioLog();
    this.audio.playRadioBeep();
  }

  _renderRadioLog() {
    this.dom.radioLog.innerHTML = '';
    for (const line of this.radioLines) {
      const div = document.createElement('div');
      div.className = 'radio-line';
      div.textContent = `» ${line.text}`;
      this.dom.radioLog.appendChild(div);
    }
  }

  _isLowAmmo() {
    const c25 = this.weapons.cannon25.ammo < 60;
    const c40 = this.weapons.cannon40.ammo < 12;
    const c105 = this.weapons.cannon105.ammo < 3;
    return c25 && c40 && c105;
  }

  enterBaseRtb(forcedFuel = false) {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;

    const earned = this.baseMgr.landAtBase();
    const counts = this.entities.getCounts();
    const report = this.baseMgr.simulateAcceleratedGroundCombat({
      inLull: this.waveDirector.inLull,
      activeAlliesCount: counts.allies,
      activeHostilesCount: counts.hostiles,
      heavyHostilesCount: counts.heavyHostiles,
      exposedCiviliansCount: counts.exposedCivs,
    });

    if (report.hostilesKilledByAllies > 0) {
      this.entities.removeRandomHostiles(report.hostilesKilledByAllies);
    }
    if (report.safeZoneDamage > 0) {
      this.safeZoneIntegrity = Math.max(10, this.safeZoneIntegrity - report.safeZoneDamage);
    }
    if (report.civiliansEndangered > 0) {
      this.civiliansLost = Math.min(RULES.maxCivilianDeaths - 1, this.civiliansLost + report.civiliansEndangered);
    }

    const prefix = forcedFuel ? 'Carburant épuisé — retour d’urgence ! ' : '';
    const combatSummary = report.duringLull
      ? 'Transit effectué pendant l’accalmie : aucune perte au sol.'
      : `Pendant le transit (${report.durationSec}s accélérées) : ${report.hostilesKilledByAllies} hostiles neutralisés par la garde, zone sûre -${report.safeZoneDamage}%, civils perdus +${report.civiliansEndangered}.`;

    this.lastBaseSummary = `${prefix}+${earned} CR encaissés. ${combatSummary}`;
    this._renderBaseScreen(this.lastBaseSummary);
    this.setPhase('base');
  }

  _renderBaseScreen(message) {
    this.dom.baseTitle.textContent = `Sortie n°${this.baseMgr.sortieNumber} — Retour base`;
    this.dom.baseReport.textContent = message || this.lastBaseSummary || '';
    this.dom.baseCredits.textContent = `${Math.floor(this.baseMgr.bankedCredits)} CR`;

    // Packs de ravitaillement
    this.dom.ammoList.innerHTML = '';
    for (const pack of AMMO_PACKS) {
      const row = document.createElement('div');
      row.className = 'shop-item';

      let statusLabel = '';
      if (pack.weaponId) {
        statusLabel = `Stock ${this.weapons[pack.weaponId].ammo}/${this.baseMgr.getWeaponMaxAmmo(pack.weaponId)}`;
      } else if (pack.type === 'drop') {
        statusLabel = `Largages ${this.dropsAvailable}/${this.baseMgr.getMaxDrops()}`;
      } else if (pack.type === 'repair') {
        statusLabel = `Zone sûre ${Math.round(this.safeZoneIntegrity)}%`;
      }

      row.innerHTML = `
        <div class="shop-item-info">
          <strong>${pack.label}</strong>
          <span>${statusLabel} · ${pack.description}</span>
        </div>
      `;

      const btn = document.createElement('button');
      btn.className = 'hud-btn';
      btn.type = 'button';
      btn.textContent = `${pack.cost} CR`;
      btn.addEventListener('click', () => {
        const res = this.baseMgr.buyAmmoPack(pack.id, this);
        this._renderBaseScreen(res.ok ? `Acheté : ${pack.label}.` : res.reason);
      });
      row.appendChild(btn);
      this.dom.ammoList.appendChild(row);
    }

    // Améliorations
    this.dom.upgradesList.innerHTML = '';
    for (const up of UPGRADES) {
      const lvl = this.baseMgr.upgradeLevels[up.id] || 0;
      const maxed = lvl >= up.levels.length;
      const nextTier = maxed ? null : up.levels[lvl];

      const row = document.createElement('div');
      row.className = 'shop-item';
      const dots = [0, 1, 2]
        .map((i) => `<i class="lvl-dot ${i < lvl ? 'on' : ''}"></i>`)
        .join('');

      row.innerHTML = `
        <div class="shop-item-info">
          <strong>${up.label}<span class="lvl-dots">${dots}</span></strong>
          <span>${maxed ? 'Niveau maximal atteint.' : nextTier.desc}</span>
        </div>
      `;

      const btn = document.createElement('button');
      btn.className = 'hud-btn';
      btn.type = 'button';
      if (maxed) {
        btn.textContent = 'MAX';
        btn.disabled = true;
      } else {
        btn.textContent = `${nextTier.cost} CR`;
        btn.addEventListener('click', () => {
          const res = this.baseMgr.buyUpgrade(up.id, this);
          this._renderBaseScreen(res.ok ? `${up.label} amélioré (niv. ${res.level}) !` : res.reason);
        });
      }
      row.appendChild(btn);
      this.dom.upgradesList.appendChild(row);
    }

    const intel = this.waveDirector.getNextWaveIntel();
    this.dom.baseNextTitle.textContent = `Prochaine menace — Vague ${intel.id} : ${intel.title}`;
    this.dom.baseNextBrief.textContent = intel.brief;
  }

  _tryFireActiveWeapon() {
    const wId = this.activeWeapon;
    const spec = WEAPONS[wId];
    const ws = this.weapons[wId];
    const mods = this.baseMgr.getModifiers();
    const wMods = mods[wId];

    if (ws.ammo <= 0 || ws.overheated || ws.reloading || ws.cooldown > 0) return;
    if (!this.lastAimSolution) return;

    ws.ammo -= 1;
    this.shotsFired += 1;

    if (wId === 'cannon25') {
      ws.cooldown = spec.cooldown / wMods.fireRateMult;
      ws.heat = Math.min(1, ws.heat + spec.overheatPerShot * wMods.heatMult);
      if (ws.heat >= 1) {
        ws.overheated = true;
        ws.overheatTimer = spec.overheatLockout;
      }
    } else if (spec.magSize > 1) {
      ws.mag -= 1;
      ws.cooldown = spec.cooldown;
      if (ws.mag <= 0 && ws.ammo > 0) {
        ws.reloading = true;
        ws.reloadTotal = spec.reloadTime * wMods.reloadMult;
        ws.reloadTimer = ws.reloadTotal;
      }
    } else {
      // 105 mm : un coup par rechargement
      ws.cooldown = spec.cooldown * wMods.reloadMult;
      if (ws.ammo > 0) {
        ws.reloading = true;
        ws.reloadTotal = spec.reloadTime * wMods.reloadMult;
        ws.reloadTimer = ws.reloadTotal;
      }
    }

    const muzzle = {
      x: this.aircraft.muzzlePos.x,
      y: this.aircraft.muzzlePos.y,
      z: this.aircraft.muzzlePos.z,
    };
    const acVel = {
      x: this.aircraft.velocity.x,
      y: this.aircraft.velocity.y,
      z: this.aircraft.velocity.z,
    };

    this.projectileMgr.fireCannon(
      wId,
      muzzle,
      this.lastAimSolution.dir,
      acVel,
      mods.spreadMult
    );
    this.aircraft.addRecoil(spec.recoilKick);
    this.audio.playShot(wId);
  }

  _updateWeapons(dt) {
    const mods = this.baseMgr.getModifiers();
    for (const wId of WEAPON_ORDER) {
      const ws = this.weapons[wId];
      const spec = WEAPONS[wId];
      if (ws.cooldown > 0) ws.cooldown = Math.max(0, ws.cooldown - dt);

      if (wId === 'cannon25') {
        if (ws.overheated) {
          ws.overheatTimer -= dt;
          ws.heat = Math.max(0, ws.overheatTimer / spec.overheatLockout);
          if (ws.overheatTimer <= 0) {
            ws.overheated = false;
            ws.heat = 0;
          }
        } else if (ws.heat > 0) {
          ws.heat = Math.max(0, ws.heat - spec.coolRate * dt);
        }
      }

      if (ws.reloading) {
        ws.reloadTimer -= dt;
        if (ws.reloadTimer <= 0) {
          ws.reloading = false;
          ws.reloadTimer = 0;
          if (spec.magSize > 1) {
            ws.mag = Math.min(spec.magSize, ws.ammo);
          }
        }
      }
      // Si la réserve du 40mm a été réapprovisionnée avec un chargeur vide
      if (spec.magSize > 1 && ws.mag <= 0 && ws.ammo > 0 && !ws.reloading) {
        ws.reloadTotal = spec.reloadTime * mods[wId].reloadMult;
        ws.reloadTimer = ws.reloadTotal;
        ws.reloading = true;
      }
    }

    if (this.isFiring && !this.dropMode && this.phase === 'playing') {
      this._tryFireActiveWeapon();
    }
  }

  _handleSpawnEvent(ev) {
    const anchor = this.layout.spawnPoints[ev.anchor] || this.layout.spawnPoints.rural_west;
    for (let i = 0; i < ev.count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * anchor.spread;
      const x = THREE.MathUtils.clamp(anchor.x + Math.cos(ang) * dist, -MAP_HALF_SIZE + 16, MAP_HALF_SIZE - 16);
      const z = THREE.MathUtils.clamp(anchor.z + Math.sin(ang) * dist, -MAP_HALF_SIZE + 16, MAP_HALF_SIZE - 16);
      this.entities.spawnUnit(ev.type, x, z);
    }
  }

  _handleProjectileImpact(weaponKey, hit) {
    const spec = WEAPONS[weaponKey];
    const mods = this.baseMgr.getModifiers();
    const splashMult = mods[weaponKey]?.splashMult || 1.0;

    this.audio.playImpact(weaponKey);
    this.minimap.addHotspot(
      hit.hitPos.x,
      hit.hitPos.z,
      weaponKey === 'cannon105' ? 1.8 : weaponKey === 'cannon40' ? 1.0 : 0.45
    );

    const callbacks = this._getEntityCallbacks();
    for (const u of this.entities.units) {
      if (!u.alive || u.evacuated) continue;
      const d =
        u.type === 'rebel_heli'
          ? Math.hypot(u.x - hit.hitPos.x, u.y - hit.hitPos.y, u.z - hit.hitPos.z)
          : Math.hypot(u.x - hit.hitPos.x, u.z - hit.hitPos.z);

      const dmg = computeSplashDamage(d, spec, u.armorType, splashMult);
      if (dmg > 0) {
        this.entities.damageUnit(u, dmg, true, callbacks);
      }
    }
  }

  _getEntityCallbacks() {
    return {
      onHotspot: (x, z, intensity) => this.minimap.addHotspot(x, z, intensity),
      onCivilianEvacuated: () => {
        this.civiliansEvacuated += 1;
        this.score += 120;
        this.baseMgr.addCombatCredit(UNIT_STATS.civilian.credit);
      },
      onSafeZoneDamage: (dmg) => {
        this.safeZoneIntegrity = Math.max(0, this.safeZoneIntegrity - dmg);
      },
      onFriendlyFireHit: () => {
        this.hud.triggerFriendlyFireFlash();
        this.audio.playFriendlyFireWarning();
      },
      onUnitKilled: (u, isPlayerShot) => {
        if (u.faction === 'civilian') {
          this.civiliansLost += 1;
          if (isPlayerShot) {
            this.friendlyFireKills += 1;
            this.score = Math.max(0, this.score - RULES.friendlyFireScorePenalty);
            this.baseMgr.spendPenalty(RULES.friendlyFireCreditPenalty);
            this._pushRadio('ALERTE : civil abattu par tir ami !');
          }
          return;
        }
        if (u.faction === 'ally') {
          if (isPlayerShot) {
            this.friendlyFireKills += 1;
            this.score = Math.max(0, this.score - RULES.friendlyFireScorePenalty);
            this.baseMgr.spendPenalty(RULES.friendlyFireCreditPenalty);
            this._pushRadio('ALERTE : unité alliée touchée ! Cessez le feu !');
          }
          return;
        }
        const st = UNIT_STATS[u.type];
        this.kills += 1;
        this.score += st.score;
        this.baseMgr.addCombatCredit(st.credit);
      },
    };
  }

  _finishGame(victory, reason) {
    this.setPhase(victory ? 'victory' : 'defeat');
    this.dom.endBadge.textContent = victory ? 'MISSION ACCOMPLIE' : 'ÉCHEC DE LA MISSION';
    this.dom.endTitle.textContent = victory ? 'Victoire à Saint-Val' : 'Saint-Val est tombée';
    this.dom.endReason.textContent = reason;
    this.dom.endStats.innerHTML = `
      <div class="stat-card"><span>SCORE FINAL</span><strong>${this.score}</strong></div>
      <div class="stat-card"><span>HOSTILES DÉTRUITS</span><strong>${this.kills}</strong></div>
      <div class="stat-card"><span>CIVILS ÉVACUÉS</span><strong>${this.civiliansEvacuated}</strong></div>
      <div class="stat-card"><span>ZONE SÛRE</span><strong>${Math.round(this.safeZoneIntegrity)}%</strong></div>
      <div class="stat-card"><span>PERTES CIVILES</span><strong>${this.civiliansLost}/${RULES.maxCivilianDeaths}</strong></div>
      <div class="stat-card"><span>TIR AMI (MORTS)</span><strong>${this.friendlyFireKills}</strong></div>
    `;
  }

  _updateControls(dt) {
    let right = 0;
    let fwd = 0;
    if (this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('ArrowLeft')) right -= 1;
    if (this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('ArrowDown')) fwd -= 1;
    if (right !== 0 || fwd !== 0) {
      this.aircraft.panOrbitCameraRelative(right, fwd, dt);
    }

    // Serrer / élargir l'orbite (Q / E)
    if (this.keys.has('KeyQ')) this.aircraft.adjustRadius(-95 * dt);
    if (this.keys.has('KeyE')) this.aircraft.adjustRadius(95 * dt);

    // Monter / descendre (Z/W = monter, S = descendre) — AZERTY et QWERTY compatibles
    if (this.keys.has('KeyW') || this.keys.has('KeyZ')) this.aircraft.adjustAltitude(90 * dt);
    if (this.keys.has('KeyS')) this.aircraft.adjustAltitude(-90 * dt);
  }

  _updateAiming() {
    const ray = this.aircraft.getAimRay(this.ndcX, this.ndcY);
    const hit = raycastWorld(ray.origin, ray.dir, this.layout.buildings, 1400);
    if (hit) {
      this.lastAimPoint = hit.point;
      const spec = WEAPONS[this.activeWeapon];
      this.lastAimSolution = solveBallisticAim(
        this.aircraft.muzzlePos,
        this.aircraft.velocity,
        hit.point,
        spec,
        this.layout.buildings
      );
      const splashMult = this.baseMgr.getModifiers()[this.activeWeapon]?.splashMult || 1.0;
      this.world.updateImpactRing(
        hit.point,
        this.dropMode ? 10 : spec.aoeRadius * splashMult,
        this.dropMode ? 'drop' : 'weapon',
        this.lastAimSolution.obstructed
      );
    } else {
      this.lastAimPoint = null;
      this.lastAimSolution = null;
      this.world.updateImpactRing(null, 0);
    }
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.phase === 'title') {
      // Survol panoramique vivant sur l'écran titre
      this.aircraft.update(dt * 0.55, 0, 0);
      this.world.update(dt);
      this.world.updateImpactRing(null, 0);
      this.renderer.render(this.world.scene, this.camera);
      return;
    }

    if (this.phase !== 'playing') {
      this.renderer.render(this.world.scene, this.camera);
      return;
    }

    // 1. Contrôles & cinématique de l'AC-130
    this._updateControls(dt);
    this.aircraft.update(dt, this.ndcX, this.ndcY);
    this._updateAiming();
    this._updateWeapons(dt);

    // 2. Vagues & spawns
    const countsBefore = this.entities.getCounts();
    const wRes = this.waveDirector.update(dt, countsBefore.hostiles);
    for (const sp of wRes.spawns) this._handleSpawnEvent(sp);
    for (const msg of wRes.radioMessages) this._pushRadio(msg);
    if (wRes.waveCleared) {
      this.baseMgr.addCombatCredit(this.waveDirector.currentWave.bonusCredits);
    }
    if (wRes.victory) {
      this._finishGame(
        true,
        'Les cinq vagues ont été repoussées et la zone sûre de Saint-Val tient bon.'
      );
      return;
    }

    // 3. Projectiles & entités
    this.world.update(dt);
    this.projectileMgr.update(dt, this.entities.getActiveHelicopters(), (wKey, hit) =>
      this._handleProjectileImpact(wKey, hit)
    );
    const allyDamageMult = this.baseMgr.getModifiers().allyDamageMult;
    this.entities.update(dt, allyDamageMult, this._getEntityCallbacks());

    // 4. Autonomie, rappels et crédit de station
    const alert = this.baseMgr.tick(dt, this._isLowAmmo());
    if (alert === 'reminder') {
      this._pushRadio('Rappel PC : carburant entamé. Appuyez sur [B] pour rentrer ravitailler.');
    } else if (alert === 'low_ammo') {
      this._pushRadio('Munitions critiques ! Retour à la base recommandé [B].');
    } else if (alert === 'fuel_empty') {
      this.enterBaseRtb(true);
      return;
    }

    // 5. Conditions de défaite
    if (this.safeZoneIntegrity <= 0) {
      this._finishGame(false, 'La zone sûre de Saint-Val a été submergée.');
      return;
    }
    if (this.civiliansLost >= RULES.maxCivilianDeaths) {
      this._finishGame(false, `Trop de civils ont péri (${this.civiliansLost}/${RULES.maxCivilianDeaths}).`);
      return;
    }
    if (this.friendlyFireKills >= RULES.maxFriendlyFireKills) {
      this._finishGame(false, 'Mission annulée pour tirs amis répétés sur des alliés ou civils.');
      return;
    }

    // 6. Rendu 3D + HUD + Mini-carte
    this.renderer.render(this.world.scene, this.camera);
    const countsAfter = this.entities.getCounts();

    const hudState = {
      phase: this.phase,
      opticsMode: this.world.opticsMode,
      camera: this.camera,
      units: this.entities.units,
      mouseX: this.mouseX,
      mouseY: this.mouseY,
      dropMode: this.dropMode,
      activeWeapon: this.activeWeapon,
      weapons: this.weapons,
      aimSolution: this.lastAimSolution,
      inLull: this.waveDirector.inLull,
      waveNumber: this.waveDirector.waveNumber,
      totalWaves: this.waveDirector.totalWaves,
      counts: countsAfter,
      safeZoneIntegrity: this.safeZoneIntegrity,
      civiliansEvacuated: this.civiliansEvacuated,
      civiliansLost: this.civiliansLost,
      score: this.score,
      zoomLabel: this.aircraft.getZoomLabel(),
      altitude: this.aircraft.altitude,
      radius: this.aircraft.radius,
      fuelRemaining: this.baseMgr.fuelRemaining,
      sortieCredit: this.baseMgr.sortieCredit,
      creditRate: this.baseMgr.getCurrentCreditRate(),
      dropsAvailable: this.dropsAvailable,
      rtbReminderDue: this.baseMgr.rtbReminderDue,
    };

    this.hud.drawCanvasOverlay(dt, hudState);
    this.hud.updateDomHud(hudState, this.dom);
    this.minimap.render(dt, this.aircraft, this.entities.units, this.lastAimPoint);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GameApp();
});
