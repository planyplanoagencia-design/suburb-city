import * as THREE from 'three';
import {
  BUILD_OPTIONS,
  DEFAULT_APPEARANCE,
  GLASSES_OPTIONS,
  HAIR_OPTIONS,
  JERSEY_OPTIONS,
  PACK_OPTIONS,
  PANTS_OPTIONS,
  PRESET_BOY,
  PRESET_GIRL,
  SHOES_OPTIONS,
  SKIN_OPTIONS,
  STORAGE_KEY_APPEARANCE,
  SwatchOption,
} from '../config/constants';
import { AvatarRig, buildAvatar } from '../engine/AvatarBuilder';
import { disposeTree } from '../engine/mergeStatic';
import { CharacterAppearance, GameMode, MatchSettings, QualityPreset } from '../types/game';

export class LobbyUI {
  private appearance: CharacterAppearance;
  private mode: GameMode = 'squad';
  private previewRenderer: THREE.WebGLRenderer;
  private previewScene: THREE.Scene;
  private previewCamera: THREE.PerspectiveCamera;
  private previewAvatar: AvatarRig | null = null;
  private previewYaw = 0.2;
  private dragging = false;
  private lastDragX = 0;
  private active = true;
  private rafId = 0;

  private readonly lobbyEl = document.getElementById('lobby-screen')!;
  private readonly nameInput = document.getElementById('player-name-input') as HTMLInputElement;
  private readonly previewNameEl = document.getElementById('preview-player-name')!;
  private readonly previewModeEl = document.getElementById('preview-mode-badge')!;
  private readonly roomInput = document.getElementById('room-code-input') as HTMLInputElement;
  private readonly qualitySelect = document.getElementById('quality-select') as HTMLSelectElement;
  private readonly btnSquad = document.getElementById('btn-mode-squad')!;
  private readonly btnSolo = document.getElementById('btn-mode-solo')!;
  private readonly btnStart = document.getElementById('btn-start-match')!;
  private readonly netPill = document.getElementById('net-status-pill')!;
  private readonly netText = document.getElementById('net-status-text')!;

