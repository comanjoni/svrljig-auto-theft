// Real car models (Sketchfab, see public/cars/CREDITS.txt), normalised to: forward +X, up +Y,
// ground at y = 0, centred between the axles, real-world length.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// rotY turns the model's own forward axis onto +X; length in metres (factory spec)
export const CAR_DEFS = {
  yugo:     { file: 'yugo.glb',     name: 'Yugo 45',          rotY: Math.PI,      length: 3.49, tyre: /gume/i },
  z101:     { file: 'z101.glb',     name: 'Zastava 101',      rotY: Math.PI,      length: 3.83, tyre: /tyre/i },
  fiat500:  { file: 'fiat500.glb',  name: 'Fiat 500 (Fića)',  rotY: Math.PI / 2,  length: 2.97, tyre: null },
  panda:    { file: 'panda.glb',    name: 'Fiat Panda',       rotY: Math.PI,      length: 3.38, tyre: null, glassBox: [-0.40, 0.2, 0.6, 0.87, 0.17, 0.15, 0.03] },
  niva:     { file: 'niva.glb',     name: 'Lada Niva',        rotY: Math.PI / 2,  length: 3.74, tyre: null, power: 1.15 },
  lada2107: { file: 'lada2107.glb', name: 'Lada 2107',        rotY: 0,            length: 4.13, tyre: null },
  r4:       { file: 'r4.glb',       name: 'Renault 4',        rotY: Math.PI / 2,  length: 3.67, tyre: null, power: 0.85 },
  audi80:   { file: 'audi80.glb',   name: 'Audi 80',          rotY: Math.PI / 2,  length: 4.39, tyre: null, power: 1.2 },
  audi100:  { file: 'audi100.glb',  name: 'Audi 100',         rotY: Math.PI / 2,  length: 4.79, tyre: null, power: 1.3 },
  w123:     { file: 'w123.glb',     name: 'Mercedes 300D (W123)', rotY: Math.PI / 2, length: 4.73, tyre: null, power: 1.1 },
  // tractors: slow (~32 km/h), strong at low speed; never in traffic, they stand in yards at the edge of town
  imt533:   { file: 'imt533.glb',   name: 'Traktor IMT 533',  rotY: 0,            length: 3.1,  tyre: null, power: 1.3, vmax: 9, noTraffic: true },
  te20:     { file: 'te20.glb',     name: 'Traktor Ferguson TE20',  rotY: Math.PI,      length: 3.0,  tyre: null, power: 1.4, vmax: 10, noTraffic: true },
};

// ref: the hi-detail template, whose scale/offset the far LOD reuses (it shares the source model's frame)
function normalise(scene, def, ref = null) {
  const turn = new THREE.Group(); turn.rotation.y = def.rotY; turn.add(scene);
  const holder = new THREE.Group(); holder.add(turn); holder.updateMatrixWorld(true);
  if (ref) { const h = ref.children[0]; holder.scale.copy(h.scale); holder.position.copy(h.position); }
  else {
    const size = new THREE.Box3().setFromObject(holder, true).getSize(new THREE.Vector3());
    holder.scale.setScalar(def.length / size.x); holder.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(holder, true), c = b2.getCenter(new THREE.Vector3());
    holder.position.set(-c.x, -b2.min.y, -c.z);
  }
  const tmpl = new THREE.Group(); tmpl.add(holder); tmpl.updateMatrixWorld(true);
  tmpl.traverse(o => { if (o.isMesh) { o.castShadow = !ref; o.receiveShadow = false; } });
  return tmpl;
}

