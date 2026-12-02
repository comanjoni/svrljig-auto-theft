// Shopfronts (entered by hand): sign text, awnings, blade signs, what is behind the shop glass,
// café terraces with tables and umbrellas, and lettering on public buildings. Signs are painted at load time into one
// canvas atlas; shop-window displays come from a small procedural atlas of interiors (shelves, bottles, bread, ...).
import * as THREE from 'three';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const R = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;

// ---------- shop window interiors: 128 x 256 px tiles (~1.3 m x 2.5 m of glass) ----------
const DTYPES = ['shelves', 'bottles', 'bread', 'cakes', 'clothes', 'shoes', 'meat', 'flowers', 'tools', 'phones', 'appliances',
  'furniture', 'tables', 'posters', 'counter', 'blinds', 'dark', 'door'];
const TW = 128, TH = 256, PER_ROW = 16;
function shelvesBg(g, wall = '#e9e4da', n = 5) {
  g.fillStyle = wall; g.fillRect(0, 0, TW, TH);
  const ys = []; for (let k = 0; k < n; k++) ys.push(60 + k * (TH - 80) / n);
  return ys;
}
function paintTile(g, type) {
  const floorY = TH - 22;
  switch (type) {
    case 'shelves': {
      const ys = shelvesBg(g, '#ece8e0');
      for (const y of ys) {
        g.fillStyle = '#b0b4b8'; g.fillRect(4, y + 26, TW - 8, 4);
        for (let x = 6; x < TW - 8;) { const w = R(6, 14), h = R(12, 25); g.fillStyle = hsl(R(0, 360), R(45, 85), R(35, 65)); g.fillRect(x, y + 26 - h, w, h); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 1, y + 26 - h + 2, w - 2, 3); x += w + 1; }
      }
      break;
    }
    case 'bottles': {
      g.fillStyle = '#3a2a20'; g.fillRect(0, 0, TW, TH);
      for (let k = 0; k < 4; k++) {
        const y = 50 + k * 34; g.fillStyle = '#6b4a30'; g.fillRect(0, y + 22, TW, 4);
        for (let x = 4; x < TW - 6; x += R(7, 10)) { g.fillStyle = pick(['#2f6a35', '#7a3020', '#d8c070', '#e8e8e0', '#4a7aa0', '#9a5a20']); g.fillRect(x, y + 6, 5, 16); g.fillRect(x + 1.5, y, 2, 7); }
      }
      g.fillStyle = '#5a3a24'; g.fillRect(0, 190, TW, 44); g.fillStyle = '#7a5434'; g.fillRect(0, 186, TW, 6); // bar counter
      for (let x = 10; x < TW; x += 30) { g.fillStyle = '#c89a50'; g.beginPath(); g.arc(x, 40, 5, 0, 7); g.fill(); } // lamps
      break;
    }
    case 'bread': case 'cakes': {
      g.fillStyle = '#efe4cf'; g.fillRect(0, 0, TW, TH);
      for (let k = 0; k < 3; k++) { const y = 40 + k * 38; g.fillStyle = '#9a7a54'; g.fillRect(0, y + 26, TW, 5);
        for (let x = 8; x < TW - 10; x += R(16, 22)) { g.fillStyle = type === 'bread' ? pick(['#c88a40', '#b0702e', '#d8a050', '#a0602a']) : pick(['#f0d0d8', '#6a3a24', '#f4f0e8', '#d84a5a', '#e8c070']);
          g.beginPath(); g.ellipse(x, y + 18, 8, type === 'bread' ? 7 : 8, 0, 0, 7); g.fill(); } }
      g.fillStyle = '#dcdcd8'; g.fillRect(0, 160, TW, 74); g.fillStyle = 'rgba(160,200,220,0.5)'; g.fillRect(0, 150, TW, 30); // glass counter
      for (let x = 8; x < TW - 10; x += 18) { g.fillStyle = type === 'bread' ? '#c8843c' : pick(['#f0c0d0', '#8a4a2a', '#f8f4ec']); g.fillRect(x, 166, 13, 9); }
      break;
    }
    case 'clothes': case 'shoes': {
      g.fillStyle = '#f2efea'; g.fillRect(0, 0, TW, TH);
      if (type === 'clothes') {
        g.fillStyle = '#888'; g.fillRect(6, 70, TW - 12, 3);
        for (let x = 10; x < TW - 12; x += R(9, 13)) { g.fillStyle = hsl(R(0, 360), R(20, 70), R(25, 70)); g.fillRect(x, 72, 9, R(50, 80)); }
        for (const x of [32, 92]) { g.fillStyle = '#d8d0c4'; g.beginPath(); g.arc(x, 128, 8, 0, 7); g.fill(); g.fillStyle = hsl(R(0, 360), 50, 45); g.fillRect(x - 14, 138, 28, 50); g.fillStyle = '#444'; g.fillRect(x - 10, 188, 8, 40); g.fillRect(x + 2, 188, 8, 40); }
      } else for (let k = 0; k < 5; k++) { const y = 50 + k * 34; g.fillStyle = '#c8c0b4'; g.fillRect(4, y + 20, TW - 8, 3);
        for (let x = 8; x < TW - 16; x += 20) { g.fillStyle = pick(['#3a2a20', '#7a4a2a', '#202020', '#c03030', '#e8e8e8', '#305080']); g.fillRect(x, y + 12, 15, 8); g.fillRect(x, y + 6, 6, 8); } }
      break;
    }
    case 'meat': {
      g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, TW, TH);
      for (let x = 10; x < TW; x += 22) { g.fillStyle = '#9a9a9a'; g.fillRect(x, 30, 2, 20); g.fillStyle = pick(['#a0303a', '#b84a4a', '#c87a5a']); g.beginPath(); g.ellipse(x + 1, 70, 8, 20, 0, 0, 7); g.fill(); }
      g.fillStyle = '#e0e8ec'; g.fillRect(0, 150, TW, 84); g.fillStyle = 'rgba(170,210,230,0.6)'; g.fillRect(0, 140, TW, 26);
      for (let x = 6; x < TW - 12; x += 16) { g.fillStyle = pick(['#c03a3a', '#d86a6a', '#a8282a', '#e8b0a0']); g.fillRect(x, 162, 13, 10); }
      break;
    }
    case 'flowers': {
      g.fillStyle = '#e8efe4'; g.fillRect(0, 0, TW, TH);
      for (let i = 0; i < 70; i++) { const x = R(4, TW - 4), y = R(90, 220); g.fillStyle = '#3a7a3a'; g.fillRect(x, y, 2, 14); g.fillStyle = pick(['#e03050', '#f0c020', '#f070a0', '#ffffff', '#a050d0', '#f08030']); g.beginPath(); g.arc(x, y, R(3, 6), 0, 7); g.fill(); }
      break;
    }
    case 'tools': case 'appliances': case 'furniture': case 'phones': {
      const ys = shelvesBg(g, '#e4e2de', type === 'furniture' ? 2 : 4);
      for (const y of ys) { g.fillStyle = '#8a8c90'; g.fillRect(4, y + 30, TW - 8, 3);
        for (let x = 6; x < TW - 14;) { const w = type === 'phones' ? 8 : R(14, 30), h = type === 'phones' ? 14 : R(16, 30);
          g.fillStyle = type === 'appliances' ? pick(['#f4f4f4', '#d0d0d0', '#303030', '#b0b4b8']) : type === 'phones' ? '#1a1a1e' : type === 'furniture' ? pick(['#8a5a3a', '#b08a60', '#606060', '#c8b8a0']) : pick(['#d84020', '#f0b020', '#2a5ab0', '#3a3a3a', '#5a8a30']);
          g.fillRect(x, y + 30 - h, w, h); if (type === 'phones') { g.fillStyle = '#4a7ad0'; g.fillRect(x + 1, y + 18, 6, 10); } x += w + R(2, 8); } }
      if (type === 'phones') { g.fillStyle = '#e8402a'; g.fillRect(0, 20, TW, 14); }
      break;
    }
    case 'tables': {
      const warm = pick(['#d8b890', '#c8a880', '#e0c8a0', '#b89070']);
      g.fillStyle = warm; g.fillRect(0, 0, TW, TH); g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, 0, TW, 40);
      for (let x = 14; x < TW; x += 40) { g.fillStyle = '#f0d8a0'; g.beginPath(); g.arc(x, 46, 6, 0, 7); g.fill(); g.fillStyle = '#333'; g.fillRect(x - 1, 0, 2, 40); }
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, floorY - 4, TW, 26);
      for (let x = 20; x < TW; x += 52) {
        g.fillStyle = '#5a3a26'; g.fillRect(x - 18, 168, 36, 5); g.fillRect(x - 2, 173, 4, 40);
        for (const s of [-1, 1]) { g.fillStyle = '#3a2a20'; g.fillRect(x + s * 26 - 6, 180, 12, 4); g.fillRect(x + s * 26 + (s < 0 ? -6 : 4), 150, 3, 34); g.fillRect(x + s * 26 - 5, 184, 2, 28); g.fillRect(x + s * 26 + 3, 184, 2, 28); }
        if (Math.random() < 0.6) { g.fillStyle = hsl(R(0, 360), 30, 35); g.fillRect(x + 18, 130, 14, 34); g.fillStyle = '#d8b8a0'; g.beginPath(); g.arc(x + 25, 124, 6, 0, 7); g.fill(); }
      }
      break;
    }
    case 'posters': {
      g.fillStyle = '#2a2e34'; g.fillRect(0, 0, TW, TH);
      for (let i = 0; i < 4; i++) { g.fillStyle = pick(['#e8d020', '#d02020', '#2050c0', '#20a040', '#f08020', '#ffffff']); g.fillRect(R(0, 70), R(20, 200), R(30, 60), R(24, 50)); }
      g.fillStyle = '#1060c0'; g.fillRect(10, 30, 50, 30); g.fillStyle = '#40a0ff'; g.fillRect(14, 34, 42, 22); // screen
      break;
    }
    case 'counter': {
      g.fillStyle = '#e8e6e2'; g.fillRect(0, 0, TW, TH); g.fillStyle = '#c8ccd0'; g.fillRect(0, 150, TW, 84); g.fillStyle = '#a0a6ac'; g.fillRect(0, 146, TW, 6);
      for (let x = 20; x < TW; x += 50) { g.fillStyle = '#303438'; g.fillRect(x, 120, 22, 18); g.fillStyle = hsl(R(0, 360), 25, 40); g.fillRect(x + 4, 96, 16, 50); }
      g.fillStyle = '#5a7aa0'; g.fillRect(0, 20, TW, 10);
      break;
    }
    case 'blinds': {
      g.fillStyle = '#d8d8d4'; g.fillRect(0, 0, TW, TH);
      for (let y = 0; y < TH; y += 6) { g.fillStyle = '#b8b8b4'; g.fillRect(0, y, TW, 2); }
      break;
    }
    case 'dark': default: {
      const gr = g.createLinearGradient(0, 0, 0, TH); gr.addColorStop(0, '#30363c'); gr.addColorStop(1, '#1c2024'); g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(10, 140, TW - 20, 60);
      break;
    }
    case 'door': {
      g.fillStyle = '#d8d4cc'; g.fillRect(0, 0, TW, TH); g.fillStyle = '#b0aca4'; g.fillRect(0, floorY - 10, TW, 32);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(TW / 2 - 1, 0, 2, TH); g.fillStyle = '#c0c0c0'; g.fillRect(TW / 2 - 12, 120, 4, 30); g.fillRect(TW / 2 + 8, 120, 4, 30);
      g.fillStyle = '#e04030'; g.fillRect(TW / 2 - 20, 95, 40, 10); // opening hours sticker
      break;
    }
  }
}
function displayAtlas() {
  const W = TW * PER_ROW, H = TH * Math.ceil(DTYPES.length / PER_ROW);
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  DTYPES.forEach((t, i) => {
    const x = (i % PER_ROW) * TW, y = Math.floor(i / PER_ROW) * TH;
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, TW, TH); g.clip(); paintTile(g, t);
    ge.save(); ge.translate(x, y); ge.drawImage(c, x, y, TW, TH, 0, 0, TW, TH); // interior lights up at night
    ge.globalCompositeOperation = 'multiply'; ge.fillStyle = t === 'blinds' ? '#a09070' : t === 'dark' ? '#202020' : '#fff0d0'; ge.fillRect(0, 0, TW, TH); ge.restore();
    // glass: a cool tint and a diagonal sky reflection over the interior
    g.fillStyle = 'rgba(70,100,120,0.28)'; g.fillRect(0, 0, TW, TH);
    const gr = g.createLinearGradient(0, 0, TW, TH * 0.6); gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.22)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0.0)');
    g.fillStyle = gr; g.fillRect(0, 0, TW, TH); g.restore();
  });
  return { map: tex(c), emi: tex(e), W, H };
}

