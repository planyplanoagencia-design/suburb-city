import * as THREE from 'three';
import './lobby.css';
import {
  BUILD_OPTIONS,
  COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  FACE_OPTIONS,
  GLASSES_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_OPTIONS,
  PACK_OPTIONS,
  SKIN_OPTIONS,
  STORAGE_KEY_APPEARANCE,
  STORAGE_KEY_WARDROBE,
  SwatchOption,
  STORAGE_KEY_DIFFICULTY,
  TONE_OPTIONS,
  WEAPONS,
} from '../config/constants';
import { DEFAULT_DIFFICULTY, DIFFICULTIES } from '../config/difficulty';
import { AvatarEmoteId, AvatarRig, buildAvatar, createFakeShadow } from '../engine/AvatarBuilder';
import { disposeTree } from '../engine/mergeStatic';
import { soundFX } from '../engine/SoundFX';
import type { MultiplayerClient, RoomReply } from '../net/MultiplayerClient';
import { RoomPanel } from './RoomPanel';
import { CharacterAppearance, Difficulty, GameMode, HairStyleId, MatchSettings, OutfitId, QualityPreset, WeaponId } from '../types/game';

type CreatorTab = 'face' | 'outfit' | 'gear' | 'weapons';

interface StudioSpark {
  x: number;
  y: number;
  z: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

const WEAPON_ORDER: readonly WeaponId[] = ['m4_suburbio', 'ak_chambers', 'mp40_barrio', 'm1887_20', 'awm_estero', 'aguacero', 'manglar', 'centella', 'cuchillo'];
const UNDER_HELMET: readonly HairStyleId[] = ['fade', 'long_wavy', 'ponytail', 'pigtails'];
const SPARK_COUNT = 26;
const DIFF_NOTE: Record<Difficulty, string> = {
  facil: 'Para aprender: rivales lentos y ayuda para apuntar.',
  dificil: 'Se cubren y lanzan bombas.',
  leyenda: 'Reaccionan al instante. Casi no perdonan.',
};

export class LobbyUI {
  private appearance: CharacterAppearance;
  private wardrobe: Array<CharacterAppearance | null> = [null, null, null];
  private activeSlot = 0;
  /** Pestaña abierta del vestuario; null = se ve Jugar */
  private activeTab: CreatorTab | null = null;
  private difficulty: Difficulty = DEFAULT_DIFFICULTY;
  private activeEmote: AvatarEmoteId = 'none';
  private emoteTimer = 0;
  private previewWeapon: WeaponId = 'm4_suburbio';
  private mode: GameMode = 'squad';

