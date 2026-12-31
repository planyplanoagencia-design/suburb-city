import { CharacterAppearance, ClientToServerMessage, GameMode, RemotePlayerState } from '../types/game';

export interface MultiplayerCallbacks {
  onStatusChange: (connected: boolean, label: string) => void;
  /** Hay (o no) un servidor que responde: sin él no se ofrecen salas */
  onOnlineAvailable: (available: boolean) => void;
  onPlayersChanged: (players: Map<string, RemotePlayerState>) => void;
  /** Respuesta a crear, revisar o entrar a una sala privada */
  onRoomReply: (reply: RoomReply) => void;
  onMissionEvent: (senderName: string, text: string) => void;
  /** Mensajes de la partida compartida (solo con servidor en tiempo real) */
  onMatchMessage: (msg: MatchMessage) => void;
  /** Se cortó la conexión: el juego sigue en local */
  onMatchLost: () => void;
}

/** Subir este número al cambiar botín, armas, mapa o mensajes: solo juegan juntos los de la misma versión */
const NET_VERSION = 4;

export type RoomReply =
  | { type: 'room_created'; code: string }
  | { type: 'room_ok'; code: string }
  | { type: 'room_wait'; code: string; playing: number; boss: string; names: string[] }
  | { type: 'room_start' }
  | { type: 'room_error'; reason: 'missing' | 'full' | 'version' | 'wait' | 'busy' };