// ---------- sign atlas, filled lazily as signs are requested ----------
const AW = 4096, AH = 2048, SH = 64;
function luminance(hex) { const c = new THREE.Color(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }
function signAtlas() {
  const [c, g] = canvas(AW, AH);
  let x = 0, y = 0;
  const cache = new Map();
  function alloc(w, h) { if (x + w > AW) { x = 0; y += SH + 2; } if (y + h > AH) return null; const r = [x, y]; x += w + 2; return r; }
  function fitText(text, w, h, weight = 'bold') {
    let fs = h; g.font = `${weight} ${fs}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    const tw = g.measureText(text).width || 1; return { fs, sx: Math.min(1, w / tw) };
  }
  function drawText(text, cx, cy, w, h, color, weight) {
    if (!text) return;
    const { fs, sx } = fitText(text, w, h, weight);
    g.save(); g.translate(cx, cy); g.scale(sx, 1); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${weight || 'bold'} ${fs}px "Arial Narrow", Arial, Helvetica, sans-serif`; g.fillText(text, 0, fs * 0.04); g.restore();
  }
  // returns [u0, v0, u1, v1]
  function sign(spec, wm, hm) {
    const key = JSON.stringify([spec, Math.round(wm * 4), Math.round(hm * 4)]);
    if (cache.has(key)) return cache.get(key);
    const h = SH, w = Math.max(16, Math.min(AW, Math.round(SH * wm / hm)));
    const at = alloc(w, h); if (!at) return null;
    const [x0, y0] = at, bg = spec.bg, letters = !bg;
    let fg = spec.fg || '#ffffff';
    if (bg && Math.abs(luminance(bg) - luminance(fg)) < 0.25) fg = luminance(bg) > 0.5 ? '#1a1a1a' : '#ffffff';
    g.clearRect(x0, y0, w, h);
    if (!letters) {
      g.fillStyle = bg; g.fillRect(x0, y0, w, h);
      if (spec.box) { const gr = g.createLinearGradient(0, y0, 0, y0 + h); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = gr; g.fillRect(x0, y0, w, h); }
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; g.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);
    } else { // separate letters: a soft shadow so they read on any wall
      g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowOffsetX = 2; g.shadowOffsetY = 2; g.shadowBlur = 2;
    }
    const pad = Math.min(w * 0.05, 10), tw = w - 2 * pad;
    if (spec.sub) { drawText(spec.text, x0 + w / 2, y0 + h * 0.36, tw, h * 0.58, fg); drawText(spec.sub, x0 + w / 2, y0 + h * 0.8, tw * 0.9, h * 0.26, fg, 'normal'); }
    else drawText(spec.text, x0 + w / 2, y0 + h * 0.53, tw, h * 0.8, fg);
    if (letters) g.restore();
    const uv = [x0 / AW, 1 - (y0 + h) / AH, (x0 + w) / AW, 1 - y0 / AH];
    cache.set(key, uv); return uv;
  }
  const t = tex(c); t.generateMipmaps = true;
  return { sign, texture: t, canvas: c };
}