  private previewRenderer: THREE.WebGLRenderer;
  private previewScene: THREE.Scene;
  private previewCamera: THREE.PerspectiveCamera;
  private previewAvatar: AvatarRig | null = null;
  private neonRing: THREE.Mesh;
  private pedestalShadow: THREE.Mesh;
  private sparkMesh: THREE.InstancedMesh;
  private readonly sparks: StudioSpark[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly camTargetPos = new THREE.Vector3(0, 1.2, 3.65);
  private readonly camTargetLook = new THREE.Vector3(0, 1, 0);
  private readonly camCurrentLook = new THREE.Vector3(0, 1, 0);

  private previewYaw = 0.22;
  private targetYaw: number | null = null;
  private yawVel = 0;
  private dragging = false;
  private lastDragX = 0;
  private lastFrameTime = performance.now();
  private stageTime = 0;
  private active = true;
  private rafId = 0;


  private readonly lobbyEl = document.getElementById('lobby-screen')!;
  private readonly playEl = document.getElementById('lb-play')!;
  private readonly closetEl = document.getElementById('lb-closet')!;
  private readonly kindBtns = document.querySelectorAll<HTMLButtonElement>('[data-outfit]');
  private readonly nameInput = document.getElementById('player-name-input') as HTMLInputElement;
  private readonly roomPanel: RoomPanel;
  private online = false;
  private readonly qualitySelect = document.getElementById('quality-select') as HTMLSelectElement;
  private readonly btnSquad = document.getElementById('btn-mode-squad')!;
  private readonly btnSolo = document.getElementById('btn-mode-solo')!;
  private readonly btnStart = document.getElementById('btn-start-match')!;
  private readonly netPill = document.getElementById('net-status-pill')!;
  private readonly netText = document.getElementById('net-status-text')!;

  constructor(private readonly onStartMatch: (settings: MatchSettings) => void, net: MultiplayerClient) {
    this.roomPanel = new RoomPanel(document.getElementById('room-panel')!, {
      ask: (type, data) => net.askRoom(type, data),
      playerName: () => this.nameInput.value,
      difficulty: () => this.difficulty,
      start: () => this.btnStart.click(),
      myId: () => net.getLocalId(),
      side: () => this.appearance?.outfit, // el panel se dibuja antes de leer el personaje guardado
      setSide: (side) => this.setOutfit(side),
    });
    this.wardrobe = this.loadWardrobe();
    this.appearance = this.loadSavedAppearance();
    // Antes todos se llamaban igual: a esos también les toca su número, y lo conservan
    for (const a of [this.appearance, ...this.wardrobe]) if (a?.name === 'Jugador_20') a.name = DEFAULT_APPEARANCE.name;
    this.saveAppearance();
    if (!this.wardrobe[0]) {
      this.wardrobe[0] = { ...this.appearance };
      this.saveWardrobe();
    }
    this.nameInput.value = this.appearance.name;

    // Escenario 3D profesional estilo estudio Battle Royale (3 luces + pedestal neón + chispas)
    const canvas = document.getElementById('avatar-preview-canvas') as HTMLCanvasElement;
    this.previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
    this.previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.previewRenderer.toneMappingExposure = 1.15;

    this.previewScene = new THREE.Scene();
    this.previewCamera = new THREE.PerspectiveCamera(38, 1, 0.1, 30);
    this.previewCamera.position.copy(this.camTargetPos);
    this.previewCamera.lookAt(this.camCurrentLook);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x3a2f22, 0.95);
    this.previewScene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff4dc, 1.45);
    keyLight.position.set(3.5, 7, 4.5);
    this.previewScene.add(keyLight);
    // Rim light cyan intenso para delinear silueta del cabello y hombros (estilo Fortnite / Free Fire)
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(-4, 4.5, -4);
    this.previewScene.add(rimLight);

