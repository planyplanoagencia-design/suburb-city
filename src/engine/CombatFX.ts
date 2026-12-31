import * as THREE from 'three';
import type { BoxCollider, ThrowableType, WeaponId } from '../types/game';

/** Trazador por arma: color, grosor y cuánto tarda en borrarse la estela (0 = solo la bala) */
const TRACERS: Record<WeaponId, { color: number; width: number; len: number; trail: number; flash: number }> = {
  m4_suburbio: { color: 0x67e8f9, width: 0.05, len: 5, trail: 0, flash: 0.75 },
  ak_chambers: { color: 0xffa43a, width: 0.065, len: 5.5, trail: 0, flash: 1.0 },
  mp40_barrio: { color: 0xfde047, width: 0.042, len: 3.2, trail: 0, flash: 0.6 },
  m1887_20: { color: 0xff6b4a, width: 0.05, len: 2.4, trail: 0, flash: 1.5 },
  awm_estero: { color: 0x86efac, width: 0.07, len: 12, trail: 0.55, flash: 1.6 },
  rompelatas: { color: 0xffb347, width: 0, len: 0, trail: 0, flash: 1.9 },
  aguacero: { color: 0xffb84d, width: 0.055, len: 5, trail: 0, flash: 1.05 },
  centella: { color: 0xfff1c2, width: 0.06, len: 3.5, trail: 0, flash: 1.1 },
  manglar: { color: 0xffe2a8, width: 0.06, len: 8, trail: 0.25, flash: 1.1 },
  cuchillo: { color: 0, width: 0, len: 0, trail: 0, flash: 0 },
};

const ROCKET_SMOKE = [0xffd08a, 0xe5e7eb, 0xb6bcc6] as const;
const FLAME = [0xffdf70, 0xffa526, 0xf25a18, 0x7a2c14] as const;
const WRECK_SMOKE = [0x3a3d44, 0x55585f, 0x7b7f87] as const;

/** Cada bomba en capas: destello, volutas que se abren, polvo al ras del suelo, chispas y onda */
interface BlastCfg {
  ring: number;
  /** Radio de la onda respecto al alcance real de la bomba */
  size: number;
  flash: number;
  /** Colores por los que pasa cada voluta, de caliente a fría */
  ramp: readonly number[];
  puffs: number;
  dust: number;
  sparks: number;
  /** Segundos que tarda en despejarse */
  life: number;
}
const BLASTS: Record<ThrowableType, BlastCfg> = {
  granada: { ring: 0xffe3a0, size: 1, flash: 7.5, ramp: [0xfff6cf, 0xffb52e, 0xf2601c, 0x5a3a30, 0x34343a, 0x4a4a50], puffs: 20, dust: 10, sparks: 13, life: 1.25 },
  cegadora: { ring: 0xe0f2fe, size: 0.8, flash: 9, ramp: [0xffffff, 0xdbeafe, 0xbfd3ee], puffs: 9, dust: 0, sparks: 14, life: 0.45 },
  humo: { ring: 0xe2e8f0, size: 0.4, flash: 0, ramp: [0xe2e8f0, 0xcbd5e1], puffs: 6, dust: 0, sparks: 0, life: 0.7 },
  globo: { ring: 0xe0f2fe, size: 0.85, flash: 0, ramp: [0xffffff, 0xbae6fd, 0x7dd3fc], puffs: 9, dust: 5, sparks: 0, life: 0.55 },
  pintura: { ring: 0xfde68a, size: 0.9, flash: 0, ramp: [], puffs: 12, dust: 5, sparks: 0, life: 0.7 },
};
const DUST: readonly number[] = [0xd8c4a0, 0xb8a383, 0x9a8b74];
const PAINT = [0xec4899, 0xfacc15, 0x22c55e, 0xa855f7, 0xf97316, 0x38bdf8];

const MAX_BEAMS = 56;
const MAX_FLASH = 6;
const MAX_BLAST = 4;
const MAX_PUFF = 112;
const MAX_FIRES = 4;
const MAX_MARKS = 48;
const BULLET_SPEED = 190;

interface Beam {
  /** Vida restante; <= 0 está libre */
  life: number;
  max: number;
  head: number;
  dist: number;
  len: number;
  width: number;
  fixed: boolean;
  from: THREE.Vector3;
  dir: THREE.Vector3;
  q: THREE.Quaternion;
}

