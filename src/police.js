// Wanted level and police: knocking over pedestrians raises 1–3 stars, blue Zastava 101 patrol cars spawn out of
// sight on the road graph, path-find towards the player (A* over the OSM road graph, re-planned every second), and
// ram / box the player in once they have line of sight. Stopping next to one (or walking up to one) gets you busted.
// Self-contained: main.js only constructs it, feeds it the player each physics step and calls render() per frame.
//
// API
//   police.addHit()            a pedestrian was knocked over (main.js wires people.onHit to this)
//   police.stars               current wanted level 0..3 (read only; use setStars to change it)
//   police.setStars(n)         debug / scripting: force the wanted level (0 sends the police away)
//   police.onBusted(fn)        fn(ev) when the player is arrested; ev = { stars, x, z, preventDefault() }.
//                              Unless a handler calls ev.preventDefault(), the default runs: big "BUSTED" text for
//                              3 s, stars cleared, police cars drive off. Returns an unsubscribe function.
//   police.onStars(fn)         fn(stars, prev) whenever the wanted level changes
//   police.clear()             stars to 0, police drive off (no busted text)
//   police.obstacles           active police cars as {x, z} (traffic slows down for them)
//   police.minimapDots()       [{x, z, col}] blinking blue / red, for the minimap
import * as THREE from 'three';
import { dressModel } from './car.js';
import { t, onLangChange } from './i18n.js';

export const POLICE_TUNE = {
  quickWindow: 10, quickBonus: 0.5, // a hit within 10 s of the previous one counts 1.5
  starHeat: [0, 1, 2.8, 6],         // heat needed for 1/2/3 stars: 1 hit, ~3 hits, ~6 hits (~5 in quick succession)
  dropAfter: [0, 20, 30, 40],       // s without hits and no police within calmDist before losing one star
  calmDist: 60,
  carsFor: [0, 1, 2, 3],            // police cars per star level
  vmax: [14, 15, 18, 21],           // m/s top speed by star level (traffic cruises at 8–13)
  spawnMin: 120, spawnMax: 250,     // spawn distance from the player (m), preferably behind the camera
  despawn: 170,                     // leaving cars vanish this far away (or 110 m when out of view)
  direct: 25,                       // within this distance and with line of sight: steer straight at the player
  repath: 1,                        // s between A* re-plans
  stuck: 8,                         // s nearly stationary (and not boxing the player in) before respawning
  bustCar: { dist: 5, speed: 2, time: 2 }, // police centre within 5 m while the player's car is < 2 m/s for 2 s
  bustFoot: { dist: 3.2, time: 0.3 },
  bustedShow: 3,
};
const T = POLICE_TUNE;
const _e = new THREE.Euler(), _q = new THREE.Quaternion();
const angDiff = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ---------- the look: blue body, POLICIJA on both doors, light bar ----------
const BODY = /karoser|body|paint|carpaint|shell/i, NOT_BODY = /glass|prozor|window|staklo|tyre|tire|wheel|gume|unutr|interior|chrome/i;
let decalTex = null;
function policijaTexture() {
  if (decalTex) return decalTex;
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.font = '900 78px "Trebuchet MS", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(10,20,60,0.55)'; g.strokeText('POLICIJA', 256, 52);
  g.fillStyle = '#ffffff'; g.fillText('POLICIJA', 256, 52);
  decalTex = new THREE.CanvasTexture(c); decalTex.colorSpace = THREE.SRGBColorSpace; decalTex.anisotropy = 4;
  return decalTex;
}
// surface points of the model found by ray-casting (cached on the model, like car.js lampSpots)
function policeSpots(model) {
  if (model.policeSpots) return model.policeSpots;
  const d = model.dims, ray = new THREE.Raycaster(), meshes = [];
  model.tmpl.updateMatrixWorld(true); model.tmpl.traverse(o => { if (o.isMesh) meshes.push(o); });
  const hit = (o, dir) => { ray.set(o, dir); return ray.intersectObjects(meshes, false)[0] || null; };
  // door side: horizontal rays at ~40 % height, a little behind the middle
  const sides = [];
  for (const sz of [1, -1]) {
    let z = sz * (d.z / 2 - 0.05);
    for (const fy of [0.4, 0.45, 0.35]) { const h = hit(new THREE.Vector3(-0.1, d.y * fy, sz * (d.z / 2 + 1)), new THREE.Vector3(0, 0, -sz)); if (h) { z = h.point.z; break; } }
    sides.push({ sz, z, y: d.y * 0.4 });
  }
  // roof: highest of a few downward rays along the centre line
  let roof = { x: -0.15, y: d.y };
  let best = -1;
  for (const fx of [0, -0.05, -0.1, -0.15, 0.05]) { const h = hit(new THREE.Vector3(fx * d.x, d.y + 1, 0), new THREE.Vector3(0, -1, 0)); if (h && h.point.y > best) { best = h.point.y; roof = { x: fx * d.x, y: h.point.y }; } }
  return (model.policeSpots = { sides, roof });
}

