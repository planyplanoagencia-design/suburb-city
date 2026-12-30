import * as THREE from 'three';
import { mergeStatic } from './mergeStatic';
import { createWeaponPreview } from './WeaponModels';
import { WEAPONS } from '../config/constants';
import { LootItem, LootType, PlayerInventory, PlayerVitals, WeaponId } from '../types/game';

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
};

export class LootSystem {
  public readonly group = new THREE.Group();
  private records: LootMeshRecord[] = [];
  private time = 0;
  private seq = 1;
  private initialCount = 0;

  public spawnAll(spawns: Array<{ x: number; y: number; z: number }>): void {
    this.clear();

    const templates: Array<{ type: LootType; label: string; amount: number; weaponId?: WeaponId }> = [
      { type: 'weapon', label: 'AK-Chambers (Rifle)', amount: 30, weaponId: 'ak_chambers' },
      { type: 'ammo', label: 'Caja de Munición (+36)', amount: 36 },
      { type: 'gloo', label: 'Pared Gloo (+2)', amount: 2 },
      { type: 'medkit', label: 'Botiquín del Barrio (+1)', amount: 1 },
      { type: 'weapon', label: 'MP40-Barrio (SMG)', amount: 32, weaponId: 'mp40_barrio' },
      { type: 'shield', label: 'Chaleco Nv.2 (+50)', amount: 50 },
      { type: 'weapon', label: 'M1887-La20 (Escopeta)', amount: 12, weaponId: 'm1887_20' },
      { type: 'bag', label: 'Mochila Táctica (+Capacidad)', amount: 1 },
      { type: 'weapon', label: 'AWM-Estero (Francotirador)', amount: 10, weaponId: 'awm_estero' },
      { type: 'gloo', label: 'Pared Gloo (+1)', amount: 1 },
    ];

    spawns.forEach((pos, idx) => {
      const tpl = templates[idx % templates.length];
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
    const mesh = this.createLootMesh(type, weaponId);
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
      case 'shield':
        vitals.shield = Math.min(vitals.maxShield, vitals.shield + item.amount);
        return `Chaleco equipado (${Math.round(vitals.shield)}/${vitals.maxShield})`;
      case 'gloo':
        inv.glooWalls = Math.min(8, inv.glooWalls + item.amount);
        inv.throwables.globo = Math.min(6, inv.throwables.globo + 1);
        return `Pared Gloo +${item.amount} y +1 Globo`;
      case 'bag':
        inv.bagLevel = Math.min(3, inv.bagLevel + 1);
        inv.maxAmmoCapacity = 120 + (inv.bagLevel - 1) * 80;
        inv.throwables.pintura = Math.min(4, inv.throwables.pintura + 1);
        inv.throwables.humo = Math.min(4, inv.throwables.humo + 1);
        return `Mochila Nv.${inv.bagLevel} (+Pintura y Humo)`;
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

  private createLootMesh(type: LootType, weaponId?: WeaponId): THREE.Group {
    const key = type === 'weapon' ? `weapon:${weaponId || 'm4_suburbio'}` : type;
    let model = this.lootModels.get(key);
    if (!model) {
      model = this.buildLootModel(type, weaponId);
      if (type !== 'weapon') mergeStatic(model, [], 'solid');
      this.lootModels.set(key, model);
    }
    return model.clone();
  }

  private buildLootModel(type: LootType, weaponId?: WeaponId): THREE.Group {
    const g = new THREE.Group();
    const wDef = type === 'weapon' ? WEAPONS[weaponId || 'm4_suburbio'] : null;
    const color = wDef ? wDef.color : LOOT_COLORS[type];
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
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.6, 0.25), mat));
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