/** Voluta de fuego, humo o agua: siempre mira a la cámara */
interface Puff {
  life: number;
  max: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  from: number;
  to: number;
  rot: number;
  /** Adelanto de color: unas volutas se enfrían antes que otras */
  lead: number;
  floor: number;
  ramp: readonly number[];
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, c: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size / 2);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fogonazo en estrella: centro blanco y puntas que toman el color del arma */
const drawStar = (g: CanvasRenderingContext2D, c: number): void => {
  g.translate(c, c);
  for (const [r, inner, color] of [[c, 0.26, 'rgba(255,255,255,0.75)'], [c * 0.62, 0.45, '#fff']] as const) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 12; i++) {
      const rr = i % 2 ? r * inner : r * (i % 4 ? 0.72 : 1);
      const a = (i / 12) * Math.PI * 2;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.fill();
  }
};

/** Voluta con bultos: iluminada arriba y oscura abajo, para que la nube tenga volumen */
const drawPuff = (g: CanvasRenderingContext2D, c: number): void => {
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const d = c * 0.52 * Math.sqrt(1 - i / 13);
    const x = c + Math.cos(a) * d;
    const y = c + Math.sin(a) * d;
    const r = c * 0.42;
    const v = Math.round(205 - (y / c - 1) * 95);
    const grad = g.createRadialGradient(x, y - r * 0.25, 0, x, y, r);
    grad.addColorStop(0, `rgba(${v + 25},${v + 25},${v + 25},0.95)`);
    grad.addColorStop(0.6, `rgba(${v},${v},${v},0.7)`);
    grad.addColorStop(1, `rgba(${v - 40},${v - 40},${v - 40},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, c * 2, c * 2);
  }
};

/** Mancha irregular: sirve de marca de bala, quemadura y pintura */
const drawSplat = (g: CanvasRenderingContext2D, c: number): void => {
  g.fillStyle = '#fff';
  g.translate(c, c);
  g.beginPath();
  g.arc(0, 0, c * 0.52, 0, 7);
  g.fill();
  for (let i = 0; i < 11; i++) {
    const a = i * 0.571 * Math.PI;
    const d = c * (0.5 + ((i * 7) % 5) * 0.075);
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, c * (0.08 + ((i * 3) % 4) * 0.045), 0, 7);
    g.fill();
  }
};

/**
 * Lo que se ve al disparar: trazadores, fogonazos, ondas de las bombas y marcas en las paredes.
 * Todo sale de reservas fijas: ningún objeto nuevo por bala.
 */
export class CombatFX {
  public readonly group = new THREE.Group();

  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly beamMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.92, fog: false, toneMapped: false, depthWrite: false });
  private readonly beamMesh = new THREE.InstancedMesh(this.box, this.beamMat, MAX_BEAMS);
  private readonly beams: Beam[] = [];
  private beamCursor = 0;

  private readonly starTex = canvasTexture(64, drawStar);
  private readonly flashes: Array<{ s: THREE.Sprite; life: number; max: number; size: number }> = [];
  private flashCursor = 0;

  private readonly ringGeo = new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2);
  private readonly blasts: Array<{ ring: THREE.Mesh; life: number; radius: number }> = [];
  private blastCursor = 0;

  private readonly puffTex = canvasTexture(64, drawPuff);
  private readonly puffGeo = new THREE.PlaneGeometry(1, 1);
  private readonly puffAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFF), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly puffMat = new THREE.MeshBasicMaterial({ map: this.puffTex, transparent: true, depthWrite: false, toneMapped: false });
  private readonly puffMesh = new THREE.InstancedMesh(this.puffGeo, this.puffMat, MAX_PUFF);
  private readonly puffs: Puff[] = [];
  private puffCursor = 0;
  /** Focos encendidos: solo se ven, no hacen daño */
  private fires: Array<{ x: number; y: number; z: number; left: number; size: number; due: number }> = [];
  private readonly tint = new THREE.Color();
  private readonly sparkA = new THREE.Vector3();
  private readonly sparkB = new THREE.Vector3();

  private readonly splatTex = canvasTexture(64, drawSplat);
  private readonly markGeo = new THREE.PlaneGeometry(1, 1);
  private readonly markMat = new THREE.MeshBasicMaterial({
    map: this.splatTex, transparent: true, opacity: 0.8, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  private readonly markMesh = new THREE.InstancedMesh(this.markGeo, this.markMat, MAX_MARKS);
  private markCursor = 0;

  private readonly o = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly normal = new THREE.Vector3();
  private readonly none = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    // Transparencia propia por voluta: todas siguen siendo un solo dibujo
    this.puffGeo.setAttribute('ia', this.puffAlpha);
    this.puffMat.onBeforeCompile = (sh) => {
      sh.vertexShader = `attribute float ia; varying float vIa;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvIa = ia;')}`;
      sh.fragmentShader = `varying float vIa;\n${sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vIa;')}`;
    };
    for (let i = 0; i < MAX_PUFF; i++) {
      this.puffs.push({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), from: 1, to: 1, rot: 0, lead: 0, floor: 0, ramp: [] });
    }
    for (const mesh of [this.beamMesh, this.markMesh, this.puffMesh]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < mesh.count; i++) {
        mesh.setMatrixAt(i, this.none);
        mesh.setColorAt(i, this.color.setHex(0xffffff));
      }
      this.group.add(mesh);
    }
    this.beamMesh.renderOrder = 5;
    this.puffMesh.renderOrder = 4;
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams.push({
        life: 0, max: 1, head: 0, dist: 0, len: 1, width: 0.05, fixed: false,
        from: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion(),
      });
    }
    for (let i = 0; i < MAX_FLASH; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.starTex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
      s.visible = false;
      s.renderOrder = 6;
      this.group.add(s);
      this.flashes.push({ s, life: 0, max: 0.055, size: 1 });
    }
    const basic = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
    for (let i = 0; i < MAX_BLAST; i++) {
      const ring = new THREE.Mesh(this.ringGeo, basic());
      ring.visible = false;
      this.group.add(ring);
      this.blasts.push({ ring, life: 0, radius: 1 });
    }
  }

  private addBeam(from: THREE.Vector3, to: THREE.Vector3, color: number, width: number, len: number, life: number, fixed: boolean): void {
    const i = this.beamCursor;
    this.beamCursor = (i + 1) % MAX_BEAMS;
    const b = this.beams[i];
    b.from.copy(from);
    b.dir.subVectors(to, from);
    b.dist = Math.max(0.01, b.dir.length());
    b.dir.divideScalar(b.dist);
    b.q.setFromUnitVectors(this.zAxis, b.dir);
    b.head = 0;
    b.len = len;
    b.width = width;
    b.life = b.max = life;
    b.fixed = fixed;
    this.beamMesh.setColorAt(i, this.color.setHex(color));
    this.beamMesh.instanceColor!.needsUpdate = true;
  }

  /** Bala visible. `rival` la pinta de rojo para distinguir de un vistazo quién dispara. */
  public tracer(from: THREE.Vector3, to: THREE.Vector3, weapon: WeaponId, rival = false): void {
    const t = TRACERS[weapon] ?? TRACERS.m4_suburbio;
    const color = rival ? 0xff5d6c : t.color;
    this.addBeam(from, to, color, t.width, t.len, 1, false);
    if (t.trail > 0) this.addBeam(from, to, rival ? 0xffb3ba : 0xeafff1, t.width * 0.55, 0, t.trail, true);
  }

  /** Láser de aviso de un francotirador rival: se vuelve a pedir en cada cuadro */
  public laser(from: THREE.Vector3, to: THREE.Vector3, urgent: boolean): void {
    this.addBeam(from, to, urgent ? 0xff2d3f : 0xff8a94, urgent ? 0.045 : 0.022, 0, 0.034, true);
  }

  public flash(pos: THREE.Vector3, weapon: WeaponId): void {
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % MAX_FLASH;
    const t = TRACERS[weapon] ?? TRACERS.m4_suburbio;
    f.s.position.copy(pos);
    f.s.material.color.setHex(t.color).lerp(this.color.setHex(0xfff3c4), 0.55);
    f.s.material.rotation = Math.random() * 6.28;
    f.size = t.flash * (0.85 + Math.random() * 0.3);
    f.life = f.max = 0.055;
    f.s.scale.setScalar(f.size);
    f.s.visible = true;
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, from: number, to: number, life: number, ramp: readonly number[], floor: number): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % MAX_PUFF;
    p.p.set(x, y, z);
    p.v.set(vx, vy, vz);
    p.from = from;
    p.to = to;
    p.life = p.max = life;
    p.rot = (Math.random() - 0.5) * 1.6; // sin voltearse: la luz siempre viene de arriba
    p.lead = (Math.random() - 0.35) * 0.3;
    p.floor = floor;
    p.ramp = ramp;
  }

  /** Humo que deja el cohete al volar */
  public rocketTrail(p: THREE.Vector3): void {
    this.puff(p.x, p.y, p.z, 0, 0.3, 0, 0.12, 0.42, 0.55, ROCKET_SMOKE, 0);
  }

  /** Humo oscuro que sale de un vehículo destruido */
  public wreckSmoke(p: THREE.Vector3): void {
    this.puff(p.x + (Math.random() - 0.5) * 0.8, p.y + 0.9, p.z + (Math.random() - 0.5) * 0.8, 0, 1.5, 0, 0.3, 0.95, 1.7, WRECK_SMOKE, 0);
  }

  /** Deja un foco ardiendo; con más de MAX_FIRES se apaga el más viejo */
  public burn(x: number, y: number, z: number, secs: number, size: number): void {
    this.fires.push({ x, y, z, left: secs, size, due: 0 });
    if (this.fires.length > MAX_FIRES) this.fires.shift();
  }

  private updateFires(dt: number, eye: THREE.Vector3): void {
    this.fires = this.fires.filter((f) => (f.left -= dt) > 0);
    for (const f of this.fires) {
      if (Math.hypot(f.x - eye.x, f.z - eye.z) > 55) continue;
      const s = f.size * Math.min(1, 0.35 + f.left / 3); // al final se va apagando
      for (f.due += Math.min(dt, 0.1); f.due > 0.045; f.due -= 0.045) {
        const a = Math.random() * 6.28;
        const d = Math.random() * s * 0.55;
        const x = f.x + Math.cos(a) * d;
        const z = f.z + Math.sin(a) * d;
        this.puff(x, f.y, z, 0, s * (5 - d * 4), 0, s * 0.33, s * 0.05, 0.35 + Math.random() * 0.3, FLAME, f.y);
        if (Math.random() < 0.12) this.puff(x, f.y + s, z, 0, 2.5, 0, s * 0.2, s * 0.6, 1.5, WRECK_SMOKE, f.y);
      }
    }
  }

  public blast(x: number, y: number, z: number, kind: ThrowableType, radius: number, floorY: number): void {
    const b = this.blasts[this.blastCursor];
    this.blastCursor = (this.blastCursor + 1) % MAX_BLAST;
    const c = BLASTS[kind];
    const R = radius * c.size;
    b.life = 1;
    b.radius = R;
    b.ring.position.set(x, floorY + 0.12, z);
    (b.ring.material as THREE.MeshBasicMaterial).color.setHex(c.ring);
    b.ring.visible = true;

    if (c.flash > 0) {
      const f = this.flashes[this.flashCursor];
      this.flashCursor = (this.flashCursor + 1) % MAX_FLASH;
      f.s.position.set(x, y + 0.6, z);
      f.s.material.color.setHex(kind === 'granada' ? 0xffe9b0 : 0xffffff);
      f.s.material.rotation = Math.random() * 6.28;
      f.size = c.flash;
      f.life = f.max = 0.1;
      f.s.scale.setScalar(f.size);
      f.s.visible = true;
    }

    // La bola se abre rápido y se frena; las volutas de arriba suben y forman la columna
    for (let i = 0; i < c.puffs; i++) {
      const a = i * 2.4 + Math.random();
      const up = i / c.puffs;
      const out = R * (1.5 - up) * (0.7 + Math.random() * 0.6);
      const ramp = c.ramp.length > 0 ? c.ramp : [PAINT[i % PAINT.length]];
      this.puff(
        x, y + 0.35 + up * 0.5, z,
        Math.cos(a) * out, R * (0.35 + up * 1.7), Math.sin(a) * out,
        R * 0.12, R * (0.24 + Math.random() * 0.2), c.life * (0.6 + Math.random() * 0.55), ramp, floorY,
      );
    }
    // Polvo (o salpicadura) que corre pegado al suelo
    for (let i = 0; i < c.dust; i++) {
      const a = (i / c.dust) * 6.28 + Math.random() * 0.4;
      const ramp = kind === 'granada' ? DUST : kind === 'globo' ? c.ramp : [PAINT[(i + 2) % PAINT.length]];
      this.puff(x, floorY + 0.35, z, Math.cos(a) * R * 2.3, 0.5, Math.sin(a) * R * 2.3, R * 0.07, R * 0.2, c.life * 0.7, ramp, floorY);
    }
    // Chispas largas en todas direcciones
    for (let i = 0; i < c.sparks; i++) {
      const a = (i / c.sparks) * 6.28 + Math.random() * 0.4;
      const d = R * (0.7 + Math.random() * 0.55);
      this.sparkA.set(x + Math.cos(a) * R * 0.16, y + 0.4, z + Math.sin(a) * R * 0.16);
      this.sparkB.set(x + Math.cos(a) * d, y + 0.3 + Math.random() * R * 0.75, z + Math.sin(a) * d);
      this.addBeam(this.sparkA, this.sparkB, kind === 'granada' ? (i % 2 ? 0xffd34d : 0xff8a2b) : 0xe0f2fe, 0.075, 0, 0.16 + Math.random() * 0.14, true);
    }
    if (kind === 'granada') {
      this.mark(x, floorY + 0.03, z, 0, 1, 0, radius * 0.5, 0x23262b);
      this.burn(x, floorY, z, 6, 0.9);
    }
    if (kind === 'pintura' || kind === 'globo') {
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.28;
        const d = Math.random() * radius * 0.6;
        const col = kind === 'globo' ? 0x4b87a8 : PAINT[(i + this.markCursor) % PAINT.length];
        this.mark(x + Math.cos(a) * d, floorY + 0.03, z + Math.sin(a) * d, 0, 1, 0, 0.9 + Math.random() * 1.2, col);
      }
    }
  }

  private mark(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, color: number): void {
    const i = this.markCursor;
    this.markCursor = (i + 1) % MAX_MARKS;
    this.o.position.set(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015);
    this.o.quaternion.setFromUnitVectors(this.zAxis, this.normal.set(nx, ny, nz));
    this.o.rotateZ(Math.random() * 6.28);
    this.o.scale.setScalar(size);
    this.o.updateMatrix();
    this.markMesh.setMatrixAt(i, this.o.matrix);
    this.markMesh.setColorAt(i, this.color.setHex(color));
    this.markMesh.instanceMatrix.needsUpdate = true;
    this.markMesh.instanceColor!.needsUpdate = true;
  }

  /** Deja la marca y devuelve qué golpeó */
  public bulletMark(p: THREE.Vector3, colliders: BoxCollider[], big: boolean): string | undefined {
    const size = (big ? 0.34 : 0.17) * (0.85 + Math.random() * 0.4);
    if (p.y < 0.06) {
      this.mark(p.x, 0.04, p.z, 0, 1, 0, size, 0x1f2328);
      return 'floor';
    }
    const e = 0.03;
    for (const c of colliders) {
      if (p.x < c.minX - e || p.x > c.maxX + e || p.y < c.minY - e || p.y > c.maxY + e || p.z < c.minZ - e || p.z > c.maxZ + e) continue;
      const faces = [p.x - c.minX, c.maxX - p.x, p.y - c.minY, c.maxY - p.y, p.z - c.minZ, c.maxZ - p.z].map(Math.abs);
      const f = faces.indexOf(Math.min(...faces));
      const s = f % 2 ? 1 : -1;
      this.mark(p.x, p.y, p.z, f < 2 ? s : 0, f === 2 || f === 3 ? s : 0, f > 3 ? s : 0, size, 0x1f2328);
      return c.tag;
    }
    return undefined;
  }

  public update(dt: number, camera: THREE.Camera): void {
    this.updateFires(dt, camera.position);
    this.updatePuffs(dt, camera);
    let dirty = false;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = this.beams[i];
      if (b.life <= 0) continue;
      dirty = true;
      let from = 0;
      let to = b.dist;
      let w = b.width;
      if (b.fixed) {
        w *= b.life / b.max;
        b.life -= dt;
      } else {
        to = Math.min(b.dist, b.head + b.len);
        from = Math.min(b.head, b.dist);
        b.head += BULLET_SPEED * dt;
        if (from >= b.dist) b.life = 0;
      }
      if (b.life <= 0) {
        this.beamMesh.setMatrixAt(i, this.none);
        continue;
      }
      this.o.position.copy(b.from).addScaledVector(b.dir, (from + to) / 2);
      this.o.quaternion.copy(b.q);
      this.o.scale.set(w, w, Math.max(0.02, to - from));
      this.o.updateMatrix();
      this.beamMesh.setMatrixAt(i, this.o.matrix);
    }
    if (dirty) this.beamMesh.instanceMatrix.needsUpdate = true;

    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.s.visible = false;
      else f.s.scale.setScalar(f.size * (0.5 + (f.life / f.max) * 0.5));
    }

    for (const b of this.blasts) {
      if (b.life <= 0) continue;
      b.life -= dt * 2.6;
      if (b.life <= 0) {
        b.ring.visible = false;
        continue;
      }
      const grow = 1 - b.life ** 3;
      b.ring.scale.setScalar(b.radius * (0.2 + grow * 1.05));
      (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * b.life ** 1.4;
    }
  }

  private updatePuffs(dt: number, camera: THREE.Camera): void {
    let dirty = false;
    const drag = Math.exp(-dt * 5.5);
    for (let i = 0; i < MAX_PUFF; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.puffMesh.setMatrixAt(i, this.none);
        continue;
      }
      p.p.addScaledVector(p.v, dt);
      p.v.multiplyScalar(drag);
      p.v.y += 1.6 * dt; // el humo caliente sigue subiendo
      const t = 1 - p.life / p.max;
      const k = Math.min(1, Math.max(0, t + p.lead * Math.min(1, t * 5))) * (p.ramp.length - 1);
      const n = Math.min(p.ramp.length - 1, Math.floor(k));
      this.color.setHex(p.ramp[n]);
      if (n + 1 < p.ramp.length) this.color.lerp(this.tint.setHex(p.ramp[n + 1]), k - n);
      this.puffMesh.setColorAt(i, this.color);
      // Pegada a la cámara se desvanece: no tapa toda la pantalla ni cuesta pintarla
      const near = Math.min(1, Math.max(0, (p.p.distanceTo(camera.position) - 1.5) / 3));
      this.puffAlpha.setX(i, near * Math.min(1, (1 - t) * 2.2));
      const half = p.from + (p.to - p.from) * (1 - (1 - t) ** 3);
      this.o.position.copy(p.p);
      this.o.position.y = Math.max(p.p.y, p.floor + half * 0.8); // el suelo no la corta
      this.o.quaternion.copy(camera.quaternion);
      this.o.rotateZ(p.rot + t * 0.4);
      this.o.scale.setScalar(near > 0 ? half * 2 : 0);
      if (p.ramp === FLAME) this.o.scale.y *= 1.7; // lengua de fuego
      this.o.updateMatrix();
      this.puffMesh.setMatrixAt(i, this.o.matrix);
    }
    if (!dirty) return;
    this.puffMesh.instanceMatrix.needsUpdate = this.puffAlpha.needsUpdate = true;
    this.puffMesh.instanceColor!.needsUpdate = true;
  }

  public reset(): void {
    this.fires = [];
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams[i].life = 0;
      this.beamMesh.setMatrixAt(i, this.none);
    }
    for (let i = 0; i < MAX_MARKS; i++) this.markMesh.setMatrixAt(i, this.none);
    for (let i = 0; i < MAX_PUFF; i++) {
      this.puffs[i].life = 0;
      this.puffMesh.setMatrixAt(i, this.none);
    }
    this.beamMesh.instanceMatrix.needsUpdate = this.markMesh.instanceMatrix.needsUpdate = this.puffMesh.instanceMatrix.needsUpdate = true;
    for (const f of this.flashes) {
      f.life = 0;
      f.s.visible = false;
    }
    for (const b of this.blasts) {
      b.life = 0;
      b.ring.visible = false;
    }
  }

  public dispose(): void {
    for (const x of [this.box, this.beamMat, this.starTex, this.puffTex, this.puffGeo, this.puffMat, this.ringGeo, this.splatTex, this.markGeo, this.markMat]) x.dispose();
    this.beamMesh.dispose();
    this.markMesh.dispose();
    this.puffMesh.dispose();
    for (const f of this.flashes) f.s.material.dispose();
    for (const b of this.blasts) (b.ring.material as THREE.Material).dispose();
  }
}
