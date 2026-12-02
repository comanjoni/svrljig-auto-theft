// Side jobs: about 100 timed jobs around town, each waiting in a coloured circle on the street in
// front of a house (or a kafana at night), with its pay floating above it. Drive into the circle and stop to take it,
// then get to the destination before the timer runs out.
//   delivery: carry something (kajmak, beer, medicine, umbrellas...) to a shop, kafana, pharmacy, the pool, the church...
//   taxi:     drive someone: grannies and grandpas by day, drunks and the girl from the kafana home at night
// Pick-ups are spread evenly over the whole town (one per 200 m cell per round), destinations are mostly in the centre.
import * as THREE from 'three';
import { t, lang } from './i18n.js';
import { buildPassenger } from './characters.js';

// ---------- text helpers ----------
const L2 = o => (o ? o[lang] ?? o.en : '');
const titleCase = s => s.toLowerCase().replace(/(^|[\s"(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// destination categories: what a place is called and what gets delivered there
const PLACES = {
  shop: { name: { en: 'Shop', sr: 'Prodavnica' }, cargo: [['Kajmak', 'kajmak'], ['Belmuž', 'belmuž'], ['Wine', 'vino'], ['Beer crates', 'gajbe piva'], ['Cheese', 'sir'], ['Eggs', 'jaja'], ['Rakija', 'rakiju'], ['Honey', 'med']] },
  kafana: { name: { en: 'Kafana', sr: 'Kafana' }, cargo: [['Beer crates', 'gajbe piva'], ['Rakija', 'rakiju'], ['Grill meat', 'meso za roštilj'], ['Coffee', 'kafu'], ['Wine', 'vino'], ['Ajvar', 'ajvar']] },
  cafe: { name: { en: 'Café', sr: 'Kafić' }, cargo: [['Coffee', 'kafu'], ['Juice', 'sokove'], ['Ice', 'led'], ['Beer crates', 'gajbe piva']] },
  pharmacy: { name: { en: 'Pharmacy', sr: 'Apoteka' }, cargo: [['Medicine', 'lekove'], ['Bandages', 'zavoje'], ['Herbal tea', 'čajeve']] },
  dentist: { name: { en: 'Dentist', sr: 'Zubar' }, cargo: [['Dentures', 'proteze'], ['Anaesthetic', 'anestetik']] },
  health: { name: { en: 'Health centre', sr: 'Dom zdravlja' }, cargo: [['Vaccines', 'vakcine'], ['Medicine', 'lekove'], ['Oxygen bottles', 'boce kiseonika']] },
  bakery: { name: { en: 'Bakery', sr: 'Pekara' }, cargo: [['Flour', 'brašno'], ['Yeast', 'kvasac'], ['Kajmak for pastries', 'kajmak za pogače']] },
  butcher: { name: { en: 'Butcher', sr: 'Mesara' }, cargo: [['A whole pig', 'prase'], ['Lamb', 'jagnje']] },
  agro: { name: { en: 'Farm store', sr: 'Poljoapoteka' }, cargo: [['Seed corn', 'seme kukuruza'], ['Fertiliser', 'đubrivo'], ['Chicken feed', 'hranu za kokoške']] },
  hardware: { name: { en: 'Hardware store', sr: 'Gvožđara' }, cargo: [['Paint', 'farbu'], ['Cement', 'cement'], ['Roof tiles', 'crep']] },
  flowers: { name: { en: 'Florist', sr: 'Cvećara' }, cargo: [['Flowers', 'cveće'], ['Seedlings', 'rasad']] },
  school: { name: { en: 'School', sr: 'Škola' }, cargo: [['Notebooks and chalk', 'sveske i kredu'], ['Footballs', 'lopte']] },
  funeral: { name: { en: 'Funeral home', sr: 'Pogrebno' }, cargo: [['Wreaths', 'vence']] },
  carservice: { name: { en: 'Garage', sr: 'Auto-servis' }, cargo: [['Tyres', 'gume'], ['A battery', 'akumulator'], ['Yugo parts', 'delove za Yugo']] },
  church: { name: { en: 'Church', sr: 'Crkva' }, cargo: [['Candles', 'sveće'], ['Communion wine', 'vino za pričest'], ['Slava cake', 'slavski kolač']] },
  pool: { name: { en: 'Swimming pool', sr: 'Bazen' }, cargo: [['Parasols', 'suncobrane'], ['Sun loungers', 'ležaljke'], ['Pool chlorine', 'hlor za bazen']] },
  bus: { name: { en: 'Bus station', sr: 'Autobuska stanica' }, cargo: [['Parcels', 'pakete']] },
  market: { name: { en: 'Green market', sr: 'Pijaca' }, cargo: [] },
  bank: { name: { en: 'Bank', sr: 'Banka' }, cargo: [] },
  cetkara: { name: { en: 'Četkara', sr: 'Četkara' }, cargo: [['Wooden handles', 'drvene drške'], ['Bristles', 'čekinje'], ['Lunch for the workers', 'ručak za radnike'], ['Varnish', 'lak za drvo'], ['A crate of brushes', 'gajbu četaka']] },
};
const KIND2CAT = { market: 'shop', supermarket: 'shop', kiosk: 'shop', kafana: 'kafana', restaurant: 'kafana', bar: 'cafe', cafe: 'cafe', pizza: 'cafe', fastfood: 'cafe',
  pharmacy: 'pharmacy', health: 'health', dentist: 'dentist', bakery: 'bakery', butcher: 'butcher', agro: 'agro', hardware: 'hardware', flowers: 'flowers',
  school: 'school', funeral: 'funeral', bank: 'bank', carservice: 'carservice', tyres: 'carservice' };
// where passengers want to go by day
const DAY_TRIPS = ['pharmacy', 'health', 'church', 'shop', 'bus', 'bakery', 'butcher'];

const BABE = ['Mileva', 'Desanka', 'Radmila', 'Smiljka', 'Ruža', 'Stana', 'Živana', 'Dragica', 'Ljubinka', 'Persa', 'Vukosava', 'Stojanka', 'Milunka', 'Danica', 'Kosara', 'Leposava'];
const DEDE = ['Živko', 'Mića', 'Stojan', 'Ljubiša', 'Radisav', 'Dragoljub', 'Velimir', 'Miodrag', 'Tihomir', 'Božidar'];
const DRUNKS = ['Žika', 'Gile', 'Bane', 'Toza', 'Raša', 'Zoki', 'Cane', 'Mile', 'Šone', 'Dule', 'Pera Kafanski', 'Joca'];
const GIRLS = ['Jelena', 'Marija', 'Ivana', 'Sanja', 'Milica', 'Tijana', 'Dragana', 'Ana', 'Jovana', 'Maja', 'Nevena', 'Biljana'];
const SENDERS = ['Komšija Mile', 'Teta Vesna', 'Čika Bora', 'Strina Ljilja', 'Kum Raca', 'Teča Steva', 'Baba Ljubinka', 'Ujka Mita', 'Gazda Sava', 'Komšinica Goca', 'Čika Neša', 'Deda Ilija'];
const SENDERS_EN = { 'Komšija Mile': 'Neighbour Mile', 'Teta Vesna': 'Auntie Vesna', 'Čika Bora': 'Uncle Bora', 'Strina Ljilja': 'Auntie Ljilja', 'Kum Raca': 'Godfather Raca', 'Teča Steva': 'Uncle Steva', 'Baba Ljubinka': 'Granny Ljubinka', 'Ujka Mita': 'Uncle Mita', 'Gazda Sava': 'Boss Sava', 'Komšinica Goca': 'Neighbour Goca', 'Čika Neša': 'Uncle Neša', 'Deda Ilija': 'Grandpa Ilija' };

// street race spots ([x, z] in metres, null = automatic: west and east ends of the main road)
export const RACE = { start: [1553, 852], finish: [-1109, -998], stake: 70, startName: 'Četkara' }; // Četkara (exit to Crnoljevica) → Kozara
export const RACES_PER_DAY = 3;
// Svrljiško groblje (OSM way 182092731), [x, z] in metres. On some nights vampires wait at its gates for a ride:
// they pay well and give little time; be late and they take it out of you (main.js: money and blood)
export const CEMETERY = [513, -748];
// invented locals with a trade or a habit: they send deliveries and need rides near the centre
const LOCALS = ['Žare Bravar', 'Joca Električar', 'Steva Pekar', 'Mića Šofer', 'Bata Ribar', 'Lela Krojačica', 'Rade Stolar',
  'Zlata Frizerka', 'Gaga sa pijace', 'Deda Rajko Pčelar', 'Vlada Vulkanizer', 'Seka Poštarka', 'Đole Golubar', 'Tasa Mesar',
  'Kićo Harmonikaš', 'Mara Cvećarka', 'Buca Kamiondžija', 'Lale Ribolovac'];
const VAMPIRES = ['Sava Savanović', 'Petar Blagojević', 'Grof Drakula', 'Vampirica Ljubica', 'Bledi gospodin u crnom'];
export const NIGHT = h => h >= 20 || h < 5;
const DAY = h => h >= 6 && h < 20;

// ---------- geometry helpers ----------
function centroid(p) { let x = 0, z = 0; for (const q of p) { x += q[0]; z += q[1]; } return [x / p.length, z / p.length]; }

export class Missions {
  constructor({ data, graph, scene, H, camera, carNames = {} }) {
    this.carNames = carNames; this.data = data; this.graph = graph; this.scene = scene; this.H = H; this.camera = camera;
    this.cbs = { start: [], success: [], fail: [], stage: [], offer: [], offerGone: [] };
    let seed = 2001; this.R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.segs = [];
    for (const r of data.roads) if (r.d) for (let i = 0; i < r.p.length - 1; i++) this.segs.push([r.p[i][0], r.p[i][1], r.p[i + 1][0], r.p[i + 1][1], r.w || 6, r.t === 'service']);
    this.nodes = graph.list.filter(n => n.adj.size);
    this.build();
    this.active = null; this.cool = new Map(); this.done = new Set(); this.races = { day: -1, n: 0 };
    this.initVisuals();
  }
  on(ev, fn) { this.cbs[ev].push(fn); }
  emit(ev, ...a) { for (const f of this.cbs[ev]) f(...a); }

  // nearest point on a drivable road, pulled to the kerb on the side of (bx, bz).
  // street: skip service roads (yards of schools and factories are often fenced or gated), unless nothing else is near
  roadPoint(bx, bz, maxD = 45, kerb = null, street = false) {
    if (street === true) { const p = this.roadPoint(bx, bz, maxD, kerb, 'only'); if (p) return p; }
    let best = null;
    for (const [x0, z0, x1, z1, w, svc] of this.segs) {
      if (street === 'only' && svc) continue;
      const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1, f = Math.max(0, Math.min(1, ((bx - x0) * dx + (bz - z0) * dz) / L2));
      const px = x0 + dx * f, pz = z0 + dz * f, d = Math.hypot(bx - px, bz - pz);
      if (d < maxD && (!best || d < best.d)) best = { d, px, pz, w, yaw: Math.atan2(-dz, dx) };
    }
    if (!best) return null;
    const nx = (bx - best.px) / (best.d || 1), nz = (bz - best.pz) / (best.d || 1), off = kerb != null ? best.w / 2 + kerb : Math.min(best.w / 4, 2.2);
    return { x: best.px + nx * off, z: best.pz + nz * off, yaw: best.yaw };
  }
  // on the sidewalk in front of a building
  sidewalkPoint(bx, bz) { return this.roadPoint(bx, bz, 60, 1.4); }
  nearestNode(x, z) {
    let b = null, bd = 1e9;
    for (const n of this.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = n; } }
    return bd < 60 * 60 ? b : null;
  }
  // road distance between two graph nodes (Dijkstra, binary heap)
  // node list of the shortest route
  routePath(a, b) {
    const dist = new Map([[a.id, 0]]), prev = new Map(), open = [a], N = this.graph.nodes, seen = new Set();
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (dist.get(open[i].id) < dist.get(open[bi].id)) bi = i;
      const n = open.splice(bi, 1)[0]; if (seen.has(n.id)) continue; seen.add(n.id);
      if (n === b) break;
      for (const id of n.adj.keys()) { const m = N.get(id), nd = dist.get(n.id) + Math.hypot(m.x - n.x, m.z - n.z); if (nd < (dist.get(id) ?? 1e9)) { dist.set(id, nd); prev.set(id, n); open.push(m); } }
    }
    const out = [b]; let c = b; while (c !== a && prev.has(c.id)) { c = prev.get(c.id); out.unshift(c); }
    return out[0] === a ? out : null;
  }
  route(a, b) {
    if (a === b) return 0;
    const dist = new Map([[a.id, 0]]), heap = [[0, a]], N = this.graph.nodes;
    const push = e => { heap.push(e); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [d, n] = pop();
      if (n === b) return d;
      if (d > (dist.get(n.id) ?? 1e9)) continue;
      for (const id of n.adj.keys()) { const m = N.get(id), nd = d + Math.hypot(m.x - n.x, m.z - n.z); if (nd < (dist.get(id) ?? 1e9)) { dist.set(id, nd); push([nd, m]); } }
    }
    return null;
  }

  build() {
    const R = this.R, pick = a => a[Math.floor(R() * a.length)];
    // destinations
    const pois = [];
    const addPoi = (cat, bx, bz, sign, addr) => {
      const rp = this.roadPoint(bx, bz, 60, null, true); if (!rp) return; // destinations on a public street, never inside a fenced yard
      const node = this.nearestNode(rp.x, rp.z); if (!node) return;
      pois.push({ cat, x: rp.x, z: rp.z, bx, bz, node, sign: sign ? titleCase(sign.replace(/["„“]/g, '')).trim() : null, addr: addr || '' });
    };
    for (const b of this.data.buildings) {
      const [bx, bz] = b.o ? [b.o[0], b.o[1]] : centroid(b.p);
      if (b.n && /crkva/i.test(b.n)) { addPoi('church', bx, bz, null, b.ad); continue; }
      const units = b.sp?.units; if (!units) continue;
      const u = units.find(u => KIND2CAT[u.kind]) || units.find(u => u.sign?.text && /AUTOBUSK/i.test(u.sign.text));
      if (!u) continue;
      const cat = KIND2CAT[u.kind] || 'bus';
      const sign = u.sign?.text || null;
      addPoi(cat, bx, bz, cat === 'bus' ? null : sign, b.ad);
    }
    for (const p of this.data.pools || []) { const [x, z] = centroid(p.p); addPoi('pool', x, z, null, ''); }
    this.pois = pois;
    const byCat = c => pois.filter(p => p.cat === c);

    // pick-up houses: houses with an address next to a road; outskirts = more than ~1 km from the centre
    const homes = [];
    for (const b of this.data.buildings) {
      if (b.k !== 'h' || !b.ad) continue;
      const [bx, bz] = b.o ? [b.o[0], b.o[1]] : centroid(b.p), d = Math.hypot(bx, bz);
      homes.push({ bx, bz, d, ad: b.ad });
    }
    // spread pick-ups evenly over the whole town: split it into 200 m cells and take one house per cell per round,
    // so no neighbourhood gets a pile of circles and the centre gets its share too
    const spread = (list, n, minGap, taken, takenGap = minGap) => {
      const cells = new Map();
      for (const h of list) { const k = Math.floor(h.bx / 200) + ',' + Math.floor(h.bz / 200); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(h); }
      const groups = [...cells.values()];
      for (const g of groups) for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; }
      for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [groups[i], groups[j]] = [groups[j], groups[i]]; }
      const out = [];
      for (let round = 0; out.length < n && groups.some(g => g.length); round++) {
        for (const g of groups) {
          if (out.length >= n) break;
          while (g.length) {
            const h = g.pop();
            if (out.some(o => Math.hypot(o.x - h.bx, o.z - h.bz) < minGap) || taken.some(o => Math.hypot(o.x - h.bx, o.z - h.bz) < takenGap)) continue;
            const rp = this.roadPoint(h.bx, h.bz, 45); if (!rp) continue;
            const node = this.nearestNode(rp.x, rp.z); if (!node) continue;
            out.push({ x: rp.x, z: rp.z, bx: h.bx, bz: h.bz, node, addr: h.ad, d: h.d });
            break;
          }
        }
      }
      return out;
    };
    const town = homes.filter(h => h.d > 120 && h.d < 1600);
    const outer = spread(town, 80, 110, []);
    const inner = spread(town.filter(h => h.d < 700), 8, 90, outer);
    const bars = [...byCat('kafana'), ...byCat('cafe')];

    const jobs = [];
    const mk = (type, from, to, extra) => {
      const L = this.route(from.node, to.node);
      if (L == null || L < 250) return null;
      const time = Math.round(22 + L / 10.5);
      const night = !!extra.night;
      const reward = Math.max(5, Math.round((15 + L * 0.035) * (night ? 1.25 : 1) * (extra.kind === 'drunk' ? 1.15 : 1) / 3 / 5) * 5); // pay is a third of what it was: 1000 din has to be earned
      const j = { id: jobs.length, type, from, to, dist: L, time, reward, ...extra };
      jobs.push(j); return j;
    };
    const destFor = (cats, from) => {
      const c = pois.filter(p => cats.includes(p.cat) && Math.hypot(p.x - from.x, p.z - from.z) > 300);
      return c.length ? c[Math.floor(R() * c.length)] : null;
    };
    // outskirts by day: deliveries into town and grannies going to the doctor, church or the shop; a few at night
    outer.forEach((h, i) => {
      if (i < 68) {
        if (R() < 0.58) {
          const cat = pick(['shop', 'shop', 'shop', 'kafana', 'kafana', 'cafe', 'pharmacy', 'health', 'bakery', 'butcher', 'agro', 'hardware', 'flowers', 'school', 'church', 'church', 'pool', 'pool', 'carservice', 'funeral']);
          const to = destFor([cat], h) || destFor(['shop'], h); if (!to) return;
          const [en, sr] = pick(PLACES[to.cat].cargo);
          mk('delivery', h, to, { cargo: { en, sr }, sender: pick(SENDERS) });
        } else {
          const baba = R() < 0.68, kind = baba ? 'baba' : 'deda';
          const to = destFor([pick(DAY_TRIPS)], h) || destFor(['shop'], h); if (!to) return;
          mk('taxi', h, to, { kind, who: (baba ? 'Baba ' : 'Deda ') + pick(baba ? BABE : DEDE) });
        }
      } else { // night: going out to the kafana
        const to = destFor(['kafana', 'cafe'], h); if (!to) return;
        const girl = R() < 0.4;
        mk('taxi', h, to, { kind: girl ? 'girl' : 'drunk', who: pick(girl ? GIRLS : DRUNKS), night: true, goingOut: true });
      }
    });
    // centre: a few deliveries out of town by day, and kafana closing time at night (drive them home to the outskirts)
    inner.forEach(h => {
      const to = destFor(['shop', 'kafana', 'pool', 'church', 'pharmacy'], h); if (!to) return;
      const [en, sr] = pick(PLACES[to.cat].cargo); mk('delivery', h, to, { cargo: { en, sr }, sender: pick(SENDERS) });
    });
    for (let k = 0; k < 14 && bars.length; k++) {
      const from = bars[k % bars.length], home = outer[Math.floor(R() * outer.length)];
      const girl = R() < 0.4;
      mk('taxi', { x: from.x, z: from.z, node: from.node, addr: from.sign || L2(PLACES[from.cat].name), bar: true }, { cat: 'home', x: home.x, z: home.z, node: home.node, addr: home.addr },
        { kind: girl ? 'girl' : 'drunk', who: pick(girl ? GIRLS : DRUNKS), night: true });
    }
    // car theft: few, well paid, the police come at once (3 stars). The car waits at the kerb; take it to a garage.
    const garages = byCat('carservice');
    const stealKeys = ['w123', 'audi100', 'audi80', 'lada2107', 'niva'].filter(k => this.carNames[k]);
    const taken = jobs.map(j => j.from);
    const spots = [...spread(homes.filter(h => h.d > 900 && h.d < 1600), 5, 250, taken, 40), ...spread(homes.filter(h => h.d > 250 && h.d < 900), 3, 250, taken, 40)];
    if (garages.length && stealKeys.length) spots.forEach((sp, k) => {
      const rp = this.roadPoint(sp.bx, sp.bz, 45); if (rp) { sp.x = rp.x; sp.z = rp.z; sp.yaw = rp.yaw; }
      const far = garages.filter(g => Math.hypot(g.x - sp.x, g.z - sp.z) > 700), to = (far.length ? far : garages)[Math.floor(R() * (far.length || garages.length))];
      const L = this.route(sp.node, to.node); if (L == null) return;
      jobs.push({ id: jobs.length, type: 'steal', from: sp, to, dist: L, time: Math.round(30 + L / 12), reward: Math.round((120 + L * 0.1) / 3 / 5) * 5, car: stealKeys[k % stealKeys.length], any: true });
    });
    // bank robbery: picked up on the outskirts, rob the bank (3 stars), lose the police, come back for the money
    const banks = byCat('bank');
    if (banks.length) spread(homes.filter(h => h.d > 1000 && h.d < 1600), 3, 500, jobs.map(j => j.from), 40).forEach(sp => {
      const to = banks.slice().sort((a, b) => Math.hypot(b.x - sp.x, b.z - sp.z) - Math.hypot(a.x - sp.x, a.z - sp.z))[Math.floor(R() * Math.min(2, banks.length))];
      const L = this.route(sp.node, to.node); if (L == null) return;
      jobs.push({ id: jobs.length, type: 'heist', from: sp, to, dist: L, time: Math.round(30 + L / 10), reward: Math.round((300 + L * 0.15) / 3 / 10) * 10, any: true, boss: pick(['Kum Raca', 'Gazda Sava', 'Ujka Mita']) });
    });
    // street race: up to three a day, stake 70 din, from one end of town to the other
    {
      const wide = this.nodes.filter(n => Math.max(...n.adj.values()) >= 8 && Math.hypot(n.x, n.z) < 1350);
      const near = (p, list) => list.reduce((b, n) => (Math.hypot(n.x - p[0], n.z - p[1]) < Math.hypot(b.x - p[0], b.z - p[1]) ? n : b), list[0]);
      const a = RACE.start ? near(RACE.start, this.nodes) : wide.reduce((b, n) => (n.x < b.x ? n : b), wide[0]);
      const b = RACE.finish ? near(RACE.finish, this.nodes) : wide.reduce((b, n) => (n.x > b.x ? n : b), wide[0]);
      const path = a && b && this.routePath(a, b);
      if (path && path.length > 3) {
        const n1 = path[1], dx = n1.x - a.x, dz = n1.z - a.z, l = Math.hypot(dx, dz) || 1;
        const from = { x: a.x - dz / l * 1.8 - dx / l * 9, z: a.z + dx / l * 1.8 - dz / l * 9, node: a, addr: RACE.startName }; // the circle stands behind the opponent
        let L = 0; for (let i = 1; i < path.length; i++) L += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
        jobs.push({ id: jobs.length, type: 'race', from, to: { x: b.x, z: b.z, node: b, cat: 'race' }, dist: L, time: Infinity, reward: 2 * RACE.stake, stake: RACE.stake, any: true, path, rival: 'Dule' });
      }
    }
    // a few jobs (about 5%) lead out to Četkara, where the street race waits: half of them start in the centre,
    // so players find the race on their own
    {
      const a = this.nearestNode(RACE.start[0], RACE.start[1]);
      if (a) {
        const ck = { cat: 'cetkara', x: a.x, z: a.z, node: a };
        const taken = jobs.map(j => j.from);
        const from = [...spread(homes.filter(h => h.d < 450), 3, 120, taken, 40), ...spread(homes.filter(h => h.d >= 450 && h.d < 1400), 3, 300, taken, 40)];
        from.forEach((h, i) => {
          if (i % 2 === 0) { const [en, sr] = pick(PLACES.cetkara.cargo); mk('delivery', h, ck, { cargo: { en, sr }, sender: pick(SENDERS) }); }
          else { const baba = R() < 0.5; mk('taxi', h, ck, { kind: baba ? 'baba' : 'deda', who: (baba ? 'Baba ' : 'Deda ') + pick(baba ? BABE : DEDE) }); }
        });
      }
    }
    // vampires at the cemetery gates: night only, and not every night (see available)
    {
      const spots = [];
      for (let k = 0; k < 12 && spots.length < 4; k++) {
        const a = k * 2.4, rp = this.roadPoint(CEMETERY[0] + Math.cos(a) * (30 + k * 12), CEMETERY[1] + Math.sin(a) * (30 + k * 12), 160);
        if (!rp || spots.some(s => Math.hypot(s.x - rp.x, s.z - rp.z) < 25)) continue;
        const node = this.nearestNode(rp.x, rp.z); if (node) spots.push({ x: rp.x, z: rp.z, node, addr: lang === 'sr' ? 'Groblje' : 'Cemetery' });
      }
      const far = outer.filter(h => Math.hypot(h.x - CEMETERY[0], h.z - CEMETERY[1]) > 700);
      spots.forEach(sp => {
        const home = far[Math.floor(R() * far.length)]; if (!home) return;
        const L = this.route(sp.node, home.node); if (L == null || L < 400) return;
        jobs.push({ id: jobs.length, type: 'taxi', kind: 'vampire', vampire: true, who: pick(VAMPIRES), night: true, from: sp, to: { cat: 'home', x: home.x, z: home.z, node: home.node, addr: home.addr },
          dist: L, time: Math.round(12 + L / 15), reward: Math.round((15 + L * 0.035) * 3.6 / 3 / 5) * 5 }); // ~2.5x a kafana ride, much less time
      });
    }
    // the locals take over the jobs closest to the centre: the sender of a delivery or the passenger of a ride
    {
      const near = jobs.filter(j => (j.type === 'delivery' || j.type === 'taxi') && !j.vampire).sort((a, b) => Math.hypot(a.from.x, a.from.z) - Math.hypot(b.from.x, b.from.z));
      LOCALS.forEach((name, i) => { const j = near[i]; if (!j) return; if (j.type === 'delivery') j.sender = name; else j.who = name; j.local = true; });
    }
    this.jobs = jobs;
    console.log(`[svrljig] ${jobs.length} jobs, ${jobs.filter(j => Math.hypot(j.from.x, j.from.z) > 1000).length} picked up outside 1 km, pay ${jobs.reduce((s, j) => s + j.reward, 0)} din total`);
  }

  // display texts
  placeName(p) { if (p.cat === 'race') return t('race.finish'); if (p.cat === 'home') return p.addr; const n = L2(PLACES[p.cat].name); return p.sign && p.sign.toLowerCase() !== n.toLowerCase() ? `${n} „${p.sign}“` : n; }
  who(j) { if (j.type === 'delivery') return lang === 'sr' ? j.sender : SENDERS_EN[j.sender] || j.sender; return lang === 'sr' ? j.who : j.who.replace(/^Baba /, 'Granny ').replace(/^Deda /, 'Grandpa '); }
  title(j) {
    if (j.type === 'race') return t('race.title', { who: j.rival });
    if (j.type === 'heist') return t(this.active === j ? 'heist.' + this.stage : 'heist.bank', { to: this.placeName(j.to) });
    if (j.type === 'steal') return t('job.steal', { car: this.carNames[j.car] || '', to: this.placeName(j.to) });
    if (j.type === 'delivery') return t('job.delivery', { cargo: lang === 'sr' ? j.cargo.sr : j.cargo.en.toLowerCase(), to: this.placeName(j.to) });
    return t(j.to.cat === 'home' ? 'job.taxiHome' : 'job.taxi', { who: this.who(j), to: this.placeName(j.to) });
  }
  racesToday(gh) { return this.races.day === Math.floor(gh / 24) ? this.races.n : 0; }
  racesLeft(gh) { return RACES_PER_DAY - this.racesToday(gh); }
  countRace(gh) { const d = Math.floor(gh / 24); this.races = { day: d, n: (this.races.day === d ? this.races.n : 0) + 1 }; }
  available(j, gh) {
    if (this.active === j) return false;
    if (j.type === 'race') return true; // the rival always waits; after three races a day he only says "come back tomorrow"
    if (this.done.has(j.id)) return false;
    if ((this.cool.get(j.id) || 0) > gh) return false;
    if (j.vampire) { const h = gh % 24, night = Math.floor((gh + 4) / 24); return NIGHT(h) && ((night * 7 + j.id * 13) % 10) < 4; } // some nights, a few of them
    const h = gh % 24; return j.any ? true : j.night ? NIGHT(h) : DAY(h);
  }

  // ---------- visuals: pick-up circles with the pay above, destination circle + light beam ----------
  initVisuals() {
    const ringGeo = new THREE.CylinderGeometry(3.2, 3.2, 1.4, 32, 1, true).translate(0, 0.7, 0);
    const discGeo = new THREE.CircleGeometry(3.2, 32).rotateX(-Math.PI / 2);
    const mk = (col) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, depthWrite: false }));
      disc.position.y = 0.25;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      label.scale.set(7, 3.5, 1); label.position.y = 5.2; label.renderOrder = 5;
      g.add(ring, disc, label); g.visible = false; this.scene.add(g);
      return { g, ring, disc, label, job: null };
    };
    this.markers = []; for (let i = 0; i < 14; i++) this.markers.push(mk('#ffd23f'));
    for (const m of this.markers) m.taxiCol = new THREE.Color('#ff5fa2'), m.delCol = new THREE.Color('#ffd23f'), m.stealCol = new THREE.Color('#ff3b30'), m.bigCol = new THREE.Color('#ff9500'), m.vampCol = new THREE.Color('#9b0d22');
    this.dest = mk('#3ee06b');
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 120, 16, 1, true).translate(0, 60, 0), new THREE.MeshBasicMaterial({ color: '#3ee06b', transparent: true, opacity: 0.22, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.beam.visible = false; this.scene.add(this.beam);
    this.texCache = new Map();
    // boxes waiting at delivery pick-ups
    const crate = new THREE.Group(), cm = new THREE.MeshStandardMaterial({ color: '#a8763e', roughness: 0.9 });
    for (const [x, y, z, s] of [[0, 0.3, 0, 0.6], [0.65, 0.25, 0.1, 0.5], [0.3, 0.8, 0.05, 0.45], [-0.1, 0.2, 0.7, 0.4]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), cm); b.position.set(x, y, z); b.castShadow = true; crate.add(b); }
    this.crates = []; for (let i = 0; i < 6; i++) { const c = crate.clone(); c.visible = false; this.scene.add(c); this.crates.push(c); }
    this.figs = {}; // passengers waiting at taxi pick-ups, a few per kind
    for (const kind of ['baba', 'deda', 'drunk', 'girl', 'vampire']) { this.figs[kind] = []; for (let i = 0; i < 2; i++) { const f = buildPassenger(kind, this.R); f.mesh.visible = false; this.scene.add(f.mesh); this.figs[kind].push(f); } }
    this.time = 0;
  }
  labelTex(text, sub, col) {
    const key = text + '|' + sub + '|' + col; if (this.texCache.has(key)) return this.texCache.get(key);
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    g.font = 'bold 54px "Trebuchet MS", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(text, 128, 48); g.fillStyle = col; g.fillText(text, 128, 48);
    g.font = 'bold 26px "Trebuchet MS", Arial, sans-serif'; g.lineWidth = 6; g.strokeText(sub, 128, 100); g.fillStyle = '#fff'; g.fillText(sub, 128, 100);
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    if (this.texCache.size > 120) { const k = this.texCache.keys().next().value; this.texCache.get(k).dispose(); this.texCache.delete(k); }
    this.texCache.set(key, tx); return tx;
  }
  placeMarker(m, x, z, job, isDest) {
    const y = this.H(x, z);
    m.g.position.set(x, y, z); m.g.visible = true; m.job = job;
    if (!isDest) {
      const col = job.vampire ? m.vampCol : job.type === 'heist' || job.type === 'race' ? m.bigCol : job.type === 'steal' ? m.stealCol : job.type === 'taxi' ? m.taxiCol : m.delCol;
      m.ring.material.color.copy(col); m.disc.material.color.copy(col);
      const sub = job.type === 'heist' ? '💰 ' + t('heist.short') : job.type === 'race' ? '🏁 ' + t('race.short', { n: job.stake }) : job.type === 'steal' ? '🚨 ' + t('job.stealShort') : job.type === 'taxi' ? (job.vampire ? '🦇 ' : job.kind === 'baba' || job.kind === 'deda' ? '🧓 ' : job.kind === 'girl' ? '💃 ' : '🍺 ') + t('job.ride') : '📦 ' + t('job.deliver');
      const tex = this.labelTex(`${job.reward} din`, sub, job.vampire ? '#ff3b4e' : job.type === 'heist' || job.type === 'race' ? '#ffa53b' : job.type === 'steal' ? '#ff6b5b' : job.type === 'taxi' ? '#ff8fc0' : '#ffd23f');
      if (m.label.material.map !== tex) { m.label.material.map = tex; m.label.material.needsUpdate = true; }
    }
  }

  // ---------- per frame ----------
  // ctx: { px, pz, inCar, car, speed, gh (absolute game hours), dt }
  update(ctx) {
    const { px, pz, inCar, car, speed, gh, dt } = ctx; this.hintMoney = 0;
    this.time += dt;
    const pulse = 0.35 + 0.15 * Math.sin(this.time * 4);
    // visible pick-ups near the player
    const near = this.active ? [] : this.jobs.filter(j => this.available(j, gh) && Math.abs(j.from.x - px) < 260 && Math.abs(j.from.z - pz) < 260)
      .map(j => [j, Math.hypot(j.from.x - px, j.from.z - pz)]).sort((a, b) => a[1] - b[1]);
    // one job per spot (several night rides start at the same kafana)
    const shown = []; for (const [j] of near) { if (shown.some(s => Math.hypot(s.from.x - j.from.x, s.from.z - j.from.z) < 8)) continue; shown.push(j); if (shown.length >= this.markers.length) break; }
    this.markers.forEach((m, i) => { const j = shown[i]; if (!j) { m.g.visible = false; m.job = null; return; } this.placeMarker(m, j.from.x, j.from.z, j, false); m.ring.material.opacity = pulse; });
    // props: crates and waiting passengers next to the nearest pick-ups
    let ci = 0; const used = { baba: 0, deda: 0, drunk: 0, girl: 0, vampire: 0 };
    for (const c of this.crates) c.visible = false;
    for (const k in this.figs) for (const f of this.figs[k]) f.mesh.visible = false;
    for (const j of shown.slice(0, 8)) {
      const d = Math.hypot(j.from.x - px, j.from.z - pz); if (d > 140 || j.type === 'steal' || j.type === 'heist' || j.type === 'race') continue;
      // stand on the house side of the circle
      const bx = j.from.bx ?? j.from.x, bz = j.from.bz ?? j.from.z, l = Math.hypot(bx - j.from.x, bz - j.from.z) || 1, ox = j.from.x + (bx - j.from.x) / l * 4.2, oz = j.from.z + (bz - j.from.z) / l * 4.2;
      if (j.type === 'delivery') { const c = this.crates[ci++]; if (c) { c.visible = true; c.position.set(ox, this.H(ox, oz) + 0.15, oz); } }
      else { const f = this.figs[j.kind]?.[used[j.kind]++]; if (f) { f.mesh.visible = true; f.mesh.position.set(ox, this.H(ox, oz) + 0.15, oz); f.mesh.rotation.y = Math.atan2(-(pz - oz), px - ox); f.anim(dt, 'idle', j.kind === 'drunk' ? 0.6 : 1); } }
    }
    // start a job: stop inside a circle, in a car
    if (!this.active) {
      // a job on offer (main.js shows the popup) goes away when you drive off; a declined one waits until you leave the circle
      if (this.declined && Math.hypot(this.declined.from.x - px, this.declined.from.z - pz) > 6) this.declined = null;
      if (this.offer && (!inCar || Math.hypot(this.offer.from.x - px, this.offer.from.z - pz) > 6)) { this.offer = null; this.emit('offerGone'); }
      if (!this.offer) for (const m of this.markers) {
        if (!m.job || m.job.type === 'steal') continue; // theft starts when you get into the car (main.js)
        const d = Math.hypot(m.job.from.x - px, m.job.from.z - pz);
        if (d < 3.6) {
          if (!inCar) { this.hintOnFoot = true; continue; }
          if (Math.abs(speed) < 3 && m.job !== this.declined) { this.offerJob(m.job); break; }
        }
      }
    }
    // active job
    const a = this.active, tg = this.target();
    this.dest.g.visible = this.beam.visible = !!tg;
    if (tg) {
      this.placeMarker(this.dest, tg.x, tg.z, a, true);
      this.dest.ring.material.opacity = pulse; this.dest.label.visible = false;
      this.beam.position.copy(this.dest.g.position);
    }
    if (a) {
      if (isFinite(this.left)) this.left -= dt;
      const at = r => tg && inCar && Math.hypot(tg.x - px, tg.z - pz) < r;
      const anyCar = a.type === 'heist' || a.type === 'race';
      if (!anyCar && inCar && car !== this.activeCar) this.fail(a.type === 'taxi' ? 'other' : a.type === 'steal' ? 'abandon' : 'cargo', gh);
      else if (this.left <= 0) this.fail('time', gh);
      else if (a.type === 'heist') {
        if (this.stage === 'bank' && at(4) && Math.abs(speed) < 3) { this.stage = 'escape'; this.left = Infinity; this.emit('stage', a, 'escape'); }
        else if (this.stage === 'escape' && ctx.stars === 0) { this.stage = 'return'; this.emit('stage', a, 'return'); }
        else if (this.stage === 'return' && at(4) && Math.abs(speed) < 3) this.succeed(gh);
      }
      else if (a.type === 'race') { if (at(10)) this.succeed(gh); }
      else if (at(4) && Math.abs(speed) < 3) this.succeed(gh);
    }
  }
  // where to drive now (null: nowhere in particular, e.g. losing the police after a robbery)
  target() {
    const a = this.active; if (!a) return null;
    if (a.type === 'heist') return this.stage === 'escape' ? null : this.stage === 'return' ? a.from : a.to;
    return a.to;
  }
  offerJob(j) { this.offer = j; this.emit('offer', j); }
  accept(car, gh) { const j = this.offer; this.offer = null; if (j) this.start(j, car, gh); }
  decline() { this.declined = this.offer; this.offer = null; }
  start(j, car, gh) {
    this.active = j; this.activeCar = car; this.left = j.time; this.stage = 'bank';
    this.emit('start', j);
  }
  succeed(gh) {
    const j = this.active; this.active = null;
    if (j.type === 'race') this.countRace(gh); else if (j.vampire) this.cool.set(j.id, Math.floor(gh / 24) * 24 + 30); else this.done.add(j.id); // vampires come back another night
    this.emit('success', j, j.reward);
  }
  fail(reason, gh) {
    const j = this.active; if (!j) return; this.active = null;
    if (j.type === 'race') { this.countRace(gh); this.emit('fail', j, reason); return; }
    this.cool.set(j.id, gh + 2); // back on the street two game hours later
    this.emit('fail', j, reason);
  }
  // jobs for the maps: everything in range; the nearest few out of range sit on the minimap rim (edge)
  minimapDots(gh, px = 0, pz = 0) {
    const out = [];
    if (this.active) { const tg = this.target(); if (tg) out.push({ x: tg.x, z: tg.z, col: '#3ee06b', r: 8, edge: true, ring: true }); return out; }
    const av = this.jobs.filter(j => this.available(j, gh)).map(j => [j, Math.hypot(j.from.x - px, j.from.z - pz)]).sort((a, b) => a[1] - b[1]);
    av.forEach(([j], i) => out.push({ x: j.from.x, z: j.from.z, col: j.vampire ? '#9b0d22' : j.type === 'heist' || j.type === 'race' ? '#ff9500' : j.type === 'steal' ? '#ff3b30' : j.type === 'taxi' ? '#ff5fa2' : '#ffd23f', r: j.type === 'steal' || j.type === 'heist' || j.type === 'race' ? 7 : 5.5, edge: i < 6, pay: j.reward }));
    return out;
  }
  remaining(gh) { return this.jobs.filter(j => !this.done.has(j.id)).length; }
}
