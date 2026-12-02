// AI traffic driving along the OSM road graph (right-hand traffic, as in Serbia).
import * as THREE from 'three';
import { makeCarMesh, CAR_COLORS, dressModel } from './car.js';
import { rnd } from './world.js';

const _up = new THREE.Vector3(0, 1, 0), _e = new THREE.Euler();

export function buildRoadGraph(data, radius = 1400) {
  const nodes = new Map(); // id -> {x,z,adj:Set<id>, w}
  for (const r of data.roads) {
    if (!r.d || !r.ids || r.ids.length !== r.p.length) continue;
    for (let i = 0; i < r.ids.length; i++) {
      const id = r.ids[i];
      if (!nodes.has(id)) nodes.set(id, { id, x: r.p[i][0], z: r.p[i][1], adj: new Map() });
    }
    for (let i = 0; i < r.ids.length - 1; i++) {
      const a = nodes.get(r.ids[i]), b = nodes.get(r.ids[i + 1]);
      if (a === b) continue;
      a.adj.set(b.id, r.w); b.adj.set(a.id, r.w);
    }
  }
  // keep the largest connected component inside the radius
  const inR = n => Math.hypot(n.x, n.z) < radius;
  const seen = new Set(); let best = [];
  for (const n of nodes.values()) {
    if (seen.has(n.id) || !inR(n)) continue;
    const comp = [], st = [n]; seen.add(n.id);
    while (st.length) { const c = st.pop(); comp.push(c); for (const id of c.adj.keys()) { const m = nodes.get(id); if (!seen.has(id) && inR(m)) { seen.add(id); st.push(m); } } }
    if (comp.length > best.length) best = comp;
  }
  const keep = new Set(best.map(n => n.id));
  for (const n of best) for (const id of [...n.adj.keys()]) if (!keep.has(id)) n.adj.delete(id);
  return { nodes, list: best };
}

const nodeWeight = n => { let w = 0; for (const v of n.adj.values()) w = Math.max(w, v); return w >= 8 ? 8 : w >= 6 ? 2 : 0.4; };
// share of the traffic that is out on the roads, by distance from the town centre (0,0):
// full within 600 m, tapering to 22 % at 1.5 km and beyond
export const trafficShare = d => d <= 600 ? 1 : d >= 1500 ? 0.22 : 1 - 0.78 * (d - 600) / 900;

