// Low-poly human shared by pedestrians (instanced, people.js) and the player on foot (main.js).
// Local frame: +X forward, +Y up, +Z to the person's right, feet on y = 0, about 1.75 m tall.
// Every part is its own geometry so it can be instanced and coloured separately; vertex colours carry the
// fixed details (shoes, lips/brows), white areas take the per-person colour.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const white = new THREE.Color('#ffffff');
function tint(g, color = white) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const merge = gs => mergeGeometries(gs.map(g => (g.index ? g.toNonIndexed() : g)));
// lathe from [radius, y] pairs, squashed front-to-back (depth = fraction of width)
const lathe = (pts, depth, seg = 8) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(depth, 1, 1);
const limb = (r0, r1, len, seg = 6) => new THREE.CylinderGeometry(r0, r1, len, seg, 1, false).translate(0, -len / 2, 0);

// joint positions (body frame)
export const J = { hip: 0.87, hipZ: 0.095, thigh: 0.44, shin: 0.42, shoulder: 1.4, shoulderZ: 0.218, upper: 0.29, fore: 0.25, neck: 1.46 };

export function humanGeos() {
  const torso = tint(lathe([[0.15, 0.95], [0.145, 1.08], [0.155, 1.22], [0.195, 1.36], [0.2, 1.41], [0.12, 1.47], [0.055, 1.49], [0.001, 1.5]], 0.62));
  const hips = tint(lathe([[0.001, 0.8], [0.13, 0.81], [0.165, 0.88], [0.155, 0.98], [0.001, 0.99]], 0.66));
  const skirt = tint(lathe([[0.001, 0.98], [0.16, 0.98], [0.2, 0.8], [0.25, 0.56], [0.001, 0.55]], 0.78));
  // head: neck, skull, nose; brows, eyes and mouth as small dark boxes
  const head = merge([
    tint(new THREE.CylinderGeometry(0.048, 0.055, 0.12, 6, 1, true).translate(0, 0.05, 0)),
    tint(new THREE.SphereGeometry(0.105, 8, 6).scale(1.0, 1.18, 0.9).translate(0.005, 0.18, 0)),
    tint(new THREE.BoxGeometry(0.05, 0.05, 0.03).translate(0.1, 0.17, 0)),
    tint(new THREE.BoxGeometry(0.012, 0.012, 0.07).translate(0.098, 0.105, 0), '#7a3f36'),
    tint(new THREE.BoxGeometry(0.01, 0.012, 0.115).translate(0.093, 0.215, 0), '#3a2a20'),
    tint(new THREE.BoxGeometry(0.01, 0.018, 0.018).translate(0.095, 0.19, 0.04), '#1c1a1a'), tint(new THREE.BoxGeometry(0.01, 0.018, 0.018).translate(0.095, 0.19, -0.04), '#1c1a1a'),
  ]);
  // hair caps sit on the skull (head pivot = neck base)
  const capS = new THREE.SphereGeometry(0.113, 8, 3, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1.03, 1.15, 0.96).translate(-0.01, 0.222, 0);
  const hairS = tint(merge([capS, new THREE.BoxGeometry(0.07, 0.12, 0.19).translate(-0.075, 0.19, 0)]));
  const hairL = tint(merge([capS.clone(), new THREE.BoxGeometry(0.07, 0.3, 0.21).translate(-0.075, 0.07, 0), new THREE.BoxGeometry(0.1, 0.22, 0.03).translate(-0.02, 0.11, 0.1), new THREE.BoxGeometry(0.1, 0.22, 0.03).translate(-0.02, 0.11, -0.1)]));
  const thigh = tint(limb(0.085, 0.062, J.thigh));
  const shin = merge([tint(limb(0.06, 0.045, J.shin - 0.05)), tint(new THREE.BoxGeometry(0.25, 0.075, 0.1).translate(0.045, -J.shin + 0.0375, 0), '#2a2420')]);
  const arm = tint(limb(0.056, 0.047, J.upper));
  const fore = merge([tint(limb(0.044, 0.036, J.fore)), tint(new THREE.BoxGeometry(0.045, 0.1, 0.075).translate(0, -J.fore - 0.045, 0))]);
  return { torso, hips, skirt, head, hairS, hairL, thighL: thigh, thighR: thigh, shinL: shin, shinR: shin, armL: arm, armR: arm, foreL: fore, foreR: fore };
}
export const PARTS = ['torso', 'hips', 'skirt', 'head', 'hairS', 'hairL', 'thighL', 'thighR', 'shinL', 'shinR', 'armL', 'armR', 'foreL', 'foreR'];