export type MatchMessage = { type: string; [key: string]: any };
const OFFLINE_LABEL = 'Juegas con bots';
const ROOM_TYPES = new Set(['room_created', 'room_ok', 'room_wait', 'room_start', 'room_error']);
const MATCH_TYPES = new Set(['match', 'host', 'bots', 'bot_shot', 'bot_hp', 'shot', 'throw', 'objective', 'gloo', 'gloo_hit', 'loot', 'veh', 'veh_taken']);

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connected = false;
  private cloudMode = false;
  private probing = false;
  private localId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  private remotePlayers = new Map<string, RemotePlayerState>();
  private lastSendAt = 0;
  private cloudInFlight = false;
  private pendingJoin: { roomCode: string; mode: GameMode; appearance: CharacterAppearance; difficulty?: string } | null = null;
  /** Todo lo que pasa en 100 ms viaja en un solo mensaje: gasta menos datos y menos plan gratis */
  private outbox: Array<ClientToServerMessage | MatchMessage> = [];
  private flushTimer = 0;
  private lastState = '';
  private lastStateAt = 0;
  private retryMs = 3000;

  constructor(private readonly callbacks: MultiplayerCallbacks) {}

  public connect(): void {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    const isHttps = window.location.protocol === 'https:';
    const host = window.location.hostname || 'localhost';

    // Web HTTPS sin WS dedicado: hay salas en la nube solo si /api/room contesta
    if (isHttps && !envUrl) {
      void this.probeCloud();
      return;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = isHttps ? 'wss:' : 'ws:';
    const url = envUrl || `${protocol}//${host}:8080`;
    this.callbacks.onStatusChange(false, OFFLINE_LABEL);

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.callbacks.onStatusChange(false, OFFLINE_LABEL);
      return;
    }

    this.ws.onopen = () => {
      this.connected = true;
      this.retryMs = 3000;
      this.outbox.length = 0;
      this.callbacks.onOnlineAvailable(true);
      this.callbacks.onStatusChange(true, 'Online conectado');
      if (this.pendingJoin) this.send({ type: 'join', v: NET_VERSION, ...this.pendingJoin });
    };

    this.ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (msg.type === 'welcome') {
        this.localId = msg.id;
        if (msg.playing > 0 && !this.pendingJoin) {
          this.callbacks.onStatusChange(true, `Online • ${msg.playing} jugando ahora`);
        }
      } else if (msg.type === 'rejoin') {
        // El servidor lo sacó por estar mucho rato sin señal
        if (this.pendingJoin) this.send({ type: 'join', v: NET_VERSION, ...this.pendingJoin });
      } else if (ROOM_TYPES.has(msg.type)) {
        // Sala privada llena o borrada: no insistir en entrar al reconectar
        if (msg.type === 'room_error') this.pendingJoin = null;
        this.callbacks.onRoomReply(msg);
      } else if (msg.type === 'room_snapshot' && Array.isArray(msg.players)) {
        this.remotePlayers.clear();
        for (const p of msg.players) {
          this.remotePlayers.set(p.id, { ...p, lastSeen: performance.now() });
        }
        this.callbacks.onStatusChange(true, `Online • Sala ${msg.roomCode}`);
        this.callbacks.onPlayersChanged(this.remotePlayers);
      } else if (msg.type === 'player_joined' && msg.player) {
        this.remotePlayers.set(msg.player.id, { ...msg.player, lastSeen: performance.now() });
        this.callbacks.onPlayersChanged(this.remotePlayers);
        this.callbacks.onMissionEvent(msg.player.name, 'se unió a la sala del barrio');
      } else if (msg.type === 'ps' && Array.isArray(msg.p)) {
        for (const [id, x, y, z, rotY, flags, hp, score, arm, w] of msg.p) {
          const existing = this.remotePlayers.get(id);
          if (!existing) continue;
          existing.x = x;
          existing.y = y;
          existing.z = z;
          existing.rotY = rotY;
          existing.parachuting = (flags & 1) !== 0;
          existing.crouching = (flags & 2) !== 0;
          existing.moving = (flags & 4) !== 0;
          existing.hp = hp;
          existing.score = score;
          existing.arm = arm;
          existing.w = w;
          existing.lastSeen = performance.now();
        }
      } else if (msg.type === 'leave') {
        this.remotePlayers.delete(msg.id);
        this.callbacks.onPlayersChanged(this.remotePlayers);
      } else if (MATCH_TYPES.has(msg.type)) {
        this.callbacks.onMatchMessage(msg);
      } else if (msg.type === 'mission_event') {
        this.callbacks.onMissionEvent(msg.name || 'Compañero', msg.text || '');
      }
    };

    this.ws.onclose = () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.callbacks.onOnlineAvailable(false);
      if (wasConnected) {
        this.remotePlayers.clear();
        this.callbacks.onPlayersChanged(this.remotePlayers);
        this.callbacks.onMatchLost();
      }
      // Corte de Wi-Fi o datos, o servidor lleno: volver a intentar, cada vez con más pausa
      if (wasConnected || envUrl) {
        setTimeout(() => this.connect(), this.retryMs);
        this.retryMs = Math.min(60000, this.retryMs * 2);
      }
      this.callbacks.onStatusChange(false, OFFLINE_LABEL);
    };

    this.ws.onerror = () => {
      this.callbacks.onStatusChange(false, OFFLINE_LABEL);
    };
  }

  /** Una web estática (GitHub Pages) no contesta JSON aquí: se juega con bots, sin prometer online */
  private async probeCloud(): Promise<void> {
    if (this.probing) return;
    this.probing = true;
    this.callbacks.onStatusChange(false, OFFLINE_LABEL);
    let ok = false;
    try {
      const data = await (await fetch('/api/room')).json();
      ok = typeof data?.ok === 'boolean';
    } catch {
      ok = false;
    }
    this.probing = false;
    if (!ok) return;
    this.cloudMode = true;
    this.connected = true;
    this.callbacks.onOnlineAvailable(true);
    this.callbacks.onStatusChange(true, 'Online listo para conectar');
  }

  public joinRoom(roomCode: string, mode: GameMode, appearance: CharacterAppearance, difficulty?: string): void {
    // Solo es solo: sin sala ni consumo de datos
    if (mode === 'solo') {
      this.leaveRoom();
      this.callbacks.onStatusChange(false, 'Partida en solitario');
      return;
    }
    this.pendingJoin = { roomCode, mode, appearance, difficulty };
    this.lastSendAt = -1e9;
    if (this.cloudMode) {
      this.callbacks.onStatusChange(false, `Conectando a la sala ${roomCode}...`);
      return;
    }
    if (!this.connected) {
      this.connect();
      return;
    }
    this.send({ type: 'join', v: NET_VERSION, ...this.pendingJoin });
  }

  /** Pedidos de sala privada desde el lobby. false si no hay conexión */
  public askRoom(type: 'create_room' | 'check_room' | 'start_room' | 'leave_room', data: object = {}): boolean {
    if (!this.connected || this.cloudMode || this.pendingJoin) return false;
    this.send({ type, v: NET_VERSION, ...data });
    return true;
  }

  public leaveRoom(): void {
    if (this.cloudMode && this.pendingJoin) {
      fetch('/api/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'leave',
          roomCode: this.pendingJoin.roomCode,
          player: { id: this.localId },
        }),
      }).catch(() => {});
    }
    if (!this.cloudMode && this.pendingJoin) this.send({ type: 'leave' });
    this.pendingJoin = null;
    this.remotePlayers.clear();
    this.callbacks.onPlayersChanged(this.remotePlayers);
  }

  /** Envía un suceso de la partida compartida (disparo, objetivo, rivales...) */
  public sendMatch(msg: MatchMessage): void {
    if (this.connected && !this.cloudMode && this.pendingJoin) this.send(msg);
  }

  public sendState(state: Omit<Extract<ClientToServerMessage, { type: 'state' }>, 'type'>): void {
    if (!this.connected) return;
    const now = performance.now();

    if (this.cloudMode) {
      // Netlify cobra por cada consulta: con la sala vacía se pregunta mucho menos
      const wait = this.remotePlayers.size > 0 ? 1500 : 5000;
      if (document.hidden || !this.pendingJoin || this.cloudInFlight || now - this.lastSendAt < wait) return;
      this.lastSendAt = now;
      this.cloudInFlight = true;
      fetch('/api/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync',
          roomCode: this.pendingJoin.roomCode,
          player: {
            id: this.localId,
            name: this.pendingJoin.appearance.name,
            mode: this.pendingJoin.mode,
            appearance: this.pendingJoin.appearance,
            ...state,
          },
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || !Array.isArray(data.players)) {
            this.callbacks.onStatusChange(false, 'Sin conexión • Juegas solo');
            return;
          }
          if (!this.pendingJoin) return; // salió de la sala mientras llegaba la respuesta
          this.callbacks.onStatusChange(true, `Online básico • Sala ${data.roomCode}`);
          const seen = new Set<string>();
          let changed = false;
          for (const p of data.players) {
            seen.add(p.id);
            const existing = this.remotePlayers.get(p.id);
            if (!existing) {
              this.remotePlayers.set(p.id, { ...p, lastSeen: performance.now() });
              changed = true;
              this.callbacks.onMissionEvent(p.name || 'Jugador', 'se conectó a la sala');
            } else {
              existing.x = p.x;
              existing.y = p.y;
              existing.z = p.z;
              existing.rotY = p.rotY;
              existing.parachuting = p.parachuting;
              existing.crouching = p.crouching;
              existing.moving = p.moving;
              existing.hp = p.hp;
              existing.score = p.score;
              existing.lastSeen = performance.now();
            }
          }
          for (const id of Array.from(this.remotePlayers.keys())) {
            if (!seen.has(id)) {
              this.remotePlayers.delete(id);
              changed = true;
            }
          }
          if (changed) this.callbacks.onPlayersChanged(this.remotePlayers);
        })
        .catch(() => {})
        .finally(() => {
          this.cloudInFlight = false;
        });
      return;
    }

    if (!this.pendingJoin || now - this.lastSendAt < 100) return;
    this.lastSendAt = now;
    // Quieto no hace falta repetir la posición diez veces por segundo; una sí, para seguir presente
    const text = JSON.stringify(state);
    if (text === this.lastState && now - this.lastStateAt < 1000) return;
    this.lastState = text;
    this.lastStateAt = now;
    this.send({ type: 'state', ...state });
  }

  public sendMissionEvent(text: string): void {
    if (!this.connected || this.cloudMode) return;
    this.send({ type: 'mission_event', text });
  }

  public getRemotePlayers(): Map<string, RemotePlayerState> {
    return this.remotePlayers;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getLocalId(): string {
    return this.localId;
  }

  private send(msg: ClientToServerMessage | MatchMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.outbox.push(msg);
    if (this.outbox.length >= 20) this.flush();
    else if (!this.flushTimer) this.flushTimer = window.setTimeout(() => this.flush(), 100);
  }

  private flush(): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = 0;
    if (this.outbox.length && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(this.outbox));
    this.outbox.length = 0;
  }
}
