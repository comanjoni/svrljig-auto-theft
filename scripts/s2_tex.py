# Ground textures from Sentinel-2 cloudless 2016 by EOX (CC BY 4.0):
#   uv run --with numpy --with pillow python scripts/s2_tex.py
# "Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)"
# Only the 2016 layer is CC BY 4.0; later years are CC BY-NC-SA, do not switch the layer.
# Tiles are cached in data/s2/ (not in git). Writes public/ground_town.jpg (1 px/m over terrain.json townTex)
# and public/sat_far.jpg (distant mountains over farTex).
import json, math, os, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(f'{ROOT}/public/svrljig.json'))
T = json.load(open(f'{ROOT}/public/terrain.json'))
LAT0, LON0 = data['origin']
R = 6378137.0
KX = math.cos(math.radians(LAT0)) * R * math.pi / 180
KZ = R * math.pi / 180
to_ll = lambda x, z: (LAT0 - z / KZ, LON0 + x / KX)
URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'
CACHE = f'{ROOT}/data/s2'; os.makedirs(CACHE, exist_ok=True)

def tile(z, x, y):
    p = f'{CACHE}/{z}_{x}_{y}.jpg'
    if not os.path.exists(p):
        for attempt in range(4):
            try:
                req = urllib.request.Request(URL.format(z=z, x=x, y=y), headers={'User-Agent': 'svrljig-auto-theft terrain bake'})
                open(p, 'wb').write(urllib.request.urlopen(req, timeout=30).read()); break
            except Exception:
                time.sleep(1 + attempt)
    return Image.open(p).convert('RGB')

def merc(lat, lon, z):
    n = 2 ** z
    return (lon + 180) / 360 * n * 256, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * 256

def mosaic(x0, x1, z0, z1, z, W, H):
    lat_a, lon_a = to_ll(x0, z0); lat_b, lon_b = to_ll(x1, z1)
    px0, py0 = merc(lat_a, lon_a, z); px1, py1 = merc(lat_b, lon_b, z)
    tx0, ty0, tx1, ty1 = int(px0 // 256), int(py0 // 256), int(px1 // 256), int(py1 // 256)
    jobs = [(z, tx, ty) for tx in range(tx0, tx1 + 1) for ty in range(ty0, ty1 + 1)]
    with ThreadPoolExecutor(4) as ex: tiles = list(ex.map(lambda j: tile(*j), jobs))
    big = Image.new('RGB', ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    for (_, tx, ty), im in zip(jobs, tiles): big.paste(im, ((tx - tx0) * 256, (ty - ty0) * 256))
    sx, sy = (px1 - px0) / W, (py1 - py0) / H
    return big.transform((W, H), Image.AFFINE, (sx, 0, px0 - tx0 * 256, 0, sy, py0 - ty0 * 256), resample=Image.BICUBIC)

tx0, tx1, tz0, tz1 = T['townTex']
town = mosaic(tx0, tx1, tz0, tz1, 15, int(tx1 - tx0), int(tz1 - tz0))
town = ImageEnhance.Color(ImageEnhance.Brightness(town).enhance(1.4)).enhance(1.05)
town.save(f'{ROOT}/public/ground_town.jpg', quality=82)
print('ground_town.jpg', town.size)

fx0, fx1, fz0, fz1 = T['farTex']
img = mosaic(fx0, fx1, fz0, fz1, 12, 2048, 2048)
img = ImageEnhance.Color(ImageEnhance.Brightness(img).enhance(1.4)).enhance(1.05)  # the 2016 mosaic is darker than summer imagery
img.save(f'{ROOT}/public/sat_far.jpg', quality=85)
print('sat_far.jpg', img.size)
