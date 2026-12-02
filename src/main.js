import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildWorld } from './world.js';
import { loadTerrain, buildFarTerrain } from './terrain.js';
import { PlayerCar, dressModel } from './car.js';
import { buildRoadGraph, Traffic } from './traffic.js';
import { Minimap } from './minimap.js';
import { People } from './people.js';
import { deckHeight, DECKS } from './custom.js';
import { loadCarModels } from './carmodels.js';
import { addParkedCars } from './parked.js';
import { streamStatics } from './stream.js';
import { createEditor, applyOverrides } from './editor.js';
import { t, lang, nextLang, onLangChange, setFemale } from './i18n.js';
import { showInAppNotice } from './inapp.js';
import { Police } from './police.js';
import { CHARACTERS, charById, buildFigure, loadPeople } from './characters.js';
import { Missions } from './missions.js';
import { Racer } from './race.js';
import { Impacts } from './impacts.js';
import { createRadio } from './radio.js';
import { createSfx } from './sfx.js';
import { CEMETERY } from './missions.js';
import { GOAL, START_GH, END_GH, dayName, loadSave, writeSave, clearSave, showMenu, selectCharacter, showIntro, showEnding, toast, tickToast } from './story.js';

const $ = id => document.getElementById(id);
const loadmsg = m => { $('loadmsg').textContent = m; };
let GAME; // internals for tests and debugging; exposed as window.__game only in dev or with ?debug

// swimmers in the pools and people sunbathing on the loungers
function poolSpots(P) {
  if (!P) return [];
  const out = []; let s = 7; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const b of P.basins) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let k = 0, n = b.depth > 1 ? 9 : 4; k < 200 && n > 0; k++) { const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0); if (P.inWater(x, z) === b) { out.push([x, z, R() * 6.28, P.y - 0.2 - 1.25, 'swim']); n--; } }
  }
  P.umbrellas.forEach(([x, z], i) => { if (i % 2 === 0) out.push([x + 1.2, z + 1.0, 0.35, P.y + 0.42, 'lie']); out.push([x - 1.2, z + 1.0, 0.35, P.y + 0.42, 'lie']); });
  return out;
}

