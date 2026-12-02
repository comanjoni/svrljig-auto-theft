// Hand-made landmarks (data/custom.json, baked into terrain.json): bridges with sidewalks and white
// railings, the bus station lot (below the Radetova parking, ramping up to Omladinska; asphalt, fences,
// retaining wall with stairs, shelters),
// the school fence, weeping willows by the river.
import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { ChunkedBuf } from './buildings.js';

const white = new THREE.Color('#f2f2ee'), asphalt = new THREE.Color('#4d4d50'), concrete = new THREE.Color('#a9a59c'),
  curb = new THREE.Color('#bdb9b0'), fenceCol = new THREE.Color('#7f8a86'), schoolFence = new THREE.Color('#a9c1b4');

let PANELS = null;
// bridge decks, for AI traffic / pedestrians: deckHeight(x, z) -> y or null
export const DECKS = [];
export function deckHeight(x, z) {
  let best = null;
  for (const d of DECKS) {
    const p = d.p;
    if (x < d.x0 - d.hw - 1 || x > d.x1 + d.hw + 1 || z < d.z0 - d.hw - 1 || z > d.z1 + d.hw + 1) continue;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
      const t = ((x - a[0]) * dx + (z - a[1]) * dz) / L2; if (t < -0.02 || t > 1.02) continue;
      const tc = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - a[0] - tc * dx, z - a[1] - tc * dz) > d.hw + 0.3) continue;
      const y = a[2] + (b[2] - a[2]) * tc; if (best === null || y > best) best = y;
    }
  }
  return best;
}
function balusterTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; for (let x = 2; x < 64; x += 8) g.fillRect(x, 0, 2, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function hull(world, RAPIER, body, pts) {
  // degenerate point sets (zero-length segments) make Rapier throw: skip them
  try { const cd = RAPIER.ColliderDesc.convexHull(new Float32Array(pts.flat())); if (cd) world.createCollider(cd.setFriction(0.9), body); }
  catch (e) { /* skip */ }
}
// thin vertical bar railing along a polyline of [x, y, z] points (y = foot level)
function railing(buf, pts, h, color, post = 2.0) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]); if (L < 0.05) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[2] - a[2]) / L;
    for (const yy of [h, h * 0.5]) buf.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + yy, (a[2] + b[2]) / 2, ux, uz, L / 2, 0.035, 0.035, color);
    const n = Math.max(1, Math.round(L / post));
    for (let k = 0; k < n; k++) { const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t; buf.box(x, y + h / 2, z, ux, uz, 0.04, h / 2, 0.04, color); }
    // vertical balusters (every 15 cm on the Timok bridge): one alpha-tested panel per segment
    if (PANELS) PANELS.quad([a[0], a[1] + 0.05, a[2]], [b[0], b[1] + 0.05, b[2]], [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]], color, [0, 0], [L / 1.2, 0], [L / 1.2, 1], [0, 1]);
  }
}
function offsetLine(pts, off) { // pts [[x,z,y]], offset to the right (+) in x/z
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [p[0] - dz / L * off, p[1] + dx / L * off, p[2]];
  });
}