// shared body paint: each body material cloned once and tinted a deep police blue (the texture keeps its details)
const paintCache = new WeakMap();
function policePaint(m) {
  if (!paintCache.has(m)) {
    const p = m.clone(); p.name = m.name + '_policija';
    p.color = new THREE.Color(m.map ? '#3d63d6' : '#1d3f9e'); // z101 body texture is already a light blue; darken it
    if ('metalness' in p) { p.metalness = Math.max(p.metalness ?? 0, 0.25); p.roughness = Math.min(p.roughness ?? 1, 0.45); }
    paintCache.set(m, p);
  }
  return paintCache.get(m);
}
function bodyMaterials(model) {
  const area = new Map();
  model.tmpl.traverse(o => { if (!o.isMesh) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) area.set(m, (area.get(m) || 0) + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count)); });
  const named = [...area.keys()].filter(m => BODY.test(m.name) && !NOT_BODY.test(m.name));
  if (named.length) return new Set(named);
  // fallback: the largest material that is not glass / tyres / interior
  const cand = [...area.entries()].filter(([m]) => !NOT_BODY.test(m.name) && !m.transparent).sort((a, b) => b[1] - a[1]);
  return new Set(cand.length ? [cand[0][0]] : []);
}

const BAR_BASE = new THREE.BoxGeometry(0.34, 0.07, 1.05), LENS = new THREE.BoxGeometry(0.26, 0.13, 0.44);
const barBaseMat = new THREE.MeshStandardMaterial({ color: '#d8dce4', roughness: 0.4, metalness: 0.3 });
function makePoliceMesh(model) {
  const g = dressModel(model, 0.75, false), c = g.children[0];
  const body = bodyMaterials(model);
  c.traverse(o => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) o.material = o.material.map(m => body.has(m) ? policePaint(m) : m);
    else if (body.has(o.material)) o.material = policePaint(o.material);
  });
  const S = policeSpots(model), tex = policijaTexture();
  const decalMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.35, transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -4 });
  const len = Math.min(1.7, model.dims.x * 0.44);
  for (const s of S.sides) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, len * 96 / 512), decalMat);
    p.position.set(-0.1, s.y, s.z + s.sz * 0.03); if (s.sz < 0) p.rotation.y = Math.PI; // readable left-to-right from either side
    c.add(p);
  }
  // light bar: blue lens on the left (driver) side, red on the right
  const bar = new THREE.Group(); bar.position.set(S.roof.x, S.roof.y + 0.03, 0);
  const base = new THREE.Mesh(BAR_BASE, barBaseMat); bar.add(base);
  const blue = new THREE.MeshStandardMaterial({ color: '#1a3cff', emissive: '#2050ff', emissiveIntensity: 0.3, roughness: 0.2 });
  const red = new THREE.MeshStandardMaterial({ color: '#ff1a1a', emissive: '#ff2020', emissiveIntensity: 0.3, roughness: 0.2 });
  const lb = new THREE.Mesh(LENS, blue); lb.position.set(0, 0.09, -0.26); bar.add(lb);
  const lr = new THREE.Mesh(LENS, red); lr.position.set(0, 0.09, 0.26); bar.add(lr);
  c.add(bar);
  g.userData.blueMat = blue; g.userData.redMat = red;
  return g;
}

