// Builds the static Svrljig world on real terrain: satellite-textured ground, draped roads and river,
// buildings, yards, trees detected from imagery, street lamps. Three.js meshes + Rapier colliders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Buf, ChunkedBuf, buildBuildings, chunkedInstances, chunkMeshes, CHUNK } from './buildings.js';
import { buildYards } from './yards.js';
import { buildChurch } from './church.js';
import { buildTownTerrain, terrainFog } from './terrain.js';
import { buildCustom, buildPool } from './custom.js';
import { buildRail } from './rail.js';
import { roadIndex, sidewalkWidth, buildSidewalks, SIDEWALK_RADIUS } from './sidewalks.js';

const _Y = new THREE.Vector3(0, 1, 0);
let seed = 4242;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const ROAD_COLORS = {
  drive: new THREE.Color('#4b4b4e'), primary: new THREE.Color('#434346'),
  foot: new THREE.Color('#a39783'), track: new THREE.Color('#8b7658'), gravel: new THREE.Color('#a39985'),
};

// subdivide a polyline so draped geometry follows the terrain
function densify(pts, maxLen) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.3) continue;
    const n = Math.ceil(L / maxLen);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
// ribbon draped over the terrain, `off` metres above it
function ribbon(buf, pts, width, off, color, H) {
  const clean = densify(pts, 4);
  if (clean.length < 2) return;
  const hw = width / 2, n = clean.length, L = [], Rr = [];
  for (let i = 0; i < n; i++) {
    const a = clean[Math.max(0, i - 1)], b = clean[i], c = clean[Math.min(n - 1, i + 1)];
    let d1x = b[0] - a[0], d1z = b[1] - a[1], d2x = c[0] - b[0], d2z = c[1] - b[1];
    let l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    if (i === 0) { d1x = d2x; d1z = d2z; l1 = l2; }
    if (i === n - 1) { d2x = d1x; d2z = d1z; l2 = l1; }
    let tx = d1x / l1 + d2x / l2, tz = d1z / l1 + d2z / l2; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const s = hw / Math.max(0.5, nx * (-d1z / l1) + nz * (d1x / l1));
    const rx = b[0] + nx * s, rz = b[1] + nz * s, lx = b[0] - nx * s, lz = b[1] - nz * s;
    Rr.push([rx, H(rx, rz) + off, rz]); L.push([lx, H(lx, lz) + off, lz]);
  }
  for (let i = 0; i < n - 1; i++) buf.quad(L[i], L[i + 1], Rr[i + 1], Rr[i], color);
}
function disc(buf, p, r, off, color, H, seg = 10) {
  const c = [p[0], H(p[0], p[1]) + off, p[1]];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = p[0] + Math.cos(a0) * r, z0 = p[1] + Math.sin(a0) * r, x1 = p[0] + Math.cos(a1) * r, z1 = p[1] + Math.sin(a1) * r;
    buf.tri(c, [x1, H(x1, z1) + off, z1], [x0, H(x0, z0) + off, z0], color);
  }
}
function splitSkip(pts, sk) {
  if (!sk || !sk.length) return [pts];
  const out = []; let cur = [], cum = 0;
  const inSkip = d => sk.some(([a, b]) => d > a && d < b);
  const dp = densify(pts, 1);
  for (let i = 0; i < dp.length; i++) {
    if (i) cum += Math.hypot(dp[i][0] - dp[i - 1][0], dp[i][1] - dp[i - 1][1]);
    if (inSkip(cum)) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(dp[i]);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
const polyArea = r => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
export function pointInPoly(x, z, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

export async function buildWorld(data, scene, RAPIER, world, T, base) {
  const H = T.heightAt;
  const out = { lampMats: [], bounds: null, green: data.green, heightAt: H };
  const [bx0, bx1, bz0, bz1] = T.meta.townTex;
  out.bounds = { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 };
  const inB = p => p[0] > bx0 && p[0] < bx1 && p[1] > bz0 && p[1] < bz1;

  // occupancy grid (5 m)
  const CELL = 5, gw = Math.ceil((bx1 - bx0) / CELL), gh = Math.ceil((bz1 - bz0) / CELL);
  const occ = new Uint8Array(gw * gh);
  const mark = (x, z, v = 1) => { const i = Math.floor((x - bx0) / CELL), j = Math.floor((z - bz0) / CELL); if (i >= 0 && j >= 0 && i < gw && j < gh) occ[j * gw + i] = Math.max(occ[j * gw + i], v); };
  const occAt = (x, z) => { const i = Math.floor((x - bx0) / CELL), j = Math.floor((z - bz0) / CELL); return i >= 0 && j >= 0 && i < gw && j < gh ? occ[j * gw + i] : 255; };

  // terrain (render + heightfield)
  const TT = await buildTownTerrain(T, scene, RAPIER, world, base, chunkMeshes, CHUNK);
  out.groundMat = TT.material;
  const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  // invisible boundary walls (tall: the terrain spans >150 m of height)
  const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2, hx = (bx1 - bx0) / 2, hz = (bz1 - bz0) / 2;
  for (const [x, z, sx, sz] of [[bx0, cz, 1, hz], [bx1, cz, 1, hz], [cx, bz0, hx, 1], [cx, bz1, hx, 1]])
    world.createCollider(RAPIER.ColliderDesc.cuboid(sx, 400, sz).setTranslation(x, 100, z), fixed);

  // river and streams, roads, centre lines — all draped over the terrain
  const waterBuf = new Buf(), waterCol = new THREE.Color('#4a7a8c');
  for (const w of data.water) {
    if (!w.p.some(inB)) continue;
    ribbon(waterBuf, w.p, w.w, 0.12, waterCol, H);
    for (const p of w.p) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) mark(p[0] + dx * 4, p[1] + dz * 4, 2);
  }
  const roadBuf = new Buf(), RI = roadIndex(data.roads), roadOff = r => (r.d ? (r.t === 'primary' ? 0.2 : 0.17) : 0.13);
  // OSM footways drawn next to a street duplicate (and wobble beside) the kerbed sidewalks: drop those stretches
  const besideStreet = (x, z) => Math.hypot(x, z) < SIDEWALK_RADIUS + 40 && RI.edge(x, z) < 3.2;
  for (const r of data.roads) {
    if (!r.p.some(inB) || r.br) continue; // bridges get their own deck (custom.js)
    const col = r.d ? (r.u ? ROAD_COLORS.gravel : r.t === 'primary' || r.t === 'secondary' ? ROAD_COLORS.primary : ROAD_COLORS.drive) : (r.t === 'track' ? ROAD_COLORS.track : ROAD_COLORS.foot);
    const off = roadOff(r);
    let pieces = splitSkip(r.p, r.sk);
    if (!r.d && r.t !== 'track') pieces = pieces.flatMap(pc => { const out = []; let cur = []; for (const q of densify(pc, 1)) { if (besideStreet(q[0], q[1])) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(q); } if (cur.length > 1) out.push(cur); return out; });
    for (const piece of pieces) ribbon(roadBuf, piece, r.w, off, col, H);
    if (r.d) { disc(roadBuf, r.p[0], r.w / 2, off - 0.01, col, H); disc(roadBuf, r.p[r.p.length - 1], r.w / 2, off - 0.01, col, H); }
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1], L = Math.hypot(x2 - x1, z2 - z1);
      for (let s = 0; s <= L; s += 3) mark(x1 + (x2 - x1) * s / L, z1 + (z2 - z1) * s / L, 3);
    }
  }
  const swBuf = new ChunkedBuf();
  out.sidewalkMetres = buildSidewalks(data.roads, RI, swBuf, H, roadOff, inB);
  const lineBuf = new Buf(), white = new THREE.Color('#e9e6dc');
  for (const r of data.roads) {
    if (!(r.t === 'primary' || r.t === 'secondary') || !r.p.some(inB) || r.br) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1], L = Math.hypot(x2 - x1, z2 - z1);
      for (let s = 1; s + 3 < L; s += 8) {
        const a = [x1 + (x2 - x1) * s / L, z1 + (z2 - z1) * s / L], c = [x1 + (x2 - x1) * (s + 3) / L, z1 + (z2 - z1) * (s + 3) / L];
        ribbon(lineBuf, [a, c], 0.18, 0.23, white, H);
      }
    }
  }
  // ground overlays (water, roads, lines, sidewalks) take the terrain's long haze, or they would show as sky-coloured
  // ribbons across the visible hills
  const mk = (f, extra = {}) => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f, side: THREE.DoubleSide, ...extra }); m.onBeforeCompile = sh => terrainFog(sh); return m; };
  for (const [buf, mat] of [[waterBuf, mk(-2, { roughness: 0.15, metalness: 0.3 })], [roadBuf, mk(-3)], [lineBuf, mk(-4)]]) {
    const m = new THREE.Mesh(buf.geometry(), mat); m.receiveShadow = true; scene.add(m);
  }
  swBuf.addTo(scene, mk(-3), false, true); // per 300 m tile, so far tiles are culled

  // buildings and yards
  const BD = buildBuildings(data, scene, RAPIER, world, fixed, inB, rnd, mark, H, RI);
  out.windowMats = BD.windowMats; out.buildingCount = BD.count;
  const CH = buildChurch(data, scene, RAPIER, world, H); if (CH) out.windowMats.push(...CH.windowMats);
  const Y = buildYards(data, scene, RAPIER, world, fixed, rnd, H);
  out.fenceColliders = Y.colliders;

  // hand-made landmarks
  if (!/nocustom/.test(location.search)) buildCustom(T, data, scene, RAPIER, world, H);
  out.rail = buildRail(data, scene, RAPIER, world, H, inB);
  const CU = T.meta.custom || {};
  const lot = CU.busStation?.lot, conZone = CU.school?.coniferZone;
  out.pool = buildPool(T, data, scene, RAPIER, world);
  const deck = CU.pool?.deck;

  // trees: positions/sizes detected from satellite canopy inside the imagery box; OSM forests elsewhere
  const [sx0, sx1, sz0, sz1] = data.satBox || [0, 0, 0, 0];
  const inSat = (x, z) => x > sx0 && x < sx1 && z > sz0 && z < sz1;
  const parks = data.green.filter(g => g.t === 'park');
  const trees = [], conifers = [];
  for (const [x, z, r] of data.sattrees || []) {
    if (!inB([x, z]) || occAt(x, z) >= 3 || (lot && pointInPoly(x, z, lot)) || (deck && pointInPoly(x, z, deck))) continue;
    const s = Math.min(2.2, Math.max(0.55, r / 1.9));
    if (conZone && pointInPoly(x, z, conZone) && rnd() < 0.7) conifers.push([x, z, Math.max(1.2, s)]);
    else if (parks.some(p => pointInPoly(x, z, p.p)) && rnd() < 0.5) conifers.push([x, z, s]); else trees.push([x, z, s]);
    mark(x, z, 1);
  }
  // hand-placed yard trees where the canopy layer has none (young or small trees)
  for (const pl of data.plots || []) for (const [x, z] of pl.st || []) {
    if (!inB([x, z]) || occAt(x, z) >= 3) continue;
    trees.push([x, z, 0.75 + rnd() * 0.45]); mark(x, z, 1);
  }
  for (const gr of data.green) {
    if (!['forest', 'wood', 'scrub', 'orchard'].includes(gr.t) || !gr.p.some(inB)) continue;
    let gx0 = 1e9, gx1 = -1e9, gz0 = 1e9, gz1 = -1e9; gr.p.forEach(p => { gx0 = Math.min(gx0, p[0]); gx1 = Math.max(gx1, p[0]); gz0 = Math.min(gz0, p[1]); gz1 = Math.max(gz1, p[1]); });
    const n = Math.min(600, Math.abs(polyArea(gr.p)) / 60);
    for (let k = 0, tries = 0; k < n && tries < n * 4; tries++) {
      const x = gx0 + rnd() * (gx1 - gx0), z = gz0 + rnd() * (gz1 - gz0);
      if (inSat(x, z) || !inB([x, z]) || !pointInPoly(x, z, gr.p) || occAt(x, z) !== 0) continue;
      trees.push([x, z, 0.8 + rnd() * 0.7]); mark(x, z, 1); k++;
    }
  }
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 2.6, 5, 1, true).translate(0, 1.1, 0);
  const crownGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(1.55, 0).translate(0, 3.7, 0),
    new THREE.IcosahedronGeometry(1.2, 0).translate(0.9, 3.2, 0.3),
    new THREE.IcosahedronGeometry(1.2, 0).translate(-0.8, 3.4, -0.4),
  ]);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b4330' }), crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true });
  // trees stand on the hills seen from afar: same long haze as the ground (sky-coloured ghost trees otherwise)
  trunkMat.onBeforeCompile = crownMat.onBeforeCompile = sh => terrainFog(sh);
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
  const treeItems = trees.map(([x, z, s]) => {
    world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 0.22 * s).setTranslation(x, H(x, z) + 1.5, z), fixed);
    return [x, z, s, rnd() * 6.28, 0.85 + rnd() * 0.35, 0.21 + rnd() * 0.08, 0.4 + rnd() * 0.2, 0.22 + rnd() * 0.12];
  });
  const place = ([x, z, s, rot, sy], m4) => m4.compose(pv.set(x, H(x, z) - 0.1, z), q.setFromAxisAngle(_Y, rot), sc.set(s, s * sy, s));
  chunkedInstances(scene, treeItems, trunkGeo, trunkMat, (it, m4) => { place(it, m4); return false; });
  chunkedInstances(scene, treeItems, crownGeo, crownMat, (it, m4, c) => { place(it, m4); c.setHSL(it[5], it[6], it[7]); return true; }, { cast: true, receive: true });
  if (conifers.length) {
    const coneGeo = new THREE.ConeGeometry(1.6, 7, 7).translate(0, 4.2, 0), stem = new THREE.CylinderGeometry(0.15, 0.2, 1.2, 5, 1, true).translate(0, 0.6, 0);
    const items = conifers.map(([x, z, s0]) => {
      const s = Math.max(0.7, s0);
      world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, 0.2 * s).setTranslation(x, H(x, z) + 1.5, z), fixed);
      return [x, z, s, 0.8 + rnd() * 0.3, 0.3 + rnd() * 0.06, 0.17 + rnd() * 0.06];
    });
    const cplace = ([x, z, s, w], m4) => m4.compose(pv.set(x, H(x, z) - 0.1, z), q.identity(), sc.set(s * w, s, s * w));
    chunkedInstances(scene, items, coneGeo, crownMat, (it, m4, c) => { cplace(it, m4); c.setHSL(it[4], 0.4, it[5]); return true; });
    chunkedInstances(scene, items, stem, trunkMat, (it, m4) => { cplace(it, m4); return false; });
  }
  out.treeCount = trees.length + conifers.length;

  // street lamps along every street in town: both sides (staggered) on main roads, one side alternating elsewhere
  const m4 = new THREE.Matrix4(), lampPts = [];
  const LAMP = { primary: 28, secondary: 30, tertiary: 32, unclassified: 36, residential: 36, living_street: 34 };
  // on the sidewalk just behind the kerb; never on another street's carriageway, near a junction or in a house
  const nearHouse = (x, z) => occAt(x, z) === 4 || occAt(x + 1.5, z) === 4 || occAt(x - 1.5, z) === 4 || occAt(x, z + 1.5) === 4 || occAt(x, z - 1.5) === 4;
  data.roads.forEach((r, id) => {
    const step = LAMP[r.t]; if (!step || r.br || !r.d) return;
    const both = r.t === 'primary' || r.t === 'secondary', sw = sidewalkWidth(r);
    let acc = 0, k = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1], L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.1) continue;
      const nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
      for (let s = (step - acc) % step; s < L; s += step, k++) {
        const side = both ? (k % 2 ? 1 : -1) : (k % 2 ? 1 : -1);
        const off = (r.w / 2 + (sw ? 0.5 : 0.9)) * side, x = x1 + (x2 - x1) * s / L + nx * off, z = z1 + (z2 - z1) * s / L + nz * off;
        if (!inB([x, z]) || Math.hypot(x, z) > 2200 || nearHouse(x, z)) continue;
        if (RI.edge(x, z, id) < 4 || RI.edge(x, z) < 0.25) continue; // junction / standing in a street
        lampPts.push([x, z, Math.atan2(-nz * side, -nx * side), H(x, z) + (sw ? roadOff(r) + 0.1 : 0)]);
      }
      acc = (acc + L) % step;
    }
  });
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.11, 6.3, 6).translate(0, 3.15, 0),
    new THREE.CylinderGeometry(0.04, 0.04, 1.3, 5).rotateZ(Math.PI / 2 - 0.25).translate(0.6, 6.35, 0),
  ]);
  const bulbGeo = new THREE.BoxGeometry(0.7, 0.12, 0.3).translate(1.25, 6.45, 0);
  const bulbMat = new THREE.MeshStandardMaterial({ color: '#ddd', emissive: '#ffd890', emissiveIntensity: 0 });
  const poleMat = new THREE.MeshStandardMaterial({ color: '#5a6066', metalness: 0.5, roughness: 0.5 });
  // warm pool of light on the ground under each lamp (additive decal, faded in at night)
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,214,140,1)'); gr.addColorStop(0.5, 'rgba(255,200,120,0.45)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const poolGeo = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(1.6, 0.3, 0);
  const lampXf = (it, m, c, im, i) => { const [x, z, a, y] = it; m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(new THREE.Euler(0, -a, 0)), new THREE.Vector3(1, 1, 1)); (it.refs || (it.refs = [])).push([im, i]); return false; };
  chunkedInstances(scene, lampPts, poleGeo, poleMat, lampXf, { cast: true });
  chunkedInstances(scene, lampPts, bulbGeo, bulbMat, lampXf, { cast: false });
  chunkedInstances(scene, lampPts, poolGeo, poolMat, lampXf, { cast: false });
  for (const it of lampPts) { const [x, z, , y] = it; it.col = world.createCollider(RAPIER.ColliderDesc.cylinder(3, 0.11).setTranslation(x, y + 3, z), fixed); }
  out.lampFixed = fixed; out.poleGeo = poleGeo; out.bulbGeo = bulbGeo; out.poleMat = poleMat; out.bulbMat = bulbMat;
  out.lampMats.push(bulbMat);
  out.lampPoolMat = poolMat;
  out.lampPts = lampPts;
  out.chunkMeshes = chunkMeshes;
  return out;
}
