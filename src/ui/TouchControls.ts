import { soundFX } from '../engine/SoundFX';
import './touch.css';
import { InputState } from '../engine/PlayerController';
import { ControlEditor } from './ControlEditor';

/** Qué mandos tienen sentido ahora: a pie, en el aire, conduciendo o de copiloto */
export type ControlContext = 'foot' | 'air' | 'drive' | 'ride';

const $ = (id: string): HTMLElement => document.getElementById(id)!;

export class TouchControls {
  private keys = new Set<string>();
  private mouseLookX = 0;
  private mouseLookY = 0;
  private mouseFire = false;
  private rightMouseDown = false;
  private leftDragActive = false;
  private lastMousePos = { x: 0, y: 0 };

  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchLookX = 0;
  private touchLookY = 0;

  private sprintToggle = false;
  private autoSprintLocked = false;
  private crouchToggle = false;
  private proneToggle = false;
  private aimToggle = false;
  private aimStage = 0;
  /** Cuántos aumentos tiene el arma en mano (0 = mira normal) */
  private zoomLevels = 0;
  private zoomStep = 0;
  private leanTouch: -1 | 0 | 1 = 0;
  private touchFireRight = false;
  private touchFireLeft = false;

  private jumpQueued = false;
  private jumpEdgeQueued = false;
  private dashQueued = false;
  private fireQueued = false;
  private keyLookQueuedX = 0;
  private keyLookQueuedY = 0;
  private interactQueued = false;
  private reloadQueued = false;
  private medkitQueued = false;
  private glooQueued = false;
  private swapWeaponQueued = false;
  private slotPick: -1 | 0 | 1 | 2 = -1;
  private droneQueued = false;
  private throwHeld = false;
  private throwReleaseQueued = false;
  private cycleThrowableQueued = false;

  // Multi-touch independiente por identificador
  private joystickTouchId: number | null = null;
  private joystickOrigin = { x: 0, y: 0 };
  private lookTouchId: number | null = null;
  private lastLookTouch = { x: 0, y: 0 };
  /** Correr: el pulgar empujado hasta el borde del joystick */
  private touchSprint = false;
  /** Suelta cada botón que siga pisado (fin de partida, regreso, ajustes) */
  private readonly releases: Array<() => void> = [];

  private enabled = false;
  /** Sensibilidad elegida en el lobby; se recuerda en este celular */
  private touchSens = 1;
  /** Por aumento: sin apuntar, apuntando, 4× y 8× */
  private readonly aimSens = [1, 1, 1, 1];
  /** Lo fija el motor en cada cuadro */
  public aimLevel = 0;
  /** 0 a 1: cuánto se frena la vista porque hay un rival bajo la mira */
  public brake = 0;
  private vibrate = true;
  private touchModeVisible = false;
  private context: ControlContext = 'foot';
  private canSwap = false;
  private readonly editor = new ControlEditor(() => this.releaseAll());

  private readonly touchRootEl = document.getElementById('touch-controls')!;
  private readonly pcHelpEl = document.getElementById('pc-controls-hint')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly joyZone = document.getElementById('touch-joystick-zone')!;
  private readonly joyBase = document.getElementById('touch-joystick-base')!;
  private readonly knobEl = document.getElementById('touch-joystick-knob')!;
  private readonly sprintLockEl = document.getElementById('sprint-lock-indicator')!;
  private readonly lookZone = document.getElementById('touch-look-zone')!;
  private readonly rotateOverlayEl = document.getElementById('rotate-landscape-overlay')!;

  constructor(private readonly gameCanvas: HTMLCanvasElement) {
    const isTouchDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      ('ontouchstart' in window && navigator.maxTouchPoints > 0);
    this.setTouchModeVisible(isTouchDevice);

    $('btn-toggle-touch').addEventListener('click', () => this.setTouchModeVisible(!this.touchModeVisible));
    $('btn-fullscreen').addEventListener('click', () => void this.requestLandscapeFullscreen());
    $('btn-rotate-fullscreen').addEventListener('click', () => void this.requestLandscapeFullscreen());

    window.addEventListener('resize', () => this.checkOrientation());
    window.addEventListener('orientationchange', () => this.checkOrientation());

    this.bindSettings();
    this.bindKeyboardMouse();
    this.bindTouch();
  }

