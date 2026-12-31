import * as THREE from 'three';
import { mergeStatic } from './mergeStatic';
import { createWeaponPreview } from './WeaponModels';
import { ARMOR, THROWABLES, WEAPONS } from '../config/constants';
import { LootItem, LootType, PlayerInventory, PlayerVitals, ThrowableType, WeaponId } from '../types/game';

interface LootMeshRecord {
  item: LootItem;
  mesh: THREE.Group;
  baseY: number;
}

const LOOT_COLORS: Record<LootType, string> = {
  weapon: '#f59e0b',
  ammo: '#facc15',
  medkit: '#22c55e',
  shield: '#38bdf8',
  bag: '#a855f7',
  gloo: '#06b6d4',
  helmet: '#a855f7',
  bombs: '#fb923c',
};

const give = (inv: PlayerInventory, k: ThrowableType, n: number): void => {
  inv.throwables[k] = Math.min(THROWABLES[k].max, inv.throwables[k] + n);
};

export class LootSystem {
  public readonly group = new THREE.Group();
  private records: LootMeshRecord[] = [];
  private time = 0;
  private seq = 1;
  private initialCount = 0;

  public spawnAll(spawns: Array<{ x: number; y: number; z: number }>): void {
    this.clear();

    // En 'shield' y 'helmet' la cantidad es el nivel
    const templates: Array<{ type: LootType; label: string; amount: number; weaponId?: WeaponId }> = [
      { type: 'weapon', label: 'AK-Chambers (Rifle)', amount: 30, weaponId: 'ak_chambers' },
      { type: 'bombs', label: 'Bombas: granada, cegadora y humo', amount: 1 },
      { type: 'gloo', label: 'Pared Gloo (+2)', amount: 2 },
      { type: 'shield', label: 'Chaleco Nv.2', amount: 2 },
      { type: 'weapon', label: 'MP40-Barrio (SMG)', amount: 32, weaponId: 'mp40_barrio' },
      { type: 'medkit', label: 'Botiquín del Barrio (+1)', amount: 1 },
      { type: 'helmet', label: 'Casco Nv.1', amount: 1 },
      { type: 'weapon', label: 'M1887-La20 (Escopeta)', amount: 12, weaponId: 'm1887_20' },
      { type: 'bag', label: 'Mochila Táctica (+Capacidad)', amount: 1 },
      { type: 'ammo', label: 'Caja de Munición (+36)', amount: 36 },
      { type: 'weapon', label: 'AWM-Estero (Francotirador)', amount: 10, weaponId: 'awm_estero' },
      { type: 'shield', label: 'Chaleco Nv.1', amount: 1 },
      { type: 'bombs', label: 'Bombas: granada, cegadora y humo', amount: 1 },
      { type: 'medkit', label: 'Botiquín del Barrio (+1)', amount: 1 },
      { type: 'shield', label: 'Chaleco Nv.3', amount: 3 },
      { type: 'helmet', label: 'Casco Nv.2', amount: 2 },
    ];

    const launcher = { type: 'weapon' as const, label: 'Rompelatas (solo vehículos)', amount: 3, weaponId: 'rompelatas' as const };

    spawns.forEach((pos, idx) => {
      // Una de cada dos mochilas deja su sitio al lanzacohetes: escaso, pero siempre hay
      const tpl = idx % 32 === 24 ? launcher : templates[idx % templates.length];
      this.addLootItem(tpl.type, tpl.label, tpl.amount, pos.x, pos.y, pos.z, tpl.weaponId);
    });
    this.initialCount = this.records.length;
  }

  public spawnDeathDrop(x: number, y: number, z: number): void {
    this.addLootItem('gloo', 'Botín: +2 Paredes Gloo', 2, x - 0.6, y + 0.45, z);
    this.addLootItem('ammo', 'Botín: +45 Munición', 45, x + 0.6, y + 0.45, z);
  }

  private addLootItem(
    type: LootType,
    label: string,
    amount: number,
    x: number,
    y: number,
    z: number,
    weaponId?: WeaponId,
  ): void {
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
    this.group.add(mesh);
    this.records.push({ item, mesh, baseY: y });
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.records = [];
  }

