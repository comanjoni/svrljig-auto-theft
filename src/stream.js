// Static colliders are streamed in around the player. Rapier's step cost grows with the total number of
// colliders in the world (even disabled ones): the town has ~96k (fence pieces, trees, lamp posts, house hulls,
// parked cars) and the step took ~8 ms with nothing moving. Only colliders on fixed bodies within RADIUS of the
// player exist for real; the rest wait as descriptors and are created/removed a few hundred per frame.
// AI cars are kinematic and pedestrians have no bodies, so neither needs the statics far from the player.
const CELL = 50, RADIUS = 190, KEEP = 250;

export function streamStatics(world, RAPIER) {
  const create = world.createCollider.bind(world), remove = world.removeCollider.bind(world);
  const cells = new Map(), key = (i, j) => i * 100003 + j;
  let active = new Set(), lastCell = null;
  const addQ = [], remQ = [];
  world.createCollider = (desc, body) => {
    if (!body || !body.isFixed() || desc.shape.type === RAPIER.ShapeType.HeightField) return create(desc, body);
    const t = desc.translation, bt = body.translation();
    let x = t.x + bt.x, z = t.z + bt.z;
    const v = desc.shape.vertices; // convex hulls carry world-space vertices and no translation
    if (v && v.length >= 3 && !t.x && !t.z) { let sx = 0, sz = 0, n = v.length / 3; for (let i = 0; i < n; i++) { sx += v[i * 3]; sz += v[i * 3 + 2]; } x = sx / n + bt.x; z = sz / n + bt.z; }
    const h = { isHandle: true, desc, body, col: null, dead: false, k: key(Math.floor(x / CELL), Math.floor(z / CELL)) };
    if (!cells.has(h.k)) cells.set(h.k, []);
    cells.get(h.k).push(h);
    if (active.has(h.k)) addQ.push(h);
    return h;
  };
  world.removeCollider = (c, wake) => {
    if (c && c.isHandle) { c.dead = true; if (c.col) { remove(c.col, wake); c.col = null; } return; }
    return remove(c, wake);
  };
  return {
    stats: () => ({ handles: [...cells.values()].reduce((s, l) => s + l.length, 0), live: [...cells.values()].reduce((s, l) => s + l.filter(h => h.col).length, 0) }),
    update(px, pz, budget = 400) {
      const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL), ck = key(ci, cj);
      if (ck !== lastCell) {
        lastCell = ck;
        const want = new Set(), r = Math.ceil(KEEP / CELL);
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          const d = Math.hypot((i + 0.5) * CELL - px, (j + 0.5) * CELL - pz);
          const k = key(i, j);
          if (d < RADIUS || (active.has(k) && d < KEEP)) want.add(k);
        }
        for (const k of want) if (!active.has(k)) for (const h of cells.get(k) || []) addQ.push(h);
        for (const k of active) if (!want.has(k)) for (const h of cells.get(k) || []) remQ.push(h);
        active = want;
      }
      let n = 0;
      while (remQ.length && n < budget) { const h = remQ.pop(); if (h.col && !active.has(h.k)) { remove(h.col, false); h.col = null; n++; } }
      while (addQ.length && n < budget) {
        const h = addQ.pop(); if (h.col || h.dead || !active.has(h.k)) continue;
        try { h.col = create(h.desc, h.body); } catch (e) { h.dead = true; } n++;
      }
    },
  };
}
