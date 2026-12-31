import './room.css';
import type { RoomReply } from '../net/MultiplayerClient';
import type { OutfitId } from '../types/game';

/** Lo que el panel necesita del resto del juego */
export interface RoomPanelHost {
  ask: (type: 'create_room' | 'check_room' | 'start_room' | 'set_room' | 'kick' | 'leave_room', data?: object) => boolean;
  playerName: () => string;
  difficulty: () => string;
  /** Quien creó la sala empezó: hacer lo mismo que al pulsar JUGAR */
  start: () => void;
  myId: () => string;
  /** Traje elegido: en las salas contra amigos es también el bando */
  side: () => OutfitId;
  setSide: (side: OutfitId) => void;
}

type Tab = 'all' | 'create' | 'join';

const PUBLIC_ROOM = 'BARRIO-20';
const CODE_LENGTH = 4;
const SIDES: ReadonlyArray<[OutfitId, string]> = [['militar', '🪖 MILITARES'], ['malandro', '🧢 MALANDROS']];
const ERRORS: Record<Extract<RoomReply, { type: 'room_error' }>['reason'], string> = {
  missing: 'No existe una sala con ese código. Revísalo.',
  full: 'La sala está llena: entran 8 jugadores.',
  version: 'Tu juego y la sala tienen versiones distintas. Recarguen la página.',
  wait: 'Muchos intentos. Espera unos minutos.',
  out: 'Esa partida sigue sin ti. Entras en la próxima.',
  closed: 'Ya empezaron. Entras cuando terminen.',
  kicked: 'Te sacaron de esa sala.',
  busy: 'No se puede crear otra sala por ahora.',
};
const NO_ANSWER = 'Sin respuesta del servidor. Prueba otra vez.';

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

