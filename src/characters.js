// The ten playable characters and mission passengers, built from rigged, animated
// low-poly people by Quaternius (CC0, public/people).
// The "Ultimate Modular Men" models share one skeleton, so each character is assembled from the head, body, legs and
// feet of different models, recoloured, scaled to his height and given a few extras (afro, long hair, cap, glasses)
// that hang on the head bone. Animations (idle / walk / run) come from casual2.glb.
// Figure frame as in the rest of the game: +X forward, +Y up, feet at y = 0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// parts: [model, colours by material name]; height in metres; build: widen the body (x/z scale)
export const CHARACTERS = [
  { id: 'sima', name: 'Sima', height: 2.0, build: 1.16, skin: '#c99a74',
    head: ['casual2', { Hair: '#9a6f4e', Skin_Darker: '#b88a66' }], body: ['casual2', { LightBrown: '#3b3f46' }], legs: ['casual2', { LightBlue: '#26272c' }], feet: ['casual', { White: '#2a2a2a', Purple: '#141414' }], extras: ['frown', 'buzz'] },
  { id: 'mixa', name: 'Mixa', height: 1.9, build: 1.1, skin: '#d8a982',
    head: ['beach', { Hair: '#5a3d25', Earrings: '#b8b8b8' }], body: ['casual', { Purple: '#5d6146' }], legs: ['casual2', { LightBlue: '#7d96b2' }], feet: ['casual', { White: '#ece8de', Purple: '#1b1b1d' }], extras: ['spiky'],
    // grunge, Kurt Cobain style: an oversized hoodie and wide jeans (bones widened, hands, head and feet scaled back)
    fit: { Chest: [1.14, 1, 1.14], Neck: [1 / 1.14, 1, 1 / 1.14], UpperArmL: [1.22, 1, 1.22], UpperArmR: [1.22, 1, 1.22], WristL: [0.82, 1, 0.82], WristR: [0.82, 1, 0.82],
      UpperLegL: [1.3, 1, 1.3], UpperLegR: [1.3, 1, 1.3], FootL: [0.77, 1, 0.77], FootR: [0.77, 1, 0.77] } },
  { id: 'boki', name: 'Boki', height: 1.9, build: 1.03, skin: '#d2a47e',
    head: ['adventurer', { Hair: '#1e140d' }], body: ['casual', { Purple: { plaid: ['#a3342c', '#6a1f1d', '#1d1a1c', '#d8a531', 0.6] } }], legs: ['casual2', { LightBlue: '#2b3447' }], feet: ['casual', { Purple: '#d6a21e', White: '#ece3cf' }], extras: ['palm', 'starke'] },
  { id: 'cke', name: 'Cke', height: 1.6, build: 1.14, skin: '#d6a982',
    head: ['adventurer', { Hair: '#5a3d25' }], body: ['casual', { Purple: '#7a2d3a' }], legs: ['casual2', { LightBlue: '#2d3a55' }], feet: ['casual', { Purple: '#7a2d3a' }], extras: ['verylong'] },
  { id: 'manojlo', name: 'Manojlo', height: 1.85, build: 0.98, skin: '#e2b896',
    head: ['suit', { Hair: '#0e0c0b' }], body: ['suit', { Suit: '#f1f0ea', Tie: '#dcdcd6', White: '#ffffff' }], legs: ['suit', { Suit: '#f1f0ea' }], feet: ['suit', { Black: '#efefef' }], extras: ['glasses'] },
  { id: 'martin', name: 'Martin', height: 1.75, build: 1.04, skin: '#d6a982',
    head: ['casual2', { Hair: '#2b1d14' }], body: ['casual', { Purple: '#22262e' }], legs: ['casual2', { LightBlue: '#39424f' }], feet: ['casual2', { Red_Dark: '#c8102e' }], extras: ['redcap'] },
  { id: 'sewdi', name: 'Sewdi', height: 1.9, build: 0.86, skin: '#e8c2a0',
    head: ['casual', { Hair: '#0d0b0a', Eye: '#2fae4a' }], body: ['punk', { White: '#151517', Black: '#0a0a0a' }], legs: ['punk', { LightBlue: '#1c1c22' }], feet: ['punk', {}], extras: ['longlocks', 'nose'] },
  { id: 'lav', name: 'Lav', height: 1.85, build: 1.2, skin: '#cf9f78',
    head: ['casual', { Hair: '#5a3d25' }], body: ['casual2', { LightBrown: '#4d5a3a' }], legs: ['casual2', { LightBlue: '#2b2f38' }], feet: ['casual', { Purple: '#2b2b2b' }], extras: [] },
];
// the girls: the whole "Animated Women" model, recoloured, its own hair swapped for a built one
CHARACTERS.splice(1, 0, // right after Sima, before the rest of the crew
  { id: 'dexi', name: 'Daisie', f: true, height: 1.55, build: 1.0, skin: '#efcfb8', whole: 'woman', // metal girl: messy pink bob, all black, Docs
    cols: { Shirt: '#151517', Pants: '#1d1d22', Shoes: '#121212', Socks: '#121212' }, hair: '#e2508f', extras: ['bob'] },
  { id: 'sasha', name: 'Sashka', f: true, height: 1.68, build: 1.0, skin: '#e4b996', whole: 'woman', // hippie: long shaggy dark hair with bleached streaks
    cols: { Shirt: '#c98a3a', Pants: '#7a95b8', Shoes: '#6b4a2b', Socks: '#e4b996' }, hair: '#2b1d15', streak: '#efe4cc', extras: ['shaggy'] },
);
CHARACTERS.push(...CHARACTERS.splice(CHARACTERS.findIndex(c => c.id === 'boki'), 1)); // Boki goes last in the list
export const charById = id => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];

