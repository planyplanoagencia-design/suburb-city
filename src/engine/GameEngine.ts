import * as THREE from 'three';
import { ARMOR, PLANE_FROM, PLANE_TO, THROWABLE_ORDER, THROWABLES, WEAPONS } from '../config/constants';
import { RIVAL_COLOR } from '../config/constants';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, DifficultyConfig } from '../config/difficulty';
import { LootItem, MatchSettings, PlayerInventory, PlayerVitals, RemotePlayerState, ThrowableType, WeaponDef, WeaponId } from '../types/game';
import { AvatarRig, buildAvatar, createFakeShadow, createNameTagSprite, disposeAvatarCaches } from './AvatarBuilder';
import { BotEntity, armorMesh, BotFireEvent, BotManager, RemoteTarget } from './BotManager';
import { CombatFX } from './CombatFX';
import { GlooWallSystem } from './GlooWallSystem';
import { blockedBy, groundAt, lineBlocked, rayWorld } from './groundSafety';
import { ImpactFX } from './ImpactFX';
import { LootSystem } from './LootSystem';
import { disposeTree, mergeStatic } from './mergeStatic';
import { MissionSafeZone } from './MissionSafeZone';
import { PlayerController, zipYaw } from './PlayerController';
import { getSkyGradientTexture } from './ProceduralTextures';
import { soundFX } from './SoundFX';
import { buildSuburbMap, MapBuildResult } from './SuburbMapBuilder';
import { RIVAL_OWNER, ThrowEvent, ThrowableSystem } from './ThrowableSystem';
import { DrivableVehicle, VehicleSystem, WRECK_SECS } from './VehicleSystem';
import { Rocket, RocketSystem } from './RocketSystem';
import { Stance, WeaponHandling } from './WeaponHandling';
import { MatchMessage, MultiplayerClient } from '../net/MultiplayerClient';
import { CombatHud } from '../ui/CombatHud';
import { HudUI } from '../ui/HudUI';
import { MinimapUI } from '../ui/MinimapUI';
import { RivalRide } from './RivalRide';
import type { Zombies } from './Zombies';
import { Crowd, DropView, rivalDrops } from '../ui/DropView';
import type { Practice } from '../ui/Practice';
import { ReturnUI } from '../ui/ReturnUI';
import { TeamHud } from '../ui/TeamHud';
import { RESCUED_HP, Rescue, closeEnough } from './Rescue';
import { TouchControls } from '../ui/TouchControls';

/** Tramo del vuelo en que se puede saltar: del callejón Chambers a la zona A, la de tu equipo */
const PLANE_FIRST = 0.05;
const PLANE_LAST = 0.46;

export class GameEngine {
  private readonly canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private skyDome: THREE.Mesh;
  private fakeShadow: THREE.Mesh;
  private mapData: MapBuildResult;
  private lootSystem = new LootSystem();
  private missionZone = new MissionSafeZone();
  private glooSystem = new GlooWallSystem();
  private botManager = new BotManager();
  private vehicleSystem = new VehicleSystem();
  private rockets = new RocketSystem();
  private throwWait = 0;
  private weaponHandling = new WeaponHandling();
  /** Pisadas: lo recorrido desde la última, por personaje */
  private readonly strides = new WeakMap<object, { x: number; z: number; d: number }>();
  private throwables = new ThrowableSystem();
  private impactFX = new ImpactFX();
  private combatFX = new CombatFX();
  private combatHud = new CombatHud((k) => this.pickThrowable(k));
  private difficulty: DifficultyConfig = DIFFICULTIES[DEFAULT_DIFFICULTY];
  /** Segundos que faltan de recarga; 0 = no está recargando */
  private reloadLeft = 0;
  private zoomLevel = 0;
  private aimProbe = 0;
  private readonly vGun = new THREE.Vector3();
  private readonly vBody = new THREE.Vector3();
  private aimDistance: number | null = null;
  private dizzyTimer = 0;
  private controls: TouchControls;
  private minimap = new MinimapUI();
  private returnUI = new ReturnUI();
  private readonly dropView = new DropView();
  private crowds: Crowd[] | null = null;
  private dropSeed = -1;
  private readonly rivalRide = new RivalRide(this.botManager, this.vehicleSystem, (i, on) => {
    const v = this.vehicleSystem.get(i);
    if (this.shared && v) this.net.sendMatch({ type: 'veh', i, x: v.pos.x, y: v.pos.y, z: v.pos.z, r: v.rotY, on, rv: 1 });
  });
  private practice: Practice | null = null;
  /** Los Hacheros se descargan aparte, mientras vas en el avión */
  private zombies: Zombies | null = null;
  private readonly prey = { pos: new THREE.Vector3(), vx: 0, vz: 0, safe: true, driving: 0 };
  private zombieSendIn = 0;
  private zombieTold = false;
  private readonly zombieBox = document.getElementById('set-zombies') as HTMLInputElement;
  private readonly settingsEl = document.getElementById('settings-modal')!;
  private rescue = new Rescue();
  private teamHud = new TeamHud((k) => this.net.sendMatch({ type: 'call', k }), () => this.giveUp());
  private wasSliding = false;
  private readonly isSmokeBetweenBound = (a: THREE.Vector3, b: THREE.Vector3) => this.throwables.isSmokeBetween(a, b);
  private readonly stance: Stance = {
    aiming: false,
    crouching: false,
    prone: false,
    moving: false,
    sprinting: false,
    airborne: false,
  };

  // Avión de salto estilo Free Fire
  private planeGroup: THREE.Group;
  private planePropL: THREE.Mesh;
  private planePropR: THREE.Mesh;
  private planeProgress = 0;
  private planeActive = false;
  private readonly planeStart = new THREE.Vector3(PLANE_FROM[0], 38, PLANE_FROM[1]);
  private readonly planeEnd = new THREE.Vector3(PLANE_TO[0], 38, PLANE_TO[1]);
  private readonly planePos = new THREE.Vector3();

  private localRig: AvatarRig | null = null;
  private controller: PlayerController | null = null;
  private remoteRigs = new Map<string, AvatarRig>();

  private settings: MatchSettings | null = null;
  private running = false;
  private matchEnded = false;
  private rafId = 0;
  private lastTime = 0;
  private fpsSmoothed = 60;
  private fireCooldown = 0;
  private basePixelRatio = 1;
  private resScale = 1;
  private slowTime = 0;
  /** El panel y el minimapa no necesitan 60 cambios por segundo */
  private hudElapsed = 1;
  private wasAirDropping = true;
  private landingGraceTimer = 0;
  /** Partida compartida con otros celulares; el "host" es quien mueve a los bots */
  private shared = false;
  private isHost = false;
  private botSendTimer = 0;
  private vehSendTimer = 0;
  private remoteShooting = new Map<string, number>();
  /** Láseres del francotirador rival que manda el host: [desde, hasta, a punto de disparar] */
  private netLasers: number[][] = [];
  private netLasersUntil = 0;
  private kills = 0;
  private headshots = 0;
  private damageDealt = 0;
  private glooUsedCount = 0;
  private wasOutside = false;
  private droveVehicleInMatch = false;
  private readonly rideSeat = { pos: new THREE.Vector3(), rot: 0 };
  private matchStartTime = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private emptyTimer = 0;

  private raycaster = new THREE.Raycaster();
  private readonly vProj = new THREE.Vector3();
  private readonly vFrom = new THREE.Vector3();
  private readonly vTo = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vStart = new THREE.Vector3();
  private readonly vEnd = new THREE.Vector3();
  private readonly vMuzzle = new THREE.Vector3();
  private readonly vTmp = new THREE.Vector3();
  private readonly vLastEnd = new THREE.Vector3();
  private readonly vShotDir = new THREE.Vector3();
  private readonly vThrowOrigin = new THREE.Vector3();
  private readonly vBurstPos = new THREE.Vector3();
  private readonly vRocket = new THREE.Vector3();
  private readonly vNdc = new THREE.Vector2();

  private vitals: PlayerVitals = this.freshVitals();
  private inv: PlayerInventory = this.freshInventory();

  private freshVitals(): PlayerVitals {
    return { hp: 100, maxHp: 100, shield: ARMOR[1].max, maxShield: ARMOR[1].max, armorLevel: 1, helmetLevel: 0 };
  }

  private freshInventory(): PlayerInventory {
    return {
      slots: [{ def: WEAPONS.m4_suburbio, magAmmo: WEAPONS.m4_suburbio.magSize }, null, { def: WEAPONS.cuchillo, magAmmo: 1 }],
      activeSlot: 0,
      reserveAmmo: 120,
      medkits: 2,
      glooWalls: 2,
      bagLevel: 1,
      maxAmmoCapacity: 140,
      throwables: { granada: 2, cegadora: 1, humo: 2, globo: 2, pintura: 1 },
      activeThrowable: 'granada',
    };
  }

