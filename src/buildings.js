// Houses, outbuildings and blocks raised from OSM footprints, styled after small-town south Serbia:
// mostly ground-floor (P) or P+1 houses, plastered in pale colours or left in bare brick/block,
// hipped clay-tile roofs, PVC windows with roller-shutter boxes, a front door with steps.
import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { makeShopKit } from './shops.js';

// ---------- buffers ----------
export class Buf {
  constructor() { this.pos = []; this.col = []; this.uv = []; }
  tri(a, b, c, color, ua, ub, uc) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
    if (ua) this.uv.push(...ua, ...ub, ...uc); else this.uv.push(0, 0, 0, 0, 0, 0);
  }
  quad(a, b, c, d, color, ua, ub, uc, ud) { this.tri(a, b, c, color, ua, ub, uc); this.tri(a, c, d, color, ua, uc, ud); }
  // oriented box: centre (x,y,z), half sizes along u (ux,uz), up, and v (perpendicular)
  box(x, y, z, ux, uz, hu, hh, hv, color) {
    const vx = -uz, vz = ux;
    const P = (s, t, r) => [x + ux * s * hu + vx * r * hv, y + t * hh, z + uz * s * hu + vz * r * hv];
    const c = [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)];
    const f = (a, b, cc, d, k) => this.quad(c[a], c[b], c[cc], c[d], k);
    f(4, 5, 6, 7, color); f(0, 1, 5, 4, color.clone().multiplyScalar(0.9)); f(2, 3, 7, 6, color.clone().multiplyScalar(0.9));
    f(1, 2, 6, 5, color.clone().multiplyScalar(0.8)); f(3, 0, 4, 7, color.clone().multiplyScalar(0.8));
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}

// Same API as Buf, but geometry is split into square tiles so the renderer can frustum-cull
// and distance-cull each tile instead of drawing the whole town every frame (and twice with shadows).
export const CHUNK = 300;
export const chunkMeshes = [];
export class ChunkedBuf extends Buf {
  constructor() { super(); this.tiles = new Map(); this.cur = null; }
  at(x, z) {
    const k = Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
    if (!this.tiles.has(k)) this.tiles.set(k, new Buf());
    this.cur = this.tiles.get(k); return this;
  }
  tri(...args) { (this.cur || this.at(0, 0).cur).tri(...args); }
  addTo(scene, material, cast = true, receive = true) {
    for (const buf of this.tiles.values()) {
      if (!buf.pos.length) continue;
      const m = new THREE.Mesh(buf.geometry(), material); m.castShadow = cast; m.receiveShadow = receive;
      scene.add(m); chunkMeshes.push(m);
    }
  }
}

// instanced meshes split per tile; fill(i, item, matrix, color) returns true when it set a colour
export function chunkedInstances(scene, items, geo, mat, fill, { cast = true, receive = false } = {}) {
  const tiles = new Map();
  for (const it of items) { const k = Math.floor(it[0] / CHUNK) + ',' + Math.floor(it[1] / CHUNK); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(it); }
  const m4 = new THREE.Matrix4(), c = new THREE.Color(), out = [];
  for (const list of tiles.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { if (fill(it, m4, c, im, i)) im.setColorAt(i, c); im.setMatrixAt(i, m4); });
    im.computeBoundingSphere(); im.castShadow = cast; im.receiveShadow = receive;
    scene.add(im); chunkMeshes.push(im); out.push(im);
  }
  return out;
}

const polyArea = r => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function isConvex(r) {
  let sign = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], c = r[(i + 2) % r.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-6) continue;
    const s = Math.sign(cr); if (sign && s !== sign) return false; sign = s;
  }
  return true;
}

// ---------- textures ----------
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }

// atlas: 4 columns x 4 rows of 3.2 m x 3.0 m modules, 40 px per metre (128 x 120 px per module)
const MW = 128, MH = 120;
function drawBrick(g, w, h) {
  g.fillStyle = '#b9b2a6'; g.fillRect(0, 0, w, h); // mortar
  const bw = 10, bh = 7.6;
  for (let row = 0, y = 0; y < h; row++, y += bh) for (let x = -(row % 2) * bw / 2; x < w; x += bw) {
    const l = 0.85 + Math.random() * 0.3; g.fillStyle = `rgb(${Math.round(172 * l)},${Math.round(82 * l)},${Math.round(52 * l)})`;
    g.fillRect(x + 0.6, y + 0.6, bw - 1.2, bh - 1.2);
  }
}
function houseAtlas(brick) {
  const W = MW * 4, H = MH * 4;
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  if (brick) drawBrick(g, W, H);
  else { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.04})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  // window layouts per atlas row (1 = window, 2 = wide window, 0 = blank wall)
  const layouts = [[1, 0, 1, 1], [2, 0, 1, 0], [1, 1, 0, 1], [0, 1, 2, 1]];
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const kind = layouts[row][col]; if (!kind) continue;
    const x0 = col * MW, y0 = row * MH;
    const ww = kind === 2 ? 76 : 50, wh = 56, wx = x0 + (MW - ww) / 2, wy = y0 + MH - 36 - wh; // sill at ~0.9 m
    if (brick) { g.fillStyle = '#d9d2c4'; g.fillRect(wx - 3, wy - 14, ww + 6, wh + 20); } // concrete lintel/frame
    g.fillStyle = '#f7f7f4'; g.fillRect(wx - 3, wy - 12, ww + 6, 10); // roller-shutter box
    g.fillStyle = '#fbfbf8'; g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4); // PVC frame
    g.fillStyle = '#33424e'; g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4); // glass
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(wx + 4, wy + 4, ww / 3, wh - 8); // reflection
    g.fillStyle = '#fbfbf8'; g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); // mullion
    // roller shutter partly lowered
    const down = Math.random() < 0.6 ? Math.random() * 0.7 : 0;
    const sh = (wh - 4) * down;
    if (sh > 0) { for (let y = 0; y < sh; y += 3) { g.fillStyle = y % 6 ? '#d8d2c2' : '#c5bfaf'; g.fillRect(wx + 2, wy + 2 + y, ww - 4, 3); } }
    g.fillStyle = '#c8c4bb'; g.fillRect(wx - 5, wy + wh + 2, ww + 10, 4); // sill
    if (Math.random() < 0.45) {
      ge.fillStyle = ['#ffcf7a', '#ffe0a0', '#ffc060', '#d6e6ff'][Math.floor(Math.random() * 4)];
      ge.fillRect(wx + 2, wy + 2 + sh, ww - 4, wh - 4 - sh);
      ge.fillStyle = '#000'; ge.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    }
  }
  return { map: tex(c), emi: tex(e) };
}
// the same wall without windows: a house with a street facade layout gets real openings instead
function plainWall(brick) {
  const W = MW * 4, H = MH * 4, [c, g] = canvas(W, H);
  if (brick) drawBrick(g, W, H);
  else { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.04})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } }
  return tex(c);
}
function blockAtlas() { // socialist-era apartment block: dense windows + balconies
  const W = MW * 4, H = MH * 4;
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x0 = col * MW, y0 = row * MH, ww = 60, wh = 60, wx = x0 + 34, wy = y0 + 22;
    g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(x0, y0 + MH - 5, MW, 5);
    g.fillStyle = '#2f3c47'; g.fillRect(wx, wy, ww, wh); g.fillStyle = '#eee'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    if (col % 2 === 1) { g.fillStyle = '#9a958c'; g.fillRect(x0 + 10, wy + wh - 18, MW - 20, 38); g.fillStyle = '#7d786f'; g.fillRect(x0 + 10, wy + wh - 18, MW - 20, 4); } // balcony
    if (Math.random() < 0.5) { ge.fillStyle = '#ffd890'; ge.fillRect(wx, wy, ww, col % 2 ? wh - 18 : wh); }
  }
  return { map: tex(c), emi: tex(e) };
}
function publicAtlas() { // school / offices: wide window bands with white frames, no balconies
  const W = MW * 4, H = MH * 4;
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x0 = col * MW, y0 = row * MH, wx = x0 + 10, wy = y0 + 24, ww = MW - 20, wh = 64;
    g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x0, y0 + MH - 6, MW, 6);
    g.fillStyle = '#f4f4f0'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
    g.fillStyle = '#3a4a56'; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#f4f4f0'; for (let k = 1; k < 3; k++) g.fillRect(wx + (ww * k) / 3 - 2, wy, 4, wh); g.fillRect(wx, wy + 18, ww, 3);
    g.fillStyle = '#c8c4bb'; g.fillRect(wx - 4, wy + wh + 3, ww + 8, 4);
    if (Math.random() < 0.35) { ge.fillStyle = '#e8f0ff'; ge.fillRect(wx, wy, ww, wh); }
  }
  return { map: tex(c), emi: tex(e) };
}
function roofTileTex() { // clay tiles ("crep"): 1 m x 1 m, 5 columns x 3 rows, greyscale to be tinted
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
    const x = col * 25.6 + (row % 2) * 12.8, y = row * 42.7, l = 200 + Math.random() * 55;
    const grd = g.createLinearGradient(x, 0, x + 25.6, 0);
    grd.addColorStop(0, `rgb(${l * 0.7},${l * 0.7},${l * 0.7})`); grd.addColorStop(0.5, `rgb(${l},${l},${l})`); grd.addColorStop(1, `rgb(${l * 0.65},${l * 0.65},${l * 0.65})`);
    g.fillStyle = grd; g.fillRect(x, y, 25.6, 42.7); g.fillRect(x - 128, y, 25.6, 42.7);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + 39, 25.6, 3.7); g.fillRect(x - 128, y + 39, 25.6, 3.7);
  }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(40,40,20,${Math.random() * 0.12})`; g.fillRect(Math.random() * 128, Math.random() * 128, 3, 3); }
  return tex(c);
}

// ---------- builder ----------
const FLOOR = 3, MOD = 3.2, PLINTH = 0.6;
export function buildBuildings(data, scene, RAPIER, world, fixed, inB, rnd, mark, Hf = () => 0, RI = null) {
  const kit = makeShopKit(ChunkedBuf);
  const H = houseAtlas(false), B = houseAtlas(true), A = blockAtlas(), PU = publicAtlas(), roofTex = roofTileTex();
  const mk = (t, extra = {}) => new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emi, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide, ...extra });
  const mats = { house: mk(H), brick: mk(B), block: mk(A), pub: mk(PU) };
  const wallP = { house: new THREE.MeshStandardMaterial({ map: plainWall(false), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    brick: new THREE.MeshStandardMaterial({ map: plainWall(true), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }) };
  // window glass of street facades: some panes light up at night (emissive), the rest stay dark
  const glassLitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.4, emissive: new THREE.Color('#ffc870'), emissiveIntensity: 0, side: THREE.DoubleSide });
  const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.4, side: THREE.DoubleSide });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  const plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const bufs = { house: new ChunkedBuf(), brick: new ChunkedBuf(), block: new ChunkedBuf(), pub: new ChunkedBuf() }, roof = new ChunkedBuf(), plain = new ChunkedBuf();
  const pbufs = { house: new ChunkedBuf(), brick: new ChunkedBuf() }, glassLit = new ChunkedBuf(), glass = new ChunkedBuf();
  const allBufs = [...Object.values(bufs), ...Object.values(pbufs), glassLit, glass, roof, plain];
  const plotByHouse = new Map(); (data.plots || []).forEach(p => plotByHouse.set(p.h, p));

  const plinthCol = new THREE.Color('#8f897e'), flatRoofCol = new THREE.Color('#8f8b84'), chimneyCol = new THREE.Color('#9a5a40');
  const DOORS = ['#5a3a22', '#6b4426', '#f2f2ee', '#3d2a1c', '#7a5230'].map(c => new THREE.Color(c));
  const white = new THREE.Color('#ffffff'), GLASS = new THREE.Color('#3b4954'), SHOPGLASS = new THREE.Color('#2e3d48');
  const OW = { w: 1.2, n: 0.6, W: 2.0, a: 1.2, d: 1.0, D: 1.6, b: 0.9, s: 2.6, g: 2.5, '-': 1.0 };
  // one floor of the street facade: tokens left to right as seen from the street -> centres measured from ring vertex a
  function layoutRow(str, len) {
    const toks = [...str].filter(t => OW[t]); if (!toks.length) return [];
    const margin = Math.min(0.4, len * 0.05), avail = len - 2 * margin, sum = toks.reduce((q, t) => q + OW[t], 0);
    const k = Math.min(1, avail * 0.88 / sum), gap = (avail - sum * k) / (toks.length + 1), out = [];
    let x = margin + gap;
    for (const t of toks) { const w = OW[t] * k; if (t !== '-') out.push({ t, w, s: len - (x + w / 2) }); x += w + gap; }
    return out;
  }

  // roof face with tile UVs: eave edge a->b, ridge points follow; u along eave, v up the slope
  function roofTri(p, q, r, color, ex, ez) {
    const nx = -ez, nz = ex, base = p;
    const uv = v => {
      const d = (v[0] - base[0]) * nx + (v[2] - base[2]) * nz, dy = v[1] - base[1];
      return [v[0] * ex + v[2] * ez, Math.hypot(d, dy)];
    };
    roof.tri(p, q, r, color, uv(p), uv(q), uv(r));
  }
  function roofQuad(a, b, c, d, color, ex, ez) { roofTri(a, b, c, color, ex, ez); roofTri(a, c, d, color, ex, ez); }

  function hipRoof(ob, h, rc, overhang, pitch, gable, wallBuf, fc) {
    const L = ob.L + 2 * overhang, W = ob.W + 2 * overhang, rh = Math.min(W * pitch, 4.2);
    const P = (s, t, y) => [ob.cx + ob.ux * s - ob.uz * t, y, ob.cz + ob.uz * s + ob.ux * t];
    const c1 = P(-L / 2, -W / 2, h), c2 = P(L / 2, -W / 2, h), c3 = P(L / 2, W / 2, h), c4 = P(-L / 2, W / 2, h);
    const rl = gable ? L / 2 : Math.max(0, L / 2 - W / 2 * 0.9), r1 = P(-rl, 0, h + rh), r2 = P(rl, 0, h + rh);
    roofQuad(c1, c2, r2, r1, rc, ob.ux, ob.uz);
    roofQuad(c3, c4, r1, r2, rc.clone().multiplyScalar(0.86), -ob.ux, -ob.uz);
    if (!gable) {
      roofTri(c2, c3, r2, rc.clone().multiplyScalar(0.93), -ob.uz, ob.ux);
      roofTri(c4, c1, r1, rc.clone().multiplyScalar(0.93), ob.uz, -ob.ux);
    } else if (wallBuf) { // gable-end triangles in facade colour
      const g1 = P(-ob.L / 2, -ob.W / 2, h), g2 = P(-ob.L / 2, ob.W / 2, h), g3 = P(-ob.L / 2, 0, h + rh * (ob.W / W));
      const g4 = P(ob.L / 2, -ob.W / 2, h), g5 = P(ob.L / 2, ob.W / 2, h), g6 = P(ob.L / 2, 0, h + rh * (ob.W / W));
      plain.tri(g1, g2, g3, fc); plain.tri(g4, g5, g6, fc);
    }
    plain.quad(c1, c2, c3, c4, rc.clone().multiplyScalar(0.45)); // eave soffit
    return { rh, P };
  }


  function streetFacade(bd, r, fl, h, fc, Hf) {
    const i = bd.fx, a = r[i], c = r[(i + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 1.5) return null;
    const ex = (c[0] - a[0]) / len, ez = (c[1] - a[1]) / len, nx = ez, nz = -ex;
    const P = (s, y, d) => [a[0] + ex * s + nx * d, y, a[1] + ez * s + nz * d], KF = kit.frame(a, c);
    const rect = (buf, s0, s1, y0, y1, d, col) => buf.quad(P(s0, y0, d), P(s1, y0, d), P(s1, y1, d), P(s0, y1, d), col);
    const frame = new THREE.Color(bd.wf || '#f4f4f0'), trim = bd.tr ? new THREE.Color(bd.tr) : null;
    const scol = new THREE.Color(bd.sc || (bd.st === 'w' ? '#5a4632' : '#e4e0d6'));
    const door = bd.dc ? new THREE.Color(bd.dc) : DOORS[Math.floor(rnd() * DOORS.length)];
    const garage = new THREE.Color(bd.gcl || '#b9bcc0'), sill = new THREE.Color('#cfcac0');
    const ex2 = new Set(bd.ex || []);
    const pane = () => (rnd() < 0.4 ? glassLit : glass);
    let entrance = null;
    const window_ = (s, w, y0, y1, kind) => {
      if (trim) rect(plain, s - w / 2 - 0.14, s + w / 2 + 0.14, y0 - 0.14, y1 + 0.14, 0.01, trim);
      rect(plain, s - w / 2, s + w / 2, y0, y1, 0.02, frame);
      const wu = bd.sp && y0 < fl + 1.5 && kind !== 'n' ? kit.unitAt(bd.sp, KF, s) : null;
      const g = pane(); if (wu && wu.glass && wu.glass !== 'none') kit.pane(KF, s - w / 2 + 0.07, s + w / 2 - 0.07, y0 + 0.07, y1 - 0.07, 0.03, wu); else rect(g, s - w / 2 + 0.07, s + w / 2 - 0.07, y0 + 0.07, y1 - 0.07, 0.03, GLASS);
      if (kind === 'a') { // arched top: a fan over the opening
        const R = w / 2, cy = y1, N = 6;
        for (let k = 0; k < N; k++) {
          const t0 = Math.PI * k / N, t1 = Math.PI * (k + 1) / N;
          plain.tri(P(s, cy, 0.02), P(s + Math.cos(t0) * R, cy + Math.sin(t0) * R, 0.02), P(s + Math.cos(t1) * R, cy + Math.sin(t1) * R, 0.02), frame);
          g.tri(P(s, cy, 0.03), P(s + Math.cos(t0) * (R - 0.07), cy + Math.sin(t0) * (R - 0.07), 0.03), P(s + Math.cos(t1) * (R - 0.07), cy + Math.sin(t1) * (R - 0.07), 0.03), GLASS);
        }
      }
      const bars = kind === 'W' ? 2 : kind === 'n' ? 0 : 1;
      for (let k = 1; k <= bars; k++) { const ms = s - w / 2 + w * k / (bars + 1); rect(plain, ms - 0.035, ms + 0.035, y0, y1, 0.035, frame); }
      if (kind !== 'b') plain.box(...P(s, y0 - 0.03, 0.07), ex, ez, w / 2 + 0.08, 0.03, 0.09, sill);
      const shut = bd.st === 'r' || (bd.st === 'm' && rnd() < 0.5) ? 'r' : bd.st === 'w' || (bd.st === 'm') ? 'w' : 'n';
      if (shut === 'r' && kind !== 'a') {
        rect(plain, s - w / 2 - 0.02, s + w / 2 + 0.02, y1, y1 + 0.2, 0.045, scol);
        const down = Math.max(0, Math.min(1, (bd.sd ?? 0.2) + (rnd() - 0.5) * 0.5)) * (kind === 'b' ? 0.6 : 1);
        if (down > 0.04) for (let y = y1, yEnd = y1 - down * (y1 - y0); y > yEnd + 0.01; y -= 0.1)
          rect(plain, s - w / 2 + 0.06, s + w / 2 - 0.06, Math.max(yEnd, y - 0.09), y, 0.04, scol.clone().multiplyScalar((y * 10 | 0) % 2 ? 0.93 : 1));
      } else if (shut === 'w' && kind !== 'n') {
        rect(plain, s - w, s - w / 2 - 0.03, y0, y1, 0.04, scol); rect(plain, s + w / 2 + 0.03, s + w, y0, y1, 0.04, scol);
      }
      if (ex2.has('fl') && kind === 'w' && rnd() < 0.5) {
        plain.box(...P(s, y0 + 0.1, 0.2), ex, ez, w / 2 - 0.05, 0.1, 0.1, new THREE.Color('#7a4a2a'));
        plain.box(...P(s, y0 + 0.28, 0.2), ex, ez, w / 2 - 0.08, 0.1, 0.12, new THREE.Color(rnd() < 0.5 ? '#c8304a' : '#d84a8a'));
      }
    };
    const rows = bd.fr, nFl = bd.l || 1;
    for (let f = 0; f < nFl; f++) {
      const str = rows[Math.min(f, rows.length - 1)]; if (str === undefined) continue;
      const yb = fl + f * FLOOR;
      for (const o of layoutRow(f >= rows.length && /[dDsg]/.test(str) ? str.replace(/[dD]/g, 'w').replace(/s/g, 'W').replace(/g/g, 'w') : str, len)) {
        const { t, w, s } = o;
        if (t === 'w' || t === 'W') window_(s, w, yb + 0.9, yb + 2.3, t);
        else if (t === 'n') window_(s, w, yb + 1.5, yb + 2.15, t);
        else if (t === 'a') window_(s, w, yb + 0.9, Math.min(yb + 2.3 - w / 2 + 0.2, yb + 2.3), t);
        else if (t === 'b') window_(s, w, yb + 0.02, yb + 2.3, t);
        else if (t === 'd' || t === 'D') {
          if (trim) rect(plain, s - w / 2 - 0.14, s + w / 2 + 0.14, yb, yb + 2.35, 0.01, trim);
          rect(plain, s - w / 2 - 0.06, s + w / 2 + 0.06, yb, yb + 2.26, 0.02, frame);
          rect(plain, s - w / 2, s + w / 2, yb, yb + 2.2, 0.03, door);
          if (t === 'D') { rect(pane(), s - w / 2 + 0.12, s - 0.06, yb + 0.9, yb + 2.05, 0.035, GLASS); rect(pane(), s + 0.06, s + w / 2 - 0.12, yb + 0.9, yb + 2.05, 0.035, GLASS); }
          else rect(glass, s - w / 2 + 0.2, s + w / 2 - 0.2, yb + 1.45, yb + 2.0, 0.035, GLASS);
          if (f === 0 && (!entrance || Math.abs(s - len / 2) < Math.abs(entrance.s - len / 2))) entrance = { i, s, w };
        } else if (t === 's') {
          rect(plain, s - w / 2 - 0.08, s + w / 2 + 0.08, yb + 0.1, yb + 2.7, 0.02, new THREE.Color('#5d6166'));
          const su = f === 0 && bd.sp ? kit.unitAt(bd.sp, KF, s) : null;
          if (su) kit.pane(KF, s - w / 2, s + w / 2, yb + 0.25, yb + 2.6, 0.03, su);
          else rect(pane(), s - w / 2, s + w / 2, yb + 0.25, yb + 2.6, 0.03, SHOPGLASS);
          for (let k = 1, n = Math.max(1, Math.round(w / 1.3)); k < n; k++) { const ms = s - w / 2 + w * k / n; rect(plain, ms - 0.03, ms + 0.03, yb + 0.25, yb + 2.6, 0.035, new THREE.Color('#5d6166')); }
          if (!bd.sp && (bd.sh || ex2.has('aw') || ex2.has('si'))) {
            if (ex2.has('aw') || rnd() < 0.5) {
              const aw = [new THREE.Color('#b8322a'), new THREE.Color('#2f6b3a'), new THREE.Color('#2c4f8a'), new THREE.Color('#d48a1e')][Math.floor(rnd() * 4)];
              plain.box(...P(s, yb + 2.85, 0.6), ex, ez, w / 2 + 0.15, 0.06, 0.6, aw);
            }
            plain.box(...P(s, yb + 3.05 > h - 0.1 ? h - 0.35 : yb + 3.05, 0.06), ex, ez, w / 2, 0.22, 0.03, new THREE.Color('#f4f4f0'));
          }
        } else if (t === 'g') {
          rect(plain, s - w / 2 - 0.06, s + w / 2 + 0.06, yb - 0.1, yb + 2.26, 0.02, frame);
          rect(plain, s - w / 2, s + w / 2, yb - 0.1, yb + 2.2, 0.03, garage);
          for (let y = yb + 0.45; y < yb + 2.2; y += 0.45) rect(plain, s - w / 2 + 0.05, s + w / 2 - 0.05, y - 0.02, y + 0.02, 0.035, garage.clone().multiplyScalar(0.8));
        }
      }
    }
    if (bd.bs) { // basement windows in the plinth
      const gy = Hf(a[0] + ex * len / 2 + nx, a[1] + ez * len / 2 + nz);
      if (fl - gy > 0.75) for (const o of layoutRow(bd.bs, len)) if (o.t !== 'd' && o.t !== 'g') {
        rect(plain, o.s - 0.35, o.s + 0.35, fl - 0.65, fl - 0.15, 0.02, frame); rect(glass, o.s - 0.3, o.s + 0.3, fl - 0.6, fl - 0.2, 0.03, GLASS);
      }
    }
    if (bd.bl && bd.bl[0] < nFl) { // balcony / terrace across part of the facade
      const [bf, from, to, kind, rc] = bd.bl, s0 = len * (1 - to), s1 = len * (1 - from), bw = s1 - s0, sm = (s0 + s1) / 2, by = fl + bf * FLOOR, dep = 1.2;
      const rail = new THREE.Color(rc);
      plain.box(...P(sm, by - 0.1, dep / 2), ex, ez, bw / 2, 0.12, dep / 2, new THREE.Color('#d8d4cc'));
      const fr = [[s0, dep, s1, dep], [s0, 0, s0, dep], [s1, 0, s1, dep]];
      for (const [sa, da, sb2, db] of fr) {
        const L = Math.hypot(sb2 - sa, db - da);
        const Q = (u, y) => P(sa + (sb2 - sa) * u, y, da + (db - da) * u);
        if (kind === 'concrete') { const m = Q(0.5, 0); plain.box(m[0], by + 0.5, m[2], ...(da === db ? [ex, ez, L / 2, 0.5, 0.06] : [nx, nz, L / 2, 0.5, 0.06]), fc); continue; }
        plain.quad(Q(0, by + 0.95), Q(1, by + 0.95), Q(1, by + 1.02), Q(0, by + 1.02), rail);
        if (kind === 'glass') { glass.quad(Q(0, by + 0.05), Q(1, by + 0.05), Q(1, by + 0.95), Q(0, by + 0.95), new THREE.Color('#6d8796')); continue; }
        const step = kind === 'balusters' ? 0.22 : 0.14, wb = kind === 'balusters' ? 0.05 : 0.012;
        for (let u = 0; u <= L; u += step) { const p0 = Q(u / L, 0); const d = da === db ? [ex, ez] : [nx, nz];
          plain.quad([p0[0] - d[0] * wb, by, p0[2] - d[1] * wb], [p0[0] + d[0] * wb, by, p0[2] + d[1] * wb], [p0[0] + d[0] * wb, by + 0.95, p0[2] + d[1] * wb], [p0[0] - d[0] * wb, by + 0.95, p0[2] - d[1] * wb], kind === 'balusters' ? rail : rail); }
      }
    }
    // small things on the facade
    const top = fl + (nFl - 1) * FLOOR;
    if (ex2.has('sa')) { const p = P(len * (0.15 + rnd() * 0.7), top + 2.6, 0.35); plain.box(p[0], p[1], p[2], nx, nz, 0.05, 0.3, 0.3, new THREE.Color('#d8d8d4')); }
    if (ex2.has('ac')) { const p = P(len * (0.2 + rnd() * 0.6), top + 2.55, 0.15); plain.box(p[0], p[1], p[2], ex, ez, 0.4, 0.27, 0.12, new THREE.Color('#ecece8')); }
    if (ex2.has('vi') && entrance) { // grapevine pergola in front of the entrance
      const gy = Hf(...[a[0] + ex * entrance.s + nx * 2, a[1] + ez * entrance.s + nz * 2]);
      plain.box(...P(entrance.s, fl + 2.45, 1.6), ex, ez, 1.8, 0.18, 1.5, new THREE.Color('#4f7a32'));
      for (const sx of [-1.6, 1.6]) { const p = P(entrance.s + sx, 0, 3.0); plain.box(p[0], (gy + fl + 2.4) / 2, p[2], ex, ez, 0.05, (fl + 2.4 - gy) / 2, 0.05, new THREE.Color('#6b5a44')); }
    }
    return entrance;
  }

  let count = 0;
  data.buildings.forEach((bd, bi) => {
    const r = bd.p; if (!r.some(inB)) return;
    count++;
    if (bd.lm) return; // landmarks (the church) are modelled on their own
    for (const b of allBufs) b.at(bd.o[0], bd.o[1]);
    kit.at(bd.o[0], bd.o[1]);
    const [ocx, ocz, oux, ouz, oL, oW] = bd.o;
    const ob = { cx: ocx, cz: ocz, ux: oux, uz: ouz, L: oL, W: oW };
    const area = Math.abs(polyArea(r)), rect = area / (oL * oW || 1);
    const fc = bd.b ? white.clone().multiplyScalar(0.92 + rnd() * 0.08) : new THREE.Color(bd.c);
    const rc = new THREE.Color(bd.r);
    const outb = bd.k === 'o', block = bd.k === 'a' || bd.k === 'p';
    // on a slope the house stands on a plinth: floor level just above the highest ground point,
    // walls continue down to the lowest one (the "sokla" is visible on the downhill side)
    let gmin = 1e9, gmax = -1e9; for (const p of r) { const y = Hf(p[0], p[1]); gmin = Math.min(gmin, y); gmax = Math.max(gmax, y); }
    { const y = Hf(ocx, ocz); gmin = Math.min(gmin, y); gmax = Math.max(gmax, y); }
    const y0 = gmin - 0.5, fl = outb ? gmax + 0.05 : Math.max(gmax + 0.2, gmin + PLINTH);
    const h = outb ? fl + 2.5 + rnd() * 0.4 : fl + bd.l * FLOOR - (bd.k === 'h' ? 0.2 : 0) + (bd.at ? 0.9 : 0);
    const buf = bd.k === 'p' ? bufs.pub : block ? bufs.block : bd.b ? bufs.brick : bufs.house;
    const vOff = Math.floor(rnd() * 4) / 4, uOff = Math.floor(rnd() * 4) / 4;
    let per = 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (outb) {
        // sheds / garages / summer kitchens: bare brick or grey render, no windows
        const col = bd.b ? new THREE.Color('#a8553a').multiplyScalar(0.9 + rnd() * 0.15) : new THREE.Color(bd.c).multiplyScalar(0.8);
        plain.quad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], h, c[1]], [a[0], h, a[1]], col);
      } else {
        plain.quad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], fl, c[1]], [a[0], fl, a[1]], bd.ac ? new THREE.Color(bd.ac) : plinthCol);
        // fit a whole number of window modules on each wall so windows are not cut in half
        const mods = Math.max(1, Math.round(len / MOD));
        if (bd.fr && i === bd.fx && bd.k === 'h') { // street facade: plain wall, openings drawn below
          const pb = bd.b ? pbufs.brick : pbufs.house, us = len / (MOD * 4), vs = (h - fl) / (FLOOR * 4);
          pb.quad([a[0], fl, a[1]], [c[0], fl, c[1]], [c[0], h, c[1]], [a[0], h, a[1]], fc, [0, 0], [us, 0], [us, vs], [0, vs]);
          per += mods;
          for (let s = 0; s <= len; s += 2) mark(a[0] + (c[0] - a[0]) * s / len, a[1] + (c[1] - a[1]) * s / len, 4);
          continue;
        }
        const u0 = uOff + per / 4, u1 = uOff + (per + mods) / 4, v0 = vOff, v1 = vOff + (h - fl) / FLOOR / 4;
        buf.quad([a[0], fl, a[1]], [c[0], fl, c[1]], [c[0], h, c[1]], [a[0], h, a[1]], fc, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
        per += mods;
      }
      for (let s = 0; s <= len; s += 2) mark(a[0] + (c[0] - a[0]) * s / len, a[1] + (c[1] - a[1]) * s / len, 4);
    }

    // roof
    if (outb) {
      if (oW > 1.5) hipRoof(ob, h, rc.clone().multiplyScalar(0.9), 0.3, 0.22, true, plain, bd.b ? new THREE.Color('#a8553a') : new THREE.Color(bd.c).multiplyScalar(0.8));
    } else if (bd.rf !== 'flat' && ((bd.rf && oW > 2) || (rect > (bd.k === 'h' ? 0.62 : 0.8) && oW > 3))) {
      const gr = rnd() < 0.2, gable = bd.rf ? bd.rf === 'gable' : bd.k === 'h' && gr;
      // the data says whether the ridge runs along the street or the gable/hip end faces it
      let rob = ob;
      if (bd.rg && bd.fx >= 0) {
        const a = r[bd.fx], c = r[(bd.fx + 1) % r.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const along = Math.abs((c[0] - a[0]) / l * ob.ux + (c[1] - a[1]) / l * ob.uz) > 0.707;
        if ((bd.rg === 'l') !== along) rob = { cx: ob.cx, cz: ob.cz, ux: -ob.uz, uz: ob.ux, L: ob.W, W: ob.L };
      }
      const oh = bd.oh ? 0.85 : bd.k === 'h' ? 0.55 : 0.4;
      const { rh, P } = hipRoof(rob, h, rc, oh, bd.k === 'h' ? (bd.at ? 0.5 : 0.36) : 0.25, gable, plain, fc);
      const nCh = bd.k === 'h' ? (bd.ch ?? 1) : 0;
      for (let k = 0; k < nCh; k++) {
        const s = nCh === 1 ? (rnd() - 0.5) * rob.L * 0.4 : (-0.32 + 0.64 * k / (nCh - 1)) * rob.L, t = (rnd() - 0.5) * rob.W * 0.3, p = P(s, t, 0);
        plain.box(p[0], h + rh * 0.75, p[2], rob.ux, rob.uz, 0.28, rh * 0.55 + 0.6, 0.28, chimneyCol);
        plain.box(p[0], h + rh * 1.33 + 0.65, p[2], rob.ux, rob.uz, 0.36, 0.06, 0.36, new THREE.Color('#777'));
      }
      if (bd.dm && bd.fx >= 0 && rh > 1.6) { // dormers on the street-side slope
        const a = r[bd.fx], c = r[(bd.fx + 1) % r.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const fnx = (c[1] - a[1]) / l, fnz = -(c[0] - a[0]) / l, sg = Math.sign(fnx * -rob.uz + fnz * rob.ux) || 1;
        const Wt = rob.W + 2 * oh, n = Math.min(bd.dm, Math.max(1, Math.floor(rob.L / 2.2)));
        for (let k = 0; k < n; k++) {
          const s = (-0.5 + (k + 0.5) / n) * rob.L * 0.75, t = sg * rob.W * 0.2, yb = h + rh * (1 - Math.abs(t) / (Wt / 2)) - 0.15;
          const p = P(s, t, 0);
          plain.box(p[0], yb + 0.6, p[2], rob.ux, rob.uz, 0.7, 0.6, 0.55, fc);
          plain.box(p[0], yb + 1.25, p[2], rob.ux, rob.uz, 0.85, 0.07, 0.7, rc);
          const q = (ss, yy) => { const pp = P(s + ss, t + sg * 0.57, 0); return [pp[0], yy, pp[2]]; };
          plain.quad(q(-0.45, yb + 0.25), q(0.45, yb + 0.25), q(0.45, yb + 1.05), q(-0.45, yb + 1.05), new THREE.Color(bd.wf || '#f4f4f0'));
          const q2 = (ss, yy) => { const pp = P(s + ss, t + sg * 0.59, 0); return [pp[0], yy, pp[2]]; };
          (rnd() < 0.35 ? glassLit : glass).quad(q2(-0.38, yb + 0.32), q2(0.38, yb + 0.32), q2(0.38, yb + 0.98), q2(-0.38, yb + 0.98), GLASS);
        }
      }
    } else if (bd.rf !== 'flat' && isConvex(r) && bd.k === 'h') {
      let mx = 0, mz = 0; r.forEach(p => { mx += p[0]; mz += p[1]; }); mx /= r.length; mz /= r.length;
      const rh = Math.min(Math.sqrt(area) * 0.3, 3.2);
      for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; roofTri([a[0], h, a[1]], [c[0], h, c[1]], [mx, h + rh, mz], rc.clone().multiplyScalar(0.86 + 0.14 * (i % 2)), (c[0] - a[0]) / l, (c[1] - a[1]) / l); }
    } else {
      const v = r.map(p => new THREE.Vector2(p[0], p[1]));
      let tris = []; try { tris = ShapeUtils.triangulateShape(v, []); } catch { /* skip */ }
      for (const t of tris) plain.tri([r[t[0]][0], h, r[t[0]][1]], [r[t[1]][0], h, r[t[1]][1]], [r[t[2]][0], h, r[t[2]][1]], flatRoofCol);
      for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length]; plain.quad([a[0], h, a[1]], [c[0], h, c[1]], [c[0], h + 0.6, c[1]], [a[0], h + 0.6, a[1]], fc.clone().multiplyScalar(0.85)); }
    }

    // street facade layout: every window, door, shop window and garage door where it really is
    let svDoor = null;
    if (bd.fr && bd.k === 'h' && bd.fx >= 0) svDoor = streetFacade(bd, r, fl, h, fc, Hf);

    // front door + steps + small canopy, on the wall facing the gate (or the longest wall)
    if (bd.k === 'h' || bd.k === 'a') {
      const plot = plotByHouse.get(bi);
      let target = null; if (plot && plot.g) target = [(plot.g[0] + plot.g[2]) / 2, (plot.g[1] + plot.g[3]) / 2];
      let best = -1, bestScore = -1e9;
      if (bd.fx >= 0 && !target) best = bd.fx, bestScore = 1e9;
      if (svDoor) best = svDoor.i, bestScore = 1e9;
      else if (bd.fr && best === bd.fx) best = -1, bestScore = -1e9; // no door on the front: it is on the side
      for (let i = 0; i < r.length && !svDoor; i++) {
        const a = r[i], c = r[(i + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 2.2 || (bd.fr && i === bd.fx)) continue;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        const score = target ? -Math.hypot(mx - target[0], mz - target[1]) : len;
        if (score > bestScore) { bestScore = score; best = i; }
      }
      if (best >= 0) {
        const a = r[best], c = r[(best + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const ex = (c[0] - a[0]) / len, ez = (c[1] - a[1]) / len, nx = ez, nz = -ex; // outward normal for CCW ring (x/z)
        const t = svDoor ? svDoor.s / len : len > 5 ? 0.3 + rnd() * 0.4 : 0.5, dx = a[0] + (c[0] - a[0]) * t + nx * 0.03, dz = a[1] + (c[1] - a[1]) * t + nz * 0.03;
        const dc = bd.dc ? new THREE.Color(bd.dc) : DOORS[Math.floor(rnd() * DOORS.length)];
        const D = (s, y) => [dx + ex * s, y, dz + ez * s];
        if (!svDoor) {
          plain.quad(D(-0.5, fl), D(0.5, fl), D(0.5, fl + 2.1), D(-0.5, fl + 2.1), dc);
          plain.quad(D(-0.6, fl + 2.1), D(0.6, fl + 2.1), D(0.6, fl + 2.2), D(-0.6, fl + 2.2), new THREE.Color('#eeeeea'));
        }
        const steps = new THREE.Color('#9d978c');
        const gy = Hf(dx + nx * 1.2, dz + nz * 1.2), nst = Math.max(1, Math.min(10, Math.round((fl - gy) / 0.17))), rise = (fl - gy) / nst;
        for (let k = 0; k < nst; k++) { const top = fl - k * rise, bot = gy - 0.3; plain.box(dx + nx * (0.15 + k * 0.28), (top + bot) / 2, dz + nz * (0.15 + k * 0.28), ex, ez, 0.8, (top - bot) / 2, 0.15, steps); }
        if (!svDoor || bd.po) plain.box(dx + nx * 0.6, fl + 1.95, dz + nz * 0.6, ex, ez, bd.po ? 1.6 : 0.9, 0.05, bd.po ? 1.2 : 0.6, new THREE.Color('#7b3a26')); // canopy / porch roof
        if (bd.po) for (const s2 of [-1, 1]) plain.box(dx + nx * 1.7 + ex * s2 * 1.4, (fl + 1.95 + gy) / 2, dz + nz * 1.7 + ez * s2 * 1.4, ex, ez, 0.07, (fl + 1.95 - gy) / 2, 0.07, new THREE.Color('#e8e4da'));
      }
      // street front features: balconies on upper floors, shop front, garage door
      const fi = bd.fx >= 0 ? bd.fx : best;
      if (fi >= 0 && !bd.fr) {
        const a = r[fi], c = r[(fi + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const ex = (c[0] - a[0]) / len, ez = (c[1] - a[1]) / len, nx = ez, nz = -ex, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        if (bd.bal && bd.l >= 2 && len > 3) {
          const bw = Math.min(len - 1, Math.max(2.5, len * 0.6)), rail = new THREE.Color(rnd() < 0.5 ? '#f0f0ec' : '#3c3f44');
          for (let k = 1; k < bd.l; k++) {
            const by = fl + k * FLOOR;
            plain.box(mx + nx * 0.65, by - 0.08, mz + nz * 0.65, ex, ez, bw / 2, 0.1, 0.65, new THREE.Color('#d8d4cc'));
            plain.box(mx + nx * 1.27, by + 0.5, mz + nz * 1.27, ex, ez, bw / 2, 0.5, 0.03, rail);
            for (const s2 of [-1, 1]) plain.box(mx + nx * 0.65 + ex * s2 * bw / 2, by + 0.5, mz + nz * 0.65 + ez * s2 * bw / 2, ex, ez, 0.03, 0.5, 0.62, rail);
          }
        }
        if (bd.sh && !bd.sp && len > 3) { // shop: glass front + awning on the ground floor
          const sw = Math.min(len - 0.6, 7), ox = nx * 0.04, oz = nz * 0.04;
          const S = (s2, y) => [mx + ex * s2 + ox, y, mz + ez * s2 + oz];
          plain.quad(S(-sw / 2, fl + 0.15), S(sw / 2, fl + 0.15), S(sw / 2, fl + 2.6), S(-sw / 2, fl + 2.6), new THREE.Color('#2e3d48'));
          for (let k = 0; k <= Math.round(sw / 1.4); k++) { const s2 = -sw / 2 + k * sw / Math.round(sw / 1.4); plain.box(mx + ex * s2 + nx * 0.05, fl + 1.38, mz + ez * s2 + nz * 0.05, ex, ez, 0.04, 1.23, 0.03, new THREE.Color('#d9d9d4')); }
          const aw = [new THREE.Color('#b8322a'), new THREE.Color('#2f6b3a'), new THREE.Color('#2c4f8a'), new THREE.Color('#d48a1e')][Math.floor(rnd() * 4)];
          plain.box(mx + nx * 0.6, fl + 2.85, mz + nz * 0.6, ex, ez, sw / 2 + 0.2, 0.06, 0.6, aw);
          plain.box(mx + nx * 0.06, fl + 3.05, mz + nz * 0.06, ex, ez, sw / 2, 0.22, 0.03, new THREE.Color('#f4f4f0')); // sign board
        }
        if (bd.ga && len > 4) { const gx0 = len * 0.78; const G = (s2, y) => [a[0] + ex * s2 + nx * 0.04, y, a[1] + ez * s2 + nz * 0.04]; plain.quad(G(gx0 - 1.25, fl), G(gx0 + 1.25, fl), G(gx0 + 1.25, fl + 2.2), G(gx0 - 1.25, fl + 2.2), new THREE.Color('#b9bcc0')); }
      }
    }

    // shops and public buildings: signs, awnings, displays, terraces
    if (bd.sp && bd.k !== 'o') {
      let fi = bd.fx >= 0 ? bd.fx : -1;
      if (fi < 0) { let bestD = 1e9; for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]); if (len < 3) continue;
        const d = RI ? RI.edge((a[0] + c[0]) / 2, (a[1] + c[1]) / 2) : -len; if (d < bestD) { bestD = d; fi = i; } } }
      if (fi >= 0) {
        const F = kit.frame(r[fi], r[(fi + 1) % r.length]), m = F.P(F.len / 2, 0, 0.3);
        const room = RI ? RI.edge(m[0], m[2]) - 1.2 : 2;
        kit.front(bd, bd.sp, F, fl, h, bd.k === 'o' ? 1 : bd.l || 1, Hf, room, plain, { glass: !(bd.fr && bd.k === 'h' && bd.fx === fi) });
      }
    }

    // walls up to the eaves plus a ring pulled in towards the middle under the ridge, so the roof is solid too
    // (the follow camera must not slip into an attic)
    const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
    const pts = new Float32Array(r.length * 9);
    r.forEach((p, i) => { pts.set([p[0], y0, p[1], p[0], h, p[1], cx + (p[0] - cx) * 0.45, h + 2.2, cz + (p[1] - cz) * 0.45], i * 9); });
    const cd = RAPIER.ColliderDesc.convexHull(pts);
    if (cd) world.createCollider(cd.setFriction(0.4), fixed);
  });

  for (const k of Object.keys(bufs)) bufs[k].addTo(scene, mats[k]);
  for (const k of Object.keys(pbufs)) pbufs[k].addTo(scene, wallP[k]);
  glassLit.addTo(scene, glassLitMat, false, true); glass.addTo(scene, glassMat, false, true);
  roof.addTo(scene, roofMat); plain.addTo(scene, plainMat);
  const shopMats = kit.addTo(scene);
  return { count, windowMats: [...Object.values(mats), glassLitMat, ...shopMats] };
}