// ---------- path finding on the road graph ----------
class Heap { // min-heap of [f, node]
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(f, n) { const a = this.a; a.push([f, n]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top[1];
  }
}

export class Police {
  constructor({ RAPIER, world, scene, graph, H, model, camera, traffic = null, wantedEl = null, bustedEl = null, count = 3 }) {
    this.RAPIER = RAPIER; this.world = world; this.scene = scene; this.graph = graph; this.H = H; this.camera = camera; this.traffic = traffic;
    this.wantedEl = wantedEl; this.bustedEl = bustedEl;
    this.nodes = graph.list.filter(n => n.adj.size > 0);
    this.stars = 0; this.heat = 0; this.lastHit = -1e9; this.calmT = 0; this.time = 0; this.hits = 0;
    this.bustT = 0; this.bustedT = 0; this._busted = []; this._starFns = []; this._shownStars = -1;
    this.player = { x: 0, z: 0, vx: 0, vz: 0 };
    this.cars = [];
    const dims = model.dims;
    for (let i = 0; i < count; i++) {
      const mesh = makePoliceMesh(model); mesh.visible = false; scene.add(mesh);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -200 - i * 10, 0));
      world.createCollider(RAPIER.ColliderDesc.cuboid(dims.x / 2 - 0.05, 0.55, dims.z / 2 - 0.06).setTranslation(0, 0.1, 0), body);
      body.setEnabled(false);
      this.cars.push({ idx: i, mesh, body, active: false, mode: 'off', x: 0, z: 0, y: 0, heading: 0, speed: 0, path: [], pi: 0, repathT: 0, stuckT: 0, losT: 0, los: false, dodge: 0 });
    }
    // one shared flashing point light that follows the nearest police car at night
    this.light = new THREE.PointLight('#3050ff', 0, 30, 1.8); scene.add(this.light);
    this.siren = null;
    const arm = () => { this._initSiren(); removeEventListener('pointerdown', arm); removeEventListener('keydown', arm); };
    addEventListener('pointerdown', arm); addEventListener('keydown', arm);
    onLangChange(() => { if (this.bustedEl) this.bustedEl.textContent = t('police.busted'); });
  }

  // ---------- public API ----------
  onBusted(fn) { this._busted.push(fn); return () => { const i = this._busted.indexOf(fn); if (i >= 0) this._busted.splice(i, 1); }; }
  onStars(fn) { this._starFns.push(fn); return () => { const i = this._starFns.indexOf(fn); if (i >= 0) this._starFns.splice(i, 1); }; }
  get obstacles() { return this.cars.filter(c => c.active); }
  addHit() {
    this.hits++;
    this.heat += 1 + (this.time - this.lastHit < T.quickWindow ? T.quickBonus : 0);
    this.lastHit = this.time; this.calmT = 0;
    let s = 0; for (let k = 1; k <= 3; k++) if (this.heat >= T.starHeat[k]) s = k;
    if (s > this.stars) this._setStars(s);
  }
  setStars(n) { n = Math.max(0, Math.min(3, Math.round(n))); this.heat = T.starHeat[n]; this.calmT = 0; if (n > 0) this.lastHit = this.time; this._setStars(n); return n; }
  clear() { this.heat = 0; this.calmT = 0; this.bustT = 0; this._setStars(0); }
  minimapDots() {
    const blink = (this.time * 3 | 0) % 2;
    return this.cars.filter(c => c.active).map(c => ({ x: c.x, z: c.z, col: (blink + c.idx) % 2 ? '#2f6bff' : '#ff3030' }));
  }

  _setStars(n) {
    const prev = this.stars; if (n === prev) return;
    this.stars = n; this.calmT = 0;
    if (n > prev && this.wantedEl) { this.wantedEl.classList.remove('flash'); void this.wantedEl.offsetWidth; this.wantedEl.classList.add('flash'); }
    for (const f of this._starFns) f(n, prev);
  }

  // ---------- simulation (called from every physics step) ----------
  // pos: player position {x,y,z}; carBody: the player's Rapier body while driving, null on foot
  update(dt, pos, carBody) {
    this.time += dt;
    const P = this.player;
    if (carBody) { const v = carBody.linvel(); P.vx = v.x; P.vz = v.z; }
    else if (dt > 0) { P.vx = (pos.x - P.x) / dt; P.vz = (pos.z - P.z) / dt; if (Math.hypot(P.vx, P.vz) > 30) P.vx = P.vz = 0; }
    P.x = pos.x; P.z = pos.z; P.y = pos.y; P.inCar = !!carBody;
    const pSpeed = Math.hypot(P.vx, P.vz);

    // how many cars should be chasing
    const want = this.bustedT > 0 ? 0 : T.carsFor[this.stars];
    let chasing = this.cars.filter(c => c.active && c.mode === 'chase');
    if (chasing.length > want) chasing.sort((a, b) => this._d(b) - this._d(a)).slice(0, chasing.length - want).forEach(c => this._leave(c));
    else if (chasing.length < want) {
      // a car that was leaving turns round before a new one is spawned
      const back = this.cars.find(c => c.active && c.mode === 'leave');
      if (back) { back.mode = 'chase'; back.repathT = 0; }
      else { const free = this.cars.find(c => !c.active); if (free && (this._spawnT = (this._spawnT || 0) - dt) <= 0) { this._spawn(free); this._spawnT = 0.7; } }
    }

    let nearest = 1e9, bustNear = 1e9;
    for (const c of this.cars) {
      if (!c.active) continue;
      this._drive(c, dt, pSpeed);
      const d = this._d(c);
      nearest = Math.min(nearest, d);
      if (c.mode === 'chase') bustNear = Math.min(bustNear, d);
    }

    // busted?
    if (this.stars > 0 && this.bustedT <= 0) {
      const B = P.inCar ? T.bustCar : T.bustFoot;
      if (bustNear < B.dist && (!P.inCar || pSpeed < B.speed)) this.bustT += dt; else this.bustT = Math.max(0, this.bustT - dt * 2);
      if (this.bustT >= B.time) this._bust();
    } else this.bustT = 0;

    // losing the police: no hits for a while and nobody close
    if (this.stars > 0) {
      if (nearest < T.calmDist) this.calmT = 0; else this.calmT += dt;
      if (this.calmT >= T.dropAfter[this.stars]) { const n = this.stars - 1; this.heat = Math.min(this.heat, T.starHeat[n]); this._setStars(n); }
    }
    if (this.bustedT > 0) this.bustedT -= dt;
  }
  _d(c) { return Math.hypot(c.x - this.player.x, c.z - this.player.z); }

  _bust() {
    this.bustT = 0;
    let prevented = false;
    const ev = { stars: this.stars, x: this.player.x, z: this.player.z, preventDefault() { prevented = true; } };
    for (const f of [...this._busted]) { try { f(ev); } catch (e) { console.error(e); } }
    if (prevented) return;
    this.bustedT = T.bustedShow;
    if (this.bustedEl) { this.bustedEl.textContent = t('police.busted'); this.bustedEl.classList.remove('hidden'); }
    this.clear();
    for (const c of this.cars) if (c.active) this._leave(c);
  }

  _spawn(c) {
    const P = this.player, cam = this.camera;
    const f = cam ? cam.getWorldDirection(new THREE.Vector3()) : new THREE.Vector3(1, 0, 0); const fl = Math.hypot(f.x, f.z) || 1;
    const others = this.cars.filter(o => o.active && o !== c);
    // road distance from the player: a spot across the river can be close as the crow flies but far by road
    const goal = this._nearestNode(P.x, P.z), road = goal ? this._roadDist(goal, 700) : new Map();
    const score = (n, lo, hi, strict) => {
      const dx = n.x - P.x, dz = n.z - P.z, d = Math.hypot(dx, dz);
      if (d < lo || d > hi) return 0;
      if (strict && !((road.get(n.id) ?? Infinity) < hi * 1.5)) return 0;
      if (others.some(o => Math.hypot(o.x - n.x, o.z - n.z) < 30)) return 0;
      const inView = (dx * f.x + dz * f.z) / (d * fl) > 0.45; // ~63° either side of the view direction
      return inView ? 0.08 : 1;
    };
    let best = null;
    for (const [lo, hi, strict] of [[T.spawnMin, T.spawnMax, true], [60, 400, true], [60, 400, false], [0, 1e9, false]]) {
      const cand = [];
      for (const n of this.nodes) { const s = score(n, lo, hi, strict) * (Math.random() + 0.2); if (s > 0) cand.push([s, n]); }
      if (cand.length) { cand.sort((a, b) => b[0] - a[0]); best = cand[0][1]; break; }
    }
    if (!best) return;
    // first leg: the neighbour that is closest to the player by road
    let to = null, bd = 1e18; for (const id of best.adj.keys()) { const m = this.graph.nodes.get(id), d = road.get(id) ?? 1e9 + Math.hypot(m.x - P.x, m.z - P.z); if (d < bd) { bd = d; to = m; } }
    Object.assign(c, { active: true, mode: 'chase', from: best, to, path: [best, to], pi: 1, repathT: 0, stuckT: 0, losT: 0, los: false, dodge: 0, speed: 6, wander: null });
    c.heading = Math.atan2(to.z - best.z, to.x - best.x);
    const o = this._laneOff(best, to); c.x = best.x + o.x; c.z = best.z + o.z;
    c.y = this.H(c.x, c.z) + 0.75; c.px = c.x; c.pz = c.z; c.ph = c.heading; c.py = c.y; c.pitch = 0;
    c.body.setEnabled(true); c.body.setTranslation({ x: c.x, y: c.y, z: c.z }, true);
    c.mesh.visible = true;
  }
  _despawn(c) {
    c.active = false; c.mode = 'off'; c.mesh.visible = false;
    c.body.setTranslation({ x: 0, y: -200 - c.idx * 10, z: 0 }, false); c.body.setEnabled(false);
  }
  _leave(c) { c.mode = 'leave'; c.path = []; c.wander = null; }

  // right-hand lane offset for a segment a -> b (same convention as traffic.js lanePoint)
  _laneOff(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, w = a.adj.get(b.id) || 6;
    const off = w >= 5 ? Math.min(w / 4, 1.4) : 0;
    return { x: -dz / L * off, z: dx / L * off };
  }
  _nearestNode(x, z) {
    let best = null, bd = 1e18;
    for (const n of this.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  // Dijkstra from a node, up to maxCost metres of road: Map id -> distance
  _roadDist(src, maxCost) {
    const dist = new Map([[src.id, 0]]), open = new Heap(), done = new Set();
    open.push(0, src);
    while (open.size) {
      const n = open.pop(); if (done.has(n.id)) continue; done.add(n.id);
      const dn = dist.get(n.id);
      for (const id of n.adj.keys()) {
        const m = this.graph.nodes.get(id), dm = dn + Math.hypot(m.x - n.x, m.z - n.z);
        if (dm < maxCost && dm < (dist.get(id) ?? Infinity)) { dist.set(id, dm); open.push(dm, m); }
      }
    }
    return dist;
  }
  // A* from the goal back to whichever of the car's segment ends is cheaper; returns [start, ..., goal]
  _route(c, goal) {
    const nodes = this.graph.nodes, starts = new Set([c.from.id, c.to.id]);
    const h = n => Math.hypot(n.x - c.x, n.z - c.z) * 0.8;
    const g = new Map([[goal.id, 0]]), next = new Map(), open = new Heap(), closed = new Set();
    open.push(h(goal), goal);
    let found = null, guard = 0;
    while (open.size && guard++ < 6000) {
      const n = open.pop(); if (closed.has(n.id)) continue; closed.add(n.id);
      if (starts.has(n.id)) { found = n; break; }
      const gn = g.get(n.id);
      for (const [id, w] of n.adj) {
        if (closed.has(id)) continue;
        const m = nodes.get(id), len = Math.hypot(m.x - n.x, m.z - n.z) * (w >= 8 ? 0.8 : w >= 6 ? 1 : 1.25);
        // reaching the car's "from" node means turning round: small penalty
        const gm = gn + len + (id === c.from.id && c.from.id !== c.to.id ? 15 : 0);
        if (gm < (g.get(id) ?? Infinity)) { g.set(id, gm); next.set(id, n); open.push(gm + h(m), m); }
      }
    }
    if (!found) return null;
    const path = [found]; let n = found; while (n.id !== goal.id && next.has(n.id)) { n = next.get(n.id); path.push(n); }
    return path;
  }

  _drive(c, dt, pSpeed) {
    if (c.knocked) return; // a dynamic body after a crash (impacts.js)
    const P = this.player, d = this._d(c), lvl = Math.max(1, this.stars), vmax = T.vmax[this.stars];
    c.px = c.x; c.pz = c.z; c.ph = c.heading; c.py = c.y;

    if (c.mode === 'leave') {
      // out of sight and far enough: gone
      const cam = this.camera, f = cam ? cam.getWorldDirection(new THREE.Vector3()) : null;
      const inView = f && ((c.x - cam.position.x) * f.x + (c.z - cam.position.z) * f.z) > 0;
      if (d > T.despawn || (d > 110 && !inView) || (c.stuckT > T.stuck)) { this._despawn(c); return; }
    } else {
      // stuck, or hopelessly far behind: respawn somewhere behind the player
      if (c.stuckT > T.stuck || d > 450) { this._spawn(c); return; }
    }

    // line of sight to the player (fixed colliders only), checked 4x a second
    if (c.mode === 'chase' && (c.losT -= dt) <= 0) {
      c.losT = 0.25; c.los = false;
      if (d < T.direct + 5) {
        const dx = P.x - c.x, dz = P.z - c.z, dy = (P.y ?? c.y) + 0.3 - (c.y + 0.6), L = Math.hypot(dx, dy, dz) || 1;
        const ray = new this.RAPIER.Ray({ x: c.x, y: c.y + 0.6, z: c.z }, { x: dx / L, y: dy / L, z: dz / L });
        const hit = this.world.castRay(ray, Math.max(0, L - 2.5), true, undefined, undefined, undefined, c.body, col => col.parent() && col.parent().isFixed());
        c.los = !hit;
      }
    }

    let tx, tz, target;
    const direct = c.mode === 'chase' && d < T.direct && c.los;
    c.direct = direct;
    if (direct) {
      // straight at the player (where they will be in a moment); 3 stars ram, fewer stars box in
      const lead = Math.min(0.7, d / 18);
      tx = P.x + P.vx * lead; tz = P.z + P.vz * lead;
      const contact = P.inCar ? 4.6 : 2.4; // centre distance at which the bumpers touch (roughly)
      if (d > 9) target = Math.min(vmax, pSpeed + 9);
      else if (lvl >= 3 && d > contact + 0.4) target = Math.min(vmax, pSpeed + 4.5); // ram, then hold on
      else if (d < contact) target = 0;
      else target = Math.max(0, Math.min(vmax, pSpeed + (d - (P.inCar ? 4.2 : 2.4)) * 1.6));
    } else {
      if (c.mode === 'chase') {
        if ((c.repathT -= dt) <= 0) {
          c.repathT = T.repath * (0.8 + Math.random() * 0.4);
          const goal = this._nearestNode(P.x, P.z), path = goal && this._route(c, goal);
          if (path) { c.path = path; c.pi = 0; }
        }
      } else if (!c.path.length || c.pi >= c.path.length) this._wanderAway(c);
      // advance along the path
      let guard = 0;
      while (c.pi < c.path.length && guard++ < 6) {
        const n = c.path[c.pi], prev = c.pi > 0 ? c.path[c.pi - 1] : c.from;
        const o = prev && prev !== n ? this._laneOff(prev, n) : { x: 0, z: 0 };
        const dn = Math.hypot(n.x + o.x - c.x, n.z + o.z - c.z);
        // reached, or passed it (node behind the car and the next one ahead)
        if (dn < 4 || (dn < 12 && c.pi + 1 < c.path.length && ((n.x - c.x) * Math.cos(c.heading) + (n.z - c.z) * Math.sin(c.heading)) < 0)) {
          c.last = c.from; c.from = n; c.to = c.path[c.pi + 1] || n; c.pi++;
        } else break;
      }
      if (c.pi < c.path.length) {
        const n = c.path[c.pi], prev = c.pi > 0 ? c.path[c.pi - 1] : c.from;
        const o = prev && prev !== n ? this._laneOff(prev, n) : { x: 0, z: 0 };
        tx = n.x + o.x; tz = n.z + o.z;
        // corner ahead: slow down enough to make it
        const nn = c.path[c.pi + 1];
        let cornerV = vmax;
        if (nn && prev) { const turn = Math.abs(angDiff(Math.atan2(nn.z - n.z, nn.x - n.x) - Math.atan2(n.z - prev.z, n.x - prev.x))); if (turn > 0.3) cornerV = Math.max(5, 15 - turn * 7); }
        const dn = Math.hypot(tx - c.x, tz - c.z);
        target = Math.min(c.mode === 'leave' ? 12 : vmax, Math.sqrt(cornerV * cornerV + 2 * 7 * Math.max(0, dn - 3)));
        if (c.mode === 'chase' && c.pi >= c.path.length - 1 && d < 120 && d > T.direct) { tx = P.x; tz = P.z; } // end of the road graph: cut across
      } else if (c.mode === 'chase') {
        // at the node nearest the player but no line of sight: creep towards them
        tx = P.x; tz = P.z; target = Math.min(8, d * 0.5);
      } else { tx = c.x + Math.cos(c.heading); tz = c.z + Math.sin(c.heading); target = 0; }
    }

    // traffic (and the other police cars) ahead: swing out to the left and ease off
    const fx = Math.cos(c.heading), fz = Math.sin(c.heading);
    let blocked = false, passing = false;
    const obs = this.traffic ? this.traffic.cars : [];
    const check = o => {
      if (o === c) return;
      const ox = o.x - c.x, oz = o.z - c.z, ahead = ox * fx + oz * fz, side = ox * -fz + oz * fx; // side > 0: to the right
      if (ahead > 0 && ahead < 16 && Math.abs(side) < 2.3) { blocked = true; if (c.dodge < 1.5) target = Math.min(target, Math.max(5, 3 + ahead * 0.8)); }
      else if (ahead > -5 && ahead < 16 && side > -1.5 && side < 4.5) passing = true; // keep out until past it
    };
    for (const o of obs) check(o);
    for (const o of this.cars) if (o.active) check(o);
    if (!direct) c.dodge += Math.max(-3 * dt, Math.min(3 * dt, (blocked || (passing && c.dodge > 0.5) ? 2.8 : 0) - c.dodge)); else c.dodge = 0;
    tx += fz * c.dodge; tz -= fx * c.dodge; // left of the heading

    // steer and move (kinematic, like traffic.js)
    const want = Math.atan2(tz - c.z, tx - c.x), dh = angDiff(want - c.heading);
    const turnRate = (direct ? 2.4 : 1.9) + c.speed * 0.07;
    c.heading += Math.max(-turnRate * dt, Math.min(turnRate * dt, dh));
    if (Math.abs(dh) > 0.7) target = Math.min(target, direct ? 9 : 7);
    if (Math.abs(dh) > 1.8 && !direct) target = Math.min(target, 4);
    const acc = target > c.speed ? (lvl >= 3 ? 6 : 4.5) : 9;
    c.speed += Math.max(-acc * dt, Math.min(acc * dt, target - c.speed));
    c.x += Math.cos(c.heading) * c.speed * dt; c.z += Math.sin(c.heading) * c.speed * dt;
    const hx = Math.cos(c.heading), hz = Math.sin(c.heading);
    const hf = this.H(c.x + hx * 1.4, c.z + hz * 1.4), hb = this.H(c.x - hx * 1.4, c.z - hz * 1.4);
    c.y = (hf + hb) / 2 + 0.75; c.pitch = Math.atan2(hf - hb, 2.8);
    c.body.setNextKinematicTranslation({ x: c.x, y: c.y, z: c.z });
    c.body.setNextKinematicRotation(_q.setFromEuler(_e.set(0, -c.heading, c.pitch, 'YXZ')));
    // boxing the player in is not being stuck
    const holding = c.mode === 'chase' && d < 10;
    c.stuckT = c.speed < 1 && !holding ? c.stuckT + dt : 0;
  }
  // leaving: keep driving, at every junction take the branch that leads furthest from the player
  _wanderAway(c) {
    const P = this.player, atEnd = c.path.length > 0 && c.pi >= c.path.length;
    const n = atEnd ? c.from : (c.to || c.from), back = atEnd ? c.last : c.from;
    let best = null, bs = -1e9;
    for (const id of n.adj.keys()) {
      if (back && id === back.id && n.adj.size > 1) continue;
      const m = this.graph.nodes.get(id), s = Math.hypot(m.x - P.x, m.z - P.z) + Math.random() * 20;
      if (s > bs) { bs = s; best = m; }
    }
    if (!best) best = back || n;
    c.path = [n, best]; c.pi = atEnd ? 1 : 0;
  }

  // ---------- per rendered frame: interpolation, lights, HUD, siren ----------
  render(alpha, nightK, dt) {
    const time = this.time;
    let near = null, nd = 1e9;
    for (const c of this.cars) {
      if (!c.active) continue;
      const dh = angDiff(c.heading - c.ph), h = c.ph + dh * alpha;
      c.mesh.position.set(c.px + (c.x - c.px) * alpha, c.py + (c.y - c.py) * alpha, c.pz + (c.z - c.pz) * alpha);
      c.mesh.quaternion.setFromEuler(_e.set(0, -h, c.pitch || 0, 'YXZ'));
      const ud = c.mesh.userData;
      if (ud.headMat) { ud.headMat.emissiveIntensity = 0.2 + nightK * 3; ud.headMat.opacity = Math.min(1, nightK * 1.5); }
      if (ud.tailMat) { ud.tailMat.emissiveIntensity = 0.2 + nightK * 1.5; ud.tailMat.opacity = Math.min(1, nightK * 1.5); }
      // light bar: double flash blue, then double flash red (lights stay on while leaving, as a courtesy)
      const ph = (time * 2 + c.idx * 0.37) % 1, strobe = ((ph * 8) | 0) % 2 === 0, blueOn = ph < 0.5 && strobe, redOn = ph >= 0.5 && strobe;
      const hi = 3 + nightK * 3;
      ud.blueMat.emissiveIntensity = blueOn ? hi : 0.15; ud.redMat.emissiveIntensity = redOn ? hi : 0.15;
      const d = this._d(c); if (d < nd) { nd = d; near = c; }
      c._blue = blueOn; c._red = redOn;
    }
    // the shared point light: only at night, only near
    if (near && nightK > 0.15 && nd < 90 && (near._blue || near._red)) {
      this.light.position.set(near.mesh.position.x, near.mesh.position.y + 2.2, near.mesh.position.z);
      this.light.color.set(near._blue ? '#3060ff' : '#ff2a2a'); this.light.intensity = nightK * 45;
    } else this.light.intensity = 0;
    this._updateHud(dt);
    this._updateSiren(near && this.stars > 0 ? nd : 1e9, near && near.mode === 'leave' ? 0.4 : 1);
  }
  _updateHud(dt) {
    if (this.wantedEl && this._shownStars !== this.stars) {
      this._shownStars = this.stars;
      this.wantedEl.innerHTML = this.stars ? '<b>★</b>'.repeat(this.stars) + '<i>★</i>'.repeat(3 - this.stars) : '';
      this.wantedEl.classList.toggle('hidden', !this.stars);
    }
    if (this.wantedEl) this.wantedEl.classList.toggle('seen', this.stars > 0 && this.cars.some(c => c.active && c.direct));
    if (this.bustedEl && this.bustedT <= 0 && !this.bustedEl.classList.contains('hidden')) this.bustedEl.classList.add('hidden');
  }

  // ---------- siren: one two-tone oscillator, started after the first user gesture ----------
  _initSiren() {
    if (this.siren) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try {
      const ctx = new AC(), osc = ctx.createOscillator(), filt = ctx.createBiquadFilter(), gain = ctx.createGain();
      osc.type = 'square'; osc.frequency.value = 660; filt.type = 'lowpass'; filt.frequency.value = 1600; gain.gain.value = 0;
      osc.connect(filt); filt.connect(gain); gain.connect(ctx.destination); osc.start();
      this.siren = { ctx, osc, gain, quietT: 0 };
    } catch { this.siren = null; }
  }
  _updateSiren(d, k) {
    const S = this.siren; if (!S) return;
    const vol = d < 260 ? 0.05 * k * Math.pow(1 - d / 260, 2) : 0;
    if (vol > 0.0005) {
      S.quietT = 0;
      if (S.ctx.state === 'suspended') S.ctx.resume().catch(() => {});
      const now = S.ctx.currentTime;
      S.osc.frequency.setTargetAtTime(((this.time / 0.5) | 0) % 2 ? 880 : 660, now, 0.01); // hi-lo, 0.5 s each
      S.gain.gain.setTargetAtTime(vol, now, 0.15);
    } else if (S.ctx.state === 'running') {
      S.gain.gain.setTargetAtTime(0, S.ctx.currentTime, 0.2);
      if ((S.quietT += 1 / 60) > 2) S.ctx.suspend(); // nothing to hear: stop the audio thread
    }
  }
}
