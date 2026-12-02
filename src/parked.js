// Parked cars: in house yards that have one (data.plots[].car = [x, z, yaw, colour, type]) and
// along the kerbs of the centre (data.kerbCars = [x, z, yaw, r]). Every one of them can be taken: take(item)
// removes it from the street and the game puts a drivable car of the same model in its place.
// Drawn as instances of the simplified models, re-binned by distance a few times a second: the ~2.5k-triangle
// copy within 32 m of the camera, the ~0.7k one up to the view distance, nothing beyond.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const BY_TYPE = { small: ['yugo', 'fiat500', 'panda', 'r4'], sedan: ['z101', 'yugo', 'lada2107', 'audi80', 'audi100', 'w123'], suv: ['niva', 'z101'], van: ['niva', 'z101'] };
// what stands along the kerbs of Svrljig: mostly old Zastavas, Nivas, Ladas, a few Fiats, Audis and a Mercedes
// (the Audis' far copies are heavier, so they are rarer)
const KERB_MIX = [['z101', 0.24], ['yugo', 0.21], ['niva', 0.1], ['lada2107', 0.12], ['panda', 0.07], ['fiat500', 0.06], ['r4', 0.06], ['w123', 0.07], ['audi80', 0.05], ['audi100', 0.02]];
const NEAR = 45;

function merged(t) {
  if (!t) return null;
  t.updateMatrixWorld(true);
  const geos = [];
  t.traverse(o => {
    if (!o.isMesh) return;
    const g = new THREE.BufferGeometry(), src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    // positions may be quantised (Int16): always copy out as Float32 so all parts merge
    const n = src.attributes.position.count, sp = src.attributes.position;
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => sp.getComponent(Math.floor(i / 3), i % 3)), 3));
    let col = src.attributes.color;
    if (!col || col.itemSize !== 3) { const c = new THREE.Color(o.material?.color || '#1e272e'); const arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3); col = new THREE.BufferAttribute(arr, 3); }
    else col = new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => col.getComponent(Math.floor(i / 3), i % 3)), 3);
    g.setAttribute('color', col);
    g.applyMatrix4(o.matrixWorld); geos.push(g);
  });
  if (!geos.length) return null;
  const m = mergeGeometries(geos); m.computeVertexNormals(); return m;
}

// textured mid-detail copy, one merged geometry per material (positions/normals/uvs copied out as Float32)
function mergedByMaterial(t) {
  if (!t) return null;
  t.updateMatrixWorld(true);
  const groups = new Map();
  t.traverse(o => {
    if (!o.isMesh) return;
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, n = src.attributes.position.count;
    const f32 = (a, size) => new THREE.BufferAttribute(Float32Array.from({ length: n * size }, (_, i) => (a ? a.getComponent(Math.floor(i / size), i % size) : 0)), size);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', f32(src.attributes.position, 3));
    g.setAttribute('normal', f32(src.attributes.normal, 3));
    g.setAttribute('uv', f32(src.attributes.uv, 2));
    g.applyMatrix4(o.matrixWorld);
    if (!src.attributes.normal) g.computeVertexNormals();
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!groups.has(m)) groups.set(m, []); groups.get(m).push(g);
  });
  return [...groups].map(([mat, geos]) => ({ mat, geo: mergeGeometries(geos) })).filter(x => x.geo);
}

