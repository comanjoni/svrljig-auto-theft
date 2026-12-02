// Bake raw Overpass JSON (data/raw.json) into compact local-meter JSON (public/svrljig.json).
// Coordinates: x = east (m), z = south (m) => north is -z. Origin = town centre.
// Besides the OSM geometry this derives what OSM does not have: building kinds/storeys,
// house plots (yards) from a Voronoi partition clipped by streets, fences, gates and yard props.
import fs from 'node:fs';
import { Delaunay } from 'd3-delaunay';
import { sidewalkWidth } from '../src/sidewalks.js';
import { latin } from './latin.mjs';

const raw = JSON.parse(latin(fs.readFileSync(new URL('../data/raw.json', import.meta.url), 'utf8')));
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = a => a[Math.floor(rnd() * a.length)];
const r2 = v => Math.round(v * 100) / 100;

const ways = raw.elements.filter(e => e.type === 'way' && e.geometry);
const bc = ways.filter(w => w.tags.building).map(w => {
  const g = w.geometry; let la = 0, lo = 0; g.forEach(p => { la += p.lat; lo += p.lon; });
  return [la / g.length, lo / g.length];
});
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
const LAT0 = med(bc.map(c => c[0])), LON0 = med(bc.map(c => c[1]));
const R = 6378137, kx = Math.cos(LAT0 * Math.PI / 180) * R * Math.PI / 180, kz = R * Math.PI / 180;
const P = p => [r2((p.lon - LON0) * kx), r2(-(p.lat - LAT0) * kz)];

const ROADW = { primary: 9, secondary: 8, tertiary: 7, unclassified: 6, residential: 6, living_street: 5, service: 4, track: 3, footway: 2, path: 1.6, pedestrian: 4, steps: 2, cycleway: 2 };
const DRIVABLE = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
// facade colours seen around Svrljig: white, cream, ochre, salmon, light grey "demit", a few greens/blues
const FACADES = ['#f1ece0', '#efe3c4', '#e9d39c', '#e8c48f', '#efc9ae', '#e3b7a0', '#d9d6cf', '#c9c3b6', '#f3efe6', '#e6dcc0', '#d7e0c8', '#cfdbe0', '#ead8b8', '#f0d9a8'];
const ROOFS = ['#a8512f', '#9c472b', '#b25e36', '#8e3f28', '#b86a42', '#7f3a26', '#a4583a'];

const out = { origin: [LAT0, LON0], roads: [], buildings: [], water: [], waterAreas: [], green: [], plots: [] };
const area = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; a += x1 * z2 - x2 * z1; } return a / 2; };
const centroid = r => { let x = 0, z = 0; r.forEach(p => { x += p[0]; z += p[1]; }); return [x / r.length, z / r.length]; };
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    let ux = b[0] - a[0], uz = b[1] - a[1]; const l = Math.hypot(ux, uz); if (l < 0.5) continue; ux /= l; uz /= l;
    let mi = 1e9, ma = -1e9, mi2 = 1e9, ma2 = -1e9;
    for (const p of r) { const s = p[0] * ux + p[1] * uz, t = -p[0] * uz + p[1] * ux; mi = Math.min(mi, s); ma = Math.max(ma, s); mi2 = Math.min(mi2, t); ma2 = Math.max(ma2, t); }
    const ar = (ma - mi) * (ma2 - mi2);
    if (!best || ar < best.area) { const cs = (mi + ma) / 2, ct = (mi2 + ma2) / 2; best = { area: ar, cx: cs * ux - ct * uz, cz: cs * uz + ct * ux, ux, uz, L: ma - mi, W: ma2 - mi2 }; }
  }
  return best;
}
function pointInPoly(x, z, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
const segDist = (px, pz, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / L2));
  return Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz);
};

// ---------- raw features ----------
const rawBuildings = [];
for (const w of ways) {
  const t = w.tags, pts = w.geometry.map(P);
  if (t.highway && ROADW[t.highway] && !t.area) {
    const unpaved = ['unpaved', 'ground', 'gravel', 'dirt', 'compacted', 'fine_gravel', 'grass'].includes(t.surface) || t.highway === 'track';
    out.roads.push({ t: t.highway, w: ROADW[t.highway], d: DRIVABLE.has(t.highway) ? 1 : 0, u: unpaved ? 1 : 0, br: t.bridge && t.bridge !== 'no' ? 1 : 0, n: t.name || '', ids: w.nodes, p: pts });
  } else if (t.building) {
    const ring = pts.slice(0, -1);
    if (ring.length < 3) continue;
    const a = area(ring); if (Math.abs(a) < 4) continue;
    if (a < 0) ring.reverse();
    rawBuildings.push({ ring, a: Math.abs(a), t, id: w.id });
  } else if (t.waterway) {
    const ww = { river: 9, stream: 2.5, canal: 4, ditch: 1.5, drain: 1.5 }[t.waterway];
    if (ww) out.water.push({ w: ww, n: t.name || '', p: pts });
  } else if (t.natural === 'water') {
    out.waterAreas.push(pts.slice(0, -1));
  } else if (t.leisure || t.landuse || t.natural) {
    const k = t.leisure || t.landuse || t.natural;
    if (pts.length > 3) out.green.push({ t: k, p: pts.slice(0, -1) });
  }
}
for (const r of raw.elements.filter(e => e.type === 'relation'))
  for (const m of r.members || []) if (m.role === 'outer' && m.geometry) out.waterAreas.push(m.geometry.map(P));

// ---------- railway (data/rail.json, separate Overpass query) ----------
const railPath = new URL('../data/rail.json', import.meta.url);
out.rail = []; out.crossings = []; out.railStations = [];
if (fs.existsSync(railPath)) {
  const rj = JSON.parse(latin(fs.readFileSync(railPath, 'utf8')));
  for (const e of rj.elements) {
    if (e.type === 'way' && e.geometry && /rail/.test(e.tags.railway)) out.rail.push({ p: e.geometry.map(P), n: e.tags.name || '' });
    else if (e.type === 'node' && e.tags.railway === 'level_crossing') out.crossings.push({ x: P(e)[0], z: P(e)[1], b: e.tags['crossing:barrier'] || 'yes' });
    else if (e.type === 'node' && /station|halt/.test(e.tags.railway)) out.railStations.push({ x: P(e)[0], z: P(e)[1], n: e.tags.name || '' });
  }
}

