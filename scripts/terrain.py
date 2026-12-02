# Terrain bake (run after scripts/bake.mjs, then scripts/s2_tex.py, s2_trees.py, roof_colors.py):
#   uv run --with numpy --with pillow --with tifffile --with imagecodecs --with scipy python scripts/terrain.py
# Elevation from Copernicus GLO-30 DEM (data/dem/*.tif, public AWS open data). Writes public/terrain.json.
import io, json, math, os, sys, time, base64
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance
import tifffile
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(f'{ROOT}/public/svrljig.json'))
LAT0, LON0 = data['origin']
R = 6378137.0
KX = math.cos(math.radians(LAT0)) * R * math.pi / 180
KZ = R * math.pi / 180
to_ll = lambda x, z: (LAT0 - z / KZ, LON0 + x / KX)

xs = [p[0] for b in data['buildings'] for p in b['p']]; zs = [p[1] for b in data['buildings'] for p in b['p']]
BX0, BX1, BZ0, BZ1 = min(xs), max(xs), min(zs), max(zs)
PAD = 400
TX0, TX1, TZ0, TZ1 = BX0 - PAD, BX1 + PAD, BZ0 - PAD, BZ1 + PAD   # playable bounds (same as world.js)

# ---------------- DEM ----------------
dem = {}
for lon in (21, 22):
    a = tifffile.imread(f'{ROOT}/data/dem/N43_00_E0{lon}_00.tif').astype(np.float32)
    dem[lon] = ndimage.gaussian_filter(a, 1.2)  # DSM -> smoother DTM-ish surface (removes single trees/roofs)
def elev(lat, lon):
    lat = np.asarray(lat, dtype=np.float64); lon = np.asarray(lon, dtype=np.float64)
    out = np.zeros(np.broadcast(lat, lon).shape, np.float32)
    for k, a in dem.items():
        m = (lon >= k) & (lon < k + 1)
        if not m.any(): continue
        n = a.shape[0]
        r = (44 - lat[m]) * n - 0.5; c = (lon[m] - k) * a.shape[1] - 0.5
        out[m] = ndimage.map_coordinates(a, [r, c], order=1, mode='nearest')
    return out
H0 = float(elev(LAT0, LON0))

def grid(x0, x1, z0, z1, step, edit=None):
    nx = int(math.ceil((x1 - x0) / step)) + 1; nz = int(math.ceil((z1 - z0) / step)) + 1
    X, Z = np.meshgrid(x0 + np.arange(nx) * step, z0 + np.arange(nz) * step)
    lat, lon = to_ll(X, Z)
    h = elev(lat, lon) - H0
    if edit: h = edit(X, Z, h)
    return {'x0': x0, 'z0': z0, 'step': step, 'nx': nx, 'nz': nz,
            'h': base64.b64encode(np.round(h * 10).astype('<i2').tobytes()).decode()}, h

# ---------------- hand-made terrain edits (data/custom.json) ----------------
from scipy.spatial import cKDTree
CUSTOM = json.load(open(f'{ROOT}/data/custom.json'))
BRIDGES = []
def dens(pts, step=1.0):
    out = []
    for i in range(len(pts) - 1):
        a, b = np.array(pts[i], float), np.array(pts[i + 1], float); n = max(1, int(np.linalg.norm(b - a) / step))
        for k in range(n): out.append(a + (b - a) * k / n)
    out.append(np.array(pts[-1], float)); return np.array(out)
def point_in_poly(X, Z, poly):
    from matplotlib.path import Path
    return Path(poly).contains_points(np.c_[X.ravel(), Z.ravel()]).reshape(X.shape)