const NO_FALLBACK = new Set(['office', 'townhall', 'school', 'police', 'health', 'library', 'church', 'culture', 'insurance', 'other', 'carservice', 'tyres', 'dentist', 'funeral', 'gym']);
const LIT_KINDS = new Set(['cafe', 'bar', 'kafana', 'restaurant', 'pizza', 'fastfood', 'fuel', 'betting', 'market', 'supermarket', 'kiosk', 'pharmacy', 'bakery']);
const KIND_DISPLAY = { cafe: 'tables', bar: 'bottles', kafana: 'tables', restaurant: 'tables', pizza: 'tables', fastfood: 'counter', bakery: 'bread', pastry: 'cakes',
  butcher: 'meat', market: 'shelves', supermarket: 'shelves', kiosk: 'shelves', pharmacy: 'shelves', bank: 'counter', post: 'counter', betting: 'posters',
  clothes: 'clothes', shoes: 'shoes', hair: 'counter', beauty: 'counter', flowers: 'flowers', hardware: 'tools', agro: 'tools', electronics: 'appliances',
  phone: 'phones', furniture: 'furniture', funeral: 'blinds', carservice: 'tools', tyres: 'tools', office: 'counter', insurance: 'counter' };
const FALLBACK_BG = { pharmacy: '#2e9a4a', bank: '#1f4e8c', post: '#f2c300', betting: '#d42020', cafe: '#3a2a20', bar: '#202020', kafana: '#6a3a1e', bakery: '#c8862e', butcher: '#a82a2a', market: '#c02020' };

