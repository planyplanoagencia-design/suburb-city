import { CharacterAppearance, ClientToServerMessage, GameMode, OutfitId, RemotePlayerState } from '../types/game';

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
const NET_VERSION = 9;

export type RoomReply =
  | { type: 'room_created'; code: string }
  | { type: 'room_ok'; code: string }
  | { type: 'room_wait'; code: string; playing: number; boss: string; vs: boolean; names: string[]; sides: OutfitId[]; ids: string[] }
  /** Sacaron a alguien y la sala cambió de código */
  | { type: 'room_moved'; code: string }
  | { type: 'room_start' }
  | { type: 'room_error'; reason: 'missing' | 'full' | 'version' | 'wait' | 'busy' | 'out' | 'closed' | 'kicked' };

export type MatchMessage = { type: string; [key: string]: any };
const OFFLINE_LABEL = 'Juegas con bots';
const ROOM_TYPES = new Set(['room_created', 'room_ok', 'room_wait', 'room_start', 'room_moved', 'room_error']);
const MATCH_TYPES = new Set(['match', 'host', 'bots', 'bot_shot', 'bot_hp', 'shot', 'throw', 'objective', 'gloo', 'gloo_hit', 'loot', 'veh', 'veh_taken', 'wreck', 'zomb', 'zhit', 'call', 'vs_hit', 'vs_down', 'vs_end']);

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connected = false;
  private localId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  /** Color propio en esta sala: el servidor lo cambia si otro ya lo llevaba */
  public color = '';
  /** Lo da la sala al empezar: con él se vuelve a entrar si se corta la señal o se recarga la página */
  private get pass(): string {
    try {
      return sessionStorage.getItem('sala_pase') ?? '';
    } catch {
      return '';
    }
  }

  private set pass(v: string) {
    try {
      sessionStorage.setItem('sala_pase', v);
    } catch {
      // Sin almacenamiento solo se pierde el volver a entrar
    }
  }

  /** Esta partida es contra amigos: militares contra malandros */
  public versus = false;
  private remotePlayers = new Map<string, RemotePlayerState>();
  private lastSendAt = 0;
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

    // Web sin servidor de salas: se juega con bots
    if (isHttps && !envUrl) return this.callbacks.onStatusChange(false, OFFLINE_LABEL);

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
      if (this.pendingJoin) this.send({ type: 'join', v: NET_VERSION, pass: this.pass, ...this.pendingJoin });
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
        if (this.pendingJoin) this.send({ type: 'join', v: NET_VERSION, pass: this.pass, ...this.pendingJoin });
      } else if (ROOM_TYPES.has(msg.type)) {
        // Sala privada llena o borrada: no insistir en entrar al reconectar
        if (msg.type === 'room_error') this.pendingJoin = null;
        if (msg.type === 'room_start') this.pass = msg.pass;
        this.callbacks.onRoomReply(msg);
      } else if (msg.type === 'room_snapshot' && Array.isArray(msg.players)) {
        this.remotePlayers.clear();
        this.versus = Boolean(msg.vs);
        this.color = typeof msg.color === 'string' ? msg.color : '';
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
        for (const [id, x, y, z, rotY, flags, hp, score, arm, w, pitch] of msg.p) {
          const existing = this.remotePlayers.get(id);
          if (!existing) continue;
          existing.x = x;
          existing.y = y;
          existing.z = z;
          existing.rotY = rotY;
          existing.parachuting = (flags & 1) !== 0;
          existing.crouching = (flags & 2) !== 0;
          existing.moving = (flags & 4) !== 0;
          existing.down = (flags & 8) !== 0;
          existing.aiming = (flags & 16) !== 0;
          existing.zip = (flags & 32) !== 0;
          existing.pitch = pitch ?? 0; // el servidor anterior no lo manda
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

  public joinRoom(roomCode: string, mode: GameMode, appearance: CharacterAppearance, difficulty?: string): void {
    // Solo es solo: sin sala ni consumo de datos
    if (mode === 'solo') {
      this.leaveRoom();
      this.callbacks.onStatusChange(false, 'Partida en solitario');
      return;
    }
    this.versus = false; // lo confirma la sala
    this.pendingJoin = { roomCode, mode, appearance, difficulty };
    this.lastSendAt = -1e9;
    if (!this.connected) {
      this.connect();
      return;
    }
    this.send({ type: 'join', v: NET_VERSION, pass: this.pass, ...this.pendingJoin });
  }

  /** Pedidos de sala privada desde el lobby. false si no hay conexión */
  public askRoom(type: 'create_room' | 'check_room' | 'start_room' | 'set_room' | 'kick' | 'leave_room', data: object = {}): boolean {
    if (!this.connected || this.pendingJoin) return false;
    this.send({ type, v: NET_VERSION, pass: this.pass, ...data });
    return true;
  }

  public leaveRoom(): void {
    if (this.pendingJoin) this.send({ type: 'leave' });
    this.pendingJoin = null;
    this.versus = false;
    this.remotePlayers.clear();
    this.callbacks.onPlayersChanged(this.remotePlayers);
  }

  /** Envía un suceso de la partida compartida (disparo, objetivo, rivales...) */
  public sendMatch(msg: MatchMessage): void {
    if (this.connected && this.pendingJoin) this.send(msg);
  }

  public sendState(state: Omit<Extract<ClientToServerMessage, { type: 'state' }>, 'type'>): void {
    if (!this.connected) return;
    const now = performance.now();

    if (!this.pendingJoin || now - this.lastSendAt < 100) return;
    this.lastSendAt = now;
    // Quieto no hace falta repetir la posición diez veces por segundo; una sí, para seguir presente
    // Mover solo la mira en vertical no adelanta el envío: ese dato viaja con el siguiente
    const text = JSON.stringify({ ...state, pitch: 0 });
    if (text === this.lastState && now - this.lastStateAt < 1000) return;
    this.lastState = text;
    this.lastStateAt = now;
    this.send({ type: 'state', ...state });
  }

  public sendMissionEvent(text: string): void {
    if (!this.connected) return;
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