export const SHIRTS = ['#2b6cb0', '#c0392b', '#27ae60', '#e5c33a', '#8e44ad', '#ecf0f1', '#34495e', '#e67e22', '#16a085', '#7f8c8d', '#2c3e50', '#b9473a', '#c2185b', '#5d4037', '#d8d2c4', '#3d5a80'];
export const PANTS = ['#2d2d35', '#1f3a5f', '#3e3e3e', '#4b3b2b', '#22313f', '#5b5b5b', '#2e4a2e', '#34558b', '#8a7a62'];
export const SKIRTS = ['#1f3a5f', '#7b2d3a', '#2d2d35', '#556b2f', '#8e6c8a', '#3d5a80'];
export const SKIN = ['#e0b48c', '#d5a27a', '#f0c9a4', '#c8956b', '#e8bea0', '#dcae88'];
export const HAIR = ['#2b1d14', '#3b2a1e', '#1a1512', '#5a3d25', '#8a6a3f', '#b89a6a', '#6b5e55'];
const GREY = ['#a7a29b', '#c9c5be', '#8e8984'];

// random look; R() in [0,1)
export function randomLook(R) {
  const pick = a => a[Math.floor(R() * a.length)];
  const woman = R() < 0.5, old = R() < 0.25;
  const skin = pick(SKIN), skirt = woman && R() < 0.45;
  return {
    woman, old, skirt, longHair: woman && R() < 0.7, bald: !woman && old && R() < 0.4,
    shirt: pick(SHIRTS), pants: skirt ? skin : pick(PANTS), skirtCol: pick(SKIRTS), skin, hair: old ? pick(GREY) : pick(HAIR),
    scale: (woman ? 0.93 : 1.0) * (0.95 + R() * 0.1), speed: old ? 0.7 + R() * 0.3 : 1 + R() * 0.6,
  };
}
export function partColour(look, k) {
  if (k === 'torso' || k === 'armL' || k === 'armR') return look.shirt;
  if (k === 'hips') return look.skirt ? look.skirtCol : look.pants;
  if (k === 'skirt') return look.skirtCol;
  if (k === 'thighL' || k === 'thighR' || k === 'shinL' || k === 'shinR') return look.pants;
  if (k === 'hairS' || k === 'hairL') return look.hair;
  return look.skin;
}
export function partVisible(look, k) {
  if (k === 'skirt') return look.skirt;
  if (k === 'hairS') return !look.longHair && !look.bald;
  if (k === 'hairL') return look.longHair;
  return true;
}

// local matrices of every part for a pose. walk: stride phase (radians) or null when standing;
// wave: extra arm swing (swimming/idle gestures)
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _r = new THREE.Matrix4();
const at = (m, x, y, z, rz) => m.makeRotationZ(rz).setPosition(x, y, z);
export function pose(out, walk, wave = 0, stride = 1) {
  const s = walk == null ? 0 : Math.sin(walk), c = walk == null ? 0 : Math.cos(walk), k = walk == null ? 0 : 1;
  const sw = 0.5 * stride * k;
  out.torso.makeTranslation(0, 0, 0); out.hips.makeTranslation(0, 0, 0); out.skirt.makeTranslation(0, 0, 0);
  out.head.makeRotationZ(-0.04 * k).setPosition(0, J.neck, 0);
  out.hairS.copy(out.head); out.hairL.copy(out.head);
  for (const [side, ph] of [['L', 1], ['R', -1]]) {
    const z = (side === 'L' ? -1 : 1);
    const th = ph * s * sw, knee = -(0.12 + Math.max(0, ph * c) * 0.75 * stride) * k; // knee bends while the leg swings forward
    at(out['thigh' + side], 0, J.hip, z * J.hipZ, th);
    out['shin' + side].multiplyMatrices(out['thigh' + side], at(_a, 0, -J.thigh, 0, knee));
    const sh = -ph * s * 0.45 * stride * k + (side === 'L' ? wave : -wave), elbow = 0.18 + 0.25 * k + Math.max(0, -sh) * 0.3;
    at(out['arm' + side], 0, J.shoulder, z * J.shoulderZ, sh); _r.makeRotationX(-z * 0.07); out['arm' + side].multiply(_r);
    out['fore' + side].multiplyMatrices(out['arm' + side], at(_b, 0, -J.upper, 0, elbow));
  }
  return out;
}
export function newPose() { const o = {}; for (const k of PARTS) o[k] = new THREE.Matrix4(); return o; }
