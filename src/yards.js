// House yards ("dvorišta") from the baked plots: lawn, vegetable garden, driveway,
// street fence (low wall + metal bars, sheet-metal or wooden), wire/wood side fences, an open gate.
import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { ChunkedBuf, chunkedInstances } from './buildings.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
function tex(c) { const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t; }

// 1 m wide panels, transparent where the fence is open
// each texture spans PANEL metres horizontally and already contains its posts (no extra geometry)
const PANEL = 2.5;
function barsTex() { const [c, g] = canvas(160, 64); g.clearRect(0, 0, 160, 64); g.fillStyle = '#fff'; for (let x = 6; x < 160; x += 8) g.fillRect(x, 0, 3, 64); g.fillRect(0, 2, 160, 4); g.fillRect(0, 56, 160, 4); g.fillRect(0, 0, 6, 64); return tex(c); }
function wireTex() { const [c, g] = canvas(160, 64); g.clearRect(0, 0, 160, 64); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1.4; for (let k = -64; k < 224; k += 7) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k, 64); g.lineTo(k + 64, 0); g.stroke(); } g.fillStyle = '#fff'; g.fillRect(0, 0, 160, 2); g.fillStyle = '#555'; g.fillRect(0, 0, 4, 64); return tex(c); }
function woodTex() { const [c, g] = canvas(160, 64); g.clearRect(0, 0, 160, 64); for (let x = 2; x < 160; x += 11) { const l = 0.8 + Math.random() * 0.3; g.fillStyle = `rgb(${130 * l},${95 * l},${62 * l})`; g.fillRect(x, 4, 8, 60); g.beginPath(); g.moveTo(x, 4); g.lineTo(x + 4, 0); g.lineTo(x + 8, 4); g.fill(); } g.fillStyle = '#6b4c30'; g.fillRect(0, 14, 160, 4); g.fillRect(0, 48, 160, 4); g.fillRect(0, 0, 5, 64); return tex(c); }

