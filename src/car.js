// Car meshes and the player's Rapier ray-cast vehicle.
// Vehicle local frame: +X forward, +Y up, +Z right.
import * as THREE from 'three';
import { cloneCar } from './carmodels.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
// wrap a loaded car model: ground at -groundOffset (body origin height), small lamp glows for the night
export function dressModel(model, groundOffset, lod = false) {
  // +0.2: roads are drawn ~0.2 m above the physical terrain, keep the tyres on the asphalt
  const d = model.dims;
  let proxy = null;
  if (lod && !model.low) { // fallback stand-in: scaled-down procedural car in the model paint colour
    proxy = makeCarMesh('#' + model.paint.getHexString(), { lite: true });
    proxy.scale.set(d.x / 4.3, Math.min(1.1, d.y / 1.55), d.z / 1.9); proxy.position.y = 0.66 * Math.min(1.1, d.y / 1.55);
    proxy.traverse(o => { if (o.isMesh) o.castShadow = false; });
  }
  const g = new THREE.Group(), c = cloneCar(model, lod, proxy);
  c.position.y = -groundOffset + 0.2; g.add(c);
  const headMat = new THREE.MeshStandardMaterial({ color: '#fffbe6', emissive: '#fff3c4', emissiveIntensity: 0, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#7a0d0d', emissive: '#ff2020', emissiveIntensity: 0, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  // flat glow decals laid onto the body where the lamps are (found by ray-casting the model), so nothing sticks out
  for (const s of lampSpots(model)) {
    const m = new THREE.Mesh(s.front ? HEAD_GEO : TAIL_GEO, s.front ? headMat : tailMat);
    m.position.copy(s.p).add(c.position); m.lookAt(m.position.clone().add(s.n)); g.add(m);
  }
  g.userData = { headMat, tailMat, dims: d, name: model.name };
  return g;
}

const HEAD_GEO = new THREE.CircleGeometry(0.085, 12), TAIL_GEO = new THREE.PlaneGeometry(0.17, 0.08);
// lamp positions on the model's own surface, cached per model: rays from in front of / behind the car at lamp height
function lampSpots(model) {
  if (model.lampSpots) return model.lampSpots;
  const d = model.dims, ray = new THREE.Raycaster(), out = [];
  const meshes = []; model.tmpl.updateMatrixWorld(true); model.tmpl.traverse(o => { if (o.isMesh) meshes.push(o); });
  const nm = new THREE.Matrix3();
  for (const front of [true, false]) for (const sz of [-1, 1]) {
    const dir = new THREE.Vector3(front ? -1 : 1, 0, 0);
    let best = null;
    for (const fy of [0.42, 0.47, 0.37, 0.52]) {
      ray.set(new THREE.Vector3((front ? 1 : -1) * (d.x / 2 + 1), d.y * fy, sz * (d.z / 2 - 0.3)), dir);
      const h = ray.intersectObjects(meshes, false)[0];
      if (h && h.face) { best = h; break; }
    }
    if (!best) continue;
    const n = best.face.normal.clone().applyMatrix3(nm.getNormalMatrix(best.object.matrixWorld)).normalize();
    if (n.dot(dir) > 0) n.negate();
    if (Math.abs(n.x) < 0.35) n.set(-dir.x, 0, 0); // grazing hit: just face along the car
    out.push({ front, p: best.point.clone().addScaledVector(n, 0.012), n });
  }
  return (model.lampSpots = out);
}

export const CAR_COLORS = ['#c0392b', '#2e86c1', '#f1c40f', '#ecf0f1', '#27ae60', '#7f8c8d', '#8e44ad', '#d35400', '#1c2833', '#a3e4d7'];

export function makeCarMesh(color, opts = {}) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1d2228', roughness: 0.3, metalness: 0.2 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 1.85), paint); body.position.y = 0.15; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 1.65), paint); cabin.position.set(-0.25, 0.82, 0); g.add(cabin);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.5, 1.68), dark); glass.position.set(-0.25, 0.82, 0); g.add(glass);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.25, 1.8), dark); bumperF.position.set(2.12, -0.1, 0); g.add(bumperF);
  const bumperR = bumperF.clone(); bumperR.position.x = -2.12; g.add(bumperR);
  const headMat = new THREE.MeshStandardMaterial({ color: '#fffbe6', emissive: '#fff3c4', emissiveIntensity: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#7a0d0d', emissive: '#ff2020', emissiveIntensity: 0.2 });
  for (const z of [-0.65, 0.65]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.4), headMat); h.position.set(2.11, 0.25, z); g.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.4), tailMat); t.position.set(-2.11, 0.25, z); g.add(t);
  }
  if (opts.taxi) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.25), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffcc00', emissiveIntensity: 0.6 })); s.position.set(-0.2, 1.25, 0); g.add(s); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  const wheels = [];
  const wgeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14).rotateX(Math.PI / 2);
  const wmat = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.9 });
  const hub = new THREE.MeshStandardMaterial({ color: '#aaa', metalness: 0.7, roughness: 0.3 });
  for (const [x, z] of [[1.35, -0.9], [1.35, 0.9], [-1.35, -0.9], [-1.35, 0.9]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, -0.3, z);
    const w = new THREE.Mesh(wgeo, wmat); w.castShadow = true;
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.3), hub); w.add(hb);
    pivot.add(w); g.add(pivot); wheels.push({ pivot, w });
  }
  g.userData = { headMat, tailMat, wheels };
  return g;
}