export function buildCustom(T, data, scene, RAPIER, world, H) {
  const meta = T.meta, C = meta.custom || {}, buf = new ChunkedBuf(), rails = new ChunkedBuf();
  PANELS = new ChunkedBuf();
  const at = (x, z) => { buf.at(x, z); rails.at(x, z); PANELS.at(x, z); };
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

  // ---------- bridges ----------
  const seenBr = new Set(), bridges = (meta.bridges || []).filter(b => { const k = b.p.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(';'); if (seenBr.has(k)) return false; seenBr.add(k); return true; });
  const roadBr = bridges.filter(b => b.t !== 'footway' && b.t !== 'path');
  DECKS.length = 0;
  for (const br0 of bridges) {
    at(br0.p[0][0], br0.p[0][1]);
    const foot = br0.t === 'footway' || br0.t === 'path', hw = br0.w / 2 + (foot ? 0.2 : 0.3), top = foot ? 0.12 : 0.02;
    // Vertical profile. The deck has to meet the road exactly and with the road's own grade at both ends, or the
    // car feels a step or a hollow ("uvala") where river banks pull the terrain down at the abutments. So the whole
    // crossing (8 m approach ramp + deck + 8 m ramp) gets one smooth curve: a cubic that leaves the road at its
    // grade, plus a gentle sin² arch (zero slope at both ends), raised just enough to clear the ground everywhere.
    const P0 = br0.p.filter((p, k, a) => k === 0 || Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) > 0.2), n0 = P0.length - 1;
    if (n0 < 1) continue;
    const RAMP = 8, dirOut = (a, b) => { const dx = a[0] - b[0], dz = a[1] - b[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const uA = dirOut(P0[0], P0[1]), uB = dirOut(P0[n0], P0[n0 - 1]);
    // the ramp follows the street that continues from the bridge end (straight on if none is found), so a car
    // keeping to its street never runs off the side of the ramp where the street bends
    const follow = (a, u) => {
      let best = null, bd = 2;
      for (const r of data.roads) {
        if (r.br || !r.d && !foot) continue;
        for (const [q, pts] of [[r.p[0], r.p], [r.p[r.p.length - 1], [...r.p].reverse()]]) { const d = Math.hypot(q[0] - a[0], q[1] - a[1]); if (d < bd) { bd = d; best = pts; } }
      }
      const o = [];
      if (best) { // walk RAMP metres along it in 1 m steps
        let k = 0, pos = [a[0], a[1]], left = 1, acc = 0;
        while (o.length < RAMP && k < best.length - 1) {
          const b = best[k + 1], dx = b[0] - pos[0], dz = b[1] - pos[1], l = Math.hypot(dx, dz);
          if (l < left) { pos = [b[0], b[1]]; left -= l; k++; continue; }
          pos = [pos[0] + dx / l * left, pos[1] + dz / l * left]; o.push(pos); left = 1; acc++;
        }
      }
      while (o.length < RAMP) { const last = o.length ? o[o.length - 1] : a, prev = o.length > 1 ? o[o.length - 2] : a; let dx = last[0] - prev[0], dz = last[1] - prev[1], l = Math.hypot(dx, dz); if (l < 0.01) { dx = u[0]; dz = u[1]; l = 1; } o.push([last[0] + dx / l, last[1] + dz / l]); }
      return o;
    };
    const rampPts = (a, u, rev) => { const o = follow(a, u); return rev ? o : o.reverse(); };
    const XZ = [...rampPts(P0[0], uA, false), ...P0.map(p => [p[0], p[1]]), ...rampPts(P0[n0], uB, true)];
    const nR = RAMP, iA = nR, iB = nR + n0; // indices of the two abutments in XZ
    const S = [0]; for (let k = 1; k < XZ.length; k++) S.push(S[k - 1] + Math.hypot(XZ[k][0] - XZ[k - 1][0], XZ[k][1] - XZ[k - 1][1]));
    const Ltot = S[S.length - 1], A = XZ[0], B = XZ[XZ.length - 1];
    const grade = (p, u) => Math.max(-0.08, Math.min(0.08, (H(p[0] + u[0] * 5, p[1] + u[1] * 5) - H(p[0], p[1])) / 5));
    const outDir = (p, q) => { const dx = p[0] - q[0], dz = p[1] - q[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const yA = H(A[0], A[1]), yB = H(B[0], B[1]), mA = -grade(A, outDir(XZ[0], XZ[1])), mB = grade(B, outDir(XZ[XZ.length - 1], XZ[XZ.length - 2])); // dy/ds at s = 0 and s = L
    const herm = s => { const t = s / Ltot, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * yA + (t3 - 2 * t2 + t) * Ltot * mA + (-2 * t3 + 3 * t2) * yB + (t3 - t2) * Ltot * mB; };
    const bump = s => Math.sin(Math.PI * s / Ltot) ** 2;
    // arch height: gentle (max grade from it ~ π·h/L ≈ 5 %), then raised until the curve clears the ground,
    // with 0.6 m over the channel between the abutments
    let hA = Math.min(1.6, 0.016 * Ltot);
    for (let k = 1; k < XZ.length - 1; k++) {
      const need = H(XZ[k][0], XZ[k][1]) + (k > iA && k < iB ? 0.15 : 0.02) - herm(S[k]), b = bump(S[k]);
      if (need > hA * b && b > 0.05) hA = Math.min(0.03 * Ltot, need / b);
    }
    const P = XZ.map((p, k) => [p[0], p[1], (k === 0 || k === XZ.length - 1 ? H(p[0], p[1]) : herm(S[k]) + hA * bump(S[k])) - top]);
    // ramp ends taper the footway kerb height to zero so there is no lip either
    const topAt = k => (k <= iA ? top * k / iA : k >= iB ? top * (XZ.length - 1 - k) / (XZ.length - 1 - iB) : top);
    const br = { ...br0, p: P };
    const L = offsetLine(P, -hw), R = offsetLine(P, hw);
    DECKS.push({ p: P.map((q, k) => [q[0], q[1], q[2] + topAt(k)]), hw, x0: Math.min(...P.map(q => q[0])), x1: Math.max(...P.map(q => q[0])), z0: Math.min(...P.map(q => q[1])), z1: Math.max(...P.map(q => q[1])) });
    const col = foot ? curb : asphalt, VIS = 0.2; // drawn 0.2 m higher, like every road (cars are offset to match)
    const depth = Math.min(2.6, 0.07 * (br.span || 20) + 0.4), spanS = S[iB] - S[iA] || 1;
    const y = k => P[k][2] + topAt(k);
    // underside: ramps are solid down into the ground; the deck slab is thin at mid-span and deepens to the abutments
    const yb = k => (k <= iA || k >= iB) ? Math.min(y(k), H(P[k][0], P[k][1])) - 0.6 : y(k) - 0.6 - depth * (1 - Math.sin(Math.PI * (S[k] - S[iA]) / spanS));
    for (let i = 0; i < P.length - 1; i++) {
      buf.quad([L[i][0], y(i) + VIS, L[i][1]], [L[i + 1][0], y(i + 1) + VIS, L[i + 1][1]], [R[i + 1][0], y(i + 1) + VIS, R[i + 1][1]], [R[i][0], y(i) + VIS, R[i][1]], col);
      for (const Sd of [L, R]) buf.quad([Sd[i][0], y(i) + VIS, Sd[i][1]], [Sd[i + 1][0], y(i + 1) + VIS, Sd[i + 1][1]], [Sd[i + 1][0], yb(i + 1), Sd[i + 1][1]], [Sd[i][0], yb(i), Sd[i][1]], concrete);
      buf.quad([L[i][0], yb(i), L[i][1]], [L[i + 1][0], yb(i + 1), L[i + 1][1]], [R[i + 1][0], yb(i + 1), R[i + 1][1]], [R[i][0], yb(i), R[i][1]], concrete.clone().multiplyScalar(0.6));
      // one slab collider per segment; segments overlap slightly so there are no seams
      const ux = P[i + 1][0] - P[i][0], uz = P[i + 1][1] - P[i][1], ul = Math.hypot(ux, uz) || 1, ex = ux / ul * 0.05, ez = uz / ul * 0.05;
      hull(world, RAPIER, body, [[L[i][0] - ex, y(i), L[i][1] - ez], [R[i][0] - ex, y(i), R[i][1] - ez], [L[i + 1][0] + ex, y(i + 1), L[i + 1][1] + ez], [R[i + 1][0] + ex, y(i + 1), R[i + 1][1] + ez],
        [L[i][0], y(i) - 1.0, L[i][1]], [R[i][0], y(i) - 1.0, R[i][1]], [L[i + 1][0], y(i + 1) - 1.0, L[i + 1][1]], [R[i + 1][0], y(i + 1) - 1.0, R[i + 1][1]]]);
    }
    // white railing on every outer edge of the deck (a footway bridge next to the road bridge shares the inner edge)
    for (const Sd of [L, R]) {
      const sm = Sd[(iA + iB) >> 1];
      const inner = bridges.some(o => o !== br0 && o.p.some(q => Math.hypot(q[0] - sm[0], q[1] - sm[1]) < 1.6));
      const D = Sd.slice(iA, iB + 1), yk = k => y(iA + k);
      if (inner && !foot) { // road side towards a sidewalk bridge: just a curb
        for (let k = 0; k < D.length - 1; k++) rails.quad([D[k][0], yk(k) + 0.2, D[k][1]], [D[k + 1][0], yk(k + 1) + 0.2, D[k + 1][1]], [D[k + 1][0], yk(k + 1) + 0.38, D[k + 1][1]], [D[k][0], yk(k) + 0.38, D[k][1]], curb);
        continue;
      }
      if (inner) continue;
      railing(rails, D.map((p, k) => [p[0], yk(k) + 0.2, p[1]]), 1.1, white, 2.0);
      for (let k = 0; k < D.length - 1; k++) { const a = D[k], b = D[k + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.1) continue; const ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); world.createCollider(RAPIER.ColliderDesc.cuboid(len / 2, 0.6, 0.06).setTranslation((a[0] + b[0]) / 2, (yk(k) + yk(k + 1)) / 2 + 0.6, (a[1] + b[1]) / 2).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang)), body); }
    }
  }

  // ---------- bus station ----------
  const bs = C.busStation;
  if (bs) {
    at(bs.lot[0][0], bs.lot[0][1]);
    const lot = bs.lot, y = bs.lotY, n = lot.length;
    // lot surface follows the terrain (sunk on the west, ramping up to Omladinska): 1 m cells inside the outline
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of lot) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const inLot = (x, z) => { let ins = false; for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, zi] = lot[i], [xj, zj] = lot[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
    const Y = (x, z) => H(x, z) + 0.15; // clear of the 4 m render terrain on the slope
    for (let x = Math.floor(x0); x < x1; x++) for (let z = Math.floor(z0); z < z1; z++) {
      if (!inLot(x + 0.5, z + 0.5)) continue;
      buf.quad([x, Y(x, z), z], [x, Y(x, z + 1), z + 1], [x + 1, Y(x + 1, z + 1), z + 1], [x + 1, Y(x + 1, z), z], asphalt);
    }
    // bus bays
    for (let x = 192; x < 246; x += 3) { const zc = -297; if (inLot(x, zc - 3) && inLot(x, zc + 3)) buf.box(x, H(x, zc) + 0.165, zc, 0, 1, 0.06, 0.01, 3, new THREE.Color('#e8d36a')); }
    // edges: west (towards the Radetova parking, edge n-1) is a retaining wall with a fence; north (Omladinska) a low
    // railing on the verge, open to the street at the east end (edge 2); river side a plain fence
    const st = bs.stairs;
    for (let i = 0; i < n; i++) {
      if (i === 2) continue; // entrance from Omladinska
      const a = lot[i], b = lot[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      const wall = i === n - 1, street = i < 2, steps = Math.ceil(len / 2), hgt = street ? 0.9 : 1.15;
      for (let k = 0; k < steps; k++) {
        const t0 = k / steps, t1 = (k + 1) / steps, p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
        if (wall && Math.abs(mz - st.top[1]) < st.width / 2 + 0.3) continue; // stair opening
        const low = H(mx, mz);
        let base = Math.max(low, H(mx + uz * 0.8, mz - ux * 0.8), H(mx - uz * 0.8, mz + ux * 0.8));
        if (wall) buf.box(mx, (low + base) / 2, mz, ux, uz, len / steps / 2, (base - low) / 2 + 0.05, 0.15, concrete);
        else base = low;
        rails.box(mx, base + hgt, mz, ux, uz, len / steps / 2, 0.03, 0.03, fenceCol);
        rails.box(mx, base + 0.1, mz, ux, uz, len / steps / 2, 0.03, 0.03, fenceCol);
        PANELS.quad([p0[0], base + 0.1, p0[1]], [p1[0], base + 0.1, p1[1]], [p1[0], base + hgt, p1[1]], [p0[0], base + hgt, p0[1]], fenceCol, [0, 0], [len / steps / 1.0, 0], [len / steps / 1.0, 1], [0, 1]);
        const ang = Math.atan2(-uz, ux), hy = wall ? (base - low) / 2 + 0.7 : hgt / 2 + 0.1;
        world.createCollider(RAPIER.ColliderDesc.cuboid(len / steps / 2, hy, 0.12).setTranslation(mx, wall ? (low + base + hgt + 0.15) / 2 : base + hy, mz).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang)), body);
      }
    }
    // stairs from the street down to the station building
    const top = st.top, bot = st.bottom, yTop = H(top[0], top[1]), yb = H(bot[0], bot[1]), drop = yTop - yb, nst = Math.max(4, Math.round(drop / 0.165));
    const sx = (bot[0] - top[0]), sz = (bot[1] - top[1]), sl = Math.hypot(sx, sz), ux = sx / sl, uz = sz / sl;
    for (let k = 0; k < nst; k++) {
      const t = (k + 0.5) / nst, cx = top[0] + sx * t, cz = top[1] + sz * t, yy = yTop - (k + 1) * drop / nst;
      buf.box(cx, (yy + yb) / 2, cz, ux, uz, sl / nst / 2 + 0.01, (yy - yb) / 2 + 0.03, st.width / 2, concrete.clone().multiplyScalar(k % 2 ? 1 : 0.94));
    }
    // stair railings (white) + a ramp collider so the walker can use the stairs
    for (const s of [-1, 1]) {
      const ox = -uz * s * (st.width / 2 + 0.05), oz = ux * s * (st.width / 2 + 0.05);
      railing(rails, [[top[0] + ox, yTop, top[1] + oz], [bot[0] + ox, yb, bot[1] + oz]], 1.0, white, 1.5);
    }
    hull(world, RAPIER, body, [[top[0], yTop, top[1]], [bot[0], yb, bot[1]]].flatMap(([x, yy, z]) => [-1, 1].flatMap(s => [[x - uz * s * st.width / 2, yy, z + ux * s * st.width / 2], [x - uz * s * st.width / 2, yb - 0.2, z + ux * s * st.width / 2]])));
    // platform shelters: posts + light roof
    for (const [a, b] of bs.shelters || []) {
      const ys = H((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux2 = (b[0] - a[0]) / len, uz2 = (b[1] - a[1]) / len, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      buf.box(mx, ys + 3.0, mz, ux2, uz2, len / 2, 0.08, 1.6, new THREE.Color('#d8d8d4'));
      buf.box(mx, ys + 2.9, mz, ux2, uz2, len / 2, 0.05, 1.62, new THREE.Color('#c0392b'));
      for (let k = 0; k <= 3; k++) { const t = k / 3; buf.box(a[0] + (b[0] - a[0]) * t, ys + 1.5, a[1] + (b[1] - a[1]) * t, ux2, uz2, 0.06, 1.5, 0.06, new THREE.Color('#5d6166')); }
      buf.box(mx, ys + 0.45, mz - uz2 * 0 + 1.0, ux2, uz2, len / 2 - 1, 0.04, 0.2, new THREE.Color('#7a5230')); // bench
    }
  }

  // ---------- school yard fence (low wall + light bars) ----------
  const sc = C.school;
  if (sc) {
    at(sc.fence[0][0], sc.fence[0][1]);
    const f = sc.fence;
    for (let i = 0; i < f.length - 1; i++) {
      const a = f[i], b = f[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, n = Math.ceil(len / 2.5);
      for (let k = 0; k < n; k++) {
        const mx = a[0] + (b[0] - a[0]) * (k + 0.5) / n, mz = a[1] + (b[1] - a[1]) * (k + 0.5) / n;
        if (sc.gate && mz > Math.min(sc.gate[0][1], sc.gate[1][1]) - 1.5 && mz < Math.max(sc.gate[0][1], sc.gate[1][1]) + 1.5) continue;
        const g = H(mx, mz), hl = len / n / 2;
        buf.box(mx, g + 0.1, mz, ux, uz, hl, 0.45, 0.13, concrete);
        rails.box(mx, g + 1.55, mz, ux, uz, hl, 0.025, 0.03, schoolFence); rails.box(mx, g + 0.65, mz, ux, uz, hl, 0.025, 0.03, schoolFence);
        PANELS.quad([mx - ux * hl, g + 0.62, mz - uz * hl], [mx + ux * hl, g + 0.62, mz + uz * hl], [mx + ux * hl, g + 1.58, mz + uz * hl], [mx - ux * hl, g + 0.62 + 0.96, mz - uz * hl], schoolFence, [0, 0], [hl * 2 / 1.0, 0], [hl * 2 / 1.0, 1], [0, 1]);
        rails.box(mx - ux * hl, g + 0.9, mz - uz * hl, ux, uz, 0.05, 0.8, 0.05, schoolFence);
        world.createCollider(RAPIER.ColliderDesc.cuboid(hl, 0.85, 0.13).setTranslation(mx, g + 0.85, mz).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-uz, ux))), body);
      }
    }
  }

  buf.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  rails.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }));
  PANELS.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, map: balusterTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 }));

  // ---------- weeping willows ----------
  for (const [x, z, s] of C.willows || []) scene.add(willow(x, H(x, z), z, s, world, RAPIER, body));
}