export function buildYards(data, scene, RAPIER, world, fixed, rnd, Hf = () => 0) {
  const ground = new ChunkedBuf(), solid = new ChunkedBuf();
  const panels = { bars: new ChunkedBuf(), wire: new ChunkedBuf(), wood: new ChunkedBuf() };
  const all = [ground, solid, ...Object.values(panels)];
  const trees = [];
  const plinth = new THREE.Color('#d8d2c4'), concrete = new THREE.Color('#a4a098'), soil = new THREE.Color('#6e5236'), post = new THREE.Color('#5d6166');
  const WALLS = ['#e8e2d4', '#d9d3c5', '#cfc6b4', '#bfb8aa', '#e5dcc3'].map(c => new THREE.Color(c));
  const BARS = ['#2f3a33', '#3a3a3a', '#5b3b24', '#2c3f57', '#4a4f52', '#1f4a2c'].map(c => new THREE.Color(c));
  const GATES = ['#2f5a3a', '#5b3b24', '#3b3f44', '#2c4a6b', '#7a2f25'].map(c => new THREE.Color(c));
  const wireCol = new THREE.Color('#8d9396'), woodCol = new THREE.Color('#ffffff');
  const garden = [];
  let colliders = 0;

  function panel(buf, a, b, y0, y1, color) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = len / PANEL, ya = Hf(a[0], a[1]), yb = Hf(b[0], b[1]);
    buf.quad([a[0], ya + y0, a[1]], [b[0], yb + y0, b[1]], [b[0], yb + y1, b[1]], [a[0], ya + y1, a[1]], color, [0, 0], [u, 0], [u, 1], [0, 1]);
  }
  function wallSeg(a, b, y0, y1, th, color) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.05) return;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const gy = Hf(mx, mz), lo = gy + (y0 <= 0.01 ? -0.4 : y0), hi = gy + y1; // stepped on slopes, buried a bit
    solid.box(mx, (lo + hi) / 2, mz, ux, uz, len / 2, (hi - lo) / 2, th / 2, color);
  }
  function posts(a, b, every, h, s, color) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / every)), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    for (let k = 0; k <= n; k++) { const t = k / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, gy = Hf(x, z); solid.box(x, gy + (h - 0.4) / 2, z, ux, uz, s, (h + 0.4) / 2, s, color); }
  }
  function collider(a, b, h) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.3) return;
    const ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
    world.createCollider(RAPIER.ColliderDesc.cuboid(len / 2, h / 2, 0.12).setTranslation((a[0] + b[0]) / 2, Hf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) + h / 2, (a[1] + b[1]) / 2).setRotation(q).setFriction(0.3), fixed);
    colliders++;
  }

  const lot = data.custom?.busStation?.lot;
  const inLot = (x, z) => { if (!lot) return false; let ins = false; for (let i = 0, j = lot.length - 1; i < lot.length; j = i++) { const [xi, zi] = lot[i], [xj, zj] = lot[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
  for (const pl of data.plots) {
    const ring = pl.p;
    for (const b of all) b.at(ring[0][0], ring[0][1]);
    // driveway from the gate into the yard
    if (pl.g) {
      const [x0, z0, x1, z1] = pl.g, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, gx = (x1 - x0), gz = (z1 - z0), gl = Math.hypot(gx, gz);
      let nx = gz / gl, nz = -gx / gl; // pick the normal pointing into the plot
      let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
      if ((cx - mx) * nx + (cz - mz) * nz < 0) { nx = -nx; nz = -nz; }
      // open gate leaves (sheet metal), swung ~70° into the yard
      const gcol = pl.gtc ? new THREE.Color(pl.gtc) : GATES[Math.floor(rnd() * GATES.length)], ang = 1.2;
      const ux = gx / gl, uz = gz / gl, half = gl / 2, ca = Math.cos(ang), sa = Math.sin(ang);
      const leaf1 = [x0 + (ux * ca + nx * sa) * half, z0 + (uz * ca + nz * sa) * half];
      const leaf2 = [x1 + (-ux * ca + nx * sa) * half, z1 + (-uz * ca + nz * sa) * half];
      if (pl.gt && panels[pl.gt]) { // gate type: bar / wooden / wire leaves
        const pb = panels[pl.gt], col = pl.gt === 'wood' ? woodCol : pl.gt === 'wire' ? wireCol : gcol;
        panel(pb, [x0, z0], leaf1, 0.08, 1.6, col); panel(pb, [x1, z1], leaf2, 0.08, 1.6, col);
      } else { wallSeg([x0, z0], leaf1, 0.08, 1.7, 0.05, gcol); wallSeg([x1, z1], leaf2, 0.08, 1.7, 0.05, gcol); }
      // gate pillars
      solid.box(x0, Hf(x0, z0) + 0.7, z0, ux, uz, 0.2, 1.1, 0.2, plinth); solid.box(x1, Hf(x1, z1) + 0.7, z1, ux, uz, 0.2, 1.1, 0.2, plinth);
    }
    // fences
    const [ftFront, ftSide] = pl.ft;
    const wallCol = WALLS[Math.floor(rnd() * WALLS.length)], barCol = pl.fc ? new THREE.Color(pl.fc) : BARS[Math.floor(rnd() * BARS.length)];
    const pieces = [];
    for (const f of pl.f) {
      const L = Math.hypot(f[2] - f[0], f[3] - f[1]), n = Math.max(1, Math.ceil(L / 3));
      for (let k = 0; k < n; k++) pieces.push([f[0] + (f[2] - f[0]) * k / n, f[1] + (f[3] - f[1]) * k / n, f[0] + (f[2] - f[0]) * (k + 1) / n, f[1] + (f[3] - f[1]) * (k + 1) / n, f[4]]);
    }
    const hedgeCol = new THREE.Color('#3f6a2c');
    for (const f of pieces) {
      const a = [f[0], f[1]], b = [f[2], f[3]], front = f[4] === 1, type = front ? ftFront : ftSide;
      if (front && pl.hd && !inLot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) { // hedge just inside the street fence
        let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let hx = (b[1] - a[1]) / L, hz = -(b[0] - a[0]) / L;
        if ((cx - a[0]) * hx + (cz - a[1]) * hz < 0) { hx = -hx; hz = -hz; }
        wallSeg([a[0] + hx * 0.55, a[1] + hz * 0.55], [b[0] + hx * 0.55, b[1] + hz * 0.55], 0, 1.5 + rnd() * 0.4, 0.7, hedgeCol.clone().multiplyScalar(0.85 + rnd() * 0.3));
      }
      if (inLot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue;
      if (type === 'none') continue;
      if (type === 'sheet') { wallSeg(a, b, 0.05, 1.7, 0.04, pl.fc ? new THREE.Color(pl.fc) : GATES[Math.floor(rnd() * GATES.length)]); posts(a, b, 2.5, 1.75, 0.05, post); collider(a, b, 1.7); continue; }
      if (type === 'wallbars') {
        wallSeg(a, b, 0, 0.6, 0.22, wallCol); panel(panels.bars, a, b, 0.6, 1.55, barCol);
        posts(a, b, 2.6, 1.65, 0.16, wallCol); collider(a, b, 1.6);
      } else if (type === 'bars') {
        wallSeg(a, b, 0, 0.12, 0.18, concrete); panel(panels.bars, a, b, 0.1, 1.5, barCol); collider(a, b, 1.5);
      } else if (type === 'wall') {
        wallSeg(a, b, 0, front ? 1.7 : 1.9, 0.2, front ? wallCol : new THREE.Color('#b7b2a8')); collider(a, b, 1.8);
      } else if (type === 'wood') {
        panel(panels.wood, a, b, 0.05, 1.35, woodCol); collider(a, b, 1.3);
      } else { // wire mesh on metal posts
        panel(panels.wire, a, b, 0.05, 1.45, wireCol); collider(a, b, 1.4);
      }
    }
    for (const t of pl.t) trees.push(t);
  }

  const grass = (() => {
    const [c, g] = canvas(256, 256); g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6000; i++) { const l = 150 + Math.random() * 105; g.fillStyle = `rgba(${l},${l},${l * 0.9},0.5)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 2 + Math.random() * 5); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(120,100,70,0.25)'; g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 10, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const groundMat = new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
  ground.addTo(scene, groundMat, false, true);
  solid.addTo(scene, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  const pmats = { bars: barsTex(), wire: wireTex(), wood: woodTex() };
  for (const k of Object.keys(panels))
    panels[k].addTo(scene, new THREE.MeshStandardMaterial({ map: pmats[k], vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, metalness: k === 'wood' ? 0 : 0.3 }));
  // garden plants: tiny instanced bushes, no shadows (there are tens of thousands)
  if (garden.length) {
    const geo = new THREE.OctahedronGeometry(0.28, 0).translate(0, 0.2, 0);
    chunkedInstances(scene, garden, geo, new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.9 }), ([x, z, s], m4, c) => {
      m4.makeScale(s, s * (0.8 + rnd() * 0.8), s).setPosition(x, 0, z); c.setHSL(0.25 + rnd() * 0.08, 0.5, 0.28 + rnd() * 0.1); return true;
    }, { cast: false });
  }
  return { trees, colliders };
}