// Sketchfab exports flag whole bodies as alpha-blended (Zastava body, Yugo/Fiat trim): that makes them see-through
// and mis-sorted. Only real glass stays blended (and fairly opaque); everything else is cut out at alpha 0.5.
const GLASS = /glass|prozor|window|staklo/i;
function fixMaterials(tmpl) {
  const seen = new Set();
  tmpl.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (seen.has(m)) continue; seen.add(m);
      // glTF transmission makes three.js render the whole scene a second time every frame (Audi models): plain blending
      if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.6); if (!GLASS.test(m.name + ' ' + o.name)) { m.transparent = false; m.opacity = 1; } }
      if (m.clearcoat > 0) m.clearcoat = 0;
      m.forceSinglePass = true; // double-sided glass would otherwise draw twice and compile a second (back-face) shader on first sight
      if (m.transparent || m.opacity < 1) {
        if (GLASS.test(m.name + ' ' + o.name)) { m.transparent = true; m.opacity = Math.max(m.opacity, 0.7); m.depthWrite = true; if (!m.map) m.color.set('#27323a'); }
        else { m.transparent = false; m.opacity = 1; m.alphaTest = 0.5; m.depthWrite = true; }
      }
      m.needsUpdate = true;
    }
  });
}
// models shipped without window glass (you could see straight through the cabin): a tinted box fills the greenhouse
const glassMat = new THREE.MeshStandardMaterial({ color: '#1e272e', roughness: 0.08, metalness: 0.6 });
// x/y as fractions of length/height; the top edge is pulled in by rakeF (windscreen) and rakeR (rear window)
function addGlassBox(tmpl, [x0, x1, y0, y1, inset, rakeF = 0, rakeR = 0]) {
  const s = new THREE.Box3().setFromObject(tmpl, true), L = s.max.x - s.min.x, H = s.max.y, W = s.max.z - s.min.z;
  const g = new THREE.BoxGeometry((x1 - x0) * L, (y1 - y0) * H, W - 2 * inset), pa = g.attributes.position;
  for (let i = 0; i < pa.count; i++) if (pa.getY(i) > 0) pa.setX(i, pa.getX(i) - Math.sign(pa.getX(i)) * (pa.getX(i) > 0 ? rakeF : rakeR) * L);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, glassMat); m.position.set((x0 + x1) / 2 * L, (y0 + y1) / 2 * H, (s.max.z + s.min.z) / 2); tmpl.add(m);
}
// mid LOD: simplified geometry without the interior, wearing the full model's own materials (matched by name)
function midTemplate(scene, def, ref) {
  const mats = new Map(); ref.traverse(o => { if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!mats.has(m.name)) mats.set(m.name, m); });
  scene.traverse(o => {
    if (!o.isMesh) return;
    const sw = m => mats.get(m.name) || m;
    o.material = Array.isArray(o.material) ? o.material.map(sw) : sw(o.material);
  });
  const t = normalise(scene, def, ref);
  t.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return t;
}
function lowTemplate(scene, def, ref) {
  scene.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.computeVertexNormals();
    o.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });
  });
  return normalise(scene, def, ref);
}
// kerb weights (kg), factory figures, rounded: collisions push light cars around and barely move the tractors
export const MASS = { yugo: 825, z101: 830, fiat500: 500, panda: 750, niva: 1150, lada2107: 1030, r4: 720,
  audi80: 1050, audi100: 1300, w123: 1450, imt533: 1800, te20: 1150 };
export async function loadCarModels(base) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const out = {};
  await Promise.all(Object.entries(CAR_DEFS).map(async ([key, def]) => {
    const hi = await loader.loadAsync(base + 'cars/' + def.file);
    const tmpl = normalise(hi.scene, def); fixMaterials(tmpl);
    const lo = await loader.loadAsync(base + 'cars/' + def.file.replace('.glb', '_lo.glb')).catch(() => null);
    const lo2 = await loader.loadAsync(base + 'cars/' + def.file.replace('.glb', '_lo2.glb')).catch(() => null);
    const low = lo ? lowTemplate(lo.scene, def, tmpl) : null, low2 = lo2 ? lowTemplate(lo2.scene, def, tmpl) : null;
    const md = await loader.loadAsync(base + 'cars/' + def.file.replace('.glb', '_mid.glb')).catch(() => null);
    const mid = md ? midTemplate(md.scene, def, tmpl) : null;
    if (def.glassBox) for (const t of [tmpl, mid, low, low2]) if (t) addGlassBox(t, def.glassBox);
    const dims = new THREE.Box3().setFromObject(tmpl, true).getSize(new THREE.Vector3());
    out[key] = { key, name: def.name, tmpl, mid, low, low2, dims, paint: paintColour(tmpl), noTraffic: !!def.noTraffic, power: def.power || 1, vmax: def.vmax, mass: MASS[key] || 1000 };
  }));
  return out;
}

// dominant body colour: average texel of the material covering the most triangles
function paintColour(tmpl) {
  const area = new Map();
  tmpl.traverse(o => { if (o.isMesh) { const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3; area.set(o.material, (area.get(o.material) || 0) + t); } });
  const m = [...area.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const col = new THREE.Color(m?.color || '#888');
  const img = m?.map?.image;
  if (img) try {
    const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4; col.setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace).multiply(new THREE.Color(m.color));
  } catch { /* keep material colour */ }
  return col;
}

// cheap per-instance clone: geometry and materials are shared
export function cloneCar(model, lod = false, proxy = null) {
  if (lod && (model.low || proxy)) { // full model up close, simplified copies of it (~2.5k, ~0.7k triangles) further away
    const l = new THREE.LOD();
    l.addLevel((model.mid || model.tmpl).clone(true), 0); l.addLevel(model.low ? model.low.clone(true) : proxy, 40);
    if (model.low2) l.addLevel(model.low2.clone(true), 90);
    l.addLevel(new THREE.Object3D(), 300);
    l.userData = { dims: model.dims, key: model.key }; return l;
  }
  const g = model.tmpl.clone(true);
  g.userData = { dims: model.dims, key: model.key };
  return g;
}
