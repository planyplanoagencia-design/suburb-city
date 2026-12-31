import * as THREE from 'three';
import { createLootModel, ItemKind } from './WeaponModels';
import { ARMOR, THROWABLES, WEAPONS } from '../config/constants';
import { LootItem, LootType, PlayerInventory, PlayerVitals, ThrowableType, WeaponDef, WeaponId } from '../types/game';

interface LootMeshRecord {
  item: LootItem;
  mesh: THREE.Mesh;
  sign: THREE.Sprite;
  baseY: number;
}

/** [color, símbolo de index.html, para qué sirve] */
const KINDS: Record<LootType, readonly [string, string, string]> = {
  weapon: ['#f59e0b', 'guns', ''],
  ammo: ['#facc15', 'ammo', 'Balas para tus armas'],
  medkit: ['#22c55e', 'heal', 'Te devuelve vida'],
  shield: ['#38bdf8', 'vest', 'Recibes menos daño'],
  helmet: ['#38bdf8', 'helmet', 'Protege tu cabeza'],
  bag: ['#c08a52', 'bag', 'Cargas más balas'],
  gloo: ['#c3cdd4', 'gloo', 'Te cubre de las balas'],
  bombs: ['#fb923c', 'bomb', 'Granada, cegadora y humo'],
};
const CLASSES: Record<WeaponDef['category'], string> = {
  AR: 'Rifle de asalto', SMG: 'Subfusil: rápido y de cerca', SG: 'Escopeta: muy fuerte de cerca', SR: 'Francotirador', RL: 'Lanzacohetes: solo vehículos',
  LMG: 'Ametralladora: 75 balas', HG: 'Pistola pesada', DMR: 'Rifle de tirador con mira 4×', ME: '',
};
/** Desde aquí el símbolo flotante crece a letrero con nombre y para qué sirve */
const READ_DIST = 7;
const SIGN_DIST = 14;
const BEAM_H = 2.4;

const LABELS: Record<LootType, (n: number) => string> = {
  weapon: () => '',
  ammo: (n) => `Munición +${n}`,
  medkit: (n) => `Botiquín +${n}`,
  shield: (n) => `Chaleco Nv.${n}`,
  helmet: (n) => `Casco Nv.${n}`,
  bag: () => 'Mochila',
  gloo: (n) => `Muro de zinc +${n}`,
  bombs: () => 'Caja de bombas',
};

const give = (inv: PlayerInventory, k: ThrowableType, n: number): void => {
  inv.throwables[k] = Math.min(THROWABLES[k].max, inv.throwables[k] + n);
};

export class LootSystem {
  public readonly group = new THREE.Group();
  private records: LootMeshRecord[] = [];
  /** Rayo de luz sobre cada objeto: todos juntos son un solo dibujo */
  private beams: THREE.InstancedMesh | null = null;
  private beamsStale = true;

  private refreshBeams(): void {
    this.beamsStale = false;
    const left = this.records.filter((r) => !r.item.collected);
    if (!this.beams || this.beams.instanceMatrix.count < left.length) {
      this.beams?.removeFromParent();
      this.beams?.dispose();
      const geo = new THREE.CylinderGeometry(0.1, 0.16, BEAM_H, 8, 1, true).translate(0, BEAM_H / 2, 0);
      // Luz que se suma a la escena: abajo brilla y arriba, en negro, desaparece
      const y = geo.attributes.position;
      const shade = new Float32Array(y.count * 3);
      for (let i = 0; i < y.count; i++) shade.fill(y.getY(i) > 1 ? 0 : 0.26, i * 3, i * 3 + 3);
      geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      this.beams = new THREE.InstancedMesh(geo, mat, left.length + 24);
      this.beams.frustumCulled = false;
    }
    if (!this.beams.parent) this.group.add(this.beams);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    left.forEach(({ item, baseY }, i) => {
      this.beams!.setMatrixAt(i, m.makeTranslation(item.x, baseY - 0.3, item.z));
      this.beams!.setColorAt(i, c.set(this.colorOf(item.type, item.amount)));
    });
    this.beams.count = left.length;
    this.beams.instanceMatrix.needsUpdate = true;
    if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true;
  }

