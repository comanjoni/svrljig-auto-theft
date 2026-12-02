// Railway (Crveni Krst – Zaječar line from OSM): ballast, sleepers and rails draped on the terrain,
// level crossings with red-white barriers and blinking lights, and a short train that runs back and forth.
import * as THREE from 'three';
import { ChunkedBuf, chunkedInstances } from './buildings.js';

function chain(ways) { // join OSM rail ways into continuous polylines
  const segs = ways.map(w => w.p.slice());
  const out = [];
  while (segs.length) {
    let line = segs.shift(), grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], A = line[0], Z = line[line.length - 1], d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d(Z, s[0]) < 1) line = line.concat(s.slice(1));
        else if (d(Z, s[s.length - 1]) < 1) line = line.concat(s.slice(0, -1).reverse());
        else if (d(A, s[s.length - 1]) < 1) line = s.slice(0, -1).concat(line);
        else if (d(A, s[0]) < 1) line = s.slice(1).reverse().concat(line);
        else continue;
        segs.splice(i, 1); grown = true; break;
      }
    }
    out.push(line);
  }
  return out;
}
function dens(p, step) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  return out;
}

export function buildRail(data, scene, RAPIER, world, H, inB) {
  if (!data.rail?.length) return null;
  const lines = chain(data.rail).map(l => dens(l, 2)).filter(l => l.length > 3 && l.some(inB));
  const buf = new ChunkedBuf(), ballast = new THREE.Color('#857a6c'), steel = new THREE.Color('#6d6a66');
  const sleepers = [];
  // smooth the track height a bit (trains do not follow every bump)
  const Y = l => { const y = l.map(p => H(p[0], p[1])); return y.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 6); k <= Math.min(y.length - 1, i + 6); k++) { s += y[k]; n++; } return Math.max(s / n, y[i] - 0.3); }); };
  const tracks = [];
  for (const l of lines) {
    const ys = Y(l);
    const cum = [0]; for (let i = 1; i < l.length; i++) cum.push(cum[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
    tracks.push({ l, ys, cum, L: cum[cum.length - 1] });
    for (let i = 0; i < l.length - 1; i++) {
      const a = l[i], b = l[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01 || !inB(a)) continue; // geometry only inside the map
      buf.at(a[0], a[1]);
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      const P = (p, y, o, dy) => [p[0] + nx * o, y + dy, p[1] + nz * o];
      // ballast bed with sloped shoulders
      buf.quad(P(a, ys[i], -1.4, 0.35), P(b, ys[i + 1], -1.4, 0.35), P(b, ys[i + 1], 1.4, 0.35), P(a, ys[i], 1.4, 0.35), ballast);
      buf.quad(P(a, ys[i], -2.3, -0.2), P(b, ys[i + 1], -2.3, -0.2), P(b, ys[i + 1], -1.4, 0.35), P(a, ys[i], -1.4, 0.35), ballast.clone().multiplyScalar(0.9));
      buf.quad(P(a, ys[i], 1.4, 0.35), P(b, ys[i + 1], 1.4, 0.35), P(b, ys[i + 1], 2.3, -0.2), P(a, ys[i], 2.3, -0.2), ballast.clone().multiplyScalar(0.9));
      for (const o of [-0.72, 0.72]) buf.box((a[0] + b[0]) / 2 + nx * o, (ys[i] + ys[i + 1]) / 2 + 0.55, (a[1] + b[1]) / 2 + nz * o, ux, uz, L / 2 + 0.02, 0.07, 0.035, steel);
      for (let s = 0; s < L; s += 0.6) sleepers.push([a[0] + ux * s, a[1] + uz * s, ys[i] + (ys[i + 1] - ys[i]) * s / L + 0.42, Math.atan2(-uz, ux)]);
    }
  }
  buf.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false, true);
  const q = new THREE.Quaternion(), pv = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), Yax = new THREE.Vector3(0, 1, 0);
  chunkedInstances(scene, sleepers, new THREE.BoxGeometry(0.25, 0.14, 2.4), new THREE.MeshStandardMaterial({ color: '#5a4a3c', roughness: 1 }),
    ([x, z, y, a], m4) => { m4.compose(pv.set(x, y, z), q.setFromAxisAngle(Yax, a), sc); return false; }, { cast: false, receive: true });

  // ---------- level crossings ----------
  const crossings = [];
  const boomMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: stripeTex() }), postMat = new THREE.MeshStandardMaterial({ color: '#d9d9d9' });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#550000', emissive: '#ff1a00', emissiveIntensity: 0 });
  const seen = [];
  const nearTrack = (x, z) => tracks.some(t => t.l.some(p => Math.abs(p[0] - x) < 2.6 && Math.abs(p[1] - z) < 2.6 && Math.hypot(p[0] - x, p[1] - z) < 2.6));
  for (const c of data.crossings || []) {
    if (!inB([c.x, c.z]) || c.b === 'no') continue;
    if (seen.some(o => Math.hypot(o.x - c.x, o.z - c.z) < 20)) continue; // parallel tracks: one set of barriers
    seen.push(c);
    // track direction at the crossing
    let best = null, bd = 1e9;
    for (const t of tracks) for (let i = 0; i < t.l.length - 1; i++) { const d = Math.hypot(t.l[i][0] - c.x, t.l[i][1] - c.z); if (d < bd) { bd = d; best = { t, i }; } }
    if (!best || bd > 12) continue;
    const a = best.t.l[best.i], b = best.t.l[best.i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    const y = best.t.ys[best.i];
    const booms = [];
    // the road through the crossing: barriers stand on it, ~6 m either side of the track, on the right edge
    let rd = null, rbd = 1e9;
    for (const r of data.roads) { if (!r.d) continue; for (let i = 0; i < r.p.length - 1; i++) { const A = r.p[i], B = r.p[i + 1], dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((c.x - A[0]) * dx + (c.z - A[1]) * dz) / L2)), d0 = Math.hypot(c.x - A[0] - t * dx, c.z - A[1] - t * dz), l = Math.sqrt(L2), par = Math.abs((dx / l) * ux + (dz / l) * uz), d = d0 + 40 * par; if (d0 < 15 && d < rbd) { rbd = d; rd = { ux: dx / l, uz: dz / l, w: r.w }; } } }
    if (!rd) rd = { ux: -uz, uz: ux, w: 6 };
    for (const side of [-1, 1]) {
      const ax = rd.ux * side, az = rd.uz * side;          // direction away from the track along the road
      let far = 0; for (let d = 0; d < 30; d += 0.5) if (nearTrack(c.x + ax * d, c.z + az * d)) far = d; // clear every track
      const bx = c.x + ax * (far + 4), bz = c.z + az * (far + 4);
      const rx = -az, rz = ax;                              // right-hand side for traffic approaching the track
      const px = bx - rx * (rd.w / 2 + 0.8), pz = bz - rz * (rd.w / 2 + 0.8), py = H(px, pz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.3, 8).translate(0, 0.65, 0), postMat); post.position.set(px, py, pz); scene.add(post);
      const sign = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6).translate(0, 1.1, 0), postMat); sign.position.set(px, py, pz); scene.add(sign);
      const cross = new THREE.Group(); cross.position.set(px, py + 2.35, pz); cross.rotation.y = Math.atan2(-az, ax) + Math.PI / 2;
      for (const r2 of [0.6, -0.6]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.04), boomMat); bar.rotation.z = r2; cross.add(bar); }
      scene.add(cross);
      const lamps = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.22, 0.15), lampMat); lamps.position.set(px, py + 1.8, pz); lamps.rotation.y = Math.atan2(-az, ax) + Math.PI / 2; scene.add(lamps);
      const pivot = new THREE.Group(); pivot.position.set(px, py + 1.05, pz);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(rd.w + 0.4, 0.1, 0.1).translate((rd.w + 0.4) / 2, 0, 0), boomMat); pivot.add(boom);
      pivot.lookAt(px + rx, py + 1.05, pz + rz); pivot.rotateY(-Math.PI / 2); // boom spans the road
      scene.add(pivot); booms.push({ pivot, boom });
    }
    crossings.push({ x: c.x, z: c.z, y, booms, down: 0 });
  }

  // ---------- train ----------
  const main = tracks.sort((p, q) => q.L - p.L)[0];
  let train = null;
  if (main) {
    const cars = [];
    const mk = (len, col, loco) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(len, 2.9, 2.9).translate(0, 2.35, 0), new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.2 })); g.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(len - 0.2, 0.3, 2.6).translate(0, 3.95, 0), new THREE.MeshStandardMaterial({ color: '#5e6063' })); g.add(roof);
      const win = new THREE.Mesh(new THREE.BoxGeometry(len - (loco ? 4 : 1.5), 0.8, 2.92).translate(loco ? -1 : 0, 2.9, 0), new THREE.MeshStandardMaterial({ color: '#28323a', roughness: 0.2 })); g.add(win);
      const under = new THREE.Mesh(new THREE.BoxGeometry(len - 2, 0.8, 2.2).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ color: '#2a2a2a' })); g.add(under);
      if (loco) { const stripe = new THREE.Mesh(new THREE.BoxGeometry(len + 0.02, 0.35, 2.94).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: '#f2f2ee' })); g.add(stripe); }
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      scene.add(g); return { g, len };
    };
    cars.push(mk(16, '#b3261e', true), mk(24, '#2f5d8a'), mk(24, '#2f5d8a'));
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(RAPIER.ColliderDesc.cuboid(8, 2, 1.5).setTranslation(0, 2.2, 0), body);
    // run only on the stretch that passes through the playable area (+300 m)
    let sMin = Infinity, sMax = -Infinity;
    main.l.forEach((p, i) => { if (inB(p)) { sMin = Math.min(sMin, main.cum[i]); sMax = Math.max(sMax, main.cum[i]); } });
    sMin = Math.max(30, sMin - 300); sMax = Math.min(main.L - 30, sMax + 300);
    train = { track: main, cars, body, s: (sMin + sMax) / 2, dir: 1, speed: 8, wait: 0, sMin, sMax };
  }

  const at = (t, s) => { const { l, ys, cum } = t; s = Math.max(0, Math.min(t.L, s)); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); return [l[k - 1][0] + (l[k][0] - l[k - 1][0]) * f, ys[k - 1] + (ys[k] - ys[k - 1]) * f + 0.5, l[k - 1][1] + (l[k][1] - l[k - 1][1]) * f]; };
  let blink = 0;
  return {
    update(dt) {
      if (train) {
        const T = train;
        if (T.wait > 0) { T.wait -= dt; T.speed = 0; }
        else {
          const target = 16;
          T.speed = Math.min(target, T.speed + dt * 1.2);
          T.s += T.dir * T.speed * dt;
          if (T.s > T.sMax || T.s < T.sMin) { T.dir *= -1; T.wait = 25; T.s = Math.max(T.sMin, Math.min(T.sMax, T.s)); }
        }
        let off = 0;
        for (const c of T.cars) {
          const s0 = T.s - T.dir * (off + c.len / 2), pa = at(T.track, s0 - c.len / 2 + 1), pb = at(T.track, s0 + c.len / 2 - 1);
          c.g.position.set((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2);
          c.g.rotation.set(0, Math.atan2(-(pb[2] - pa[2]), pb[0] - pa[0]), Math.atan2(pb[1] - pa[1], Math.hypot(pb[0] - pa[0], pb[2] - pa[2])), 'YXZ');
          if (c === T.cars[0]) { T.body.setNextKinematicTranslation({ x: c.g.position.x, y: c.g.position.y, z: c.g.position.z }); T.body.setNextKinematicRotation(c.g.quaternion); }
          off += c.len + 0.8;
        }
      }
      // barriers come down while the train is within 250 m of a crossing
      blink += dt;
      let anyDown = false;
      for (const c of crossings) {
        const near = train && train.cars.some(k => Math.hypot(k.g.position.x - c.x, k.g.position.z - c.z) < 250);
        c.down += ((near ? 1 : 0) - c.down) * Math.min(1, dt * 1.2);
        for (const b of c.booms) b.boom.rotation.z = (1 - c.down) * Math.PI * 0.47;
        if (near) anyDown = true;
      }
      lampMat.emissiveIntensity = anyDown ? (Math.sin(blink * 6) > 0 ? 3 : 0.2) : 0;
    },
    get trainPos() { return train ? train.cars[0].g.position : null; },
  };
}

function stripeTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#d0201a'; g.fillRect(i * 8, 0, 8, 8); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(4, 1); t.colorSpace = THREE.SRGBColorSpace; return t;
}
