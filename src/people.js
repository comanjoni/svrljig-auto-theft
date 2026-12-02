// Pedestrians: many on the sidewalks of the centre, thinning out towards the edge of town, almost nobody
// outside it; plus a few people standing around in yards. Rendered with one InstancedMesh per body part.
// The player's car can knock them over.
import * as THREE from 'three';
import { sidewalkWidth } from './sidewalks.js';
import { humanGeos, PARTS, randomLook, partColour, partVisible, pose, newPose } from './human.js';


export class People {
  constructor(data, scene, H, opts = {}) {
    this.H = H; this.max = opts.max || 160; this.yardMax = opts.yard || 120;
    this.camera = opts.camera || null; // lets surplus walkers be removed only where nobody is looking
    this._hitFns = []; this.capT = 0; this.maxActive = this.max;
    this.rnd = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    const R = this.rnd;
    // sidewalk paths along drivable roads (both sides) + footways
    this.paths = [];
    for (const r of data.roads) {
      if (r.br && r.t !== 'footway') continue;
      if (r.d) { const sw = sidewalkWidth(r); for (const side of [-1, 1]) this.paths.push(offset(r.p, side * (r.w / 2 + (sw ? sw * 0.55 : 0.7)))); }
      else if (r.t === 'footway' || r.t === 'pedestrian' || r.t === 'path') this.paths.push(r.p);
    }
    this.paths = this.paths.filter(p => p.length > 1).map(p => { const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, cum, L: cum[cum.length - 1] }; }).filter(q => q.L > 8);
    // density: highest where the game starts (town centre), fading with distance, ~0 outside town
    this.density = (x, z) => { const d = Math.hypot(x, z); return d < 180 ? 1 : d > 1300 ? 0.01 : Math.exp(-(d - 180) / 260); };