  private time = 0;
  private seq = 1;
  private initialCount = 0;

  public spawnAll(spawns: Array<{ x: number; y: number; z: number }>): void {
    this.clear();

    // Se reparten en orden, igual en todos los celulares. En 'shield' y 'helmet' la cantidad es el nivel.
    // Con dos armas, la segunda sale en la vuelta siguiente: hay más variedad, no más armas.
    const order: Array<[LootType, number, WeaponId?, WeaponId?]> = [
      ['weapon', 30, 'ak_chambers', 'aguacero'], ['bombs', 1], ['gloo', 2], ['shield', 2],
      ['weapon', 32, 'mp40_barrio', 'centella'], ['medkit', 1], ['helmet', 1], ['weapon', 12, 'm1887_20'],
      ['bag', 1], ['ammo', 36], ['weapon', 10, 'awm_estero', 'manglar'], ['shield', 1],
      ['bombs', 1], ['medkit', 1], ['shield', 3], ['helmet', 2],
    ];
    spawns.forEach((pos, idx) => {
      const [type, amount, first, second] = order[idx % 16];
      // Una de cada dos mochilas deja su sitio al lanzacohetes: escaso, pero siempre hay
      if (idx % 32 === 24) this.addLootItem('weapon', 3, pos.x, pos.y, pos.z, 'rompelatas');
      else this.addLootItem(type, amount, pos.x, pos.y, pos.z, idx % 32 >= 16 && second ? second : first);
    });
    this.initialCount = this.records.length;
  }

  public spawnDeathDrop(x: number, y: number, z: number): void {
    this.addLootItem('gloo', 2, x - 0.6, y + 0.45, z);
    this.addLootItem('ammo', 45, x + 0.6, y + 0.45, z);
  }

  private addLootItem(
    type: LootType,
    amount: number,
    x: number,
    y: number,
    z: number,
    weaponId?: WeaponId,
  ): void {
    const label = weaponId ? WEAPONS[weaponId].name : LABELS[type](amount);
    const item: LootItem = {
      id: `loot_${this.seq++}`,
      type,
      label,
      amount,
      weaponId,
      x,
      y,
      z,
      collected: false,
    };
    const mesh = this.createLootMesh(type, amount, weaponId);
    mesh.position.set(x, y, z);
    const sign = new THREE.Sprite(this.signFor(item, false));
    sign.visible = false;
    this.group.add(mesh, sign);
    this.records.push({ item, mesh, sign, baseY: y });
    this.beamsStale = true;
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.records = [];
    this.beamsStale = true;
  }

  /** Lo que está a más de 60 m apenas se ve: no se dibuja. `quiet`: sin letreros, que taparían al rival */
  public update(dt: number, px: number, pz: number, camera: THREE.PerspectiveCamera, quiet = false): void {
    this.time += dt;
    if (this.beamsStale) this.refreshBeams();
    // Con zoom el letrero no crece: conserva su tamaño en pantalla
    const zoom = Math.min(1, camera.fov / 60);
    const near = this.getNearestAvailable(px, camera.position.y - 1.5, pz, READ_DIST); // solo uno se lee a la vez: no se tapan
    for (const rec of this.records) {
      rec.sign.visible = false;
      if (rec.item.collected) continue;
      const dist = Math.hypot(rec.item.x - px, rec.item.z - pz);
      rec.mesh.visible = dist < 60;
      if (!rec.mesh.visible) continue;
      if (dist < SIGN_DIST && !quiet) {
        const read = rec.item === near;
        const size = Math.max(0.34, camera.position.distanceTo(rec.mesh.position) * (read ? 0.062 : 0.045)) * zoom;
        rec.sign.visible = true;
        rec.sign.material = this.signFor(rec.item, read);
        rec.sign.scale.set(read ? size * 4 : size, size, 1);
        rec.sign.position.set(rec.item.x, rec.baseY + 0.62 + size / 2, rec.item.z);
      }
      rec.mesh.rotation.y += dt * 0.9;
      rec.mesh.position.y = rec.baseY + Math.sin(this.time * 2 + rec.item.x) * 0.05;
    }
  }