// ---------- kit used by buildings.js ----------
export function makeShopKit(Buf) {
  const D = displayAtlas(), S = signAtlas();
  const disp = new Buf(), dispDim = new Buf(), sign = new Buf(), signLit = new Buf(), furn = new Buf(), lit = new Buf();
  const all = [disp, dispDim, sign, signLit, furn, lit];
  const C = h => new THREE.Color(h || '#888888');
  const tileUV = type => { const i = Math.max(0, DTYPES.indexOf(type)); const x = (i % PER_ROW) * TW, y = Math.floor(i / PER_ROW) * TH; return [x / D.W, 1 - (y + TH) / D.H, (x + TW) / D.W, 1 - y / D.H]; };
  const white = new THREE.Color('#ffffff');

  // facade frame: P(s, y, d) = a + e*s + n*d ; s runs right-to-left as seen from the street
  function frame(a, c) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), ex = (c[0] - a[0]) / len, ez = (c[1] - a[1]) / len, nx = ez, nz = -ex;
    return { a, len, ex, ez, nx, nz, P: (s, y, d) => [a[0] + ex * s + nx * d, y, a[1] + ez * s + nz * d] };
  }
  const span = (F, u) => { const x0 = Math.max(0, Math.min(1, u.x?.[0] ?? 0)), x1 = Math.max(x0 + 0.05, Math.min(1, u.x?.[1] ?? 1)); return [F.len * (1 - x1), F.len * (1 - x0)]; };
  function unitAt(shop, F, s) {
    if (!shop || !shop.units || !shop.units.length) return null;
    let best = null, bd = 1e9;
    for (const u of shop.units) { const [s0, s1] = span(F, u); const d = s < s0 ? s0 - s : s > s1 ? s - s1 : 0; if (d < bd) { bd = d; best = u; } }
    return bd < 1.5 ? best : null;
  }
  const EAT = new Set(['cafe', 'bar', 'kafana', 'restaurant', 'pizza', 'fastfood']);
  const dispType = u => {
    const d = u.display && DTYPES.includes(u.display) ? u.display : KIND_DISPLAY[u.kind] || 'shelves';
    return EAT.has(u.kind) && (d === 'blinds' || d === 'dark') ? KIND_DISPLAY[u.kind] : d; // cafés show their tables
  };
  const isLit = u => LIT_KINDS.has(u.kind) || (u.extras || []).includes('neon');
  // a pane of shop glass showing the interior; u spans whole tiles so wide panes repeat the display
  function pane(F, s0, s1, y0, y1, d, u, type) {
    const [U0, V0, U1, V1] = tileUV(type || dispType(u)), buf = u && isLit(u) ? disp : dispDim;
    const n = Math.max(1, Math.round((s1 - s0) / 1.3));
    for (let k = 0; k < n; k++) {
      const a = s1 - (s1 - s0) * k / n, b = s1 - (s1 - s0) * (k + 1) / n; // left to right as seen from the street
      buf.quad(F.P(a, y0, d), F.P(b, y0, d), F.P(b, y1, d), F.P(a, y1, d), white, [U0, V0], [U1, V0], [U1, V1], [U0, V1]);
    }
  }
  function signQuad(F, s0, s1, y0, y1, d, spec, litSign) {
    const uv = S.sign(spec, s1 - s0, y1 - y0); if (!uv) return;
    const [u0, v0, u1, v1] = uv, buf = litSign ? signLit : sign;
    buf.quad(F.P(s1, y0, d), F.P(s0, y0, d), F.P(s0, y1, d), F.P(s1, y1, d), white, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
  }
  // free-standing quad with arbitrary corners (blade signs)
  function signFree(p0, p1, p2, p3, wm, hm, spec, litSign) {
    const uv = S.sign(spec, wm, hm); if (!uv) return;
    const [u0, v0, u1, v1] = uv; (litSign ? signLit : sign).quad(p0, p1, p2, p3, white, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
  }

  // glass shopfront for buildings without a facade string (public blocks, flats): frame, panes and a door
  function shopGlass(F, u, s0, s1, fl, plain) {
    const fr = C(u.frame || '#6a6e72'), w = s1 - s0; if (w < 1.2) return;
    plain.quad(F.P(s1, fl + 0.05, 0.05), F.P(s0, fl + 0.05, 0.05), F.P(s0, fl + 2.75, 0.05), F.P(s1, fl + 2.75, 0.05), fr);
    const dw = Math.min(1.1, w * 0.3), ds = (s0 + s1) / 2 + (w > 4 ? w * 0.2 : 0);
    const segs = [[s0 + 0.1, ds - dw / 2 - 0.08], [ds + dw / 2 + 0.08, s1 - 0.1]];
    for (const [a, b] of segs) if (b - a > 0.3) pane(F, a, b, fl + (u.glass === 'window' ? 0.85 : 0.3), fl + 2.6, 0.07, u);
    pane(F, ds - dw / 2, ds + dw / 2, fl + 0.05, fl + 2.45, 0.07, u, 'door');
    for (let k = 1, n = Math.max(1, Math.round(w / 1.6)); k < n; k++) { const ms = s0 + w * k / n; if (Math.abs(ms - ds) > dw / 2 + 0.1) plain.quad(F.P(ms - 0.03, fl + 0.1, 0.08), F.P(ms + 0.03, fl + 0.1, 0.08), F.P(ms + 0.03, fl + 2.7, 0.08), F.P(ms - 0.03, fl + 2.7, 0.08), fr); }
  }

  // signs, awnings, blades, terraces and extras of every unit + the upper-floor lettering
  function front(bd, shop, F, fl, h, nFl, Hf, room, plain, opts = {}) {
    // the ground-floor fascia must stay below first-floor windows / the eave, and under a first-floor balcony slab
    const balc1 = bd.bal || (bd.bl && bd.bl[0] === 1);
    const top1 = nFl > 1 ? (balc1 ? fl + 2.85 : fl + 3 + 0.85) : h;
    for (const u of shop.units || []) {
      const [s0, s1] = span(F, u), w = s1 - s0; if (w < 0.8) continue;
      const mid = (s0 + s1) / 2;
      if (opts.glass && u.glass === 'full') shopGlass(F, u, s0 + 0.1, s1 - 0.1, fl, plain);
      // awning first: the sign goes above it
      let awTop = fl + 2.62;
      if (u.awning) {
        const ac = C(u.awning.color), st = u.awning.stripe ? C(u.awning.stripe) : null, ty = u.awning.type || 'fold';
        const aw0 = s0 + 0.05, aw1 = s1 - 0.05, y0 = Math.min(fl + 2.85, top1 - 0.7);
        if (ty === 'canopy') {
          plain.box(...F.P(mid, y0, 0.7), F.ex, F.ez, (aw1 - aw0) / 2, 0.08, 0.7, ac);
          awTop = y0 + 0.1;
        } else {
          const dep = ty === 'box' ? 0.9 : 1.2, drop = ty === 'box' ? 0.55 : 0.5, n = st ? Math.max(2, Math.round((aw1 - aw0) / 0.3)) : 1;
          for (let k = 0; k < n; k++) {
            const a = aw0 + (aw1 - aw0) * k / n, b = aw0 + (aw1 - aw0) * (k + 1) / n, col = st && k % 2 ? st : ac;
            plain.quad(F.P(a, y0, 0.02), F.P(b, y0, 0.02), F.P(b, y0 - drop, dep), F.P(a, y0 - drop, dep), col);
            plain.quad(F.P(a, y0 - drop, dep), F.P(b, y0 - drop, dep), F.P(b, y0 - drop - 0.22, dep), F.P(a, y0 - drop - 0.22, dep), col.clone().multiplyScalar(0.92));
          }
          if (ty === 'box') for (const s of [aw0, aw1]) plain.tri(F.P(s, y0, 0.02), F.P(s, y0 - drop, dep), F.P(s, y0 - drop - 0.22, 0.02), ac.clone().multiplyScalar(0.8));
          awTop = y0 + 0.05;
        }
      }
      // main sign
      const sg = u.sign || (u.name && !NO_FALLBACK.has(u.kind) ? { text: u.name, bg: FALLBACK_BG[u.kind] || '#f2f2ee', fg: FALLBACK_BG[u.kind] ? '#ffffff' : '#222222', type: 'board', where: 'fascia', w: 0.8 } : null);
      if (sg && sg.text) {
        const sw = Math.max(Math.min(w - 0.1, 1.8), Math.min(w - 0.1, w * Math.max(0.55, Math.min(1, sg.w || 0.85)))), litSign = sg.type === 'box' || (u.extras || []).includes('neon') || LIT_KINDS.has(u.kind);
        let y0, y1;
        if (sg.where === 'roof' && nFl === 1) { y0 = h + 0.1; y1 = h + 0.75; }
        else if (sg.where === 'wall' && nFl > 1 && !balc1) { y0 = fl + 3.05; y1 = Math.min(fl + 3.75, top1); }
        else { const hg = sg.sub ? 0.8 : 0.68; y1 = Math.min(top1 - 0.03, Math.max(awTop, fl + 2.65) + hg); y0 = Math.max(fl + 2.0, y1 - hg); }
        if (y1 - y0 < 0.3) y1 = y0 + 0.4;
        const hm = y1 - y0, spec = { text: sg.text, sub: sg.sub || null, bg: sg.type === 'letters' ? null : sg.bg || '#f2f2ee', fg: sg.fg || '#222222', box: sg.type === 'box' };
        const d = sg.type === 'box' ? 0.2 : sg.type === 'letters' ? 0.06 : 0.09;
        if (sg.type !== 'letters') plain.box(...F.P(mid, (y0 + y1) / 2, d / 2), F.ex, F.ez, sw / 2 + 0.03, hm / 2 + 0.03, d / 2, C(sg.bg).multiplyScalar(0.7));
        signQuad(F, mid - sw / 2, mid + sw / 2, y0, y1, d + 0.01, spec, litSign);
        if (sg.where === 'roof' && nFl === 1) for (const s of [mid - sw / 2 + 0.2, mid + sw / 2 - 0.2]) plain.box(...F.P(s, h, 0.1), F.ex, F.ez, 0.03, 0.12, 0.03, C('#555555'));
      }
      // blade sign sticking out at the right end of the unit (as seen from the street: low s)
      if (u.blade) {
        const bs = Math.max(s0 + 0.35, s1 - 0.4 - (s1 - s0) * 0.0), by = Math.min(fl + 3.0, top1 - 0.1), sz = 0.62;
        const bl = u.blade, shape = bl.shape || 'box';
        plain.box(...F.P(s0 + 0.35, by + sz / 2 + 0.05, 0.45), F.ex, F.ez, 0.02, 0.02, 0.45, C('#444444'));
        if (shape === 'cross') {
          const g = C(bl.bg || '#21a04a'), cx = s0 + 0.35, cd = 0.5;
          lit.box(...F.P(cx, by, cd), F.nx, F.nz, sz / 2, sz / 6, 0.05, g); lit.box(...F.P(cx, by, cd), F.nx, F.nz, sz / 6, sz / 2, 0.05, g);
        } else {
          const cx = s0 + 0.35, spec = { text: bl.text || sg?.text || '', bg: bl.bg || '#f2f2ee', fg: bl.fg || '#222222', box: true };
          plain.box(...F.P(cx, by, 0.15 + sz / 2), F.nx, F.nz, sz / 2, sz / 2, 0.06, C(bl.bg).multiplyScalar(0.7));
          for (const side of [-1, 1]) {
            const q = (d, y) => F.P(cx + side * 0.065, y, d);
            if (side > 0) signFree(q(0.15, by - sz / 2), q(0.15 + sz, by - sz / 2), q(0.15 + sz, by + sz / 2), q(0.15, by + sz / 2), sz, sz, spec, true);
            else signFree(q(0.15 + sz, by - sz / 2), q(0.15, by - sz / 2), q(0.15, by + sz / 2), q(0.15 + sz, by + sz / 2), sz, sz, spec, true);
          }
        }
      }
      // café / restaurant terrace on the pavement in front (only as deep as there is room before the kerb)
      const te = u.terrace;
      if (te && room > 1.1) {
        const dep = Math.max(1.2, Math.min(te.depth || 3, room - 0.3, 6)), side = te.side || 'front';
        const ts0 = side === 'right' ? s0 - Math.min(5, F.len) : side === 'left' ? s1 : s0 + 0.2, ts1 = side === 'right' ? s0 : side === 'left' ? s1 + Math.min(5, F.len) : s1 - 0.2;
        terrace(F, te, Math.max(-3, ts0), Math.min(F.len + 3, ts1), dep, Hf);
      }
      // extras
      const ex = new Set(u.extras || []);
      const gy = (s, d) => Hf(...(([x, , z]) => [x, z])(F.P(s, 0, d)));
      if (ex.has('atm')) { plain.box(...F.P(s0 + 0.5, fl + 1.2, 0.08), F.ex, F.ez, 0.3, 0.45, 0.08, C('#3a4a5a')); lit.box(...F.P(s0 + 0.5, fl + 1.35, 0.17), F.ex, F.ez, 0.16, 0.1, 0.01, C('#4aa0e0')); }
      if (ex.has('fridge')) { const s = s1 - 0.6, y = gy(s, 0.6); plain.box(...F.P(s, y + 0.5, 0.55), F.ex, F.ez, 0.4, 0.5, 0.35, C('#e8e8ec')); lit.box(...F.P(s, y + 0.85, 0.91), F.ex, F.ez, 0.36, 0.12, 0.01, C('#e02020')); }
      if (ex.has('rack')) for (let k = 0; k < 3; k++) { const s = mid + (k - 1) * 0.6, y = gy(s, 0.5); plain.box(...F.P(s, y + 0.2 + k % 2 * 0.0, 0.45), F.ex, F.ez, 0.25, 0.2, 0.25, C(['#c8a060', '#3a7a3a', '#d84a2a'][k])); }
      if (ex.has('plants')) for (const s of [s0 + 0.3, s1 - 0.3]) { const y = gy(s, 0.4); plain.box(...F.P(s, y + 0.2, 0.35), F.ex, F.ez, 0.2, 0.2, 0.2, C('#8a5a3a')); plain.box(...F.P(s, y + 0.65, 0.35), F.ex, F.ez, 0.25, 0.3, 0.25, C('#3f7a34')); }
      if (ex.has('bench')) { const s = mid, y = gy(s, 0.5); plain.box(...F.P(s, y + 0.45, 0.45), F.ex, F.ez, 0.8, 0.04, 0.2, C('#7a5030')); plain.box(...F.P(s, y + 0.22, 0.45), F.ex, F.ez, 0.75, 0.22, 0.15, C('#3a3a3a')); }
      if (ex.has('flag')) for (const [k, cols] of [[0, ['#c6363c', '#0c4076', '#ffffff']], [1, ['#1d5aa0', '#f4f4f0', '#f4f4f0']]]) {
        const s = mid + (k - 0.5) * 1.2; plain.box(...F.P(s, fl + 3.4, 0.6), F.nx, F.nz, 0.6, 0.02, 0.02, C('#888888'));
        cols.forEach((c, i) => plain.quad(F.P(s, fl + 3.4 - i * 0.25, 0.9), F.P(s, fl + 3.4 - i * 0.25, 1.2), F.P(s, fl + 3.15 - i * 0.25, 1.2), F.P(s, fl + 3.15 - i * 0.25, 0.9), C(c)));
      }
    }
    if (shop.upper && shop.upper.text) {
      const up = shop.upper, f = Math.max(1, Math.min(nFl, up.floor || nFl)), y0 = fl + (f - 1) * 3 + (f === nFl ? 2.35 : 2.4), w = Math.min(F.len * 0.8, 0.42 * up.text.length + 0.8);
      const y1 = Math.min(y0 + 0.55, h - 0.05);
      if (y1 - y0 > 0.3) signQuad(F, F.len / 2 - w / 2, F.len / 2 + w / 2, y0, y1, up.bg ? 0.08 : 0.05, { text: up.text, bg: up.bg || null, fg: up.fg || '#2a2a2a' }, false);
      if (up.bg) plain.box(...F.P(F.len / 2, (y0 + y1) / 2, 0.035), F.ex, F.ez, w / 2 + 0.03, (y1 - y0) / 2 + 0.03, 0.035, C(up.bg).multiplyScalar(0.7));
    }
  }

  function terrace(F, te, s0, s1, dep, Hf) {
    const chair = C(te.chairs || '#4a4a4a'), table = C(te.tableColor || '#e8e8e4'), w = s1 - s0; if (w < 1.2) return;
    const n = Math.max(1, Math.min(te.tables || 2, 12)), rows = dep > 2.8 ? 2 : 1, cols = Math.max(1, Math.min(Math.ceil(n / rows), Math.floor(w / 1.6)));
    const gyAt = (s, d) => { const p = F.P(s, 0, d); return Hf(p[0], p[2]); };
    const deckY = gyAt((s0 + s1) / 2, dep / 2);
    if (te.cover === 'pergola' || te.cover === 'tent') {
      const pc = C(te.cover === 'tent' ? '#f2f2ee' : '#6b4a2e'), ry = deckY + 2.55;
      for (const s of [s0 + 0.1, s1 - 0.1]) fbox(F, F.P(s, (deckY + ry) / 2, dep - 0.1), 0.05, (ry - deckY) / 2, 0.05, pc);
      furn.quad(F.P(s1, ry + 0.25, 0.05), F.P(s0, ry + 0.25, 0.05), F.P(s0, ry, dep), F.P(s1, ry, dep), te.cover === 'tent' ? C('#efefea') : C('#8a6a48'));
    }
    if (te.fence === 'planters' || te.fence === 'low') {
      const fc = te.fence === 'planters' ? C('#8a6a4a') : C('#5a3e2a');
      fbox(F, F.P((s0 + s1) / 2, deckY + 0.3, dep), w / 2, 0.3, 0.06, fc);
      if (te.fence === 'planters') for (let s = s0 + 0.3; s < s1 - 0.2; s += 0.6) fbox(F, F.P(s, deckY + 0.75, dep), 0.25, 0.18, 0.12, C('#3f7a34'));
    }
    let k = 0;
    for (let r = 0; r < rows && k < n; r++) for (let c = 0; c < cols && k < n; c++, k++) {
      const s = s0 + w * (c + 0.5) / cols, d = dep * (r + 0.5) / rows + 0.1, y = gyAt(s, d);
      const p = F.P(s, y, d);
      cyl(p[0], y + 0.72, p[2], 0.38, 0.03, table, 10); cyl(p[0], y + 0.36, p[2], 0.035, 0.36, C('#3a3a3a'), 6); cyl(p[0], y + 0.02, p[2], 0.2, 0.02, C('#3a3a3a'), 8);
      for (const [cs, cd] of [[-0.62, 0], [0.62, 0], [0, -0.55], [0, 0.55]].slice(0, d > 1.2 || rows > 1 ? 4 : 2)) {
        const q = F.P(s + cs, y, d + cd), ox = cs ? Math.sign(cs) : 0, od = cd ? Math.sign(cd) : 0;
        const bx = q[0] + (F.ex * ox + F.nx * od) * 0.2, bz = q[2] + (F.ez * ox + F.nz * od) * 0.2;
        furn.box(q[0], y + 0.45, q[2], F.ex, F.ez, 0.2, 0.025, 0.2, chair);
        furn.box(bx, y + 0.68, bz, ox ? F.nx : F.ex, ox ? F.nz : F.ez, 0.2, 0.2, 0.02, chair);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) furn.box(q[0] + (F.ex * a + F.nx * b) * 0.17, y + 0.22, q[2] + (F.ez * a + F.nz * b) * 0.17, F.ex, F.ez, 0.015, 0.22, 0.015, chair.clone().multiplyScalar(0.7));
      }
    }
    const nu = Math.min(te.umbrellas || 0, Math.max(1, Math.floor(w / 2.4)));
    for (let i = 0; i < nu; i++) {
      const s = s0 + w * (i + 0.5) / nu, d = Math.min(dep * 0.5 + 0.1, 1.5), y = gyAt(s, d), p = F.P(s, y, d), uc = C(te.umbrellaColor || '#f2f2ee');
      const r = Math.min(1.4, w / nu / 2 + 0.1, dep / 2 + 0.5);
      cyl(p[0], y + 1.2, p[2], 0.03, 1.2, C('#d8d8d4'), 6);
      for (let k = 0; k < 8; k++) { const a0 = k / 8 * Math.PI * 2, a1 = (k + 1) / 8 * Math.PI * 2, c = k % 2 ? uc.clone().multiplyScalar(0.9) : uc;
        furn.tri([p[0], y + 2.55, p[2]], [p[0] + Math.cos(a1) * r, y + 2.15, p[2] + Math.sin(a1) * r], [p[0] + Math.cos(a0) * r, y + 2.15, p[2] + Math.sin(a0) * r], c);
        furn.quad([p[0] + Math.cos(a0) * r, y + 2.15, p[2] + Math.sin(a0) * r], [p[0] + Math.cos(a1) * r, y + 2.15, p[2] + Math.sin(a1) * r], [p[0] + Math.cos(a1) * r, y + 1.97, p[2] + Math.sin(a1) * r], [p[0] + Math.cos(a0) * r, y + 1.97, p[2] + Math.sin(a0) * r], c.clone().multiplyScalar(0.85)); }
    }
  }
  function fbox(F, p, hu, hh, hv, col) { furn.box(p[0], p[1], p[2], F.ex, F.ez, hu, hh, hv, col); }
  function cyl(x, y, z, r, hh, col, n) {
    for (let k = 0; k < n; k++) { const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const A = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], B = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      furn.quad([A[0], y - hh, A[1]], [B[0], y - hh, B[1]], [B[0], y + hh, B[1]], [A[0], y + hh, A[1]], col.clone().multiplyScalar(0.85));
      furn.tri([x, y + hh, z], [B[0], y + hh, B[1]], [A[0], y + hh, A[1]], col); }
  }

  function addTo(scene) {
    S.texture.needsUpdate = true;
    const dl = new THREE.MeshStandardMaterial({ map: D.map, emissiveMap: D.emi, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0, roughness: 0.2, metalness: 0.15, side: THREE.DoubleSide });
    const dd = new THREE.MeshStandardMaterial({ map: D.map, emissiveMap: D.emi, emissive: new THREE.Color('#555048'), emissiveIntensity: 0, roughness: 0.2, metalness: 0.15, side: THREE.DoubleSide });
    const sm = new THREE.MeshStandardMaterial({ map: S.texture, roughness: 0.6, alphaTest: 0.4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const sl = new THREE.MeshStandardMaterial({ map: S.texture, emissiveMap: S.texture, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0, roughness: 0.5, alphaTest: 0.4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const fm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    const lm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0 });
    lm.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;'); };
    disp.addTo(scene, dl, false, true); dispDim.addTo(scene, dd, false, true); sign.addTo(scene, sm, false, true); signLit.addTo(scene, sl, false, true);
    furn.addTo(scene, fm, true, true); lit.addTo(scene, lm, false, true);
    return [dl, dd, sl, lm];
  }
  return { at: (x, z) => { for (const b of all) b.at(x, z); }, unitAt, pane, front, addTo, frame };
}
