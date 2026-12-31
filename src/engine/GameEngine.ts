import * as THREE from 'three';
import { WEAPONS } from '../config/constants';
import { LootItem, MatchSettings, PlayerInventory, PlayerVitals, RemotePlayerState, ThrowableType } from '../types/game';
import { AvatarRig, buildAvatar, createFakeShadow, disposeAvatarCaches } from './AvatarBuilder';
import { BotEntity, BotFireEvent, BotManager, RemoteTarget } from './BotManager';
import { GlooWallSystem } from './GlooWallSystem';
import { rayWorld } from './groundSafety';
import { ImpactFX } from './ImpactFX';
import { LootSystem } from './LootSystem';
import { disposeTree, mergeStatic } from './mergeStatic';
import { MissionSafeZone } from './MissionSafeZone';
import { PlayerController } from './PlayerController';
import { getSkyGradientTexture } from './ProceduralTextures';
import { soundFX } from './SoundFX';
import { buildSuburbMap, MapBuildResult } from './SuburbMapBuilder';
import { ThrowEvent, ThrowableSystem } from './ThrowableSystem';
import { VehicleSystem } from './VehicleSystem';
import { Stance, WeaponHandling } from './WeaponHandling';
import { WeaponSounds } from './WeaponSounds';
import { MatchMessage, MultiplayerClient } from '../net/MultiplayerClient';
import { HudUI } from '../ui/HudUI';
import { MinimapUI } from '../ui/MinimapUI';
import { TouchControls } from '../ui/TouchControls';

