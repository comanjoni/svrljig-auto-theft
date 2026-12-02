// Sidewalks with kerbs along town streets, and a road index used to keep sidewalks, street lamps and OSM footways
// off other streets' carriageways (junctions).
const SW_ROADS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
export const SIDEWALK_RADIUS = 950; // m from the centre; further out streets have gravel shoulders, no pavement
export function sidewalkWidth(r) {
  if (!r.d || r.u || r.br || !SW_ROADS.has(r.t)) return 0;
  if (!r.p.some(p => Math.hypot(p[0], p[1]) < SIDEWALK_RADIUS)) return 0;
  return r.t === 'primary' || r.t === 'secondary' ? 2.2 : 1.6;
}

// segments of drivable roads in a 25 m hash grid; edge(x, z, skip) = distance to the nearest carriageway edge
export function roadIndex(roads) {
  const C = 25, grid = new Map(), key = (i, j) => i * 100003 + j;
  roads.forEach((r, id) => {
    if (!r.d) return;
    for (let k = 0; k < r.p.length - 1; k++) {
      const [x1, z1] = r.p[k], [x2, z2] = r.p[k + 1], pad = r.w / 2 + 6;
      for (let i = Math.floor((Math.min(x1, x2) - pad) / C); i <= Math.floor((Math.max(x1, x2) + pad) / C); i++)
        for (let j = Math.floor((Math.min(z1, z2) - pad) / C); j <= Math.floor((Math.max(z1, z2) + pad) / C); j++) {
          const kk = key(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push([x1, z1, x2, z2, r.w / 2, id]);
        }
    }
  });
  return {
    edge(x, z, skip = -1) {
      let best = 1e9;
      for (const [x1, z1, x2, z2, hw, id] of grid.get(key(Math.floor(x / C), Math.floor(z / C))) || []) {
        if (id === skip) continue;
        const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2));
        best = Math.min(best, Math.hypot(x - x1 - dx * t, z - z1 - dz * t) - hw);
      }
      return best;
    },
  };
}

function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue;
    const n = Math.ceil(L / step); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
// left/right offset of a polyline, mitred so the strip keeps its width round bends
function offsetLine(pts, d) {
  const n = pts.length;
  return pts.map((b, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
    let ax = b[0] - a[0], az = b[1] - a[1], cx = c[0] - b[0], cz = c[1] - b[1];
    const la = Math.hypot(ax, az), lc = Math.hypot(cx, cz);
    if (!la) { ax = cx; az = cz; } if (!lc) { cx = ax; cz = az; }
    const l1 = Math.hypot(ax, az) || 1, l2 = Math.hypot(cx, cz) || 1;
    let tx = ax / l1 + cx / l2, tz = az / l1 + cz / l2; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx, cos = Math.max(0.5, nx * (-az / l1) + nz * (ax / l1));
    return [b[0] + nx * d / cos, b[1] + nz * d / cos];
  });
}

// buf: Buf (vertex coloured quads); H: terrain height; roadOff(r): how high the road ribbon is drawn
export function buildSidewalks(roads, RI, buf, H, roadOff, inB) {
  const pave = { r: 0.5, g: 0.49, b: 0.47 }, kerb = { r: 0.66, g: 0.65, b: 0.62 }, RISE = 0.1, KERB = 0.22;
  let metres = 0;
  roads.forEach((r, id) => {
    const sw = sidewalkWidth(r); if (!sw || !r.p.some(inB)) return;
    const c = densify(r.p, 3), base = roadOff(r), hw = r.w / 2;
    for (const side of [-1, 1]) {
      const inner = offsetLine(c, side * hw), mid = offsetLine(c, side * (hw + KERB)), outer = offsetLine(c, side * (hw + sw));
      // keep a sample only if the whole strip there is clear of every other street's carriageway
      const ok = c.map((_, i) => RI.edge(outer[i][0], outer[i][1], id) > 0.3 && RI.edge(inner[i][0], inner[i][1], id) > 0.3 &&
        RI.edge((inner[i][0] + outer[i][0]) / 2, (inner[i][1] + outer[i][1]) / 2, id) > 0.3);
      for (let i = 0; i < c.length - 1; i++) {
        if (!ok[i] || !ok[i + 1]) continue;
        const y = (p, o) => H(p[0], p[1]) + o;
        const I0 = inner[i], I1 = inner[i + 1], M0 = mid[i], M1 = mid[i + 1], O0 = outer[i], O1 = outer[i + 1];
        const top = base + RISE;
        if (buf.at) buf.at(I0[0], I0[1]);
        // vertical kerb face, kerb stone top, pavement
        const q = side > 0 ? (a, b, cc, d, col) => buf.quad(a, b, cc, d, col) : (a, b, cc, d, col) => buf.quad(d, cc, b, a, col);
        q([I0[0], y(I0, base - 0.02), I0[1]], [I1[0], y(I1, base - 0.02), I1[1]], [I1[0], y(I1, top), I1[1]], [I0[0], y(I0, top), I0[1]], kerb);
        q([I0[0], y(I0, top), I0[1]], [I1[0], y(I1, top), I1[1]], [M1[0], y(M1, top), M1[1]], [M0[0], y(M0, top), M0[1]], kerb);
        q([M0[0], y(M0, top), M0[1]], [M1[0], y(M1, top), M1[1]], [O1[0], y(O1, top), O1[1]], [O0[0], y(O0, top), O0[1]], pave);
        // outer edge drops back to the ground so the slab never floats on slopes
        q([O0[0], y(O0, top), O0[1]], [O1[0], y(O1, top), O1[1]], [O1[0], y(O1, -0.05), O1[1]], [O0[0], y(O0, -0.05), O0[1]], pave);
        metres += Math.hypot(I1[0] - I0[0], I1[1] - I0[1]);
      }
    }
  });
  return metres;
}