  /** Lo que está a más de 60 m apenas se ve: no se dibuja */
  public update(dt: number, px: number, pz: number): void {
    this.time += dt;
    for (const rec of this.records) {
      if (rec.item.collected) continue;
      const dx = rec.item.x - px;
      const dz = rec.item.z - pz;
      rec.mesh.visible = dx * dx + dz * dz < 3600;
      if (!rec.mesh.visible) continue;
      rec.mesh.rotation.y += dt * 1.9;
      rec.mesh.position.y = rec.baseY + Math.sin(this.time * 3 + rec.item.x) * 0.1;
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
    rec.mesh.visible = false;

    switch (item.type) {
      case 'weapon': {
        const def = WEAPONS[item.weaponId || 'm4_suburbio'];
        if (def.id === 'rompelatas') {
          // Trae sus propios cohetes; el otro espacio conserva siempre un arma normal
          const had = inv.slots.find((s) => s?.def.id === 'rompelatas');
          if (had) had.spare = Math.min(5, (had.spare ?? 0) + item.amount);
          else {
            if (inv.slots[1]) inv.slots[inv.activeSlot] = { def, magAmmo: 1, spare: item.amount - 1 };
            else inv.slots[1] = { def, magAmmo: 1, spare: item.amount - 1 };
            if (inv.slots[1]?.def.id === def.id) inv.activeSlot = 1;
          }
          return `Rompelatas: +${item.amount} cohetes. Solo vehículos y Hacheros`;
        }
        if (!inv.slots[1]) {
          inv.slots[1] = { def, magAmmo: def.magSize };
          inv.activeSlot = 1;
        } else {
          inv.slots[inv.activeSlot] = { def, magAmmo: def.magSize };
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
        return `Pared Gloo +${item.amount} y +1 Globo`;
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
    rec.mesh.visible = false;
  }

  public getActiveItems(): LootItem[] {
    return this.records.filter((r) => !r.item.collected).map((r) => r.item);
  }

  /** Un solo modelo por tipo de botín (y por WeaponId en armas), compartido entre partidas */
  private readonly lootModels = new Map<string, THREE.Group>();

  private createLootMesh(type: LootType, amount: number, weaponId?: WeaponId): THREE.Group {
    const leveled = type === 'shield' || type === 'helmet';
    const key = type === 'weapon' ? `weapon:${weaponId || 'm4_suburbio'}` : leveled ? type + amount : type;
    let model = this.lootModels.get(key);
    if (!model) {
      model = this.buildLootModel(type, amount, weaponId);
      if (type !== 'weapon') mergeStatic(model, [], 'solid');
      this.lootModels.set(key, model);
    }
    return model.clone();
  }

  private buildLootModel(type: LootType, amount: number, weaponId?: WeaponId): THREE.Group {
    const g = new THREE.Group();
    const wDef = type === 'weapon' ? WEAPONS[weaponId || 'm4_suburbio'] : null;
    const color = wDef ? wDef.color : type === 'shield' ? ARMOR[amount].color : type === 'helmet' && amount === 1 ? '#38bdf8' : LOOT_COLORS[type];
    const mat = new THREE.MeshLambertMaterial({ color });

    if (type === 'weapon') {
      const gun = createWeaponPreview(weaponId || 'm4_suburbio');
      gun.scale.setScalar(1.22);
      gun.position.set(0, 0.14, -0.18);
      gun.rotation.set(0.18, Math.PI / 2, 0.12);
      g.add(gun);
    } else if (type === 'medkit') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.35), mat);
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.1, 0.38),
        new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      );
      g.add(box, cross);
    } else if (type === 'shield') {
      const dark = new THREE.MeshLambertMaterial({ color: '#1e293b' });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 0.26), mat);
      const straps = [-0.18, 0.18].map((x) => new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.28), mat).translateX(x).translateY(0.33));
      const pockets = [-0.15, 0.15].map((x) => new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.06), dark).translateX(x).translateY(-0.1).translateZ(0.15));
      g.add(plate, ...straps, ...pockets);
    } else if (type === 'helmet') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), mat);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.09, 0.1), new THREE.MeshLambertMaterial({ color: '#1e293b' }));
      visor.position.set(0, 0.04, 0.27);
      g.add(dome, visor);
    } else if (type === 'bombs') {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.4), mat);
      crate.position.y = -0.12;
      const colors = ['#3f7a2e', '#f1f5f9', '#64748b'];
      const cans = colors.map((c, i) => new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 8), new THREE.MeshLambertMaterial({ color: c })).translateX(-0.19 + i * 0.19).translateY(0.1));
      g.add(crate, ...cans);
    } else if (type === 'gloo') {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.16), mat);
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.12, 0.2),
        new THREE.MeshBasicMaterial({ color: '#facc15' }),
      );
      g.add(shield, core);
    } else if (type === 'bag') {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.32), mat));
    } else {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.34), mat));
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 12),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.38;
    g.add(ring);

    return g;
  }
}