    const G = humanGeos(), mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, vertexColors: true });
    const total = this.max + this.yardMax;
    this.parts = {};
    for (const k of PARTS) {
      const m = new THREE.InstancedMesh(G[k], mat, total);
      m.castShadow = /^(torso|hips|skirt|thigh|shin)/.test(k); /* limbs/head add little to the shadow */ m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); this.parts[k] = m;
    }
    this.people = [];
    const col = new THREE.Color();
    for (let i = 0; i < total; i++) {
      const look = randomLook(R);
      if (i === 0) for (const k of PARTS) this.parts[k].setColorAt(0, col.set(partColour(look, k))); // allocates instanceColor
      this.people.push({ i, look, active: false, yard: i >= this.max, x: 0, z: 0, y: 0, yaw: 0, phase: R() * 6, speed: look.speed, scale: look.scale, hit: null });
    }
    // yard people: fixed spots in plots, more of them near the centre
    this.yardSpots = [];
    for (const pl of data.plots || []) {
      const c = pl.p.reduce((a, p) => [a[0] + p[0] / pl.p.length, a[1] + p[1] / pl.p.length], [0, 0]);
      if (R() < 0.18 * Math.max(0.08, this.density(c[0], c[1]))) this.yardSpots.push([c[0] + (R() - 0.5) * 4, c[1] + (R() - 0.5) * 4, R() * 6.28]); // floor 0.08: sparse far out
    }
    this.extra = opts.extra || []; // fixed spots that are always populated near the player (pool)
    for (const m of Object.values(this.parts)) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this._pose = newPose(); this._m = new THREE.Matrix4(); this._b = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  // fn(person, { x, z, speed }) whenever the player's car knocks someone over; returns an unsubscribe function
  onHit(fn) { this._hitFns.push(fn); return () => { const i = this._hitFns.indexOf(fn); if (i >= 0) this._hitFns.splice(i, 1); }; }
  // how many walkers may be out around (x, z): max × average density within ~250 m, but never a dead town
  activeCap(x, z) {
    let sum = this.density(x, z), n = 1;
    for (const r of [125, 250]) for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + (r > 200 ? Math.PI / 8 : 0); sum += this.density(x + Math.cos(a) * r, z + Math.sin(a) * r); n++; }
    const avg = sum / n;
    return Math.max(5, Math.round(this.max * avg));
  }
  // a walker the player is unlikely to notice disappearing: far away, or behind the camera
  unseen(w, px, pz) {
    const d = Math.hypot(w.x - px, w.z - pz); if (d > 140) return true;
    const cam = this.camera; if (!cam || d < 25) return false;
    const f = cam.getWorldDirection(this._v), dx = w.x - cam.position.x, dz = w.z - cam.position.z;
    return (dx * f.x + dz * f.z) / (Math.hypot(dx, dz) * Math.hypot(f.x, f.z) || 1) < 0.3;
  }
  pointOn(path, s) {
    const { p, cum } = path; let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
    const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1);
    return [p[k - 1][0] + (p[k][0] - p[k - 1][0]) * f, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * f, Math.atan2(-(p[k][1] - p[k - 1][1]), p[k][0] - p[k - 1][0])];
  }
  spawnWalker(w, px, pz, minD) {
    const R = this.rnd;
    for (let tries = 0; tries < 12; tries++) {
      const path = this.paths[Math.floor(R() * this.paths.length)], s = R() * path.L;
      const [x, z] = this.pointOn(path, s), d = Math.hypot(x - px, z - pz);
      if (d > 260 || d < minD) continue;
      if (R() > this.density(x, z)) continue;
      Object.assign(w, { active: true, path, s, dir: R() < 0.5 ? 1 : -1, x, z, hit: null, idle: 0 });
      return true;
    }
    return false;
  }
  update(dt, player, car) {
    const R = this.rnd, H = this.H;
    // density cap around the player, re-evaluated once a second
    if ((this.capT -= dt) <= 0) { this.capT = 1; this.maxActive = this.activeCap(player.x, player.z); }
    let nActive = 0; for (const w of this.people) if (!w.yard && w.active) nActive++;
    let culled = 0;
    // walkers
    for (const w of this.people) {
      if (w.yard) continue;
      // too many out for this part of town: quietly drop a few that are out of sight
      if (w.active && !w.hit && nActive > this.maxActive && culled < 3 && this.unseen(w, player.x, player.z)) { w.active = false; nActive--; culled++; continue; }
      if (!w.active || Math.hypot(w.x - player.x, w.z - player.z) > 300) {
        if (w.active) nActive--;
        w.active = false;
        if (nActive < this.maxActive && (!w.everSpawned || R() < 0.25) && this.spawnWalker(w, player.x, player.z, w.everSpawned ? 120 : 0)) nActive++;
        w.everSpawned = true; continue;
      }
      if (w.hit) { this.fly(w, dt); continue; }
      if (w.idle > 0) { w.idle -= dt; } else {
        w.s += w.dir * w.speed * dt; w.phase += dt * w.speed * 5;
        if (w.s < 0 || w.s > w.path.L) { w.dir *= -1; w.s = Math.max(0, Math.min(w.path.L, w.s)); if (R() < 0.3) w.idle = 2 + R() * 6; }
        const [x, z, yaw] = this.pointOn(w.path, w.s); w.x = x; w.z = z; w.yaw = w.dir > 0 ? yaw : yaw + Math.PI;
        if (R() < dt * 0.02) w.idle = 2 + R() * 5; // stop for a chat
      }
      w.y = H(w.x, w.z) + 0.27; // sidewalk top (road 0.17 + kerb 0.1)
    }
    // yard people near the player
    const near = [...this.extra, ...this.yardSpots].filter(s => Math.abs(s[0] - player.x) < 180 && Math.abs(s[1] - player.z) < 180);
    let yi = 0;
    for (const w of this.people) {
      if (!w.yard) continue;
      if (w.hit) { this.fly(w, dt); continue; }
      const sp = near[yi++];
      if (!sp) { w.active = false; continue; }
      if (!w.active || w.spot !== sp) { Object.assign(w, { active: true, spot: sp, x: sp[0], z: sp[1], yaw: sp[2], idle: 0 }); }
      w.y = sp[3] ?? H(w.x, w.z); w.pose = sp[4] || null; w.phase += dt; w.yaw = sp[2] + (w.pose === 'lie' ? 0 : Math.sin(w.phase * 0.3) * 0.6);
    }
    // the player's car knocks people over
    if (car) {
      // only someone actually inside the car's footprint (its own box + a body's width), at more than walking pace
      const cp = car.body.translation(), v = car.body.linvel(), sp = Math.hypot(v.x, v.z);
      const f = car.forward(), fl = Math.hypot(f.x, f.z) || 1, fx = f.x / fl, fz = f.z / fl, d = car.model?.dims || { x: 4, z: 1.7 };
      const inside = w => { const dx = w.x - cp.x, dz = w.z - cp.z, lx = dx * fx + dz * fz, lz = -dx * fz + dz * fx; return Math.abs(lx) < d.x / 2 + 0.25 && Math.abs(lz) < d.z / 2 + 0.2; };
      if (sp > 4) for (const w of this.people) if (w.active && !w.hit && Math.abs(w.x - cp.x) < 3 && Math.abs(w.z - cp.z) < 3 && Math.abs(w.y - cp.y) < 2.5 && inside(w)) {
        w.hit = { vx: v.x * 0.8 + (R() - 0.5) * 2, vy: 3 + sp * 0.25, vz: v.z * 0.8 + (R() - 0.5) * 2, spin: (R() - 0.5) * 10, rot: 0, t: 0 };
        for (const f of this._hitFns) f(w, { x: w.x, z: w.z, speed: sp }); }
    }
    this.draw(player);
  }
  fly(w, dt) {
    const h = w.hit; h.t += dt;
    const g = this.H(w.x, w.z);
    if (w.y > g + 0.05 || h.vy > 0) { h.vy -= 9.8 * dt; w.x += h.vx * dt; w.z += h.vz * dt; w.y = Math.max(g, w.y + h.vy * dt); h.rot += h.spin * dt; }
    else { h.vx *= 0.9; h.vz *= 0.9; h.rot += (Math.PI / 2 - h.rot) * Math.min(1, dt * 5); }
    if (h.t > 10) { w.hit = null; w.active = false; }
  }
  draw(player) {
    // only people near the player are packed into the instance buffers (count = n), the rest cost nothing
    const M = this._m, B = this._b, q = this._q, v = this._v, s = this._s, e = this._e, P = this.parts, col = this._c || (this._c = new THREE.Color());
    let n = 0;
    for (const w of this.people) {
      if (!w.active || Math.abs(w.x - player.x) > 220 || Math.abs(w.z - player.z) > 220) continue;
      const i = n++;
      if (w.slot !== i) { w.slot = i; for (const k of PARTS) P[k].setColorAt(i, col.set(partColour(w.look, k))); this._colDirty = true; }
      const lying = w.hit ? w.hit.rot : w.pose === 'lie' ? Math.PI / 2 : 0;
      B.compose(v.set(w.x, w.y, w.z), q.setFromEuler(e.set(0, w.yaw, lying, 'YXZ')), s.setScalar(w.scale));
      const walking = !w.yard && !w.hit && !(w.idle > 0);
      const wave = w.pose === 'swim' ? Math.sin(w.phase * 3) * 1.2 : w.yard && !w.pose ? Math.sin(w.phase * 1.7) * 0.2 : 0;
      pose(this._pose, walking ? w.phase : null, wave, w.look.old ? 0.7 : 1);
      for (const k of PARTS) { if (partVisible(w.look, k)) M.multiplyMatrices(B, this._pose[k]); else M.makeScale(0, 0, 0); P[k].setMatrixAt(i, M); }
    }
    for (const w of this.people) if (!(w.active && Math.abs(w.x - player.x) <= 220 && Math.abs(w.z - player.z) <= 220)) w.slot = -1;
    for (const k in P) { P[k].count = n; if (this._colDirty && P[k].instanceColor) P[k].instanceColor.needsUpdate = true; }
    this._colDirty = false;
    for (const k in P) P[k].instanceMatrix.needsUpdate = true;
  }
}

function offset(pts, off) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [p[0] - dz / L * off, p[1] + dx / L * off];
  });
}
