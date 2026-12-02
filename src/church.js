// Church of Sts Constantine and Helena (Hadžićeva): Serbo-Byzantine cross-in-square, terracotta walls with cream
// bands and pilasters, segmental "zakomara" arches over each arm, an octagonal drum with the main dome over the
// crossing, a smaller belfry dome over the west end, a semicircular apse to the east and an arched west porch.
// Placed on the OSM footprint (way 435782013).
import * as THREE from 'three';
import { Buf } from './buildings.js';

const WALL = new THREE.Color('#f0a882'), BAND = new THREE.Color('#ead8aa'), ROOF = new THREE.Color('#4f555b'),
  GLASS = new THREE.Color('#2a2f36'), DOOR = new THREE.Color('#5a3420'), GOLD = new THREE.Color('#d8b04a'), PLINTH = new THREE.Color('#9c968c');

export function buildChurch(data, scene, RAPIER, world, H) {
  const bd = data.buildings.find(b => b.lm === 'church'); if (!bd) return null;
  const xs = bd.p.map(p => p[0]), zs = bd.p.map(p => p[1]);
  const W = Math.min(...xs), E = Math.max(...xs), N = Math.min(...zs), S = Math.max(...zs);
  // the arms of the cross, from the footprint: nave E-W (wider), transept N-S
  const cz = (N + S) / 2, cx = (W + E) / 2 - 0.3, nHalf = 4.1, tHalf = 2.7;
  let g = -1e9; for (const p of bd.p) g = Math.max(g, H(p[0], p[1])); g = Math.max(g, H(cx, cz));
  const y0 = g + 0.45, wallH = 7.2, top = y0 + wallH;
  const b = new Buf(), glow = new Buf();
  const q = (a, b2, c, d, col) => b.quad(a, b2, c, d, col);

  // a wall face from (x0,z0) to (x1,z1), outward normal on the right of the direction of travel
  function face(x0, z0, x1, z1, ya, yb, col) { q([x0, ya, z0], [x1, ya, z1], [x1, yb, z1], [x0, yb, z0], col); }
  function boxWalls(x0, x1, z0, z1, ya, yb) {
    face(x0, z1, x1, z1, ya, yb, WALL); face(x1, z1, x1, z0, ya, yb, WALL); face(x1, z0, x0, z0, ya, yb, WALL); face(x0, z0, x0, z1, ya, yb, WALL);
    // plinth, string course and cornice in cream
    const bands = [[ya - 0.6, ya + 0.35, PLINTH], [ya + 3.2, ya + 3.45, BAND], [yb - 0.35, yb, BAND]];
    for (const [a, c, col] of bands) b.box((x0 + x1) / 2, (a + c) / 2, (z0 + z1) / 2, 1, 0, (x1 - x0) / 2 + 0.05, (c - a) / 2, (z1 - z0) / 2 + 0.05, col);
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) b.box(x, (ya + yb) / 2, z, 1, 0, 0.32, (yb - ya) / 2, 0.32, BAND); // corner pilasters
  }
  // arched window on a wall plane: centre s along the wall direction (ux,uz), outward normal (nx,nz)
  function archWin(px, pz, ux, uz, nx, nz, ya, h, w, lit = false) {
    const P = (s, y, d) => [px + ux * s + nx * d, y, pz + uz * s + nz * d], r = w / 2, yc = ya + h - r, n = 7;
    const ring = (rr, d, col, buf = b) => {
      buf.quad(P(-rr, ya - (rr - r), d), P(rr, ya - (rr - r), d), P(rr, yc, d), P(-rr, yc, d), col);
      for (let k = 0; k < n; k++) { const a0 = Math.PI * k / n, a1 = Math.PI * (k + 1) / n; buf.tri(P(0, yc, d), P(Math.cos(a0) * rr, yc + Math.sin(a0) * rr, d), P(Math.cos(a1) * rr, yc + Math.sin(a1) * rr, d), col); }
    };
    ring(r + 0.16, 0.03, BAND); ring(r, 0.05, GLASS, lit ? glow : b);
  }
  function wallWindows(x0, z0, x1, z1, count, ya, h, w) {
    const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = uz, nz = -ux;
    for (let k = 0; k < count; k++) { const s = L * (k + 0.5) / count; archWin(x0 + ux * s, z0 + uz * s, ux, uz, nx, nz, ya, h, w, true); }
  }
  // segmental barrel roof over an arm; axis 'x' or 'z'; ends get the arched gable (zakomara) in wall colour
  function barrel(axis, a0, a1, c, half, rise, y) {
    const n = 10, R = (half * half + rise * rise) / (2 * rise), th = Math.asin(half / R), oc = y + rise - R;
    const pt = (t, along) => { const ang = -th + 2 * th * t, off = Math.sin(ang) * R * 1.04, yy = oc + Math.cos(ang) * R + 0.05; return axis === 'x' ? [along, yy, c + off] : [c + off, yy, along]; };
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      q(pt(t0, a0), pt(t1, a0), pt(t1, a1), pt(t0, a1), ROOF.clone().multiplyScalar(0.9 + 0.1 * Math.cos((t0 - 0.5) * 3)));
      for (const end of [a0, a1]) { // tympanum + cream arch
        const p0 = pt(t0, end), p1 = pt(t1, end), base = axis === 'x' ? [end, y, c] : [c, y, end];
        b.tri(base, [p0[0], Math.max(y, p0[1] - 0.12), p0[2]], [p1[0], Math.max(y, p1[1] - 0.12), p1[2]], WALL);
      }
    }
  }
  function drum(x, z, r, ya, yb, nWin) {
    const n = 8, P = k => [x + Math.cos(k / n * Math.PI * 2 + Math.PI / 8) * r, z + Math.sin(k / n * Math.PI * 2 + Math.PI / 8) * r];
    for (let k = 0; k < n; k++) {
      const [ax, az] = P(k), [bx, bz] = P(k + 1); face(bx, bz, ax, az, ya, yb, WALL);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az), ux = (ax - bx) / L, uz = (az - bz) / L;
      if (nWin) archWin(mx, mz, ux, uz, uz, -ux, ya + 0.5, Math.min(1.9, (yb - ya) - 0.9), Math.min(0.5, L * 0.4), true);
      b.box(ax, (ya + yb) / 2, az, 1, 0, 0.12, (yb - ya) / 2, 0.12, BAND);
    }
    b.box(x, yb - 0.15, z, 1, 0, r + 0.12, 0.15, r + 0.12, BAND);
  }
  function dome(x, z, r, y, hk = 0.85) {
    const n = 12, m = 6;
    for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) {
      const p = (ii, kk) => { const la = ii / m * Math.PI / 2, lo = kk / n * Math.PI * 2; return [x + Math.cos(lo) * Math.cos(la) * r, y + Math.sin(la) * r * hk, z + Math.sin(lo) * Math.cos(la) * r]; };
      q(p(i, k), p(i, k + 1), p(i + 1, k + 1), p(i + 1, k), ROOF.clone().multiplyScalar(0.92 + 0.08 * Math.sin(k)));
    }
    return y + r * hk;
  }
  function cross(x, y, z, s = 1) {
    b.box(x, y + 0.25 * s, z, 1, 0, 0.12 * s, 0.25 * s, 0.12 * s, GOLD); // ball/base
    b.box(x, y + 1.05 * s, z, 1, 0, 0.05 * s, 0.6 * s, 0.05 * s, GOLD);
    b.box(x, y + 1.25 * s, z, 1, 0, 0.36 * s, 0.05 * s, 0.05 * s, GOLD);
    b.box(x, y + 0.9 * s, z, Math.cos(0.35), Math.sin(0.35), 0.22 * s, 0.04 * s, 0.04 * s, GOLD);
  }

  // nave (E-W) up to the apse, transept (N-S)
  const apseR = nHalf * 0.68, apseX = E - apseR;
  boxWalls(W, apseX, cz - nHalf, cz + nHalf, y0, top);
  boxWalls(cx - tHalf, cx + tHalf, N, S, y0, top);
  barrel('x', W - 0.25, cx - tHalf, cz, nHalf + 0.25, 1.9, top);
  barrel('x', cx + tHalf, apseX + 0.25, cz, nHalf + 0.25, 1.9, top);
  barrel('z', N - 0.25, S + 0.25, cx, tHalf + 0.25, 1.5, top);
  // crossing: square base, octagonal drum with windows, main dome and cross
  b.box(cx, top + 1.2, cz, 1, 0, tHalf + 0.1, 1.2, tHalf + 0.1, WALL);
  b.box(cx, top + 2.35, cz, 1, 0, tHalf + 0.2, 0.08, tHalf + 0.2, BAND);
  const dr = Math.min(tHalf, nHalf) * 0.92;
  drum(cx, cz, dr, top + 2.4, top + 5.4, true);
  const dTop = dome(cx, cz, dr + 0.12, top + 5.4);
  cross(cx, dTop - 0.05, cz, 1.3);
  // west belfry: square base with arched openings, small drum, dome, cross
  const bx = W + 2.6, bh = 2.8, br = Math.min(1.8, nHalf * 0.45);
  b.box(bx, top + bh / 2, cz, 1, 0, br + 0.25, bh / 2, br + 0.25, WALL);
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) archWin(bx + nx * (br + 0.26), cz + nz * (br + 0.26), -nz, nx, nx, nz, top + 0.6, 1.8, 0.7);
  b.box(bx, top + bh, cz, 1, 0, br + 0.4, 0.1, br + 0.4, BAND);
  drum(bx, cz, br * 0.85, top + bh + 0.1, top + bh + 1.4, false);
  const bTop = dome(bx, cz, br * 0.85 + 0.1, top + bh + 1.4);
  cross(bx, bTop - 0.05, cz, 1.0);
  // apse: half drum with three windows and a half dome
  {
    const n = 8, ah = wallH - 1.6;
    for (let k = 0; k < n; k++) {
      const a0 = -Math.PI / 2 + Math.PI * k / n, a1 = -Math.PI / 2 + Math.PI * (k + 1) / n;
      const p0 = [apseX + Math.cos(a0) * apseR, cz + Math.sin(a0) * apseR], p1 = [apseX + Math.cos(a1) * apseR, cz + Math.sin(a1) * apseR];
      face(p0[0], p0[1], p1[0], p1[1], y0 - 0.6, y0 + ah, WALL);
      if (k % 3 === 1) { const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2, L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); archWin(mx, mz, (p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L, (p1[1] - p0[1]) / L, -(p1[0] - p0[0]) / L, y0 + 1.6, 2.2, 0.55, true); }
      for (let i = 0; i < 4; i++) { // quarter-sphere roof
        const la0 = i / 4 * Math.PI / 2, la1 = (i + 1) / 4 * Math.PI / 2, rr = apseR + 0.2;
        const P = (a, la) => [apseX + Math.cos(a) * Math.cos(la) * rr, y0 + ah + Math.sin(la) * rr * 0.75, cz + Math.sin(a) * Math.cos(la) * rr];
        q(P(a0, la0), P(a1, la0), P(a1, la1), P(a0, la1), ROOF);
      }
    }
    b.box(apseX + apseR * 0.5, y0 + ah - 0.15, cz, 1, 0, apseR * 0.5, 0.15, apseR + 0.05, BAND);
  }
  // windows on the long walls and transept ends
  wallWindows(W + 4.6, cz + nHalf, cx - tHalf - 0.4, cz + nHalf, 1, y0 + 3.9, 2.4, 0.7);
  wallWindows(cx - tHalf - 0.4, cz - nHalf, W + 4.6, cz - nHalf, 1, y0 + 3.9, 2.4, 0.7);
  wallWindows(W + 0.8, cz + nHalf, W + 4.4, cz + nHalf, 2, y0 + 1.2, 1.7, 0.5);
  wallWindows(W + 4.4, cz - nHalf, W + 0.8, cz - nHalf, 2, y0 + 1.2, 1.7, 0.5);
  wallWindows(cx - tHalf, S, cx + tHalf, S, 2, y0 + 3.9, 2.4, 0.6);
  wallWindows(cx + tHalf, N, cx - tHalf, N, 2, y0 + 3.9, 2.4, 0.6);
  wallWindows(cx - tHalf, S, cx + tHalf, S, 1, y0 + 1.0, 1.9, 0.9);
  wallWindows(cx + tHalf, N, cx - tHalf, N, 1, y0 + 1.0, 1.9, 0.9);
  // west porch: a lower arched vestibule with the door
  {
    const px0 = W - 1.8, pw = 2.0, ph = 3.9;
    boxWalls(px0, W, cz - pw, cz + pw, y0, y0 + ph);
    barrel('x', px0 - 0.2, W, cz, pw + 0.25, 1.2, y0 + ph);
    archWin(px0 - 0.02, cz, 0, 1, -1, 0, y0, 2.9, 1.5);
    b.quad([px0 - 0.09, y0, cz - 0.7], [px0 - 0.09, y0, cz + 0.7], [px0 - 0.09, y0 + 2.15, cz + 0.7], [px0 - 0.09, y0 + 2.15, cz - 0.7], DOOR);
    for (const s of [-1, 1]) b.box(px0 - 0.25, y0 + 1.4, cz + s * 1.1, 1, 0, 0.14, 1.4, 0.14, BAND); // columns
    cross(px0 + 0.4, y0 + ph + 1.15, cz, 0.7);
    const gy = H(px0 - 2, cz); for (let k = 0; k < 3; k++) b.box(px0 - 0.5 - k * 0.35, (y0 - k * 0.15 + gy - 0.3) / 2, cz, 1, 0, 0.2, (y0 - k * 0.15 - gy + 0.3) / 2, 1.5, PLINTH);
  }

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, emissive: new THREE.Color('#505050'), emissiveIntensity: 0 }); // floodlit at night
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;'); };
  const m = new THREE.Mesh(b.geometry(), mat); m.castShadow = m.receiveShadow = true; scene.add(m);
  const glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.3, emissive: new THREE.Color('#ffcf80'), emissiveIntensity: 0, side: THREE.DoubleSide });
  const gm = new THREE.Mesh(glow.geometry(), glowMat); scene.add(gm);
  // colliders: the two arms and the apse
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const hb = (x0, x1, z0, z1) => world.createCollider(RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (top - g + 1) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (top + g - 1) / 2, (z0 + z1) / 2), body);
  hb(W - 1.8, E, cz - nHalf, cz + nHalf); hb(cx - tHalf, cx + tHalf, N, S);
  return { windowMats: [glowMat, mat] };
}