async function main() {
  loadmsg(t('load.physics'));
  await RAPIER.init();
  loadmsg(t('load.map'));
  const data = await (await fetch(import.meta.env.BASE_URL + 'svrljig.json')).json();

  const nOv = applyOverrides(data); if (nOv) console.log('[svrljig] local house edits applied:', nOv);
  const MOBILE = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || /mobile=1/.test(location.search);
  // phones get the light preset unless ?q=high
  const LOW = new URLSearchParams(location.search).get('q') === 'low' || (MOBILE && new URLSearchParams(location.search).get('q') !== 'high');
  if (MOBILE) document.body.classList.add('mobile');
  showInAppNotice();
  // no zooming the page: iOS Safari ignores user-scalable=no, so block pinch (two fingers) and double-tap zoom here
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale !== undefined && e.scale !== 1)) e.preventDefault(); }, { passive: false });
  { let lastTap = 0; document.addEventListener('touchend', e => { const now = Date.now(); if (now - lastTap < 350 && !e.target.closest('a')) e.preventDefault(); lastTap = now; }, { passive: false }); }
  const renderer = new THREE.WebGLRenderer({ antialias: !LOW });
  renderer.setPixelRatio(MOBILE ? Math.min(devicePixelRatio, 2) * 0.5 : LOW ? 0.5 : Math.min(devicePixelRatio, 1));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !LOW; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(innerHeight > innerWidth ? 80 : 65, innerWidth / innerHeight, 0.5, 900);
  const farCam = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 30, 90000);
  addEventListener('resize', () => { camera.fov = farCam.fov = innerHeight > innerWidth ? 80 : 65; camera.aspect = farCam.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); farCam.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const STREAM = streamStatics(world, RAPIER); // static colliders exist only around the player (see stream.js)
  loadmsg(t('load.buildings'));
  await new Promise(r => setTimeout(r, 0));
  loadmsg(t('load.terrain'));
  const T = await loadTerrain(import.meta.env.BASE_URL);
  const H = T.heightAt;
  data.custom = T.meta.custom;
  const FAR = await buildFarTerrain(T, import.meta.env.BASE_URL);
  loadmsg(t('load.cars'));
  const MODELS = await loadCarModels(import.meta.env.BASE_URL);
  await loadPeople(import.meta.env.BASE_URL);
  const MKEYS = Object.keys(MODELS);
  let carModel = MODELS.yugo ? 'yugo' : MKEYS[0];
  loadmsg(t('load.buildings'));
  const W = await buildWorld(data, scene, RAPIER, world, T, import.meta.env.BASE_URL);
  W.parked = addParkedCars(data, scene, MODELS, H, RAPIER, world);
  // ground height for AI cars and pedestrians: bridge decks win over the river channel below them
  const HR = (x, z) => { const h = H(x, z), d = deckHeight(x, z); return d !== null && d > h ? d : h; };
  renderer.autoClear = false;

  // lighting / sky
  const hemi = new THREE.HemisphereLight('#bcd8ff', '#5a6b3a', 0.6); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff2dc', 2.2); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  scene.fog = new THREE.Fog('#a8c8e8', 150, 560);
  const skyDay = new THREE.Color('#8ec5f0'), skyDusk = new THREE.Color('#f29a6b'), skyNight = new THREE.Color('#0a1028');
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(100, 16, 8), new THREE.MeshBasicMaterial({ color: '#fff6d0', fog: false }));
  const moonDisc = new THREE.Mesh(new THREE.SphereGeometry(60, 16, 8), new THREE.MeshBasicMaterial({ color: '#dfe6ff', fog: false }));
  scene.add(sunDisc, moonDisc);
  const stars = (() => {
    const p = []; for (let i = 0; i < 1500; i++) { const v = new THREE.Vector3().randomDirection(); if (v.y < 0.05) v.y = -v.y + 0.05; v.multiplyScalar(6000); p.push(v.x, v.y, v.z); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff', size: 2, sizeAttenuation: false, fog: false, transparent: true }));
  })();
  scene.add(stars);

  // spawn on the main road nearest to the centre
  const graph = buildRoadGraph(data, 1900); // wide enough for the race start at the Četkara (~1.8 km out)
  let spawn = graph.list[0], spawnNext = null, bestD = 1e9;
  for (const n of graph.list) { const d = Math.hypot(n.x, n.z); if (d < bestD && n.adj.size) { const w = Math.max(...n.adj.values()); if (w >= 8 || d < 30) { bestD = d; spawn = n; } } }
  spawnNext = graph.nodes.get([...spawn.adj.keys()][0]);
  const yaw0 = Math.atan2(-(spawnNext.z - spawn.z), spawnNext.x - spawn.x);
  const sdx = spawnNext.x - spawn.x, sdz = spawnNext.z - spawn.z, sl = Math.hypot(sdx, sdz) || 1;
  const spx = spawn.x + sdx / sl * 6 - sdz / sl * 2.2, spz = spawn.z + sdz / sl * 6 + sdx / sl * 2.2;
  let car = new PlayerCar(RAPIER, world, scene, new THREE.Vector3(spx, H(spx, spz), spz), yaw0, MODELS[carModel]);
  for (const it of W.parked.items) if (it.alive && Math.hypot(it.x - spx, it.z - spz) < 7) W.parked.take(it); // keep the start clear
  STREAM.update(spx, spz, Infinity);
  // no car of your own: the game starts on foot (see putOnFoot); this one is a hidden placeholder
  car.takeHeadlight(); car.mesh.visible = false; car.body.setEnabled(false); car.hidden = true;

  const traffic = new Traffic(RAPIER, world, scene, graph, LOW ? 10 : 18, HR, Object.fromEntries(Object.entries(MODELS).filter(([, m]) => !m.noTraffic)));
  const people = new People(data, scene, HR, { max: LOW ? 60 : 110, yard: LOW ? 25 : 50, extra: poolSpots(W.pool), camera });
  traffic.setParked(W.parked.items);
  // wanted level + police (police.js): knocking people over raises the stars
  const police = new Police({ RAPIER, world, scene, graph, H: HR, model: MODELS.z101 || MODELS[MKEYS[0]], camera, traffic, wantedEl: $('wanted'), bustedEl: $('busted') });
  people.onHit(() => police.addHit());
  // cars the player has left behind somewhere (still physical, still drivable)
  const spare = [];
  // crashes with real masses (impacts.js): parked cars, traffic and lamp posts turn into dynamic bodies on contact
  const impacts = new Impacts({ RAPIER, world, scene, W, traffic, MODELS, HR, PlayerCar, police });
  // loose cars far from the player go back to where they came from; at most 12 at a time
  function tidySpare(px, pz, force = false) {
    for (let i = spare.length - 1; i >= 0; i--) {
      const s = spare[i]; if (s === car || s === stealCar) continue;
      const t0 = s.body.translation();
      if (Math.hypot(t0.x - px, t0.z - pz) > 260 || (force && spare.length > 12)) { spare.splice(i, 1); impacts.retire(s, px, pz); if (force && spare.length <= 12) break; }
    }
  }

  // pedestrian (player on foot)
  const walker = { mesh: null, fig: null, body: null, collider: null, vy: 0, yaw: 0, phase: 0, prev: new THREE.Vector3() };
  const setCharacter = id => {
    setFemale(charById(id).f);
    const vis = walker.mesh ? walker.mesh.visible : false;
    if (walker.mesh) scene.remove(walker.mesh);
    walker.fig = buildFigure(charById(id)); walker.mesh = walker.fig.mesh; walker.mesh.visible = vis; scene.add(walker.mesh);
  };
  setCharacter('martin');
  const cc = world.createCharacterController(0.05);
  cc.setUp({ x: 0, y: 1, z: 0 }); cc.enableAutostep(0.45, 0.25, true); cc.enableSnapToGround(0.4); cc.setMaxSlopeClimbAngle(0.9);
  walker.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
  walker.collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3), walker.body);
  walker.collider.setEnabled(false);

  // input
  const keys = {};
  const input = { fwd: false, back: false, left: false, right: false, handbrake: false, run: false };
  let inCar = true, timeScale = 1, camYaw = 0, camPitch = 0.25, showHelp = true;
  let playing = false; // false while the menus, the intro or the ending are on screen
  addEventListener('keydown', e => {
    if (!playing) return;
    keys[e.code] = true;
    if (offerOpen && (e.code === 'KeyY' || e.code === 'Enter' || e.code === 'KeyN' || e.code === 'Escape')) { answerOffer(e.code === 'KeyY' || e.code === 'Enter'); e.preventDefault(); return; }
    if (e.code === 'KeyN') radio.next();
    if (e.code === 'KeyP') goParty();
    if (e.code === 'KeyE' || e.code === 'KeyF') toggleCar();
    if (e.code === 'KeyR' && inCar) car.reset();
    if (e.code === 'KeyM') cycleMap();
    if (e.code === 'KeyT') { timeScale = timeScale === 1 ? 20 : 1; }
    if (e.code === 'KeyL') nextLang();
    if (e.code === 'KeyH') { showHelp = !showHelp; $('help').style.display = showHelp ? '' : 'none'; }
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  // Chrome returns a promise that rejects when the lock is refused (just left it, window not focused): not an error
  renderer.domElement.addEventListener('click', () => { try { renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch {} });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== renderer.domElement) return;
    camYaw -= e.movementX * 0.003; camPitch = Math.max(-0.2, Math.min(1.2, camPitch + e.movementY * 0.003));
  });

  // any car within reach of the walker: the one you came in, one you left earlier, a parked one, or one from the traffic
  function nearestCar() {
    const wt = walker.body.translation(), ct = car.body.translation();
    let pick = !car.hidden && Math.hypot(wt.x - ct.x, wt.z - ct.z) < 5 ? { d: Math.hypot(wt.x - ct.x, wt.z - ct.z), own: car } : null;
    for (const s of spare) { const t = s.body.translation(), d = Math.hypot(wt.x - t.x, wt.z - t.z); if (d < 5 && (!pick || d < pick.d)) pick = { d, own: s }; }
    const pk = W.parked.nearest(wt.x, wt.z, 5); if (pk && (!pick || pk.d < pick.d)) pick = { d: pk.d, parked: pk.item };
    for (const a of traffic.cars) { const d = Math.hypot(wt.x - a.x, wt.z - a.z); if (a.key && MODELS[a.key] && d < 5 && (!pick || d < pick.d)) pick = { d, ai: a }; }
    return pick;
  }
  let radioTip = false;
  function toggleCar() {
    const ct = car.body.translation();
    if (inCar) {
      if (Math.abs(car.speed()) > 4) { hint(t('hint.slowToExit')); return; }
      const f = car.forward(), left = new THREE.Vector3(f.z, 0, -f.x).normalize(); // -Z local
      const px = ct.x + left.x * 2.2, pz = ct.z + left.z * 2.2, p = { x: px, y: H(px, pz) + 1.2, z: pz };
      walker.collider.setEnabled(true);
      walker.body.setTranslation(p, true); walker.body.setNextKinematicTranslation(p);
      walker.yaw = Math.atan2(-f.z, f.x); walker.vy = 0; walker.mesh.visible = true; inCar = false; walker.prev.set(p.x, p.y, p.z);
      if (missions.active?.type === 'taxi') missions.fail('left', gh);
      camYaw = 0;
    } else {
      const pick = nearestCar();
      if (!pick) { hint(t('hint.noCar')); return; }
      if (pick.own && pick.own !== car) { spare.splice(spare.indexOf(pick.own), 1); if (car.hidden) car.destroy(); else spare.push(car); car = pick.own; }
      else if (pick.parked || pick.ai) {
        const src = pick.parked || pick.ai, key = src.key, x = src.x, z = src.z, yaw = pick.parked ? src.yaw : -src.heading;
        if (pick.parked) W.parked.take(src); else { impacts.forget(src); traffic.remove(src); } // a crashed AI car is still on impacts' list: drop it first
        if (car.hidden) car.destroy(); else spare.push(car);
        if (spare.length > 12) tidySpare(x, z, true);
        car = new PlayerCar(RAPIER, world, scene, new THREE.Vector3(x, HR(x, z), z), yaw, MODELS[key]);
        if (pick.parked) car.parkedItem = src; else car.trafficKey = key;
        carModel = key; hint(MODELS[key].name);
      }
      GAME.car = car;
      // stealing needs no popup: getting into the marked car starts the job
      if (car === stealCar && !missions.active && missions.available(stealCar.stealJob, gh)) missions.start(stealCar.stealJob, car, gh);
      walker.collider.setEnabled(false); walker.body.setTranslation({ x: 0, y: -50, z: 0 }, true);
      walker.mesh.visible = false; inCar = true; camYaw = 0; if (hintT <= 0) $('hint').textContent = '';
      if (!radioTip) { radioTip = true; setTimeout(() => { if (inCar) hint(t('radio.tip')); }, 2600); } // people did not find how to change the station
    }
    setMode();
  }
  const setMode = () => {
    $('mode').textContent = t(inCar ? 'mode.car' : 'mode.foot'); radio.setActive(inCar && playing);
    document.body.classList.toggle('oncar', inCar); if (inCar) document.body.classList.remove('nearcar');
    // touch buttons say what they do right now: get in / get out, gas / brake+reverse in the car, walk / back on foot
    const tb = k => document.querySelector(`#touch [data-k=${k}]`);
    tb('exit').textContent = t(inCar ? 'touch.exit' : 'touch.enter');
    tb('gas').textContent = t(inCar ? 'touch.gas' : 'touch.fwd');
    tb('brake').innerHTML = inCar ? `${t('touch.brake')}<small>${t('touch.rev')}</small>` : t('touch.back');
  };
  onLangChange(setMode);
  let hintT = 0; const hint = m => { $('hint').textContent = m; hintT = 2.5; };

  // ---------- touch controls (phones) ----------
  const touch = { gas: false, brake: false, left: false, right: false };
  if (MOBILE) {
    $('touch').classList.remove('hidden');
    for (const b of document.querySelectorAll('#touch button')) {
      const k = b.dataset.k;
      const on = e => { e.preventDefault(); b.classList.add('on');
        if (k in touch) touch[k] = true;
        else if (k === 'exit') toggleCar();
        else if (k === 'reset') { if (inCar) car.reset(); }
        else if (k === 'radio') radio.next();
        else if (k === 'map') cycleMap(true);
      };
      const off = e => { e.preventDefault(); b.classList.remove('on'); if (k in touch) touch[k] = false; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
      b.addEventListener('contextmenu', e => e.preventDefault());
    }
    const rot = $('rotate'), checkRot = () => rot.classList.toggle('hidden', innerWidth >= innerHeight || rot.dataset.dismissed === '1');
    // tap = play upright (pointerdown: a click can be swallowed by the double-tap-zoom guard)
    rot.addEventListener('pointerdown', e => { e.preventDefault(); rot.dataset.dismissed = '1'; checkRot(); });
    addEventListener('resize', checkRot); checkRot();
  }

  const minimap = new Minimap($('minimap'), data, W.bounds);
  // the house editor (K) is a tool for building the town, not part of the game: only in dev or with ?editor
  if (import.meta.env.DEV || /[?&]editor/.test(location.search)) {
    const editor = createEditor({ data, scene, camera, H, getFocus: () => (inCar ? car.mesh.position : walker.mesh.position) });
    addEventListener('keydown', e => { if (e.code === 'KeyK') editor.toggle(); });
  }

  // a small pool of real point lights that follows the nearest street lamps at night
  const lampLights = [];
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight('#ffcf80', 0, 28, 1.6); scene.add(l); lampLights.push(l); }
  function updateLampLights(p, nightK) {
    const near = W.lampPts.filter(l => !l.down).map(l => [l, (l[0] - p.x) ** 2 + (l[1] - p.z) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, lampLights.length);
    lampLights.forEach((L, i) => {
      const lp = near[i]; if (!lp) { L.intensity = 0; return; }
      const [x, z, a, y] = lp[0]; L.position.set(x + Math.cos(-a) * 0.6, y + 5.7, z - Math.sin(-a) * 0.6); L.intensity = nightK * 60;
    });
  }

  // day / night
  let gh = START_GH, hour = gh % 24; // game hours since Monday 00:00
  function updateSky(playerPos) {
    const a = ((hour - 6) / 24) * Math.PI * 2; // 6h sunrise, 12h zenith, 18h sunset
    const elev = Math.sin(a), sunDir = new THREE.Vector3(Math.cos(a) * 0.8, elev, 0.45).normalize();
    const day = THREE.MathUtils.smoothstep(elev, -0.12, 0.25), dusk = Math.max(0, 1 - Math.abs(elev) / 0.25) * (elev > -0.2 ? 1 : 0);
    const sky = skyNight.clone().lerp(skyDay, day).lerp(skyDusk, dusk * 0.55);
    FAR.scene.background = sky; scene.fog.color.copy(sky); FAR.scene.fog.color.copy(sky);
    FAR.sun.position.copy(sunDir).multiplyScalar(1000); FAR.sun.intensity = elev > -0.05 ? 1.6 * day : 0.15;
    FAR.hemi.intensity = 0.25 + 0.8 * day; FAR.sun.color.copy(sun.color);
    const lightDir = elev > -0.05 ? sunDir : sunDir.clone().negate(); // moon opposite the sun
    sun.position.copy(playerPos).addScaledVector(lightDir, 300); sun.target.position.copy(playerPos);
    sun.intensity = elev > -0.05 ? 2.4 * day : 0.25;
    sun.color.set(elev > -0.05 ? '#fff2dc' : '#9fb4ff').lerp(new THREE.Color('#ff9a5a'), dusk * 0.6);
    hemi.intensity = 0.12 + 0.55 * day;
    hemi.color.set('#bcd8ff').lerp(new THREE.Color('#3a4a80'), 1 - day);
    sunDisc.position.copy(camera.position).addScaledVector(sunDir, 5000); sunDisc.visible = elev > -0.1;
    moonDisc.position.copy(camera.position).addScaledVector(sunDir, -5000); moonDisc.visible = elev < 0.1;
    stars.position.copy(camera.position); stars.material.opacity = 1 - day;
    const nightK = 1 - THREE.MathUtils.smoothstep(elev, -0.15, 0.1);
    for (const m of W.windowMats) m.emissiveIntensity = nightK * 1.4;
    for (const m of W.lampMats) m.emissiveIntensity = nightK * 4;
    if (W.lampPoolMat) W.lampPoolMat.opacity = nightK * 0.55;
    renderer.toneMappingExposure = 0.9 + 0.4 * nightK;
    return nightK;
  }

  let VIEW_DIST = LOW ? 280 : 420;
  // quality: Q toggles; drops automatically when the first seconds run slowly
  let quality = LOW ? 0 : 1;
  scene.fog.near = VIEW_DIST * 0.7; scene.fog.far = VIEW_DIST * 3.0;
  function setQuality(qv) {
    quality = qv; VIEW_DIST = qv > 0 ? 420 : 280;
    // buildings and props haze out towards their cull distance, but only lightly: the ground and hills behind
    // them stay visible now, so a heavy fog made far houses look like pale ghosts
    scene.fog.near = VIEW_DIST * 0.7; scene.fog.far = VIEW_DIST * 3.0;
    renderer.shadowMap.enabled = qv > 0; sun.castShadow = qv > 0;
    renderer.setPixelRatio(qv > 0 ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 1) * 0.75);
    renderer.setSize(innerWidth, innerHeight);
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    hint(t(qv > 0 ? 'hint.qHigh' : 'hint.qLow'));
  }
  addEventListener('keydown', e => { if (e.code === 'KeyQ') { setQuality(quality ? 0 : 1); } });
  let perfFrames = 0, perfTime = 0;

  // big map (M cycles: minimap → zoomed minimap → whole town) and the job arrow
  let bigMap = false;
  function cycleMap(direct = false) {
    if (bigMap) { bigMap = false; document.body.classList.remove('bigmap'); $('bigmap').classList.add('hidden'); if (minimap.radius !== 260) minimap.toggleZoom(); return; }
    if (!direct && minimap.radius === 260) { minimap.toggleZoom(); return; }
    // on a phone the map fits between the steering and the pedal buttons
    bigMap = true; const cv = $('bigmap'), sz = Math.floor(MOBILE ? Math.max(220, Math.min(innerHeight - 16, innerWidth - 410)) : Math.min(innerWidth, innerHeight) * 0.92);
    cv.width = cv.height = sz; cv.classList.remove('hidden'); document.body.classList.add('bigmap');
  }
  $('bigmap').addEventListener('click', () => { if (bigMap) cycleMap(); });
  const _ad = new THREE.Vector3(), _ar = new THREE.Vector3(), _an = new THREE.Vector3(), _ac = new THREE.Vector3(), _az = new THREE.Vector3(), _am = new THREE.Matrix4();
  const jobArrow = (() => {
    const sh = new THREE.Shape(); // pointing +X, lying flat
    sh.moveTo(1.1, 0); sh.lineTo(0.1, 0.75); sh.lineTo(0.1, 0.3); sh.lineTo(-0.9, 0.3); sh.lineTo(-0.9, -0.3); sh.lineTo(0.1, -0.3); sh.lineTo(0.1, -0.75); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.36, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 }).translate(0, 0, -0.18).rotateX(-Math.PI / 2).scale(1.05, 0.8, 1.05);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#3ee06b', emissive: '#1d8a3a', emissiveIntensity: 0.9, roughness: 0.5, fog: false, depthTest: false, depthWrite: false, transparent: true, opacity: 0.55 }));
    const edge = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#0b3d17', side: THREE.BackSide, fog: false, depthTest: false, depthWrite: false, transparent: true, opacity: 0.45 }));
    edge.scale.setScalar(1.09); edge.renderOrder = 9; m.add(edge);
    m.scale.setScalar(0.7); m.renderOrder = 10; m.visible = false; scene.add(m); return m;
  })();

  // ---------- the game around the free roam: missions, money, the week, radio, the ending ----------
  const missions = new Missions({ data, graph, scene, H: HR, camera, carNames: Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, m.name])) });
  const radio = createRadio(import.meta.env.BASE_URL);
  // name the station only when it changes, not on every new song
  let lastStation = null;
  radio.onChange(st => { if (st.id === lastStation) return; lastStation = st.id; if (playing && inCar) hint(st.id === 'off' ? t('radio.off') : `📻 ${st.name}`); });
  let money = 0, charId = 'martin', saveT = 0, lastDay = -1, wasNight = null, told = false;
  const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const save = () => writeSave({ char: charId, gh, money, done: [...missions.done], races: missions.races });
  const drawMoney = () => {
    $('money').innerHTML = `${money} <small>din</small><i>${t('hud.goal', { goal: GOAL })}</i>`;
    $('money').classList.toggle('ok', money >= GOAL);
    $('party').classList.toggle('hidden', money < GOAL); $('party').textContent = t('hud.party');
  };
  const drawJob = () => {
    const j = missions.active, e = $('job');
    if (!j) { e.classList.add('hidden'); return; }
    e.classList.remove('hidden');
    const p = inCar ? car.body.translation() : walker.body.translation(), tg = missions.target(), km = d => (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m');
    const timer = isFinite(missions.left) ? `<span class="jtime ${missions.left < 15 ? 'low' : ''}">⏱ ${fmtTime(Math.max(0, missions.left))}</span>` : '';
    const dist = tg ? `<span class="jdist">${km(Math.hypot(tg.x - p.x, tg.z - p.z))}</span>` : `<span class="jtime low">🚨 ${t('heist.lose')}</span>`;
    const rival = j.type === 'race' && racer ? `<span class="jrival">${j.rival}: ${km(racer.remaining)}</span>` : '';
    e.innerHTML = `<div class="jt">${missions.title(j)}</div><div class="jm">${timer}${dist}${rival}<span class="jpay">${j.reward} din</span></div>`;
  };
  onLangChange(() => { drawMoney(); drawJob(); });
  missions.on('start', j => { toast(`<b>${missions.title(j)}</b><small>${j.type === 'delivery' ? t('job.from', { who: missions.who(j) }) + ' · ' : ''}⏱ ${fmtTime(j.time)}</small>`, 'job'); });
  missions.on('start', j => { if (j.type === 'steal') police.setStars(3); if (j.type === 'steal') setTimeout(() => toast(`<b>🚨 ${t('job.stealGo')}</b>`, 'bad', 3.5), 2600); });
  missions.on('success', j => { if (j.type === 'steal') { police.clear(); ditchStolen(); setTimeout(() => toast(t('job.stealDone'), 'info', 3), 2600); } });
  // the stolen car stays in the garage: you get out on foot and have to find yourself another car
  function ditchStolen() {
    const sc = stealCar; stealCar = null; if (!sc) return;
    if (sc === car && inCar) { toggleCar(); }
    const i = spare.indexOf(sc); if (i >= 0) spare.splice(i, 1);
    if (sc === car) { sc.mesh.visible = false; sc.body.setEnabled(false); sc.hidden = true; } else sc.destroy();
  }
  missions.on('fail', j => { if (j.type === 'steal' && stealCar && stealCar !== car) dropStealCar(); });
  missions.on('success', (j, pay) => { money += pay; drawMoney(); save(); toast(`<b>${t('job.done')}</b><span class="plus">+${pay} din</span>`, 'ok');
    if (money >= GOAL && !told) { told = true; setTimeout(() => toast(t('hud.enough', { goal: GOAL }), 'info', 5), 2800); } });
  // a vampire you were late for takes his fare out of your pocket, and some blood
  missions.on('fail', (j, why) => {
    if (!j.vampire || why !== 'time') return;
    const loss = Math.min(money, j.reward); money -= loss; drawMoney(); save();
    bloodSplat();
    setTimeout(() => toast(`<b>${t('vamp.bite')}</b>${loss ? `<small>−${loss} din</small>` : ''}`, 'bad', 3.5), 1200);
  });
  function bloodSplat() {
    let el = $('blood'); if (!el) { el = document.createElement('div'); el.id = 'blood'; document.body.appendChild(el); }
    el.innerHTML = ''; el.className = '';
    for (let i = 0; i < 16; i++) { // drops of different sizes, a few running down the screen
      const d = document.createElement('i'), s = i < 4 ? 9 + Math.random() * 9 : 2 + Math.random() * 6;
      d.style.cssText = `left:${Math.random() * 96}%;top:${Math.random() * 40}%;width:${s}vmin;height:${s}vmin;animation-delay:${Math.random() * 0.4}s`;
      if (i % 3 === 0) d.classList.add('run');
      el.appendChild(d);
    }
    void el.offsetWidth; el.className = 'on';
    clearTimeout(bloodSplat.t); bloodSplat.t = setTimeout(() => { el.className = ''; el.innerHTML = ''; }, 5200);
  }
  missions.on('fail', (j, why) => { if (j.vampire && why === 'time') return; toast(`<b>${t(why === 'time' ? 'job.late' : why === 'left' ? 'job.leftCar' : why === 'abandon' ? 'job.abandon' : why === 'raceLost' ? 'race.lost' : why === 'cargo' || why === 'other' ? 'job.lostCargo' : 'job.busted')}</b>`, 'bad'); });
  // on foot at a spot on the sidewalk; whatever car you were driving is gone
  function putOnFoot(x, z, yaw) {
    if (inCar && !car.hidden) { if (car === stealCar) stealCar = null; car.mesh.visible = false; car.body.setEnabled(false); car.hidden = true; }
    const p = { x, y: HR(x, z) + 1.2, z };
    walker.collider.setEnabled(true); walker.body.setTranslation(p, true); walker.body.setNextKinematicTranslation(p);
    walker.yaw = yaw; walkYaw = yaw; walker.vy = 0; walker.mesh.visible = true; walker.prev.set(p.x, p.y, p.z);
    inCar = false; camYaw = 0; first = true; STREAM.update(x, z, Infinity); setMode();
  }
  // start: the sidewalk in front of the green house (Dušana Trifunca 9); busted: in front of the police station
  const START = missions.sidewalkPoint(13.64, -0.56) || { x: spx, z: spz };
  const STATION = (() => { const b = data.buildings.find(b => b.sp?.units?.some(u => u.kind === 'police')); return b && missions.sidewalkPoint(b.o[0], b.o[1]); })() || START;
  police.onBusted(ev => {
    setTimeout(() => { if (playing) putOnFoot(STATION.x, STATION.z, STATION.yaw ?? yaw0); }, 1200);
    const fine = Math.min(money, 15 * Math.max(1, ev.stars)); money -= fine; drawMoney();
    if (missions.active) missions.fail('busted', gh);
    if (fine) setTimeout(() => toast(`<b>${t('hud.fine', { n: fine })}</b>`, 'bad'), 3500);
    save();
  });
  // the car of a theft job waits at the kerb while you are near
  let stealCar = null;
  function dropStealCar() { const i = spare.indexOf(stealCar); if (i >= 0) spare.splice(i, 1); if (stealCar !== car) stealCar.destroy(); stealCar = null; }
  function updateStealCar(p) {
    if (stealCar && stealCar !== car && !missions.active) {
      const t0 = stealCar.body.translation();
      if (Math.hypot(t0.x - p.x, t0.z - p.z) > 400 || !missions.available(stealCar.stealJob, gh)) dropStealCar();
    }
    if (stealCar || missions.active) return;
    const j = missions.jobs.find(j => j.type === 'steal' && missions.available(j, gh) && Math.hypot(j.from.x - p.x, j.from.z - p.z) < 220);
    if (!j || !MODELS[j.car]) return;
    for (const it of W.parked.items) if (it.alive && Math.hypot(it.x - j.from.x, it.z - j.from.z) < 7) W.parked.take(it);
    stealCar = new PlayerCar(RAPIER, world, scene, new THREE.Vector3(j.from.x, HR(j.from.x, j.from.z), j.from.z), j.from.yaw || 0, MODELS[j.car]);
    stealCar.stealJob = j; spare.push(stealCar);
  }
  // bank robbery: the robbery itself brings three stars
  missions.on('stage', (j, st) => {
    if (st === 'escape') { police.setStars(3); toast(`<b>🚨 ${t('heist.robbed')}</b>`, 'bad', 3.5); }
    if (st === 'return') toast(`<b>${t('heist.lost')}</b>`, 'ok', 3.5);
  });
  // street race: the rival waits in his car at the start while the race is open and you are near
  let racer = null, racerEnd = 0;
  // the rival is one of the crew (never the one you play), a new one for every race
  function pickRival(j) {
    const key = Math.floor(gh / 24) * 10 + missions.racesToday(gh); if (j.rivalKey === key && j.rival) { rivalTag.setName(j.rival); return; }
    const others = CHARACTERS.filter(c => c.id !== charId && c.name !== j.rival); j.rival = others[Math.floor(Math.random() * others.length)].name; j.rivalKey = key;
    rivalTag.setName(j.rival);
  }
  const dropRacer = () => { if (racer) { racer.dispose(); racer = null; } rivalTag.visible = false; };
  // arrow + name over the rival's car
  const rivalTag = (() => {
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: '#ff9500', fog: false, depthTest: false, transparent: true, opacity: 0.85 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4).rotateX(Math.PI), mat); cone.renderOrder = 11; g.add(cone);
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false, transparent: true })); label.scale.set(4, 1, 1); label.position.y = 1.3; label.renderOrder = 11; g.add(label);
    g.visible = false; scene.add(g);
    g.setName = name => { const c = cv.getContext('2d'); c.clearRect(0, 0, 256, 64); c.font = 'bold 40px "Trebuchet MS", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 7; c.strokeStyle = '#000'; c.strokeText(name, 128, 34); c.fillStyle = '#ffb347'; c.fillText(name, 128, 34); tex.needsUpdate = true; };
    return g;
  })();
  missions.on('start', j => { if (j.type !== 'race') return; money -= j.stake; drawMoney(); if (racer) racer.go(); toast(`<b>🏁 ${t('race.go')}</b><small>${t('race.stake', { n: j.stake })}</small>`, 'job', 3); });
  missions.on('success', j => { if (j.type === 'race') { racerEnd = 4; setTimeout(() => toast(`<b>🏆 ${t('race.won')}</b>`, 'ok', 3), 2600); } });
  missions.on('fail', j => { if (j.type === 'race') racerEnd = 4; });
  function updateRacer(p, dt) {
    const j = missions.jobs.find(j => j.type === 'race'); if (!j) return;
    const active = missions.active === j;
    if (!racer && racerEnd <= 0 && (active || missions.available(j, gh)) && Math.hypot(j.from.x - p.x, j.from.z - p.z) < 250 && MODELS.audi80) {
      racer = new Racer({ RAPIER, world, scene, model: MODELS.audi80, path: j.path, H: HR }); racerEnd = 0;
      pickRival(j);
    }
    if (!racer) return;
    if (active && !racer.going) racer.go();
    racer.update(dt);
    rivalTag.visible = true; rivalTag.position.copy(racer.mesh.position); rivalTag.position.y += 3.1 + Math.sin(performance.now() / 250) * 0.15;
    if (active && racer.done) missions.fail('raceLost', gh);
    if (racerEnd > 0 && (racerEnd -= dt) <= 0) dropRacer();
    else if (!active && racerEnd <= 0 && (!missions.available(j, gh) || Math.hypot(racer.x - p.x, racer.z - p.z) > 320)) dropRacer();
  }
  // a popup explains the job in the circle: take it or leave it
  let offerOpen = null;
  function offerText(j) {
    const km = d => (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m'), v = { to: missions.placeName(j.to), pay: j.reward, time: isFinite(j.time) ? fmtTime(j.time) : '', dist: km(j.dist) };
    if (j.type === 'delivery') return t('offer.delivery', { ...v, who: missions.who(j), cargo: lang === 'sr' ? j.cargo.sr : j.cargo.en.toLowerCase() });
    if (j.vampire) return t('offer.vampire', { ...v, who: missions.who(j) });
    if (j.type === 'taxi') return t('offer.taxi', { ...v, who: missions.who(j) });
    if (j.type === 'steal') return t('offer.steal', { ...v, car: missions.carNames[j.car] || '' });
    if (j.type === 'heist') return t('offer.heist', { ...v, who: lang === 'sr' ? j.boss : j.boss.replace('Kum', 'Godfather').replace('Gazda', 'Boss').replace('Ujka', 'Uncle') });
    if (j.type === 'race') return t(missions.racesLeft(gh) <= 0 ? 'offer.raceDone' : money < j.stake ? 'offer.raceBroke' : 'offer.race', { ...v, who: j.rival, stake: j.stake, money, left: missions.racesLeft(gh) });
    return '';
  }
  function showOffer(j) {
    if (j.type === 'race') pickRival(j);
    offerOpen = j; const broke = (j.stake && money < j.stake) || (j.type === 'race' && missions.racesLeft(gh) <= 0), e = $('offer');
    e.innerHTML = `<div class="ot">${missions.title(j)}</div><p>${offerText(j)}</p><div class="ob">${broke
      ? `<button data-a="no">${t('offer.ok')}</button>`
      : `<button data-a="yes" class="yes">${t('offer.yes')} <kbd>Y</kbd></button><button data-a="no">${t('offer.no')} <kbd>N</kbd></button>`}</div>`;
    e.classList.remove('hidden');
  }
  function hideOffer() { offerOpen = null; $('offer').classList.add('hidden'); }
  function answerOffer(yes) {
    const j = offerOpen; if (!j) return;
    hideOffer();
    if (yes && !(j.stake && money < j.stake) && !(j.type === 'race' && missions.racesLeft(gh) <= 0) && inCar) missions.accept(car, gh); else missions.decline();
  }
  $('offer').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) answerOffer(b.dataset.a === 'yes'); });
  missions.on('offer', showOffer); missions.on('offerGone', hideOffer);
  onLangChange(() => { if (offerOpen) showOffer(offerOpen); });

  function gameTick(dt) {
    const p = inCar ? car.body.translation() : walker.body.translation();
    updateStealCar(p);
    missions.hintOnFoot = false;
    missions.update({ px: p.x, pz: p.z, inCar, car, speed: inCar ? car.speed() : 0, gh, dt, money, stars: police.stars });
    updateRacer(p, dt);
    drawJob();
    tickToast(dt);
    const day = Math.floor(gh / 24), night = hour >= 20 || hour < 5;
    if (lastDay >= 0 && day !== lastDay) toast(`<b>${t(day === 5 ? 'hud.partySoon' : 'hud.day', { day: dayName(gh) })}</b>`, 'info', 3.5);
    else if (wasNight === false && night) toast(t('hud.night'), 'info', 3.5);
    lastDay = day; wasNight = night;
    if ((saveT += dt) > 5) { saveT = 0; save(); }
    if (gh >= END_GH) finish(money >= GOAL);
  }
  function goParty() { if (money >= GOAL) finish(true); }
  $('party').addEventListener('click', goParty);
  async function finish(won) {
    if (!playing) return;
    playing = false; radio.setActive(false); for (const k in keys) keys[k] = false; for (const k in touch) touch[k] = false;
    $('hud').classList.add('hidden'); clearSave(); setMode();
    await showEnding({ won, money, charId });
    location.reload();
  }
  // menus → character → SMS → play
  async function flow() {
    const sv = loadSave();
    const a = await showMenu(sv);
    if (a === 'about') { await showEnding({ about: true }); return flow(); }
    if (a === 'cont' && sv) { charId = sv.char; gh = Math.max(START_GH, sv.gh); money = sv.money || 0; for (const id of sv.done || []) missions.done.add(id); if (sv.races) missions.races = sv.races; }
    else { clearSave(); charId = await selectCharacter(); setFemale(charById(charId).f); gh = START_GH; money = 0; await showIntro(charId); }
    hour = gh % 24; told = money >= GOAL;
    setCharacter(charId); drawMoney(); save();
    putOnFoot(START.x, START.z, yaw0);
    $('hud').classList.remove('hidden'); playing = true; setMode(); timer.update(); acc = 0;
    if (a !== 'cont') setTimeout(() => { if (playing) toast(t('hud.autosave'), 'info', 5); }, 4000); // people did not know they can come back
  }

  // shader warm-up: compile every car and character material now instead of when it first comes into view
  // (each first sighting of a car model used to freeze the game for a moment)
  {
    const g = new THREE.Group();
    for (const m of Object.values(MODELS)) { g.add(dressModel(m, 0.83, false)); for (const t of [m.low, m.low2]) if (t) g.add(t.clone(true)); }
    for (const c of CHARACTERS) g.add(buildFigure(c).mesh);
    for (const m of Object.values(MODELS)) if (m.mid) g.add(m.mid.clone(true));
    g.traverse(o => { o.frustumCulled = false; });
    g.position.set(camera.position.x, camera.position.y - 50, camera.position.z); scene.add(g);
    const hidden = []; scene.traverse(o => { if (o.isInstancedMesh && !o.visible) { hidden.push(o); o.visible = true; } }); // parked-car instances wait hidden
    renderer.compile(scene, camera); renderer.compile(FAR.scene, farCam);
    for (const o of hidden) o.visible = false;
    scene.remove(g);
  }

  // main loop
  const timer = new THREE.Timer(); const STEP = 1 / 60; let acc = 0;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  let first = true, frames = 0, lastNightK = 0;
  const sfx = createSfx(); let sfxV = 0; const _fw = new THREE.Vector3();
  GAME = { STREAM, RAPIER, DECKS, H, HR, FAR, farCam, people, car, traffic, police, walker, get inCar() { return inCar; }, keys, setHour: h => { gh = Math.floor(gh / 24) * 24 + h; hour = h; }, setGH: v => { gh = v; hour = gh % 24; }, W, graph, world, renderer, scene, camera, missions };
  if (import.meta.env.DEV || /[?&]debug/.test(location.search)) window.__game = GAME; // console hooks for testing only
  GAME.missions = missions; GAME.radio = radio;
  Object.defineProperty(GAME, 'money', { get: () => money, set: v => { money = v; drawMoney(); } });
  GAME.finish = finish; GAME.jobArrow = jobArrow; GAME.spare = spare; GAME.impacts = impacts; GAME.MODELS = MODELS; Object.defineProperty(GAME, 'racer', { get: () => racer });

  let tidyT = 0;
  function step(dt, nightK) {
    input.fwd = keys.KeyW || keys.ArrowUp; input.back = keys.KeyS || keys.ArrowDown;
    input.left = keys.KeyA || keys.ArrowLeft; input.right = keys.KeyD || keys.ArrowRight;
    input.handbrake = keys.Space; input.run = keys.ShiftLeft || keys.ShiftRight;
    if (touch.gas) input.fwd = true; if (touch.brake) input.back = true;
    if (!inCar && (touch.left || touch.right)) { walkYaw += ((touch.left ? 1 : 0) - (touch.right ? 1 : 0)) * 2.2 * dt; }
    else { if (touch.left) input.left = true; if (touch.right) input.right = true; }
    car.update(dt, input, inCar);
    if (!inCar) {
      const yawC = walkerCamYaw();
      const fx = Math.cos(yawC), fz = -Math.sin(yawC); // camera forward in x/z
      let mx = 0, mz = 0;
      if (input.fwd) { mx += fx; mz += fz; } if (input.back) { mx -= fx; mz -= fz; }
      if (input.left) { mx += fz; mz -= fx; } if (input.right) { mx -= fz; mz += fx; }
      const ml = Math.hypot(mx, mz), sp = walker.swimming ? 1.6 : input.run ? 7 : 3.2;
      if (ml > 0) { mx /= ml; mz /= ml; walker.yaw = Math.atan2(-mz, mx); walker.phase += dt * sp * 2.2; }
      walker.vy -= 9.81 * dt;
      if (cc.computedGrounded?.() && keys.Space) walker.vy = 4.5;
      // swimming: float in the pools, Space climbs out over the edge
      const pw = W.pool && W.pool.inWater(walker.body.translation().x, walker.body.translation().z);
      if (pw) {
        const floatY = W.pool.y - 0.2 - 0.5, cy = walker.body.translation().y;
        if (cy < floatY + 0.1) { walker.vy = (floatY - cy) * 4; if (keys.Space) walker.vy = 6.2; walker.swimming = true; }
      } else walker.swimming = false;
      cc.computeColliderMovement(walker.collider, { x: mx * sp * dt, y: walker.vy * dt, z: mz * sp * dt });
      const mv = cc.computedMovement(), wt = walker.body.translation();
      walker.prev.set(wt.x, wt.y, wt.z);
      if (cc.computedGrounded() && walker.vy < 0) walker.vy = -0.5;
      walker.body.setNextKinematicTranslation({ x: wt.x + mv.x, y: wt.y + mv.y, z: wt.z + mv.z });
      walker.moving = ml > 0;
    }
    const ct = car.body.translation();
    const wt = walker.body.translation();
    for (const s of spare) s.update(dt, input, false);
    { const p = inCar ? car.body.translation() : walker.body.translation(); STREAM.update(p.x, p.z, 300); }
    const obstacles = [...traffic.cars, ...police.obstacles, { x: ct.x, z: ct.z }, ...spare.map(s => { const t = s.body.translation(); return { x: t.x, z: t.z }; })];
    if (!inCar) obstacles.push({ x: wt.x, z: wt.z });
    traffic.update(dt, obstacles, nightK, inCar ? ct : wt);
    police.update(dt, inCar ? ct : wt, inCar ? car.body : null);
    impacts.step(inCar ? [car, ...spare] : spare, c => { spare.push(c); if (spare.length > 12) { const p = car.body.translation(); tidySpare(p.x, p.z, true); } });
    if ((tidyT += dt) > 1) { tidyT = 0; const p = inCar ? car.body.translation() : walker.body.translation(); tidySpare(p.x, p.z); }
    world.step();
    { const p = inCar ? car.body.translation() : walker.body.translation(); impacts.updateKnocked(STEP, p.x, p.z); }
    // fell through the world? put the car back
    if (ct.y < H(ct.x, ct.z) - 5) car.reset();
  }
  GAME.renderNow = () => { farCam.position.copy(camera.position); farCam.quaternion.copy(camera.quaternion); renderer.clear(); renderer.render(FAR.scene, farCam); renderer.clearDepth(); renderer.render(scene, camera); };
  GAME.simulate = (n, nk = 0) => { for (let i = 0; i < n; i++) step(STEP, nk); };
  GAME.toggleCar = () => toggleCar(); GAME.snapCam = () => { first = true; }; GAME.cc = cc;
  // walker camera yaw: world yaw of camera direction
  let walkYaw = 0;
  const walkerCamYaw = () => walkYaw + camYaw;
  const camBall = new RAPIER.Ball(0.35); let camFree = 99; const terrainColliders = new Set();
  world.forEachCollider(c => { if (c.shapeType() === RAPIER.ShapeType.HeightField) terrainColliders.add(c); }); // hills don't push the camera in (it stays above the ground anyway)

  function frameBody() {
    timer.update(); const rawDt = timer.getDelta(), dt = Math.min(rawDt, 0.1);
    if (quality > 0 && frames > 60 && perfFrames < 180) { perfFrames++; perfTime += rawDt; if (perfFrames === 180 && perfTime / 180 > 1 / 40 && !navigator.webdriver) { setQuality(0); } }
    // daylight (6–22 h) runs slow, night fast: 1 game hour = 40 s by day, 10 s by night (~12 min per full day)
    const secPerHour = hour >= 6 && hour < 22 ? 40 : 10;
    if (playing) { gh += dt * timeScale / secPerHour; hour = gh % 24; }
    const prevNight = lastNightK;
    acc += dt; let n = 0;
    if (playing) while (acc >= STEP && n++ < 5) { step(STEP, prevNight); acc -= STEP; }
    if (n >= 5 || !playing) acc = 0;
    const alpha = acc / STEP;
    if (inCar) { car.takeHeadlight(); car.setFull(true); }
    for (const s of spare) if (s.full && s !== car) s.setFull(false);
    car.sync(prevNight, alpha);
    for (const s of spare) s.sync(prevNight, alpha);
    W.parked.update(camera.position.x, camera.position.z, VIEW_DIST * 0.45); // small and dense: drawn to ~190 m (high) / ~125 m (low)
    traffic.render(alpha, prevNight);
    police.render(alpha, prevNight, dt);
    if (W.rail) W.rail.update(dt);
    impacts.update(dt, camera.position.x, camera.position.z);
    people.update(dt, inCar ? car.mesh.position : walker.mesh.position, inCar ? car : null);
    // walker visual
    if (!inCar) {
      const t = walker.body.translation();
      walker.mesh.position.set(walker.prev.x + (t.x - walker.prev.x) * alpha, walker.prev.y + (t.y - walker.prev.y) * alpha - 0.85, walker.prev.z + (t.z - walker.prev.z) * alpha);
      walker.mesh.rotation.y = walker.yaw;
      walker.fig.anim(dt, walker.moving || walker.swimming ? (input.run && !walker.swimming ? 'run' : 'walk') : 'idle', walker.swimming ? 0.6 : 1);
    }
    // everything visual below uses the interpolated poses
    const ct = car.mesh.position;
    const focus = inCar ? ct.clone() : walker.mesh.position.clone().setY(walker.mesh.position.y + 0.85);
    const nightK = lastNightK = updateSky(focus);
    if ((frames & 7) === 0) updateLampLights(focus, nightK);
    // distance culling of town tiles (fog hides the cut); tile spheres are precomputed once
    if ((frames & 3) === 0) for (const m of W.chunkMeshes) {
      const bs = m.userData.bs || (m.userData.bs = (m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere));
      m.visible = !bs || camera.position.distanceTo(bs.center) - bs.radius < (m.userData.terrain ? 2600 : VIEW_DIST);
    }
    // camera
    let desired, look;
    if (inCar) {
      const f = new THREE.Vector3(1, 0, 0).applyQuaternion(car.mesh.quaternion); f.y = 0; f.normalize();
      const carYaw = Math.atan2(-f.z, f.x);
      walkYaw = carYaw;
      if (document.pointerLockElement !== renderer.domElement) camYaw *= Math.pow(0.1, dt); // drift back behind the car
      const yaw = carYaw + camYaw, dist = 9 + Math.min(Math.abs(car.speed()) * 0.08, 3);
      desired = new THREE.Vector3(ct.x - Math.cos(yaw) * dist * Math.cos(camPitch * 0.6), ct.y + 2.2 + camPitch * 6, ct.z + Math.sin(yaw) * dist * Math.cos(camPitch * 0.6));
      look = new THREE.Vector3(ct.x + f.x * 3, ct.y + 1.2, ct.z + f.z * 3);
    } else {
      const yaw = walkerCamYaw(), d = 5.5;
      desired = new THREE.Vector3(focus.x - Math.cos(yaw) * d, focus.y + 1.6 + camPitch * 4, focus.z + Math.sin(yaw) * d);
      look = new THREE.Vector3(focus.x, focus.y + 0.9, focus.z);
    }
    // keep the camera out of buildings: when a wall or roof comes between the player and the camera, the camera
    // glides in closer (fast enough never to show the inside of a wall, smooth enough not to jump) and eases back out
    // once the view is clear. A fat ray (a small ball) so it also clears corners.
    if (first) { camPos.copy(desired); camLook.copy(look); first = false; }
    camPos.lerp(desired, 1 - Math.pow(0.002, dt)); camLook.lerp(look, 1 - Math.pow(0.0005, dt));
    {
      const dir = camPos.clone().sub(camLook), len = dir.length(); dir.normalize();
      const hit = len > 0.5 && world.castShape({ x: camLook.x, y: camLook.y, z: camLook.z }, { x: 0, y: 0, z: 0, w: 1 }, { x: dir.x, y: dir.y, z: dir.z }, camBall, 0, len, true,
        undefined, undefined, undefined, inCar ? car.body : walker.body, c => c.parent() && c.parent().isFixed() && !terrainColliders.has(c));
      const free = hit ? Math.max(1.6, hit.time_of_impact ?? hit.toi ?? len) : len;
      camFree = free < camFree ? camFree + (free - camFree) * (1 - Math.pow(0.0005, dt)) : Math.min(free, camFree + 6 * dt); // in quickly, out slowly
      if (camFree < len - 0.01) camPos.copy(camLook).addScaledVector(dir, camFree);
    }
    camPos.y = Math.max(camPos.y, H(camPos.x, camPos.z) + 0.8);
    camera.position.copy(camPos); camera.lookAt(camLook);
    camera.updateMatrixWorld();
    // arrow pointing at the job's destination
    const aj = playing && missions.target();
    jobArrow.visible = !!aj;
    if (aj) {
      // pinned near the top of the screen: a fixed spot in front of the camera, above the centre of view
      camera.getWorldDirection(_ac); _az.set(0, 1, 0).applyQuaternion(camera.quaternion);
      // on a phone: right under the top edge (the job pill is off to the side), elsewhere a bit lower
      const up = (MOBILE ? 9 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.56 : innerHeight > innerWidth ? 3.8 : 2.6) + Math.sin(frames * 0.08) * 0.06;
      jobArrow.position.copy(camera.position).addScaledVector(_ac, 9).addScaledVector(_az, up);
      // a compass on the screen: the target's left/right maps to screen left/right, ahead/behind to up/down;
      // the flat face looks at the camera
      const ax = aj.x - focus.x, az = aj.z - focus.z, al = Math.hypot(ax, az) || 1;
      const fx = _ac.x, fz = _ac.z, fl = Math.hypot(fx, fz) || 1; // camera forward, flattened
      const ahead = (ax * fx + az * fz) / (al * fl), right = (ax * -fz + az * fx) / (al * fl);
      const camR = _ar.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const d = _ad.copy(camR).multiplyScalar(right).addScaledVector(_az, ahead).normalize();
      const n = _an.copy(_ac).negate();
      jobArrow.quaternion.setFromRotationMatrix(_am.makeBasis(d, n, _az.crossVectors(d, n)));
    }
    farCam.position.copy(camera.position); farCam.quaternion.copy(camera.quaternion);
    renderer.clear(); renderer.render(FAR.scene, farCam); renderer.clearDepth(); renderer.render(scene, camera);

    // HUD
    const hh = Math.floor(hour), mm = Math.floor((hour % 1) * 60);
    $('clock').textContent = `${dayName(gh)} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${timeScale > 1 ? ' ⏩' : ''}`;
    if (playing) gameTick(dt);
    $('kmh').textContent = inCar ? Math.round(Math.abs(car.speed()) * 3.6) : 0;
    $('speed').classList.toggle('hidden', !inCar); // no speedometer on foot
    // sound: engine, tyres, the town, footsteps; a sudden drop in speed is a crash
    {
      const v = inCar ? car.speed() : 0, lv = inCar ? car.body.linvel() : null;
      let slip = 0; if (lv) { const f = car.forward(); _fw.set(f.x, 0, f.z).normalize(); slip = Math.abs(lv.x * -_fw.z + lv.z * _fw.x) + (input.handbrake && Math.abs(v) > 6 ? 4 : 0); }
      if (inCar && playing && Math.abs(sfxV) - Math.abs(v) > 3.5) sfx.crash((Math.abs(sfxV) - Math.abs(v)) / 12);
      sfxV = v;
      const pp = inCar ? ct : walker.body.translation();
      sfx.update(dt, { playing, inCar, kmh: v * 3.6, throttle: inCar && (input.fwd || input.back), heavy: (car.mass || 0) > 1600, radioOn: radio.index !== 0,
        walking: !inCar && walker.moving, running: input.run, swimming: walker.swimming, night: lastNightK, cemetery: Math.hypot(pp.x - CEMETERY[0], pp.z - CEMETERY[1]), slip });
    }
    // phone, on foot: only the map button; ENTER shows up next to a car
    if (MOBILE && (frames & 7) === 0) document.body.classList.toggle('nearcar', !inCar && !!nearestCar());
    if (hintT > 0) { hintT -= dt; if (hintT <= 0) $('hint').textContent = ''; }
    else if (!inCar) { const wt = walker.body.translation(); $('hint').textContent = missions.hintOnFoot ? t('job.needCar') : missions.hintMoney ? t('race.needMoney', { n: missions.hintMoney }) : stealCar && stealCar !== car && !missions.active && stealCar.body.translation && Math.hypot(wt.x - stealCar.body.translation().x, wt.z - stealCar.body.translation().z) < 6 ? t('job.stealHere') : !car.hidden && Math.hypot(wt.x - ct.x, wt.z - ct.z) < 5 ? t('hint.enter') : ''; }
    const heading = inCar ? walkYaw : walker.yaw;
    minimap.draw(focus.x, focus.z, heading, traffic.cars, inCar || car.hidden ? null : { x: ct.x, z: ct.z }, police.minimapDots(), playing ? missions.minimapDots(gh, focus.x, focus.z) : null);
    if (bigMap) minimap.drawFull($('bigmap'), focus.x, focus.z, heading, playing ? missions.minimapDots(gh, focus.x, focus.z) : null);
    // arrow over the player pointing at the job's destination
    if (++frames === 3) { $('loading').remove(); console.log(`[svrljig] ready: ${W.buildingCount} buildings, ${W.treeCount} trees, ${traffic.cars.length} AI cars`); flow(); }
  }
  // an error in one frame must not stop the game: log it (once per message) and keep going
  const seenErr = new Set();
  function frame() {
    try { frameBody(); } catch (e) { const k = String(e && e.message); if (!seenErr.has(k)) { seenErr.add(k); console.error('[svrljig] frame error', e); } }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch(e => { console.error(e, e.stack); loadmsg(t('load.error', { msg: e.message })); });