  constructor(
    private readonly hud: HudUI,
    private readonly net: MultiplayerClient,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#9bc4df');
    this.scene.fog = new THREE.Fog(0x9bc4df, 36, 125);

    // Domo de cielo tropical continuo: sigue a la cámara para evitar recortes del far-plane
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(280, 28, 18),
      new THREE.MeshBasicMaterial({
        map: getSkyGradientTexture(),
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 340);

    // Iluminación diurna costera natural de 3 puntos (sin caras negras en contraluz ni shadow maps pesados)
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x736657, 1.18);
    this.scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.38);
    keyLight.position.set(18, 28, 14);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x9ec5e8, 0.72);
    rimLight.position.set(-16, 14, -18);
    this.scene.add(rimLight);

    // Sombra falsa radial bajo el jugador (cero shadow maps)
    this.fakeShadow = createFakeShadow();
    this.fakeShadow.visible = false;
    this.scene.add(this.fakeShadow);

    // Mapa estructurado de Guayaquil (5 zonas)
    this.mapData = buildSuburbMap();
    mergeStatic(this.mapData.group, [this.mapData.waterMesh]);
    this.scene.add(this.mapData.group);
    this.scene.add(this.lootSystem.group);
    this.scene.add(this.missionZone.group);
    this.scene.add(this.glooSystem.group);
    this.scene.add(this.botManager.group);
    this.scene.add(this.vehicleSystem.group, this.rockets.group);
    this.scene.add(this.throwables.group);
    this.scene.add(this.impactFX.group);
    this.scene.add(this.combatFX.group);
    this.botManager.onBotKill = (killer, victim) => this.hud.pushKillFeed(killer.name, victim.name, killer.weaponName, false);
    this.minimap.setMapData(this.mapData.buildingsForMinimap, this.mapData.pois, this.mapData.minimapBase);

    // Construir avión táctico de despliegue
    const builtPlane = this.buildPlaneMesh();
    this.planeGroup = builtPlane.group;
    this.planePropL = builtPlane.propL;
    this.planePropR = builtPlane.propR;
    this.planeGroup.visible = false;
    this.scene.add(this.planeGroup);

    this.controls = new TouchControls(this.canvas);
    soundFX.blocked = (p) => lineBlocked(this.camera.position, p, this.mapData.colliders);
    soundFX.warm();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  public selectWeaponSlot(slot: 0 | 1 | 2): void {
    if (!this.inv.slots[slot] || slot === this.inv.activeSlot) return;
    this.inv.activeSlot = slot;
    const def = this.inv.slots[slot]!.def;
    this.equip();
    this.fireCooldown = Math.max(this.fireCooldown, 0.3); // sacar el arma toma un instante
    soundFX.reload(true);
    this.hud.showToast(`Equipado: ${def.name}`, 1.3);
  }

  /** Pone en mano el arma del espacio activo y ajusta mira, retroceso y pantalla */
  private equip(): void {
    const def = this.getActiveWeaponSlot().def;
    this.reloadLeft = 0;
    this.zoomLevel = 0;
    this.weaponHandling.setWeapon(def);
    this.localRig?.weaponModel?.setWeapon(def.id);
    this.localRig?.weaponModel?.startSwap();
    this.controls.setZoomLevels(def.scopeFovs?.length ?? 0);
    this.combatHud.setWeapon(def);
    if (this.controller) this.controller.lightness = def.category === 'ME' ? 1.1 : 1;
  }

  public triggerPlaneJump(): void {
    if (!this.controller || !this.controller.isInPlane) return;
    this.controller.jumpFromPlane(this.planePos);
    soundFX.playPlaneJump();
    this.hud.showToast('¡SALTANDO SOBRE GUAYAQUIL! Dirige tu caída libre', 2.4);
  }

  public startMatch(settings: MatchSettings): void {
    this.settings = settings;
    this.applyQuality(settings.quality);

    if (this.localRig) {
      this.scene.remove(this.localRig.root);
      disposeTree(this.localRig.root);
    }
    if (!this.fakeShadow.parent) {
      this.fakeShadow = createFakeShadow();
      this.fakeShadow.visible = false;
      this.scene.add(this.fakeShadow);
    }

    this.glooSystem.clear(this.mapData.colliders);
    this.myColor = settings.appearance.color;
    this.localRig = buildAvatar(settings.appearance);
    this.scene.add(this.localRig.root);
    this.controller = new PlayerController(this.localRig);
    this.controller.ziplines = this.mapData.ziplines;
    this.returnUI.reset();
    this.rescue.reset();

    this.vitals = this.freshVitals();
    this.inv = this.freshInventory();
    this.difficulty = DIFFICULTIES[settings.difficulty ?? DEFAULT_DIFFICULTY];
    this.botManager.setDifficulty(this.difficulty);
    this.equip();
    this.throwables.reset();
    this.impactFX.reset();
    this.combatFX.reset();
    this.combatHud.reset();
    this.wasSliding = false;

    this.emptyTimer = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.glooUsedCount = 0;
    this.droveVehicleInMatch = false;
    this.matchStartTime = performance.now();
    this.fpsAccum = 0;
    this.fpsSamples = 0;
    this.matchEnded = false;
    this.wasAirDropping = true;

    this.out = false;
    this.unshare(); // se vuelve a compartir cuando el servidor confirme la sala
    this.lootSystem.spawnAll(this.mapData.lootSpawns);
    this.missionZone.reset(this.mapData.missionSpots);
    this.botManager.spawnBots(this.mapData.botSpawns, settings.mode);
    this.dropSeed = -1;
    this.dropRivals(Math.floor(Math.random() * 1e6));
    this.vehicleSystem.spawnAll(this.mapData.vehicleSpawns);
    this.rivalRide.reset();
    this.rockets.clear();
    this.zombies?.clear();

    // Iniciar vuelo del avión táctico sobre Guayaquil
    this.planeProgress = PLANE_FIRST;
    this.planeActive = true;
    this.planePos.lerpVectors(this.planeStart, this.planeEnd, this.planeProgress);
    this.planeGroup.position.copy(this.planePos);
    this.planeGroup.lookAt(this.planeEnd);
    this.planeGroup.visible = true;
    this.controller.startInPlane(this.planePos);

    this.net.joinRoom(settings.roomCode, settings.mode, settings.appearance, settings.difficulty);
    this.controls.setEnabled(true);
    this.hud.show();
    this.hud.showToast(`Avión sobre el callejón Chambers • Mira los carteles: dicen dónde caen los rivales`, 3.4);

    this.running = true;
    this.lastTime = performance.now();
    cancelAnimationFrame(this.rafId);
    this.loop();
  }

  public get isRunning(): boolean {
    return this.running;
  }

  public stopMatch(): void {
    this.running = false;
    this.practice?.close();
    this.zombies?.clear();
    this.crowds = this.dropView.update(false, [], this.camera);
    this.returnUI.reset();
    this.teamHud.clear();
    cancelAnimationFrame(this.rafId);
    this.controls.setEnabled(false);
    this.net.leaveRoom();
    this.hud.hide();
    // Liberar caché de texturas de avatares y sombra falsa al salir de la partida
    if (this.localRig) {
      this.scene.remove(this.localRig.root);
      disposeTree(this.localRig.root);
      this.localRig = null;
    }
    this.botManager.clear();
    if (this.fakeShadow.parent) {
      this.scene.remove(this.fakeShadow);
      disposeTree(this.fakeShadow);
    }
    this.weaponHandling.reset();
    this.throwables.reset();
    this.impactFX.reset();
    this.combatFX.reset();
    this.combatHud.reset();
    disposeAvatarCaches();
  }

  public dispose(): void {
    this.stopMatch();
    this.throwables.dispose();
    this.impactFX.dispose();
    this.combatFX.dispose();
  }

  /** Sin servidor en tiempo real, la partida sigue completa en este celular. */
  public onMatchLost(): void {
    // Contra amigos no se puede seguir solo: la sala te da por fuera
    if (this.running && this.net.versus && !this.matchEnded) {
      this.net.leaveRoom();
      this.endMatch(false, 'SE CORTÓ LA SEÑAL');
    }
    this.unshare();
  }

  private unshare(): void {
    this.shared = false;
    this.isHost = false;
    this.botManager.onSharedDamage = null;
    this.missionZone.onTargetDone = null;
    this.hud.teamScore = null;
    this.vehicleSystem.releaseAll();
  }

  public onMatchMessage(msg: MatchMessage): void {
    if (!this.running) return;
    switch (msg.type) {
      case 'match': {
        if (this.matchEnded) return; // otro empezó una nueva; este jugador entra al pulsar jugar
        this.shared = true;
        this.useRoomDifficulty(msg.difficulty);
        msg.hp.forEach((hp: number, i: number) => this.botManager.setHp(i, hp));
        this.missionZone.syncZone(msg.elapsed, msg.seed ?? 0);
        this.botManager.clock = msg.elapsed;
        this.dropRivals(msg.seed ?? 0);
        const targets = this.missionZone.getTargets();
        for (const i of msg.objectives) if (targets[i]) this.missionZone.markTargetCompleted(targets[i].id, true);
        this.missionZone.onTargetDone = (i) => this.net.sendMatch({ type: 'objective', i });
        this.hud.teamScore = msg.score;
        if (this.net.versus) {
          this.returnUI.left = 1;
          this.practice?.close();
          this.showVersus();
          const militar = this.settings!.appearance.outfit === 'militar';
          this.hud.showToast(`Eres ${militar ? 'MILITAR' : 'MALANDRO'} • Saquen a todos los ${militar ? 'malandros' : 'militares'}`, 4);
        }
        for (const i of msg.loot) this.lootSystem.removeShared(i);
        msg.vehicles.forEach((v: any, i: number) => {
          if (v) this.vehicleSystem.setRemote(i, v.x, v.y, v.z, v.r, v.by === this.net.getLocalId() ? '' : v.by, v.co, Boolean(v.bk));
        });
        msg.wrecks?.forEach((s: number, i: number) => this.vehicleSystem.setWreck(i, s));
        for (const w of msg.walls) this.addSharedWall(w);
        this.setHost(msg.host);
        break;
      }
      case 'host':
        if (this.shared) this.setHost(msg.id);
        break;
      case 'bots':
        if (this.shared && !this.isHost) {
          this.botManager.applySnapshot(msg.b);
          this.netLasers = msg.l ?? [];
          this.netLasersUntil = performance.now() + 250;
        }
        break;
      case 'bot_shot':
        if (!this.shared) return;
        this.vFrom.fromArray(msg.f);
        this.showBotShot(this.vFrom, this.vTo.fromArray(msg.t), this.botManager.getBot(msg.i)?.weaponId ?? 'm4_suburbio');
        if (msg.hit && msg.to === this.net.getLocalId() && this.canBeHurt()) this.applyDamageToPlayer(msg.d ?? 7, this.vFrom, msg.h);
        break;
      case 'throw': {
        if (!this.shared || !(msg.k in THROWABLES)) return;
        const kind = msg.k as ThrowableType;
        this.vFrom.fromArray(msg.p);
        // Bomba rival: cada celular revisa si alcanza a su jugador. Bomba de un compañero: solo se ve.
        if (msg.bot) this.throwables.throwAt(kind, this.vFrom, this.vTo.fromArray(msg.t), RIVAL_OWNER);
        else this.throwables.throwItem(kind, this.vFrom, msg.yaw, msg.pitch, msg.id, true);
        break;
      }
      case 'shot': {
        const w = WEAPONS[msg.w as keyof typeof WEAPONS];
        if (!w) return;
        this.vFrom.fromArray(msg.f);
        this.vTo.fromArray(msg.t);
        if (w.category === 'ME') {
          soundFX.shot(w.id, this.vFrom);
          this.remoteShooting.set(msg.id, performance.now() + 250);
          break;
        }
        if (w.id === 'rompelatas') this.rockets.launch(this.vFrom, this.vTo, w.range, false, this.mapData.colliders);
        else this.combatFX.tracer(this.vFrom, this.vTo, w.id, this.foeId(msg.id));
        this.combatFX.flash(this.vFrom, w.id);
        soundFX.shot(w.id, this.vFrom);
        if (this.isHost) this.botManager.incoming(this.vFrom, this.vTo, w.category === 'SR' ? 70 : 45);
        this.remoteShooting.set(msg.id, performance.now() + 250);
        break;
      }
      case 'bot_hp': {
        if (!this.shared) return;
        this.hud.teamScore = msg.score;
        const bot = this.botManager.getBot(msg.i);
        if (!bot || !this.botManager.setHp(msg.i, msg.hp)) return;
        const mine = msg.by === this.net.getLocalId();
        const weapon = WEAPONS[msg.w as WeaponId]?.name ?? THROWABLES[msg.w as ThrowableType]?.name ?? '';
        if (msg.by) this.onBotDown(bot, msg.head, weapon, mine ? this.settings!.appearance.name : msg.name, mine);
        break;
      }
      case 'objective': {
        if (!this.shared) return;
        this.hud.teamScore = msg.score;
        const target = this.missionZone.getTargets()[msg.i];
        if (!target || msg.by === this.net.getLocalId()) return;
        if (this.missionZone.markTargetCompleted(target.id, true)) {
          soundFX.playLoot();
          this.hud.showToast(`${msg.name} completó ${target.label} • +25 para el equipo`, 2.4);
        }
        break;
      }
      case 'gloo':
        if (this.shared) this.addSharedWall(msg as any);
        break;
      case 'gloo_hit':
        if (this.shared) this.glooSystem.setHp(msg.id, msg.hp, this.mapData.colliders);
        break;
      case 'loot':
        if (this.shared) this.lootSystem.removeShared(msg.i);
        break;
      case 'veh':
        if (this.shared) {
          this.vehicleSystem.setRemote(msg.i, msg.x, msg.y, msg.z, msg.r, msg.by, msg.co, Boolean(msg.bk));
          this.syncSeats(msg.i);
        }
        break;
      case 'call': {
        const rp = this.net.getRemotePlayers().get(msg.id);
        if (rp && this.teamHud.called(msg.id, msg.k)) soundFX.playLoot();
        break;
      }
      case 'wreck':
        if (this.shared) this.wreckVehicle(msg.i, msg.by === this.net.getLocalId());
        break;
      case 'zomb':
        if (this.shared && this.zombieBox.checked) this.zombies?.setRemote(msg.id, msg.z);
        break;
      case 'zhit':
        if (this.shared && msg.to === this.net.getLocalId()) this.zombies?.damageSlot(msg.i, msg.d);
        break;
      case 'vs_hit':
        // La cabeza llega doblada: el casco propio decide cuánto queda
        if (this.canBeHurt()) this.applyDamageToPlayer(msg.head ? msg.dmg / 2 : msg.dmg, this.vFrom.fromArray(msg.f), msg.head);
        break;
      case 'vs_down': {
        this.showVersus(msg.kills);
        const mine = msg.by === this.net.getLocalId();
        const weapon = WEAPONS[msg.w as WeaponId]?.name ?? THROWABLES[msg.w as ThrowableType]?.name ?? 'Golpe Aéreo';
        this.hud.pushKillFeed(msg.byName || 'El barrio', msg.name, msg.by ? weapon : 'fuera de zona', msg.head);
        const at = this.remoteRigs.get(msg.id)?.root.position;
        if (mine && at) this.countKill(msg.name, msg.head, at);
        break;
      }
      case 'vs_end': {
        const side = this.settings!.appearance.outfit;
        this.showVersus(msg.kills);
        this.endMatch(msg.win === side, msg.win ? `¡GANARON LOS ${msg.win === 'militar' ? 'MILITARES' : 'MALANDROS'}!` : 'NADIE QUEDÓ EN PIE');
        break;
      }
      case 'veh_taken':
        if (this.shared && this.vehicleSystem.indexOfActive() === msg.i) {
          this.leaveVehicle();
          this.hud.showToast('Otro jugador ya iba manejando', 1.8);
        }
        break;
    }
  }

  /**
   * Acerca la mira al rival, medido desde la cámara (de ahí salen las balas).
   * Se detiene al tocar el cuerpo: ayuda, pero la cabeza la sigue apuntando el jugador.
   */
  private pullAim(target: THREE.Vector3, dt: number): void {
    const cam = this.camera.position;
    const dir = this.camera.getWorldDirection(this.vTo);
    const dx = target.x - cam.x;
    const dz = target.z - cam.z;
    const flat = Math.max(1, Math.hypot(dx, dz));
    const yawErr = Math.atan2(-dx, -dz) - Math.atan2(-dir.x, -dir.z);
    const yaw = Math.atan2(Math.sin(yawErr), Math.cos(yawErr));
    const rise = Math.atan2(target.y - cam.y, flat) - Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    const k = Math.min(1, dt * 5);
    const beyond = (err: number, size: number) => Math.sign(err) * Math.max(0, Math.abs(err) - size / flat);
    this.controller!.nudgeAim(beyond(yaw, 0.22) * k, -beyond(rise, 0.35) * k);
  }

  /** La vista se frena al pasar sobre un rival: el pulgar puede detenerse en él. Solo en táctil. */
  private brakeAim(scoped: boolean): void {
    let brake = 0;
    const c = this.controller!;
    if (this.controls.touchMode && !c.isAirDropping() && !c.droneMode && this.getActiveWeaponSlot().def.damage > 0) {
      const zone = scoped ? 0.03 : 0.11;
      const target = this.botManager.findAimAssistTarget(this.camera, zone, this.mapData.colliders, this.isSmokeBetweenBound);
      if (target) {
        const to = this.vTo.subVectors(target, this.camera.position);
        const body = Math.atan(0.5 / Math.max(1, to.length()));
        const off = to.angleTo(this.camera.getWorldDirection(this.vShotDir));
        // Todo el freno sobre el cuerpo; se va soltando hasta un cuerpo y medio de distancia
        brake = THREE.MathUtils.clamp(1 - (off - body) / (body * 1.5), 0, 1) * (0.28 + 0.22 * this.difficulty.aimAssist);
        if (scoped) brake *= 0.6;
      }
    }
    this.controls.brake = brake;
    this.controls.aimLevel = scoped ? (this.zoomLevel > 0 ? 3 : 2) : c.isAiming ? 1 : 0;
  }

  /** Si el celular no llega a unos 40 FPS, baja la nitidez por pasos en vez de trabarse. */
  private adaptResolution(dt: number): void {
    this.slowTime = this.fpsSmoothed < 40 ? this.slowTime + dt : Math.max(0, this.slowTime - dt * 2);
    if (this.slowTime < 2.5 || this.resScale <= 0.6) return;
    this.slowTime = 0;
    this.resScale = Math.max(0.6, this.resScale - 0.15);
    this.renderer.setPixelRatio(this.basePixelRatio * this.resScale);
    this.resize();
  }

  private addSharedWall(w: { id: string; p: number[]; yaw: number; hp: number }): void {
    this.glooSystem.deploy(this.vFrom.fromArray(w.p), w.yaw, this.mapData.colliders, w.id);
    this.glooSystem.setHp(w.id, w.hp, this.mapData.colliders);
  }

  private shareLoot(itemId: string): void {
    const i = this.shared ? this.lootSystem.sharedIndex(itemId) : -1;
    if (i >= 0) this.net.sendMatch({ type: 'loot', i });
  }

  private shareVehicle(i: number, on: boolean): void {
    const v = this.vehicleSystem.get(i);
    if (!this.shared || !v) return;
    const r = (n: number) => Math.round(n * 100) / 100;
    this.net.sendMatch({ type: 'veh', i, x: r(v.pos.x), y: r(v.pos.y), z: r(v.pos.z), r: r(v.rotY), on, bk: v.back });
  }

  /** Lo que la sala dice de los puestos: me subieron atrás, me quedé sin chofer o alguien se subió conmigo */
  private syncSeats(i: number): void {
    const vs = this.vehicleSystem;
    const v = vs.get(i);
    if (!v) return;
    const mine = v.co !== '' && v.co === this.net.getLocalId();
    if (vs.ridden === v && (!mine || !v.driver)) {
      this.leaveVehicle();
      this.hud.showToast('Tu chofer se bajó', 1.8);
    } else if (mine && !vs.current && !this.returnUI.waiting && !this.rescue.down) {
      vs.ridden = v;
      this.droveVehicleInMatch = true;
      this.dropScope();
      soundFX.playLoot();
      this.hud.showToast('¡Vas atrás! Apunta y dispara', 2.4);
    } else if (mine && vs.ridden !== v) {
      this.net.sendMatch({ type: 'seat', i, on: false }); // llegó tarde: ya no lo necesita
    } else if (v === vs.getActiveVehicle() && v.co && (v.back || this.botManager.seatTaken(0))) {
      // Un jugador de verdad tiene prioridad sobre el aliado
      if (v.back) this.swapSeat();
      this.botManager.disembarkAll(v.pos, this.mapData.colliders, this.mapData.surfaces, 0);
      this.hud.showToast('Un compañero subió atrás: tú maneja', 2.2);
    }
  }

  /** Cambia de puesto con el aliado que va a bordo: él maneja y tú disparas, o al revés */
  private swapSeat(): void {
    const v = this.vehicleSystem.getActiveVehicle();
    if (!v) return;
    const name = this.botManager.setAllyDriver(!v.back);
    if (v.back) {
      v.back = false;
      this.dropScope();
      this.controller!.seat = null;
      this.hud.showToast(name ? 'Tú manejas' : 'Tu chofer cayó: maneja tú', 1.8);
    } else if (name) {
      this.vehicleSystem.startAutopilot();
      this.controller!.yaw = v.rotY + Math.PI; // mirando al frente
      this.hud.showToast(`${name} maneja. ¡Dispara!`, 2.2);
    } else {
      this.hud.showToast(this.shared && !this.isHost ? 'Un compañero de la sala puede subir atrás' : 'No llevas a nadie que maneje', 2);
    }
  }

  /** Los que llevan a alguien de mi equipo no se tocan */
  private readonly friendly = (v: DrivableVehicle): boolean =>
    v === this.vehicleSystem.current || (v.driver !== '' && v.driver !== 'rival' && !this.foeId(v.driver) && !(v as { rival?: boolean }).rival);

  private readonly rocketTouch = (a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.Vector3 | null =>
    this.vehicleSystem.hitBy(a, b, radius, this.friendly, this.vRocket) >= 0 ? this.vRocket : null;

  private readonly rocketBoom = (r: Rocket): void => this.rocketBlast(this.vBurstPos.copy(r.pos), r.mine);

  /** Estallido del cohete: a las personas no les hace nada */
  private rocketBlast(p: THREE.Vector3, mine: boolean): void {
    this.impactFX.burst(p, 'granada');
    this.combatFX.blast(p.x, p.y, p.z, 'granada', 4, groundAt(p.x, p.z, p.y, this.mapData.surfaces));
    soundFX.blast('granada', p);
    this.controller!.addShake(Math.max(0, 0.8 - this.controller!.position.distanceTo(p) / 30));
    if (!this.shared || this.isHost) this.botManager.hear(p, 40);
    if (!mine) return;
    const down = this.zombies?.blast(p, 4) ?? 0;
    if (down > 0) this.hud.showToast(down > 1 ? `¡${down} Hacheros hechos humo!` : '¡Hachero hecho humo!', 1.8);
    const i = this.vehicleSystem.hitBy(p, p, 2.6, this.friendly, this.vRocket);
    if (i < 0) {
      const parked = this.mapData.colliders.some((c) => c.tag === 'vehicle' && p.x > c.minX - 1 && p.x < c.maxX + 1 && p.z > c.minZ - 1 && p.z < c.maxZ + 1);
      if (parked) this.hud.showToast('Los carros parqueados son cobertura: apunta a motos y tricimotos', 2.6);
      return;
    }
    if (this.shared) this.net.sendMatch({ type: 'wreck', i });
    else this.wreckVehicle(i, true);
  }

  /** Quien iba a bordo se baja ileso; el vehículo queda quemado y vuelve solo a su sitio */
  private wreckVehicle(i: number, mine: boolean): void {
    const v = this.vehicleSystem.get(i);
    if (!v) return;
    if (v === this.vehicleSystem.current) this.leaveVehicle();
    this.rivalRide.eject(i);
    this.vehicleSystem.setWreck(i, WRECK_SECS);
    this.combatFX.burn(v.pos.x, v.pos.y + 0.5, v.pos.z, 18, 1.3);
    soundFX.impact('metal', v.pos);
    if (mine) {
      this.combatHud.hit();
      this.hud.showToast(`¡Vehículo destruido! Vuelve en ${WRECK_SECS} s`, 2.4);
    }
  }

  private showVersus(kills = { militar: 0, malandro: 0 }): void {
    const militar = this.settings!.appearance.outfit === 'militar';
    this.hud.teamScore = `TU BANDO ${militar ? kills.militar : kills.malandro} – ${militar ? kills.malandro : kills.militar}`;
  }

  private leaveVehicle(): void {
    const ridden = this.vehicleSystem.ridden;
    if (ridden) this.net.sendMatch({ type: 'seat', i: this.vehicleSystem.indexOf(ridden), on: false });
    this.controller!.seat = null;
    this.dropScope();
    const i = this.vehicleSystem.indexOfActive();
    const prevVeh = this.vehicleSystem.getActiveVehicle();
    const exitPos = this.vehicleSystem.exitVehicle(this.mapData.colliders, this.mapData.surfaces);
    if (!exitPos) return;
    if (prevVeh) {
      prevVeh.co = '';
      this.botManager.disembarkAll(prevVeh.pos, this.mapData.colliders, this.mapData.surfaces);
    }
    this.controller!.position.copy(exitPos);
    this.localRig!.root.visible = true;
    this.shareVehicle(i, false);
  }

  /** En una sala manda la dificultad de quien la abrió: los rivales se arman otra vez con ella */
  private useRoomDifficulty(id: string): void {
    const cfg = DIFFICULTIES[id as keyof typeof DIFFICULTIES];
    if (!cfg || cfg === this.difficulty) return;
    this.difficulty = cfg;
    this.botManager.setDifficulty(cfg);
    this.botManager.spawnBots(this.mapData.botSpawns, 'squad');
    this.hud.showToast(`Esta sala juega en ${cfg.label}`, 2.4);
  }

  private setHost(id: string): void {
    this.isHost = id === this.net.getLocalId();
    this.botManager.onSharedDamage = (i, dmg) => {
      if (this.isHost) this.net.sendMatch({ type: 'hit', i, dmg, auto: true });
    };
  }

  private canBeHurt(): boolean {
    return !this.matchEnded && !this.out && !this.practice && !this.returnUI.waiting && !this.rescue.down && this.landingGraceTimer <= 0 && !this.controller!.isAirDropping();
  }

  private onBotDown(bot: BotEntity, isHead: boolean, weapon: string, killer: string, mine: boolean): void {
    this.hud.pushKillFeed(killer, bot.name, weapon, isHead);
    if (!mine) return;
    this.countKill(bot.name, isHead, bot.pos);
  }

  private countKill(name: string, isHead: boolean, at: THREE.Vector3): void {
    this.combatHud.kill(name, isHead);
    this.kills += 1;
    if (isHead) this.headshots += 1;
    soundFX.playElimination();
    this.lootSystem.spawnDeathDrop(at.x, at.y, at.z);
  }

  private updateBots(dt: number, airDropping: boolean): void {
    if (this.net.versus) return;
    if (this.shared && !this.isHost) {
      this.rivalRide.reset();
      this.botManager.follow(dt);
      if (performance.now() < this.netLasersUntil) {
        for (const l of this.netLasers) this.combatFX.laser(this.vFrom.fromArray(l), this.vTo.fromArray(l, 3), l[6] === 1);
      }
      return;
    }
    const others: RemoteTarget[] = [];
    if (this.shared) {
      for (const [id, rp] of this.net.getRemotePlayers()) {
        const rig = this.remoteRigs.get(id);
        if (rig && rp.hp > 1 && !rp.parachuting) {
          others.push({ id, pos: rig.root.position, height: rp.crouching ? 1.05 : 1.38 });
        }
      }
    }
    const c = this.controller!;
    const fires: BotFireEvent[] = this.botManager.update(dt, {
      playerPos: c.position,
      playerSafe: airDropping || this.vitals.hp <= 0,
      playerHeight: c.getGunHeight(), // si tu arma asoma, ellos también te ven
      playerEvasion: this.vehicleSystem.current ? Math.min(0.7, Math.abs(this.vehicleSystem.current.speed) / 24) : c.getEvasion(),
      safeZone: this.missionZone.safeZone,
      colliders: this.mapData.colliders,
      surfaces: this.mapData.surfaces,
      others,
      smoke: this.isSmokeBetweenBound,
      vehicle: this.vehicleSystem.getActiveVehicle(),
      vehicles: this.vehicleSystem,
      rescue: this.rescueSpot(),
    });
    this.rivalRide.update(dt, this.missionZone.safeZone, [this.controller!.position, ...others.map((o) => o.pos)], this.mapData.colliders, this.mapData.surfaces);
    for (const l of this.botManager.lasers) this.combatFX.laser(l.from, l.to, l.urgent);
    for (const t of this.botManager.throws) {
      this.throwables.throwAt(t.kind, t.from, t.to, RIVAL_OWNER);
      if (this.shared) this.net.sendMatch({ type: 'throw', bot: true, k: t.kind, p: this.pack(t.from), t: this.pack(t.to) });
      soundFX.playThrow(t.from);
    }
    for (const bf of fires) {
      this.showBotShot(bf.from, bf.to, bf.weaponId);
      if (bf.hitsPlayer && !bf.targetId && this.canBeHurt()) this.applyDamageToPlayer(bf.damage, bf.from, bf.head);
      if (this.shared) {
        this.net.sendMatch({
          type: 'bot_shot',
          i: bf.botIndex,
          f: this.pack(bf.from),
          t: this.pack(bf.to),
          to: bf.targetId,
          hit: bf.hitsPlayer,
          d: bf.damage,
          h: bf.head,
        });
      }
    }
    if (this.shared) {
      this.botSendTimer -= dt;
      if (this.botSendTimer <= 0) {
        this.botSendTimer = 0.125;
        this.net.sendMatch({
          type: 'bots',
          b: this.botManager.snapshot(),
          l: this.botManager.lasers.map((l) => [...this.pack(l.from), ...this.pack(l.to), l.urgent ? 1 : 0]),
        });
      }
    }
  }

  /** Pasos de todos: los de los rivales se oyen más, para saber por dónde vienen */
  private updateSteps(dt: number, seated: boolean): void {
    const c = this.controller!;
    soundFX.listen(this.camera.position, c.yaw);
    const walk = (key: object, p: THREE.Vector3, vol: number, mine = false) => {
      let s = this.strides.get(key);
      if (!s) this.strides.set(key, (s = { x: p.x, z: p.z, d: 0 }));
      const moved = Math.hypot(p.x - s.x, p.z - s.z);
      s.x = p.x;
      s.z = p.z;
      if (moved > 12 * dt + 0.3) return; // va en vehículo o lo reubicaron
      s.d += moved;
      if (s.d < 1.9) return;
      s.d = 0;
      if (mine || p.distanceToSquared(c.position) < 700) soundFX.step(mine ? null : p, p.y > 2, vol);
    };
    // Agachado no haces ruido
    if (!seated && !c.isAirborne && !c.isCrouching && !c.isProne && !c.isSliding) walk(this, c.position, c.isSprinting ? 0.07 : 0.04, true);
    for (const b of this.botManager.getAliveBots()) {
      if (b.passengerSeat < 0) walk(b, b.pos, b.isAlly ? 0.08 : 0.4);
    }
    for (const [id, rp] of this.net.getRemotePlayers()) {
      const rig = this.remoteRigs.get(id);
      if (rig && !rp.crouching && !rp.parachuting && !this.vehicleSystem.drivenBy(id)) walk(rig, rig.root.position, this.isFoe(rp) ? 0.4 : 0.1);
    }
  }

  private impactSound(tag: string | undefined, at: THREE.Vector3): void {
    if (tag) soundFX.impact(tag === 'floor' || tag === 'tree' || tag === 'sacos' ? 'suelo' : tag === 'cover' || tag === 'pole' || tag === 'vehicle' ? 'metal' : 'pared', at);
  }

  private showBotShot(from: THREE.Vector3, to: THREE.Vector3, weapon: WeaponId): void {
    // La bala que falla sigue de largo solo hasta la primera pared
    this.vShotDir.subVectors(to, from);
    const len = this.vShotDir.length();
    this.vShotDir.divideScalar(Math.max(0.01, len));
    const reach = rayWorld(from, this.vShotDir, len, this.mapData.colliders);
    this.vEnd.copy(from).addScaledVector(this.vShotDir, reach);
    this.combatFX.tracer(from, this.vEnd, weapon, true);
    this.combatFX.flash(from, weapon);
    if (reach < len - 0.05) {
      this.impactFX.impact(this.vEnd, 'world');
      this.impactSound(this.combatFX.bulletMark(this.vEnd, this.mapData.colliders, false), this.vEnd);
    }
    soundFX.shot(weapon, from);
    // ¿Pasó silbando?
    const cam = this.camera.position;
    const along = THREE.MathUtils.clamp(this.vTmp.subVectors(cam, from).dot(this.vShotDir), 0, reach);
    if (this.vTmp.copy(from).addScaledVector(this.vShotDir, along).distanceTo(cam) < 3) soundFX.whizz(this.vTmp);
  }

  private pack(v: THREE.Vector3): number[] {
    return [Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10, Math.round(v.z * 10) / 10];
  }

  private myColor = '';

  /** Contra amigos: ya no te quedan regresos y miras jugar a tu bando */
  private out = false;

  /** En las salas contra amigos, el otro traje es el otro bando */
  private isFoe(rp: RemotePlayerState | undefined): boolean {
    return Boolean(rp && this.net.versus && rp.appearance.outfit !== this.settings!.appearance.outfit);
  }

  private readonly foeId = (id: string): boolean => this.isFoe(this.net.getRemotePlayers().get(id));

  private mates(): Map<string, RemotePlayerState> {
    const all = this.net.getRemotePlayers();
    return this.net.versus ? new Map([...all].filter(([, rp]) => !this.isFoe(rp))) : all;
  }

  /** En el mapa, tu bando siempre y un rival solo mientras dispara */
  private onRadar(): Map<string, RemotePlayerState> {
    const map = this.mates();
    if (!this.net.versus) return map;
    for (const [id, rp] of map) if (rp.hp <= 0) map.delete(id);
    for (const [id, rp] of this.net.getRemotePlayers()) {
      if (this.isFoe(rp) && (this.remoteShooting.get(id) ?? 0) + 1200 > performance.now()) {
        map.set(id, { ...rp, appearance: { ...rp.appearance, color: RIVAL_COLOR } });
      }
    }
    return map;
  }

  /** Rivales de verdad a los que se les puede acertar ahora */
  private standingFoes(): Array<[string, AvatarRig]> {
    if (!this.net.versus) return [];
    return [...this.remoteRigs].filter(([id]) => {
      const rp = this.net.getRemotePlayers().get(id);
      return this.isFoe(rp) && rp!.hp > 1 && !rp!.parachuting;
    });
  }

  private hitTargets(): THREE.Object3D[] {
    return [...this.botManager.getEnemyHitObjects(), ...this.standingFoes().flatMap(([, rig]) => rig.root.userData.boxes)];
  }

  /** Nombre en rojo y zonas de impacto, como las de un rival de la computadora */
  private armFoe(rig: AvatarRig, id: string, name: string): void {
    const skin = new THREE.MeshBasicMaterial({ visible: false });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.15, 0.72), skin);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), skin);
    body.userData = { foe: id };
    head.userData = { foe: id, isHead: true };
    const tag = createNameTagSprite(name, RIVAL_COLOR, false);
    tag.position.y = 2.15;
    rig.root.add(body, head, tag);
    rig.root.userData.boxes = [body, head];
    rig.root.userData.tag = tag;
  }

  public syncRemotePlayers(remotes: Map<string, RemotePlayerState>): void {
    if (this.net.color) this.localRig?.setColor((this.myColor = this.net.color));
    for (const [id, rig] of this.remoteRigs.entries()) {
      const rp = remotes.get(id);
      // También si en la revancha cambió de traje, y con él de bando
      if (!rp || rig.root.userData.side !== rp.appearance.outfit + this.isFoe(rp)) {
        this.scene.remove(rig.root);
        disposeTree(rig.root);
        this.remoteRigs.delete(id);
      }
    }
    for (const [id, rp] of remotes.entries()) {
      if (!this.remoteRigs.has(id)) {
        const foe = this.isFoe(rp);
        const rig = buildAvatar(foe ? { ...rp.appearance, color: RIVAL_COLOR } : rp.appearance);
        rig.root.userData.side = rp.appearance.outfit + foe;
        if (foe) this.armFoe(rig, id, rp.name);
        rig.root.position.set(rp.x, rp.y, rp.z);
        this.scene.add(rig.root);
        this.remoteRigs.set(id, rig);
      }
    }
  }

  private applyQuality(q: MatchSettings['quality']): void {
    const maxPr = q === 'low' ? 1.0 : q === 'medium' ? 1.35 : 1.75;
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, maxPr);
    this.resScale = 1;
    this.slowTime = 0;
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.shadowMap.enabled = false;
    this.resize();
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private getActiveWeaponSlot() {
    return this.inv.slots[this.inv.activeSlot] || this.inv.slots[0];
  }

  private loop = (): void => {
    if (!this.running || !this.controller || !this.settings) return;
    this.rafId = requestAnimationFrame(this.loop);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (dt > 0) {
      const instantFps = 1 / dt;
      this.fpsSmoothed = this.fpsSmoothed * 0.9 + instantFps * 0.1;
      this.fpsAccum += Math.min(120, instantFps);
      this.fpsSamples += 1;
    }

    // Jugando solo o con bots, abrir los ajustes detiene la partida. En una sala no se puede: los demás siguen
    if (!this.shared && !this.settingsEl.classList.contains('hidden')) {
      this.matchStartTime += dt * 1000;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Animar agua del Estero Salado
    const waterMat = this.mapData.waterMesh.material as THREE.MeshLambertMaterial;
    if (waterMat.map) waterMat.map.offset.y += dt * 0.03;

    const input = this.controls.consumeInput(dt);
    this.practice?.update(input, dt);
    if (this.returnUI.waiting || this.rescue.down || this.out) {
      input.prone = true;
      input.fireHeld = input.aimHeld = input.jumpPressed = input.jumpEdge = input.interactPressed = input.glooPressed = false;
      input.medkitPressed = input.throwHeld = input.throwRelease = input.dashPressed = input.droneTogglePressed = false;
      input.reloadPressed = input.swapWeaponPressed = false;
    }
    if (this.returnUI.waiting || this.out) {
      input.moveX = input.moveZ = 0;
      if (this.returnUI.waiting && this.returnUI.update(dt)) this.returnByCable();
    }

    // Actualizar vuelo del avión
    if (this.planeActive) {
      this.planeProgress += dt * 0.055;
      this.planePos.lerpVectors(this.planeStart, this.planeEnd, Math.min(1, this.planeProgress));
      this.planeGroup.position.copy(this.planePos);
      this.planePropL.rotation.z += dt * 26;
      this.planePropR.rotation.z -= dt * 26;

      if (this.controller.isInPlane) {
        this.controller.updatePlaneCamera(dt, input, this.planePos, this.camera);
        if (input.jumpPressed || this.planeProgress >= PLANE_LAST) {
          this.triggerPlaneJump();
        }
      }
      if (this.planeProgress >= 1) {
        this.planeActive = false;
        this.planeGroup.visible = false;
      }
    }

    // Cambio de arma: el botón va pasando por las dos armas y el cuchillo
    if (input.swapWeaponPressed) this.selectWeaponSlot(this.inv.activeSlot === 2 ? 0 : this.inv.activeSlot === 0 && this.inv.slots[1] ? 1 : 2);
    else if (input.slotPick >= 0) this.selectWeaponSlot(input.slotPick as 0 | 1 | 2);

    // Modo Dron educativo
    if (input.droneTogglePressed && this.vehicleSystem.getActiveVehicle()) {
      this.swapSeat();
    } else if (input.droneTogglePressed && !this.vehicleSystem.ridden) {
      const airborne = this.controller.isAirborne && !this.controller.droneMode;
      const active = this.controller.toggleDrone();
      if (airborne) {
        this.hud.showToast('Toca el suelo para usar el dron', 1.4);
      } else if (active) {
        this.dropScope();
        this.missionZone.notifyDroneUsed();
      } else {
        this.hud.showToast('Volviendo al personaje', 1.4);
      }
    }

    // Conducción de vehículo o locomoción 3ra persona
    let vehiclePrompt: string | null = null;
    const veh = this.vehicleSystem.current;
    const riding = this.vehicleSystem.riding;
    const drivingVeh = riding ? null : veh;

    if (veh && riding) {
      // De copiloto: el vehículo te lleva y tus manos quedan para el arma
      if (veh.back && veh === this.vehicleSystem.getActiveVehicle()) {
        if (!this.botManager.seatTaken(2)) this.swapSeat();
        else {
          this.vehicleSystem.autopilot(dt, input, this.mapData.colliders);
          this.vehicleSystem.updateDriving(dt, input, this.mapData.colliders, null, this.mapData.surfaces);
        }
      }
      this.rideSeat.rot = veh.rotY;
      this.vehicleSystem.getSeatWorldPosition(veh, 0, this.rideSeat.pos);
      this.controller.seat = this.rideSeat;
      this.localRig!.root.visible = true;
      input.moveX = input.moveZ = 0;
      input.jumpPressed = input.jumpEdge = input.dashPressed = input.sprint = input.crouch = input.prone = false;
      vehiclePrompt = '[E] / RECOGER: Bajar';
      if (input.interactPressed) {
        this.leaveVehicle();
        this.hud.showToast(`Bajaste de ${veh.label}`, 1.6);
      }
    }

    if (drivingVeh) {
      const vPos = this.vehicleSystem.updateDriving(
        dt,
        input,
        this.mapData.colliders,
        this.camera,
        this.mapData.surfaces,
      );
      if (vPos) {
        this.controller.position.copy(vPos);
        if (drivingVeh.kind !== 'pickup' && this.localRig) {
          // Conductor visible en su asiento
          this.vehicleSystem.getSeatWorldPosition(drivingVeh, 'driver', this.localRig.root.position);
          this.localRig.root.rotation.y = drivingVeh.rotY;
          this.localRig.root.visible = true;
          this.localRig.animate({
            dt,
            speed: 0,
            grounded: true,
            crouching: true,
            prone: false,
            freefall: false,
            parachuting: false,
            aiming: false,
            shooting: false,
            leanStrafe: input.moveX * 0.4,
            leanForward: 0,
          });
        } else {
          this.localRig!.root.visible = false;
        }
      }
      vehiclePrompt = '[E] / RECOGER: Bajar';
      if (input.interactPressed) {
        this.leaveVehicle();
        this.hud.showToast(`Bajaste de ${drivingVeh.label}`, 1.6);
      }
    } else if (!this.controller.isInPlane) {
      const activeDef = this.getActiveWeaponSlot().def;
      const zooms = activeDef.scopeFovs;
      if (zooms && input.zoomStep) this.zoomLevel = THREE.MathUtils.clamp(this.zoomLevel + input.zoomStep, 0, zooms.length - 1);
      const scoped = Boolean(zooms && this.controller.isAiming && this.reloadLeft <= 0 && !this.controller.droneMode);
      this.stance.aiming = this.controller.isAiming;
      this.stance.crouching = this.controller.isCrouching;
      this.stance.prone = this.controller.isProne;
      this.stance.moving = this.controller.isMoving;
      this.stance.sprinting = this.controller.isSprinting;
      this.stance.airborne = this.controller.isAirborne;
      this.weaponHandling.update(dt, this.stance);
      this.controller.setExternalRecoil(this.weaponHandling.recoil.pitch, this.weaponHandling.recoil.yaw);
      this.hud.setCrosshairGap(this.weaponHandling.getCrosshairGap());

      this.controller.update(
        dt,
        input,
        this.mapData.colliders,
        this.mapData.surfaces,
        this.camera,
        scoped ? zooms![this.zoomLevel] : activeDef.adsFov,
        scoped,
      );
      this.updateSights(dt, activeDef, scoped);
      this.brakeAim(scoped);

      // Sonido de deslizamiento y salida limpia de crouch al terminar el slide
      if (this.controller.isSliding && !this.wasSliding) {
        soundFX.playSlide();
      } else if (!this.controller.isSliding && this.wasSliding) {
        this.controls.clearCrouch();
      }
      this.wasSliding = this.controller.isSliding;

      // Eventos dramáticos: Doble Salto Acrobático, Impulso Relámpago (Dash) y Golpe Aéreo (Slam)
      if (this.controller.lastDoubleJumpEvent) {
        this.impactFX.powerBurst(this.controller.position, 'double_jump');
        soundFX.playDoubleJump();
      }
      if (this.controller.lastZipEvent) {
        soundFX.playDash();
        this.hud.showToast('¡Cable! Dispara mientras bajas • SALTAR para soltarte', 2.2);
      }
      if (this.controller.lastDashEvent) {
        this.impactFX.powerBurst(this.controller.position, 'dash');
        soundFX.playDash();
      }
      if (this.controller.lastSlamImpact) {
        this.controls.clearCrouch();
        this.handleGroundSlamImpact();
      }
      this.hud.setDashCooldown(this.controller.dashCooldown);

      // Asistencia suave de apuntado estilo Free Fire (Aim Assist) al disparar o usar Mira
      // Con mira telescópica no hay ayuda: ese tiro es mérito del jugador
      if ((input.aimHeld || input.fireHeld) && !scoped && !this.controller.isAirDropping() && !this.controller.droneMode) {
        const target = this.botManager.findAimAssistTarget(
          this.camera,
          (input.aimHeld ? 0.095 : 0.075) * (0.4 + 0.6 * this.difficulty.aimAssist),
          this.mapData.colliders,
          this.isSmokeBetweenBound,
        );
        if (target) this.pullAim(target, dt * this.difficulty.aimAssist);
      }
    }

    const airDropping = this.controller.isAirDropping();
    this.controls.setContext(airDropping || this.controller.droneMode || this.rescue.down ? 'air' : riding ? 'ride' : drivingVeh ? 'drive' : 'foot');
    this.controls.setCanSwap(Boolean(this.vehicleSystem.getActiveVehicle()) && (riding || this.botManager.seatTaken(0)));
    if (this.wasAirDropping && !airDropping) {
      this.wasAirDropping = false;
      this.landingGraceTimer = 3.5; // Protección inicial al aterrizar
      soundFX.playLoot();
      this.hud.showToast(`La zona se cierra hacia ${this.missionZone.closesOn} • Lo amarillo sube a los techos`, 3.4);
      void this.startPractice();
      void this.loadZombies();
    }
    if (this.landingGraceTimer > 0) this.landingGraceTimer -= dt;

    // Loot cercano + AUTO-LOOT estilo Free Fire (munición, botiquines, gloo, chaleco, mochila)
    this.lootSystem.update(dt, this.controller.position.x, this.controller.position.z, this.camera,
      input.fireHeld || this.controller.isAiming ||
      Boolean(this.botManager.findAimAssistTarget(this.camera, 0.35, this.mapData.colliders, this.isSmokeBetweenBound)));
    const nearestLoot =
      !airDropping && !this.controller.droneMode && !veh
        ? this.lootSystem.getNearestAvailable(
            this.controller.position.x,
            this.controller.position.y,
            this.controller.position.z,
          )
        : null;

    if (nearestLoot && nearestLoot.type !== 'weapon') {
      const dx = nearestLoot.x - this.controller.position.x;
      const dz = nearestLoot.z - this.controller.position.z;
      if (dx * dx + dz * dz < 1.9 * 1.9) {
        const msg = this.lootSystem.collect(nearestLoot.id, this.inv, this.vitals);
        if (msg) {
          this.shareLoot(nearestLoot.id);
          this.missionZone.notifyLootCollected();
          soundFX.playLoot();
          this.hud.showToast(msg, 1.8);
        }
      }
    }

    const nearestVeh =
      !airDropping && !this.controller.droneMode && !veh
        ? this.vehicleSystem.getNearestVehicle(this.controller.position.x, this.controller.position.z, this.foeId)
        : null;

    if (nearestVeh && !nearestLoot) {
      vehiclePrompt = `[E] / RECOGER: ${nearestVeh.driver ? 'Subir atrás y disparar' : `Subir a ${nearestVeh.label}`}`;
    }

    if (input.interactPressed && !veh && !airDropping) {
      if (nearestLoot) {
        const wasWeapon = nearestLoot.type === 'weapon';
        const msg = this.lootSystem.collect(nearestLoot.id, this.inv, this.vitals);
        if (msg) {
          if (wasWeapon) this.equip();
          this.shareLoot(nearestLoot.id);
          this.missionZone.notifyLootCollected();
          soundFX.playLoot();
          this.hud.showToast(msg, 2.0);
        }
      } else if (nearestVeh?.driver) {
        this.net.sendMatch({ type: 'seat', i: this.vehicleSystem.indexOf(nearestVeh), on: true });
      } else if (nearestVeh) {
        this.dropScope();
        this.vehicleSystem.enterVehicle(nearestVeh);
        this.droveVehicleInMatch = true;
        this.shareVehicle(this.vehicleSystem.indexOfActive(), true);
        if (nearestVeh.kind === 'pickup') {
          this.localRig!.root.visible = false;
        }
        // En sala los aliados los mueve un solo celular: solo a ese se le suben
        const boarded = this.shared && !this.isHost ? [] : this.botManager.boardVehicle(nearestVeh.passengerCapacity, nearestVeh.pos);
        if (nearestVeh.kind === 'tricimoto') {
          soundFX.playHorn();
          const squadMsg =
            boarded.length > 0
              ? `🚕 ¡${boarded.join(' y ')} van contigo y disparan! PUESTO [V]: dispara tú`
              : '🚕 ¡Manejas la tricimoto! Un compañero puede subir atrás y disparar';
          this.hud.showToast(squadMsg, 3.0);
        } else {
          soundFX.playLoot();
          this.hud.showToast(boarded.length > 0 ? `${boarded[0]} va atrás y dispara. PUESTO [V]: dispara tú` : `Conduciendo ${nearestVeh.label}`, 2.4);
        }
      }
    }

    // Poner un muro de zinc
    if (input.glooPressed && !airDropping && !veh && !this.controller.droneMode) {
      if (this.inv.glooWalls > 0) {
        const { position, yaw } = this.controller;
        if (this.shared) {
          const n = this.glooSystem.nextShared();
          this.glooSystem.deploy(position, yaw, this.mapData.colliders, `${this.net.getLocalId()}:${n}`);
          this.net.sendMatch({ type: 'gloo', n, p: this.pack(position), yaw });
        } else {
          this.glooSystem.deploy(position, yaw, this.mapData.colliders);
        }
        this.inv.glooWalls -= 1;
        this.glooUsedCount += 1;
        soundFX.playGlooWall();
        this.hud.showToast(`¡Muro de zinc puesto! (Quedan ${this.inv.glooWalls})`, 1.7);
      } else {
        this.hud.showToast('Sin muros • Recoge planchas de zinc en el mapa', 1.7);
      }
    }

    if (input.reloadPressed) this.handleReload();
    this.updateReload(dt, airDropping || Boolean(drivingVeh));
    if (input.medkitPressed) this.handleMedkit();
    if (input.cycleThrowablePressed) this.cycleThrowable();

    // Lanzables de barrio (Globo de agua, Pintura, Humo) con arco de puntería
    const canThrow = !airDropping && !drivingVeh && !this.controller.droneMode;
    const activeKind = this.inv.activeThrowable;
    const activeCount = this.inv.throwables[activeKind];
    this.vThrowOrigin.set(
      this.controller.position.x + Math.cos(this.controller.yaw) * 0.32,
      this.controller.position.y + (this.controller.isCrouching ? 1.15 : 1.52),
      this.controller.position.z - Math.sin(this.controller.yaw) * 0.32,
    );
    this.throwables.updatePreview(
      Boolean(canThrow && input.throwHeld && activeCount > 0),
      activeKind,
      this.vThrowOrigin,
      this.controller.yaw,
      this.controller.pitch * 2,
      this.mapData.colliders,
      this.mapData.surfaces,
    );
    if (canThrow && input.throwRelease && this.throwWait <= 0) {
      if (activeCount > 0) this.throwWait = 0.8; // una por una: en ráfaga caían a los pies y herían a quien las lanzó
      if (activeCount > 0) {
        this.inv.throwables[activeKind] = activeCount - 1;
        this.throwables.throwItem(
          activeKind,
          this.vThrowOrigin,
          this.controller.yaw,
          this.controller.pitch * 2,
          this.net.getLocalId(),
        );
        if (this.shared) {
          this.net.sendMatch({
            type: 'throw',
            k: activeKind,
            p: this.pack(this.vThrowOrigin),
            yaw: this.controller.yaw,
            pitch: this.controller.pitch * 2,
          });
        }
        soundFX.playThrow();
        if (this.inv.throwables[activeKind] === 0) this.pickNextAvailableThrowable();
      } else {
        this.hud.showToast('Sin bombas • Recoge las cajas naranjas del mapa', 1.6);
      }
    }

    this.updateEmptyAmmo(dt, airDropping);

    // El sobrante de tiempo pasa a la bala siguiente: la cadencia no depende de los FPS
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (!input.fireHeld) this.fireCooldown = Math.max(0, this.fireCooldown);
    if (input.fireHeld && this.fireCooldown <= 0 && this.reloadLeft <= 0 && !airDropping && !this.controller.droneMode && !drivingVeh) {
      this.handleFire();
    }

    this.rockets.update(dt, this.rocketTouch, this.rocketTrail, this.rocketBoom);
    this.vehicleSystem.updateWrecks(dt, this.wreckSmoke);
    this.throwables.update(dt, this.mapData.colliders, this.mapData.surfaces, this.camera.quaternion, this.onThrowEvent);
    this.impactFX.update(dt);
    this.combatFX.update(dt, this.camera);
    this.hud.setHeading(this.camera.matrixWorld.elements);

    // Actualizar Bots Inteligentes del Barrio (Aliados + Escuadras Rivales)
    this.updateBots(dt, airDropping);

    // Misiones y Zona Segura
    const { outsideZone, justCompletedAll } = this.missionZone.update(
      dt,
      this.controller.position,
      airDropping,
      this.inv,
      this.vitals,
    );
    if (outsideZone && !this.wasOutside && veh?.back) this.hud.showToast('Esta calle quedó fuera de la zona: bájate y sigue a pie', 3);
    this.wasOutside = outsideZone;
    if (outsideZone) this.recallDrone('¡Quedaste fuera de la zona! El dron volvió');
    this.throwWait -= dt;

    this.updateZombies(dt, veh !== null);

    const aliveEnemies = this.botManager.getAliveEnemiesCount();
    const { versus } = this.net;
    const humans = [...this.net.getRemotePlayers().values()].filter((rp) => !versus || rp.hp > 0).length;
    const aliveTotal = (this.out ? 0 : 1) + humans + (versus ? 0 : this.botManager.getAliveBots().length);
    if (this.out) this.vitals.hp = 0; // la zona no baja de 5

    if (!this.matchEnded && !versus && (aliveEnemies === 0 || (justCompletedAll && !this.shared))) {
      this.endMatch(true);
    } else if (justCompletedAll && this.shared) {
      this.hud.showToast('¡Misión del barrio completa! Ayuda a tu equipo a ganar', 3);
    }

    // Sincronización online
    const aiming = !drivingVeh && !airDropping && (this.controller.isAiming || input.fireHeld);
    if (!this.matchEnded || this.shared) this.net.sendState({
      x: Number(this.controller.position.x.toFixed(2)),
      y: Number(this.controller.position.y.toFixed(2)),
      z: Number(this.controller.position.z.toFixed(2)),
      rotY: Number(this.localRig!.root.rotation.y.toFixed(2)),
      parachuting: airDropping,
      crouching: this.controller.isCrouching || this.controller.isProne,
      moving: this.controller.isMoving,
      aiming,
      zip: this.controller.onZip,
      pitch: aiming ? Number(this.controller.pitch.toFixed(2)) : 0,
      down: this.rescue.down,
      // Con 0 la sala lo daría por fuera; 1 es "fuera de juego por ahora"
      hp: this.returnUI.waiting || this.rescue.down ? 1 : this.vitals.hp > 0 ? Math.max(2, Math.round(this.vitals.hp)) : 0,
      score: this.kills,
      arm: this.vitals.shield > 0 ? this.vitals.armorLevel : 0,
      w: this.getActiveWeaponSlot().def.id,
    });

    if (this.shared) {
      this.vehicleSystem.follow(dt);
      this.vehSendTimer -= dt;
      if (this.vehSendTimer <= 0) {
        this.vehSendTimer = 0.1;
        const i = this.vehicleSystem.indexOfActive();
        if (i >= 0) this.shareVehicle(i, true);
      }
    }
    this.updateRemoteRigs(dt);
    this.updateTeam(dt);
    this.updateSteps(dt, airDropping || veh !== null || this.controller.droneMode);

    this.botManager.layoutTags(this.camera, this.teamHud.placed);
    this.updateDizzy(dt);
    this.combatHud.update(
      dt,
      this.controller.position.x,
      this.controller.position.z,
      this.controller.yaw,
      this.vitals,
      this.controller.droneMode ? 0 : this.throwables.smokeAt(this.camera.position),
      airDropping ? null : this.throwables.nearestDanger(this.controller.position),
    );
    this.adaptResolution(dt);
    this.hudElapsed += dt;
    if (this.hudElapsed >= 1 / 15) {
      this.renderHud(nearestLoot, vehiclePrompt, outsideZone, aliveTotal);
      this.hudElapsed = 0;
    }

    // Fog atmosférico costero suave sincronizado con el horizonte del skyDome
    const fog = this.scene.fog as THREE.Fog;
    if (fog) {
      const far = this.controller.isInPlane || this.camera.fov < 30; // con la mira se ve más lejos
      const haunted = this.wasOutside && this.zombies?.active; // con los Hacheros baja la neblina
      const targetNear = haunted ? 8 : far ? 65 : 36;
      const targetFar = haunted ? 58 : far ? 230 : 125;
      fog.near = THREE.MathUtils.damp(fog.near, targetNear, 6, dt);
      fog.far = THREE.MathUtils.damp(fog.far, targetFar, 6, dt);
    }

    // Mantener el cielo centrado en la cámara para horizonte infinito sin recortes poligonales
    this.skyDome.position.copy(this.camera.position);

    // Actualizar sombra falsa del jugador (posición, escala con altura y opacidad aérea)
    const showShadow = !this.controller.isInPlane && !veh && this.localRig!.root.visible;
    this.fakeShadow.visible = showShadow;
    if (showShadow) {
      const h = Math.max(0, this.controller.position.y);
      const baseScale = Math.max(0.28, 1 - h * 0.055);
      const airFade = this.controller.isAirborne ? 0.7 : 1.0;
      this.fakeShadow.position.set(
        this.controller.position.x,
        this.controller.isAirborne ? 0.08 : this.controller.position.y + 0.08, // por encima del asfalto y de las losas
        this.controller.position.z,
      );
      this.fakeShadow.scale.set(baseScale, baseScale, 1);
      (this.fakeShadow.material as THREE.MeshBasicMaterial).opacity = 0.55 * airFade;
    }

    if (this.returnUI.waiting) {
      // Mientras vuelves, la cámara sube y muestra dónde quedaste
      const p = this.controller.position;
      this.camera.position.set(p.x + Math.sin(this.controller.yaw) * 5, p.y + 3 + this.returnUI.elapsed * 2.4, p.z + Math.cos(this.controller.yaw) * 5);
      this.camera.lookAt(p);
    }
    if (this.out) {
      // Detrás de un compañero que siga en pie; el pulgar gira la vista
      const mate = [...this.mates()].find(([, rp]) => rp.hp > 0)?.[0];
      const p = this.vTmp.copy(this.remoteRigs.get(mate ?? '')?.root.position ?? this.controller.position);
      const { yaw } = this.controller;
      this.camera.position.set(p.x + Math.sin(yaw) * 5, p.y + 3.4, p.z + Math.cos(yaw) * 5);
      this.camera.lookAt(p.x, p.y + 1.4, p.z);
    }
    this.crowds = this.dropView.update(
      this.controller.isAirDropping() && !this.matchEnded,
      this.net.versus
        ? [...this.remoteRigs].filter(([id]) => this.foeId(id)).map(([, rig]) => rig.root.position)
        : this.botManager.fallingRivals(),
      this.camera,
    );
    this.renderer.render(this.scene, this.camera);
  };

  private renderHud(
    nearestLoot: LootItem | null,
    vehiclePrompt: string | null,
    outsideZone: boolean,
    aliveTotal: number,
  ): void {
    if (!this.controller || !this.settings) return;
    this.hud.update(
      this.hudElapsed,
      this.vitals,
      this.inv,
      this.missionZone.mission,
      this.missionZone.safeZone,
      outsideZone,
      nearestLoot,
      vehiclePrompt,
      this.controller.isInPlane,
      this.controller.isFreefalling,
      this.controller.isParachuting,
      this.controller.droneMode,
      this.controller.getDroneAltitude(),
      this.settings.appearance.name,
      this.kills,
      aliveTotal,
      this.net.versus ? [] : this.botManager.getAliveAllies(),
      this.mates(),
      this.fpsSmoothed,
    );

    this.combatHud.updatePanel(this.vitals, this.inv);
    this.minimap.render(
      this.controller.position.x,
      this.controller.position.z,
      this.controller.yaw,
      this.missionZone.safeZone,
      this.missionZone.getTargets(),
      this.lootSystem.getActiveItems(),
      this.botManager.getRadarBots(),
      this.onRadar(),
      this.planeActive ? { x: this.planePos.x, z: this.planePos.z } : null,
      this.crowds,
      this.myColor,
    );
  }

  /** Un tiro a la cabeza pega el doble; el casco lo rebaja. El chaleco absorbe según su nivel. */
  private applyDamageToPlayer(base: number, from?: THREE.Vector3, head = false): void {
    const dmg = head ? base * [2, 1.45, 1.1][this.vitals.helmetLevel] : base;
    this.hud.triggerDamageFlash();
    if (from) this.combatHud.hurtFrom(from.x, from.z);
    this.controller?.addShake(Math.min(0.5, dmg / 60));
    this.controls.buzz(dmg > 25 ? 55 : 28);
    this.recallDrone('¡Te atacan! El dron volvió');
    const before = this.vitals.hp;
    const absorbed = Math.min(this.vitals.shield, dmg * ARMOR[this.vitals.armorLevel].absorb);
    this.vitals.shield -= absorbed;
    this.vitals.hp -= dmg - absorbed;
    if (absorbed > 0 && this.vitals.shield <= 0) this.hud.showToast('¡Se rompió tu chaleco! Busca otro', 1.8);
    if (before >= 45 && this.vitals.hp < 45 && this.vitals.hp > 0 && this.inv.medkits > 0) {
      this.hud.showToast(this.controls.touchMode ? 'Vida baja: toca el botiquín verde' : 'Vida baja: presiona H para curarte', 2.6);
    }
    if (this.vitals.hp <= 0) {
      this.vitals.hp = 0;
      if (!this.someoneStanding()) return this.giveUp();
      this.letGo();
      this.rescue.fall();
    }
  }

  /** Con el dron arriba el cuerpo queda quieto y expuesto: ante un peligro se vuelve a él */
  private recallDrone(why: string): void {
    if (!this.controller!.droneMode) return;
    this.controller!.toggleDrone();
    this.hud.showToast(why, 2.4);
  }

  private async loadZombies(): Promise<void> {
    if (this.zombies) return;
    try {
      const { Zombies } = await import('./Zombies');
      if (this.zombies) return;
      this.rockets.hits = (from, to) => (this.zombies!.hitBy(from, to, 0.5, this.vTmp) < 0 ? Infinity : this.vTmp.distanceTo(from));
      this.zombies = new Zombies(this.scene, {
        hurt: (dmg, from) => {
          if (!this.canBeHurt()) return;
          this.controller!.grabbed = 0.7;
          this.applyDamageToPlayer(dmg, this.vFrom.set(from.x, from.y + 1.4, from.z));
        },
        sound: (kind, at) => soundFX.zombie(kind, at),
        smoke: (at) => {
          for (let i = 0; i < 14; i++) this.impactFX.slime(at.x, at.y + 0.1 + i * 0.1, at.z);
        },
        chased: () => this.hud.showToast('¡HACHEROS! Corre al área segura', 2.4),
        hitRemote: (to, i, d) => this.net.sendMatch({ type: 'zhit', to, i, d }),
      });
    } catch {
      // Sin señal: se juega sin ellos
    }
  }

  private updateZombies(dt: number, inVehicle: boolean): void {
    const zs = this.zombies;
    if (!zs) return;
    if (!this.zombieBox.checked) return zs.clear();
    const p = this.prey;
    const at = this.controller!.position;
    if (dt > 0) {
      p.vx = (at.x - p.pos.x) / dt;
      p.vz = (at.z - p.pos.z) / dt;
    }
    p.pos.copy(at);
    p.safe = !this.canBeHurt();
    p.driving = inVehicle ? Math.hypot(p.vx, p.vz) : 0;
    zs.fury = { facil: 0.6, dificil: 1, leyenda: 1.3 }[this.settings!.difficulty ?? 'dificil'];
    zs.update(dt, p, this.missionZone.safeZone, this.shared, this.mapData.colliders, this.mapData.surfaces);
    if (!this.shared) return;
    this.zombieSendIn -= dt;
    if (this.zombieSendIn > 0) return;
    this.zombieSendIn = 0.16;
    if (zs.active || this.zombieTold) this.net.sendMatch({ type: 'zomb', z: zs.snapshot() });
    this.zombieTold = zs.active;
    zs.keepOwners(this.net.getRemotePlayers());
  }

  /** Dónde cae cada rival. En una sala la semilla es la misma para todos y no cambia durante la partida */
  private dropRivals(seed: number): void {
    if (seed === this.dropSeed) return;
    this.dropSeed = seed;
    const C = this.mapData.colliders;
    this.botManager.placeRivals(rivalDrops(seed, 8, (x, z) => !blockedBy(x, z, 0, 0.6, C)));
  }

  /** Solo la primera vez en este aparato, y se descarga solo entonces */
  private async startPractice(): Promise<void> {
    const key = 'suburb_city_practica';
    try {
      if (localStorage.getItem(key)) return;
      const { Practice } = await import('../ui/Practice');
      if (!this.running || this.matchEnded || this.practice || this.net.versus) return;
      this.practice = new Practice(() => document.body.classList.contains('touch'), () => {
        this.practice = null;
        localStorage.setItem(key, '1');
      });
    } catch {
      // Sin almacenamiento o sin señal: se juega sin práctica
    }
  }

  /** ¿Queda un compañero, jugador o aliado, que pueda venir a levantarte? */
  private someoneStanding(): boolean {
    if (this.settings!.mode !== 'squad') return false;
    for (const rp of this.mates().values()) if (rp.hp > 1) return true;
    return this.botManager.getAliveAllies().length > 0;
  }

  /** Nadie te levantó, o no quisiste esperar: vuelves por el cable si te quedan regresos */
  private giveUp(): void {
    this.rescue.down = false;
    if (this.returnUI.left <= 0) {
      if (!this.net.versus) return this.endMatch(false);
      // Solo el servidor sabe si a tu bando le queda alguien: él avisa el final
      this.letGo();
      this.controls.setEnabled(false);
      this.out = true;
      this.vitals.hp = 0;
      this.localRig!.root.visible = false;
      return this.returnUI.watch();
    }
    this.letGo();
    this.controls.setEnabled(false);
    this.returnUI.start();
  }

  private letGo(): void {
    if (this.vehicleSystem.current) this.leaveVehicle();
    if (this.controller!.droneMode) this.controller!.toggleDrone();
    this.dropScope();
  }

  /** Heridos, quién levanta a quién y avisos de los compañeros */
  private updateTeam(dt: number): void {
    const { rescue, teamHud } = this;
    const me = this.controller!.position;
    const remotes = this.mates();
    let helper = '';
    let patient = '';
    for (const [id, rig] of this.remoteRigs) {
      const rp = remotes.get(id);
      if (!rp || (this.net.versus && rp.hp <= 0)) continue;
      const p = rig.root.position;
      if (rp.down) {
        if (this.canHelp() && closeEnough(me, p)) patient = id;
        else teamHud.mark(id, rp, p, this.camera);
      } else {
        teamHud.mark(id, rp, p, this.camera);
        if (rp.hp > 1 && !rp.parachuting && closeEnough(me, p)) helper = rp.name;
      }
    }
    if (rescue.down) {
      this.vitals.hp = 0; // la zona no baja de 5: herido sigue en 0
      helper ||= this.botManager.getAliveAllies().find((b) => closeEnough(me, b.pos))?.name ?? '';
      const end = rescue.update(dt, helper !== '');
      if (end === 'up') {
        this.vitals.hp = RESCUED_HP;
        this.landingGraceTimer = 2.5;
        soundFX.playMedkit();
        this.hud.showToast(`¡${helper} te levantó!`, 2.2);
      } else if (end === 'out' || !this.someoneStanding()) this.giveUp();
    }
    const done = remotes.get(rescue.help(dt, patient));
    if (done && !done.down && done.hp > 1) {
      soundFX.playMedkit();
      this.hud.showToast(`¡Levantaste a ${done.name}!`, 2.2);
    }
    teamHud.update(this.shared && remotes.size > 0 && !this.matchEnded, rescue, helper, remotes.get(patient)?.name ?? '', this.returnUI.left);
  }

  private canHelp(): boolean {
    return !this.rescue.down && this.vitals.hp > 0 && !this.controller!.isAirDropping() && !this.vehicleSystem.current;
  }

  /** A quién va a levantar el aliado más cercano */
  private rescueSpot(): THREE.Vector3 | null {
    if (this.rescue.down) return this.controller!.position;
    if (this.shared) {
      for (const [id, rp] of this.net.getRemotePlayers()) if (rp.down) return this.remoteRigs.get(id)?.root.position ?? null;
    }
    return null;
  }

  /** Vuelve con lo básico desde la torre de la zona A, ya colgado del cable hacia la cuadra */
  private returnByCable(): void {
    const line = this.mapData.ziplines[0];
    const c = this.controller!;
    this.controls.setEnabled(true);
    this.vitals.hp = this.vitals.maxHp;
    this.vitals.shield = Math.max(this.vitals.shield, ARMOR[1].max * 0.5);
    this.inv.reserveAmmo = Math.max(this.inv.reserveAmmo, 60);
    c.position.fromArray(line.a);
    c.yaw = Math.atan2(line.a[0] - line.b[0], line.a[2] - line.b[2]);
    c.pitch = 0.12;
    c.rideZip(line);
    this.landingGraceTimer = 4;
  }

  private endMatch(victory: boolean, title = ''): void {
    if (this.matchEnded || !this.settings) return;
    this.matchEnded = true;
    if (this.out || this.returnUI.waiting) this.returnUI.reset();
    this.rescue.down = false;
    this.controls.setEnabled(false);
    if (victory) soundFX.playBooyah();
    const avgFps = this.fpsSamples > 0 ? this.fpsAccum / this.fpsSamples : this.fpsSmoothed;
    const durationSec = Math.max(1, Math.round((performance.now() - this.matchStartTime) / 1000));
    this.hud.showMatchEnd(
      victory,
      this.settings.appearance.name,
      this.net.isConnected() && this.settings.mode === 'squad' ? this.settings.roomCode : '',
      this.kills,
      this.headshots,
      this.damageDealt,
      this.missionZone.mission.targetsCompleted,
      avgFps,
      this.glooUsedCount,
      this.droveVehicleInMatch,
      durationSec,
      title,
    );
  }

  /** El arma en mano y el chaleco que ese jugador lleva ahora */
  private dressRemote(rig: AvatarRig, rp: RemotePlayerState): void {
    const seen = rig.root.userData;
    if (rp.w && rp.w !== seen.weapon && rp.w in WEAPONS) {
      seen.weapon = rp.w;
      rig.weaponModel?.setWeapon(rp.w as WeaponId);
    }
    const arm = Math.min(2, rp.arm ?? 0);
    if (arm === (seen.arm ?? 0)) return;
    seen.arm = arm;
    if (seen.armor) rig.bodyGroup.remove(seen.armor);
    seen.armor = arm > 0 ? armorMesh(arm) : null;
    if (seen.armor) rig.bodyGroup.add(seen.armor);
  }

  private updateRemoteRigs(dt: number): void {
    const remotes = this.net.getRemotePlayers();
    const { versus } = this.net;
    const { foes } = this.botManager;
    foes.length = 0;
    for (const [, rig] of this.standingFoes()) foes.push(rig.root.position);
    for (const [id, rp] of remotes.entries()) {
      const rig = this.remoteRigs.get(id);
      if (!rig) continue;
      if (versus) rig.root.visible = rp.hp > 0;
      // Un compañero pegado a la cámara taparía todo
      rig.bodyGroup.visible = this.isFoe(rp) || this.vTmp.copy(rig.root.position).setY(rig.root.position.y + 1).distanceTo(this.camera.position) > 1.7;
      const { boxes, tag } = rig.root.userData;
      if (boxes) {
        const low = rp.crouching ? 1 : 0;
        const lift = rp.zip ? rig.bodyGroup.position.y : 0; // colgado del cable va más alto
        boxes[0].position.y = 0.75 - 0.18 * low + lift;
        boxes[1].position.y = 1.56 - 0.3 * low + lift;
        tag.position.y = 2.15 + lift;
        const max = this.camera.fov < 30 ? 0 : this.difficulty.enemyTags;
        tag.visible = rig.root.position.distanceToSquared(this.camera.position) < max * max;
      }
      rig.root.position.x += (rp.x - rig.root.position.x) * Math.min(1, dt * 10);
      rig.root.position.y += (rp.y - rig.root.position.y) * Math.min(1, dt * 10);
      rig.root.position.z += (rp.z - rig.root.position.z) * Math.min(1, dt * 10);
      rig.root.rotation.y = rp.rotY;
      this.dressRemote(rig, rp);
      const veh = this.vehicleSystem.drivenBy(id);
      const behind = this.vehicleSystem.withRider(id) ?? (veh?.back ? veh : undefined);
      const seated = behind ?? veh;
      if (seated) {
        this.vehicleSystem.getSeatWorldPosition(seated, behind ? 0 : 'driver', rig.root.position);
        if (!behind) rig.root.rotation.y = seated.rotY;
      }
      rig.animate({
        dt,
        speed: rp.moving && !seated ? 5.2 : 0,
        grounded: !rp.parachuting && !rp.zip,
        crouching: rp.crouching || Boolean(seated),
        prone: Boolean(rp.down) || (versus && rp.hp <= 1),
        freefall: false,
        parachuting: rp.parachuting,
        aiming: Boolean(rp.aiming),
        pitch: rp.pitch,
        cable: rp.zip ? this.cableYaw(rp) - rp.rotY : undefined,
        shooting: (this.remoteShooting.get(id) ?? 0) > performance.now(),
        leanStrafe: 0,
        leanForward: rp.moving ? 1 : 0,
      });
    }
  }

  /** Rumbo del cable del que va colgado ese jugador: el más cercano a él */
  private cableYaw({ x, z }: RemotePlayerState): number {
    let near = Infinity;
    let yaw = 0;
    for (const line of this.mapData.ziplines) {
      const { a, b } = line;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const t = THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz), 0, 1);
      const d = Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z);
      if (d >= near) continue;
      near = d;
      yaw = zipYaw(line);
    }
    return yaw;
  }

  /** Nadie se queda sin poder jugar: al agotar todo, llega munición a los 3 segundos */
  private updateEmptyAmmo(dt: number, airDropping: boolean): void {
    if (airDropping || this.matchEnded || this.inv.reserveAmmo > 0 || this.getActiveWeaponSlot().magAmmo > 0) {
      this.emptyTimer = 0;
      return;
    }
    const other = this.inv.activeSlot === 0 ? 1 : 0;
    if ((this.inv.slots[other]?.magAmmo ?? 0) > 0) {
      this.selectWeaponSlot(other);
      return;
    }
    if (this.emptyTimer === 0) this.hud.showToast('¡Sin balas! Llega munición en 3 segundos', 2.6);
    this.emptyTimer += dt;
    if (this.emptyTimer < 3) return;
    this.emptyTimer = 0;
    this.inv.reserveAmmo = 30;
    this.handleReload();
  }

  private handleReload(): void {
    const slot = this.getActiveWeaponSlot();
    if (slot.spare === 0 && slot.magAmmo === 0) {
      this.selectWeaponSlot(this.inv.activeSlot === 0 ? 1 : 0);
      this.hud.showToast('Sin cohetes: cambias de arma', 1.6);
      return;
    }
    if (this.reloadLeft > 0 || slot.magAmmo >= slot.def.magSize || (slot.spare ?? this.inv.reserveAmmo) <= 0) return;
    this.reloadLeft = slot.def.reloadTime;
    this.localRig?.weaponModel?.startReload(slot.def.reloadTime);
    soundFX.reload(false);
  }

  /** Las balas entran al terminar: recargar en mal momento tiene su riesgo */
  private updateReload(dt: number, interrupted: boolean): void {
    if (this.reloadLeft <= 0) return;
    const slot = this.getActiveWeaponSlot();
    this.reloadLeft -= dt;
    if (interrupted) this.reloadLeft = 0;
    else if (this.reloadLeft <= 0) {
      const take = Math.min(slot.def.magSize - slot.magAmmo, slot.spare ?? this.inv.reserveAmmo);
      slot.magAmmo += take;
      if (slot.spare !== undefined) slot.spare -= take;
      else this.inv.reserveAmmo -= take;
      soundFX.reload(true);
    }
    this.combatHud.setReload(this.reloadLeft > 0 ? 1 - this.reloadLeft / slot.def.reloadTime : -1);
  }

  private dropScope(): void {
    this.controls.clearAim();
    this.controller!.leaveScope(this.camera);
    this.combatHud.setScope(0, null, 1);
    this.combatHud.setAimLabel('');
    this.combatHud.setBlocked(false);
  }

  /** Lo que queda entre la cámara y el jugador no cuenta: el rayo de la mira empieza a su altura */
  private startRayAtPlayer(scoped: boolean): number {
    if (scoped) return 0;
    const { origin, direction } = this.raycaster.ray;
    const p = this.controller!.position;
    const n = Math.max(
      0,
      (p.x - origin.x) * direction.x + (p.y + 1.2 - origin.y) * direction.y + (p.z - origin.z) * direction.z,
    );
    origin.addScaledVector(direction, n);
    return n;
  }

  /** Punto real de salida de la bala: el arma asomada, o el cuerpo si el arma quedaría dentro de una pared */
  private gunPoint(scoped: boolean, out: THREE.Vector3): THREE.Vector3 {
    const c = this.controller!;
    const side = (scoped ? 0.12 : 0.34) + c.leanAmount * 0.56;
    this.vBody.set(c.position.x, c.position.y + c.getGunHeight(), c.position.z);
    out.set(this.vBody.x + Math.cos(c.yaw) * side, this.vBody.y, this.vBody.z - Math.sin(c.yaw) * side);
    return lineBlocked(this.vBody, out, this.mapData.colliders) ? out.copy(this.vBody) : out;
  }

  /** Mira telescópica, distancia al objetivo y cruz roja cuando hay un rival en el centro */
  private updateSights(dt: number, def: WeaponDef, scoped: boolean): void {
    const zoom = scoped ? 0.637 / Math.tan((def.scopeFovs![this.zoomLevel] * Math.PI) / 360) : 0;
    if (def.scopeFovs) this.combatHud.setAimLabel(scoped ? `${Math.round(zoom)}×` : '');
    else this.combatHud.setAimLabel('');
    this.aimProbe -= dt;
    if (this.aimProbe <= 0) {
      this.aimProbe = 0.07;
      this.raycaster.setFromCamera(this.vNdc.set(0, 0), this.camera);
      const near = this.startRayAtPlayer(scoped);
      const { origin, direction } = this.raycaster.ray;
      const wall = rayWorld(origin, direction, 170, this.mapData.colliders);
      const hit = this.raycaster.intersectObjects(this.hitTargets(), false)[0];
      this.vTo.copy(origin).addScaledVector(direction, wall);
      const undead = this.zombies && this.zombies.hitBy(origin, this.vTo, 0, this.vTmp) >= 0 ? this.vTmp.distanceTo(origin) : Infinity;
      const at = Math.min(undead, hit?.distance ?? Infinity);
      const seen = at < wall && (at === undead || !this.throwables.isSmokeBetween(origin, hit!.point));
      const reach = seen ? at : wall;
      this.gunPoint(scoped, this.vGun);
      this.vTo.copy(origin).addScaledVector(direction, reach).sub(this.vGun);
      const len = this.vTo.length();
      this.vTo.multiplyScalar(Math.max(0, len - 0.8) / Math.max(0.01, len)).add(this.vGun);
      const blocked = len > 1 && lineBlocked(this.vGun, this.vTo, this.mapData.colliders);
      this.combatHud.setBlocked(blocked);
      this.combatHud.setOnEnemy(seen && !blocked && at < def.range);
      this.aimDistance = seen ? at : wall < 170 ? wall : null;
      this.controller!.aimDistance = near + reach;
    }
    this.combatHud.setScope(zoom, this.aimDistance, 1 - Math.max(0, this.fireCooldown) / def.fireRate);
  }

  private updateDizzy(dt: number): void {
    this.dizzyTimer -= dt;
    if (this.dizzyTimer > 0) return;
    this.dizzyTimer = 0.12;
    for (const b of this.botManager.getAliveBots()) {
      if (b.mind.blind > 0) this.impactFX.dizzy(b.pos.x, b.pos.y + 2, b.pos.z);
    }
  }

  private handleMedkit(): void {
    if (this.inv.medkits <= 0) {
      this.hud.showToast('No tienes botiquines disponibles', 1.6);
      return;
    }
    if (this.vitals.hp >= this.vitals.maxHp) {
      this.hud.showToast('Tu vida ya está al 100%', 1.4);
      return;
    }
    this.inv.medkits -= 1;
    this.vitals.hp = Math.min(this.vitals.maxHp, this.vitals.hp + 55);
    soundFX.playMedkit();
    this.hud.showToast('¡Botiquín aplicado! +55 Vida', 1.8);
  }

  private handleGroundSlamImpact(): void {
    if (!this.controller) return;
    const pos = this.controller.position;
    this.impactFX.powerBurst(pos, 'slam');
    soundFX.playSlam();
    this.hud.showToast('💥 ¡GOLPE AÉREO! Onda expansiva en el barrio', 1.6);

    this.controller.addShake(0.5);
    this.damageArea(pos.x, pos.y, pos.z, 5, 52, 0.46, 'Golpe Aéreo', 'slam', false);
  }

  /**
   * Daño en área a los rivales: baja del máximo en el centro a `edge` veces el máximo en el borde.
   * Con `cover`, una pared, un auto o un muro de zinc de por medio protege.
   */
  private damageArea(
    x: number, y: number, z: number, radius: number, max: number, edge: number, label: string, code: string, cover: boolean,
  ): void {
    this.vBurstPos.set(x, y + 0.35, z);
    this.zombies?.blast(this.vBurstPos, radius, max * 1.2);
    for (const bot of this.botManager.getAliveBots()) {
      if (bot.isAlly) continue;
      this.vEnd.set(bot.pos.x, bot.pos.y + 0.95, bot.pos.z);
      const d = this.vEnd.distanceTo(this.vBurstPos);
      if (d > radius || (cover && lineBlocked(this.vBurstPos, this.vEnd, this.mapData.colliders))) continue;
      const index = this.botManager.indexOf(bot.id);
      const dmg = this.botManager.mitigate(index, max * (edge + (1 - edge) * (1 - d / radius)), false);
      if (this.shared) this.net.sendMatch({ type: 'hit', i: index, dmg, head: false, w: code });
      this.vEnd.y += 0.4;
      this.landHit(bot, index, dmg, false);
      if (!this.shared && this.botManager.damageBot(bot.id, dmg)?.eliminated) {
        this.onBotDown(bot, false, label, this.settings!.appearance.name, true);
      }
    }
    for (const [id, rig] of this.standingFoes()) {
      this.vEnd.copy(rig.root.position);
      this.vEnd.y += 0.95;
      const d = this.vEnd.distanceTo(this.vBurstPos);
      if (d > radius || (cover && lineBlocked(this.vBurstPos, this.vEnd, this.mapData.colliders))) continue;
      const dmg = Math.round(max * (edge + (1 - edge) * (1 - d / radius)));
      this.net.sendMatch({ type: 'vs_hit', to: id, dmg, w: code });
      this.vEnd.y += 0.4;
      this.showHit(dmg, false, false);
    }
  }

  /** Lo que se ve y se oye al acertarle a un rival; `vEnd` es el punto del impacto */
  private landHit(bot: BotEntity, index: number, dmg: number, head: boolean): void {
    this.showHit(dmg, head, bot.armor > (head ? 1 : 0));
    this.botManager.alert(index, this.controller!.position);
  }

  private showHit(dmg: number, head: boolean, armored: boolean): void {
    this.damageDealt += dmg;
    soundFX.hit(head);
    this.combatHud.hit();
    this.hud.triggerHitmarker(head);
    this.projectDamageNumber(this.vEnd, dmg, head);
    this.impactFX.impact(this.vEnd, armored ? 'gloo' : 'player');
  }

  /** Pasa a la siguiente bomba que tengas (tecla X) */
  private cycleThrowable(): void {
    const at = THROWABLE_ORDER.indexOf(this.inv.activeThrowable);
    for (let i = 1; i <= THROWABLE_ORDER.length; i++) {
      const k = THROWABLE_ORDER[(at + i) % THROWABLE_ORDER.length];
      if (this.inv.throwables[k] > 0) return this.pickThrowable(k);
    }
  }

  private pickThrowable(k: ThrowableType): void {
    this.inv.activeThrowable = k;
    this.hud.showToast(`${THROWABLES[k].name} (${this.inv.throwables[k]})`, 1.2);
  }

  private pickNextAvailableThrowable(): void {
    const next = THROWABLE_ORDER.find((k) => this.inv.throwables[k] > 0);
    if (next) this.inv.activeThrowable = next;
  }

  private readonly rocketTrail = (p: THREE.Vector3): void => this.combatFX.rocketTrail(p);
  private readonly wreckSmoke = (p: THREE.Vector3): void => this.combatFX.wreckSmoke(p);

  private readonly onThrowEvent = (ev: ThrowEvent): void => {
    this.vBurstPos.set(ev.x, ev.y, ev.z);
    this.impactFX.burst(this.vBurstPos, ev.kind);
    const floorY = groundAt(ev.x, ev.z, ev.y, this.mapData.surfaces);
    this.combatFX.blast(ev.x, ev.y, ev.z, ev.kind, ev.radius, floorY);
    const me = this.controller!;
    const mine = !ev.remote && ev.ownerId !== RIVAL_OWNER;

    if (ev.kind === 'humo') {
      soundFX.playSmoke(this.vBurstPos);
      return;
    }
    if (ev.kind === 'cegadora') {
      soundFX.blast('cegadora', this.vBurstPos);
      this.blindPlayer(ev);
      if (!mine) return;
      const n = this.botManager.blindAround(ev.x, ev.y, ev.z, ev.radius, this.mapData.colliders, 4);
      if (n > 0) this.hud.showToast(n === 1 ? '¡1 rival cegado! Atácalo' : `¡${n} rivales cegados! Atácalos`, 1.8);
      return;
    }
    if (ev.kind === 'granada') {
      soundFX.blast('granada', this.vBurstPos);
      const near = me.position.distanceTo(this.vBurstPos);
      if (!me.isAirDropping()) me.addShake(Math.max(0, 1 - near / 26));
      this.botManager.hear(this.vBurstPos, 40);
      // La granada propia o rival también te alcanza si no te cubres; la de un compañero no
      if (!ev.remote && near < ev.radius && this.canBeHurt()) {
        this.vTo.copy(me.position);
        this.vTo.y += me.getBodyHeight();
        this.vFrom.copy(this.vBurstPos);
        this.vFrom.y += 0.35;
        if (!lineBlocked(this.vFrom, this.vTo, this.mapData.colliders)) {
          this.applyDamageToPlayer(ev.maxDamage * (mine ? 0.45 : 0.7) * (1 - (near / ev.radius) * 0.75), this.vFrom);
        }
      }
    } else soundFX.playSplash(this.vBurstPos);

    if (!mine) return;
    this.damageArea(ev.x, ev.y, ev.z, ev.radius, ev.maxDamage, ev.kind === 'globo' ? 0.65 : 0.3, THROWABLES[ev.kind].name, ev.kind, true);
    if (ev.kind !== 'granada') return;
    for (const id of this.glooSystem.wallsNear(ev.x, ev.z, 4)) {
      this.glooSystem.damageWall(id, 130, this.mapData.colliders);
      if (this.shared) this.net.sendMatch({ type: 'gloo_hit', id, dmg: 130 });
    }
  };

  /** La cegadora molesta más si la estás mirando de cerca */
  private blindPlayer(ev: ThrowEvent): void {
    const cam = this.camera.position;
    const d = cam.distanceTo(this.vBurstPos);
    if (d > ev.radius * 1.6 || this.controller!.isAirDropping()) return;
    this.vTo.subVectors(this.vBurstPos, cam).normalize();
    const facing = this.vTo.dot(this.camera.getWorldDirection(this.vShotDir));
    if (facing < 0.25 || lineBlocked(cam, this.vBurstPos, this.mapData.colliders)) return;
    const k = facing * (1 - d / (ev.radius * 2));
    const own = !ev.remote && ev.ownerId !== RIVAL_OWNER ? 0.5 : 1; // la propia molesta la mitad
    this.combatHud.blind((0.45 + k * 0.5) * own, (0.8 + k * 1.5) * own);
  }

  private handleFire(): void {
    const slot = this.getActiveWeaponSlot();
    if (slot.magAmmo <= 0) {
      this.fireCooldown = 0.45;
      soundFX.empty();
      this.handleReload();
      return;
    }

    const w = slot.def;
    const melee = w.category === 'ME';
    if (!melee) slot.magAmmo -= 1;
    this.fireCooldown = Math.min(0, this.fireCooldown) + w.fireRate;

    this.stance.aiming = this.controller!.isAiming;
    this.stance.crouching = this.controller!.isCrouching;
    this.stance.prone = this.controller!.isProne;
    this.stance.moving = this.controller!.isMoving;
    this.stance.sprinting = this.controller!.isSprinting;
    this.stance.airborne = this.controller!.isAirborne;
    this.weaponHandling.onShot(this.stance);
    this.localRig?.weaponModel?.onShot();
    soundFX.shot(w.id);
    this.controller!.addShake(w.category === 'SR' ? 0.5 : w.category === 'SG' ? 0.42 : melee ? 0.05 : 0.12);
    const scoped = this.camera.fov < 30;

    if (this.localRig?.weaponModel) {
      this.localRig.root.updateMatrixWorld(true);
      this.localRig.weaponModel.muzzle.getWorldPosition(this.vStart);
    } else {
      this.vRight.set(Math.cos(this.controller!.yaw), 0, -Math.sin(this.controller!.yaw));
      this.vStart.set(
        this.controller!.position.x + this.vRight.x * 0.34,
        this.controller!.position.y + (this.controller!.isProne ? 0.55 : this.controller!.isCrouching ? 1.05 : 1.38),
        this.controller!.position.z + this.vRight.z * 0.34,
      );
    }
    this.camera.getWorldDirection(this.vShotDir);
    this.vRight.set(Math.cos(this.controller!.yaw), 0, -Math.sin(this.controller!.yaw));
    if (scoped) {
      // Desde la mira el arma no se ve: la bala sale justo debajo del ojo
      this.vStart.copy(this.camera.position).addScaledVector(this.vShotDir, 1.6);
      this.vStart.y -= 0.22;
    } else if (!melee) {
      this.impactFX.muzzle(this.vStart, w.color, this.vShotDir);
      this.combatFX.flash(this.vStart, w.id);
      this.vMuzzle.copy(this.vStart).addScaledVector(this.vShotDir, -0.6);
      this.impactFX.casing(this.vMuzzle, this.vRight.x, this.vRight.z, w.category === 'SR' || w.category === 'SG');
    }

    if (w.id === 'rompelatas') {
      this.fireRocket(w, scoped);
      return;
    }

    const botTargets = this.hitTargets();
    const missionTargets = this.missionZone.getHitMeshes();
    const glooTargets = this.glooSystem.getHitObjects();

    const effectiveSpread = this.weaponHandling.getSpread(this.stance);
    this.gunPoint(scoped, this.vGun);
    const sharedHits = new Map<number | string, { dmg: number; head: boolean }>();
    this.vLastEnd.copy(this.vStart);

    for (let p = 0; p < w.pellets; p++) {
      // Cono redondo: igual de ancho que de alto en cualquier pantalla
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * effectiveSpread * 0.6;
      this.vNdc.set((Math.cos(ang) * rad) / this.camera.aspect, Math.sin(ang) * rad);
      this.raycaster.setFromCamera(this.vNdc, this.camera);

      this.startRayAtPlayer(scoped);
      if (melee) this.aimSlash(botTargets, w.range);
      const botHits = this.raycaster.intersectObjects(botTargets, false);
      const missionHits = this.raycaster.intersectObjects(missionTargets, false);
      const glooHits = this.raycaster.intersectObjects(glooTargets, true);

      const ray = this.raycaster.ray;
      let bestDist = w.range;
      this.vEnd.copy(ray.origin).addScaledVector(ray.direction, w.range);
      let hitKind: 'none' | 'world' | 'gloo' | 'mission' | 'bot' | 'zombie' = 'none';
      let zombie = -1;
      let bestObj: THREE.Object3D | null = null;

      const worldDist = rayWorld(ray.origin, ray.direction, w.range, this.mapData.colliders);
      if (worldDist < bestDist) {
        bestDist = worldDist;
        this.vEnd.copy(ray.origin).addScaledVector(ray.direction, worldDist);
        hitKind = 'world';
      }
      if (glooHits.length > 0 && glooHits[0].distance < bestDist) {
        bestDist = glooHits[0].distance;
        this.vEnd.copy(glooHits[0].point);
        hitKind = 'gloo';
        bestObj = glooHits[0].object;
      }
      if (missionHits.length > 0 && missionHits[0].distance < bestDist + 0.6) {
        bestDist = missionHits[0].distance;
        this.vEnd.copy(missionHits[0].point);
        hitKind = 'mission';
        bestObj = missionHits[0].object;
      }
      if (botHits.length > 0 && botHits[0].distance < bestDist) {
        bestDist = botHits[0].distance;
        this.vEnd.copy(botHits[0].point);
        hitKind = 'bot';
        bestObj = botHits[0].object;
      }

      if (this.zombies) {
        this.vTo.copy(ray.origin).addScaledVector(ray.direction, bestDist);
        zombie = this.zombies.hitBy(ray.origin, this.vTo, melee ? 0.35 : 0, this.vTmp);
        if (zombie >= 0) {
          this.vEnd.copy(this.vTmp);
          hitKind = 'zombie';
        }
      }

      // La mira elige el punto; la bala viaja desde el arma y se queda en lo primero que encuentre
      this.vTo.copy(this.vEnd).sub(this.vGun);
      const travel = this.vTo.length();
      this.vTo.multiplyScalar(1 / Math.max(0.01, travel));
      let stop = rayWorld(this.vGun, this.vTo, travel, this.mapData.colliders);
      this.raycaster.set(this.vGun, this.vTo);
      const wallOfGloo = this.raycaster.intersectObjects(glooTargets, true)[0];
      const glooFirst = wallOfGloo !== undefined && wallOfGloo.distance < stop;
      if (glooFirst) stop = wallOfGloo.distance;
      bestDist = travel;
      if (stop < travel - (hitKind === 'mission' ? 0.6 : 0.1)) {
        bestDist = stop;
        this.vEnd.copy(this.vGun).addScaledVector(this.vTo, stop);
        hitKind = glooFirst ? 'gloo' : 'world';
        bestObj = glooFirst ? wallOfGloo.object : null;
      }

      if (!melee) this.combatFX.tracer(this.vStart, this.vEnd, w.id);
      this.vLastEnd.copy(this.vEnd);

      if (hitKind === 'bot' && bestObj) {
        const foe = bestObj.userData?.foe as string | undefined;
        const botId = bestObj.userData?.botId as string;
        const isHead = Boolean(bestObj.userData?.isHead);
        const index = this.botManager.indexOf(botId);
        // Lejos del alcance ideal del arma, la bala pierde hasta la mitad de su fuerza
        const fall = 1 - 0.5 * THREE.MathUtils.clamp((bestDist - w.falloff) / Math.max(1, w.range - w.falloff), 0, 1);
        const raw = (isHead ? w.headshotDamage : w.damage) * fall;
        const dmg = foe ? Math.round(raw) : this.botManager.mitigate(index, raw, isHead);
        if (this.shared) {
          const h = sharedHits.get(foe ?? index) ?? { dmg: 0, head: false };
          h.dmg += dmg;
          h.head = h.head || isHead;
          sharedHits.set(foe ?? index, h);
        }
        if (foe) {
          this.showHit(dmg, isHead, (this.net.getRemotePlayers().get(foe)?.arm ?? 0) > 0);
          continue;
        }
        const res = this.shared
          ? { bot: this.botManager.getBot(index)!, eliminated: false }
          : this.botManager.damageBot(botId, dmg);
        if (res) {
          this.landHit(res.bot, index, dmg, isHead);
          if (res.eliminated) {
            this.onBotDown(res.bot, isHead, w.name, this.settings!.appearance.name, true);
          }
        }
      } else if (hitKind === 'zombie') {
        const head = this.zombies!.isHead(zombie, this.vEnd);
        const dmg = Math.round(head ? w.headshotDamage : w.damage);
        soundFX.hit(head);
        this.hud.triggerHitmarker(head);
        this.projectDamageNumber(this.vEnd, dmg, head);
        this.impactFX.impact(this.vEnd, 'gloo');
        this.zombies!.damage(zombie, dmg);
      } else if (hitKind === 'mission' && bestObj) {
        const targetId = bestObj.userData?.missionTargetId as string | undefined;
        if (targetId) {
          const done = this.missionZone.markTargetCompleted(targetId);
          if (done) {
            soundFX.playElimination();
            this.hud.showToast(`¡Objetivo completado: ${done.label}!`, 2.4);
          }
        }
        this.impactFX.impact(this.vEnd, 'gloo');
      } else if (hitKind === 'gloo' && bestObj) {
        const glooId = bestObj.userData?.glooId as string | undefined;
        if (glooId) {
          this.glooSystem.damageWall(glooId, w.damage, this.mapData.colliders);
          if (this.shared) this.net.sendMatch({ type: 'gloo_hit', id: glooId, dmg: w.damage });
        }
        this.impactFX.impact(this.vEnd, 'gloo');
        soundFX.impact('metal', this.vEnd);
      } else if (hitKind === 'world') {
        this.impactFX.impact(this.vEnd, 'world');
        const tag = melee ? 'wall' : this.combatFX.bulletMark(this.vEnd, this.mapData.colliders, w.category === 'SR');
        if (p === 0) this.impactSound(tag, this.vEnd);
      }
    }

    if (!this.shared || this.isHost) this.botManager.incoming(this.controller!.position, this.vLastEnd, w.category === 'SR' ? 70 : melee ? 6 : 45);
    if (this.shared) {
      this.net.sendMatch({ type: 'shot', f: this.pack(this.vStart), t: this.pack(this.vLastEnd), w: w.id });
      for (const [i, h] of sharedHits) {
        const hit = { dmg: h.dmg, head: h.head, w: w.id };
        this.net.sendMatch(typeof i === 'string' ? { type: 'vs_hit', to: i, ...hit } : { type: 'hit', i, ...hit });
      }
    }
  }

  /** El tajo busca solo al rival que tienes delante, al alcance del brazo */
  private aimSlash(targets: THREE.Object3D[], reach: number): void {
    const { ray } = this.raycaster;
    ray.origin.copy(this.vGun);
    let best = reach;
    this.vShotDir.copy(ray.direction);
    for (const t of targets) {
      if (t.userData.isHead) continue; // busca el cuerpo; a la cabeza solo si apuntas tú
      t.getWorldPosition(this.vTo).sub(this.vGun);
      const d = this.vTo.length();
      if (d >= best || this.vTo.dot(this.vShotDir) < d * 0.55) continue;
      best = d;
      ray.direction.copy(this.vTo).divideScalar(Math.max(0.01, d));
    }
  }

  /** El cohete va del arma a lo que marca la cruz, y el tubo se recarga solo */
  private fireRocket(w: WeaponDef, scoped: boolean): void {
    this.raycaster.setFromCamera(this.vNdc.set(0, 0), this.camera);
    this.startRayAtPlayer(scoped);
    const { origin, direction } = this.raycaster.ray;
    this.vEnd.copy(origin).addScaledVector(direction, Math.min(w.range, rayWorld(origin, direction, w.range, this.mapData.colliders)));
    if (this.vehicleSystem.hitBy(origin, this.vEnd, 1.2, this.friendly, this.vRocket) >= 0) this.vEnd.copy(this.vRocket);
    // Pegado a una pared la boca del tubo la atraviesa: entonces sale desde el hombro
    this.gunPoint(scoped, this.vGun);
    if (lineBlocked(this.vGun, this.vStart, this.mapData.colliders)) this.vStart.copy(this.vGun);
    this.rockets.launch(this.vStart, this.vEnd, w.range, true, this.mapData.colliders);
    if (this.shared) this.net.sendMatch({ type: 'shot', f: this.pack(this.vStart), t: this.pack(this.vEnd), w: w.id });
    this.handleReload();
  }

  private projectDamageNumber(worldPos: THREE.Vector3, amount: number, headshot: boolean): void {
    this.vProj.copy(worldPos).project(this.camera);
    if (this.vProj.z > 1) return;
    const x = (this.vProj.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.vProj.y * 0.5 + 0.5) * window.innerHeight;
    this.hud.spawnDamageNumber(x, y, amount, headshot);
  }

  private buildPlaneMesh(): { group: THREE.Group; propL: THREE.Mesh; propR: THREE.Mesh } {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({ color: '#334155' });
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
    const propMat = new THREE.MeshBasicMaterial({ color: '#e2e8f0' });

    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.5, 13.5), bodyMat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.45, 3.2, 6), stripeMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 8.2;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.35, 3.2), bodyMat);
    wings.position.set(0, 0.4, 0.8);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.2, 2.6), stripeMat);
    tailFin.position.set(0, 2.0, -5.8);
    const tailWing = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.28, 1.6), bodyMat);
    tailWing.position.set(0, 0.8, -5.8);

    const propGeo = new THREE.BoxGeometry(2.6, 0.22, 0.1);
    const propL = new THREE.Mesh(propGeo, propMat);
    propL.position.set(-4.5, 0.4, 2.5);
    const propR = new THREE.Mesh(propGeo, propMat);
    propR.position.set(4.5, 0.4, 2.5);

    group.add(fuselage, nose, wings, tailFin, tailWing, propL, propR);
    return { group, propL, propR };
  }
}
