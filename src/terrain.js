// Real terrain from the baked Copernicus GLO-30 DEM (public/terrain.json):
// a detailed town heightfield (render mesh + Rapier heightfield, same triangulation) textured with
// satellite imagery, and a coarse 52 x 52 km mountain mesh rendered in a separate far pass.
import * as THREE from 'three';

// Relief scale. The DEM is true to scale, but from street level (narrow view, haze, a 160 m far mesh that
// shaves the peaks) the hills read flatter than they look in person. The town itself stays true; from 800 m out
// the relief is raised gradually: x1.35 at the edge of the town grid, x1.75 for the mountains beyond 4 km.
export function reliefScale(x, z) {
  const r = Math.hypot(x, z), ss = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
  return 1 + 0.35 * ss(800, 1700, r) + 0.4 * ss(1700, 4000, r);
}
function decode(g) {
  const bin = atob(g.h), n = bin.length / 2, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v & 0x8000) v -= 0x10000;
    const x = g.x0 + (i % g.nx) * g.step, z = g.z0 + Math.floor(i / g.nx) * g.step;
    out[i] = v / 10 * reliefScale(x, z);
  }
  return { ...g, H: out }; // H[r * nx + c], r along z, c along x
}
// terrain keeps its own, much longer haze than buildings and props: with the props' 150-560 m fog the ground
// turned sky-coloured a few hundred metres out and hid the hills (and the mountains behind them)
export function terrainFog(sh, near = 150, far = 7000) { // aerial haze: 1 - e^(-(d - near) / far)
  sh.uniforms.tFogRange = { value: new THREE.Vector2(near, far) };
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 tFogRange;')
    .replace('#include <fog_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, (1.0 - exp(-max(vFogDepth - tFogRange.x, 0.0) / tFogRange.y)) * 0.85);\n#endif');
}

// triangle-exact sampling, matching Rapier's heightfield split (diagonal from (c+1,r) to (c,r+1))
function sampler(g) {
  const { x0, z0, step, nx, nz, H } = g;
  return (x, z) => {
    let fc = (x - x0) / step, fr = (z - z0) / step;
    fc = Math.min(Math.max(fc, 0), nx - 1.0001); fr = Math.min(Math.max(fr, 0), nz - 1.0001);
    const c = Math.floor(fc), r = Math.floor(fr), u = fc - c, v = fr - r;
    const h00 = H[r * nx + c], h10 = H[r * nx + c + 1], h01 = H[(r + 1) * nx + c], h11 = H[(r + 1) * nx + c + 1];
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  };
}

export async function loadTerrain(base) {
  const t = await (await fetch(base + 'terrain.json')).json();
  const town = decode(t.town), far = decode(t.far);
  const hTown = sampler(town), hFar = sampler(far);
  const inTown = (x, z) => x >= town.x0 && z >= town.z0 && x <= town.x0 + (town.nx - 1) * town.step && z <= town.z0 + (town.nz - 1) * town.step;
  const heightAt = (x, z) => (inTown(x, z) ? hTown(x, z) : hFar(x, z));
  return { meta: t, town, far, heightAt };
}

const loadTex = url => new Promise((res, rej) => new THREE.TextureLoader().load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));

