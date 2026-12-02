# Trees placed by vegetation in Sentinel-2 cloudless 2016 (EOX, CC BY 4.0), run after scripts/s2_tex.py:
#   uv run --with numpy --with pillow --with scipy python scripts/s2_trees.py
# 10 m imagery cannot see single crowns, so density follows greenness and positions inside green areas are random.
# Kept off buildings, roads and water (OSM). Writes sattrees/satBox to data/trees_roofs.json and public/svrljig.json.
import json, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(f'{ROOT}/public/svrljig.json'))
T = json.load(open(f'{ROOT}/public/terrain.json'))
TX0, TX1, TZ0, TZ1 = T['townTex']
img = np.asarray(Image.open(f'{ROOT}/public/ground_town.jpg').convert('RGB')).astype(np.float32)
H, W = img.shape[:2]
rng = np.random.default_rng(11)
px = lambda x, z: (x - TX0, z - TZ0)

xs = [p[0] for b in data['buildings'] for p in b['p']]; zs = [p[1] for b in data['buildings'] for p in b['p']]
BOX = [min(xs) - 20, max(xs) + 20, min(zs) - 20, max(zs) + 20]

# greenness: excess green, darker pixels (canopy) count more than bright grass
r, g, b = img[..., 0], img[..., 1], img[..., 2]
exg = 2 * g - r - b; lum = (r + g + b) / 3
veg = np.clip((exg - 12) / 30, 0, 1) * np.clip((150 - lum) / 50, 0.3, 1)
veg = ndimage.gaussian_filter(veg, 3)

# keep-out: buildings (+2 m), roads (half width + 3 m for sidewalk/verge), water
m = Image.new('L', (W, H), 0); d = ImageDraw.Draw(m)
for bd in data['buildings']: d.polygon([px(*p) for p in bd['p']], fill=1)
for rd in data['roads']:
    if len(rd['p']) > 1: d.line([px(*p) for p in rd['p']], fill=1, width=int(rd.get('w', 5) + 6))
for w in data['water']:
    if len(w['p']) > 1: d.line([px(*p) for p in w['p']], fill=1, width=int(w.get('w', 3) + 2))
block = ndimage.binary_dilation(np.asarray(m) > 0, iterations=2)
# yards and verges in town: 10 m pixels there are mostly roof and pavement, so give them a floor of greenness
bm = Image.new('L', (W, H), 0); db = ImageDraw.Draw(bm)
for bd in data['buildings']: db.polygon([px(*p) for p in bd['p']], fill=1)
intown = ndimage.distance_transform_edt(np.asarray(bm) == 0) < 40
veg = np.where(intown, np.maximum(veg, 1.0), veg)

# jittered grid, 5 m cells: one candidate per cell, kept with probability ~ greenness
CELL, PMAX = 5.0, 0.13
trees = []
for z in np.arange(BOX[2], BOX[3], CELL):
    for x in np.arange(BOX[0], BOX[1], CELL):
        tx, tz = x + rng.uniform(0, CELL), z + rng.uniform(0, CELL)
        i, j = int(tz - TZ0), int(tx - TX0)
        if not (0 <= i < H and 0 <= j < W) or block[i, j]: continue
        if rng.random() < veg[i, j] * PMAX:
            trees.append([round(float(tx), 1), round(float(tz), 1), round(float(rng.uniform(2.5, 4.5 + 2.5 * veg[i, j])), 1)])

for path in (f'{ROOT}/data/trees_roofs.json', f'{ROOT}/public/svrljig.json'):
    D = json.load(open(path)) if os.path.exists(path) else {}
    D['sattrees'] = trees; D['satBox'] = BOX
    json.dump(D, open(path, 'w'), separators=(',', ':'))
print('trees', len(trees))
