import * as THREE from 'three';

/** Un sector del barrio y cuántos rivales caen ahí */
export interface Crowd {
  name: string;
  x: number;
  z: number;
  n: number;
}

/** 0 tranquilo, 1 medio, 2 mucha gente */
export const crowdLevel = (n: number): 0 | 1 | 2 => (n >= 3 ? 2 : n > 0 ? 1 : 0);
export const CROWD_COLORS = ['#22c55e', '#facc15', '#ef4444'];
const LABELS = ['TRANQUILO', 'POCA GENTE', 'MUCHA GENTE'];

export const SECTORS: ReadonlyArray<Omit<Crowd, 'n'>> = [
  { name: 'ZONA A', x: -30, z: -36 },
  { name: 'ZONA B', x: 30, z: 36 },
  { name: 'LA 19', x: 30, z: -30 },
  { name: 'LA 20', x: -30, z: 32 },
  { name: 'PATIO', x: 0, z: 0 },
];

/** Reparte a los rivales: un sector lleno, uno medio y el resto casi vacío. La zona A es siempre de tu equipo. */
export function rivalDrops(seed: number, count: number, free: (x: number, z: number) => boolean): Array<{ x: number; z: number }> {
  let s = (seed + 1) * 7919;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const order = SECTORS.slice(1).map((c) => ({ c, k: rnd() })).sort((a, b) => a.k - b.k).map((o) => o.c);
  const plan = [0, 0, 0, 0, 1, 1, 2, 0, 1];
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    const c = order[plan[i % plan.length]];
    let p = { x: c.x, z: c.z };
    for (let tries = 0; tries < 24; tries++) {
      const r = 2 + tries * 0.4;
      const a = rnd() * Math.PI * 2;
      p = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
      if (free(p.x, p.z) && out.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 2)) break;
    }
    out.push(p);
  }
  return out;
}

/** Carteles sobre el barrio mientras se vuela y se cae: ayudan a elegir entre pelear o ir por lo tranquilo */
export class DropView {
  private readonly root = document.createElement('div');
  private readonly tags = SECTORS.map(() => document.createElement('div'));
  private readonly v = new THREE.Vector3();
  private readonly crowds: Crowd[] = SECTORS.map((s) => ({ ...s, n: 0 }));
  private on = false;

  constructor() {
    this.root.className = 'drop-view';
    this.root.append(...this.tags);
    document.body.appendChild(this.root);
  }

  /** Devuelve la gente por sector mientras dura la caída, o null */
  public update(active: boolean, rivals: ReadonlyArray<{ x: number; z: number }>, camera: THREE.Camera): Crowd[] | null {
    if (active !== this.on) {
      this.on = active;
      this.root.classList.toggle('on', active);
      document.body.classList.toggle('dropping', active);
    }
    if (!active) return null;
    for (const c of this.crowds) c.n = 0;
    for (const r of rivals) {
      let best = this.crowds[0];
      for (const c of this.crowds) if (Math.hypot(c.x - r.x, c.z - r.z) < Math.hypot(best.x - r.x, best.z - r.z)) best = c;
      best.n++;
    }
    this.crowds.forEach((c, i) => {
      const el = this.tags[i];
      this.v.set(c.x, 7, c.z).project(camera);
      const seen = this.v.z < 1 && Math.abs(this.v.x) < 1.05 && Math.abs(this.v.y) < 1.05;
      el.style.display = seen ? '' : 'none';
      if (!seen) return;
      el.style.transform = `translate(-50%, -100%) translate(${((this.v.x + 1) / 2) * innerWidth}px, ${((1 - this.v.y) / 2) * innerHeight}px)`;
      const key = String(c.n);
      if (el.dataset.n === key) return;
      el.dataset.n = key;
      const level = crowdLevel(c.n);
      el.style.setProperty('--c', CROWD_COLORS[level]);
      el.innerHTML = `<b>${c.name}</b><span>${i === 0 && !c.n ? 'TU EQUIPO' : LABELS[level]}${c.n ? ` · ${c.n}` : ''}</span>`;
    });
    return this.crowds;
  }
}