  constructor(private readonly onStartMatch: (settings: MatchSettings) => void) {
    this.appearance = this.loadSavedAppearance();
    this.nameInput.value = this.appearance.name;
    this.previewNameEl.textContent = this.appearance.name;

    // Preview 3D ultra-ligero del personaje
    const canvas = document.getElementById('avatar-preview-canvas') as HTMLCanvasElement;
    this.previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
    this.previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.previewRenderer.toneMappingExposure = 1.1;

    this.previewScene = new THREE.Scene();
    this.previewCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
    this.previewCamera.position.set(0, 1.25, 3.1);
    this.previewCamera.lookAt(0, 0.95, 0);

    const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x3a2f22, 0.9);
    this.previewScene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff2d5, 1.4);
    keyLight.position.set(4, 8, 3);
    this.previewScene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x88aaff, 0.45);
    rimLight.position.set(-5, 4, -4);
    this.previewScene.add(rimLight);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.16, 16),
      new THREE.MeshLambertMaterial({ color: '#1e293b' }),
    );
    pedestal.position.y = -0.08;
    this.previewScene.add(pedestal);

    this.bindEvents(canvas);
    this.renderSwatches();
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

  public show(): void {
    this.active = true;
    this.lobbyEl.classList.remove('hidden');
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
      this.appearance.name = cleaned || 'Jugador_20';
      this.previewNameEl.textContent = this.appearance.name;
      this.saveAppearance();
    });

    document.getElementById('btn-preset-boy')?.addEventListener('click', () => {
      this.appearance = { ...this.appearance, ...PRESET_BOY };
      this.renderSwatches();
      this.onAppearanceChanged();
    });

    document.getElementById('btn-preset-girl')?.addEventListener('click', () => {
      this.appearance = { ...this.appearance, ...PRESET_GIRL };
      this.renderSwatches();
      this.onAppearanceChanged();
    });

    this.btnSquad.addEventListener('click', () => {
      this.mode = 'squad';
      this.btnSquad.classList.add('active');
      this.btnSolo.classList.remove('active');
      this.previewModeEl.textContent = 'EQUIPO';
    });

    this.btnSolo.addEventListener('click', () => {
      this.mode = 'solo';
      this.btnSolo.classList.add('active');
      this.btnSquad.classList.remove('active');
      this.previewModeEl.textContent = 'SOLO';
    });

    this.btnStart.addEventListener('click', () => {
      const finalName = this.nameInput.value.trim() || 'Jugador_20';
      this.appearance.name = finalName;
      this.saveAppearance();

      const roomCode = (this.roomInput.value.trim().toUpperCase() || 'BARRIO-20').slice(0, 12);
      const quality = (this.qualitySelect.value as QualityPreset) || 'low';
      this.onStartMatch({
        mode: this.mode,
        roomCode,
        quality,
        appearance: { ...this.appearance },
      });
    });

    const onDown = (clientX: number) => {
      this.dragging = true;
      this.lastDragX = clientX;
    };
    const onMove = (clientX: number) => {
      if (!this.dragging) return;
      const dx = clientX - this.lastDragX;
      this.lastDragX = clientX;
      this.previewYaw += dx * 0.015;
    };
    const onUp = () => {
      this.dragging = false;
    };

    canvas.addEventListener('mousedown', (e) => onDown(e.clientX));
    window.addEventListener('mousemove', (e) => onMove(e.clientX));
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('touchstart', (e) => onDown(e.touches[0].clientX), { passive: true });
    window.addEventListener('touchmove', (e) => {
      if (e.touches[0]) onMove(e.touches[0].clientX);
    }, { passive: true });
    window.addEventListener('touchend', onUp);
  }

  private renderSwatches(): void {
    this.fillSwatches('jersey-options', JERSEY_OPTIONS, this.appearance.jersey, (id) => {
      this.appearance.jersey = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('hair-options', HAIR_OPTIONS, this.appearance.hair, (id) => {
      this.appearance.hair = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('build-options', BUILD_OPTIONS, this.appearance.build, (id) => {
      this.appearance.build = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('glasses-options', GLASSES_OPTIONS, this.appearance.glasses, (id) => {
      this.appearance.glasses = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('skin-options', SKIN_OPTIONS, this.appearance.skin, (id) => {
      this.appearance.skin = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('pants-options', PANTS_OPTIONS, this.appearance.pants, (id) => {
      this.appearance.pants = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('shoes-options', SHOES_OPTIONS, this.appearance.shoes, (id) => {
      this.appearance.shoes = id;
      this.onAppearanceChanged();
    });
    this.fillSwatches('pack-options', PACK_OPTIONS, this.appearance.pack, (id) => {
      this.appearance.pack = id;
      this.onAppearanceChanged();
    });
  }

  private fillSwatches<T extends string>(
    containerId: string,
    options: SwatchOption<T>[],
    selected: T,
    onSelect: (id: T) => void,
  ): void {
    const container = document.getElementById(containerId)!;
    container.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swatch-btn${opt.id === selected ? ' selected' : ''}`;
      btn.title = opt.label;
      btn.style.background = opt.accent
        ? `linear-gradient(135deg, ${opt.color} 55%, ${opt.accent} 55%)`
        : opt.color;
      btn.addEventListener('click', () => {
        onSelect(opt.id);
        this.renderSwatches();
      });
      container.appendChild(btn);
    }
  }

  private onAppearanceChanged(): void {
    this.saveAppearance();
    this.rebuildPreviewAvatar();
  }

  private rebuildPreviewAvatar(): void {
    if (this.previewAvatar) {
      this.previewScene.remove(this.previewAvatar.root);
      disposeTree(this.previewAvatar.root);
    }
    this.previewAvatar = buildAvatar(this.appearance, false);
    this.previewAvatar.root.rotation.y = this.previewYaw;
    this.previewScene.add(this.previewAvatar.root);
  }

  private resizePreview(): void {
    const canvas = this.previewRenderer.domElement;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = Math.max(180, parent.clientWidth);
    const h = Math.max(180, parent.clientHeight);
    this.previewRenderer.setSize(w, h, false);
    this.previewCamera.aspect = w / h;
    this.previewCamera.updateProjectionMatrix();
  }

  private animatePreview = (): void => {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(this.animatePreview);
    if (this.previewAvatar) {
      if (!this.dragging) this.previewYaw += 0.008;
      this.previewAvatar.root.rotation.y = this.previewYaw;
    }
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
}
