import { CharacterAppearance, ClientToServerMessage, GameMode, RemotePlayerState } from '../types/game';

export interface MultiplayerCallbacks {
  onStatusChange: (connected: boolean, label: string) => void;
  /** Hay (o no) un servidor que responde: sin él no se ofrecen salas */
  onOnlineAvailable: (available: boolean) => void;
  onPlayersChanged: (players: Map<string, RemotePlayerState>) => void;
  onMissionEvent: (senderName: string, text: string) => void;
  /** Mensajes de la partida compartida (solo con servidor en tiempo real) */
  onMatchMessage: (msg: MatchMessage) => void;
  /** Se cortó la conexión: el juego sigue en local */
  onMatchLost: () => void;
}

export type MatchMessage = { type: string; [key: string]: any };
const OFFLINE_LABEL = 'Juegas con bots';
const MATCH_TYPES = new Set(['match', 'host', 'bots', 'bot_shot', 'bot_hp', 'shot', 'objective', 'gloo', 'gloo_hit', 'loot', 'veh', 'veh_taken']);

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connected = false;
  private cloudMode = false;
  private probing = false;
  private localId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  private remotePlayers = new Map<string, RemotePlayerState>();
  private lastSendAt = 0;
  private cloudInFlight = false;
  private pendingJoin: { roomCode: string; mode: GameMode; appearance: CharacterAppearance } | null = null;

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
      this.callbacks.onOnlineAvailable(true);
      this.callbacks.onStatusChange(true, 'Online conectado');
      if (this.pendingJoin) {
        this.send({
          type: 'join',
          roomCode: this.pendingJoin.roomCode,
          mode: this.pendingJoin.mode,
          appearance: this.pendingJoin.appearance,
        });
      }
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
      } else if (msg.type === 'player_state') {
        const existing = this.remotePlayers.get(msg.id);
        if (existing) {
          existing.x = msg.x;
          existing.y = msg.y;
          existing.z = msg.z;
          existing.rotY = msg.rotY;
          existing.parachuting = msg.parachuting;
          existing.crouching = msg.crouching;
          existing.moving = msg.moving;
          existing.hp = msg.hp;
          existing.score = msg.score;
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
        // Corte de Wi-Fi o datos: volver a entrar a la misma sala
        setTimeout(() => this.connect(), 3000);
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

  public joinRoom(roomCode: string, mode: GameMode, appearance: CharacterAppearance): void {
    // Solo es solo: sin sala ni consumo de datos
    if (mode === 'solo') {
      this.leaveRoom();
      this.callbacks.onStatusChange(false, 'Partida en solitario');
      return;
    }
    this.pendingJoin = { roomCode, mode, appearance };
    this.lastSendAt = -1e9;
    if (this.cloudMode) {
      this.callbacks.onStatusChange(false, `Conectando a la sala ${roomCode}...`);
      return;
    }
    if (!this.connected) {
      this.connect();
      return;
    }
    this.send({ type: 'join', roomCode, mode, appearance });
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
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