const FILES = ['punk', 'beach', 'adventurer', 'casual', 'casual2', 'suit', 'man', 'man2', 'woman', 'woman_dress'];
let LIB = null;
export async function loadPeople(base) {
  if (LIB) return LIB;
  const L = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const out = {};
  await Promise.all(FILES.map(async f => { out[f] = await L.loadAsync(base + 'people/' + f + '.glb'); }));
  return (LIB = out);
}

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
const PART_RE = { head: /_Head/, body: /_Body/, legs: /_Legs/, feet: /_Feet/ };
const clipOf = (g, re) => g.animations.find(a => re.test(a.name));

// flannel check painted from the model-space position (the models have no UVs), so it moves with the body:
// [base, darker band, dark crossing] like a red lumberjack shirt
function plaid(mat, [a, b, k, ln = '#b39e80', lk = 0.25]) {
  mat.color.set('#ffffff');
  mat.onBeforeCompile = sh => {
    sh.uniforms.pA = { value: new THREE.Color(a) }; sh.uniforms.pB = { value: new THREE.Color(b) }; sh.uniforms.pK = { value: new THREE.Color(k) }; sh.uniforms.pL = { value: new THREE.Color(ln) }; sh.uniforms.pLk = { value: lk };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlaid;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlaid = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlaid; uniform vec3 pA, pB, pK, pL; uniform float pLk;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `float s = 0.07; // band spacing, model units
        float bx = step(0.5, fract(vPlaid.x / s)), by = step(0.5, fract(vPlaid.z / s)); // the models are Z-up in bind space
        float line = step(0.94, fract(vPlaid.z / s * 0.5 + 0.25)) + step(0.94, fract(vPlaid.x / s * 0.5 + 0.25));
        vec3 pc = bx * by > 0.5 ? pK : (bx + by > 0.5 ? pB : pA); pc = mix(pc, pL, clamp(line, 0.0, 1.0) * pLk);
        vec4 diffuseColor = vec4( diffuse * pc, opacity );`);
  };
  mat.customProgramCacheKey = () => 'plaid' + a + b + k + ln + lk;
}
// recolour a skinned mesh's materials (cloned per figure) by material name; skin everywhere
function paint(mesh, cols, skin) {
  const one = m => { const c = m.clone(); const want = c.name === 'Skin' ? skin : cols[c.name];
    if (want?.plaid) plaid(c, want.plaid); else if (want) c.color.set(want);
    c.flatShading = true; c.roughness = 0.85; c.metalness = 0; return c; };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  mesh.castShadow = true; mesh.frustumCulled = false;
}

