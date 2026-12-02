// Crashes with real masses. Parked cars, AI traffic and street lamps are cheap stand-ins (fixed colliders, kinematic
// bodies) that would stop the player like a wall. Just before something moving is about to touch one, the stand-in
// becomes a real dynamic body: a car becomes a driverless PlayerCar with its kerb weight (carmodels.js MASS), so a
// Fiat gets shoved aside and a tractor barely moves; a lamp post becomes a ~90 kg pole that falls over and only slows
// the car a little. Far from the player everything goes back to where it was (no lasting map of the damage).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const CELL = 20, cellKey = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export const IMPACT_TUNE = { poleMass: 90, restore: 250, margin: 0.12, lookahead: 0.12 };
// swept test: both boxes moved along their velocities over the next `lookahead` seconds (4 samples); only a real
// path into each other counts, passing close by does not
function sweptHit(a, va, b, vb, la, m) {
  for (const s of [0, 0.34, 0.67, 1]) {
    const t = la * s, A = { ...a, x: a.x + va.x * t, z: a.z + va.z * t }, B = { ...b, x: b.x + (vb?.x || 0) * t, z: b.z + (vb?.z || 0) * t };
    if (obbHit(A, B, m)) return true;
  }
  return false;
}

// 2D oriented boxes: separating-axis test with an extra margin
function obbHit(a, b, m) {
  const axes = [[a.fx, a.fz], [-a.fz, a.fx], [b.fx, b.fz], [-b.fz, b.fx]], dx = b.x - a.x, dz = b.z - a.z;
  for (const [nx, nz] of axes) {
    const d = Math.abs(dx * nx + dz * nz);
    const ra = a.hl * Math.abs(a.fx * nx + a.fz * nz) + a.hw * Math.abs(-a.fz * nx + a.fx * nz);
    const rb = b.hl * Math.abs(b.fx * nx + b.fz * nz) + b.hw * Math.abs(-b.fz * nx + b.fx * nz);
    if (d > ra + rb + m) return false;
  }
  return true;
}