export class Traffic {
  constructor(RAPIER, world, scene, graph, count = 14, H = () => 0, models = null) {
    this.graph = graph; this.cars = []; this.H = H; this.scene = scene; this.world = world;
    this.idle = []; this.balanceT = 0; // surplus cars parked out of the world while the player is on the outskirts
    const edges = graph.list.filter(n => n.adj.size > 0);
    this.pickWeighted = (list, wf = nodeWeight) => { // main streets carry most of the traffic
      const wsum = list.reduce((s, n) => s + wf(n), 0); let r = rnd() * wsum;
      for (const n of list) { r -= wf(n); if (r <= 0) return n; } return list[list.length - 1];
    };
    this.RAPIER = RAPIER; this.models = models; this.edges = edges;
    const mkeys = models ? Object.keys(models) : [];
    for (let k = 0; k < count && edges.length; k++) this.addCar(models ? mkeys[k % mkeys.length] : null, k);
  }
  // a new car on the road graph (also used to put back a car that was knocked out of the traffic)
  addCar(key, k = 0, near = null) {
    const { RAPIER, world, scene, graph, H, models, edges } = this;
    {
      const a = this.pickWeighted(edges);
      const bid = [...a.adj.keys()][Math.floor(rnd() * a.adj.size)];
      const mesh = models ? dressModel(models[key], 0.75, true) : makeCarMesh(CAR_COLORS[k % CAR_COLORS.length], { taxi: k % 5 === 0 }); scene.add(mesh);
      const dims = mesh.userData.dims || new THREE.Vector3(4.2, 1.4, 1.85);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(a.x, H(a.x, a.z) + 0.75, a.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(dims.x / 2 - 0.05, 0.55, dims.z / 2 - 0.06).setTranslation(0, 0.1, 0), body);
      const car = { key, mesh, body, prev: a, from: a, to: graph.nodes.get(bid), x: a.x, z: a.z, heading: 0, speed: 0, cruise: 8 + rnd() * 5, wheelRot: 0 };
      const p = this.lanePoint(car); car.x = p.x; car.z = p.z; car.heading = Math.atan2(car.to.z - car.from.z, car.to.x - car.from.x);
      this.cars.push(car);
      if (near) this.recycle(car, near.x, near.z);
      return car;
    }
  }
  lanePoint(car) {
    const { from, to } = car, dx = to.x - from.x, dz = to.z - from.z, L = Math.hypot(dx, dz) || 1;
    const w = from.adj.get(to.id) || 6, off = w >= 5 ? Math.max(0, Math.min(w / 4, 2.0) - (car.nudge || 0)) : 0;
    return { x: to.x + (-dz / L) * off, z: to.z + (dx / L) * off };
  }
  pickNext(car) {
    const n = car.to, opts = [...n.adj.keys()].filter(id => id !== car.from.id);
    let nextId;
    if (!opts.length) nextId = car.from.id; // dead end: U-turn
    else {
      // prefer going roughly straight
      const hx = n.x - car.from.x, hz = n.z - car.from.z, hl = Math.hypot(hx, hz) || 1;
      const scored = opts.map(id => { const m = this.graph.nodes.get(id); const dx = m.x - n.x, dz = m.z - n.z, l = Math.hypot(dx, dz) || 1; return { id, s: (dx * hx + dz * hz) / (l * hl) + rnd() * 1.2 }; });
      scored.sort((a, b) => b.s - a.s); nextId = scored[0].id;
    }
    car.from = n; car.to = this.graph.nodes.get(nextId);
  }
  // move cars that wandered far away back into the player's neighbourhood
  recycle(car, px, pz) {
    const cands = this.graph.list.filter(n => { const d = Math.hypot(n.x - px, n.z - pz); return d > 80 && d < 320 && n.adj.size; });
    if (!cands.length) return;
    const a = this.pickWeighted(cands, n => nodeWeight(n) * trafficShare(Math.hypot(n.x, n.z))); // fewer cars out of town
    car.from = a; car.to = this.graph.nodes.get([...a.adj.keys()][Math.floor(rnd() * a.adj.size)]);
    const p = this.lanePoint(car); car.x = a.x + (p.x - car.to.x); car.z = a.z + (p.z - car.to.z);
    car.heading = Math.atan2(car.to.z - car.from.z, car.to.x - car.from.x); car.speed = 0;
    car.body.setTranslation({ x: car.x, y: this.H(car.x, car.z) + 0.75, z: car.z }, true);
    car.px = car.x; car.pz = car.z; car.ph = car.heading; car.y = car.py = this.H(car.x, car.z) + 0.75;
  }
  // interpolated visuals, once per rendered frame
  render(alpha, nightK) {
    for (const car of this.cars) {
      const px = car.px ?? car.x, pz = car.pz ?? car.z, ph = car.ph ?? car.heading;
      let dh = car.heading - ph; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      const h = ph + dh * alpha;
      const y = car.y ?? this.H(car.x, car.z) + 0.75, py = car.py ?? y;
      car.mesh.position.set(px + (car.x - px) * alpha, py + (y - py) * alpha, pz + (car.z - pz) * alpha);
      car.mesh.quaternion.setFromEuler(_e.set(0, -h, car.pitch || 0, 'YXZ'));
      const ud = car.mesh.userData;
      if (ud.wheels) ud.wheels.forEach((w, i) => { w.w.rotation.z = -car.wheelRot; w.pivot.position.y = -0.38; if (i < 2) w.pivot.rotation.y = car.steerVis || 0; });
      if (ud.headMat) { ud.headMat.emissiveIntensity = 0.2 + nightK * 3; ud.headMat.opacity = Math.min(1, nightK * 1.5); }
      if (ud.tailMat) { ud.tailMat.emissiveIntensity = 0.2 + nightK * 1.5 + (car.braking ? 1.5 : 0); ud.tailMat.opacity = Math.min(1, nightK * 1.5 + (car.braking ? 0.9 : 0)); }
    }
  }
  // kerb-parked cars: drivers ease towards the centre line to pass them instead of stopping behind them
  setParked(items) {
    this.parkGrid = new Map();
    for (const it of items) { const k = Math.floor(it.x / 20) * 100003 + Math.floor(it.z / 20); if (!this.parkGrid.has(k)) this.parkGrid.set(k, []); this.parkGrid.get(k).push(it); }
  }
  parkedAhead(car, fx, fz) {
    if (!this.parkGrid) return false;
    const ci = Math.floor(car.x / 20), cj = Math.floor(car.z / 20);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const it of this.parkGrid.get(i * 100003 + j) || []) {
      if (!it.alive) continue;
      const ox = it.x - car.x, oz = it.z - car.z, ahead = ox * fx + oz * fz, side = Math.abs(-ox * fz + oz * fx) - (car.nudge || 0);
      if (ahead > -4 && ahead < 16 && side < 1.95) return true;
    }
    return false;
  }
  // the player takes this car over: it leaves the traffic
  remove(car) {
    const i = this.cars.indexOf(car); if (i < 0) return;
    this.cars.splice(i, 1); this.scene.remove(car.mesh); this.world.removeRigidBody(car.body);
  }
  // fewer cars on the outskirts: park the surplus (invisible, body disabled) far from the player, bring them back
  // near the player when they return towards the centre. One car per 0.4 s so nothing pops in sight.
  balance(dt, player) {
    if (!player || (this.balanceT -= dt) > 0) return;
    this.balanceT = 0.4;
    const total = this.cars.length + this.idle.length;
    const want = Math.max(2, Math.round(total * trafficShare(Math.hypot(player.x, player.z))));
    if (this.cars.length > want) {
      // the furthest car, if it is out of the way (most likely out of sight / behind the fog)
      let far = null, fd = 150;
      for (const c of this.cars) { if (c.knocked) continue; const d = Math.hypot(c.x - player.x, c.z - player.z); if (d > fd) { fd = d; far = c; } }
      if (far) {
        this.cars.splice(this.cars.indexOf(far), 1); this.idle.push(far);
        far.mesh.visible = false; far.body.setTranslation({ x: 0, y: -300, z: 0 }, false); far.body.setEnabled(false);
      }
    } else if (this.cars.length < want && this.idle.length) {
      const car = this.idle.pop();
      car.body.setEnabled(true); car.mesh.visible = true; car.stuckT = 0;
      this.recycle(car, player.x, player.z); this.cars.push(car);
    }
  }
  update(dt, obstacles, nightK, player) {
    this.balance(dt, player);
    for (const car of this.cars) {
      if (car.knocked) continue; // a dynamic body after a crash (impacts.js)
      { const fx = Math.cos(car.heading), fz = Math.sin(car.heading), want = this.parkedAhead(car, fx, fz) ? 0.9 : 0;
        car.nudge = (car.nudge || 0) + Math.max(-dt * 0.8, Math.min(dt * 0.8, want - (car.nudge || 0))); }
      car.px = car.x; car.pz = car.z; car.ph = car.heading; car.py = car.y;
      car.stuckT = car.speed < 0.3 ? (car.stuckT || 0) + dt : 0;
      if (player && (Math.hypot(car.x - player.x, car.z - player.z) > 340 || car.stuckT > 12)) { this.recycle(car, player.x, player.z); car.stuckT = 0; }
      let tgt = this.lanePoint(car);
      let dx = tgt.x - car.x, dz = tgt.z - car.z, dist = Math.hypot(dx, dz);
      let guard = 0;
      while (dist < 3.5 && guard++ < 5) { this.pickNext(car); tgt = this.lanePoint(car); dx = tgt.x - car.x; dz = tgt.z - car.z; dist = Math.hypot(dx, dz); }
      const want = Math.atan2(dz, dx);
      let dh = want - car.heading; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      const turnRate = 1.6 + car.speed * 0.08;
      car.heading += Math.max(-turnRate * dt, Math.min(turnRate * dt, dh));
      // speed: slow for corners, stop for obstacles ahead
      let target = car.cruise * (Math.abs(dh) > 0.6 ? 0.45 : 1);
      const fx = Math.cos(car.heading), fz = Math.sin(car.heading);
      for (const o of obstacles) {
        if (o === car) continue;
        const ox = o.x - car.x, oz = o.z - car.z, ahead = ox * fx + oz * fz, side = Math.abs(-ox * fz + oz * fx);
        if (ahead > 0 && ahead < 14 && side < 2.4) target = Math.min(target, Math.max(0, (ahead - 6) * 1.2));
      }
      const acc = target > car.speed ? 3 : 7;
      car.speed += Math.max(-acc * dt, Math.min(acc * dt, target - car.speed));
      car.x += fx * car.speed * dt; car.z += fz * car.speed * dt;
      // three.js yaw: local +X forward -> rotation.y = -heading
      const hf = this.H(car.x + fx * 1.4, car.z + fz * 1.4), hb = this.H(car.x - fx * 1.4, car.z - fz * 1.4);
      car.y = (hf + hb) / 2 + 0.75; car.pitch = Math.atan2(hf - hb, 2.8);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -car.heading, car.pitch, 'YXZ'));
      car.body.setNextKinematicTranslation({ x: car.x, y: car.y, z: car.z });
      car.body.setNextKinematicRotation(q);
      car.wheelRot += car.speed * dt / 0.36; car.steerVis = Math.max(-0.5, Math.min(0.5, dh)); car.braking = target < car.speed - 0.5;
    }
  }
}