    // Pedestal doble nivel con aro neón giratorio
    const baseLower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 1.04, 0.12, 24),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.35 }),
    );
    baseLower.position.y = -0.14;
    const baseUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.84, 0.09, 24),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.2 }),
    );
    baseUpper.position.y = -0.045;
    this.neonRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.86, 28),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
    );
    this.neonRing.rotation.x = -Math.PI / 2;
    this.neonRing.position.y = 0.005;
    this.pedestalShadow = createFakeShadow();
    this.pedestalShadow.position.y = 0.012;
    this.previewScene.add(baseLower, baseUpper, this.neonRing, this.pedestalShadow);

    // Partículas ambientales del estudio (1 solo draw call)
    const sparkGeo = new THREE.OctahedronGeometry(0.032, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparks.push({
        x: (Math.random() - 0.5) * 1.9,
        y: Math.random() * 2.2,
        z: (Math.random() - 0.5) * 1.6,
        vy: 0.22 + Math.random() * 0.35,
        life: Math.random() * 2.5,
        maxLife: 1.8 + Math.random() * 1.4,
        size: 0.6 + Math.random() * 0.8,
      });
      this.tmpColor.setHex(i % 2 === 0 ? 0x38bdf8 : 0xfacc15);
      this.sparkMesh.setColorAt(i, this.tmpColor);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.previewScene.add(this.sparkMesh);

    this.bindEvents(canvas);
    this.renderWardrobeSlots();
    this.renderSwatches();
    this.renderWeaponArsenal();
    this.switchTab(null);
    this.rebuildPreviewAvatar();
    this.resizePreview();
    window.addEventListener('resize', () => this.resizePreview());
    this.animatePreview();
  }

  public setNetworkStatus(connected: boolean, text: string): void {
    this.netPill.classList.toggle('online', connected);
    this.netPill.classList.toggle('offline', !connected);
    this.netText.textContent = text;
  }

  public onRoomReply(reply: RoomReply): void {
    this.roomPanel.onReply(reply);
  }

  /** Las salas solo existen con servidor y en modo Equipo */
  private syncRoomPanel(): void {
    this.roomPanel.setOnline(this.online && this.mode === 'squad');
  }

  /** Sin servidor no se muestra el código de sala: no llevaría a ninguna parte */
  public setOnlineAvailable(available: boolean): void {
    this.online = available;
    this.lobbyEl.classList.toggle('no-online', !available);
    this.syncRoomPanel();
  }

  public show(): void {
    this.active = true;
    if (this.online && this.mode === 'squad') this.roomPanel.refresh();
    this.lobbyEl.classList.remove('hidden');
    this.lastFrameTime = performance.now();
    this.resizePreview();
    this.animatePreview();
  }

  public hide(): void {
    this.active = false;
    this.lobbyEl.classList.add('hidden');
    cancelAnimationFrame(this.rafId);
  }

  private bindEvents(canvas: HTMLCanvasElement): void {
    this.nameInput.addEventListener('input', () => {
      const cleaned = this.nameInput.value.trim();
      this.appearance.name = cleaned || DEFAULT_APPEARANCE.name;
      this.saveAppearance();
    });

    this.nameInput.addEventListener('change', () => this.roomPanel.renamed());

    this.kindBtns.forEach((b) =>
      b.addEventListener('click', () => this.setOutfit(b.dataset.outfit as OutfitId)),
    );

    // Pestañas del creador profesional
    document.querySelectorAll<HTMLButtonElement>('.creator-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as CreatorTab | undefined;
        if (tab) this.switchTab(tab === this.activeTab ? null : tab);
      });
    });
    document.getElementById('btn-closet-done')!.addEventListener('click', () => this.switchTab(null));

    // Botón Sorpréndeme (Aleatorio inteligente!)
    document.getElementById('btn-randomize')?.addEventListener('click', () => {
      this.randomizeAppearance();
    });

    // Emotes en vivo en el escenario 3D
    document.querySelectorAll<HTMLButtonElement>('.emote-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emote = (btn.dataset.emote as AvatarEmoteId) || 'none';
        this.triggerEmote(emote);
      });
    });

    // Probar disparo del arma seleccionada
    document.getElementById('btn-test-weapon')?.addEventListener('click', () => {
      this.previewAvatar?.weaponModel?.onShot();
      soundFX.shot(this.previewWeapon);
      this.burstSparks(0xfacc15);
    });

    this.btnSquad.addEventListener('click', () => {
      this.mode = 'squad';
      this.lobbyEl.classList.remove('solo');
      this.btnSquad.classList.add('active');
      this.btnSolo.classList.remove('active');
      this.syncRoomPanel();
    });

    this.btnSolo.addEventListener('click', () => {
      this.mode = 'solo';
      this.lobbyEl.classList.add('solo');
      this.btnSolo.classList.add('active');
      this.btnSquad.classList.remove('active');
      this.syncRoomPanel();
    });

    try {
      const saved = localStorage.getItem(STORAGE_KEY_DIFFICULTY);
      if (saved && saved in DIFFICULTIES) this.difficulty = saved as Difficulty;
    } catch {
      // Se queda en Difícil
    }
    const diffBtns = document.querySelectorAll<HTMLButtonElement>('[data-diff]');
    const showDiff = () => {
      diffBtns.forEach((b) => b.classList.toggle('active', b.dataset.diff === this.difficulty));
      document.getElementById('diff-note')!.textContent = DIFF_NOTE[this.difficulty];
    };
    diffBtns.forEach((b) =>
      b.addEventListener('click', () => {
        this.difficulty = b.dataset.diff as Difficulty;
        showDiff();
      }),
    );
    showDiff();

    this.btnStart.addEventListener('click', () => {
      const finalName = this.nameInput.value.trim() || DEFAULT_APPEARANCE.name;
      this.appearance.name = finalName;
      this.saveAppearance();

      const roomCode = this.mode === 'solo' || !this.online ? 'BARRIO-20' : this.roomPanel.value;
      if (!roomCode) return;
      const quality = (this.qualitySelect.value as QualityPreset) || 'low';
      const difficulty = this.difficulty;
      try {
        localStorage.setItem(STORAGE_KEY_DIFFICULTY, difficulty);
      } catch {
        // Sin almacenamiento: vale para esta visita
      }
      this.onStartMatch({
        mode: this.mode,
        difficulty,
        roomCode,
        quality,
        appearance: { ...this.appearance },
      });
    });

    // Tornamesa 360° con inercia real (momentum + fricción)
    const onDown = (clientX: number) => {
      this.dragging = true;
      this.targetYaw = null;
      this.yawVel = 0;
      this.lastDragX = clientX;
    };
    const onMove = (clientX: number) => {
      if (!this.dragging) return;
      const dx = clientX - this.lastDragX;
      this.lastDragX = clientX;
      const delta = dx * 0.015;
      this.previewYaw += delta;
      this.yawVel = THREE.MathUtils.clamp(delta * 42, -10, 10);
    };
    const onUp = () => {
      this.dragging = false;
    };

    canvas.addEventListener('mousedown', (e) => onDown(e.clientX));
    window.addEventListener('mousemove', (e) => onMove(e.clientX));
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('touchstart', (e) => onDown(e.touches[0].clientX), { passive: true });
    window.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches[0]) onMove(e.touches[0].clientX);
      },
      { passive: true },
    );
    window.addEventListener('touchend', onUp);
  }

  private switchTab(tab: CreatorTab | null): void {
    this.activeTab = tab;
    this.playEl.classList.toggle('hidden', tab !== null);
    this.closetEl.classList.toggle('hidden', tab === null);
    this.closetEl.firstElementChild!.scrollTop = 0;
    document.querySelectorAll<HTMLButtonElement>('.creator-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll<HTMLElement>('.creator-tab-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.dataset.pane !== tab);
    });

    // Zoom contextual automático estilo Fortnite / Free Fire Locker
    if (tab === 'face') {
      this.camTargetPos.set(0, 1.54, 1.38);
      this.camTargetLook.set(0, 1.52, 0);
      this.targetYaw = 0.08;
    } else if (tab === 'gear') {
      this.camTargetPos.set(0, 1.24, 2.55);
      this.camTargetLook.set(0, 1.06, 0);
      this.targetYaw = Math.PI + 0.25; // Gira automáticamente para ver la mochila!
    } else if (tab === 'weapons') {
      this.camTargetPos.set(0.32, 1.18, 2.35);
      this.camTargetLook.set(0.06, 1.04, 0);
      this.targetYaw = -0.35;
      this.triggerEmote('tactical', true);
    } else {
      this.camTargetPos.set(0, 1.2, 3.65);
      this.camTargetLook.set(0, 1, 0);
      this.targetYaw = 0.22;
    }
  }

  private triggerEmote(emote: AvatarEmoteId, silent = false): void {
    this.activeEmote = emote;
    this.emoteTimer = emote === 'none' ? 0 : emote === 'tactical' ? 4.5 : 3.2;
    document.querySelectorAll<HTMLButtonElement>('.emote-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.emote === emote);
    });
    if (!silent) {
      if (emote === 'booyah') {
        soundFX.playBooyah();
        this.burstSparks(0xfacc15);
      } else if (emote === 'tactical') {
        soundFX.reload(true);
        this.burstSparks(0x38bdf8);
      } else {
        soundFX.playLoot();
        this.burstSparks(0xf472b6);
      }
    }
  }

  private burstSparks(hex: number): void {
    const ringMat = this.neonRing.material as THREE.MeshBasicMaterial;
    ringMat.color.setHex(hex);
    for (let i = 0; i < SPARK_COUNT; i++) {
      const ang = (i / SPARK_COUNT) * Math.PI * 2;
      const r = 0.55 + Math.random() * 0.4;
      const sp = this.sparks[i];
      sp.x = Math.cos(ang) * r;
      sp.z = Math.sin(ang) * r;
      sp.y = 0.06 + Math.random() * 0.4;
      sp.vy = 0.9 + Math.random() * 1.1;
      sp.life = 0;
      sp.maxLife = 0.9 + Math.random() * 0.7;
      this.tmpColor.setHex(i % 2 === 0 ? hex : 0xffffff);
      this.sparkMesh.setColorAt(i, this.tmpColor);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  private renderWardrobeSlots(): void {
    const wrap = document.getElementById('wardrobe-slots');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const saved = this.wardrobe[i];
      btn.className = `slot-chip${this.activeSlot === i ? ' active' : ''}`;
      btn.title = saved ? `Cargar personaje: ${saved.name}` : `Guardar en espacio ${i + 1}`;
      btn.textContent = saved ? `${i + 1}` : '+';
      btn.addEventListener('click', () => {
        this.activeSlot = i;
        if (this.wardrobe[i]) {
          this.appearance = { ...DEFAULT_APPEARANCE, ...this.wardrobe[i]! };
          this.nameInput.value = this.appearance.name;
          this.renderSwatches();
          this.onAppearanceChanged(true);
          this.roomPanel.renamed();
        } else {
          this.wardrobe[i] = { ...this.appearance };
          this.saveWardrobe();
        }
        this.renderWardrobeSlots();
      });
      wrap.appendChild(btn);
    }
  }

  private setOutfit(outfit: OutfitId): void {
    this.appearance.outfit = outfit;
    this.renderSwatches();
    this.onAppearanceChanged(true);
    this.triggerEmote(outfit === 'militar' ? 'tactical' : 'wave', true);
    this.roomPanel.renamed();
  }

  private randomizeAppearance(): void {
    const pick = <T extends string>(arr: SwatchOption<T>[]): T => arr[Math.floor(Math.random() * arr.length)].id;
    this.appearance = {
      name: this.appearance.name,
      outfit: this.appearance.outfit,
      tone: Math.floor(Math.random() * 4),
      color: pick(COLOR_OPTIONS),
      hair: pick(HAIR_OPTIONS),
      hairColor: pick(HAIR_COLOR_OPTIONS),
      face: pick(FACE_OPTIONS),
      build: pick(BUILD_OPTIONS),
      glasses: pick(GLASSES_OPTIONS),
      skin: pick(SKIN_OPTIONS),
      pack: pick(PACK_OPTIONS),
    };
    this.renderSwatches();
    this.onAppearanceChanged(true);
    this.triggerEmote('dance');
  }

  private renderSwatches(): void {
    this.fillSwatches('face-options', FACE_OPTIONS, this.appearance.face ?? 'sonrisa', (id) => {
      this.appearance.face = id;
      this.onAppearanceChanged();
    }, true);
    // Bajo el casco solo se nota el cabello largo
    const hairs = this.appearance.outfit === 'militar' ? HAIR_OPTIONS.filter((h) => UNDER_HELMET.includes(h.id)) : HAIR_OPTIONS;
    this.fillSwatches('hair-options', hairs, hairs.some((h) => h.id === this.appearance.hair) ? this.appearance.hair : 'fade', (id) => {
      this.appearance.hair = id;
      this.onAppearanceChanged();
    }, true);
    this.fillSwatches('hair-color-options', HAIR_COLOR_OPTIONS, this.appearance.hairColor ?? '#18181b', (id) => {
      this.appearance.hairColor = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('skin-options', SKIN_OPTIONS, this.appearance.skin, (id) => {
      this.appearance.skin = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('glasses-options', GLASSES_OPTIONS, this.appearance.glasses, (id) => {
      this.appearance.glasses = id;
      this.onAppearanceChanged();
    }, true);

    this.fillSwatches('color-options', COLOR_OPTIONS, this.appearance.color, (id) => {
      this.appearance.color = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('tone-options', TONE_OPTIONS[this.appearance.outfit], String(this.appearance.tone), (id) => {
      this.appearance.tone = Number(id);
      this.onAppearanceChanged();
    });
    this.kindBtns.forEach((b) => b.classList.toggle('active', b.dataset.outfit === this.appearance.outfit));

    this.fillSwatches('build-options', BUILD_OPTIONS, this.appearance.build, (id) => {
      this.appearance.build = id;
      this.onAppearanceChanged();
    }, true);
    this.fillSwatches('pack-options', PACK_OPTIONS, this.appearance.pack, (id) => {
      this.appearance.pack = id;
      this.onAppearanceChanged();
    }, true);
  }

  private renderWeaponArsenal(): void {
    const list = document.getElementById('weapon-preview-list');
    const stats = document.getElementById('weapon-preview-stats');
    if (!list || !stats) return;
    list.innerHTML = '';

    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `weapon-pill-btn${id === this.previewWeapon ? ' selected' : ''}`;
      btn.style.borderColor = id === this.previewWeapon ? def.color : '';
      btn.innerHTML = `<span class="wp-dot" style="background:${def.color}"></span>${def.name}`;
      btn.addEventListener('click', () => {
        this.previewWeapon = id;
        this.previewAvatar?.weaponModel?.setWeapon(id);
        this.previewAvatar?.weaponModel?.startSwap();
        soundFX.reload(true);
        this.renderWeaponArsenal();
      });
      list.appendChild(btn);
    }

    const w = WEAPONS[this.previewWeapon];
    const dmgPct = Math.min(100, Math.round(((w.damage * w.pellets) / 90) * 100));
    const ratePct = Math.min(100, Math.round(((1 / w.fireRate) / 12) * 100));
    const rangePct = Math.min(100, Math.round((w.range / 130) * 100));
    stats.innerHTML = `
      <div class="wstat-row"><span>DAÑO</span><div class="wstat-bar"><i style="width:${dmgPct}%;background:${w.color}"></i></div><strong>${w.damage}${w.pellets > 1 ? `×${w.pellets}` : ''}</strong></div>
      <div class="wstat-row"><span>CADENCIA</span><div class="wstat-bar"><i style="width:${ratePct}%;background:${w.color}"></i></div><strong>${w.category}</strong></div>
      <div class="wstat-row"><span>ALCANCE</span><div class="wstat-bar"><i style="width:${rangePct}%;background:${w.color}"></i></div><strong>${w.range}m</strong></div>
    `;
  }

  private fillSwatches<T extends string>(
    containerId: string,
    options: SwatchOption<T>[],
    selected: T,
    onSelect: (id: T) => void,
    pillStyle = false,
  ): void {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      if (pillStyle) {
        btn.className = `pill-opt-btn${opt.id === selected ? ' selected' : ''}`;
        btn.innerHTML = `<span class="pill-dot" style="background:${opt.color}"></span>${opt.label}`;
      } else {
        btn.className = `swatch-btn${opt.id === selected ? ' selected' : ''}`;
        btn.title = opt.label;
        btn.style.background = opt.accent
          ? `linear-gradient(135deg, ${opt.color} 55%, ${opt.accent} 55%)`
          : opt.color;
      }
      btn.addEventListener('click', () => {
        onSelect(opt.id);
        this.renderSwatches();
      });
      container.appendChild(btn);
    }
  }

  private onAppearanceChanged(celebrate = false): void {
    this.saveAppearance();
    this.wardrobe[this.activeSlot] = { ...this.appearance };
    this.saveWardrobe();
    this.renderWardrobeSlots();
    this.rebuildPreviewAvatar();
    if (celebrate) this.burstSparks(0x38bdf8);
  }

  private rebuildPreviewAvatar(): void {
    if (this.previewAvatar) {
      this.previewScene.remove(this.previewAvatar.root);
      disposeTree(this.previewAvatar.root);
    }
    this.previewAvatar = buildAvatar(this.appearance);
    this.previewAvatar.weaponModel?.setWeapon(this.previewWeapon);
    this.previewAvatar.root.rotation.y = this.previewYaw;
    this.previewScene.add(this.previewAvatar.root);
  }

  /** El lienzo ocupa toda la pantalla; el personaje se centra en el hueco entre los dos paneles */
  private resizePreview(): void {
    const w = Math.max(180, innerWidth);
    const h = Math.max(180, innerHeight);
    this.previewRenderer.setSize(w, h, false);
    this.previewCamera.aspect = w / h;
    const nav = document.querySelector('.lb-nav')!.getBoundingClientRect();
    const card = (this.activeTab ? this.closetEl : this.playEl).getBoundingClientRect();
    const mid = card.width > 0 ? (nav.right + card.left) / 2 : w / 2;
    this.previewCamera.setViewOffset(w, h, Math.round(w / 2 - mid), Math.round(h * 0.045), w, h);
  }

  private animatePreview = (): void => {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(this.animatePreview);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.stageTime += dt;

    // 1. Tornamesa 360° con inercia + rotación contextual
    if (!this.dragging) {
      if (this.targetYaw !== null) {
        const diff = Math.atan2(Math.sin(this.targetYaw - this.previewYaw), Math.cos(this.targetYaw - this.previewYaw));
        this.previewYaw += diff * Math.min(1, dt * 8);
        if (Math.abs(diff) < 0.015) {
          this.previewYaw = this.targetYaw;
          this.targetYaw = null;
        }
      } else if (Math.abs(this.yawVel) > 0.05) {
        this.previewYaw += this.yawVel * dt;
        this.yawVel *= Math.exp(-dt * 4.5);
      } else if (this.activeTab === 'outfit') {
        this.previewYaw += dt * 0.32;
      }
    }

    // 2. Cámara suave hacia la zona editada (Rostro / Outfit / Mochila / Armas)
    const camLerp = Math.min(1, dt * 7.5);
    this.previewCamera.position.lerp(this.camTargetPos, camLerp);
    this.camCurrentLook.lerp(this.camTargetLook, camLerp);
    this.previewCamera.lookAt(this.camCurrentLook);

    // 3. Animación viva del personaje (respiración + emotes en tiempo real!)
    if (this.emoteTimer > 0) {
      this.emoteTimer -= dt;
      if (this.emoteTimer <= 0) {
        this.activeEmote = 'none';
        document.querySelectorAll<HTMLButtonElement>('.emote-btn').forEach((b) => b.classList.remove('active'));
      }
    }

    if (this.previewAvatar) {
      this.previewAvatar.root.rotation.y = this.previewYaw;
      this.previewAvatar.animate({
        dt,
        speed: 0,
        grounded: true,
        crouching: false,
        prone: false,
        freefall: false,
        parachuting: false,
        aiming: this.activeEmote === 'tactical',
        shooting: false,
        leanStrafe: 0,
        leanForward: 0,
        emote: this.activeEmote,
      });
    }

    // 4. Pulso neón del pedestal y chispas ambientales del estudio
    this.neonRing.rotation.z = this.stageTime * 0.4;
    const pulse = 1 + Math.sin(this.stageTime * 2.4) * 0.025;
    this.neonRing.scale.set(pulse, pulse, 1);

    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = this.sparks[i];
      sp.life += dt;
      sp.y += sp.vy * dt;
      sp.vy = Math.max(0.22, sp.vy * Math.exp(-dt * 1.4));
      if (sp.life >= sp.maxLife || sp.y > 2.4) {
        const ang = Math.random() * Math.PI * 2;
        const r = 0.65 + Math.random() * 0.45;
        sp.x = Math.cos(ang) * r;
        sp.z = Math.sin(ang) * r;
        sp.y = 0.05;
        sp.vy = 0.22 + Math.random() * 0.28;
        sp.life = 0;
        sp.maxLife = 1.8 + Math.random() * 1.5;
      }
      const fade = Math.sin((sp.life / sp.maxLife) * Math.PI);
      const s = sp.size * Math.max(0.01, fade);
      this.dummy.position.set(sp.x, sp.y, sp.z);
      this.dummy.rotation.set(this.stageTime * 2 + i, this.stageTime + i, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    this.previewRenderer.render(this.previewScene, this.previewCamera);
  };

  private loadSavedAppearance(): CharacterAppearance {
    try {
      const raw =
        localStorage.getItem(STORAGE_KEY_APPEARANCE) ||
        localStorage.getItem('suburb_city_character_v1');
      if (!raw) return { ...DEFAULT_APPEARANCE };
      return { ...DEFAULT_APPEARANCE, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_APPEARANCE };
    }
  }

  private saveAppearance(): void {
    try {
      localStorage.setItem(STORAGE_KEY_APPEARANCE, JSON.stringify(this.appearance));
    } catch {
      // Ignorar si el navegador bloquea storage
    }
  }

  private loadWardrobe(): Array<CharacterAppearance | null> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_WARDROBE);
      if (!raw) return [null, null, null];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === 3) return parsed;
    } catch {
      // Ignorar
    }
    return [null, null, null];
  }

  private saveWardrobe(): void {
    try {
      localStorage.setItem(STORAGE_KEY_WARDROBE, JSON.stringify(this.wardrobe));
    } catch {
      // Ignorar
    }
  }
}