let HEAD = null;
export class PlayerCar {
  constructor(RAPIER, world, scene, pos, yaw, model = null, yOff = 1.2) {
    this.RAPIER = RAPIER; this.world = world; this.scene = scene;
    // LOD copy: the full model only within ~28 m, the light copies beyond (loose cars knocked around in a crash)
    this.mesh = model ? dressModel(model, 0.83, true) : makeCarMesh('#c0392b'); scene.add(this.mesh);
    const dims = model ? model.dims : new THREE.Vector3(4.2, 1.4, 1.85);
    const hl = dims.x / 2, hw = dims.z / 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y + yOff, pos.z).setRotation(q)
      .setLinearDamping(0.12).setAngularDamping(0.8).setCanSleep(false).setCcdEnabled(true)); // CCD: no driving through things at speed
    this.collider = world.createCollider(RAPIER.ColliderDesc.cuboid(hl - 0.05, 0.4, hw - 0.06).setTranslation(0, 0.1, 0).setDensity((this.mass = model?.mass || 1000) / ((2 * hl - 0.1) * 0.8 * (2 * hw - 0.12))).setFriction(0.3).setRestitution(0.1), this.body);
    this.mk = this.mass / 1250; // engine and brakes were tuned on a 1250 kg car: scale them so every car drives alike
    this.vc = world.createVehicleController(this.body);
    const ax = hl - Math.max(0.55, hl * 0.32), tr = hw - 0.18;
    this.wheelPos = [[ax, -tr], [ax, tr], [-ax, -tr], [-ax, tr]];
    for (const [x, z] of this.wheelPos) {
      this.vc.addWheel({ x, y: -0.15, z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, 0.4, 0.36);
    }
    for (let i = 0; i < 4; i++) {
      this.vc.setWheelSuspensionStiffness(i, 28);
      this.vc.setWheelSuspensionCompression(i, 2.6);
      this.vc.setWheelSuspensionRelaxation(i, 3.2);
      this.vc.setWheelMaxSuspensionTravel(i, 0.3);
      this.vc.setWheelFrictionSlip(i, 3.2);
      this.vc.setWheelSideFrictionStiffness(i, 1.0);
      this.vc.setWheelMaxSuspensionForce(i, 60000 * Math.max(1, this.mk));
    }
    this.steer = 0; this.power = model?.power || 1; // a few models pull harder (Niva)
    this.vmax = model?.vmax || 42 * Math.sqrt(this.power); // top speed (m/s) where the engine force has faded out
    this.prevPos = new THREE.Vector3(pos.x, pos.y + yOff, pos.z); this.model = model; this.key = model?.key; this.prevQuat = q.clone();
    this.tune = { hbSlip: 1.1, hbBrake: 10, maxYawRate: 2.6 };
    this.hl = hl;
  }
  // one headlight for the whole game, on the car the player drives: every extra light in the scene costs every
  // pixel, and adding one recompiles all shaders (a long stutter)
  // (the light always stays in the scene and visible, it only follows the current car; intensity 0 by day / on foot)
  takeHeadlight() {
    if (!HEAD) { HEAD = new THREE.SpotLight('#fff4d6', 0, 80, 0.55, 0.5, 1.2); this.scene.add(HEAD, HEAD.target); }
    HEAD.userData.car = this;
  }
  // the car the player drives wears the full model; every other car the lighter mid-detail one
  setFull(full) {
    if (!this.model || !!this.full === !!full) return;
    this.full = !!full;
    const old = this.mesh, m = dressModel(this.model, 0.83, !full);
    m.position.copy(old.position); m.quaternion.copy(old.quaternion); m.visible = old.visible;
    this.scene.remove(old); this.scene.add(m); this.mesh = m;
  }
  speed() { return this.vc.currentVehicleSpeed(); }
  forward() { const r = this.body.rotation(); return new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)); }
  update(dt, input, occupied) {
    // remember the pose before this physics step so rendering can interpolate between steps
    const t0 = this.body.translation(), r0 = this.body.rotation();
    this.prevPos.set(t0.x, t0.y, t0.z); this.prevQuat.set(r0.x, r0.y, r0.z, r0.w);
    const v = this.speed();
    let throttle = 0, brake = 0;
    if (occupied) {
      if (input.fwd) { if (v < -0.5) brake = 1; else throttle = 1; }
      if (input.back) { if (v > 0.5) brake = 1; else throttle = -0.55; }
    } else brake = 0.3;
    const steerTarget = occupied ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;
    const maxSteer = 0.6 / (1 + Math.abs(v) * 0.045);
    this.steer += (steerTarget * maxSteer - this.steer) * Math.min(1, dt * 7);
    const engine = throttle * 5400 * this.mk * this.power * Math.max(0, 1 - Math.max(0, v) / this.vmax); // fades out towards ~150 km/h (tractors ~32)
    const hb = occupied && input.handbrake;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      this.vc.setWheelSteering(i, front ? this.steer : 0);
      this.vc.setWheelEngineForce(i, front ? 0 : engine);
      this.vc.setWheelBrake(i, (brake * 28 + (!front && hb ? this.tune.hbBrake : 0)) * this.mk);
      // drift: rear tyres lose grip under handbrake (and a little under full throttle at speed)
      const slip = !front ? (hb ? this.tune.hbSlip : (throttle > 0 && Math.abs(this.steer) > 0.25 && v > 12 ? 2.2 : 3.2)) : 3.4;
      this.vc.setWheelFrictionSlip(i, slip);
    }
    this.vc.updateVehicle(dt);
    // keep slides controllable: clamp yaw rate
    const av = this.body.angvel(), m = this.tune.maxYawRate;
    if (Math.abs(av.y) > m) this.body.setAngvel({ x: av.x, y: Math.sign(av.y) * m, z: av.z }, true);
  }
  sync(nightK, alpha = 1) {
    const t = this.body.translation(), r = this.body.rotation();
    this.mesh.position.copy(this.prevPos).lerp(_v.set(t.x, t.y, t.z), alpha);
    this.mesh.quaternion.copy(this.prevQuat).slerp(_q.set(r.x, r.y, r.z, r.w), alpha);
    const wheels = this.mesh.userData.wheels;
    if (wheels) for (let i = 0; i < 4; i++) {
      const sl = this.vc.wheelSuspensionLength(i) ?? 0.4;
      wheels[i].pivot.position.y = -0.15 - sl;
      wheels[i].pivot.rotation.y = this.vc.wheelSteering(i) ?? 0;
      wheels[i].w.rotation.z = -(this.vc.wheelRotation(i) ?? 0);
    }
    if (HEAD && HEAD.userData.car === this) {
      this.mesh.updateMatrixWorld();
      HEAD.position.set(this.hl, 0.3, 0).applyMatrix4(this.mesh.matrixWorld); HEAD.target.position.set(15, -1.5, 0).applyMatrix4(this.mesh.matrixWorld);
      HEAD.intensity = this.hidden || !this.mesh.visible ? 0 : nightK * 60;
    }
    this.mesh.userData.headMat.emissiveIntensity = 0.2 + nightK * 3; this.mesh.userData.headMat.opacity = Math.min(1, nightK * 1.5);
    this.mesh.userData.tailMat.emissiveIntensity = 0.2 + nightK * 1.5; this.mesh.userData.tailMat.opacity = Math.min(1, nightK * 1.5);
  }
  destroy() {
    this.world.removeVehicleController(this.vc); this.world.removeRigidBody(this.body); this.scene.remove(this.mesh);
  }
  reset() {
    const t = this.body.translation(), f = this.forward(); const yaw = Math.atan2(-f.z, f.x);
    this.body.setTranslation({ x: t.x, y: t.y + 1.5, z: t.z }, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setRotation(q, true); this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevPos.set(t.x, t.y + 1.5, t.z); this.prevQuat.copy(q);
  }
}