// ---------- swimming pools (data/leisure.json, separate Overpass query) ----------
out.pools = [];
{
  const lp = new URL('../data/leisure.json', import.meta.url);
  if (fs.existsSync(lp)) for (const e of JSON.parse(latin(fs.readFileSync(lp, 'utf8'))).elements)
    if (e.type === 'way' && e.tags.leisure === 'swimming_pool' && e.geometry && e.geometry.length > 8) { const r = e.geometry.map(P).slice(0, -1); if (area(r) < 0) r.reverse(); out.pools.push({ id: e.id, p: r }); }
}

// ---------- every road crossing a river or stream gets a bridge ----------
{
  const segX = (a, b, c, d) => { // intersection params of segments ab and cd
    const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
  };
  let made = 0;
  const added = [];
  for (const r of out.roads) {
    if (r.br) continue;
    const cum = [0]; for (let i = 1; i < r.p.length; i++) cum.push(cum[i - 1] + Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]));
    const total = cum[cum.length - 1];
    for (const w of out.water) {
      const big = w.w >= 6;
      for (let i = 0; i < r.p.length - 1; i++) for (let j = 0; j < w.p.length - 1; j++) {
        const t = segX(r.p[i], r.p[i + 1], w.p[j], w.p[j + 1]); if (t === null) continue;
        // skip if an OSM bridge already spans this point
        const X = [r.p[i][0] + (r.p[i + 1][0] - r.p[i][0]) * t, r.p[i][1] + (r.p[i + 1][1] - r.p[i][1]) * t];
        if (out.roads.some(o => o.br && o.p.some(q => Math.hypot(q[0] - X[0], q[1] - X[1]) < 15))) continue;
        const sAt = cum[i] + (cum[i + 1] - cum[i]) * t, half = big ? 19 : w.w / 2 + 3.5;
        const s0 = Math.max(0, sAt - half), s1 = Math.min(total, sAt + half);
        const at = s => { let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); return [r2(r.p[k - 1][0] + (r.p[k][0] - r.p[k - 1][0]) * f), r2(r.p[k - 1][1] + (r.p[k][1] - r.p[k - 1][1]) * f)]; };
        const pts = [at(s0)]; for (let k = 1; k < cum.length; k++) if (cum[k] > s0 && cum[k] < s1) pts.push(r.p[k]); pts.push(at(s1));
        (r.sk = r.sk || []).push([r2(s0), r2(s1)]);
        added.push({ t: r.t, w: r.w, d: r.d, u: 0, br: 1, auto: 1, n: r.n, p: pts });
        made++;
      }
    }
  }
  out.roads.push(...added);
  console.log('auto bridges over rivers/streams:', made);
}