// trunk + broad crown + curtain of hanging strands
function willow(x, y, z, s, world, RAPIER, body) {
  const g = new THREE.Group(); g.position.set(x, y - 0.1, z); g.scale.setScalar(s);
  const bark = new THREE.MeshStandardMaterial({ color: '#5a4a38', roughness: 1 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 4.2, 8).translate(0, 2.1, 0), bark); g.add(trunk);
  for (const [ax, az, len] of [[0.5, 0.3, 3], [-0.6, 0.2, 3.2], [0.1, -0.7, 2.8]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, len, 6).translate(0, len / 2, 0), bark);
    b.position.y = 3.6; b.rotation.set(az, 0, -ax); g.add(b);
  }
  const leaf = new THREE.MeshStandardMaterial({ color: '#a3b84e', roughness: 0.9, flatShading: true });
  for (const [bx, by, bz, r] of [[0, 6.8, 0, 2.6], [1.8, 6.2, 0.6, 2.0], [-1.7, 6.3, -0.4, 2.1], [0.4, 6.1, -1.9, 1.9], [-0.5, 6.0, 1.9, 1.9], [0.2, 7.6, 0.3, 1.6]]) {
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.7, 1), leaf); blob.position.set(bx, by, bz); g.add(blob);
  }
  // hanging curtain: hundreds of thin drooping strands down to ~1 m above ground
  const strand = new THREE.CylinderGeometry(0.07, 0.16, 1, 4, 1, true).translate(0, -0.5, 0);
  const N = 420, strands = new THREE.InstancedMesh(strand, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide }), N);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = i * 2.39996, ring = Math.sqrt((i % 140) / 140), r = 1.2 + ring * 3.6, top = 7.2 - ring * 1.6;
    const len = top - 0.9 - Math.abs(Math.sin(i * 1.7)) * 1.4;
    m4.compose(new THREE.Vector3(Math.cos(a) * r, top, Math.sin(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.cos(a) * 0.08 * ring, 0, -Math.sin(a) * 0.08 * ring)), new THREE.Vector3(1, len, 1));
    strands.setMatrixAt(i, m4); c.setHSL(0.19 + 0.03 * Math.sin(i), 0.5, 0.4 + 0.08 * Math.sin(i * 2.3)); strands.setColorAt(i, c);
  }
  g.add(strands);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.6 * s).setTranslation(x, y + 2, z), body);
  return g;
}