def town_edit(X, Z, h):
    orig = h.copy()
    def H_at(x, z):  # bilinear on the original grid
        fx = (x - X[0, 0]) / (X[0, 1] - X[0, 0]); fz = (z - Z[0, 0]) / (Z[1, 0] - Z[0, 0])
        return float(ndimage.map_coordinates(orig, [[fz], [fx]], order=1, mode='nearest')[0])
    L = CUSTOM['levee']
    # river channel + floodplain berm + levees on both banks
    for w in data['water']:
        if w['n'] not in CUSTOM['riverNames']: continue
        P = dens(w['p'], 1.0)
        F = np.array([H_at(x, z) for x, z in P]); F = ndimage.uniform_filter1d(F, 120, mode='nearest')
        tree = cKDTree(P); d, idx = tree.query(np.c_[X.ravel(), Z.ravel()], distance_upper_bound=L['blend'] + 5)
        d = d.reshape(X.shape); idx = idx.reshape(X.shape); m = np.isfinite(d)
        f = np.zeros_like(h); f[m] = F[idx[m]]
        prof = np.interp(d, [0, L['dWater'], L['dBank'], L['dBerm'], L['dCrestIn'], L['dCrestOut'], L['dOut'], L['blend']],
                            [L['bed'], L['bed'], L['bankTop'], L['bankTop'], L['crest'], L['crest'], 0, 0])
        inner = m & (d < L['dBerm']); h[inner] = (f + prof)[inner]
        lev = m & (d >= L['dBerm']) & (d < L['dOut'])
        h[lev] = np.maximum(orig[lev] + np.minimum(prof[lev], 0), (f + prof)[lev])
    # keep streets running along the river level: no levee under drivable roads (bridges handled below)
    for r in data['roads']:
        if not r['d'] or r.get('br'): continue
        P = dens(r['p'], 2.0)
        if r.get('sk'):  # leave the river channel open where an auto-bridge spans it
            cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
            keep = np.ones(len(P), bool)
            for s0, s1 in r['sk']: keep &= ~((cum > s0 - 2) & (cum < s1 + 2))
            P = P[keep]
            if len(P) < 2: continue
        tree = cKDTree(P)
        d, _ = tree.query(np.c_[X.ravel(), Z.ravel()], distance_upper_bound=r['w'] / 2 + 3); d = d.reshape(X.shape)
        mm = np.isfinite(d) & (d < r['w'] / 2 + 2.5); h[mm] = np.minimum(h[mm], orig[mm]) if False else orig[mm]
    # bridges: deck heights from the banks; terrain under the span is kept below the deck
    for r in data['roads']:
        if not r.get('br'): continue
        a, b = r['p'][0], r['p'][-1]; ya, yb = H_at(*a), H_at(*b)
        P = dens(r['p'], 1.0); seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; T = seg / max(seg[-1], 1e-6)
        span = seg[-1]
        deck = ya + (yb - ya) * T + min(1.4, 0.05 * span) * np.sin(np.pi * T)  # gentle hump: the bridges here are arched
        BRIDGES.append({'t': r['t'], 'w': r['w'], 'span': round(float(span), 1), 'p': [[round(float(x), 2), round(float(z), 2), round(float(y), 2)] for (x, z), y in zip(P[::2], deck[::2])] + [[round(float(P[-1][0]), 2), round(float(P[-1][1]), 2), round(float(deck[-1]), 2)]]})
        tree = cKDTree(P); d, idx = tree.query(np.c_[X.ravel(), Z.ravel()], distance_upper_bound=r['w'] / 2 + 4)
        d = d.reshape(X.shape); idx = idx.reshape(X.shape); m = np.isfinite(d)
        tt = np.zeros_like(h); tt[m] = T[idx[m]]; dk = np.zeros_like(h); dk[m] = deck[idx[m]]
        under = m & (tt > 0.08) & (tt < 0.92); h[under] = np.minimum(h[under], dk[under] - 1.2)
    # bus station: lot ~2.6 m below the Radetova parking strip (stairs on the west), ramping up to the grade of
    # Omladinska along its north side so the street itself stays untouched
    bs = CUSTOM['busStation']; st = bs['stairs']['top']
    lotY = H_at(*st) - bs['dropBelowStreet']; CUSTOM['busStation']['lotY'] = round(lotY, 2)
    inside = point_in_poly(X, Z, bs['lot'])
    street = next(r for r in data['roads'] if r.get('n') == bs['street'] and r['p'][0][0] < 200)
    SP = dens(street['p'], 1.0); SY = np.array([H_at(x, z) for x, z in SP])
    d, idx = cKDTree(SP).query(np.c_[X[inside], Z[inside]])
    r0, r1 = bs['ramp']; t = np.clip((r1 - d) / (r1 - r0), 0, 1); t = t * t * (3 - 2 * t)
    h[inside] = lotY + (np.minimum(SY[idx] - 0.25, lotY + 3) - lotY) * t
    # pool complex: flat paved deck, basins sunk 1.8 m
    pc = CUSTOM.get('pool')
    if pc:
        deckY = H_at(*np.mean(np.array(pc['deck']), axis=0)); CUSTOM['pool']['deckY'] = round(deckY, 2)
        h[point_in_poly(X, Z, pc['deck'])] = deckY
        for pl in data.get('pools', []): h[point_in_poly(X, Z, pl['p'])] = deckY - 1.8
        kc = pc['kids']; h[np.hypot(X - kc['c'][0], Z - kc['c'][1]) < kc['r']] = deckY - 0.9
    return h

town, th = grid(TX0, TX1, TZ0, TZ1, 4.0, town_edit)
FAR = 26000
far, fh = grid(-FAR, FAR, -FAR, FAR, 160.0)
print('H0', H0, 'town relief', th.min(), th.max(), 'far relief', fh.min(), fh.max())

json.dump({'h0': H0, 'bridges': BRIDGES, 'custom': CUSTOM, 'town': town, 'far': far, 'townTex': [TX0, TX1, TZ0, TZ1], 'farTex': [-FAR, FAR, -FAR, FAR]}, open(f'{ROOT}/public/terrain.json', 'w'))