// ---------- building kinds ----------
// k: 'h' house, 'o' outbuilding (shed/garage/summer kitchen), 'a' apartment block, 'p' public/commercial
for (const b of rawBuildings) {
  const t = b.t, hasAddr = !!t['addr:housenumber'];
  const [cx, cz] = centroid(b.ring), dc = Math.hypot(cx, cz);
  let k, lv = parseInt(t['building:levels']);
  if (t.building === 'apartments' || (b.a > 330 && dc < 450 && t.building === 'yes')) k = 'a';
  else if (['industrial', 'school', 'retail', 'church', 'train_station', 'grandstand', 'commercial', 'public'].includes(t.building) || t.amenity || b.a > 450) k = 'p';
  else if (['garage', 'garages', 'shed', 'roof', 'hut', 'kiosk'].includes(t.building) || (!hasAddr && b.a < 70)) k = 'o';
  else k = 'h';
  if (!(lv > 0)) {
    if (k === 'o') lv = 1;
    else if (k === 'h') { const r = rnd(); lv = r < 0.58 ? 1 : r < 0.95 ? 2 : 3; if (b.a < 75 && lv > 1 && rnd() < 0.6) lv = 1; }
    else if (k === 'a') lv = 3 + Math.floor(rnd() * 2);
    else lv = 1 + Math.floor(rnd() * 2);
  }
  // material: plastered facade, unfinished brick/block (very common), or grey render
  const brick = k === 'h' ? rnd() < 0.17 : k === 'o' ? rnd() < 0.45 : false;
  const ob = obb(b.ring);
  const addr = t['addr:street'] ? `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim() : '';
  out.buildings.push({ id: b.id, ad: addr, p: b.ring, k, l: lv, c: pick(FACADES), r: pick(ROOFS), b: brick ? 1 : 0, s: k === 'o' ? 1 : 0, n: t.name || '', o: [r2(ob.cx), r2(ob.cz), +ob.ux.toFixed(4), +ob.uz.toFixed(4), r2(ob.L), r2(ob.W)] });
}

// ---------- per-building attributes ----------
const svPath = new URL('../data/sv_attrs.json', import.meta.url);
const SV = fs.existsSync(svPath) ? JSON.parse(fs.readFileSync(svPath)) : {};
{
  let n = 0; const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  for (const b of out.buildings) {
    const v = SV[b.id]; if (!v) continue; n++;
    if (v.floors >= 1 && v.floors <= 8) b.l = Math.round(v.floors);
    if (b.k === 'o' && b.l >= 1 && (v.shop || v.floors >= 2)) b.k = 'h';
    const f = hex(v.facade); if (f) b.c = f;
    b.b = v.material === 'brick' ? 1 : 0;
    b.rf = { hip: 'hip', gable: 'gable', flat: 'flat', mansard: 'hip', complex: 'hip' }[v.roof] || undefined;
    if (v.attic) b.at = 1; if (v.balcony) b.bal = 1; if (v.porch) b.po = 1; if (v.shop) b.sh = 1; if (v.garage) b.ga = 1;
    const ac = hex(v.accent); if (ac) b.ac = ac;
    if (v.fence) b.fe = v.fence; const fc = hex(v.fenceColor); if (fc) b.fc = fc;
    b.sv = 1;
  }
  console.log('building attributes applied:', n);
}
// second, detailed pass: overrides the first pass and adds the street facade layout,
// shutters, door/garage colours, balcony span, chimneys, dormers, ridge direction and the front yard
const sv2Path = new URL('../data/sv_attrs2.json', import.meta.url);
const SV2 = fs.existsSync(sv2Path) ? JSON.parse(fs.readFileSync(sv2Path)) : {};
{
  let n = 0; const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
  for (const b of out.buildings) {
    const v = SV2[b.id]; if (!v || !v.ok) continue; n++;
    if (v.floors >= 1 && v.floors <= 8) b.l = Math.round(v.floors);
    if (b.k === 'o' && (v.shop || v.floors >= 2 || (Array.isArray(v.front) && v.front.join('').match(/[wWdDa]/)))) b.k = 'h';
    const f = hex(v.facade); if (f) b.c = f;
    b.b = v.material === 'brick' ? 1 : 0; if (v.material === 'mixed') b.mx = 1;
    b.rf = { hip: 'hip', gable: 'gable', halfhip: 'gable', flat: 'flat', mansard: 'hip', complex: 'hip' }[v.roof] || b.rf;
    const rc = hex(v.roofColor); if (rc) b.r = rc;
    for (const k of ['at', 'bal', 'po', 'sh', 'ga', 'ac', 'fc']) delete b[k];
    if (v.attic) b.at = 1; if (v.porch) b.po = 1; if (v.shop) b.sh = 1; if (v.garage) b.ga = 1; if (v.unfinished) b.un = 1;
    const ac = hex(v.accent); if (ac) b.ac = ac;
    const tr = hex(v.trim); if (tr) b.tr = tr;
    if (v.fence) b.fe = v.fence; const fc = hex(v.fenceColor); if (fc) b.fc = fc;
    if (Array.isArray(v.front)) {
      const fl = v.front.filter(s => typeof s === 'string');
      const bs = fl.find(s => /^B:/i.test(s)); if (bs) b.bs = bs.slice(2).replace(/[^wWnadDbsg-]/g, '');
      const fr = fl.filter(s => !/^B:/i.test(s)).map(s => s.replace(/[^wWnadDbsg-]/g, '')).slice(0, 8);
      if (fr.some(s => s.length)) b.fr = fr;
    }
    b.wf = { white: '#f4f4f0', brown: '#5a3a24', wood: '#8a5a32', grey: '#7d8085', black: '#2a2a2a' }[v.frame] || '#f4f4f0';
    b.st = { roller: 'r', wood: 'w', none: 'n', mixed: 'm' }[v.shutters] || 'n';
    const sc = hex(v.shutterColor); if (sc) b.sc = sc;
    const sd = num(v.shutterDown, 0, 1); if (sd !== null) b.sd = +sd.toFixed(2);
    const dc = hex(v.doorColor); if (dc) b.dc = dc;
    const gc = hex(v.garageColor); if (gc) b.gcl = gc;
    if (v.balcony && typeof v.balcony === 'object') {
      const bl = v.balcony, fr = num(bl.from, 0, 1) ?? 0.2, to = num(bl.to, 0, 1) ?? 0.8;
      if (to - fr > 0.08) b.bl = [Math.max(1, Math.round(bl.floor || 1)), +fr.toFixed(2), +to.toFixed(2), bl.rail || 'metal', hex(bl.railColor) || '#e8e8e4'];
    }
    const ch = num(v.chimneys, 0, 4); if (ch !== null) b.ch = Math.round(ch);
    const dm = num(v.dormers, 0, 6); if (dm !== null) b.dm = Math.round(dm);
    if (v.ridge === 'along' || v.ridge === 'across') b.rg = v.ridge[1]; // 'l' along / 'c' across
    if (v.overhang === 'large') b.oh = 1;
    if (Array.isArray(v.extras) && v.extras.length) b.ex = v.extras.filter(e => typeof e === 'string').map(e => e.slice(0, 2));
    const car = v.yardCar && typeof v.yardCar === 'object' ? [hex(v.yardCar.color) || '#9a9a9a', v.yardCar.type || 'sedan'] : null;
    b.yd = { t: Math.round(num(v.trees, 0, 6) ?? 0), hd: v.hedge ? 1 : 0, car, gt: v.gate || null, gtc: hex(v.gateColor), side: v.yardSide || null,
      sb: num(v.setback, 0, 30), gr: v.ground || null, fh: num(v.fenceHeight, 0.4, 3) };
    b.sv = 2;
  }
  console.log('building attributes pass 2 applied:', n);
}

// ---------- shopfronts (data/shops.json, entered by hand): names, sign text and colours ----------
const shopPath = new URL('../data/shops.json', import.meta.url);
const SHOPS = fs.existsSync(shopPath) ? JSON.parse(latin(fs.readFileSync(shopPath, 'utf8'))) : {};
{
  let n = 0, nu = 0; const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  const num = (v, lo, hi, d = null) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const txt = (v, n = 28) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
  for (const b of out.buildings) {
    const v = SHOPS[b.id]; if (!v || !v.ok) continue;
    const units = (Array.isArray(v.units) ? v.units : []).filter(u => u && typeof u === 'object').slice(0, 6).map(u => {
      const x = Array.isArray(u.x) ? [num(u.x[0], 0, 1, 0), num(u.x[1], 0, 1, 1)] : [0, 1];
      const o = { kind: typeof u.kind === 'string' ? u.kind : 'other', x: [+Math.min(x[0], x[1]).toFixed(2), +Math.max(x[0], x[1]).toFixed(2)] };
      if (u.name) o.name = txt(u.name, 32);
      if (u.sign && txt(u.sign.text)) o.sign = { text: txt(u.sign.text), sub: txt(u.sign.sub, 30), bg: hex(u.sign.bg), fg: hex(u.sign.fg), type: u.sign.type || 'board', where: u.sign.where || 'fascia', w: num(u.sign.w, 0.15, 1, 0.85) };
      if (u.blade && typeof u.blade === 'object') o.blade = { text: txt(u.blade.text, 14), bg: hex(u.blade.bg), fg: hex(u.blade.fg), shape: u.blade.shape || 'box' };
      if (u.awning && typeof u.awning === 'object') o.awning = { color: hex(u.awning.color) || '#7a2a24', stripe: hex(u.awning.stripe), type: u.awning.type || 'fold' };
      if (typeof u.display === 'string') o.display = u.display;
      o.glass = ['full', 'window', 'none'].includes(u.glass) ? u.glass : 'full';
      const fr = hex(u.frame); if (fr) o.frame = fr;
      const t = u.terrace; if (t && typeof t === 'object' && num(t.tables, 0, 12, 0) > 0) o.terrace = { tables: Math.round(num(t.tables, 1, 12, 2)), chairs: hex(t.chairs), tableColor: hex(t.tableColor),
        umbrellas: Math.round(num(t.umbrellas, 0, 6, 0)), umbrellaColor: hex(t.umbrellaColor), cover: t.cover || 'none', fence: t.fence || 'none', depth: num(t.depth, 1.2, 6, 2.5), side: t.side || 'front' };
      if (Array.isArray(u.extras)) o.extras = u.extras.filter(e => typeof e === 'string').slice(0, 8);
      return o;
    }).filter(u => u.x[1] - u.x[0] > 0.04);
    const up = v.upper && txt(v.upper.text, 40) ? { text: txt(v.upper.text, 40), bg: hex(v.upper.bg), fg: hex(v.upper.fg), floor: Math.round(num(v.upper.floor, 1, 8, b.l || 1)) } : null;
    if (!units.length && !up) continue;
    b.sp = { units }; if (up) b.sp.upper = up; n++; nu += units.length;
  }
  console.log('shopfronts applied:', n, 'buildings,', nu, 'units');
}
// landmarks modelled by hand in the game (src/church.js)
for (const b of out.buildings) if (b.id === 435782013) b.lm = 'church';

// ---------- manual overrides (in-game editor export) ----------
const ovPath = new URL('../data/overrides.json', import.meta.url);
if (fs.existsSync(ovPath)) {
  const ov = JSON.parse(fs.readFileSync(ovPath)); let n = 0;
  for (const b of out.buildings) if (ov[b.id]) { Object.assign(b, ov[b.id]); n++; }
  console.log('overrides applied:', n);
}

// ---------- keep buildings off carriageways and sidewalks ----------
// OSM footprints and road centrelines disagree by a metre or more, so some houses stood in the street or on the
// pavement. Each such building is moved straight back from the street until it clears the carriageway plus the
// sidewalk; if that would push it into another building (or more than 5 m), the street side is trimmed instead.
{
  const SG = new Map(), C = 25, gk = (i, j) => i * 100003 + j;
  out.roads.forEach(r => {
    if (!r.d || r.br) return;
    const sw = sidewalkWidth(r), need = r.w / 2 + (sw ? sw + 0.15 : r.t === 'service' ? 0.15 : 0.4);
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) continue;
      const s = { a, b, hw: r.w / 2, need };
      for (let gi = Math.floor((Math.min(a[0], b[0]) - need) / C); gi <= Math.floor((Math.max(a[0], b[0]) + need) / C); gi++)
        for (let gj = Math.floor((Math.min(a[1], b[1]) - need) / C); gj <= Math.floor((Math.max(a[1], b[1]) + need) / C); gj++) { const k = gk(gi, gj); if (!SG.has(k)) SG.set(k, []); SG.get(k).push(s); }
    }
  });
  const segsNear = ring => { const s = new Set(); for (const p of ring) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const v of SG.get(gk(Math.floor(p[0] / C) + di, Math.floor(p[1] / C) + dj)) || []) s.add(v); return [...s]; };
  const samples = ring => { const o = []; for (let i = 0; i < ring.length; i++) { const A = ring[i], B = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 0.4)); for (let k = 0; k < n; k++) o.push([A[0] + (B[0] - A[0]) * k / n, A[1] + (B[1] - A[1]) * k / n]); } return o; };
  const closest = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); return [a[0] + dx * t, a[1] + dz * t]; };
  // the street segments a building must clear: not ones whose centreline runs through it (driveway into a garage)
  const relevant = (ring, segs) => { const [cx, cz] = centroid(ring); return segs.filter(s => segDist(cx, cz, s.a, s.b) > s.hw && !ring.some(p => segDist(p[0], p[1], s.a, s.b) < 0.05) && !(pointInPoly(s.a[0], s.a[1], ring) || pointInPoly(s.b[0], s.b[1], ring))); };
  const worst = (ring, segs) => { let best = null; for (const p of samples(ring)) for (const s of segs) { const d = segDist(p[0], p[1], s.a, s.b), pen = s.need - d; if (pen > 0.02 && (!best || pen > best.pen)) best = { pen, p, s, d }; } return best; };
  const bbOf = r => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0, z0, x1, z1]; };
  const BG = new Map(), bk = (x, z) => gk(Math.floor(x / 20), Math.floor(z / 20));
  const addB = (b) => { const [x0, z0, x1, z1] = bbOf(b.p); for (let i = Math.floor(x0 / 20); i <= Math.floor(x1 / 20); i++) for (let j = Math.floor(z0 / 20); j <= Math.floor(z1 / 20); j++) { const k = gk(i, j); if (!BG.has(k)) BG.set(k, new Set()); BG.get(k).add(b); } };
  out.buildings.forEach(addB);
  const nearB = ring => { const [x0, z0, x1, z1] = bbOf(ring), s = new Set(); for (let i = Math.floor(x0 / 20) - 1; i <= Math.floor(x1 / 20) + 1; i++) for (let j = Math.floor(z0 / 20) - 1; j <= Math.floor(z1 / 20) + 1; j++) for (const b of BG.get(gk(i, j)) || []) s.add(b); return s; };
  const overlaps = (r1, r2) => { const sh = r => r.map(p => p); const shrink = (r) => { const [cx, cz] = centroid(r); return r.map(p => [cx + (p[0] - cx) * 0.97, cz + (p[1] - cz) * 0.97]); };
    const a = shrink(r1), b = shrink(r2); return samples(a).some(p => pointInPoly(p[0], p[1], b)) || samples(b).some(p => pointInPoly(p[0], p[1], a)); };
  const clipHalf = (ring, nx, nz, c) => { const res = []; for (let i = 0; i < ring.length; i++) { const A = ring[i], B = ring[(i + 1) % ring.length], da = nx * A[0] + nz * A[1] - c, db = nx * B[0] + nz * B[1] - c; if (da >= 0) res.push(A); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); res.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } } return res; };
  let moved = 0, trimmed = 0, left = 0, maxShift = 0;
  for (const b of out.buildings) {
    const segs = relevant(b.p, segsNear(b.p)); if (!segs.length) continue;
    if (!worst(b.p, segs)) continue;
    const before = new Set([...nearB(b.p)].filter(o => o !== b && overlaps(o.p, b.p)));
    // 1) move back
    let ring = b.p.map(p => [p[0], p[1]]), tx = 0, tz = 0;
    for (let it = 0; it < 12; it++) {
      const w = worst(ring, relevant(ring, segsNear(ring))); if (!w) break;
      const q = closest(w.p[0], w.p[1], w.s.a, w.s.b); let dx = w.p[0] - q[0], dz = w.p[1] - q[1], l = Math.hypot(dx, dz);
      if (l < 0.05) { const [cx, cz] = centroid(ring), q2 = closest(cx, cz, w.s.a, w.s.b); dx = cx - q2[0]; dz = cz - q2[1]; l = Math.hypot(dx, dz) || 1; }
      const m = w.pen + 0.03; tx += dx / l * m; tz += dz / l * m; ring = b.p.map(p => [p[0] + tx, p[1] + tz]);
    }
    const sh = Math.hypot(tx, tz), ok = !worst(ring, relevant(ring, segsNear(ring))) && sh <= 5 && ![...nearB(ring)].some(o => o !== b && !before.has(o) && overlaps(o.p, ring));
    if (ok) { b.p = ring.map(p => [r2(p[0]), r2(p[1])]); moved++; maxShift = Math.max(maxShift, sh); }
    else {
      // 2) trim the street side: cut along every intruding street's clearance line
      let r = b.p.map(p => [p[0], p[1]]);
      for (let it = 0; it < 6; it++) {
        const w = worst(r, segs); if (!w) break;
        const [cx, cz] = centroid(b.p), q = closest(cx, cz, w.s.a, w.s.b), dx = w.s.b[0] - w.s.a[0], dz = w.s.b[1] - w.s.a[1], L = Math.hypot(dx, dz);
        let nx = -dz / L, nz = dx / L; if (nx * (cx - q[0]) + nz * (cz - q[1]) < 0) { nx = -nx; nz = -nz; }
        const r1 = clipHalf(r, nx, nz, nx * w.s.a[0] + nz * w.s.a[1] + w.s.need + 0.03);
        if (r1.length < 3) break; r = r1;
      }
      if (r.length >= 3 && Math.abs(area(r)) > Math.max(12, Math.abs(area(b.p)) * 0.45) && !worst(r, segs)) { b.p = r.map(p => [r2(p[0]), r2(p[1])]); trimmed++; }
      else { left++; if (b.k === 'o') b.gone = 1; continue; } // a shed that cannot be fixed is dropped
    }
    const ob = obb(b.p); b.o = [r2(ob.cx), r2(ob.cz), +ob.ux.toFixed(4), +ob.uz.toFixed(4), r2(ob.L), r2(ob.W)];
    addB(b);
  }
  out.buildings = out.buildings.filter(b => !b.gone);
  console.log('buildings kept off streets: moved', moved, '(max', maxShift.toFixed(1), 'm) trimmed', trimmed, 'left', left);
}

// ---------- spatial grids ----------
function grid(cell) {
  const m = new Map();
  return {
    add(x0, z0, x1, z1, v) { for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) { const k = i + ',' + j; if (!m.has(k)) m.set(k, []); m.get(k).push(v); } },
    near(x, z, r = 0) { const s = new Set(); for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) for (const v of m.get(i + ',' + j) || []) s.add(v); return s; },
  };
}
const segs = []; const segGrid = grid(25);
for (const r of out.roads) for (let i = 0; i < r.p.length - 1; i++) {
  const a = r.p[i], b = r.p[i + 1]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) continue;
  const s = { a, b, hw: r.w / 2, d: r.d, sw: r.d && !r.br ? sidewalkWidth(r) : 0, rid: out.roads.indexOf(r) }; segs.push(s);
  segGrid.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), s);
}
const bGrid = grid(20);
out.buildings.forEach((b, i) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; b.p.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }); b.bb = [x0, z0, x1, z1]; bGrid.add(x0, z0, x1, z1, i); });
const inBuilding = (x, z, pad = 0) => { for (const i of bGrid.near(x, z, pad + 1)) { const b = out.buildings[i]; if (x < b.bb[0] - pad || x > b.bb[2] + pad || z < b.bb[1] - pad || z > b.bb[3] + pad) continue; if (pointInPoly(x, z, b.p)) return true; if (pad > 0) for (let k = 0; k < b.p.length; k++) if (segDist(x, z, b.p[k], b.p[(k + 1) % b.p.length]) < pad) return true; } return false; };
// carriageway plus its sidewalk (fences, trees and parked cars must stay off both)
const onStreet = (x, z, pad = 0) => { for (const s of segGrid.near(x, z, 12)) if (segDist(x, z, s.a, s.b) < s.hw + (s.sw ? s.sw + 0.1 : 0) + pad) return true; return false; };
const onRoad = (x, z, pad = 0) => { for (const s of segGrid.near(x, z, 12)) if (segDist(x, z, s.a, s.b) < s.hw + pad) return true; return false; };
const nearWater = (x, z) => out.water.some(w => w.p.some(p => Math.abs(p[0] - x) < 30 && Math.abs(p[1] - z) < 30) && w.p.some((p, i) => i < w.p.length - 1 && segDist(x, z, p, w.p[i + 1]) < w.w / 2 + 2));

// ---------- plots (yards) ----------
// polygon clipping by half-plane keep(n·p >= c), carrying an edge label (0 = plot boundary, 1 = street front)
function clip(poly, nx, nz, c, label) {
  const res = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const da = nx * A.x + nz * A.z - c, db = nx * B.x + nz * B.z - c;
    if (da >= 0) res.push(A);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      // the new vertex starts an edge along the clip line if we are leaving the kept side
      res.push({ x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t, f: da >= 0 ? label : A.f });
    }
  }
  return res;
}
const houses = out.buildings.map((b, i) => ({ b, i })).filter(o => o.b.k === 'h' || o.b.k === 'a');
const cents = houses.map(o => centroid(o.b.p));
const del = Delaunay.from(cents);
const vor = del.voronoi([-4000, -4000, 4000, 4000]);
const fenceTypesFront = ['wallbars', 'wallbars', 'bars', 'wall', 'wood', 'wire', 'wallbars', 'bars'];
const fenceTypesSide = ['wire', 'wire', 'wood', 'wall', 'wire'];
const GREENS = ['#6f9a4c', '#779f50', '#6a9446', '#7fa758', '#81a35a'];
let plotCount = 0;
houses.forEach((o, hi) => {
  const cell = vor.cellPolygon(hi); if (!cell) return;
  const [cx, cz] = cents[hi], b = o.b, [ox, oz, ux, uz, L, W] = b.o;
  if (b.k === 'a' && rnd() < 0.5) return; // many blocks have no fenced yard
  let poly = cell.slice(0, -1).map(p => ({ x: p[0], z: p[1], f: 0 }));
  // limit plot size to a box around the house (long, narrow plots typical of the town)
  const mL = 7 + rnd() * 6, mW = 5 + rnd() * 5;
  for (const [nx, nz, half, m] of [[ux, uz, L / 2, mL], [-ux, -uz, L / 2, mL], [-uz, ux, W / 2, mW], [uz, -ux, W / 2, mW]]) {
    const c = nx * ox + nz * oz;
    poly = clip(poly, -nx, -nz, -(c + half + m), 0);
  }
  // pull back from every street near the house (fence on the regulation line or at the facade)
  const seen = new Set();
  for (const s of segGrid.near(cx, cz, 45)) {
    if (seen.has(s)) continue; seen.add(s);
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], len = Math.hypot(dx, dz);
    let nx = -dz / len, nz = dx / len;
    const t = ((cx - s.a[0]) * dx + (cz - s.a[1]) * dz) / (len * len);
    if (t < -0.3 || t > 1.3) continue;
    let dC = nx * (cx - s.a[0]) + nz * (cz - s.a[1]);
    if (dC < 0) { nx = -nx; nz = -nz; dC = -dC; }
    if (dC > 45) continue;
    let minV = 1e9; for (const p of b.p) minV = Math.min(minV, nx * (p[0] - s.a[0]) + nz * (p[1] - s.a[1]));
    if (minV < s.hw - 0.5) continue; // the house itself overlaps this line: bad data, ignore
    const off = Math.min(s.hw + (s.sw ? s.sw + 0.15 : s.d ? 1.2 : 0.4), minV);
    poly = clip(poly, nx, nz, nx * s.a[0] + nz * s.a[1] + off, s.d ? 1 : 2);
  }
  if (poly.length < 3) return;
  const ring = poly.map(p => [r2(p.x), r2(p.z)]);
  const pa = Math.abs(area(ring));
  if (pa < Math.abs(area(b.p)) * 1.25 || pa < 40) return;
  // fences: sample each edge, cut where it runs through buildings or roads
  let front = pick(fenceTypesFront); const side = pick(fenceTypesSide);
  if (b.fe) front = b.fe;
  const runs = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length], len = Math.hypot(B.x - A.x, B.z - A.z);
    if (len < 0.5) continue;
    const isFront = A.f === 1 || A.f === 2;
    const n = Math.max(1, Math.round(len / 0.75)); let cur = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
      const ok = !inBuilding(x, z, 0.25) && !onStreet(x, z, -0.05) && !nearWater(x, z);
      if (ok) { if (!cur) cur = { a: [x, z], b: [x, z], f: isFront }; else cur.b = [x, z]; }
      else if (cur) { runs.push(cur); cur = null; }
    }
    if (cur) runs.push(cur);
  }
  // gate: middle of the longest front run that is >= 5 m
  let gate = null;
  const fr = runs.filter(r => r.f).sort((p, q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]))[0];
  if (fr) {
    const len = Math.hypot(fr.b[0] - fr.a[0], fr.b[1] - fr.a[1]);
    if (len >= 5) {
      const gw = 3.2, t0 = 0.5 - gw / 2 / len, t1 = 0.5 + gw / 2 / len;
      const lerp = t => [fr.a[0] + (fr.b[0] - fr.a[0]) * t, fr.a[1] + (fr.b[1] - fr.a[1]) * t];
      const g0 = lerp(t0), g1 = lerp(t1);
      runs.splice(runs.indexOf(fr), 1, { a: fr.a, b: g0, f: true }, { a: g1, b: fr.b, f: true });
      gate = [r2(g0[0]), r2(g0[1]), r2(g1[0]), r2(g1[1])];
    }
  }
  // yard props: fruit trees, vegetable garden, wood pile
  const trees = [];
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; ring.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
  const inside = (x, z, pad) => pointInPoly(x, z, ring) && !inBuilding(x, z, pad) && !onStreet(x, z, 0.6) && ring.every((p, i) => segDist(x, z, p, ring[(i + 1) % ring.length]) > 1.2);
  const nT = Math.min(5, Math.floor(pa / 150) + (rnd() < 0.6 ? 1 : 0));
  for (let k = 0, tries = 0; k < nT && tries < 30; tries++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    if (inside(x, z, 2.5) && trees.every(t => Math.hypot(t[0] - x, t[1] - z) > 4) && !(gate && segDist(x, z, [gate[0], gate[1]], [cx, cz]) < 3)) { trees.push([r2(x), r2(z)]); k++; }
  }
  let garden = null;
  if (pa > 220 && rnd() < 0.7) {
    for (let tries = 0; tries < 20 && !garden; tries++) {
      const gx = x0 + rnd() * (x1 - x0), gz = z0 + rnd() * (z1 - z0), gl = 4 + rnd() * 5, gwid = 3 + rnd() * 3;
      const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [gx + ux * s * gl / 2 - uz * t * gwid / 2, gz + uz * s * gl / 2 + ux * t * gwid / 2]);
      if (cs.every(p => inside(p[0], p[1], 1)) && trees.every(t => Math.hypot(t[0] - gx, t[1] - gz) > gl / 2 + 2)) garden = cs.map(p => [r2(p[0]), r2(p[1])]);
    }
  }
  out.plots.push({
    p: ring, h: o.i, g: front === 'none' ? null : gate, gr: pick(GREENS), ft: [front, side], fc: b.fc || null,
    f: runs.filter(r => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) > 0.6).map(r => [r2(r.a[0]), r2(r.a[1]), r2(r.b[0]), r2(r.b[1]), r.f ? 1 : 0]),
    t: trees, gd: garden,
  });
  plotCount++;
});
for (const b of out.buildings) {
  let best = -1, bs = -1e9;
  for (let i = 0; i < b.p.length; i++) {
    const a = b.p[i], c = b.p[(i + 1) % b.p.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]); if (len < 2) continue;
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, nx = (c[1] - a[1]) / len, nz = -(c[0] - a[0]) / len;
    let dmin = 1e9; for (const sg of segGrid.near(mx, mz, 40)) if (sg.d) dmin = Math.min(dmin, segDist(mx + nx * 2, mz + nz * 2, sg.a, sg.b) - segDist(mx, mz, sg.a, sg.b) < 0 ? segDist(mx, mz, sg.a, sg.b) : 1e9);
    const sc = -dmin + Math.min(len, 12) * 0.3;
    if (sc > bs) { bs = sc; best = i; }
  }
  b.fx = best;
}
// front yards (pass 2): trees where they really stand (in front of / beside the house),
// a car parked in the driveway, gate type and colour, hedge, fence height. Satellite canopy trees stay; ours fill in
// only where the imagery saw none (small trees under 4 m are invisible from above).
{
  let nTrees = 0, nCars = 0;
  // satellite canopy trees are added later by terrain.py (deterministic); read the last run's to avoid doubles
  const pub = new URL("../data/trees_roofs.json", import.meta.url), satGrid = grid(10);
  if (fs.existsSync(pub)) for (const t of JSON.parse(fs.readFileSync(pub)).sattrees || []) satGrid.add(t[0], t[1], t[0], t[1], t);
  const satNear = (x, z) => [...satGrid.near(x, z, 4)].some(t => Math.hypot(t[0] - x, t[1] - z) < 3.5);
  for (const pl of out.plots) {
    const b = out.buildings[pl.h]; if (!b || !b.yd || b.fx < 0) continue;
    const a = b.p[b.fx], c = b.p[(b.fx + 1) % b.p.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ex = (c[0] - a[0]) / len, ez = (c[1] - a[1]) / len, nx = ez, nz = -ex, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    const P = (s, d) => [mx + ex * s + nx * d, mz + ez * s + nz * d];
    const free = (x, z, pad) => pointInPoly(x, z, pl.p) && !inBuilding(x, z, pad) && !onStreet(x, z, 0.5)
      && pl.p.every((p, i) => segDist(x, z, p, pl.p[(i + 1) % pl.p.length]) > 0.9);
    const y = b.yd, sb = y.sb ?? 4;
    // "left" as seen from the street = towards +e (the viewer faces -n, so their left is along +e for a CCW ring)
    const sides = y.side === 'left' ? [1] : y.side === 'right' ? [-1] : y.side === 'both' ? [1, -1] : [1, -1];
    pl.st = [];
    const cand = [];
    for (let d = Math.min(sb - 1, 6); d >= 1.5; d -= 1.5) for (let s = -len / 2; s <= len / 2; s += 2) cand.push(P(s, d));
    for (const sg of sides) for (let s = len / 2 + 2; s < len / 2 + 9; s += 2) for (const d of [1, -1, -4]) cand.push(P(sg * s, d));
    for (let k = 0, i = 0; k < y.t && i < cand.length; i++) {
      const [x, z] = cand[(i * 7) % cand.length];
      if (!free(x, z, 1.8) || satNear(x, z) || pl.st.some(t => Math.hypot(t[0] - x, t[1] - z) < 3.5)) continue;
      if (pl.g && segDist(x, z, [pl.g[0], pl.g[1]], [pl.g[2], pl.g[3]]) < 3) continue;
      pl.st.push([r2(x), r2(z)]); k++; nTrees++;
    }
    if (y.car) {
      let spot = null;
      if (pl.g) { // driveway: just inside the gate, nose towards the street
        const gx = (pl.g[0] + pl.g[2]) / 2, gz = (pl.g[1] + pl.g[3]) / 2, gl = Math.hypot(pl.g[2] - pl.g[0], pl.g[3] - pl.g[1]) || 1;
        let qx = (pl.g[3] - pl.g[1]) / gl, qz = -(pl.g[2] - pl.g[0]) / gl;
        let cx = 0, cz = 0; pl.p.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= pl.p.length; cz /= pl.p.length;
        if ((cx - gx) * qx + (cz - gz) * qz < 0) { qx = -qx; qz = -qz; }
        for (const d of [3.2, 4.5, 6]) { const x = gx + qx * d, z = gz + qz * d; if (free(x, z, 1.1) && free(x + qx * 2, z + qz * 2, 0.9) && free(x - qx * 2, z - qz * 2, 0.6)) { spot = [x, z, Math.atan2(-(-qz), -qx)]; break; } }
      }
      for (const sg of sides) for (const s of [len / 2 + 2, len / 2 + 3]) for (const d of [1.5, 3, -1]) {
        if (spot) break; const [x, z] = P(sg * s, d);
        if (free(x, z, 1.1) && free(x + nx * 2, z + nz * 2, 0.8) && free(x - nx * 2, z - nz * 2, 0.8)) spot = [x, z, Math.atan2(-nz, nx)];
      }
      if (spot) { pl.car = [r2(spot[0]), r2(spot[1]), +spot[2].toFixed(3), y.car[0], y.car[1]]; nCars++; }
    }
    if (y.gt && y.gt !== 'none') pl.gt = y.gt; if (y.gtc) pl.gtc = y.gtc;
    if (y.hd) pl.hd = 1; if (y.fh) pl.fh = y.fh;
    if (y.gr) pl.yg = y.gr;
  }
  console.log('yards: trees', nTrees, 'parked cars', nCars);
}
// satellite-derived data (scripts/terrain.py output, cached in data/trees_roofs.json): canopy trees, imagery box,
// roof colours. Saves re-running the slow imagery step when only building data changed.
{
  const sp = new URL('../data/trees_roofs.json', import.meta.url);
  if (fs.existsSync(sp)) {
    const S = JSON.parse(fs.readFileSync(sp)); out.satBox = S.satBox;
    // canopy trees standing on a sidewalk or carriageway move just behind the pavement (or go, if there is no room)
    let nMoved = 0, nDropped = 0;
    out.sattrees = S.sattrees.flatMap(t => {
      const [x, z] = t; if (!onStreet(x, z, 0.35)) return [t];
      let best = null, bd = 1e9; for (const s of segGrid.near(x, z, 12)) { const d = segDist(x, z, s.a, s.b) - s.hw - s.sw; if (d < bd) { bd = d; best = s; } }
      const dx = best.b[0] - best.a[0], dz = best.b[1] - best.a[1], L2 = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((x - best.a[0]) * dx + (z - best.a[1]) * dz) / L2));
      const qx = best.a[0] + dx * k, qz = best.a[1] + dz * k; let nx = x - qx, nz = z - qz, l = Math.hypot(nx, nz);
      if (l < 0.1) { nDropped++; return []; } nx /= l; nz /= l;
      const off = best.hw + best.sw + 0.15 + 0.5, X = qx + nx * off, Z = qz + nz * off;
      if (onStreet(X, Z, 0.35) || inBuilding(X, Z, 0.8)) { nDropped++; return []; }
      nMoved++; return [[r2(X), r2(Z), ...t.slice(2)]];
    });
    console.log('canopy trees off streets: moved', nMoved, 'dropped', nDropped);
    for (const b of out.buildings) if (S.roofs[b.id] && !b.rlock) b.r = S.roofs[b.id];
    console.log('satellite patch applied');
  }
}
// ---------- cars parked along the kerb in the centre ----------
// In the centre (Radetova, Hadžićeva, Dušana Trifunca, Prvomajska ...) cars stand nose to tail along
// both kerbs, thinning out a few hundred metres away. Parallel-parked with the near wheels by the kerb, clear of
// junctions, driveway gates, level crossings and bridges. [x, z, yaw, r] (r picks the model in the game)
{
  const MAIN = new Set(['primary', 'secondary', 'tertiary']), KERB = new Set([...MAIN, 'residential', 'unclassified', 'living_street']);
  const gates = out.plots.filter(p => p.g).map(p => [(p.g[0] + p.g[2]) / 2, (p.g[1] + p.g[3]) / 2]), gGrid = grid(20);
  gates.forEach(g => gGrid.add(g[0], g[1], g[0], g[1], g));
  const brSegs = []; out.roads.forEach(r => { if (r.br) for (let i = 0; i < r.p.length - 1; i++) brSegs.push([r.p[i], r.p[i + 1]]); });
  const ss = (a, b, t) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  out.kerbCars = [];
  out.roads.forEach((r, rid) => {
    if (!r.d || r.br || !KERB.has(r.t) || !sidewalkWidth(r)) return;
    const main = MAIN.has(r.t), hw = r.w / 2, off = hw - 0.55;
    let acc = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 5) { acc += L; continue; }
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      for (let s = 3.2; s < L - 3; s += 6.6) {
        const cx = a[0] + ux * s, cz = a[1] + uz * s, d = Math.hypot(cx, cz);
        const p = main ? 0.7 * (1 - ss(220, 600, d)) : 0.35 * (1 - ss(160, 420, d));
        for (const side of [-1, 1]) {
          if (rnd() > p) continue;
          const x = cx + nx * side * off, z = cz + nz * side * off;
          // other streets (junction mouths), the bridge, a level crossing, a driveway gate, a house corner
          let bad = false;
          for (const sg of segGrid.near(x, z, 14)) if (sg.d && sg.rid !== rid && segDist(x, z, sg.a, sg.b) < sg.hw + 7) { bad = true; break; }
          if (bad) continue;
          if (brSegs.some(([p0, p1]) => segDist(x, z, p0, p1) < 14)) continue;
          if (out.crossings.some(c => Math.hypot(c.x - x, c.z - z) < 18)) continue;
          if ([...gGrid.near(x, z, 6)].some(g => Math.hypot(g[0] - x, g[1] - z) < 4.5)) continue;
          if (inBuilding(x + nx * side * 1.2, z + nz * side * 1.2, 0.3)) continue;
          const yaw = Math.atan2(-uz * side, ux * side); // facing the direction of travel on that side
          out.kerbCars.push([r2(x), r2(z), +yaw.toFixed(3), +rnd().toFixed(3)]);
        }
      }
      acc += L;
    }
  });
  console.log('kerb-parked cars:', out.kerbCars.length);
}
for (const b of out.buildings) { delete b.bb; delete b.yd; }
fs.writeFileSync(new URL('../public/svrljig.json', import.meta.url), JSON.stringify(out));
const kinds = {}; out.buildings.forEach(b => { kinds[b.k] = (kinds[b.k] || 0) + 1; });
console.log('origin', LAT0, LON0, 'roads', out.roads.length, 'buildings', out.buildings.length, kinds, 'plots', plotCount,
  'fence runs', out.plots.reduce((s, p) => s + p.f.length, 0), 'gates', out.plots.filter(p => p.g).length, 'yard trees', out.plots.reduce((s, p) => s + p.t.length, 0));
