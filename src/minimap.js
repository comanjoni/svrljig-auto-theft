// Rotating, heading-up minimap rendered from a pre-baked canvas of the OSM data.
export class Minimap {
  constructor(canvas, data, bounds) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.b = bounds;
    this.scale = 0.75; // px per metre in the bake
    this.radius = 260; // metres shown from centre to edge
    const w = Math.ceil((bounds.maxX - bounds.minX) * this.scale), h = Math.ceil((bounds.maxZ - bounds.minZ) * this.scale);
    const bake = document.createElement('canvas'); bake.width = w; bake.height = h; const g = bake.getContext('2d');
    const X = x => (x - bounds.minX) * this.scale, Z = z => (z - bounds.minZ) * this.scale;
    g.fillStyle = '#5d7a45'; g.fillRect(0, 0, w, h);
    const poly = (pts, fill) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); };
    const line = (pts, w, stroke) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.lineWidth = w; g.strokeStyle = stroke; g.lineCap = g.lineJoin = 'round'; g.stroke(); };
    for (const gr of data.green) poly(gr.p, gr.t === 'forest' || gr.t === 'wood' ? '#3f6330' : '#6f9d4f');
    for (const pl of data.plots || []) poly(pl.p, '#6c8f4f');
    for (const a of data.waterAreas) poly(a, '#4a90c0');
    for (const wt of data.water) line(wt.p, Math.max(1.5, wt.w * this.scale), '#4a90c0');
    for (const r of data.roads) if (!r.d) line(r.p, Math.max(1, r.w * this.scale), '#b8a888');
    for (const r of data.roads) if (r.d) line(r.p, Math.max(2, r.w * this.scale * 1.3), r.t === 'primary' ? '#f0d070' : '#e8e8e8');
    for (const bd of data.buildings) poly(bd.p, bd.k === 'o' ? '#9a8f80' : '#b0a294');
    this.bake = bake;
  }
  toggleZoom() { this.radius = this.radius === 260 ? 600 : 260; }
  // full-screen, north-up map of the whole town with the jobs on it
  drawFull(cv, x, z, yaw, blips) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, bw = this.bake.width, bh = this.bake.height;
    // show the road-graph area (about 1.6 km around the centre), not the whole bake
    const R = 1650, s = Math.min(W, H) / (2 * R), ox = W / 2, oz = H / 2;
    const P = (px, pz) => [ox + px * s, oz + pz * s];
    g.fillStyle = '#4c6639'; g.fillRect(0, 0, W, H);
    const [x0, y0] = P(this.b.minX, this.b.minZ);
    g.imageSmoothingEnabled = true; g.drawImage(this.bake, x0, y0, bw / this.scale * s, bh / this.scale * s);
    // 1 km ring: the centre
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([8, 8]); g.lineWidth = 2; g.beginPath(); g.arc(ox, oz, 1000 * s, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    for (const b of blips || []) {
      const [u, v] = P(b.x, b.z), r = b.ring ? 11 : 7;
      g.beginPath(); g.arc(u, v, r + 2, 0, 7); g.fillStyle = '#000'; g.fill();
      g.beginPath(); g.arc(u, v, r, 0, 7); g.fillStyle = b.col; g.fill();
      if (b.ring) { g.beginPath(); g.arc(u, v, r * 0.45, 0, 7); g.fillStyle = '#fff'; g.fill(); }
      else if (b.pay) { g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeText(b.pay, u, v - 11); g.fillStyle = '#fff'; g.fillText(b.pay, u, v - 11); }
    }
    const [u, v] = P(x, z);
    g.save(); g.translate(u, v); g.rotate(Math.PI / 2 - yaw);
    g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 10); g.lineTo(0, 4); g.lineTo(-9, 10); g.closePath();
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.fill(); g.stroke(); g.restore();
    g.font = 'bold 18px sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText('N ↑', W - 30, 28);
  }
  // police: optional [{x, z, col}] (police.minimapDots(), blinking blue / red)
  draw(x, z, yaw, cars, parkedCar, police = null, blips = null) {
    const { g, c } = this, S = c.width, k = (S / 2) / this.radius, sc = this.scale;
    g.save(); g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#5d7a45'; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(yaw - Math.PI / 2); // heading up
    g.scale(k / sc, k / sc);
    g.translate(-(x - this.b.minX) * sc, -(z - this.b.minZ) * sc);
    // only blit the part of the baked map around the player (the full bake is several megapixels)
    const r = this.radius * 1.5 * sc, bx = (x - this.b.minX) * sc, bz = (z - this.b.minZ) * sc;
    const sx = Math.max(0, Math.floor(bx - r)), sy = Math.max(0, Math.floor(bz - r));
    const sw = Math.min(this.bake.width - sx, Math.ceil(2 * r)), sh = Math.min(this.bake.height - sy, Math.ceil(2 * r));
    if (sw > 0 && sh > 0) g.drawImage(this.bake, sx, sy, sw, sh, sx, sy, sw, sh);
    const dot = (px, pz, r, col) => { g.beginPath(); g.arc((px - this.b.minX) * sc, (pz - this.b.minZ) * sc, r * sc / k, 0, Math.PI * 2); g.fillStyle = col; g.fill(); };
    for (const car of cars) dot(car.x, car.z, 3, '#e74c3c');
    if (parkedCar) dot(parkedCar.x, parkedCar.z, 5, '#3498db');
    if (blips) for (const b of blips) { // jobs; edge: clamp to the rim when out of range (the active destination)
      let bx = b.x, bz = b.z; const dx = bx - x, dz = bz - z, d = Math.hypot(dx, dz), lim = this.radius * 0.9;
      const out = d > lim; if (out) { if (!b.edge) continue; bx = x + dx / d * lim; bz = z + dz / d * lim; }
      const r = out && !b.ring ? b.r * 0.75 : b.r;
      dot(bx, bz, r + 1.6, '#000'); dot(bx, bz, r, b.col);
      if (b.ring) { dot(bx, bz, r * 0.45, '#fff'); }
    }
    if (police) for (const p of police) { dot(p.x, p.z, 6, '#fff'); dot(p.x, p.z, 4.5, p.col); }
    g.restore();
    // player arrow (always pointing up) + north marker
    g.save(); g.translate(S / 2, S / 2);
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath();
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.fill(); g.stroke();
    const na = yaw - Math.PI / 2, nr = S / 2 - 12; // north (-z) after the map rotation
    g.font = 'bold 13px sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', Math.sin(na) * nr, -Math.cos(na) * nr);
    g.restore();
  }
}
