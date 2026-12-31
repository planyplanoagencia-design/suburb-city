import './room.css';
import type { RoomReply } from '../net/MultiplayerClient';

/** Lo que el panel necesita del resto del juego */
export interface RoomPanelHost {
  ask: (type: 'create_room' | 'check_room' | 'start_room' | 'leave_room', data?: object) => boolean;
  playerName: () => string;
  difficulty: () => string;
  /** Quien creó la sala empezó: hacer lo mismo que al pulsar JUGAR */
  start: () => void;
  myId: () => string;
}

type Tab = 'all' | 'create' | 'join';

const PUBLIC_ROOM = 'BARRIO-20';
const CODE_LENGTH = 6;
const ERRORS: Record<Extract<RoomReply, { type: 'room_error' }>['reason'], string> = {
  missing: 'No existe una sala con ese código. Revísalo.',
  full: 'La sala está llena: entran 8 jugadores.',
  version: 'Tu juego y la sala tienen versiones distintas. Recarguen la página.',
  wait: 'Muchos intentos. Espera un minuto.',
  busy: 'No se puede crear otra sala por ahora.',
};
const NO_ANSWER = 'Sin respuesta del servidor. Prueba otra vez.';

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** Elegir sala: con todos, crear una privada o entrar con código. No lanza la partida: eso lo hace JUGAR. */
export class RoomPanel {
  private tab: Tab = 'all';
  private created = '';
  private joined = '';
  private room: Extract<RoomReply, { type: 'room_wait' }> | null = null;
  private go = false;
  private waiting = 0;
  private readonly namesEl: HTMLElement;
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
        <button type="button" data-room="create">Crear sala</button>
        <button type="button" data-room="join">Unirme con código</button>
      </div>
      <p class="room-hint">JUGAR te junta con cualquiera en línea</p>
      <div class="room-layer">
        <div class="room-head"><button type="button" data-room="all" aria-label="Volver">‹</button><b class="room-title"></b></div>
        <div class="room-line">
          <strong class="room-code"></strong>
          <button type="button" class="room-share">Compartir</button>
          <input class="room-input" type="text" maxlength="9" placeholder="Código" aria-label="Código de la sala"
            autocomplete="off" autocapitalize="characters" spellcheck="false" />
        </div>
        <p class="room-msg" role="status"></p>
        <div class="room-names"></div>
        <button type="button" class="start-btn room-go">JUGAR</button>
      </div>`;
    this.codeEl = root.querySelector('.room-code')!;
    this.shareBtn = root.querySelector('.room-share')!;
    this.input = root.querySelector('.room-input')!;
    this.msg = root.querySelector('.room-msg')!;
    this.namesEl = root.querySelector('.room-names')!;
    this.goBtn = root.querySelector('.room-go')!;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-room]')) b.addEventListener('click', () => this.select(b.dataset.room as Tab));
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
      if (this.room?.boss === this.host.myId()) this.host.ask('start_room', { difficulty: this.host.difficulty() });
      else if (!this.room) this.refresh();
      return null;
    }
    return null;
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

  /** Cambió su apodo mientras esperaba: los demás deben verlo */
  public renamed(): void {
    // Sin borrar la sala: tocar JUGAR con el apodo recién escrito dispara este aviso antes que el toque
    if (this.room) this.check(this.room.code);
  }

  private check(code: string): boolean {
    return this.host.ask('check_room', { code, name: this.host.playerName() });
  }

  public onReply(reply: RoomReply): void {
    this.stopWaiting();
    if (reply.type === 'room_created') {
      this.created = reply.code;
      this.render();
    } else if (reply.type === 'room_ok') {
      if (this.tab === 'join') this.joined = reply.code;
    } else if (reply.type === 'room_wait') {
      if (reply.code !== (this.tab === 'create' ? this.created : this.joined)) return;
      this.room = reply;
      this.showWait(reply);
    } else if (reply.type === 'room_start') {
      this.go = true;
      this.host.start();
      this.go = false;
    } else {
      this.room = null;
      this.joined = '';
      if (reply.reason === 'missing' || reply.reason === 'version') this.created = '';
      this.render();
      this.say(ERRORS[reply.reason], true);
    }
  }

  private showWait(w: Extract<RoomReply, { type: 'room_wait' }>): void {
    this.render();
    if (w.playing) this.say(`Ya hay ${w.playing} jugando. ¡Entra!`);
    else if (w.boss === this.host.myId()) this.say(w.names.length > 1 ? 'Al pulsar JUGAR empiezan todos.' : 'Comparte el código y espera a los demás.');
    else this.say(`Espera: ${w.names[0]} empieza la partida.`);
  }

  private select(tab: Tab): void {
    if (this.room) this.host.ask('leave_room');
    this.room = null;
    this.tab = tab;
    this.stopWaiting();
    this.say(tab === 'join' ? 'Pídele el código a quien creó la sala.' : '');
    this.render();
    if (tab === 'create') {
      if (this.created) this.refresh();
      else this.wait('Creando sala...', this.host.ask('create_room', { name: this.host.playerName(), difficulty: this.host.difficulty() }));
    } else if (tab === 'join') this.typed();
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
    this.root.querySelector('.room-title')!.textContent = this.tab === 'create' ? 'Tu sala' : 'Unirme con código';
    this.codeEl.textContent = this.created ? spaced(this.created) : '';
    this.shareBtn.hidden = !this.created;
    // textContent: los nombres los escriben otros jugadores
    this.namesEl.replaceChildren(...(this.room?.names ?? []).map((n) => Object.assign(document.createElement('span'), { textContent: n })));
    this.goBtn.disabled = !this.room || (!this.room.playing && this.room.boss !== this.host.myId());
  }

  private say(text: string, bad = false): void {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
  }

  private async share(): Promise<void> {
    const url = `${location.origin}${location.pathname}?sala=${this.created}`;
    const text = `Entra a mi sala de SUBURB CITY. Código: ${spaced(this.created)}`;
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