// ground: split into tiles (for culling); uses the shared satellite texture with a fine grass/soil detail on top
export async function buildTownTerrain(T, scene, RAPIER, world, base, chunkMeshes, CHUNK) {
  const { town } = T, { x0, z0, step, nx, nz, H } = town;
  const [tx0, tx1, tz0, tz1] = T.meta.townTex;
  const sat = await loadTex(base + 'ground_town.jpg');
  sat.wrapS = sat.wrapT = THREE.ClampToEdgeWrapping;
  // fine detail so the 1 m/px imagery does not look smeared from street level
  const det = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const l = 90 + Math.random() * 90; g.fillStyle = `rgba(${l},${l},${l},0.35)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 3); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
  const mat = new THREE.MeshStandardMaterial({ map: sat, roughness: 1 });
  mat.onBeforeCompile = sh => {
    terrainFog(sh);
    sh.uniforms.detailMap = { value: det };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nvarying vec2 vWorldXZ;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.55 + 0.9 * texture2D(detailMap, vWorldXZ * 0.35).r;');
  };
  const C = Math.max(1, Math.round(CHUNK / step));
  for (let cr = 0; cr < nz - 1; cr += C) for (let cc = 0; cc < nx - 1; cc += C) {
    const r1 = Math.min(nz - 1, cr + C), c1 = Math.min(nx - 1, cc + C), w = c1 - cc + 1, h = r1 - cr + 1;
    const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2), idx = [];
    for (let r = cr; r <= r1; r++) for (let c = cc; c <= c1; c++) {
      const i = (r - cr) * w + (c - cc), x = x0 + c * step, z = z0 + r * step;
      pos.set([x, H[r * nx + c], z], i * 3);
      uv.set([(x - tx0) / (tx1 - tx0), 1 - (z - tz0) / (tz1 - tz0)], i * 2);
    }
    for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1; // a=(c,r) b=(c+1,r) d=(c,r+1) e=(c+1,r+1)
      idx.push(a, d, b, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    // coarse level (every 4th vertex) for tiles far from the camera: same vertex buffers, sparser index
    const S = 4, idx2 = [];
    for (let r = 0; r < h - 1; r += S) for (let c = 0; c < w - 1; c += S) {
      const r2 = Math.min(h - 1, r + S), c2 = Math.min(w - 1, c + S);
      const a = r * w + c, b = r * w + c2, d = r2 * w + c, e = r2 * w + c2; idx2.push(a, d, b, b, d, e);
    }
    const g2 = new THREE.BufferGeometry();
    for (const k of ['position', 'uv', 'normal']) g2.setAttribute(k, g.getAttribute(k));
    g2.setIndex(idx2); g2.boundingSphere = g.boundingSphere;
    // THREE.LOD picks its level by the distance to its own position: put it at the tile centre (children
    // offset back) — at the origin every tile beyond 160 m from the start was drawn coarse
    const lod = new THREE.LOD(), cen = g.boundingSphere.center;
    const m1 = new THREE.Mesh(g, mat), m2 = new THREE.Mesh(g2, mat); m1.receiveShadow = m2.receiveShadow = true;
    lod.position.copy(cen); m1.position.copy(cen).negate(); m2.position.copy(cen).negate();
    lod.addLevel(m1, 0); lod.addLevel(m2, 160);
    lod.userData.terrain = true; lod.userData.bs = g.boundingSphere; scene.add(lod); chunkMeshes.push(lod);
  }
  // physics: one heightfield with the same grid and diagonal
  const heights = new Float32Array(nx * nz);
  for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) heights[c * nz + r] = H[r * nx + c];
  const sx = (nx - 1) * step, sz = (nz - 1) * step;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x0 + sx / 2, 0, z0 + sz / 2));
  world.createCollider(RAPIER.ColliderDesc.heightfield(nz - 1, nx - 1, heights, { x: sx, y: 1, z: sz }).setFriction(1.0), body);
  return { material: mat };
}

// distant mountains: separate scene/camera so the town keeps a short, precise depth range
export async function buildFarTerrain(T, base) {
  const { far } = T, { x0, z0, step, nx, nz, H } = far;
  const [fx0, fx1, fz0, fz1] = T.meta.farTex;
  const tex = await loadTex(base + 'sat_far.jpg');
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), idx = [];
  for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) {
    const i = r * nx + c, x = x0 + c * step, z = z0 + r * step;
    pos.set([x, H[i] - 2.5, z], i * 3); uv.set([(x - fx0) / (fx1 - fx0), 1 - (z - fz0) / (fz1 - fz0)], i * 2);
  }
  for (let r = 0; r < nz - 1; r++) for (let c = 0; c < nx - 1; c++) { const a = r * nx + c, b = a + 1, d = a + nx, e = d + 1; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  mat.onBeforeCompile = sh => terrainFog(sh);
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(g, mat); scene.add(mesh);
  const hemi = new THREE.HemisphereLight('#ffffff', '#555555', 1.0), sun = new THREE.DirectionalLight('#ffffff', 1.0);
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog('#a8c8e8', 500, 30000);
  return { scene, mesh, hemi, sun, material: mat };
}