// ---------- swimming pool complex (SC Pastirište) ----------
const inPoly = (x, z, ring) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
export function poolInfo(T, data) {
  const pc = T.meta.custom?.pool; if (!pc) return null;
  const kids = []; for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; kids.push([pc.kids.c[0] + Math.cos(a) * pc.kids.r, pc.kids.c[1] + Math.sin(a) * pc.kids.r]); }
  const basins = [...(data.pools || []).map(p => ({ ring: p.p, depth: 1.8 })), { ring: kids, depth: 0.9 }];
  return { deck: pc.deck, y: pc.deckY, basins, umbrellas: pc.umbrellas, gazebo: pc.gazebo, waterY: b => pc.deckY - 0.2, inWater: (x, z) => basins.find(b => inPoly(x, z, b.ring)) || null };
}
export function buildPool(T, data, scene, RAPIER, world) {
  const P = poolInfo(T, data); if (!P) return null;
  const y = P.y, buf = new ChunkedBuf(), deckBuf = new ChunkedBuf(), panels = new ChunkedBuf();
  for (const b of [buf, deckBuf, panels]) b.at(P.deck[0][0], P.deck[0][1]);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  // tiled deck with holes for the basins
  const V = r => r.map(p => new THREE.Vector2(p[0], p[1]));
  const holes = P.basins.map(b => b.ring);
  const all = [P.deck, ...holes].flat();
  const tris = ShapeUtils.triangulateShape(V(P.deck), holes.map(V));
  const tile = new THREE.Color('#e9e2d4');
  for (const t of tris) deckBuf.tri(...t.map(k => [all[k][0], y + 0.04, all[k][1]]), tile, ...t.map(k => [all[k][0] / 2, all[k][1] / 2]));
  // basins: tiled walls, white coping, floor
  const wallCol = new THREE.Color('#5fb7d8'), floorCol = new THREE.Color('#7cc8e4'), coping = new THREE.Color('#f4f4f0');
  for (const b of P.basins) {
    const r = b.ring, n = r.length, bottom = y - b.depth;
    for (let i = 0; i < n; i++) {
      const a = r[i], c = r[(i + 1) % n];
      buf.quad([a[0], bottom, a[1]], [c[0], bottom, c[1]], [c[0], y + 0.05, c[1]], [a[0], y + 0.05, a[1]], wallCol);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      buf.box((a[0] + c[0]) / 2, y + 0.08, (a[1] + c[1]) / 2, (c[0] - a[0]) / len, (c[1] - a[1]) / len, len / 2 + 0.05, 0.06, 0.25, coping);
    }
    for (const t of ShapeUtils.triangulateShape(V(r), [])) buf.tri(...t.map(k => [r[k][0], bottom + 0.02, r[k][1]]), floorCol);
    // lane lines on the big pool floor
    if (b.depth > 1) for (let k = 0; k < 4; k++) buf.box(r[0][0] + 6 + k * 5, bottom + 0.03, (r[0][1] + r[n >> 1][1]) / 2, 0, 1, 0.12, 0.01, 6, new THREE.Color('#2a5a9a'));
  }
  // water surface (slightly transparent, gently animated)
  const water = new THREE.MeshStandardMaterial({ color: '#36a9d6', transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.1, emissive: '#0b4f6e', emissiveIntensity: 0.25, side: THREE.DoubleSide });
  const wb = new ChunkedBuf(); wb.at(P.deck[0][0], P.deck[0][1]);
  for (const b of P.basins) for (const t of ShapeUtils.triangulateShape(V(b.ring), [])) wb.tri(...t.map(k => [b.ring[k][0], y - 0.2, b.ring[k][1]]), new THREE.Color('#ffffff'));
  wb.addTo(scene, water, false, false);
  // octagonal gazebo, umbrellas, loungers
  const red = new THREE.Color('#b8322a'), white = new THREE.Color('#f2f2ee');
  if (P.gazebo) {
    const [gx, gz] = P.gazebo;
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; buf.box(gx + Math.cos(a) * 3.2, y + 1.3, gz + Math.sin(a) * 3.2, 1, 0, 0.08, 1.3, 0.08, new THREE.Color('#7a5230')); }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.6, 8).translate(0, 3.4, 0), new THREE.MeshStandardMaterial({ color: '#a8452c', flatShading: true }));
    roof.position.set(gx, y, gz); roof.castShadow = true; scene.add(roof);
  }
  const cols = ['#e63946', '#f1c40f', '#2a9d8f', '#ffffff', '#e76f51'];
  P.umbrellas.forEach(([ux, uz], i) => {
    buf.box(ux, y + 1.2, uz, 1, 0, 0.04, 1.2, 0.04, white);
    const can = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.6, 10).translate(0, 2.45, 0), new THREE.MeshStandardMaterial({ color: cols[i % cols.length], flatShading: true, side: THREE.DoubleSide }));
    can.position.set(ux, y, uz); can.castShadow = true; scene.add(can);
    for (const s of [-1, 1]) buf.box(ux + s * 1.2, y + 0.3, uz + 1.0, 0.94, 0.34, 0.95, 0.06, 0.32, white); // loungers
  });
  // tall green mesh fence around the deck
  const fence = new THREE.Color('#2f6b45');
  for (let i = 0; i < P.deck.length; i++) {
    const a = P.deck[i], c = P.deck[(i + 1) % P.deck.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]), ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len;
    panels.quad([a[0], y + 0.05, a[1]], [c[0], y + 0.05, c[1]], [c[0], y + 2.2, c[1]], [a[0], y + 2.2, a[1]], fence, [0, 0], [len / 1.2, 0], [len / 1.2, 1], [0, 1]);
    for (let s = 0; s <= len; s += 3) buf.box(a[0] + ux * s, y + 1.15, a[1] + uz * s, ux, uz, 0.04, 1.15, 0.04, fence);
    if (i !== 3) world.createCollider(RAPIER.ColliderDesc.cuboid(len / 2, 1.1, 0.08).setTranslation((a[0] + c[0]) / 2, y + 1.1, (a[1] + c[1]) / 2).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-uz, ux))), body);
  }
  const tileTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#c9c2b4'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  deckBuf.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, map: tileTex, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false, true);
  buf.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }));
  panels.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, map: balusterTex(), alphaTest: 0.5, side: THREE.DoubleSide }));
  return { ...P, water };
}