// shared animated-figure wrapper: anim(dt, state, rate) with state 'idle' | 'walk' | 'run'
function wrap(root, inner, clips, def) {
  const mixer = new THREE.AnimationMixer(inner), acts = {};
  for (const k in clips) if (clips[k]) acts[k] = mixer.clipAction(clips[k]);
  let cur = null;
  const fig = {
    mesh: root, def, mixer, acts,
    anim(dt, state = 'idle', rate = 1) {
      const a = acts[state] || acts.walk || acts.idle;
      if (a !== cur) { if (cur) cur.fadeOut(0.2); a.reset().fadeIn(0.2).play(); cur = a; }
      a.timeScale = rate; mixer.update(dt);
    },
  };
  fig.anim(0, 'idle');
  return fig;
}

// head-bone extras: built in the figure's rest pose (model space: +Z forward, +Y up, metres), then re-parented to
// the head bone so they turn and bob with it
function headExtras(def, headBox) {
  const c = headBox.getCenter(new THREE.Vector3()), s = headBox.getSize(new THREE.Vector3());
  const top = headBox.max.y, front = headBox.max.z, back = headBox.min.z, r = Math.max(s.x, s.z) / 2;
  const hair = std(def.head?.[1].Hair || def.hair || '#222'), out = [];
  const add = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; out.push(o); return o; };
  const ex = new Set(def.extras);
  if (ex.has('afro')) add(new THREE.IcosahedronGeometry(r * 1.3, 2), hair, c.x, top - r * 0.12, c.z - r * 0.42).scale.set(1.05, 0.85, 0.95);
  if (ex.has('long')) {
    const len = 0.42; // to the shoulders
    add(new THREE.BoxGeometry(s.x * 0.86, len, 0.05), hair, c.x, top - 0.07 - len / 2, back + 0.02).rotation.x = -0.06;
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.26, s.z * 0.45), hair, c.x + sx * (s.x * 0.43), top - 0.05 - 0.13, c.z - s.z * 0.22);
    add(new THREE.SphereGeometry(r * 1.06, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), hair, c.x, top - r * 0.85, c.z - 0.01);
  }
  // a lock of hair: flat, tapering to a point, in two pieces so it can bend outwards halfway down.
  // Hangs from (x, y, z); yaw turns its flat face, out leans the top piece away from the head, bend adds to the lower piece.
  const lock = (m, x, y, z, len, wid, yaw, out = 0, bend = 0.15, thick = 0.32, tip = 0.08) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(0, yaw, 0); out_.push(g);
    const a = new THREE.Mesh(new THREE.CylinderGeometry(wid, wid * 0.75, len * 0.55, 6, 1).translate(0, -len * 0.275, 0).scale(1, 1, thick), m);
    a.rotation.x = -out; a.castShadow = true; g.add(a);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(wid * 0.75, wid * tip, len * 0.5, 6, 1).translate(0, -len * 0.25, 0).scale(1, 1, thick), m);
    b.position.y = -len * 0.53; b.rotation.x = -bend; b.castShadow = true; a.add(b);
    return g;
  };
  const out_ = out;
  let seed = 11; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // a point on the scalp: angle around the head (0 = front, PI = back), height 0 (top) .. 1 (ear level)
  const scalp = (ang, h, k = 1) => [c.x + Math.sin(ang) * r * k * (0.55 + 0.5 * h), top - h * s.y * 0.42, c.z - r * 0.06 + Math.cos(ang) * r * k * (0.55 + 0.5 * h)];

  // hair in locks around the head, middle parting: short at the back, longer towards the front at the sides.
  // Daisie: a messy pink A-line bob ("paž"). Sasha: the same cut grown long and shaggier, dark with bleached streaks.
  const locksHair = ({ back, front, layers, out, mess, streak }) => {
    const h = std(def.hair, { flatShading: true }), w = streak && std(streak, { flatShading: true }), u = s.y;
    add(new THREE.SphereGeometry(r * 1.06, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.5), h, c.x, top - u * 0.3, c.z - r * 0.1).scale.set(1.06 + mess * 0.08, 0.66 + mess * 0.08, 1.06 + mess * 0.08); // volume on top
    add(new THREE.SphereGeometry(r * 1.0, 14, 9), h, c.x, c.y + s.y * 0.06, c.z - r * 0.2).scale.set(1.04, 1.0, 1.0); // fills the back of the head under the locks
    const lenAt = ang => { const f = Math.min(1, Math.abs(Math.abs(ang) - Math.PI) / (Math.PI - 0.95)); return u * (back + (front - back) * f * f); };
    const outer = [];
    for (let layer = 0; layer < layers; layer++) for (let i = 0; i < 22; i++) { // layers all around (not over the face), messy ends
      const ang = (i % 2 ? 1 : -1) * (0.95 + (Math.floor(i / 2) / 10) * (Math.PI - 0.95)) + (R() - 0.5) * 0.12;
      const [x, y, z] = scalp(ang, 0.12 + layer * 0.2, 1.0 + layer * 0.06), len = lenAt(ang) * (1 - layer * 0.08) * (0.88 + R() * 0.24);
      const o = out + layer * 0.04 + R() * 0.12 * (1 + mess), bend = (R() - 0.4) * 0.6 * (1 + mess), yaw = ang + (R() - 0.5) * 0.5 * (1 + mess);
      lock(h, x, y, z, len, r * (0.3 + R() * 0.1), yaw, o, bend, 0.34, 0.35);
      if (layer === layers - 1) outer.push([x, y, z, len, yaw, o, bend]);
    }
    for (const sd of [-1, 1]) for (let k = 0; k < 2; k++) { // a few messy locks over the forehead, from the parting
      const ang = sd * (0.25 + k * 0.25), [x, y, z] = scalp(ang, 0.05, 1.05);
      lock(h, x, y + u * 0.06, z, u * (0.5 + R() * 0.15), r * 0.26, ang + sd * 0.9, 0.5, 0.2, 0.34, 0.35);
    }
    if (w) outer.forEach(([x, y, z, len, yaw, o, bend], k) => { if (k % 3 === 2) return; // bleached streaks: thin light lines down the outer locks
      lock(w, x + Math.sin(yaw) * r * 0.05, y, z + Math.cos(yaw) * r * 0.05, len * 0.96, r * 0.07, yaw, o + 0.03, bend, 0.6, 0.6); });
  };
  // Cke: straight hair down to the backside, hanging clear of the back and shoulders, in soft locks
  // Sewdi: the same soft locks, to below the shoulders
  if (ex.has('verylong') || ex.has('longlocks')) {
    const full = ex.has('verylong') ? 1.0 : 0.5;
    add(new THREE.SphereGeometry(r * 1.06, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), hair, c.x, top - r * 0.85, c.z - 0.01);
    for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 20; i++) {
      const ang = Math.PI + (i / 19 - 0.5) * (2.5 - layer * 0.4), side = Math.abs(Math.sin(ang));
      const [x, y, z] = scalp(ang, 0.35 + layer * 0.15, 1.02 + layer * 0.05);
      const len = full * (1 - side * 0.25) * (0.93 + R() * 0.1) * (layer ? 0.96 : 1);
      lock(hair, x, y, z, len, r * 0.34, ang, 0.24 - side * 0.08, -0.16, 0.42, 0.55); // out over the shoulder blades, then down
    }
  }
  // Boki: Bob Marley dreadlocks: thick round dreads from all over the scalp, hanging past the shoulders with volume
  if (ex.has('palm')) {
    const u = s.y, d = std(def.head[1].Hair || '#1e140d', { flatShading: true });
    add(new THREE.SphereGeometry(r * 1.12, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), d, c.x, top - u * 0.4, c.z - r * 0.08).scale.set(1.06, 0.95, 1.06); // roots: a full crown
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 18; i++) { // three rings of dreads, top to temples, the face left free
      const ang = (i % 2 ? 1 : -1) * (0.75 + (Math.floor(i / 2) / 8) * (Math.PI - 0.75)) + (R() - 0.5) * 0.15;
      const [x, y, z] = scalp(ang, 0.08 + layer * 0.22, 1.04 + layer * 0.04);
      const front = Math.max(0, Math.cos(ang)), len = (0.21 + R() * 0.06) * (1 - front * 0.2); // model units: never past the shoulders
      lock(d, x, y + u * 0.05, z, len, r * 0.12, ang + (R() - 0.5) * 0.3, 0.2 + layer * 0.05 + R() * 0.08, -0.15 + R() * 0.12, 1, 0.75);
    }
  }
  if (ex.has('bob')) locksHair({ back: 0.75, front: 1.45, layers: 2, out: 0.08, mess: 0 });
  if (ex.has('shaggy')) locksHair({ back: 1.7, front: 2.1, layers: 3, out: 0.12, mess: 0.35, streak: def.streak });
  if (ex.has('bigbeard')) add(new THREE.SphereGeometry(r * 0.55, 8, 6), hair, c.x, headBox.min.y + 0.0, front - r * 0.45).scale.set(1.0, 1.5, 0.75);
  if (ex.has('redcap')) {
    const red = std('#c8102e');
    // a dome fitted to the skull (its own size on each axis) and a visor over the forehead
    const base = top - s.y * 0.42;
    add(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red, c.x, base, c.z + s.z * 0.11).scale.set(s.x * 0.53, s.y * 0.47, s.z * 0.46);
    add(new THREE.BoxGeometry(s.x * 0.62, s.y * 0.03, s.z * 0.38), red, c.x, base + s.y * 0.02, c.z + s.z * 0.5).rotation.x = 0.15;
  }
  if (ex.has('glasses')) { // round "Harry Potter" frames
    const m = std('#111', { metalness: 0.7, roughness: 0.3 }), ey = c.y + s.y * 0.06, ez = front + 0.004, ring = r * 0.3;
    for (const sx of [-1, 1]) add(new THREE.TorusGeometry(ring, 0.006, 6, 18), m, c.x + sx * r * 0.42, ey, ez);
    add(new THREE.BoxGeometry(r * 0.25, 0.008, 0.008), m, c.x, ey, ez);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.008, 0.008, r * 1.1), m, c.x + sx * (r * 0.42 + ring), ey, ez - r * 0.55);
  }
  if (ex.has('nose')) add(new THREE.ConeGeometry(0.025, 0.08, 5).rotateX(Math.PI / 2), std(def.skin, { flatShading: true }), c.x, c.y + s.y * 0.0, front + 0.02);
  if (ex.has('frown')) { const m = std('#1a1410'); for (const sx of [-1, 1]) add(new THREE.BoxGeometry(r * 0.42, 0.014, 0.012), m, c.x + sx * r * 0.36, c.y + s.y * 0.16, front - 0.005).rotation.z = sx * -0.35; }
  return out;
}