/** Elegir sala: con todos, crear una privada o entrar con código. No lanza la partida: eso lo hace JUGAR. */
export class RoomPanel {
  private tab: Tab = 'all';
  private created = '';
  private joined = '';
  private room: Extract<RoomReply, { type: 'room_wait' }> | null = null;
  private vs = true;
  private go = false;
  private waiting = 0;
  private readonly sideBtns: NodeListOf<HTMLButtonElement>;
  private readonly modeBtns: NodeListOf<HTMLButtonElement>;
  private readonly goBtn: HTMLButtonElement;
  private readonly codeEl: HTMLElement;
  private readonly shareBtn: HTMLButtonElement;
  private readonly input: HTMLInputElement;
  private readonly msg: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: RoomPanelHost,
  ) {
    root.innerHTML = `
      <div class="room-tabs">
        <button type="button" data-room="create">👥 Crear sala</button>
        <button type="button" data-room="join">🔢 Tengo código</button>
      </div>
      <p class="room-hint">Para jugar con tus amigos, o contra ellos</p>
      <div class="room-layer">
        <div class="room-head">
          <button type="button" data-room="all" aria-label="Volver">‹</button>
          <strong class="room-code"></strong>
          <button type="button" class="room-share">Invitar</button>
          <input class="room-input" type="text" maxlength="9" placeholder="Los 4 números" aria-label="Código de la sala"
            inputmode="numeric" autocomplete="off" spellcheck="false" />
        </div>
        <div class="room-mode"><button type="button" data-vs="1">⚔️ Contra amigos</button><button type="button" data-vs="">🤝 Juntos</button></div>
        <p class="room-msg" role="status"></p>
        <div class="room-sides">${SIDES.map(([id, label]) => `<button type="button" data-side="${id}"><b>${label}</b><div></div></button>`).join('')}</div>
        <button type="button" class="start-btn room-go">JUGAR</button>
      </div>`;
    this.codeEl = root.querySelector('.room-code')!;
    this.shareBtn = root.querySelector('.room-share')!;
    this.input = root.querySelector('.room-input')!;
    this.msg = root.querySelector('.room-msg')!;
    this.sideBtns = root.querySelectorAll('[data-side]');
    this.modeBtns = root.querySelectorAll('[data-vs]');
    this.sideBtns.forEach((b) => b.addEventListener('click', () => this.host.setSide(b.dataset.side as OutfitId)));
    this.modeBtns.forEach((b) => b.addEventListener('click', () => {
      if (this.boss) this.host.ask('set_room', { vs: (this.vs = b.dataset.vs === '1') });
    }));
    this.goBtn = root.querySelector('.room-go')!;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-room]')) b.addEventListener('click', () => this.select(b.dataset.room as Tab, true));
    this.shareBtn.addEventListener('click', () => void this.share());
    this.goBtn.addEventListener('click', () => this.host.start());
    this.input.addEventListener('input', () => this.typed());

    // Enlace compartido: ?sala=CÓDIGO. Se revisa al conectar
    const linked = clean(new URLSearchParams(location.search).get('sala') ?? '');
    if (linked) {
      this.input.value = linked;
      this.tab = 'join';
    }
    this.render();
  }

  /** Sala para JUGAR. null: todavía no se puede empezar; el panel muestra por qué */
  public get value(): string | null {
    if (this.tab === 'all') return PUBLIC_ROOM;
    const code = this.tab === 'create' ? this.created : this.joined;
    if (code) {
      if (this.go || this.room?.playing) return `#${code}`;
      if (this.boss && this.ready) this.host.ask('start_room', { difficulty: this.host.difficulty() });
      else if (!this.room) this.refresh();
      return null;
    }
    return null;
  }

  private get boss(): boolean {
    return this.room?.boss === this.host.myId();
  }

  /** Contra amigos hace falta alguien en cada bando */
  private get ready(): boolean {
    return Boolean(this.room && (!this.room.vs || new Set(this.room.sides).size > 1));
  }

  /** Al conectar (o reconectar) se revisa el código que quedó escrito */
  public setOnline(online: boolean): void {
    this.root.classList.toggle('hidden', !online);
    if (online) this.refresh();
    else if (this.room) {
      this.host.ask('leave_room');
      this.room = null;
    }
  }

  /** Al volver al lobby o reconectar: entrar otra vez a la espera de la misma sala */
  public refresh(): void {
    this.go = false;
    this.room = null;
    const code = this.tab === 'create' ? this.created : this.tab === 'join' ? this.joined || clean(this.input.value) : '';
    if (code.length === CODE_LENGTH) this.wait('Buscando sala...', this.check(code));
    else if (this.tab === 'create') this.select('create');
  }

  /** Cambió su apodo o su traje mientras esperaba: los demás deben verlo */
  public renamed(): void {
    // Sin borrar la sala: tocar JUGAR con el apodo recién escrito dispara este aviso antes que el toque
    if (this.room) this.check(this.room.code);
  }

  private check(code: string): boolean {
    return this.host.ask('check_room', { code, name: this.host.playerName(), side: this.host.side() });
  }

  public onReply(reply: RoomReply): void {
    this.stopWaiting();
    if (reply.type === 'room_created') {
      this.created = reply.code;
      this.render();
    } else if (reply.type === 'room_ok') {
      if (this.tab !== 'join') return;
      this.joined = reply.code;
      this.input.blur(); // código bueno: se cierra el teclado y se ve la sala
    } else if (reply.type === 'room_wait') {
      if (reply.code !== (this.tab === 'create' ? this.created : this.joined)) return;
      this.room = reply;
      this.showWait(reply);
    } else if (reply.type === 'room_moved') {
      if (this.tab === 'create') this.created = reply.code;
      else this.input.value = this.joined = reply.code;
    } else if (reply.type === 'room_start') {
      this.go = true;
      this.host.start();
      this.go = false;
    } else {
      this.room = null;
      this.joined = '';
      if (reply.reason === 'kicked') this.input.value = '';
      if (reply.reason === 'missing' || reply.reason === 'version') this.created = '';
      this.render();
      this.say(ERRORS[reply.reason], true);
      if (reply.reason === 'out' || reply.reason === 'closed') this.waiting = window.setTimeout(() => this.refresh(), 5000);
    }
  }

  private showWait(w: Extract<RoomReply, { type: 'room_wait' }>): void {
    this.render();
    const friends = w.names.length > 1;
    if (w.playing) this.say(`Ya hay ${w.playing} jugando. ¡Entra!`);
    else if (this.boss && !friends) this.say(`Dicta el ${w.code} a tus amigos o toca Invitar.`);
    else if (!this.ready) this.say('Todos en el mismo bando. Toca el otro para cambiarte.', true);
    else if (this.boss) this.say('¿Ya están todos? Pulsa EMPEZAR.');
    else this.say(`¡Estás dentro! Empieza cuando ${w.names[0]} quiera.`);
  }

  private select(tab: Tab, tapped = false): void {
    if (this.room) this.host.ask('leave_room');
    this.room = null;
    this.tab = tab;
    this.stopWaiting();
    this.say(tab === 'join' ? 'Escribe los 4 números que te dio tu amigo.' : '');
    this.render();
    if (tab === 'create') {
      if (this.created) this.refresh();
      else this.wait('Creando sala...', this.host.ask('create_room', { name: this.host.playerName(), side: this.host.side(), vs: this.vs, difficulty: this.host.difficulty() }));
    } else if (tab === 'join') {
      this.typed();
      if (tapped && !this.input.value) this.input.focus(); // abre de una vez el teclado de números
    }
  }

  private typed(): void {
    const code = clean(this.input.value);
    if (this.input.value !== code) this.input.value = code;
    if (code === this.joined && code) return;
    if (this.room) this.host.ask('leave_room');
    this.room = null;
    this.joined = '';
    this.stopWaiting();
    this.render();
    if (code.length === CODE_LENGTH) this.wait('Buscando sala...', this.check(code));
    else if (code) this.say(`Faltan ${CODE_LENGTH - code.length}`);
  }

  private wait(text: string, sent: boolean): void {
    if (!sent) return this.say(NO_ANSWER, true);
    this.say(text);
    this.waiting = window.setTimeout(() => {
      this.waiting = 0;
      this.say(NO_ANSWER, true);
    }, 6000);
  }

  private stopWaiting(): void {
    clearTimeout(this.waiting);
    this.waiting = 0;
  }

  private render(): void {
    this.root.dataset.tab = this.tab;
    const { room } = this;
    this.root.classList.toggle('in-room', Boolean(room));
    this.codeEl.textContent = this.created ? `Sala ${this.created}` : '';
    this.shareBtn.hidden = !this.created;
    this.modeBtns.forEach((b) => {
      b.classList.toggle('active', (b.dataset.vs === '1') === Boolean(room?.vs));
      b.disabled = !this.boss || Boolean(room?.playing);
    });
    this.sideBtns.forEach((b) => {
      const side = b.dataset.side;
      b.classList.toggle('active', side === this.host.side());
      // textContent: los nombres los escriben otros jugadores
      b.lastElementChild!.replaceChildren(...(room?.names ?? []).flatMap((n, i) => (room!.sides[i] === side ? [this.nameRow(n, room!.ids[i])] : [])));
    });
    this.goBtn.disabled = !(room && (room.playing || (this.boss && this.ready)));
    this.goBtn.textContent = !room ? '...' : room.playing ? 'ENTRAR' : this.boss ? 'EMPEZAR' : 'ESPERANDO...';
  }

  /** Quien creó la sala puede sacar a otro: un toque pregunta y el segundo lo saca */
  private nameRow(name: string, id: string): HTMLElement {
    const row = Object.assign(document.createElement('span'), { textContent: name });
    if (!this.boss || id === this.host.myId() || this.room?.playing) return row;
    const x = Object.assign(document.createElement('i'), { textContent: '✕', title: `Sacar a ${name}` });
    x.addEventListener('click', (e) => {
      e.stopPropagation(); // la caja de atrás cambia de bando
      if (x.textContent === '✕') {
        x.textContent = '¿Sacar?';
        return;
      }
      this.host.ask('kick', { id });
    });
    row.append(x);
    return row;
  }

  private say(text: string, bad = false): void {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
  }

  private async share(): Promise<void> {
    const url = `${location.origin}${location.pathname}?sala=${this.created}`;
    const text = `Entra a mi sala de SUBURB CITY: toca el enlace o escribe el código ${this.created}`;
    try {
      if (navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        this.say('Copiado. Pégalo en el chat.');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.say('Dicta el código o escríbelo en el chat.');
    }
  }
}