  public getNearestAvailable(x: number, y: number, z: number, maxDist = 2.8): LootItem | null {
    let best: LootItem | null = null;
    let bestDistSq = maxDist * maxDist;

    for (const rec of this.records) {
      if (rec.item.collected) continue;
      if (Math.abs(rec.item.y - y) > 1.8) continue;
      const dx = rec.item.x - x;
      const dz = rec.item.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = rec.item;
      }
    }
    return best;
  }

  public collect(itemId: string, inv: PlayerInventory, vitals: PlayerVitals): string | null {
    const rec = this.records.find((r) => r.item.id === itemId && !r.item.collected);
    if (!rec) return null;

    const item = rec.item;
    item.collected = true;
    rec.mesh.visible = rec.sign.visible = false;
    this.beamsStale = true;

    switch (item.type) {
      case 'weapon': {
        const def = WEAPONS[item.weaponId || 'm4_suburbio'];
        // Con el cuchillo en la mano se cambia la segunda arma: el cuchillo nunca se pierde
        const hand = inv.activeSlot === 0 ? 0 : 1;
        if (def.id === 'rompelatas') {
          // Trae sus propios cohetes; el otro espacio conserva siempre un arma normal
          const had = inv.slots.find((s) => s?.def.id === 'rompelatas');
          if (had) had.spare = Math.min(5, (had.spare ?? 0) + item.amount);
          else {
            if (inv.slots[1]) inv.slots[hand] = { def, magAmmo: 1, spare: item.amount - 1 };
            else inv.slots[1] = { def, magAmmo: 1, spare: item.amount - 1 };
            inv.activeSlot = inv.slots[1]?.def.id === def.id ? 1 : hand;
          }
          return `Rompelatas: +${item.amount} cohetes. Solo vehículos y Hacheros`;
        }
        if (!inv.slots[1]) {
          inv.slots[1] = { def, magAmmo: def.magSize };
          inv.activeSlot = 1;
        } else {
          inv.slots[hand] = { def, magAmmo: def.magSize };
          inv.activeSlot = hand;
        }
        inv.reserveAmmo = Math.min(inv.maxAmmoCapacity, inv.reserveAmmo + item.amount);
        return `Equipaste ${def.name} (+${item.amount} balas)`;
      }
      case 'ammo':
        inv.reserveAmmo = Math.min(inv.maxAmmoCapacity, inv.reserveAmmo + item.amount);
        return `Recogiste +${item.amount} municiones`;
      case 'medkit':
        inv.medkits += item.amount;
        return `Recogiste Botiquín (Total: ${inv.medkits})`;
      case 'shield': {
        // Uno mejor se cambia; uno igual o peor sirve para reparar el que llevas puesto
        if (item.amount >= vitals.armorLevel) {
          vitals.armorLevel = item.amount;
          vitals.maxShield = ARMOR[item.amount].max;
          vitals.shield = vitals.maxShield;
          return `${ARMOR[item.amount].name} puesto: absorbe ${Math.round(ARMOR[item.amount].absorb * 100)} % del daño`;
        }
        vitals.shield = Math.min(vitals.maxShield, vitals.shield + 35);
        return `Chaleco reparado (${Math.round(vitals.shield)}/${vitals.maxShield})`;
      }
      case 'helmet':
        vitals.helmetLevel = Math.max(vitals.helmetLevel, item.amount);
        return `Casco Nv.${vitals.helmetLevel}: protege de tiros a la cabeza`;
      case 'bombs':
        give(inv, 'granada', 1);
        give(inv, 'cegadora', 1);
        give(inv, 'humo', 1);
        return 'Bombas: +1 granada, +1 cegadora, +1 humo';
      case 'gloo':
        inv.glooWalls = Math.min(8, inv.glooWalls + item.amount);
        give(inv, 'globo', 1);
        return `Muro de zinc +${item.amount} y +1 Globo`;
      case 'bag':
        inv.bagLevel = Math.min(3, inv.bagLevel + 1);
        inv.maxAmmoCapacity = 120 + (inv.bagLevel - 1) * 80;
        give(inv, 'granada', 1);
        give(inv, 'pintura', 1);
        return `Mochila Nv.${inv.bagLevel} (+1 granada y +1 pintura)`;
      default:
        return null;
    }
  }

  /** Posición en la lista inicial, igual en todos los celulares; -1 si es botín de una baja */
  public sharedIndex(itemId: string): number {
    const i = this.records.findIndex((r) => r.item.id === itemId);
    return i < this.initialCount ? i : -1;
  }

  /** Otro jugador de la sala ya lo recogió */
  public removeShared(index: number): void {
    const rec = index < this.initialCount ? this.records[index] : undefined;
    if (!rec) return;
    rec.item.collected = true;
    rec.mesh.visible = rec.sign.visible = false;
    this.beamsStale = true;
  }

  public getActiveItems(): LootItem[] {
    return this.records.filter((r) => !r.item.collected).map((r) => r.item);
  }

  /** Un solo modelo por tipo de botín (y por WeaponId en armas), compartido entre partidas */
  private readonly lootModels = new Map<string, THREE.Mesh>();

  private createLootMesh(type: LootType, amount: number, weaponId?: WeaponId): THREE.Mesh {
    const key = weaponId ?? type + amount;
    let model = this.lootModels.get(key);
    if (!model) {
      model = createLootModel(weaponId ?? (type as ItemKind), amount, this.colorOf(type, amount));
      this.lootModels.set(key, model);
    }
    return model.clone();
  }

  private colorOf(type: LootType, amount: number): string {
    return type === 'shield' || type === 'helmet' ? ARMOR[amount].color : KINDS[type][0];
  }

  private readonly signs = new Map<string, THREE.SpriteMaterial>();

  /** Letrero flotante: de lejos solo el símbolo; de cerca, además el nombre y para qué sirve */
  private signFor(item: LootItem, read: boolean): THREE.SpriteMaterial {
    const key = item.label + read;
    let mat = this.signs.get(key);
    if (mat) return mat;
    const c = document.createElement('canvas');
    c.width = read ? 512 : 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const color = this.colorOf(item.type, item.amount);
    const [, icon, use] = KINDS[item.type];
    g.fillStyle = 'rgba(10,16,26,.86)';
    g.strokeStyle = color;
    g.lineJoin = g.lineCap = 'round';
    g.lineWidth = 24;
    g.strokeRect(14, 14, c.width - 28, 100);
    g.fillRect(8, 8, c.width - 16, 112);
    if (read) {
      g.fillStyle = '#fff';
      g.font = '800 46px system-ui, sans-serif';
      g.fillText(item.label, 122, 58, 374);
      g.fillStyle = color;
      g.font = '600 32px system-ui, sans-serif';
      g.fillText(item.weaponId ? CLASSES[WEAPONS[item.weaponId].category] : use, 122, 102, 374);
    }
    g.translate(20, 20);
    g.scale(3.7, 3.7);
    g.lineWidth = 2;
    g.stroke(new Path2D(document.querySelector(`#i-${icon} path`)!.getAttribute('d')!));
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false });
    this.signs.set(key, mat);
    return mat;
  }
}
