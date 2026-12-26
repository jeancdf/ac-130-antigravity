// Orchestrateur principal — AC-130 : Veille sur Saint-Val (Édition EO/IR réaliste)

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
import { damageBuilding, generateWorldLayout, raycastWorld } from './terrain.js';
import { computeSplashDamage, solveBallisticAim } from './ballistics.js';
import { BaseManager } from './base.js';
import { WaveDirector } from './waves.js';
import { WorldScene } from './world.js';
import { AircraftController } from './aircraft.js';
import { ProjectileManager } from './projectiles.js';
import { EntityManager } from './entities.js';
import { Minimap } from './minimap.js';
import { euros, HudRenderer } from './hud.js';
import { SoundEngine } from './audio.js';
import { SensorPost } from './post.js';
import { thermalUniforms } from './thermal.js';

const OPTICS_ORDER = ['WHOT', 'BHOT', 'TV'];

class GameApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 12, 3200);
    this.post = new SensorPost(this.renderer);

    this.layout = generateWorldLayout(130084);
    this.world = new WorldScene(this.layout);
    this.aircraft = new AircraftController(this.camera);
    this.projectileMgr = new ProjectileManager(this.world.scene, this.layout.buildings, this.layout.ambientFires);
    this.entities = new EntityManager(this.world.scene, this.layout, this.projectileMgr);
    this.baseMgr = new BaseManager();
    this.waveDirector = new WaveDirector();
    this.hud = new HudRenderer(document.getElementById('hud-canvas'));
    this.audio = new SoundEngine();

    this.minimapWrap = document.getElementById('minimap-wrap');
    this.minimap = new Minimap(document.getElementById('minimap-canvas'), this.layout, (x, z) => {
      if (this.phase === 'playing') {
        this.aircraft.setOrbitTarget(x, z);
        this.aircraft.setLookPoint(x, z);
        this._pushRadio('Nouveau point d’orbite assigné.');
      }
    });

    this._cacheDom();
    this.keys = new Set();
    this.mouseX = window.innerWidth * 0.5;
    this.mouseY = window.innerHeight * 0.5;
    this.ndcX = 0;
    this.ndcY = 0;
    this.isFiring = false;
    this.pointerLocked = false;
    this.burstBloom = 0;
    this.samLock = 0;
    this.missionTime = 0;
    this.radioLines = [];
    this.lastAimPoint = null;
    this.lastAimSolution = null;
    this.lastFrameTime = performance.now();

    this.phase = 'title';
    this.selectedStartOptic = 'WHOT';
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

      waveText: document.getElementById('wave-text'),
      hostilesText: document.getElementById('hostiles-text'),
      evacText: document.getElementById('evac-text'),
      hullText: document.getElementById('hull-text'),
      cashText: document.getElementById('cash-text'),
      fuelText: document.getElementById('fuel-text'),
      opticsText: document.getElementById('optics-text'),
      flightText: document.getElementById('flight-text'),
      flaresText: document.getElementById('flares-text'),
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
      baseCash: document.getElementById('base-cash'),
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
    this.world.resetDestructibleBuildings();
    this.minimap.reset();
    this.aircraft.reset();
    this.setOpticsMode(this.selectedStartOptic || 'WHOT', true);

    this.activeWeapon = 'cannon25';
    this.dropMode = false;
    this.dropsAvailable = RULES.dropsStart;
    this.hullHp = RULES.hullMax;
    this.flares = RULES.flaresStart;
    this.safeZoneIntegrity = SAFE_ZONE.maxIntegrity;
    this.score = 0;
    this.kills = 0;
    this.civiliansEvacuated = 0;
    this.civiliansLost = 0;
    this.friendlyFireKills = 0;
    this.buildingsCollapsed = 0;
    this.missionTime = 0;
    this.burstBloom = 0;
    this.samLock = 0;
    this.radioLines = [];
    this._renderRadioLog();

    this.weapons = {
      cannon25: { ammo: WEAPONS.cannon25.ammoStart, mag: 0, cooldown: 0, heat: 0, overheated: false, overheatTimer: 0, reloading: false, reloadTimer: 0, reloadTotal: 0 },
      cannon40: { ammo: WEAPONS.cannon40.ammoStart, mag: WEAPONS.cannon40.magSize, cooldown: 0, heat: 0, overheated: false, overheatTimer: 0, reloading: false, reloadTimer: 0, reloadTotal: WEAPONS.cannon40.reloadTime },
      cannon105: { ammo: WEAPONS.cannon105.ammoStart, mag: 1, cooldown: 0, heat: 0, overheated: false, overheatTimer: 0, reloading: false, reloadTimer: 0, reloadTotal: WEAPONS.cannon105.reloadTime },
    };

    this.entities.spawnInitialGarrison();
    // Quelques infectés visibles dès l'écran titre pour un flux capteur immédiatement vivant !
    for (let i = 0; i < 12; i++) {
      this.entities.spawnUnit('zombie_slow', 90 + (Math.random() - 0.5) * 90, -15 + (Math.random() - 0.5) * 70);
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.post.resize();
      this.projectileMgr.resize();
      this.hud.resize();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.mouseX = window.innerWidth * 0.5;
        this.mouseY = window.innerHeight * 0.5;
        this.ndcX = 0;
        this.ndcY = 0;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (this.pointerLocked && this.phase === 'playing') {
        this.aircraft.slewLookByPixels(e.movementX, e.movementY);
      } else {
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        this.ndcX = (e.clientX / window.innerWidth) * 2 - 1;
        this.ndcY = -(e.clientY / window.innerHeight) * 2 + 1;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.phase !== 'playing') return;
      this.audio.unlock();
      if (e.button === 2) {
        this.aircraft.cycleZoom(this.baseMgr.upgradeLevels.up_optics);
        return;
      }
      if (e.button !== 0) return;

      if (this.dropMode) {
        this._executeDropAtAim();
        return;
      }
      this.isFiring = true;
      this._tryFireActiveWeapon();
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.isFiring = false;
    });

    window.addEventListener('wheel', (e) => {
      if (this.phase !== 'playing') return;
      e.preventDefault();
      if (e.shiftKey) {
        const idx = WEAPON_ORDER.indexOf(this.activeWeapon);
        const dir = e.deltaY > 0 ? 1 : -1;
        this.selectWeapon(WEAPON_ORDER[(idx + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length]);
      } else {
        this.aircraft.zoomSmooth(e.deltaY > 0 ? 1 : -1, this.baseMgr.upgradeLevels.up_optics);
      }
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.phase === 'playing' && this.dropMode) {
          this.dropMode = false;
          this._pushRadio('Largage annulé.');
        } else if (this.phase === 'playing') {
          document.exitPointerLock?.();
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
      else if (e.code === 'KeyC') {
        this.aircraft.centerOrbitOnLook();
        this._pushRadio('Orbite recentrée sur le point visé.');
      } else if (e.code === 'KeyF') this.fireFlares();
      else if (e.code === 'KeyG') this.toggleDropMode();
      else if (e.code === 'KeyB') this.enterBaseRtb(false);
      else if (e.code === 'KeyM') this._toggleExpandedMap();
      else if (e.code === 'KeyN') this._toggleMute();
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    const bindBtn = (el, fn) => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => { e.stopPropagation(); this.audio.unlock(); fn(); });
    };

    bindBtn(this.dom.weaponSlots.cannon25, () => this.selectWeapon('cannon25'));
    bindBtn(this.dom.weaponSlots.cannon40, () => this.selectWeapon('cannon40'));
    bindBtn(this.dom.weaponSlots.cannon105, () => this.selectWeapon('cannon105'));
    bindBtn(document.getElementById('btn-optics'), () => this.cycleOptics());
    bindBtn(document.getElementById('btn-flares'), () => this.fireFlares());
    bindBtn(this.dom.dropBtn, () => this.toggleDropMode());
    bindBtn(document.getElementById('btn-map'), () => this._toggleExpandedMap());
    bindBtn(this.dom.rtbBtn, () => this.enterBaseRtb(false));
    bindBtn(this.dom.muteBtn, () => this._toggleMute());

    // Choix d'optique sur l'écran titre
    document.querySelectorAll('.opt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.opt-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedStartOptic = btn.dataset.optic;
        this.setOpticsMode(this.selectedStartOptic, true);
      });
    });

    document.getElementById('btn-start').addEventListener('click', () => {
      this.audio.unlock();
      this._resetRunState();
      this.setPhase('playing');
      this._pushRadio('Capteur EO/IR actif. Orbite établie au-dessus de Saint-Val.');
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
      this._pushRadio(`Sortie ${this.baseMgr.sortieNumber} engagée — retour sur zone.`);
    });
    document.getElementById('btn-quick-resupply').addEventListener('click', () => {
      const bought = this.baseMgr.quickResupply(this);
      this._renderBaseScreen(bought.length ? `Achats : ${bought.join(', ')}.` : 'Rien à compléter ou fonds insuffisants.');
    });
  }

  _toggleExpandedMap() {
    const exp = this.minimap.toggleExpanded();
    this.minimapWrap.classList.toggle('expanded', exp);
    if (exp) document.exitPointerLock?.();
  }

  _toggleMute() {
    const muted = this.audio.toggleMute();
    this.dom.muteBtn.textContent = muted ? '[N] MUET' : '[N] SON';
  }

  setPhase(next) {
    this.phase = next;
    this.isFiring = false;
    this.keys.clear();
    if (next !== 'playing') document.exitPointerLock?.();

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
    this.burstBloom = 0;
  }

  cycleOptics() {
    const idx = OPTICS_ORDER.indexOf(this.world.opticsMode);
    this.setOpticsMode(OPTICS_ORDER[(idx + 1) % OPTICS_ORDER.length]);
    this.audio.playOpticsClick();
  }

  setOpticsMode(mode, silent = false) {
    this.world.setOpticsMode(mode);
    this.post.setMode(mode);
    this.projectileMgr.setOpticsMode(mode);
    this.entities.setOpticsMode(mode);
    if (!silent) this._pushRadio(`Capteur : ${mode}.`);
  }

  fireFlares() {
    if (this.flares <= 0) {
      this._pushRadio('Plus de leurres ! Ravitaillez-vous à la base.');
      return;
    }
    this.flares -= 1;
    this.projectileMgr.launchFlareSalvo(this.aircraft.position, this.aircraft.velocity);
    this.audio.playFlares();
    this._pushRadio('Salve de leurres thermiques larguée !');
  }

  toggleDropMode() {
    if (this.dropsAvailable <= 0) {
      this._pushRadio('Aucune section disponible. Ravitaillez à la base.');
      return;
    }
    this.dropMode = !this.dropMode;
    this._pushRadio(this.dropMode ? 'Mode largage : cliquez la zone d’insertion.' : 'Largage annulé.');
  }

  _executeDropAtAim() {
    if (this.dropsAvailable <= 0 || !this.lastAimPoint) return;
    const x = THREE.MathUtils.clamp(this.lastAimPoint.x, -MAP_HALF_SIZE + 20, MAP_HALF_SIZE - 20);
    const z = THREE.MathUtils.clamp(this.lastAimPoint.z, -MAP_HALF_SIZE + 20, MAP_HALF_SIZE - 20);
    const mods = this.baseMgr.getModifiers();
    this.entities.spawnParatrooperSquad(x, z, mods.squadSize, mods.allyHpMult);
    this.dropsAvailable -= 1;
    this.dropMode = false;
    this.audio.playDropFlare();
    this._pushRadio(`Section de ${mods.squadSize} commandos larguée.`);
  }

  _pushRadio(msg) {
    this.radioLines.push({ text: msg });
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
    return this.weapons.cannon25.ammo < 90 && this.weapons.cannon40.ammo < 14 && this.weapons.cannon105.ammo < 4;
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
    if (report.hostilesKilledByAllies > 0) this.entities.removeRandomHostiles(report.hostilesKilledByAllies);
    if (report.safeZoneDamage > 0) this.safeZoneIntegrity = Math.max(10, this.safeZoneIntegrity - report.safeZoneDamage);
    if (report.civiliansEndangered > 0) {
      this.civiliansLost = Math.min(RULES.maxCivilianDeaths - 1, this.civiliansLost + report.civiliansEndangered);
    }

    const prefix = forcedFuel ? 'Carburant vide — retour d’urgence ! ' : '';
    this.lastBaseSummary = report.duringLull
      ? `${prefix}+${euros(earned)} versés. Transit pendant l’accalmie : aucune perte.`
      : `${prefix}+${euros(earned)} versés. Pendant l’absence (${report.durationSec}s) : ${report.hostilesKilledByAllies} hostiles abattus, zone sûre -${report.safeZoneDamage}%, civils perdus +${report.civiliansEndangered}.`;

    this._renderBaseScreen(this.lastBaseSummary);
    this.setPhase('base');
  }

  _renderBaseScreen(msg) {
    const mods = this.baseMgr.getModifiers();
    this.dom.baseTitle.textContent = `Sortie n°${this.baseMgr.sortieNumber} — Base aérienne`;
    this.dom.baseReport.textContent = msg || '';
    this.dom.baseCash.textContent = euros(this.baseMgr.bankedCash);

    this.dom.ammoList.innerHTML = '';
    for (const pack of AMMO_PACKS) {
      const row = document.createElement('div');
      row.className = 'shop-item';
      let st = '';
      if (pack.weaponId) st = `Stock ${this.weapons[pack.weaponId].ammo}/${this.baseMgr.getWeaponMaxAmmo(pack.weaponId)}`;
      else if (pack.type === 'flares') st = `Leurres ${this.flares}/${mods.flaresMax}`;
      else if (pack.type === 'hull') st = `Cellule ${this.hullHp}/${mods.hullMax}`;
      else if (pack.type === 'drop') st = `Sections ${this.dropsAvailable}/${this.baseMgr.getMaxDrops()}`;
      else st = `Zone sûre ${Math.round(this.safeZoneIntegrity)}%`;

      row.innerHTML = `<div><strong>${pack.label}</strong><small>${st} · ${pack.description}</small></div>`;
      const btn = document.createElement('button');
      btn.className = 's-btn amber';
      btn.type = 'button';
      btn.textContent = euros(pack.cost);
      btn.addEventListener('click', () => {
        const res = this.baseMgr.buyAmmoPack(pack.id, this);
        this._renderBaseScreen(res.ok ? `Acheté : ${pack.label}.` : res.reason);
      });
      row.appendChild(btn);
      this.dom.ammoList.appendChild(row);
    }

    this.dom.upgradesList.innerHTML = '';
    for (const up of UPGRADES) {
      const lvl = this.baseMgr.upgradeLevels[up.id] || 0;
      const maxed = lvl >= up.levels.length;
      const tier = maxed ? null : up.levels[lvl];
      const dots = [0, 1, 2].map((i) => `<i class="lvl-dot ${i < lvl ? 'on' : ''}"></i>`).join('');

      const row = document.createElement('div');
      row.className = 'shop-item';
      row.innerHTML = `<div><strong>${up.label}<span class="lvl-dots">${dots}</span></strong><small>${maxed ? 'Niveau maximal.' : tier.desc}</small></div>`;
      const btn = document.createElement('button');
      btn.className = 's-btn';
      btn.type = 'button';
      if (maxed) { btn.textContent = 'MAX'; btn.disabled = true; }
      else {
        btn.textContent = euros(tier.cost);
        btn.addEventListener('click', () => {
          const res = this.baseMgr.buyUpgrade(up.id, this);
          this._renderBaseScreen(res.ok ? `${up.label} niv. ${res.level} !` : res.reason);
        });
      }
      row.appendChild(btn);
      this.dom.upgradesList.appendChild(row);
    }

    const intel = this.waveDirector.getNextWaveIntel();
    this.dom.baseNextTitle.textContent = `Prochaine vague — ${intel.id} : ${intel.title}`;
    this.dom.baseNextBrief.textContent = intel.brief;
  }

  _tryFireActiveWeapon() {
    const wId = this.activeWeapon;
    const spec = WEAPONS[wId];
    const ws = this.weapons[wId];
    const mods = this.baseMgr.getModifiers();
    const wMods = mods[wId];

    if (ws.ammo <= 0 || ws.overheated || ws.reloading || ws.cooldown > 0 || !this.lastAimSolution) return;

    ws.ammo -= 1;
    if (wId === 'cannon25') {
      ws.cooldown = spec.cooldown / wMods.fireRateMult;
      ws.heat = Math.min(1, ws.heat + spec.overheatPerShot * wMods.heatMult);
      if (ws.heat >= 1) { ws.overheated = true; ws.overheatTimer = spec.overheatLockout; }
      this.burstBloom = Math.min(spec.bloomMax, this.burstBloom + spec.bloomPerShot);
    } else if (spec.magSize > 1) {
      ws.mag -= 1;
      ws.cooldown = spec.cooldown;
      if (ws.mag <= 0 && ws.ammo > 0) {
        ws.reloading = true;
        ws.reloadTotal = spec.reloadTime * wMods.reloadMult;
        ws.reloadTimer = ws.reloadTotal;
      }
    } else {
      ws.cooldown = spec.cooldown * wMods.reloadMult;
      if (ws.ammo > 0) {
        ws.reloading = true;
        ws.reloadTotal = spec.reloadTime * wMods.reloadMult;
        ws.reloadTimer = ws.reloadTotal;
      }
    }

    this.projectileMgr.fireCannon(
      wId,
      { x: this.aircraft.muzzlePos.x, y: this.aircraft.muzzlePos.y, z: this.aircraft.muzzlePos.z },
      this.lastAimSolution.dir,
      { x: this.aircraft.velocity.x, y: this.aircraft.velocity.y, z: this.aircraft.velocity.z },
      this.lastAimPoint,
      this.lastAimSolution.tof,
      mods.spreadMult,
      this.burstBloom
    );
    this.aircraft.addRecoil(spec.recoilKick);
    this.audio.playShot(wId);
    if (wId === 'cannon105') this.post.addFlash(0.28);
  }

  _updateWeapons(dt) {
    const mods = this.baseMgr.getModifiers();
    this.burstBloom = Math.max(0, this.burstBloom - 0.014 * dt);

    for (const wId of WEAPON_ORDER) {
      const ws = this.weapons[wId];
      const spec = WEAPONS[wId];
      if (ws.cooldown > 0) ws.cooldown = Math.max(0, ws.cooldown - dt);

      if (wId === 'cannon25') {
        if (ws.overheated) {
          ws.overheatTimer -= dt;
          ws.heat = Math.max(0, ws.overheatTimer / spec.overheatLockout);
          if (ws.overheatTimer <= 0) { ws.overheated = false; ws.heat = 0; }
        } else if (ws.heat > 0) {
          ws.heat = Math.max(0, ws.heat - spec.coolRate * dt);
        }
      }

      if (ws.reloading) {
        ws.reloadTimer -= dt;
        if (ws.reloadTimer <= 0) {
          ws.reloading = false;
          ws.reloadTimer = 0;
          if (spec.magSize > 1) ws.mag = Math.min(spec.magSize, ws.ammo);
        }
      }
      if (spec.magSize > 1 && ws.mag <= 0 && ws.ammo > 0 && !ws.reloading) {
        ws.reloadTotal = spec.reloadTime * mods[wId].reloadMult;
        ws.reloadTimer = ws.reloadTotal;
        ws.reloading = true;
      }
    }

    if (this.isFiring && !this.dropMode && this.phase === 'playing') this._tryFireActiveWeapon();
  }

  _handleSpawnEvent(ev) {
    const anchor = this.layout.spawnPoints[ev.anchor] || this.layout.spawnPoints.rural_west;
    for (let i = 0; i < ev.count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * anchor.spread;
      const x = THREE.MathUtils.clamp(anchor.x + Math.cos(ang) * dist, -MAP_HALF_SIZE + 20, MAP_HALF_SIZE - 20);
      const z = THREE.MathUtils.clamp(anchor.z + Math.sin(ang) * dist, -MAP_HALF_SIZE + 20, MAP_HALF_SIZE - 20);
      this.entities.spawnUnit(ev.type, x, z);
    }
  }

  _handleProjectileImpact(weaponKey, hit) {
    const spec = WEAPONS[weaponKey];
    const mods = this.baseMgr.getModifiers();
    const splashMult = mods[weaponKey]?.splashMult || 1.0;

    const distToAc = this.aircraft.position.distanceTo(new THREE.Vector3(hit.hitPos.x, hit.hitPos.y, hit.hitPos.z));
    this.audio.playImpact(weaponKey, distToAc);
    if (weaponKey === 'cannon105') this.post.addFlash(0.65);
    else if (weaponKey === 'cannon40') this.post.addFlash(0.22);

    this.minimap.addHotspot(hit.hitPos.x, hit.hitPos.z, weaponKey === 'cannon105' ? 1.9 : weaponKey === 'cannon40' ? 1.0 : 0.45);

    // Dégâts destructibles sur les bâtiments !
    if (spec.buildingDamage > 0) {
      for (const b of this.layout.buildings) {
        if (b.destroyed) continue;
        const d = Math.hypot(b.x - hit.hitPos.x, b.z - hit.hitPos.z);
        if (d <= spec.aoeRadius * splashMult + Math.max(b.w, b.d) * 0.4) {
          const collapsed = damageBuilding(b, spec.buildingDamage * (hit.building?.id === b.id ? 1.4 : 0.7));
          if (collapsed) {
            this.buildingsCollapsed += 1;
            this.world.collapseBuildingVisual(b);
            this.projectileMgr.spawnArtilleryImpact({ x: b.x, y: b.baseY + 3, z: b.z }, 'cannon105', 'ground');
          }
        }
      }
    }

    const callbacks = this._getEntityCallbacks();
    let hitAnyEnemy = false;
    let killedAnyEnemy = false;

    for (const u of this.entities.units) {
      if (!u.alive || u.evacuated) continue;
      const d = u.type === 'rebel_heli'
        ? Math.hypot(u.x - hit.hitPos.x, u.y - hit.hitPos.y, u.z - hit.hitPos.z)
        : Math.hypot(u.x - hit.hitPos.x, u.z - hit.hitPos.z);
      const dmg = computeSplashDamage(d, spec, u.armorType, splashMult);
      if (dmg > 0) {
        const isEnemy = u.faction === 'zombie' || u.faction === 'rebel';
        const killed = this.entities.damageUnit(u, dmg, true, callbacks);
        if (isEnemy) {
          hitAnyEnemy = true;
          if (killed) killedAnyEnemy = true;
        }
      }
    }

    if (hitAnyEnemy) {
      this.hud.triggerHitmarker(killedAnyEnemy);
      this.audio.playHitmarker(killedAnyEnemy);
    }
  }

  _getEntityCallbacks() {
    return {
      onHotspot: (x, z, i) => this.minimap.addHotspot(x, z, i),
      onCivilianEvacuated: () => {
        this.civiliansEvacuated += 1;
        this.score += 120;
        this.baseMgr.addCombatCash(UNIT_STATS.civilian.cash);
        this.hud.triggerCash(UNIT_STATS.civilian.cash);
      },
      onSafeZoneDamage: (dmg) => {
        this.safeZoneIntegrity = Math.max(0, this.safeZoneIntegrity - dmg);
      },
      onFriendlyFireHit: () => {
        this.hud.triggerFriendlyFireFlash();
        this.audio.playFriendlyFireWarning();
      },
      onSamLockState: (lock) => {
        if (lock > 0.15 && this.samLock <= 0.15) this.audio.playSamWarning(false);
        this.samLock = lock;
      },
      onSamLaunched: () => {
        this.audio.playSamWarning(true);
        this._pushRadio('ALERTE : DÉPART MISSILE SAM ! Lâchez les leurres [F] !');
      },
      onUnitKilled: (u, isPlayerShot) => {
        if (u.faction === 'civilian') {
          this.civiliansLost += 1;
          if (isPlayerShot) {
            this.friendlyFireKills += 1;
            this.score = Math.max(0, this.score - RULES.friendlyFireScorePenalty);
            this.baseMgr.spendPenalty(RULES.friendlyFireCashPenalty);
            this._pushRadio('TIR AMI : civil abattu !');
          }
          return;
        }
        if (u.faction === 'ally') {
          if (isPlayerShot) {
            this.friendlyFireKills += 1;
            this.score = Math.max(0, this.score - RULES.friendlyFireScorePenalty);
            this.baseMgr.spendPenalty(RULES.friendlyFireCashPenalty);
            this._pushRadio('TIR AMI : soldat allié touché !');
          }
          return;
        }
        const st = UNIT_STATS[u.type];
        this.kills += 1;
        this.score += st.score;
        this.baseMgr.addCombatCash(st.cash);
        if (isPlayerShot) this.hud.triggerCash(st.cash);
      },
    };
  }

  _finishGame(victory, reason) {
    this.setPhase(victory ? 'victory' : 'defeat');
    this.dom.endBadge.textContent = victory ? 'MISSION ACCOMPLIE' : 'ÉCHEC DE MISSION';
    this.dom.endTitle.textContent = victory ? 'Saint-Val tient bon' : 'Perte de la mission';
    this.dom.endReason.textContent = reason;
    this.dom.endStats.innerHTML = `
      <div class="stat-card"><span>SCORE</span><strong>${this.score}</strong></div>
      <div class="stat-card"><span>HOSTILES ABATTUS</span><strong>${this.kills}</strong></div>
      <div class="stat-card"><span>CIVILS ÉVACUÉS</span><strong>${this.civiliansEvacuated}</strong></div>
      <div class="stat-card"><span>CELLULE AC-130</span><strong>${this.hullHp}/${this.baseMgr.getModifiers().hullMax}</strong></div>
      <div class="stat-card"><span>BÂTIMENTS DÉTRUITS</span><strong>${this.buildingsCollapsed}</strong></div>
      <div class="stat-card"><span>TRÉSORERIE</span><strong>${euros(this.baseMgr.bankedCash + this.baseMgr.sortieCash)}</strong></div>
    `;
  }

  _updateControls(dt) {
    let right = 0; let fwd = 0;
    if (this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('ArrowLeft')) right -= 1;
    if (this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('ArrowDown')) fwd -= 1;
    if (right || fwd) this.aircraft.panOrbitCameraRelative(right, fwd, dt);

    if (this.keys.has('KeyQ') || this.keys.has('KeyA')) this.aircraft.adjustRadius(-140 * dt);
    if (this.keys.has('KeyE')) this.aircraft.adjustRadius(140 * dt);
    if (this.keys.has('KeyW') || this.keys.has('KeyZ')) this.aircraft.adjustAltitude(120 * dt);
    if (this.keys.has('KeyS')) this.aircraft.adjustAltitude(-120 * dt);
  }

  _updateAiming() {
    const aimNdcX = this.pointerLocked ? 0 : this.ndcX;
    const aimNdcY = this.pointerLocked ? 0 : this.ndcY;
    const ray = this.aircraft.getAimRay(aimNdcX, aimNdcY);
    const hit = raycastWorld(ray.origin, ray.dir, this.layout.buildings, 2200);
    if (hit) {
      this.lastAimPoint = hit.point;
      const spec = WEAPONS[this.activeWeapon];
      this.lastAimSolution = solveBallisticAim(this.aircraft.muzzlePos, this.aircraft.velocity, hit.point, spec, this.layout.buildings);
      const splashMult = this.baseMgr.getModifiers()[this.activeWeapon]?.splashMult || 1.0;
      this.world.updateImpactRing(
        hit.point,
        this.dropMode ? 11 : spec.aoeRadius * splashMult,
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
    thermalUniforms.uClock.value += dt;

    if (this.phase === 'title') {
      this.aircraft.update(dt * 0.7, 0, 0, true);
      this.world.updateShadowFocus(this.aircraft.lookPoint.x, this.aircraft.lookPoint.z);
      this.projectileMgr.update(dt, this.aircraft, [], {});
      this.world.updateImpactRing(null, 0);
      this.post.render(this.world.scene, this.camera, dt);
      return;
    }

    if (this.phase !== 'playing') {
      this.post.render(this.world.scene, this.camera, dt);
      return;
    }

    this.missionTime += dt;
    this._updateControls(dt);
    this.aircraft.update(dt, this.ndcX, this.ndcY, this.pointerLocked);
    this.world.updateShadowFocus(this.aircraft.lookPoint.x, this.aircraft.lookPoint.z);
    this._updateAiming();
    this._updateWeapons(dt);

    const countsBefore = this.entities.getCounts();
    const wRes = this.waveDirector.update(dt, countsBefore.hostiles);
    for (const sp of wRes.spawns) this._handleSpawnEvent(sp);
    for (const msg of wRes.radioMessages) this._pushRadio(msg);
    if (wRes.waveCleared) this.baseMgr.addCombatCash(this.waveDirector.currentWave.bonusCash);
    if (wRes.victory) {
      this._finishGame(true, 'Les cinq vagues sont contenues et Saint-Val est sauvée.');
      return;
    }

    const mods = this.baseMgr.getModifiers();
    this.projectileMgr.update(dt, this.aircraft, this.entities.getActiveHelicopters(), {
      flareWindow: mods.flareWindow,
      onImpact: (wKey, hit) => this._handleProjectileImpact(wKey, hit),
      onSamDistracted: () => this._pushRadio('Missile SAM dévié par les leurres !'),
      onSamHitAircraft: () => {
        this.hullHp -= 1;
        this.aircraft.addRecoil(2.5);
        this.post.addFlash(1.1);
        this.audio.playImpact('cannon105', 50);
        this._pushRadio(`IMPACT MISSILE SUR LA CELLULE ! (${this.hullHp}/${mods.hullMax})`);
      },
    });
    this.entities.update(dt, mods.allyDamageMult, this._getEntityCallbacks());

    const alert = this.baseMgr.tick(dt, this._isLowAmmo());
    if (alert === 'reminder') this._pushRadio('PC : autonomie entamée. Retour base disponible [B].');
    else if (alert === 'low_ammo') this._pushRadio('Munitions critiques ! Retour base [B] conseillé.');
    else if (alert === 'fuel_empty') { this.enterBaseRtb(true); return; }

    if (this.hullHp <= 0) { this._finishGame(false, 'L’AC-130 a été abattu par un missile sol-air.'); return; }
    if (this.safeZoneIntegrity <= 0) { this._finishGame(false, 'La zone sûre de Saint-Val a été submergée.'); return; }
    if (this.civiliansLost >= RULES.maxCivilianDeaths) { this._finishGame(false, `Trop de civils perdus (${this.civiliansLost}/${RULES.maxCivilianDeaths}).`); return; }
    if (this.friendlyFireKills >= RULES.maxFriendlyFireKills) { this._finishGame(false, 'Mission annulée : tirs amis répétés.'); return; }

    this.post.render(this.world.scene, this.camera, dt);
    const countsAfter = this.entities.getCounts();

    const hudState = {
      phase: this.phase,
      opticsMode: this.world.opticsMode,
      camera: this.camera,
      units: this.entities.units,
      flyingProjectiles: this.projectileMgr.projectiles,
      samMissiles: this.projectileMgr.samMissiles,
      samLock: this.samLock,
      aimScreenX: this.pointerLocked ? window.innerWidth * 0.5 : this.mouseX,
      aimScreenY: this.pointerLocked ? window.innerHeight * 0.5 : this.mouseY,
      aimPoint: this.lastAimPoint,
      aimSolution: this.lastAimSolution,
      sensorHeadingDeg: this.aircraft.getSensorHeadingDeg(),
      missionTime: this.missionTime,
      dropMode: this.dropMode,
      activeWeapon: this.activeWeapon,
      weapons: this.weapons,
      inLull: this.waveDirector.inLull,
      waveNumber: this.waveDirector.waveNumber,
      totalWaves: this.waveDirector.totalWaves,
      counts: countsAfter,
      safeZoneIntegrity: this.safeZoneIntegrity,
      civiliansEvacuated: this.civiliansEvacuated,
      civiliansLost: this.civiliansLost,
      hullHp: this.hullHp,
      hullMax: mods.hullMax,
      flares: this.flares,
      zoomLabel: this.aircraft.getZoomLabel(),
      altitude: this.aircraft.altitude,
      radius: this.aircraft.radius,
      fuelRemaining: this.baseMgr.fuelRemaining,
      bankedCash: this.baseMgr.bankedCash,
      sortieCash: this.baseMgr.sortieCash,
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
