import { InputState } from '../engine/PlayerController';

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
  private droneQueued = false;
  private throwHeld = false;
  private throwReleaseQueued = false;
  private cycleThrowableQueued = false;

  // Multi-touch independiente por identificador
  private joystickTouchId: number | null = null;
  private joystickOrigin = { x: 0, y: 0 };
  private lookTouchId: number | null = null;
  private lastLookTouch = { x: 0, y: 0 };
  private fireDragTouchId: number | null = null;
  private lastFireDragTouch = { x: 0, y: 0 };

  private enabled = false;
  /** Sensibilidad elegida en el lobby; se recuerda en este celular */
  private touchSens = 1;
  private touchModeVisible = false;
  private rotateDismissed = false;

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

    document.getElementById('btn-toggle-touch')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setTouchModeVisible(!this.touchModeVisible);
    });

    document.getElementById('btn-fullscreen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestLandscapeFullscreen();
    });

    document.getElementById('btn-rotate-fullscreen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestLandscapeFullscreen();
    });

    document.getElementById('btn-rotate-dismiss')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rotateDismissed = true;
      this.rotateOverlayEl.classList.add('hidden');
    });

    window.addEventListener('resize', () => this.checkOrientation());
    window.addEventListener('orientationchange', () => this.checkOrientation());

    this.bindSensitivity();
    this.bindKeyboardMouse();
    this.bindTouch();
  }

  private bindSensitivity(): void {
    const select = document.getElementById('sens-select') as HTMLSelectElement | null;
    if (!select) return;
    try {
      const saved = localStorage.getItem('suburb_city_sens');
      if (saved && Array.from(select.options).some((o) => o.value === saved)) select.value = saved;
    } catch {
      // Sin almacenamiento: se usa la media
    }
    const apply = () => {
      this.touchSens = Number(select.value) || 1;
      try {
        localStorage.setItem('suburb_city_sens', select.value);
      } catch {
        // No se pudo guardar; vale para esta visita
      }
    };
    select.addEventListener('change', apply);
    this.touchSens = Number(select.value) || 1;
  }

  public setTouchModeVisible(visible: boolean): void {
    this.touchModeVisible = visible;
    this.touchRootEl.classList.toggle('hidden', !visible);
    this.pcHelpEl.classList.toggle('hidden', visible);
    this.checkOrientation();
  }

  public setEnabled(active: boolean): void {
    this.enabled = active;
    this.fireQueued = false; // un disparo pendiente no pasa a la partida siguiente
    if (active && this.touchModeVisible) void this.requestLandscapeFullscreen();
    this.checkOrientation();
    if (!active) {
      this.keys.clear();
      this.mouseFire = false;
      this.rightMouseDown = false;
      this.leftDragActive = false;
      this.touchFireRight = false;
      this.touchFireLeft = false;
      this.autoSprintLocked = false;
      this.sprintToggle = false;
      this.aimToggle = false;
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      // Soltar dedos y posturas: si no, la siguiente partida empieza con el joystick bloqueado
      this.joystickTouchId = null;
      this.lookTouchId = null;
      this.fireDragTouchId = null;
      this.crouchToggle = false;
      this.proneToggle = false;
      this.leanTouch = 0;
      this.jumpQueued = this.jumpEdgeQueued = this.dashQueued = false;
      this.interactQueued = this.reloadQueued = this.medkitQueued = false;
      this.glooQueued = this.swapWeaponQueued = this.droneQueued = false;
      this.throwHeld = false;
      this.throwReleaseQueued = false;
      this.cycleThrowableQueued = false;
      document.querySelectorAll('.tbtn.firing').forEach((b) => b.classList.remove('firing'));
      this.syncStanceButtons();
      this.knobEl.style.transform = 'translate(0px, 0px)';
      this.sprintLockEl.classList.remove('active');
      this.crosshairEl.classList.remove('ads');
      this.rotateOverlayEl.classList.add('hidden');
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
      droneTogglePressed: this.droneQueued,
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
    this.droneQueued = false;
    this.throwReleaseQueued = false;
    this.cycleThrowableQueued = false;

    return input;
  }

  /** Sale de agachado suavemente al terminar un deslizamiento (Slide). */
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
    if (!this.enabled || !this.touchModeVisible || this.rotateDismissed) {
      this.rotateOverlayEl.classList.add('hidden');
      return;
    }
    const isPortrait = window.innerHeight > window.innerWidth;
    this.rotateOverlayEl.classList.toggle('hidden', !isPortrait);
  }

  private syncStanceButtons(): void {
    document.getElementById('tbtn-crouch')?.classList.toggle('active', this.crouchToggle);
    document.getElementById('tbtn-prone')?.classList.toggle('active', this.proneToggle);
    document.getElementById('tbtn-sprint')?.classList.toggle('active', this.sprintToggle || this.autoSprintLocked);
    document.getElementById('tbtn-aim')?.classList.toggle('active', this.aimToggle);
    document.getElementById('tbtn-lean-l')?.classList.toggle('active', this.leanTouch === -1);
    document.getElementById('tbtn-lean-r')?.classList.toggle('active', this.leanTouch === 1);
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, input, select, a, #lobby-screen, #victory-modal, #rotate-landscape-overlay'));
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
      if (e.code === 'KeyH') this.medkitQueued = true;
      if (e.code === 'KeyG') this.glooQueued = true;
      if (e.code === 'KeyX' || e.code === 'Digit3') this.cycleThrowableQueued = true;
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Tab') {
        if (e.code === 'Tab') e.preventDefault();
        this.swapWeaponQueued = true;
      }
      if (e.code === 'KeyV') this.droneQueued = true;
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
        this.mouseLookX += e.movementX * 1.15;
        this.mouseLookY += e.movementY * 1.05;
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
    // 1. Joystick FLOTANTE izquierdo + Auto-Sprint Lock (estilo Free Fire)
    this.joyZone.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled || this.joystickTouchId !== null) return;
        const t = e.changedTouches[0];
        this.joystickTouchId = t.identifier;
        const rect = this.joyZone.getBoundingClientRect();
        this.joystickOrigin = { x: t.clientX, y: t.clientY };
        // Posicionar base flotante donde cayó el pulgar
        const localX = Math.max(52, Math.min(rect.width - 52, t.clientX - rect.left));
        const localY = Math.max(52, Math.min(rect.height - 52, t.clientY - rect.top));
        this.joyBase.style.left = `${localX}px`;
        this.joyBase.style.top = `${localY}px`;
        this.autoSprintLocked = false;
        this.sprintLockEl.classList.remove('active');
        this.updateJoystick(t.clientX, t.clientY);
      },
      { passive: true },
    );

    this.joyZone.addEventListener(
      'touchmove',
      (e) => {
        if (!this.enabled || this.joystickTouchId === null) return;
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.joystickTouchId) {
            this.updateJoystick(t.clientX, t.clientY);
          }
        }
      },
      { passive: true },
    );

    const endJoystick = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joystickTouchId) {
          this.joystickTouchId = null;
          if (!this.autoSprintLocked) {
            this.touchMoveX = 0;
            this.touchMoveZ = 0;
            this.knobEl.style.transform = 'translate(0px, 0px)';
          } else {
            this.touchMoveX = 0;
            this.touchMoveZ = 1;
            this.knobEl.style.transform = 'translate(0px, -42px)';
          }
        }
      }
    };
    this.joyZone.addEventListener('touchend', endJoystick);
    this.joyZone.addEventListener('touchcancel', endJoystick);

    // 2. Zona derecha de giro de cámara 360° libre
    this.lookZone.addEventListener(
      'touchstart',
      (e) => {
        if (!this.enabled || this.lookTouchId !== null) return;
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        this.lastLookTouch = { x: t.clientX, y: t.clientY };
      },
      { passive: true },
    );

    this.lookZone.addEventListener(
      'touchmove',
      (e) => {
        if (!this.enabled || this.lookTouchId === null) return;
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.lookTouchId) {
            this.touchLookX += (t.clientX - this.lastLookTouch.x) * 1.8 * this.touchSens;
            this.touchLookY += (t.clientY - this.lastLookTouch.y) * 1.45 * this.touchSens;
            this.lastLookTouch = { x: t.clientX, y: t.clientY };
          }
        }
      },
      { passive: true },
    );

    const endLook = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook);
    this.lookZone.addEventListener('touchcancel', endLook);

    // 3. Botón de Disparo DERECHO con Drag-to-Aim (dispara + gira/sube la mira con el mismo dedo, sello de Free Fire)
    const fireRightBtn = document.getElementById('tbtn-fire')!;
    fireRightBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.enabled) return;
      const t = e.changedTouches[0];
      this.fireDragTouchId = t.identifier;
      this.lastFireDragTouch = { x: t.clientX, y: t.clientY };
      this.touchFireRight = true;
      fireRightBtn.classList.add('firing');
    });
    fireRightBtn.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.fireDragTouchId) {
          this.touchLookX += (t.clientX - this.lastFireDragTouch.x) * 1.7 * this.touchSens;
          this.touchLookY += (t.clientY - this.lastFireDragTouch.y) * 1.5 * this.touchSens;
          this.lastFireDragTouch = { x: t.clientX, y: t.clientY };
        }
      }
    });
    const endFireRight = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.fireDragTouchId) {
          this.fireDragTouchId = null;
          this.touchFireRight = false;
          fireRightBtn.classList.remove('firing');
        }
      }
    };
    fireRightBtn.addEventListener('touchend', endFireRight);
    fireRightBtn.addEventListener('touchcancel', endFireRight);
    fireRightBtn.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      this.touchFireRight = true;
      this.fireQueued = true;
    });
    fireRightBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.fireQueued = true;
    });
    fireRightBtn.addEventListener('mouseup', () => (this.touchFireRight = false));

    // 4. Botón de Disparo IZQUIERDO secundario (para disparar con pulgar izq mientras apuntas con derecho)
    const fireLeftBtn = document.getElementById('tbtn-fire-left')!;
    fireLeftBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.enabled) return;
      this.touchFireLeft = true;
      this.fireQueued = true;
      fireLeftBtn.classList.add('firing');
    });
    const endFireLeft = () => {
      this.touchFireLeft = false;
      fireLeftBtn.classList.remove('firing');
    };
    fireLeftBtn.addEventListener('touchend', endFireLeft);
    fireLeftBtn.addEventListener('touchcancel', endFireLeft);
    fireLeftBtn.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      this.touchFireLeft = true;
      this.fireQueued = true;
    });
    fireLeftBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.fireQueued = true;
    });
    fireLeftBtn.addEventListener('mouseup', () => (this.touchFireLeft = false));

    // Tocar el banner amarillo de recoger también recoge al instante (como Free Fire)
    document.getElementById('hud-action-prompt')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.interactQueued = true;
    });

    const bindTap = (id: string, onTap: () => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.enabled) onTap();
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.enabled) onTap();
      });
    };

    bindTap('tbtn-jump', () => {
      this.jumpQueued = true;
      this.jumpEdgeQueued = true;
    });
    bindTap('tbtn-dash', () => (this.dashQueued = true));
    bindTap('btn-use-dash', () => (this.dashQueued = true));
    bindTap('tbtn-lean-l', () => {
      this.leanTouch = this.leanTouch === -1 ? 0 : -1;
      this.syncStanceButtons();
    });
    bindTap('tbtn-lean-r', () => {
      this.leanTouch = this.leanTouch === 1 ? 0 : 1;
      this.syncStanceButtons();
    });
    bindTap('tbtn-crouch', () => {
      this.crouchToggle = !this.crouchToggle;
      if (this.crouchToggle) this.proneToggle = false;
      this.syncStanceButtons();
    });
    bindTap('tbtn-prone', () => {
      this.proneToggle = !this.proneToggle;
      if (this.proneToggle) this.crouchToggle = false;
      this.syncStanceButtons();
    });
    bindTap('tbtn-aim', () => {
      this.aimToggle = !this.aimToggle;
      this.syncStanceButtons();
    });
    bindTap('tbtn-sprint', () => {
      this.sprintToggle = !this.sprintToggle;
      if (!this.sprintToggle) {
        this.autoSprintLocked = false;
        this.sprintLockEl.classList.remove('active');
      }
      this.syncStanceButtons();
    });
    bindTap('tbtn-loot', () => (this.interactQueued = true));
    bindTap('tbtn-reload', () => (this.reloadQueued = true));
    bindTap('tbtn-gloo', () => (this.glooQueued = true));
    bindTap('btn-use-gloo', () => (this.glooQueued = true));
    bindTap('tbtn-drone', () => (this.droneQueued = true));
    bindTap('btn-use-medkit', () => (this.medkitQueued = true));
    bindTap('btn-use-throw', () => (this.cycleThrowableQueued = true));

    // Botón táctil de lanzables (mantener para ver arco, soltar para lanzar)
    const throwBtn = document.getElementById('tbtn-throw');
    if (throwBtn) {
      const startThrow = () => {
        if (!this.enabled) return;
        this.throwHeld = true;
        throwBtn.classList.add('active');
      };
      const releaseThrow = () => {
        if (!this.throwHeld) return;
        this.throwHeld = false;
        this.throwReleaseQueued = true;
        throwBtn.classList.remove('active');
      };
      throwBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startThrow();
      });
      throwBtn.addEventListener('touchend', (e) => {
        e.preventDefault();
        e.stopPropagation();
        releaseThrow();
      });
      throwBtn.addEventListener('touchcancel', releaseThrow);
      throwBtn.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        startThrow();
      });
      throwBtn.addEventListener('mouseup', (e) => {
        e.stopPropagation();
        releaseThrow();
      });
    }
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const maxR = 44;
    let dx = clientX - this.joystickOrigin.x;
    let dy = clientY - this.joystickOrigin.y;

    // Auto-Sprint Lock al empujar el pulgar bien hacia arriba (estilo Free Fire)
    const lockActive = dy < -58 && Math.abs(dx) < 34;
    this.autoSprintLocked = lockActive;
    this.sprintLockEl.classList.toggle('active', lockActive);

    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    this.touchMoveX = dx / maxR;
    this.touchMoveZ = -dy / maxR;
    this.syncStanceButtons();
  }
}