  private bindSettings(): void {
    const modal = $('settings-modal');
    const open = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      this.releaseAll();
      if (document.pointerLockElement) document.exitPointerLock();
      $('btn-exit-lobby').classList.toggle('hidden', !this.enabled);
      modal.classList.remove('hidden');
    };
    for (const id of ['btn-menu', 'btn-settings']) {
      $(id).addEventListener('touchstart', open);
      $(id).addEventListener('click', open);
    }
    for (const id of ['btn-close-settings', 'btn-exit-lobby', 'btn-open-stats']) {
      $(id).addEventListener('click', () => modal.classList.add('hidden'));
    }
    $('btn-edit-controls').addEventListener('click', () => {
      modal.classList.add('hidden');
      this.setTouchModeVisible(true);
      this.editor.open();
    });
    const slider = (id: string, key: string, set: (v: number) => void) => {
      const el = $(id) as HTMLInputElement;
      try {
        el.value = localStorage.getItem(key) ?? '1';
      } catch {
        // Sin almacenamiento: se usa la media
      }
      const apply = () => {
        set(Number(el.value));
        el.previousElementSibling!.textContent = `${Math.round(Number(el.value) * 100)}%`;
        try {
          localStorage.setItem(key, el.value);
        } catch {
          // No se pudo guardar; vale para esta visita
        }
      };
      el.addEventListener('input', apply);
      apply();
    };
    slider('sens-look', 'suburb_city_sens', (v) => (this.touchSens = v));
    slider('sens-aim', 'suburb_city_sens_aim', (v) => (this.aimSens[1] = v));
    slider('sens-4x', 'suburb_city_sens_4x', (v) => (this.aimSens[2] = v));
    slider('sens-8x', 'suburb_city_sens_8x', (v) => (this.aimSens[3] = v));
    let all = 1;
    let steps = 1;
    slider('vol-all', 'suburb_city_vol', (v) => soundFX.setVolume((all = v), steps));
    slider('vol-steps', 'suburb_city_vol_pasos', (v) => soundFX.setVolume(all, (steps = v)));
    const check = (id: string, key: string, apply: (on: boolean) => void) => {
      const el = $(id) as HTMLInputElement;
      el.checked = true;
      try {
        el.checked = localStorage.getItem(key) !== '0';
      } catch {
        // Sin almacenamiento: encendido
      }
      apply(el.checked);
      el.addEventListener('change', () => {
        apply(el.checked);
        try {
          localStorage.setItem(key, el.checked ? '1' : '0');
        } catch {
          // No se pudo guardar; vale para esta visita
        }
      });
    };
    check('set-vib', 'suburb_city_vib', (on) => (this.vibrate = on));
    check('set-zombies', 'suburb_city_hacheros', () => undefined);
  }

  public get touchMode(): boolean {
    return this.touchModeVisible;
  }

  /** Vibración del celular (Android; el iPhone no la permite en la web) */
  public buzz(ms: number): void {
    if (this.vibrate && this.touchModeVisible) navigator.vibrate?.(ms);
  }

  /** Muestra solo los botones que sirven en este momento */
  public setContext(ctx: ControlContext): void {
    if (ctx === this.context) return;
    this.context = ctx;
    this.touchRootEl.dataset.ctx = ctx;
    document.getElementById('tbtn-drone')!.classList.toggle('hidden', ctx === 'drive' || ctx === 'ride');
    for (const r of this.releases) r(); // el joystick sigue: aterrizar no corta la carrera
  }

  /** Hay un aliado a bordo con quien cambiar de puesto */
  public setCanSwap(on: boolean): void {
    if (this.canSwap === on) return;
    this.canSwap = on;
    this.touchRootEl.classList.toggle('can-swap', on);
  }

  private addLook(dx: number, dy: number): void {
    // Un giro rápido no se frena: solo ayuda a quien ya está apuntando
    const slow = 1 - this.brake * Math.max(0, 1 - Math.hypot(dx, dy) / 22);
    const k = this.touchSens * this.aimSens[this.aimLevel] * slow;
    this.touchLookX += dx * 1.75 * k;
    this.touchLookY += dy * 1.45 * k;
  }

  /** Levanta todos los dedos: ningún botón puede quedarse pisado */
  private releaseAll(): void {
    this.keys.clear();
    this.mouseFire = this.rightMouseDown = this.leftDragActive = false;
    this.joystickTouchId = this.lookTouchId = null;
    this.touchMoveX = this.touchMoveZ = 0;
    this.touchSprint = this.autoSprintLocked = false;
    for (const r of this.releases) r();
    this.touchFireLeft = this.touchFireRight = this.fireQueued = false;
    this.throwHeld = this.throwReleaseQueued = false;
    this.knobEl.style.transform = '';
    this.sprintLockEl.classList.remove('active');
    this.joyBase.classList.remove('on');
  }

  /** El arma cambió: la mira empieza apagada y, si es telescópica, MIRA pasa por cada aumento */
  public setZoomLevels(n: number): void {
    this.zoomLevels = n;
    this.aimStage = 0;
    this.aimToggle = false;
    this.syncStanceButtons();
  }

  public setTouchModeVisible(visible: boolean): void {
    this.touchModeVisible = visible;
    this.touchRootEl.classList.toggle('hidden', !visible);
    document.body.classList.toggle('touch', visible);
    this.pcHelpEl.classList.toggle('hidden', visible);
    this.checkOrientation();
  }

  public setEnabled(active: boolean): void {
    this.enabled = active;
    this.fireQueued = false; // un disparo pendiente no pasa a la partida siguiente
    if (active && this.touchModeVisible) void this.requestLandscapeFullscreen();
    this.checkOrientation();
    if (!active) {
      this.releaseAll();
      this.sprintToggle = this.crouchToggle = this.proneToggle = this.aimToggle = false;
      this.aimStage = 0;
      this.leanTouch = 0;
      this.jumpQueued = this.jumpEdgeQueued = this.dashQueued = false;
      this.interactQueued = this.reloadQueued = this.medkitQueued = false;
      this.glooQueued = this.swapWeaponQueued = this.droneQueued = false;
      this.cycleThrowableQueued = false;
      this.syncStanceButtons();
      this.crosshairEl.classList.remove('ads');
      if (document.pointerLockElement === this.gameCanvas) {
        document.exitPointerLock?.();
      }
    }
  }

  public consumeInput(dt: number): InputState {
    let moveX = this.touchMoveX;
    let moveZ = this.autoSprintLocked ? 1 : this.touchMoveZ;

    if (this.keys.has('KeyA')) moveX -= 1;
    if (this.keys.has('KeyD')) moveX += 1;
    if (this.keys.has('KeyW')) moveZ += 1;
    if (this.keys.has('KeyS')) moveZ -= 1;

    // Flechas del teclado para girar 360° en PC/laptop
    const keyTurnSpeed = 480 * dt;
    let keyLookX = 0;
    let keyLookY = 0;
    if (this.keys.has('ArrowLeft')) keyLookX -= keyTurnSpeed;
    if (this.keys.has('ArrowRight')) keyLookX += keyTurnSpeed;
    if (this.keys.has('ArrowUp')) keyLookY -= keyTurnSpeed * 0.55;
    if (this.keys.has('ArrowDown')) keyLookY += keyTurnSpeed * 0.55;

    const aimHeld = this.aimToggle || (this.rightMouseDown && !this.touchModeVisible);
    const fireHeld =
      this.mouseFire ||
      this.touchFireRight ||
      this.touchFireLeft ||
      this.keys.has('KeyF') ||
      this.fireQueued;
    const sprintHeld =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.sprintToggle ||
      this.touchSprint ||
      this.autoSprintLocked;

    this.crosshairEl.classList.toggle('ads', aimHeld);

    const keyLean = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    const leanDir = keyLean !== 0 ? keyLean : this.leanTouch;

    const input: InputState = {
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      lookDeltaX: this.mouseLookX + this.touchLookX + keyLookX + this.keyLookQueuedX,
      lookDeltaY: this.mouseLookY + this.touchLookY + keyLookY + this.keyLookQueuedY,
      sprint: sprintHeld,
      crouch: this.crouchToggle,
      prone: this.proneToggle,
      aimHeld,
      jumpPressed: this.jumpQueued || this.keys.has('Space'),
      jumpEdge: this.jumpEdgeQueued,
      dashPressed: this.dashQueued,
      leanDir,
      fireHeld,
      interactPressed: this.interactQueued,
      reloadPressed: this.reloadQueued,
      medkitPressed: this.medkitQueued,
      glooPressed: this.glooQueued,
      swapWeaponPressed: this.swapWeaponQueued,
      slotPick: this.slotPick,
      droneTogglePressed: this.droneQueued,
      zoomStep: this.zoomStep,
      throwHeld: this.throwHeld || this.keys.has('KeyT'),
      throwRelease: this.throwReleaseQueued,
      cycleThrowablePressed: this.cycleThrowableQueued,
    };

    // Si salta, levantarse automáticamente de agachado / pecho a tierra y centrar torso
    if (input.jumpPressed && (this.crouchToggle || this.proneToggle || this.leanTouch !== 0)) {
      this.crouchToggle = false;
      this.proneToggle = false;
      this.leanTouch = 0;
      this.syncStanceButtons();
    }

    this.mouseLookX = 0;
    this.mouseLookY = 0;
    this.touchLookX = 0;
    this.touchLookY = 0;
    this.keyLookQueuedX = 0;
    this.keyLookQueuedY = 0;
    this.fireQueued = false;
    this.jumpQueued = false;
    this.jumpEdgeQueued = false;
    this.dashQueued = false;
    this.interactQueued = false;
    this.reloadQueued = false;
    this.medkitQueued = false;
    this.glooQueued = false;
    this.swapWeaponQueued = false;
    this.slotPick = -1;
    this.droneQueued = false;
    this.throwReleaseQueued = false;
    this.cycleThrowableQueued = false;
    this.zoomStep = 0;

    return input;
  }

  /** Sale de agachado suavemente al terminar un deslizamiento (Slide). */
  public clearAim(): void {
    this.aimStage = 0;
    this.aimToggle = false;
    this.leanTouch = 0;
    this.syncStanceButtons();
  }

  public clearCrouch(): void {
    if (!this.crouchToggle) return;
    this.crouchToggle = false;
    this.syncStanceButtons();
  }

  private async requestLandscapeFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignorar si el navegador bloquea fullscreen
    }
    try {
      const orientation = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // iOS Safari no soporta orientation.lock; el usuario gira manualmente
    }
    this.checkOrientation();
  }

  private checkOrientation(): void {
    // Siempre horizontal, también en el menú
    this.rotateOverlayEl.classList.toggle('hidden', !this.touchModeVisible || window.innerHeight <= window.innerWidth);
  }

  private syncStanceButtons(): void {
    document.getElementById('tbtn-crouch')?.classList.toggle('active', this.crouchToggle || this.proneToggle);
    $('tbtn-crouch').dataset.n = this.proneToggle ? 'SUELO' : '';
    this.touchRootEl.classList.toggle('aiming', this.aimToggle);
    document.getElementById('tbtn-aim')?.classList.toggle('active', this.aimToggle);
    document.getElementById('tbtn-lean-l')?.classList.toggle('active', this.leanTouch === -1);
    document.getElementById('tbtn-lean-r')?.classList.toggle('active', this.leanTouch === 1);
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, input, select, a, #lobby-screen, #victory-modal, #settings-modal, #mando-editor, #rotate-landscape-overlay'));
  }

  private bindKeyboardMouse(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.fireQueued = true;
      if (e.code === 'ArrowLeft') this.keyLookQueuedX -= 22;
      if (e.code === 'ArrowRight') this.keyLookQueuedX += 22;
      if (e.code === 'ArrowUp') this.keyLookQueuedY -= 12;
      if (e.code === 'ArrowDown') this.keyLookQueuedY += 12;
      if (e.code === 'Space') {
        this.jumpQueued = true;
        if (!e.repeat) this.jumpEdgeQueued = true;
      }
      if (e.code === 'KeyB' && !e.repeat) this.dashQueued = true;
      if (e.code === 'KeyC' && !e.repeat) {
        this.crouchToggle = !this.crouchToggle;
        if (this.crouchToggle) this.proneToggle = false;
        this.syncStanceButtons();
      }
      if (e.code === 'KeyZ' && !e.repeat) {
        this.proneToggle = !this.proneToggle;
        if (this.proneToggle) this.crouchToggle = false;
        this.syncStanceButtons();
      }
      if (e.code === 'KeyE' && !e.repeat) this.interactQueued = true;
      if (e.code === 'KeyR') this.reloadQueued = true;
      if (e.code === 'KeyH' && !e.repeat) this.medkitQueued = true;
      if (e.code === 'KeyG' && !e.repeat) this.glooQueued = true;
      if (e.code === 'KeyX' && !e.repeat) this.cycleThrowableQueued = true;
      if (/^Digit[123]$/.test(e.code)) this.slotPick = (Number(e.code[5]) - 1) as 0 | 1 | 2;
      if (e.code === 'Tab') {
        if (e.code === 'Tab') e.preventDefault();
        this.swapWeaponQueued = true;
      }
      if (e.code === 'KeyV' && !e.repeat) this.droneQueued = true;
    });

    window.addEventListener('keyup', (e) => {
      if (this.enabled && e.code === 'KeyT' && this.keys.has('KeyT')) {
        this.throwReleaseQueued = true;
      }
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFire = false;
      this.rightMouseDown = false;
      this.leftDragActive = false;
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.enabled && e.deltaY !== 0) this.zoomStep = e.deltaY < 0 ? 1 : -1;
      },
      { passive: true },
    );

    // Con el ratón suelto la vista no gira y parece que el juego se trabó: se dice cómo seguir
    const hint = $('lock-hint');
    setInterval(() => {
      const loose = this.enabled && !this.touchModeVisible && document.pointerLockElement !== this.gameCanvas;
      hint.classList.toggle('hidden', !loose || this.leftDragActive || this.rightMouseDown || !$('settings-modal').classList.contains('hidden'));
    }, 400);

    window.addEventListener('contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.isInteractiveUiTarget(e.target)) return;
      this.lastMousePos = { x: e.clientX, y: e.clientY };

      if (e.button === 0) {
        this.mouseFire = true;
        this.leftDragActive = true;
        if (!this.touchModeVisible && document.pointerLockElement !== this.gameCanvas) {
          try {
            const p = this.gameCanvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Arrastre sirve como respaldo automático
          }
        }
      } else if (e.button === 2) {
        this.rightMouseDown = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseFire = false;
        this.leftDragActive = false;
      }
      if (e.button === 2) {
        this.rightMouseDown = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;

      if (document.pointerLockElement === this.gameCanvas) {
        const k = this.touchSens * this.aimSens[this.aimLevel];
        this.mouseLookX += e.movementX * 1.15 * k;
        this.mouseLookY += e.movementY * 1.05 * k;
      } else if (this.rightMouseDown || this.leftDragActive) {
        const dx = e.clientX - this.lastMousePos.x;
        const dy = e.clientY - this.lastMousePos.y;
        this.lastMousePos = { x: e.clientX, y: e.clientY };
        this.mouseLookX += dx * 1.6;
        this.mouseLookY += dy * 1.3;
      }
    });
  }

  private bindTouch(): void {
    // Joystick flotante: nace donde cae el pulgar
    const joy = this.joyZone;
    joy.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled || this.joystickTouchId !== null) return;
        const t = e.changedTouches[0];
        this.joystickTouchId = t.identifier;
        const rect = joy.getBoundingClientRect();
        this.joystickOrigin = { x: t.clientX, y: t.clientY };
        this.joyBase.style.left = `${t.clientX - rect.left}px`;
        this.joyBase.style.top = `${t.clientY - rect.top}px`;
        this.joyBase.classList.add('on');
        this.autoSprintLocked = false;
        this.updateJoystick(t.clientX, t.clientY);
      },
      { passive: true },
    );
    joy.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.joystickTouchId) this.updateJoystick(t.clientX, t.clientY);
        }
      },
      { passive: true },
    );
    const endJoystick = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.joystickTouchId) continue;
        this.joystickTouchId = null;
        this.touchMoveX = this.touchMoveZ = 0;
        this.touchSprint = false;
        this.knobEl.style.transform = this.autoSprintLocked ? 'translate(0, -42px)' : '';
        this.joyBase.classList.toggle('on', this.autoSprintLocked);
        this.joyBase.style.left = this.joyBase.style.top = ''; // vuelve a su sitio de descanso
      }
    };
    joy.addEventListener('touchend', endJoystick);
    joy.addEventListener('touchcancel', endJoystick);

    // Toda la mitad derecha gira la cámara
    let last = { x: 0, y: 0 };
    this.lookZone.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled || this.lookTouchId !== null) return;
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        last = { x: t.clientX, y: t.clientY };
      },
      { passive: true },
    );
    this.lookZone.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier !== this.lookTouchId) continue;
          this.addLook(t.clientX - last.x, t.clientY - last.y);
          last = { x: t.clientX, y: t.clientY };
        }
      },
      { passive: true },
    );
    const endLook = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === this.lookTouchId) this.lookTouchId = null;
    };
    this.lookZone.addEventListener('touchend', endLook);
    this.lookZone.addEventListener('touchcancel', endLook);

    // Botones. Disparar y lanzar se mantienen; los demás actúan al tocar
    const fire = (side: 'touchFireLeft' | 'touchFireRight') =>
      [() => (this[side] = this.fireQueued = true), () => (this[side] = false)] as const;
    this.bindButton('tbtn-fire', ...fire('touchFireRight'), 0);
    this.bindButton('tbtn-fire-left', ...fire('touchFireLeft'), 0);
    this.bindButton('tbtn-throw', () => (this.throwHeld = true), () => {
      if (this.throwHeld) this.throwReleaseQueued = true;
      this.throwHeld = false;
    }, 0);

    this.bindButton('tbtn-jump', () => (this.jumpQueued = this.jumpEdgeQueued = true));
    this.bindButton('tbtn-dash', () => (this.dashQueued = true));
    this.bindButton('btn-use-dash', () => (this.dashQueued = true));
    this.bindButton('tbtn-reload', () => (this.reloadQueued = true));
    this.bindButton('tbtn-gloo', () => (this.glooQueued = true));
    this.bindButton('btn-use-gloo', () => (this.glooQueued = true));
    this.bindButton('tbtn-drone', () => (this.droneQueued = true));
    this.bindButton('tbtn-seat', () => (this.droneQueued = true)); // en un vehículo, el dron es cambiar de puesto
    this.bindButton('tbtn-heal', () => (this.medkitQueued = true));
    this.bindButton('tbtn-swap', () => (this.swapWeaponQueued = true));
    this.bindButton('btn-use-medkit', () => (this.medkitQueued = true));
    this.bindButton('hud-action-prompt', () => (this.interactQueued = true));

    const lean = (d: -1 | 1) => () => {
      this.leanTouch = this.leanTouch === d ? 0 : d;
      this.syncStanceButtons();
    };
    this.bindButton('tbtn-lean-l', lean(-1));
    this.bindButton('tbtn-lean-r', lean(1));

    // Un solo botón de postura: tocar agacha o levanta, mantener tira al suelo
    let hold = 0;
    this.bindButton('tbtn-crouch', () => {
      if (this.proneToggle) this.proneToggle = false;
      else {
        this.crouchToggle = !this.crouchToggle;
        const running = this.touchSprint || this.autoSprintLocked; // corriendo, agacharse es deslizarse
        if (!running) {
          hold = window.setTimeout(() => {
            this.crouchToggle = false;
            this.proneToggle = true;
            this.syncStanceButtons();
          }, 380);
        }
      }
      this.syncStanceButtons();
    }, () => clearTimeout(hold));

    this.bindButton('tbtn-aim', () => {
      if (this.zoomLevels > 1) {
        // Francotirador: 1.er toque apunta, 2.º acerca más, 3.º baja la mira
        this.aimStage = (this.aimStage + 1) % (this.zoomLevels + 1);
        this.aimToggle = this.aimStage > 0;
        this.zoomStep = this.aimStage > 1 ? 1 : -9;
      } else this.aimToggle = !this.aimToggle;
      if (!this.aimToggle) this.leanTouch = 0; // los botones de asomarse se esconden
      this.syncStanceButtons();
    });
  }

  /**
   * Botón con su propio dedo. Si el dedo se desliza fuera de `slack` píxeles, también gira la cámara:
   * se puede saltar, apuntar o disparar sin perder al rival de vista.
   */
  private bindButton(id: string, down: () => void, up?: () => void, slack = 7): void {
    const el = $(id);
    let finger: number | null = null;
    let x = 0;
    let y = 0;
    let sliding = false;
    let pressed = false;
    let touchedAt = -1e4;
    const press = () => {
      pressed = true;
      el.classList.add('press');
      down();
    };
    const release = () => {
      finger = null;
      if (!pressed) return;
      pressed = false;
      el.classList.remove('press');
      up?.();
    };
    this.releases.push(release);

    el.addEventListener('touchstart', (e) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      touchedAt = e.timeStamp;
      if (!this.enabled || finger !== null) return;
      const t = e.changedTouches[0];
      finger = t.identifier;
      x = t.clientX;
      y = t.clientY;
      sliding = slack === 0;
      this.buzz(9);
      press();
    });
    el.addEventListener('touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== finger) continue;
        const dx = t.clientX - x;
        const dy = t.clientY - y;
        if (!sliding && Math.hypot(dx, dy) < slack) continue;
        if (sliding) this.addLook(dx, dy);
        sliding = true;
        x = t.clientX;
        y = t.clientY;
      }
    });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === finger) release();
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    // Con ratón (PC con los mandos a la vista)
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      // Tras un toque, algunos navegadores mandan además un clic: contarlo gastaría dos botiquines
      if (this.enabled && e.timeStamp - touchedAt > 900) press();
    });
    window.addEventListener('mouseup', () => finger === null && release());
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const maxR = 44;
    let dx = clientX - this.joystickOrigin.x;
    let dy = clientY - this.joystickOrigin.y;
    const dist = Math.hypot(dx, dy);

    // Empujar hasta el borde hacia adelante corre; más arriba, sigue corriendo al soltar
    this.touchSprint = dist > maxR && dy < -dist * 0.6;
    this.autoSprintLocked = dy < -72 && Math.abs(dx) < 34;
    this.sprintLockEl.classList.toggle('active', this.autoSprintLocked);

    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
      // Si el pulgar se pasa mucho, la base lo sigue: cambiar de dirección responde enseguida
      const over = dist - 92;
      if (over > 0) {
        this.joystickOrigin.x += (dx / maxR) * over;
        this.joystickOrigin.y += (dy / maxR) * over;
      }
    }
    this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    // Zona muerta pequeña: apoyar el pulgar no mueve al personaje
    const k = dist < 7 ? 0 : 1 / maxR;
    this.touchMoveX = dx * k;
    this.touchMoveZ = -dy * k;
  }
}
