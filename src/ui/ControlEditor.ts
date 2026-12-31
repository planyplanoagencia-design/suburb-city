const KEY = 'suburb_city_mandos';

interface Layout {
  /** Opacidad de los botones */
  op: number;
  /** Por botón: corrimiento en fracción de pantalla y tamaño */
  b: Record<string, [number, number, number]>;
}

const load = (): Layout => {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '') as Layout;
    if (l && typeof l.op === 'number' && l.b) return l;
  } catch {
    // Sin nada guardado: queda el orden de fábrica
  }
  return { op: 0.85, b: {} };
};

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Deja mover, agrandar y aclarar cada botón, y lo recuerda en este celular */
export class ControlEditor {
  private readonly root = document.getElementById('touch-controls')!;
  private readonly home = this.root.parentElement!;
  private readonly before = this.root.nextSibling;
  private readonly el = document.createElement('div');
  private layout = load();
  private picked: HTMLElement | null = null;

  constructor(private readonly onOpen: () => void) {
    this.el.id = 'mando-editor';
    this.el.className = 'hidden';
    this.el.innerHTML = `<div class="me-bar"><p>Arrastra los botones donde te queden cómodos</p>
      <button type="button" data-a="less">Más chico</button><button type="button" data-a="more">Más grande</button>
      <label>Visibilidad<input type="range" min="0.35" max="1" step="0.05"></label>
      <button type="button" data-a="reset">Como venía</button><button type="button" data-a="ok">GUARDAR</button></div>`;
    document.getElementById('app')!.appendChild(this.el);
    const op = this.el.querySelector('input')!;
    op.addEventListener('input', () => {
      this.layout.op = Number(op.value);
      this.apply();
    });
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a;
      if (a === 'less' || a === 'more') this.resize(a === 'more' ? 0.1 : -0.1);
      if (a === 'reset') {
        this.layout = { op: 0.85, b: {} };
        op.value = '0.85';
        this.apply();
      }
      if (a === 'ok') this.close();
    });
    this.bindDrag();
    this.apply();
  }

  public open(): void {
    this.onOpen();
    this.el.querySelector('input')!.value = String(this.layout.op);
    this.el.appendChild(this.root);
    this.root.classList.add('editing');
    this.el.classList.remove('hidden');
  }

  private close(): void {
    this.pick(null);
    this.root.classList.remove('editing');
    this.home.insertBefore(this.root, this.before);
    this.el.classList.add('hidden');
    try {
      localStorage.setItem(KEY, JSON.stringify(this.layout));
    } catch {
      // No se pudo guardar; vale para esta visita
    }
  }

  private entry(id: string): [number, number, number] {
    return (this.layout.b[id] ??= [0, 0, 1]);
  }

  private apply(): void {
    this.root.style.setProperty('--op', String(this.layout.op));
    this.root.querySelectorAll<HTMLElement>('.tbtn').forEach((b) => {
      const [x, y, s] = this.layout.b[b.id] ?? [0, 0, 1];
      b.style.translate = `${x * 100}vw ${y * 100}vh`;
      b.style.scale = String(s);
    });
  }

  private pick(b: HTMLElement | null): void {
    this.picked?.classList.remove('picked');
    this.picked = b;
    b?.classList.add('picked');
  }

  private resize(d: number): void {
    if (!this.picked) return;
    const e = this.entry(this.picked.id);
    e[2] = clamp(Math.round((e[2] + d) * 10) / 10, 0.7, 1.6);
    this.apply();
  }

  private bindDrag(): void {
    let x = 0;
    let y = 0;
    let dragging = false;
    this.el.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.tbtn');
      if (!b) return;
      this.pick(b);
      dragging = true;
      x = e.clientX;
      y = e.clientY;
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!dragging || !this.picked) return;
      // Ningún botón puede salirse de la pantalla
      const r = this.picked.getBoundingClientRect();
      const dx = clamp(e.clientX - x, 4 - r.left, innerWidth - 4 - r.right);
      const dy = clamp(e.clientY - y, 4 - r.top, innerHeight - 4 - r.bottom);
      const en = this.entry(this.picked.id);
      en[0] += dx / innerWidth;
      en[1] += dy / innerHeight;
      x += dx;
      y += dy;
      this.apply();
    });
    const end = () => (dragging = false);
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
