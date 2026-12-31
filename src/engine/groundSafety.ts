import { MAP_HALF_SIZE } from '../config/constants';
import { BoxCollider, WalkableSurface } from '../types/game';

/** Altura del piso (calle, escalera, puente o terraza) alcanzable desde la altura actual. */
export function groundAt(x: number, z: number, currentY: number, surfaces: WalkableSurface[]): number {
  let bestY = 0;
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    let sy = s.y;
    if (s.rampAxis && s.rampMinY !== undefined && s.rampMaxY !== undefined) {
      const along = s.rampAxis === 'x' ? (x - s.minX) / (s.maxX - s.minX) : (z - s.minZ) / (s.maxZ - s.minZ);
      const t = Math.min(1, Math.max(0, along));
      sy = s.rampMinY + (s.rampMaxY - s.rampMinY) * (s.rampDir === -1 ? 1 - t : t);
    }
    if (sy <= currentY + 1.05 && sy > bestY) bestY = sy;
  }
  return bestY;
}

/** Impulso del trampolín que se está pisando, o 0 */
export function launchAt(x: number, z: number, y: number, surfaces: WalkableSurface[]): number {
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (s.launch && x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ && Math.abs(y - s.y) < 0.2) return s.launch;
  }
  return 0;
}

/**
 * Distancia a la primera pared, auto o suelo en la dirección dada (o `maxDist` si no hay nada).
 * Usa las cajas de choque: cuesta muchísimo menos que revisar cada triángulo del mapa por bala.
 */
export function rayWorld(
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  maxDist: number,
  colliders: BoxCollider[],
): number {
  let best = d.y < -1e-6 && o.y > 0 ? Math.min(maxDist, -o.y / d.y) : maxDist;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.tag === 'water' || c.tag === 'gloo') continue; // el agua no frena balas; Gloo se revisa aparte
    let near = 0;
    let far = best;
    for (let a = 0; a < 3 && near <= far; a++) {
      const p = a === 0 ? o.x : a === 1 ? o.y : o.z;
      const v = a === 0 ? d.x : a === 1 ? d.y : d.z;
      const lo = a === 0 ? c.minX : a === 1 ? c.minY : c.minZ;
      const hi = a === 0 ? c.maxX : a === 1 ? c.maxY : c.maxZ;
      if (Math.abs(v) < 1e-8) {
        if (p < lo || p > hi) far = -1;
        continue;
      }
      const t1 = (lo - p) / v;
      const t2 = (hi - p) / v;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    if (near <= far && near > 0 && near < best) best = near;
  }
  return best;
}

/** ¿Hay una pared, un auto o un muro de zinc entre dos puntos? El agua no tapa. */
export function lineBlocked(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  colliders: BoxCollider[],
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.tag === 'water') continue;
    let near = 0;
    let far = 1;
    for (let k = 0; k < 3 && near <= far; k++) {
      const p = k === 0 ? a.x : k === 1 ? a.y : a.z;
      const v = k === 0 ? dx : k === 1 ? dy : dz;
      const lo = k === 0 ? c.minX : k === 1 ? c.minY : c.minZ;
      const hi = k === 0 ? c.maxX : k === 1 ? c.maxY : c.maxZ;
      if (Math.abs(v) < 1e-8) {
        if (p < lo || p > hi) far = -1;
        continue;
      }
      const t1 = (lo - p) / v;
      const t2 = (hi - p) / v;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    if (near <= far) return true;
  }
  return false;
}

/** Primer objeto que ocupa ese punto, o null si está libre. */
export function blockedBy(x: number, z: number, y: number, r: number, colliders: BoxCollider[]): BoxCollider | null {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (y >= c.maxY - 0.15 || y + 1.7 < c.minY) continue;
    if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return c;
  }
  return null;
}

/**
 * Si algo quedó metido en una pared, un auto o el agua, lo pasa al punto libre más cercano.
 * Casi siempre sale en la primera comprobación, así que se puede llamar en cada frame.
 */
export function unstick(
  p: { x: number; y: number; z: number },
  radius: number,
  colliders: BoxCollider[],
  surfaces: WalkableSurface[],
): boolean {
  const hit = blockedBy(p.x, p.z, p.y, radius, colliders);
  if (!hit) return false;
  const limit = MAP_HALF_SIZE - 3;
  for (let r = 0.1; r < 110; r += r < 1.5 ? 0.1 : 0.5) {
    // Lejos o desde el agua se pide más espacio, para no caer en una rendija sin salida
    const clearance = hit.tag === 'water' || r > 1.5 ? 0.9 : radius;
    for (let a = 0; a < 16; a++) {
      const x = p.x + Math.cos((a * Math.PI) / 8) * r;
      const z = p.z + Math.sin((a * Math.PI) / 8) * r;
      if (Math.abs(x) > limit || Math.abs(z) > limit) continue;
      const y = groundAt(x, z, p.y, surfaces);
      if (blockedBy(x, z, y, clearance, colliders)) continue;
      p.x = x;
      p.z = z;
      if (p.y < y) p.y = y;
      return true;
    }
  }
  return false;
}

/**
 * Cuánto puede alejarse la cámara desde `o` hacia `d` sin entrar en una caja. Deja aire frente a la pared;
 * si ya está pegado a ella usa un margen menor, para que correr junto a un muro no acerque la vista.
 */
export function cameraReach(
  o: { x: number; y: number; z: number },
  dx: number, dy: number, dz: number,
  maxDist: number,
  colliders: BoxCollider[],
): number {
  let best = maxDist;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.tag === 'water') continue;
    const gap = Math.max(c.minX - o.x, o.x - c.maxX, c.minZ - o.z, o.z - c.maxZ, c.minY - o.y, o.y - c.maxY);
    if (gap > best + 0.3) continue;
    const m = gap > 0.3 ? 0.28 : Math.max(0.02, gap - 0.02);
    let near = 0;
    let far = best;
    for (let a = 0; a < 3 && near <= far; a++) {
      const p = a === 0 ? o.x : a === 1 ? o.y : o.z;
      const v = a === 0 ? dx : a === 1 ? dy : dz;
      const lo = (a === 0 ? c.minX : a === 1 ? c.minY : c.minZ) - m;
      const hi = (a === 0 ? c.maxX : a === 1 ? c.maxY : c.maxZ) + m;
      if (Math.abs(v) < 1e-8) {
        if (p < lo || p > hi) far = -1;
        continue;
      }
      const t1 = (lo - p) / v;
      const t2 = (hi - p) / v;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    if (near <= far && near < best) best = near;
  }
  return best;
}