export function addParkedCars(data, scene, MODELS, H, RAPIER, world, inB = () => true) {
  const items = [];
  // yard cars: model by size class and nearest body colour
  for (const pl of data.plots || []) {
    const c = pl.car; if (!c || !inB([c[0], c[1]])) continue;
    const want = new THREE.Color(c[3]), keys = (BY_TYPE[c[4]] || BY_TYPE.sedan).filter(k => MODELS[k]);
    if (!keys.length) continue;
    let best = keys[0], bd = 1e9;
    for (const k of keys) { const p = MODELS[k].paint, d = (p.r - want.r) ** 2 + (p.g - want.g) ** 2 + (p.b - want.b) ** 2; if (d < bd) { bd = d; best = k; } }
    // at the edge of town every fourth yard has a tractor instead
    if (Math.hypot(c[0], c[1]) > 450 && ((c[0] * 7.13 + c[1] * 3.71) % 1 + 1) % 1 < 0.25) best = ((c[0] * 1.7) % 2 + 2) % 2 < 1 ? 'imt533' : 'te20';
    if (!MODELS[best]) continue;
    if (((c[0] * 12.9898 + c[1] * 78.233) % 1 + 1) % 1 > 0.45) continue; // keep ~45% (performance)
    items.push({ x: c[0], z: c[1], yaw: c[2], y: H(c[0], c[1]), key: best, tint: 1 });
  }
  // kerb cars: stand on the road surface (drawn ~0.18 m above the terrain)
  for (const [x, z, yaw, r] of data.kerbCars || []) {
    if (!inB([x, z])) continue;
    let acc = 0, key = KERB_MIX[0][0]; for (const [k, w] of KERB_MIX) { acc += w; if (r < acc) { key = k; break; } }
    if (!MODELS[key] || ((r * 7919.3) % 1) > 0.45) continue; // keep ~45% (performance)
    items.push({ x, z, yaw, y: H(x, z) + 0.18, key, tint: 0.78 + ((r * 977) % 1) * 0.22 });
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
  const q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const byKey = new Map();
  for (const it of items) {
    const d = MODELS[it.key].dims;
    it.collider = world.createCollider(RAPIER.ColliderDesc.cuboid(d.x / 2, d.y / 2, d.z / 2).setTranslation(it.x, it.y + d.y / 2, it.z)
      .setRotation(q.setFromAxisAngle(Y, it.yaw)), fixed);
    it.m4 = new THREE.Matrix4().compose(pv.set(it.x, it.y, it.z), q.setFromAxisAngle(Y, it.yaw), one);
    it.alive = true;
    if (!byKey.has(it.key)) byKey.set(it.key, []);
    byKey.get(it.key).push(it);
  }
  const sets = [];
  for (const [k, list] of byKey) {
    const partsN = mergedByMaterial(MODELS[k].mid || MODELS[k].tmpl), geoN = merged(MODELS[k].low || MODELS[k].low2), geoF = merged(MODELS[k].low2 || MODELS[k].low); if (!geoN || !geoF) continue;
    const mk = (geo, m = mat) => { const im = new THREE.InstancedMesh(geo, m, list.length); im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im); return im; };
    const far = mk(geoF); far.castShadow = false; // only the near copies are inside the 60 m shadow box anyway
    // up close: the textured mid model (one instanced mesh per material); beyond: the vertex-coloured low copy
    const near = partsN && partsN.length ? partsN.map(p => { const im = mk(p.geo, p.mat); im.receiveShadow = false; return im; }) : [mk(geoN)];
    sets.push({ list, near, far, tinted: !partsN?.length });
  }
  const col = new THREE.Color();
  let lastX = 1e9, lastZ = 1e9, lastView = 0;
  return {
    items, count: items.length,
    // re-bin by distance when the camera has moved a few metres
    update(cx, cz, view) {
      if (Math.hypot(cx - lastX, cz - lastZ) < 4 && view === lastView) return;
      lastX = cx; lastZ = cz; lastView = view;
      for (const s of sets) {
        let nn = 0, nf = 0;
        for (const it of s.list) {
          if (!it.alive) continue;
          const d = Math.hypot(it.x - cx, it.z - cz); if (d > view) continue;
          if (d < NEAR) { const i = nn++; for (const im of s.near) { im.setMatrixAt(i, it.m4); if (s.tinted) im.setColorAt(i, col.setScalar(it.tint)); } }
          else { const i = nf++; s.far.setMatrixAt(i, it.m4); s.far.setColorAt(i, col.setScalar(it.tint)); }
        }
        for (const im of s.near) { im.count = nn; im.visible = nn > 0; }
        s.far.count = nf; s.far.visible = nf > 0;
        for (const im of [...s.near, s.far]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
      }
    },
    nearest(x, z, maxD) {
      let best = null, bd = maxD;
      for (const it of items) { if (!it.alive) continue; const d = Math.hypot(it.x - x, it.z - z); if (d < bd) { bd = d; best = it; } }
      return best ? { item: best, d: bd } : null;
    },
    take(it) { it.alive = false; world.removeCollider(it.collider, false); lastX = 1e9; },
    // back at its spot (a car that was pushed around or driven off, once the player is far away)
    restore(it) {
      if (it.alive) return;
      const d = MODELS[it.key].dims;
      it.collider = world.createCollider(RAPIER.ColliderDesc.cuboid(d.x / 2, d.y / 2, d.z / 2).setTranslation(it.x, it.y + d.y / 2, it.z).setRotation(q.setFromAxisAngle(Y, it.yaw)), fixed);
      it.alive = true; lastX = 1e9;
    },
  };
}