/** Tramo del vuelo en que se puede saltar: del Callejón de Chambers (tu bando) hasta La 19 (rivales) */
const PLANE_FIRST = 0.05;
const PLANE_LAST = 0.75;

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
  private weaponHandling = new WeaponHandling();
  private weaponSounds = new WeaponSounds(() => soundFX.getContext());
  private throwables = new ThrowableSystem();
  private impactFX = new ImpactFX();
  private controls: TouchControls;
  private minimap = new MinimapUI();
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
  private readonly planeStart = new THREE.Vector3(-78, 38, 12);
  private readonly planeEnd = new THREE.Vector3(74, 38, 0);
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
  private kills = 0;
  private headshots = 0;
  private damageDealt = 0;
  private glooUsedCount = 0;
  private droveVehicleInMatch = false;
  private matchStartTime = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private emptyTimer = 0;

  private bolts: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
  private freeBolts: THREE.Mesh[] = [];
  private readonly boltGeo = new THREE.SphereGeometry(0.11, 5, 5);
  private readonly boltMats = new Map<string, THREE.MeshBasicMaterial>();
  private raycaster = new THREE.Raycaster();
  private readonly vProj = new THREE.Vector3();
  private readonly vFrom = new THREE.Vector3();
  private readonly vTo = new THREE.Vector3();
  private readonly vRight = new THREE.Vector3();
  private readonly vStart = new THREE.Vector3();
  private readonly vEnd = new THREE.Vector3();
  private readonly vLastEnd = new THREE.Vector3();
  private readonly vShotDir = new THREE.Vector3();
  private readonly vThrowOrigin = new THREE.Vector3();
  private readonly vBurstPos = new THREE.Vector3();
  private readonly vNdc = new THREE.Vector2();

  private vitals: PlayerVitals = { hp: 100, maxHp: 100, shield: 35, maxShield: 100 };
  private inv: PlayerInventory = {
    slots: [{ def: WEAPONS.m4_suburbio, magAmmo: WEAPONS.m4_suburbio.magSize }, null],
    activeSlot: 0,
    reserveAmmo: 90,
    medkits: 2,
    glooWalls: 2,
    bagLevel: 1,
    maxAmmoCapacity: 140,
    throwables: { globo: 3, pintura: 2, humo: 2 },
    activeThrowable: 'globo',
  };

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
    this.scene.add(this.vehicleSystem.group);
    this.scene.add(this.throwables.group);
    this.scene.add(this.impactFX.group);
    this.minimap.setMapData(this.mapData.buildingsForMinimap, this.mapData.pois, this.mapData.minimapBase);

    // Construir avión táctico de despliegue
    const builtPlane = this.buildPlaneMesh();
    this.planeGroup = builtPlane.group;
    this.planePropL = builtPlane.propL;
    this.planePropR = builtPlane.propR;
    this.planeGroup.visible = false;
    this.scene.add(this.planeGroup);

    this.controls = new TouchControls(this.canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  public selectWeaponSlot(slot: 0 | 1): void {
    if (!this.inv.slots[slot]) return;
    this.inv.activeSlot = slot;
    const def = this.inv.slots[slot]!.def;
    this.weaponHandling.setWeapon(def);
    this.localRig?.weaponModel?.setWeapon(def.id);
    this.localRig?.weaponModel?.startSwap();
    this.weaponSounds.reload(def.id);
    this.hud.showToast(`Equipado: ${def.name}`, 1.3);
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
    this.localRig = buildAvatar(settings.appearance, false);
    this.scene.add(this.localRig.root);
    this.controller = new PlayerController(this.localRig);

    this.vitals = { hp: 100, maxHp: 100, shield: 35, maxShield: 100 };
    this.inv = {
      slots: [{ def: WEAPONS.m4_suburbio, magAmmo: WEAPONS.m4_suburbio.magSize }, null],
      activeSlot: 0,
      reserveAmmo: 120,
      medkits: 2,
      glooWalls: 2,
      bagLevel: 1,
      maxAmmoCapacity: 140,
      throwables: { globo: 3, pintura: 2, humo: 2 },
      activeThrowable: 'globo',
    };
    this.weaponHandling.setWeapon(WEAPONS.m4_suburbio);
    this.localRig.weaponModel?.setWeapon(WEAPONS.m4_suburbio.id);
    this.throwables.reset();
    this.impactFX.reset();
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

    this.onMatchLost(); // se vuelve a compartir cuando el servidor confirme la sala
    this.lootSystem.spawnAll(this.mapData.lootSpawns);
    this.missionZone.reset(this.mapData.missionSpots);
    this.botManager.spawnBots(this.mapData.botSpawns, settings.mode);
    this.vehicleSystem.spawnAll(this.mapData.vehicleSpawns);

    // Iniciar vuelo del avión táctico sobre Guayaquil
    this.planeProgress = PLANE_FIRST;
    this.planeActive = true;
    this.planePos.lerpVectors(this.planeStart, this.planeEnd, this.planeProgress);
    this.planeGroup.position.copy(this.planePos);
    this.planeGroup.lookAt(this.planeEnd);
    this.planeGroup.visible = true;
    this.controller.startInPlane(this.planePos);

    this.net.joinRoom(settings.roomCode, settings.mode, settings.appearance);
    this.controls.setEnabled(true);
    this.hud.show();
    this.hud.showToast(`Avión sobre el Callejón de Chambers • ¡Salta con tu bando y ataca La 19!`, 3.4);

    this.running = true;
    this.lastTime = performance.now();
    cancelAnimationFrame(this.rafId);
    this.loop();
  }

  public stopMatch(): void {
    this.running = false;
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
    disposeAvatarCaches();
  }

  public dispose(): void {
    this.stopMatch();
    this.throwables.dispose();
    this.impactFX.dispose();
    this.boltGeo.dispose();
    for (const m of this.boltMats.values()) m.dispose();
    this.boltMats.clear();
  }

  /** Sin servidor en tiempo real, la partida sigue completa en este celular. */
  public onMatchLost(): void {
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
        msg.hp.forEach((hp: number, i: number) => this.botManager.setHp(i, hp));
        this.missionZone.syncZone(msg.elapsed);
        const targets = this.missionZone.getTargets();
        for (const i of msg.objectives) if (targets[i]) this.missionZone.markTargetCompleted(targets[i].id, true);
        this.missionZone.onTargetDone = (i) => this.net.sendMatch({ type: 'objective', i });
        this.hud.teamScore = msg.score;
        for (const i of msg.loot) this.lootSystem.removeShared(i);
        msg.vehicles.forEach((v: any, i: number) => {
          if (v) this.vehicleSystem.setRemote(i, v.x, v.y, v.z, v.r, v.by === this.net.getLocalId() ? '' : v.by);
        });
        for (const w of msg.walls) this.addSharedWall(w);
        this.setHost(msg.host);
        break;
      }
      case 'host':
        if (this.shared) this.setHost(msg.id);
        break;
      case 'bots':
        if (this.shared && !this.isHost) this.botManager.applySnapshot(msg.b);
        break;
      case 'bot_shot':
        if (!this.shared) return;
        this.spawnBolt(this.vFrom.fromArray(msg.f), this.vTo.fromArray(msg.t), '#fb7185');
        if (msg.hit && msg.to === this.net.getLocalId() && this.canBeHurt()) this.applyDamageToPlayer(7);
        break;
      case 'shot': {
        const w = WEAPONS[msg.w as keyof typeof WEAPONS];
        if (!w) return;
        this.spawnBolt(this.vFrom.fromArray(msg.f), this.vTo.fromArray(msg.t), w.color);
        this.remoteShooting.set(msg.id, performance.now() + 250);
        break;
      }
      case 'bot_hp': {
        if (!this.shared) return;
        this.hud.teamScore = msg.score;
        const bot = this.botManager.getBot(msg.i);
        if (!bot || !this.botManager.setHp(msg.i, msg.hp)) return;
        const mine = msg.by === this.net.getLocalId();
        const weapon = WEAPONS[msg.w as keyof typeof WEAPONS]?.name ?? '';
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
        if (this.shared) this.vehicleSystem.setRemote(msg.i, msg.x, msg.y, msg.z, msg.r, msg.by);
        break;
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
    this.net.sendMatch({ type: 'veh', i, x: r(v.pos.x), y: r(v.pos.y), z: r(v.pos.z), r: r(v.rotY), on });
  }

  private leaveVehicle(): void {
    const i = this.vehicleSystem.indexOfActive();
    const prevVeh = this.vehicleSystem.getActiveVehicle();
    const exitPos = this.vehicleSystem.exitVehicle(this.mapData.colliders, this.mapData.surfaces);
    if (!exitPos) return;
    if (prevVeh) {
      this.botManager.disembarkAll(prevVeh.pos, this.mapData.colliders, this.mapData.surfaces);
    }
    this.controller!.position.copy(exitPos);
    this.localRig!.root.visible = true;
    this.shareVehicle(i, false);
  }

  private setHost(id: string): void {
    this.isHost = id === this.net.getLocalId();
    this.botManager.onSharedDamage = (i, dmg) => {
      if (this.isHost) this.net.sendMatch({ type: 'hit', i, dmg, auto: true });
    };
  }

  private canBeHurt(): boolean {
    return !this.matchEnded && this.landingGraceTimer <= 0 && !this.controller!.isAirDropping();
  }

  private onBotDown(bot: BotEntity, isHead: boolean, weapon: string, killer: string, mine: boolean): void {
    this.hud.pushKillFeed(killer, bot.name, weapon, isHead);
    if (!mine) return;
    this.kills += 1;
    if (isHead) this.headshots += 1;
    soundFX.playElimination();
    this.lootSystem.spawnDeathDrop(bot.pos.x, bot.pos.y, bot.pos.z);
    this.hud.showToast(isHead ? `¡HEADSHOT! Eliminaste a ${bot.name}` : `Eliminaste a ${bot.name}`, 2.2);
  }

  private updateBots(dt: number, airDropping: boolean): void {
    if (this.shared && !this.isHost) {
      this.botManager.follow(dt);
      return;
    }
    const others: RemoteTarget[] = [];
    if (this.shared) {
      for (const [id, rp] of this.net.getRemotePlayers()) {
        const rig = this.remoteRigs.get(id);
        if (rig && rp.hp > 0 && !rp.parachuting) others.push({ id, pos: rig.root.position });
      }
    }
    const fires: BotFireEvent[] = this.botManager.update(
      dt,
      this.controller!.position,
      airDropping || this.vitals.hp <= 0,
      this.missionZone.safeZone,
      this.mapData.colliders,
      this.mapData.surfaces,
      others,
      this.isSmokeBetweenBound,
      this.vehicleSystem.getActiveVehicle(),
      this.vehicleSystem,
    );
    for (const bf of fires) {
      this.spawnBolt(bf.from, bf.to, '#fb7185');
      if (bf.hitsPlayer && !bf.targetId && this.canBeHurt()) this.applyDamageToPlayer(bf.damage);
      if (this.shared) {
        this.net.sendMatch({
          type: 'bot_shot',
          i: bf.botIndex,
          f: this.pack(bf.from),
          t: this.pack(bf.to),
          to: bf.targetId,
          hit: bf.hitsPlayer,
        });
      }
    }
    if (this.shared) {
      this.botSendTimer -= dt;
      if (this.botSendTimer <= 0) {
        this.botSendTimer = 0.125;
        this.net.sendMatch({ type: 'bots', b: this.botManager.snapshot() });
      }
    }
  }

  private pack(v: THREE.Vector3): number[] {
    return [Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10, Math.round(v.z * 10) / 10];
  }

  public syncRemotePlayers(remotes: Map<string, RemotePlayerState>): void {
    for (const [id, rig] of this.remoteRigs.entries()) {
      if (!remotes.has(id)) {
        this.scene.remove(rig.root);
        disposeTree(rig.root);
        this.remoteRigs.delete(id);
      }
    }
    for (const [id, rp] of remotes.entries()) {
      if (!this.remoteRigs.has(id)) {
        const rig = buildAvatar(rp.appearance, true);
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

    // Animar agua del Estero Salado
    const waterMat = this.mapData.waterMesh.material as THREE.MeshLambertMaterial;
    if (waterMat.map) waterMat.map.offset.y += dt * 0.03;

    const input = this.controls.consumeInput(dt);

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

    // Cambio de arma entre Slot 1 y Slot 2
    if (input.swapWeaponPressed && this.inv.slots[1]) {
      this.selectWeaponSlot(this.inv.activeSlot === 0 ? 1 : 0);
    }

    // Modo Dron educativo
    if (input.droneTogglePressed && !this.vehicleSystem.getActiveVehicle()) {
      const active = this.controller.toggleDrone();
      if (active) {
        this.missionZone.notifyDroneUsed();
        this.hud.showToast('Dron de reconocimiento desplegado sobre Guayaquil', 2.2);
      } else {
        this.hud.showToast('Volviendo al personaje', 1.4);
      }
    }

    // Conducción de vehículo o locomoción 3ra persona
    let vehiclePrompt: string | null = null;
    const drivingVeh = this.vehicleSystem.getActiveVehicle();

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
        if (drivingVeh.kind === 'tricimoto' && this.localRig) {
          // Conductor visible sentado detrás del parabrisas de la Tricimoto!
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
      vehiclePrompt = `[E] / RECOGER: Bajar de ${drivingVeh.label}`;
      if (input.interactPressed) {
        this.leaveVehicle();
        this.hud.showToast(`Bajaste de ${drivingVeh.label}`, 1.6);
      }
    } else if (!this.controller.isInPlane) {
      const activeDef = this.getActiveWeaponSlot().def;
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
        activeDef.adsFov,
      );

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
      if ((input.aimHeld || input.fireHeld) && !this.controller.isAirDropping() && !this.controller.droneMode) {
        const target = this.botManager.findAimAssistTarget(
          this.camera,
          input.aimHeld ? 0.095 : 0.075,
          this.mapData.colliders,
          this.isSmokeBetweenBound,
        );
        if (target) this.pullAim(target, dt);
      }
    }

    const airDropping = this.controller.isAirDropping();
    if (this.wasAirDropping && !airDropping) {
      this.wasAirDropping = false;
      this.landingGraceTimer = 3.5; // Protección inicial al aterrizar
      soundFX.playLoot();
      this.hud.showToast('¡Aterrizaste! Auto-loot activo • Sube a terrazas o usa Pared Gloo [G]', 2.8);
    }
    if (this.landingGraceTimer > 0) this.landingGraceTimer -= dt;

    // Loot cercano + AUTO-LOOT estilo Free Fire (munición, botiquines, gloo, chaleco, mochila)
    this.lootSystem.update(dt, this.controller.position.x, this.controller.position.z);
    const nearestLoot =
      !airDropping && !this.controller.droneMode && !drivingVeh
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
      !airDropping && !this.controller.droneMode && !drivingVeh
        ? this.vehicleSystem.getNearestVehicle(this.controller.position.x, this.controller.position.z)
        : null;

    if (nearestVeh && !nearestLoot) {
      vehiclePrompt = `[E] / RECOGER: Subir a ${nearestVeh.label}`;
    }

    if (input.interactPressed && !drivingVeh && !airDropping) {
      if (nearestLoot) {
        const wasWeapon = nearestLoot.type === 'weapon';
        const msg = this.lootSystem.collect(nearestLoot.id, this.inv, this.vitals);
        if (msg) {
          if (wasWeapon) {
            const def = this.getActiveWeaponSlot().def;
            this.weaponHandling.setWeapon(def);
            this.localRig?.weaponModel?.setWeapon(def.id);
            this.localRig?.weaponModel?.startSwap();
          }
          this.shareLoot(nearestLoot.id);
          this.missionZone.notifyLootCollected();
          soundFX.playLoot();
          this.hud.showToast(msg, 2.0);
        }
      } else if (nearestVeh) {
        this.vehicleSystem.enterVehicle(nearestVeh);
        this.droveVehicleInMatch = true;
        this.shareVehicle(this.vehicleSystem.indexOfActive(), true);
        if (nearestVeh.kind !== 'tricimoto') {
          this.localRig!.root.visible = false;
        }
        const boarded = this.botManager.boardVehicle(nearestVeh.passengerCapacity, nearestVeh.pos);
        if (nearestVeh.kind === 'tricimoto') {
          soundFX.playHorn();
          const squadMsg =
            boarded.length > 0
              ? `🚕 ¡${boarded.join(' y ')} subieron a tu Tricimoto! ¡Ataca La 19!`
              : '🚕 ¡Manejando Tricimoto Moto-Taxi! WASD/Joystick para atacar La 19';
          this.hud.showToast(squadMsg, 3.0);
        } else {
          soundFX.playLoot();
          this.hud.showToast(`Conduciendo ${nearestVeh.label} • WASD/Joystick para manejar`, 2.4);
        }
      }
    }

    // Desplegar Pared Gloo estilo Free Fire!
    if (input.glooPressed && !airDropping && !drivingVeh && !this.controller.droneMode) {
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
        this.hud.showToast(`¡Pared Gloo desplegada! (Quedan ${this.inv.glooWalls})`, 1.7);
      } else {
        this.hud.showToast('Sin Paredes Gloo • Recoge cajas celestes en el mapa', 1.7);
      }
    }

    if (input.reloadPressed) this.handleReload();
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
      this.controller.pitch,
      this.mapData.colliders,
      this.mapData.surfaces,
    );
    if (canThrow && input.throwRelease) {
      if (activeCount > 0) {
        this.inv.throwables[activeKind] = activeCount - 1;
        this.throwables.throwItem(
          activeKind,
          this.vThrowOrigin,
          this.controller.yaw,
          this.controller.pitch,
          this.net.getLocalId(),
        );
        soundFX.playThrow();
        if (this.inv.throwables[activeKind] === 0) this.pickNextAvailableThrowable();
      } else {
        this.hud.showToast('Sin lanzables • Recoge cajas Gloo o Mochilas', 1.6);
      }
    }

    this.updateEmptyAmmo(dt, airDropping);

    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (input.fireHeld && this.fireCooldown <= 0 && !airDropping && !this.controller.droneMode && !drivingVeh) {
      this.handleFire();
    }

    this.throwables.update(dt, this.mapData.colliders, this.mapData.surfaces, this.onThrowEvent);
    this.impactFX.update(dt);

    // Actualizar proyectiles luminosos en vuelo
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      if (b.life <= 0) {
        b.mesh.visible = false;
        this.freeBolts.push(b.mesh);
        this.bolts.splice(i, 1);
      }
    }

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

    const aliveEnemies = this.botManager.getAliveEnemiesCount();
    const aliveTotal = 1 + this.net.getRemotePlayers().size + this.botManager.getAliveBots().length;

    if (!this.matchEnded && (aliveEnemies === 0 || (justCompletedAll && !this.shared))) {
      this.endMatch(true);
    } else if (justCompletedAll && this.shared) {
      this.hud.showToast('¡Misión del barrio completa! Ayuda a tu equipo a ganar', 3);
    }

    // Sincronización online
    // Al terminar en modo nube se deja de consultar, para no gastar el plan de Netlify
    if (!this.matchEnded || this.shared) this.net.sendState({
      x: Number(this.controller.position.x.toFixed(2)),
      y: Number(this.controller.position.y.toFixed(2)),
      z: Number(this.controller.position.z.toFixed(2)),
      rotY: Number(this.localRig!.root.rotation.y.toFixed(2)),
      parachuting: airDropping,
      crouching: this.controller.isCrouching || this.controller.isProne,
      moving: this.controller.isMoving,
      hp: Math.round(this.vitals.hp),
      score: this.kills,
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

    this.botManager.hideFarTags(this.controller.position);
    this.adaptResolution(dt);
    this.hudElapsed += dt;
    if (this.hudElapsed >= 1 / 15) {
      this.renderHud(nearestLoot, vehiclePrompt, outsideZone, aliveTotal);
      this.hudElapsed = 0;
    }

    // Fog atmosférico costero suave sincronizado con el horizonte del skyDome
    const fog = this.scene.fog as THREE.Fog;
    if (fog) {
      const targetNear = this.controller.isInPlane ? 65 : 36;
      const targetFar = this.controller.isInPlane ? 230 : 125;
      fog.near = THREE.MathUtils.damp(fog.near, targetNear, 6, dt);
      fog.far = THREE.MathUtils.damp(fog.far, targetFar, 6, dt);
    }

    // Mantener el cielo centrado en la cámara para horizonte infinito sin recortes poligonales
    this.skyDome.position.copy(this.camera.position);

    // Actualizar sombra falsa del jugador (posición, escala con altura y opacidad aérea)
    const showShadow = !this.controller.isInPlane && !drivingVeh && this.localRig!.root.visible;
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

    this.renderer.render(this.scene, this.camera);
  };

  private renderHud(
    nearestLoot: LootItem | null,
    vehiclePrompt: string | null,
    outsideZone: boolean,
    aliveTotal: number,
  ): void {
    if (!this.controller || !this.settings) return;
    const remotes = this.net.getRemotePlayers();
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
      this.botManager.getAliveAllies(),
      remotes,
      this.fpsSmoothed,
    );

    this.minimap.render(
      this.controller.position.x,
      this.controller.position.z,
      this.controller.yaw,
      this.missionZone.safeZone,
      this.missionZone.getTargets(),
      this.lootSystem.getActiveItems(),
      this.botManager.getAliveBots(),
      remotes,
      this.planeActive ? { x: this.planePos.x, z: this.planePos.z } : null,
    );
  }

  private applyDamageToPlayer(dmg: number): void {
    this.hud.triggerDamageFlash();
    if (this.vitals.shield > 0) {
      const absorb = Math.min(this.vitals.shield, dmg * 0.65);
      this.vitals.shield -= absorb;
      this.vitals.hp -= dmg - absorb;
    } else {
      this.vitals.hp -= dmg;
    }
    if (this.vitals.hp <= 0) {
      this.vitals.hp = 0;
      this.endMatch(false);
    }
  }

  private endMatch(victory: boolean): void {
    if (this.matchEnded || !this.settings) return;
    this.matchEnded = true;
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
    );
  }

  private updateRemoteRigs(dt: number): void {
    const remotes = this.net.getRemotePlayers();
    for (const [id, rp] of remotes.entries()) {
      const rig = this.remoteRigs.get(id);
      if (!rig) continue;
      rig.root.position.x += (rp.x - rig.root.position.x) * Math.min(1, dt * 10);
      rig.root.position.y += (rp.y - rig.root.position.y) * Math.min(1, dt * 10);
      rig.root.position.z += (rp.z - rig.root.position.z) * Math.min(1, dt * 10);
      rig.root.rotation.y = rp.rotY;
      const veh = this.vehicleSystem.drivenBy(id);
      if (veh) {
        rig.root.position.set(veh.pos.x, veh.pos.y + 0.55, veh.pos.z);
        rig.root.rotation.y = veh.rotY;
      }
      rig.animate({
        dt,
        speed: rp.moving && !veh ? 5.2 : 0,
        grounded: !rp.parachuting,
        crouching: rp.crouching,
        prone: false,
        freefall: false,
        parachuting: rp.parachuting,
        aiming: false,
        shooting: (this.remoteShooting.get(id) ?? 0) > performance.now(),
        leanStrafe: 0,
        leanForward: rp.moving ? 1 : 0,
      });
    }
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
    const needed = slot.def.magSize - slot.magAmmo;
    if (needed <= 0 || this.inv.reserveAmmo <= 0) return;
    const take = Math.min(needed, this.inv.reserveAmmo);
    slot.magAmmo += take;
    this.inv.reserveAmmo -= take;
    this.localRig?.weaponModel?.startReload(0.75);
    this.weaponSounds.reload(slot.def.id);
    this.hud.showToast(`Recargado ${slot.def.name} (${slot.magAmmo}/${this.inv.reserveAmmo})`, 1.4);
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

    const radius = 5.0;
    const rSq = radius * radius;
    const aliveBots = this.botManager.getAliveBots();
    for (let i = 0; i < aliveBots.length; i++) {
      const bot = aliveBots[i];
      if (bot.isAlly) continue;
      const dx = bot.pos.x - pos.x;
      const dy = bot.pos.y - pos.y;
      const dz = bot.pos.z - pos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > rSq) continue;

      const ratio = 1 - Math.sqrt(dSq) / radius;
      const dmg = Math.round(24 + 28 * ratio);
      const botIndex = this.botManager.indexOf(bot.id);
      if (this.shared && botIndex >= 0) {
        this.net.sendMatch({ type: 'hit', i: botIndex, dmg, head: false, w: 'slam' });
      }
      const res = this.shared ? { bot, eliminated: false } : this.botManager.damageBot(bot.id, dmg);
      if (res) {
        this.damageDealt += dmg;
        this.weaponSounds.hit(false);
        this.hud.triggerHitmarker(false);
        this.vEnd.set(bot.pos.x, bot.pos.y + 1.35, bot.pos.z);
        this.projectDamageNumber(this.vEnd, dmg, false);
        this.impactFX.impact(this.vEnd, 'player');
        if (res.eliminated) {
          this.onBotDown(res.bot, false, 'Golpe Aéreo', this.settings!.appearance.name, true);
        }
      }
    }
  }

  private cycleThrowable(): void {
    const order: readonly ThrowableType[] = ['globo', 'pintura', 'humo'];
    const idx = order.indexOf(this.inv.activeThrowable);
    const next = order[(idx + 1) % order.length];
    this.inv.activeThrowable = next;
    const labels: Record<ThrowableType, string> = {
      globo: '🎈 Globo de Agua',
      pintura: '🎨 Bomba de Pintura',
      humo: '💨 Granada de Humo',
    };
    this.hud.showToast(`Equipado: ${labels[next]} (${this.inv.throwables[next]})`, 1.4);
  }

  private pickNextAvailableThrowable(): void {
    const order: readonly ThrowableType[] = ['globo', 'pintura', 'humo'];
    for (const k of order) {
      if (this.inv.throwables[k] > 0) {
        this.inv.activeThrowable = k;
        return;
      }
    }
  }

  private readonly onThrowEvent = (ev: ThrowEvent): void => {
    this.vBurstPos.set(ev.x, ev.y, ev.z);
    this.impactFX.burst(this.vBurstPos, ev.kind);

    if (ev.kind === 'humo') {
      soundFX.playSmoke();
      this.hud.showToast('💨 ¡Cortina de humo! Los bots no te ven detrás', 2.0);
      return;
    }

    soundFX.playSplash(ev.kind === 'pintura');
    if (ev.maxDamage <= 0) return;

    const weaponLabel = ev.kind === 'globo' ? 'Globo de Agua' : 'Bomba Pintura';
    const rSq = ev.radius * ev.radius;
    const aliveBots = this.botManager.getAliveBots();

    for (let i = 0; i < aliveBots.length; i++) {
      const bot = aliveBots[i];
      if (bot.isAlly) continue;
      const dx = bot.pos.x - ev.x;
      const dy = bot.pos.y + 0.9 - ev.y;
      const dz = bot.pos.z - ev.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > rSq) continue;

      const ratio = 1 - Math.sqrt(dSq) / ev.radius;
      const dmg = Math.round(ev.kind === 'globo' ? ev.maxDamage * (0.65 + 0.35 * ratio) : ev.maxDamage * (0.35 + 0.65 * ratio));
      const botIndex = this.botManager.indexOf(bot.id);

      if (this.shared && botIndex >= 0) {
        this.net.sendMatch({ type: 'hit', i: botIndex, dmg, head: false, w: ev.kind });
      }
      const res = this.shared ? { bot, eliminated: false } : this.botManager.damageBot(bot.id, dmg);
      if (res) {
        this.damageDealt += dmg;
        soundFX.playHit(false);
        this.hud.triggerHitmarker(false);
        this.vEnd.set(bot.pos.x, bot.pos.y + 1.35, bot.pos.z);
        this.projectDamageNumber(this.vEnd, dmg, false);
        this.impactFX.impact(this.vEnd, 'player');
        if (res.eliminated) {
          this.onBotDown(res.bot, false, weaponLabel, this.settings!.appearance.name, true);
        }
      }
    }
  };

  private handleFire(): void {
    const slot = this.getActiveWeaponSlot();
    if (slot.magAmmo <= 0) {
      this.fireCooldown = 0.45;
      this.weaponSounds.empty();
      this.handleReload();
      return;
    }

    const w = slot.def;
    slot.magAmmo -= 1;
    this.fireCooldown = w.fireRate;

    this.stance.aiming = this.controller!.isAiming;
    this.stance.crouching = this.controller!.isCrouching;
    this.stance.prone = this.controller!.isProne;
    this.stance.moving = this.controller!.isMoving;
    this.stance.sprinting = this.controller!.isSprinting;
    this.stance.airborne = this.controller!.isAirborne;
    this.weaponHandling.onShot(this.stance);
    this.localRig?.weaponModel?.onShot();
    this.weaponSounds.shot(w.id, 0.9);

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
    this.impactFX.muzzle(this.vStart, w.color, this.vShotDir);

    const botTargets = this.botManager.getEnemyHitObjects();
    const missionTargets = this.missionZone.getHitMeshes();
    const glooTargets = this.glooSystem.getHitObjects();

    const effectiveSpread = this.weaponHandling.getSpread(this.stance);
    const sharedHits = new Map<number, { dmg: number; head: boolean }>();
    this.vLastEnd.copy(this.vStart);

    for (let p = 0; p < w.pellets; p++) {
      this.vNdc.set((Math.random() - 0.5) * effectiveSpread, (Math.random() - 0.5) * effectiveSpread);
      this.raycaster.setFromCamera(this.vNdc, this.camera);

      const botHits = this.raycaster.intersectObjects(botTargets, false);
      const missionHits = this.raycaster.intersectObjects(missionTargets, false);
      const glooHits = this.raycaster.intersectObjects(glooTargets, true);

      const ray = this.raycaster.ray;
      let bestDist = w.range;
      this.vEnd.copy(ray.origin).addScaledVector(ray.direction, w.range);
      let hitKind: 'none' | 'world' | 'gloo' | 'mission' | 'bot' = 'none';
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
      if (botHits.length > 0 && botHits[0].distance < bestDist + 0.4) {
        bestDist = botHits[0].distance;
        this.vEnd.copy(botHits[0].point);
        hitKind = 'bot';
        bestObj = botHits[0].object;
      }

      this.spawnBolt(this.vStart, this.vEnd, w.color);
      this.vLastEnd.copy(this.vEnd);

      if (hitKind === 'bot' && bestObj) {
        const botId = bestObj.userData?.botId as string;
        const isHead = Boolean(bestObj.userData?.isHead);
        const dmg = isHead ? w.headshotDamage : w.damage;
        const index = this.botManager.indexOf(botId);
        if (this.shared) {
          const h = sharedHits.get(index) ?? { dmg: 0, head: false };
          h.dmg += dmg;
          h.head = h.head || isHead;
          sharedHits.set(index, h);
        }
        const res = this.shared
          ? { bot: this.botManager.getBot(index)!, eliminated: false }
          : this.botManager.damageBot(botId, dmg);
        if (res) {
          this.damageDealt += dmg;
          this.weaponSounds.hit(isHead);
          this.hud.triggerHitmarker(isHead);
          this.projectDamageNumber(this.vEnd, dmg, isHead);

          if (res.eliminated) {
            this.onBotDown(res.bot, isHead, w.name, this.settings!.appearance.name, true);
          }
        }
        this.impactFX.impact(this.vEnd, 'player');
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
      } else if (hitKind === 'world') {
        this.impactFX.impact(this.vEnd, 'world');
      }
    }

    if (this.shared) {
      this.net.sendMatch({ type: 'shot', f: this.pack(this.vStart), t: this.pack(this.vLastEnd), w: w.id });
      for (const [i, h] of sharedHits) {
        this.net.sendMatch({ type: 'hit', i, dmg: h.dmg, head: h.head, w: w.id });
      }
    }
  }

  private spawnBolt(start: THREE.Vector3, end: THREE.Vector3, color: string): void {
    let mat = this.boltMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      this.boltMats.set(color, mat);
    }
    let boltMesh = this.freeBolts.pop();
    if (!boltMesh) {
      boltMesh = new THREE.Mesh(this.boltGeo, mat);
      this.scene.add(boltMesh);
    }
    boltMesh.material = mat;
    boltMesh.visible = true;
    boltMesh.position.copy(start);
    const dir = end.clone().sub(start);
    const dist = Math.max(1, dir.length());
    dir.normalize();
    const speed = 92;
    this.bolts.push({ mesh: boltMesh, vel: dir.multiplyScalar(speed), life: Math.min(0.4, dist / speed) });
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
