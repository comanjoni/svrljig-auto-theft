// Street race opponent: a kinematic car that drives a fixed route on the road graph (right-hand lane), fast on the
// straights and braking for corners. It waits at the start until go() is called; done = it reached the finish first.
import * as THREE from 'three';
import { dressModel } from './car.js';

const _e = new THREE.Euler(), _q = new THREE.Quaternion();
export const RACE_TUNE = { vmax: 19, corner: 7.5, accel: 4.2, brake: 8 };

export class Racer {
  constructor({ RAPIER, world, scene, model, path, H }) {
    this.world = world; this.scene = scene; this.H = H;
    // lane points: 1.8 m to the right of the centre line
    this.pts = path.map((n, i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      return { x: n.x - dz / l * 1.8, z: n.z + dx / l * 1.8 };
    });
    this.mesh = dressModel(model, 0.75, false); scene.add(this.mesh);
    const d = this.mesh.userData.dims || new THREE.Vector3(4, 1.4, 1.7);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pts[0].x, H(this.pts[0].x, this.pts[0].z) + 0.75, this.pts[0].z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(d.x / 2 - 0.05, 0.55, d.z / 2 - 0.06).setTranslation(0, 0.1, 0), this.body);
    this.i = 1; this.x = this.pts[0].x; this.z = this.pts[0].z;
    this.heading = Math.atan2(this.pts[1].z - this.z, this.pts[1].x - this.x);
    this.speed = 0; this.going = false; this.done = false; this.wheel = 0;
    this.place();
  }
  go() { this.going = true; }
  get remaining() { // metres left along the route
    let s = Math.hypot(this.pts[this.i].x - this.x, this.pts[this.i].z - this.z);
    for (let k = this.i; k < this.pts.length - 1; k++) s += Math.hypot(this.pts[k + 1].x - this.pts[k].x, this.pts[k + 1].z - this.pts[k].z);
    return s;
  }
  update(dt) {
    if (!this.going || this.done) { this.place(); return; }
    // next waypoint
    while (this.i < this.pts.length - 1 && Math.hypot(this.pts[this.i].x - this.x, this.pts[this.i].z - this.z) < 4) this.i++;
    const p = this.pts[this.i];
    if (this.i === this.pts.length - 1 && Math.hypot(p.x - this.x, p.z - this.z) < 5) { this.done = true; this.speed = 0; return; }
    let dh = Math.atan2(p.z - this.z, p.x - this.x) - this.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    this.heading += Math.max(-2.2 * dt, Math.min(2.2 * dt, dh));
    // look ahead for the sharpest turn in the next ~40 m and brake for it
    let turn = Math.abs(dh), s = 0;
    for (let k = this.i; k < this.pts.length - 2 && s < 40; k++) {
      const a = this.pts[k], b = this.pts[k + 1], c = this.pts[k + 2];
      let t = Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x); while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI;
      turn = Math.max(turn, Math.abs(t) * (1 - s / 50)); s += Math.hypot(b.x - a.x, b.z - a.z);
    }
    const T = RACE_TUNE, want = turn > 0.35 ? Math.max(T.corner, T.vmax * (1 - turn * 0.9)) : T.vmax;
    this.speed += Math.max(-T.brake * dt, Math.min(T.accel * dt, want - this.speed));
    this.x += Math.cos(this.heading) * this.speed * dt; this.z += Math.sin(this.heading) * this.speed * dt;
    this.wheel += this.speed * dt / 0.36;
    this.place();
  }
  place() {
    const fx = Math.cos(this.heading), fz = Math.sin(this.heading);
    const hf = this.H(this.x + fx * 1.4, this.z + fz * 1.4), hb = this.H(this.x - fx * 1.4, this.z - fz * 1.4), y = (hf + hb) / 2 + 0.75;
    _q.setFromEuler(_e.set(0, -this.heading, Math.atan2(hf - hb, 2.8), 'YXZ'));
    this.body.setNextKinematicTranslation({ x: this.x, y, z: this.z }); this.body.setNextKinematicRotation(_q);
    this.mesh.position.set(this.x, y, this.z); this.mesh.quaternion.copy(_q);
    const ud = this.mesh.userData; if (ud.wheels) ud.wheels.forEach(w => { w.w.rotation.z = -this.wheel; });
  }
  dispose() { this.scene.remove(this.mesh); this.world.removeRigidBody(this.body); }
}