const _m = new THREE.Matrix4(), _v = new THREE.Vector3();
// a playable character, assembled from parts of several models on one skeleton
export function buildFigure(def) {
  if (!LIB) throw new Error('loadPeople() first');
  if (def.whole) return buildWhole(def);
  const baseG = LIB.casual2;
  const inner = skClone(baseG.scene);
  const bones = {}; inner.traverse(o => { if (o.isBone) bones[o.name] = o; });
  // drop the base model's own meshes, keep the armature
  const own = []; inner.traverse(o => { if (o.isSkinnedMesh) own.push(o); });
  for (const o of own) o.parent.remove(o);
  inner.updateMatrixWorld(true);
  let headBox = null;
  for (const part of ['head', 'body', 'legs', 'feet']) {
    const [model, cols] = def[part];
    const src = skClone(LIB[model].scene); src.updateMatrixWorld(true);
    const meshes = []; src.traverse(o => { if (o.isSkinnedMesh && PART_RE[part].test(o.name)) meshes.push(o); });
    for (const m of meshes) {
      // same parent transform as in the source file, bound to the base skeleton by bone name
      const parentName = m.parent.name; let parent = inner.getObjectByName(parentName) || inner;
      const sk = new THREE.Skeleton(m.skeleton.bones.map(b => bones[b.name] || b), m.skeleton.boneInverses);
      parent.add(m); m.bind(sk, m.bindMatrix);
      paint(m, cols, def.skin);
    }
  }
  if (def.extras.includes('redcap')) inner.traverse(o => { if (o.isSkinnedMesh && PART_RE.head.test(o.name) && o.material.name === 'Hair') o.visible = false; });
  if (def.extras.includes('buzz') || def.extras.includes('spiky')) cropHair(inner, def.extras.includes('spiky'));
  inner.updateMatrixWorld(true);
  // head size in the rest pose (skinned positions), in the figure's model space
  inner.traverse(o => { if (o.isSkinnedMesh && PART_RE.head.test(o.name)) { o.computeBoundingBox(); const b = o.boundingBox.clone().applyMatrix4(o.matrixWorld); headBox = headBox ? headBox.union(b) : b; } });
  const head = bones.Head || Object.values(bones).find(b => /head/i.test(b.name));
  if (def.extras.includes('docs')) docMartens(inner, bones);
  if (def.extras.includes('starke')) docMartens(inner, bones, { shaft: '#d6a21e', h: 0.27, r: 0.115, noSole: true, seg: 14, band: '#ece3cf' });
  for (const n in def.fit || {}) bones[n]?.scale.set(...def.fit[n]); // baggy clothes: the clips only rotate bones, so this stays
  if (head && headBox) for (const o of headExtras(def, headBox)) { o.updateMatrix(); o.matrix.premultiply(_m.copy(head.matrixWorld).invert()); o.matrix.decompose(o.position, o.quaternion, o.scale); head.add(o); }
  return finish(inner, def, def.height, def.build || 1, { idle: clipOf(baseG, /\|Idle$/), walk: clipOf(baseG, /\|Walk$/), run: clipOf(baseG, /\|Run$/) });
}
// Doc Martens: a boot shaft up the shin (on the lower-leg bone) and a thick sole under the shoe (on the foot bone);
// with other options the same makes high-top All Stars ("starke"): a canvas collar up to the ankle, the shoe's own sole
function docMartens(inner, bones, o = {}) {
  const m = std(o.shaft || '#141414', { flatShading: !o.seg }), sole = std(o.sole || '#2a2622', { flatShading: true }), P = o => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const feet = []; inner.traverse(o => { if (o.isSkinnedMesh && PART_RE.feet.test(o.name)) feet.push(o); });
  const attach = (o, bone) => { o.updateMatrix(); o.matrix.premultiply(_m.copy(bone.matrixWorld).invert()); o.matrix.decompose(o.position, o.quaternion, o.scale); o.castShadow = true; bone.add(o); };
  for (const sd of ['L', 'R']) {
    const F = bones['Foot' + sd], LL = bones['LowerLeg' + sd]; if (!F || !LL) continue;
    const pf = P(F), pl = P(LL), shin = pl.distanceTo(pf), h = shin * (o.h || 0.42), r = o.r || 0.15;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shin * r, shin * (r + 0.01), h, o.seg || 8), m);
    shaft.position.set(pf.x, pf.y + h / 2 - shin * 0.05, pf.z); attach(shaft, LL);
    if (o.band) { const b = new THREE.Mesh(new THREE.CylinderGeometry(shin * (r + 0.018), shin * (r + 0.02), shin * 0.045, o.seg || 8), std(o.band)); b.position.set(pf.x, pf.y - shin * 0.05 + shin * 0.022, pf.z); attach(b, LL); }
    if (o.noSole) continue; // the sneaker model has its own white rubber sole
    // sole: under the shoe vertices nearest this foot, a bit bigger than the shoe
    const other = P(bones['Foot' + (sd === 'L' ? 'R' : 'L')]), fb = new THREE.Box3(), v = new THREE.Vector3();
    for (const f of feet) { f.skeleton.update(); const n = f.geometry.attributes.position.count; for (let i = 0; i < n; i++) { f.getVertexPosition(i, v).applyMatrix4(f.matrixWorld); if (v.distanceTo(pf) < v.distanceTo(other)) fb.expandByPoint(v); } } // skinned, rest pose
    if (fb.isEmpty()) continue;
    const t = shin * (o.t || 0.07), so = new THREE.Mesh(new THREE.BoxGeometry((fb.max.x - fb.min.x) * 1.12, t, (fb.max.z - fb.min.z) * 1.08), sole);
    so.position.set((fb.min.x + fb.max.x) / 2, fb.min.y - t * 0.3, (fb.min.z + fb.max.z) / 2); attach(so, F);
  }
}
// short hair from the model's own hair: every hair vertex is pulled in onto the skull (found along the same direction
// among the head's skin vertices), so the hairline stays where the model has it.
//   buzz (Sima): flat on the skull, the skull "painted" where the hair grows
//   spiky (Mixa): a few centimetres of hair standing up all over, the fringe over the forehead cut off
function cropHair(inner, spiky) {
  const hairs = [], skins = [];
  inner.traverse(o => { if (o.isSkinnedMesh && PART_RE.head.test(o.name)) { if (o.material.name === 'Hair') hairs.push(o); if (o.material.name === 'Skin') skins.push(o); } });
  if (!hairs.length || !skins.length) return;
  const hb = new THREE.Box3(); for (const h of hairs) hb.union(new THREE.Box3().setFromBufferAttribute(h.geometry.attributes.position));
  const ctr = hb.getCenter(new THREE.Vector3()); ctr.y = hb.min.y + (hb.max.y - hb.min.y) * 0.35;
  // skull: skin vertices up in the hair's height range, as directions + distances from the centre
  const dirs = [], dist = [], v = new THREE.Vector3();
  for (const sk of skins) { const sp = sk.geometry.attributes.position;
    for (let i = 0; i < sp.count; i++) { v.fromBufferAttribute(sp, i); if (v.y < hb.min.y - (hb.max.y - hb.min.y) * 0.15) continue; const d = v.sub(ctr); const l = d.length(); dirs.push(d.divideScalar(l).clone()); dist.push(l); } }
  // the skull is about round: never further out than its usual radius (a ponytail would otherwise follow the neck and shoulders)
  const up = dist.filter((d, k) => dirs[k].y > 0.3).sort((a, b) => a - b), Rmax = (up[Math.floor(up.length / 2)] || Infinity) * 1.12;
  const size = hb.getSize(new THREE.Vector3()), thick = spiky ? Math.max(size.x, size.z) * 0.07 : Math.max(size.x, size.z) * 0.012;
  for (const hair of hairs) {
    const hg = hair.geometry.clone(), hp = hg.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      v.fromBufferAttribute(hp, i).sub(ctr); const l = v.length(); if (!l) continue; v.divideScalar(l);
      let best = -2, R = l; for (let k = 0; k < dirs.length; k++) { const dt = dirs[k].dot(v); if (dt > best) { best = dt; R = dist[k]; } }
      R = Math.min(R, Rmax);
      let target = R + thick * (spiky ? 0.6 + 0.8 * ((i * 7919) % 13) / 12 : 1); // spiky: uneven lengths
      if (spiky && v.z > 0.55 && v.y < 0.35) target = R + thick * 0.3; // no fringe over the forehead
      v.multiplyScalar(spiky ? Math.min(l, target) : target).add(ctr); hp.setXYZ(i, v.x, v.y, v.z); // buzz: just over the skin everywhere
    }
    hg.computeVertexNormals(); hair.geometry = hg;
  }
}
// a character from one whole model (the girls): recolour, hide its hair, put the built hair on the head bone
function buildWhole(def) {
  const g = LIB[def.whole], inner = skClone(g.scene);
  // keep the model's hair base (the scalp), in the hair colour; hide its own hairdo
  inner.traverse(o => { if (o.isSkinnedMesh) { paint(o, { ...def.cols, HairBase: def.hair }, def.skin); if (o.material.name === 'Hair') o.visible = false; } });
  inner.updateMatrixWorld(true);
  // head box: the skin vertices around the head bone, in the rest pose
  const bones = {}; inner.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const head = bones.Head, hp = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
  let skinMesh = null; inner.traverse(o => { if (o.isSkinnedMesh && o.material.name === 'Skin') skinMesh = o; });
  const all = new THREE.Box3().setFromObject(inner), H = all.max.y - all.min.y, headBox = new THREE.Box3();
  const pos = skinMesh.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { skinMesh.getVertexPosition(i, v); v.applyMatrix4(skinMesh.matrixWorld); if (v.y > hp.y - H * 0.01) headBox.expandByPoint(v); }
  for (const o of headExtras(def, headBox)) { o.updateMatrix(); o.matrix.premultiply(_m.copy(head.matrixWorld).invert()); o.matrix.decompose(o.position, o.quaternion, o.scale); head.add(o); }
  // the model's arms reach to the knees: shorter and slimmer (the clips only rotate these bones, so the scale stays)
  for (const n of ['UpperArmL', 'UpperArmR']) bones[n]?.scale.set(0.8, 0.84, 0.8);
  return finish(inner, def, def.height, def.build || 1, { idle: clipOf(g, /_Idle$/), walk: clipOf(g, /_Walk$/) });
}
// scale to height, turn +Z forward into +X forward
function finish(inner, def, height, build, clips) {
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3(); inner.traverse(o => { if (o.isSkinnedMesh) { o.computeBoundingBox(); box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  const h = box.max.y - box.min.y;
  const holder = new THREE.Group(); holder.add(inner); inner.rotation.y = Math.PI / 2; inner.position.y = -box.min.y;
  const k = height / (h || 1.8); holder.scale.set(k * build, k, k * build);
  const root = new THREE.Group(); root.add(holder);
  return wrap(root, inner, clips, def);
}

// passengers: grannies (woman in a dress, grey hair), grandpas, drunks, the girl from the kafana
export function buildPassenger(kind, R = Math.random) {
  const pick = a => a[Math.floor(R() * a.length)];
  const model = kind === 'baba' ? 'woman_dress' : kind === 'girl' ? 'woman' : kind === 'deda' ? 'man' : 'man2'; // the vampire too: man2 in black and blood red, deathly pale
  const cols = kind === 'baba' ? { Dress: pick(['#2d2d35', '#3a2b2b', '#2b3a2b', '#4a3a55']), Hair: '#c9c5be' }
    : kind === 'deda' ? { Shirt: pick(['#6b5d4a', '#4a5a6b', '#5a5a5a']), Hair: '#b5b0a8', Pants: '#3e3e3e' }
    : kind === 'girl' ? { Shirt: pick(['#c2185b', '#1a1a1a', '#8e44ad', '#e5c33a']), Pants: '#1b1b1f', Hair: pick(['#1a1512', '#b89a6a', '#5a3d25']), HairBase: '#1a1512' }
    : kind === 'vampire' ? { Shirt: '#0b0b0d', Shirt2: '#6d0011', Pants: '#0b0b0d', Hair: '#050505', Hair2: '#050505' }
    : { Shirt: pick(['#ecf0f1', '#7f8c8d', '#b9473a']), Shirt2: '#555', Pants: pick(['#22313f', '#3e3e3e']), Hair: '#3b2a1e', Hair2: '#3b2a1e' };
  const g = LIB[model], inner = skClone(g.scene);
  inner.traverse(o => { if (o.isSkinnedMesh) paint(o, cols, kind === 'drunk' ? '#e0a083' : kind === 'vampire' ? '#d8d6e2' : '#e2b896'); });
  const h = kind === 'baba' ? 1.58 : kind === 'girl' ? 1.68 : kind === 'deda' ? 1.7 : kind === 'vampire' ? 1.92 : 1.8;
  return finish(inner, { kind }, h, 1, { idle: clipOf(g, /_Idle$/), walk: clipOf(g, /_Walk$/) });
}
