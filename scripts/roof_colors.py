# Roof colours from a hand-picked palette of local roofing (no imagery): deterministic per building id.
#   python3 scripts/roof_colors.py
# Writes roofs to data/trees_roofs.json (applied by scripts/bake.mjs) and to public/svrljig.json.
import json, os, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# (colour, weight): clay tiles in several ages, brown concrete tiles, grey slate/eternit, sheet metal
PITCHED = [('#a4472c', 22), ('#b5532f', 18), ('#8f3f2a', 14), ('#c0663d', 8), ('#7a3a28', 8), ('#6b4a3a', 8),
           ('#5c4033', 5), ('#7d7a75', 7), ('#6a6a68', 5), ('#8a8d8f', 3), ('#4f5a5f', 2)]
FLAT = [('#8e8b85', 30), ('#a09c94', 25), ('#76736e', 20), ('#5d5d5b', 10), ('#b3aea4', 10)]
OUTBUILDING = PITCHED + [('#9a9c9e', 12), ('#7f8b8f', 6)]   # more sheet metal on sheds and garages

def pick(pal, seed):
    r = random.Random(seed); cols, w = zip(*pal); return r.choices(cols, w)[0]

data = json.load(open(f'{ROOT}/public/svrljig.json'))
roofs = {}
for b in data['buildings']:
    if b.get('rlock'): continue
    pal = FLAT if b.get('rf') == 'flat' or b.get('k') in ('a', 'p') and b.get('rf') != 'gable' and b.get('rf') != 'hip' else \
          OUTBUILDING if b.get('k') == 'o' else PITCHED
    roofs[str(b['id'])] = b['r'] = pick(pal, b['id'])
json.dump(data, open(f'{ROOT}/public/svrljig.json', 'w'), separators=(',', ':'))
sp = f'{ROOT}/data/trees_roofs.json'
S = json.load(open(sp)); S['roofs'] = roofs; json.dump(S, open(sp, 'w'), separators=(',', ':'))
print('roofs', len(roofs))
