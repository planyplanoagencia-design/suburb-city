import * as THREE from 'three';

/**
 * Une en pocas piezas los objetos que nunca se mueven entre sí, para que la GPU reciba
 * muchas menos órdenes por frame. Los colores lisos pasan a los vértices; las texturas se respetan.
 * `skip` son las ramas que se animan aparte.
 * `mode`: 'exact' no cambia nada a la vista; 'lit' junta también los colores sin sombra;
 * 'solid' deja una sola pieza sin transparencia (y si `parent` es una pieza, queda dentro de ella).
 */
export function mergeStatic(
  parent: THREE.Object3D,
  skip: THREE.Object3D[] = [],
  mode: 'exact' | 'lit' | 'solid' = 'exact',
): void {
  const solid = mode === 'solid';
  parent.updateWorldMatrix(true, true);
  const toLocal = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const buckets = new Map<string, THREE.Mesh[]>();

  const visit = (o: THREE.Object3D): void => {
    if (skip.includes(o)) return;
    for (const child of o.children) visit(child);
    const m = o as THREE.Mesh;
    if ((o === parent && !solid) || !m.isMesh || !m.visible || Array.isArray(m.material)) return;
    const mat = m.material as THREE.MeshLambertMaterial;
    const lit = mat.type === 'MeshLambertMaterial';
    if (!lit && mat.type !== 'MeshBasicMaterial') return;
    if (lit && mat.emissive.getHex() !== 0) return;
    if (mat.vertexColors) return; // ya viene unida y con sus colores: volver a juntarla los borraría
    if (solid && mat.map) return;
    const type = mode === 'lit' && !mat.map && !mat.transparent ? 'MeshLambertMaterial' : mat.type;
    const key = solid
      ? 'solid'
      : [type, mat.map?.uuid, mat.side, mat.transparent, mat.opacity, m.castShadow, m.receiveShadow].join('|');
    const list = buckets.get(key);
    if (list) list.push(m);
    else buckets.set(key, [m]);
  };
  visit(parent);

  const v = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const local = new THREE.Matrix4();

  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];

    for (const m of meshes) {
      const g = m.geometry;
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const t = g.attributes.uv;
      const c = (m.material as THREE.MeshLambertMaterial).color;
      const base = pos.length / 3;
      local.multiplyMatrices(toLocal, m.matrixWorld);
      normalMatrix.getNormalMatrix(local);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(local);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
        nor.push(v.x, v.y, v.z);
        uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
        col.push(c.r, c.g, c.b);
      }
      const count = g.index ? g.index.count : p.count;
      for (let i = 0; i < count; i++) idx.push(base + (g.index ? g.index.getX(i) : i));
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);

    const first = meshes[0];
    const src = first.material as THREE.MeshLambertMaterial;
    const flat = solid || (mode === 'lit' && !src.map && !src.transparent);
    const twoSided = meshes.some((m) => (m.material as THREE.Material).side === THREE.DoubleSide);
    const mat = flat
      ? new THREE.MeshLambertMaterial({ side: twoSided ? THREE.DoubleSide : THREE.FrontSide })
      : src.clone();
    mat.color.set('#ffffff');
    mat.vertexColors = true;
    const merged = new THREE.Mesh(geo, mat);
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    for (const m of meshes) {
      m.geometry.dispose();
      if (m === parent) continue;
      // Lo que colgaba de esta pieza y no se unió conserva su lugar
      for (const child of [...m.children]) parent.attach(child);
      m.removeFromParent();
    }
    if (solid && (parent as THREE.Mesh).isMesh) {
      (parent as THREE.Mesh).geometry = geo;
      (parent as THREE.Mesh).material = mat;
    } else {
      parent.add(merged);
    }
  }
}

/** Libera la memoria de video de objetos que ya no se usan (partidas repetidas). */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o.userData?.sharedAsset) return;
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Sprite).isSprite) return;
    if (m.isMesh) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if ((o as THREE.Sprite).isSprite) (mat as THREE.SpriteMaterial).map?.dispose();
      mat.dispose();
    }
  });
}