export class Impacts {
  constructor({ RAPIER, world, scene, W, traffic, MODELS, HR, PlayerCar, police = null }) {
    Object.assign(this, { RAPIER, world, scene, W, traffic, MODELS, HR, PlayerCar, police });
    this.knocked = []; // AI cars (traffic, police) turned into dynamic bodies by a crash
    this.parkGrid = new Map();
    for (const it of W.parked.items) { const k = cellKey(it.x, it.z); if (!this.parkGrid.has(k)) this.parkGrid.set(k, []); this.parkGrid.get(k).push(it); }
    this.lampGrid = new Map();
    for (const l of W.lampPts || []) { const k = cellKey(l[0], l[1]); if (!this.lampGrid.has(k)) this.lampGrid.set(k, []); this.lampGrid.get(k).push(l); }
    this.poles = []; this.downLamps = [];
    // fallen pole mesh: pole + arm + lamp head, pivot at the middle of the pole
    this.poleGeo = W.poleGeo && mergeGeometries([W.poleGeo.clone(), W.bulbGeo.clone()].map(g => (g.index ? g.toNonIndexed() : g)), true)?.translate(0, -3.15, 0);
  }
  near(grid, x, z) {
    const out = [], ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) { const l = grid.get(i * 100003 + j); if (l) out.push(...l); }
    return out;
  }
  obbOf(c) {
    const t = c.body.translation(), f = c.forward(), l = Math.hypot(f.x, f.z) || 1, d = c.model?.dims || { x: 4.2, z: 1.85 };
    return { x: t.x, z: t.z, fx: f.x / l, fz: f.z / l, hl: d.x / 2, hw: d.z / 2 };
  }
  // movers: PlayerCars that are moving (the player's car and loose cars); addLoose(newCar) takes ownership
  step(movers, addLoose) {
    const T = IMPACT_TUNE, MODELS = this.MODELS;
    for (const c of movers) {
      if (c.hidden) continue;
      const v = c.body.linvel(), sp = Math.hypot(v.x, v.z); if (sp < 1.2) continue;
      const A = this.obbOf(c);
      // parked cars
      for (const it of this.near(this.parkGrid, A.x, A.z)) {
        if (!it.alive || !MODELS[it.key]) continue;
        const d = MODELS[it.key].dims, B = { x: it.x, z: it.z, fx: Math.cos(it.yaw), fz: -Math.sin(it.yaw), hl: d.x / 2, hw: d.z / 2 };
        if (!sweptHit(A, v, B, null, T.lookahead, T.margin)) continue;
        this.W.parked.take(it);
        const nc = new this.PlayerCar(this.RAPIER, this.world, this.scene, _v.set(it.x, it.y, it.z), it.yaw, MODELS[it.key], 0.83);
        nc.parkedItem = it; addLoose(nc);
      }
      // AI traffic and police: they become dynamic bodies with their real weight for a while
      const ai = [...this.traffic.cars.map(c => [c, 'traffic', c.key]), ...(this.police ? this.police.cars.filter(c => c.active).map(c => [c, 'police', 'z101']) : [])];
      for (const [tc, kind, key] of ai) {
        if (tc.knocked || !MODELS[key] || Math.abs(tc.x - A.x) > 14 || Math.abs(tc.z - A.z) > 14) continue;
        const d = MODELS[key].dims, fx = Math.cos(tc.heading), fz = Math.sin(tc.heading), vb = { x: fx * tc.speed, z: fz * tc.speed };
        if (Math.hypot(v.x - vb.x, v.z - vb.z) < 1.5 || !sweptHit(A, v, { x: tc.x, z: tc.z, fx, fz, hl: d.x / 2, hw: d.z / 2 }, vb, T.lookahead, T.margin)) continue;
        this.knock(tc, kind, MODELS[key]);
      }
      // street lamps: only when the car's path really runs into the pole
      if (sp > 2.5) for (const l of this.near(this.lampGrid, A.x, A.z)) {
        if (l.down) continue;
        if (sweptHit(A, v, { x: l[0], z: l[1], fx: 1, fz: 0, hl: 0.12, hw: 0.12 }, null, T.lookahead, 0.05)) this.knockLamp(l, v, sp);
      }
    }
  }
  knockLamp(l, v, sp) {
    const { RAPIER, world } = this, [x, z, a, y] = l;
    l.down = true; this.downLamps.push(l);
    if (l.col) { world.removeCollider(l.col, true); l.col = null; }
    for (const [im, i] of l.refs || []) { im.setMatrixAt(i, ZERO); im.instanceMatrix.needsUpdate = true; }
    if (!this.poleGeo) return;
    const q = _q.setFromEuler(_e.set(0, -a, 0));
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y + 3.15, z).setRotation(q).setLinearDamping(0.3).setAngularDamping(0.4));
    const vol = Math.PI * 0.11 * 0.11 * 6.3;
    world.createCollider(RAPIER.ColliderDesc.cylinder(3.15, 0.11).setDensity(IMPACT_TUNE.poleMass / vol).setFriction(0.7).setRestitution(0.05), body);
    // knocked in the direction of travel, tipping over
    const ux = v.x / sp, uz = v.z / sp;
    body.setLinvel({ x: ux * sp * 0.45, y: 0.6, z: uz * sp * 0.45 }, true);
    body.setAngvel({ x: uz * 2.2, y: 0, z: -ux * 2.2 }, true);
    const mesh = new THREE.Mesh(this.poleGeo, [this.W.poleMat, this.W.bulbMat]); mesh.castShadow = true; this.scene.add(mesh);
    this.poles.push({ body, mesh, lamp: l, t: 0 });
  }
  // an AI car (kinematic) becomes a dynamic body with its kerb weight; its box reaches down to the ground
  knock(c, kind, model) {
    const { RAPIER } = this, b = c.body, col = b.collider(0), d = model.dims;
    c.knocked = true; c.speed0 = c.speed;
    col.setHalfExtents({ x: d.x / 2 - 0.05, y: 0.6, z: d.z / 2 - 0.06 }); col.setTranslationWrtParent({ x: 0, y: -0.12, z: 0 });
    col.setDensity(model.mass / ((d.x - 0.1) * 1.2 * (d.z - 0.12))); col.setFriction(0.6);
    b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    b.setEnabledRotations(false, true, false, true); b.setLinearDamping(0.5); b.setAngularDamping(2.5);
    b.setLinvel({ x: Math.cos(c.heading) * c.speed, y: 0, z: Math.sin(c.heading) * c.speed }, true);
    this.knocked.push({ c, kind, model, t: 0, calm: 0 });
  }
  // the car leaves the world (the player takes it): stop tracking its body
  forget(c) { const i = this.knocked.findIndex(k => k.c === c); if (i >= 0) this.knocked.splice(i, 1); c.knocked = false; }
  // knocked cars: follow their bodies; once they come to rest (police after ~2 s, traffic once the player is away)
  // they go back to being kinematic and drive on
  updateKnocked(dt, px, pz) {
    const { RAPIER } = this;
    for (let i = this.knocked.length - 1; i >= 0; i--) {
      const k = this.knocked[i], c = k.c, b = c.body, t = b.translation(), r = b.rotation(), lv = b.linvel();
      c.px = c.x; c.pz = c.z; c.ph = c.heading; c.py = c.y;
      c.x = t.x; c.z = t.z; c.y = t.y; c.speed = 0;
      c.heading = Math.atan2(2 * (r.x * r.z - r.w * r.y), 1 - 2 * (r.y * r.y + r.z * r.z)); // local +X forward
      k.t += dt; k.calm = Math.hypot(lv.x, lv.z) < 0.8 ? k.calm + dt : 0;
      const far = Math.hypot(t.x - px, t.z - pz);
      const slow = Math.hypot(lv.x, lv.z) < 4, done = k.kind === 'police' ? (k.t > 1.5 && k.calm > 0.6) || (k.t > 4 && slow) : k.calm > 3 && far > 45;
      if (!done && !(k.kind === 'traffic' && far > 300)) continue;
      const col = b.collider(0), d = k.model.dims;
      col.setHalfExtents({ x: d.x / 2 - 0.05, y: 0.55, z: d.z / 2 - 0.06 }); col.setTranslationWrtParent({ x: 0, y: 0.1, z: 0 }); col.setDensity(1);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      b.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      c.knocked = false; c.stuckT = 0; c.repathT = 0;
      if (k.kind === 'traffic') this.traffic.recycle(c, px, pz);
      this.knocked.splice(i, 1);
    }
  }
  // fallen poles follow their bodies; far away, lamps stand up again
  update(dt, px, pz) {
    for (const p of this.poles) { const t = p.body.translation(), r = p.body.rotation(); p.mesh.position.set(t.x, t.y, t.z); p.mesh.quaternion.set(r.x, r.y, r.z, r.w); p.t += dt; }
    for (let i = this.downLamps.length - 1; i >= 0; i--) {
      const l = this.downLamps[i]; if (Math.hypot(l[0] - px, l[1] - pz) < IMPACT_TUNE.restore) continue;
      const pi = this.poles.findIndex(p => p.lamp === l);
      if (pi >= 0) { const p = this.poles[pi]; this.world.removeRigidBody(p.body); this.scene.remove(p.mesh); this.poles.splice(pi, 1); }
      const [x, z, a, y] = l;
      l.col = this.world.createCollider(this.RAPIER.ColliderDesc.cylinder(3, 0.11).setTranslation(x, y + 3, z), this.W.lampFixed);
      _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, -a, 0)), new THREE.Vector3(1, 1, 1));
      for (const [im, k] of l.refs || []) { im.setMatrixAt(k, _m); im.instanceMatrix.needsUpdate = true; }
      l.down = false; this.downLamps.splice(i, 1);
    }
  }
  // a loose car goes for good: back to its kerb spot, or a fresh car joins the traffic somewhere near the player
  retire(c, px, pz) {
    c.destroy();
    if (c.parkedItem) this.W.parked.restore(c.parkedItem);
    if (c.trafficKey) this.traffic.addCar(c.trafficKey, 0, { x: px, z: pz });
  }
}
