// The story around the free roam: title menu, character select, the Monday SMS, the week clock, saving,
// and the ending (result, the story of how this game came to be, credits).
import * as THREE from 'three';
import { t, lang, onLangChange } from './i18n.js';
import { CHARACTERS, charById, buildFigure } from './characters.js';
import { STATIONS } from './radio.js';

export const GOAL = 1000;          // dinars needed for the weekend
export const START_GH = 9;         // Monday 09:00 (game hours since Monday 00:00)
export const END_GH = 5 * 24 + 22; // Saturday 22:00: the party starts
const SAVE_KEY = 'svrljig-save-v1';

export const dayName = gh => t('day.' + Math.floor(gh / 24) % 7);
export function loadSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.char ? s : null; } catch { return null; } }
export function writeSave(s) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch {} }
export function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch {} }

const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// full-screen overlay that re-renders itself when the language changes
function overlay(id, render) {
  const o = el(`<div id="${id}" class="overlay"></div>`); document.body.appendChild(o);
  const draw = () => { o.innerHTML = render(); o.dispatchEvent(new Event('drawn')); };
  draw(); const off = onLangChange(draw);
  return { o, draw, close: () => { off?.(); o.remove(); } };
}
// one button press, also from the keyboard (Enter)
function onEnter(fn) { const h = e => { if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); fn(); } }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); }

// ---------- title menu ----------
export function showMenu(save) {
  return new Promise(res => {
    let sure = false;
    const ov = overlay('menu', () => `
      <div class="mtitle">SVRLJIG <span>AUTO THEFT</span></div>
      <div class="msub">${t('menu.tag')}</div>
      <div class="mbtns">
        ${save ? `<div class="msaved">💾 ${t('menu.saved')}</div><button class="big cont" data-a="cont">▶ ${t('menu.continue')}<small>${esc(charById(save.char).name)} · ${dayName(save.gh)} ${String(Math.floor(save.gh % 24)).padStart(2, '0')}h · ${save.money} / ${GOAL} din</small><span class="mprog"><i style="width:${Math.min(100, Math.round(save.money / GOAL * 100))}%"></i></span></button>` : ''}
        <button class="big ${save ? 'sec small' : ''}" data-a="new">${t(sure ? 'menu.newSure' : 'menu.new')}</button>
      </div>
      <button class="about" data-a="about">${t('menu.about')}</button>
      <a class="powered" href="https://agentchatham.com" target="_blank" rel="noopener">${t('builtWith')}</a>
      <a class="powered sink" href="https://sink.fm" target="_blank" rel="noopener">${t('sink')}</a>
      <a class="contact" href="mailto:svrljigautotheft@gmail.com?subject=Svrljig%20Auto%20Theft">✉ ${t('contact')}: svrljigautotheft@gmail.com</a>
      ${document.body.classList.contains('mobile') ? `<div class="pcnote">${t('menu.pc')}</div>` : ''}
      <div class="langsw"><button data-lang="en">EN</button><button data-lang="sr">SR</button></div>`);
    let offE;
    const go = a => { if (a === 'new' && save && !sure) { sure = true; ov.draw(); return; } offE(); ov.close(); res(a); };
    ov.o.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) go(b.dataset.a); });
    offE = onEnter(() => go(save ? 'cont' : 'new'));
    const mark = () => ov.o.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
    mark(); ov.o.addEventListener('drawn', mark);
  });
}

// ---------- character select with a rotating 3D preview ----------
export function selectCharacter() {
  return new Promise(res => {
    let cur = 0;
    const ov = overlay('select', () => `
      <div class="shead">${t('sel.title')}</div>
      <div class="sbody">
        <div class="sgrid">${CHARACTERS.map((c, i) => `<button class="scard ${i === cur ? 'on' : ''}" data-i="${i}"><b>${c.name}</b></button>`).join('')}</div>
        <div class="sprev"><canvas width="320" height="400"></canvas>
          <div class="sinfo"><div class="sname">${CHARACTERS[cur].name}</div></div>
          <button class="big" data-a="pick">${t('sel.pick', { name: CHARACTERS[cur].name })}</button>
        </div>
      </div>`);
    // preview renderer (own small WebGL context, disposed after the choice)
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#dfe8ff', '#4a3a2a', 1.4));
    const dl = new THREE.DirectionalLight('#fff4e0', 2.2); dl.position.set(3, 4, 4); scene.add(dl);
    const cam = new THREE.PerspectiveCamera(30, 320 / 400, 0.1, 50);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a2d33' })); scene.add(floor);
    let renderer = null, fig = null, raf = 0, yaw = 0.6;
    const setFig = () => {
      if (fig) scene.remove(fig.mesh);
      fig = buildFigure(CHARACTERS[cur]); scene.add(fig.mesh);
      const h = CHARACTERS[cur].height; cam.position.set(0, h * 0.6, h * 2.1 + 0.9); cam.lookAt(0, h * 0.52, 0);
    };
    const bind = () => {
      const cv = ov.o.querySelector('canvas');
      if (renderer) renderer.dispose();
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(320, 400, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
    };
    let last = performance.now();
    const loop = () => { const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; yaw += 0.6 * dt; if (fig) { fig.mesh.rotation.y = yaw; fig.anim(dt, 'idle'); } renderer?.render(scene, cam); raf = requestAnimationFrame(loop); };
    ov.o.addEventListener('drawn', () => { bind(); });
    bind(); setFig(); loop();
    const choose = i => { cur = (i + CHARACTERS.length) % CHARACTERS.length; ov.draw(); setFig(); };
    const done = () => { cancelAnimationFrame(raf); offE(); removeEventListener('keydown', keys); renderer.dispose(); ov.close(); res(CHARACTERS[cur].id); };
    ov.o.addEventListener('click', e => {
      const c = e.target.closest('[data-i]'); if (c) { if (+c.dataset.i === cur && matchMedia('(pointer: coarse)').matches) return; choose(+c.dataset.i); return; }
      if (e.target.closest('[data-a="pick"]')) done();
    });
    const keys = e => { if (e.code === 'ArrowRight' || e.code === 'ArrowDown' || e.code === 'KeyD') choose(cur + 1); if (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || e.code === 'KeyA') choose(cur - 1); };
    addEventListener('keydown', keys);
    const offE = onEnter(done);
  });
}

// ---------- Monday morning: the SMS ----------
export function showIntro(charId) {
  const friends = CHARACTERS.filter(c => c.id !== charId), from = friends.find(c => c.id === 'martin') || friends[0];
  return new Promise(res => {
    let step = 0;
    const ov = overlay('intro', () => step === 0 ? `
      <div class="phone"><div class="pbar">${dayName(START_GH)} 09:00 <span>📶 🔋</span></div>
        <div class="pfrom">${t('intro.from', { name: from.name })}</div>
        <div class="bubble">${t('intro.sms')}</div>
        <button class="big" data-a="next">${t('intro.read')}</button></div>` : `
      <div class="wallet"><div class="wtitle">${t('intro.wallet')}</div><div class="wsum">0 din</div>
        <p>${t('intro.goal', { goal: GOAL })}</p><p class="small">${t('intro.how')}</p>
        <button class="big" data-a="next">${t('intro.go')}</button></div>`);
    const next = () => { if (step === 0) { step = 1; ov.draw(); } else { offE(); ov.close(); res(); } };
    ov.o.addEventListener('click', e => { if (e.target.closest('[data-a]')) next(); });
    const offE = onEnter(next);
  });
}

// ---------- the end: result, the story, credits ----------
// about: opened from the menu, skips the result card and ends with "back to menu"
export function showEnding({ won, money, charId, about = false }) {
  const ch = about ? null : charById(charId);
  const music = STATIONS.flatMap(s => s.tracks.map(tr => `<li>“${esc(tr.title)}” — ${esc(tr.artist)} <small>(${esc(tr.license)}, ${esc(s.name)})</small></li>`)).join('');
  return new Promise(res => {
    let step = about ? 1 : 0;
    const ov = overlay('ending', () => {
      if (step === 0) return `<div class="ecard ${won ? 'win' : 'lose'}">
        <div class="ebig">${t(won ? 'end.win' : 'end.lose')}</div>
        <p>${t(won ? 'end.winText' : 'end.loseText', { name: ch.name, money, goal: GOAL })}</p>
        <button class="big" data-a="next">${t('end.next')}</button></div>`;
      if (step === 1) return `<div class="ecard story"><div class="etitle">${t('end.storyTitle')}</div>${t('end.story')}
        <div class="ebtns"><button class="big sec" data-a="close">${t('end.close')}</button><button class="big" data-a="next">${t('end.credits')}</button></div></div>`;
      // the credits can be closed any time: the X (top right), Esc, or on a phone a tap anywhere
      return `<button class="xclose" data-a="close" aria-label="${t('end.close')}">✕</button>${document.body.classList.contains('mobile') ? `<div class="skiphint">${t('end.skip')}</div>` : ''}<div class="roll"><div class="rollin">
        <div class="mtitle">SVRLJIG <span>AUTO THEFT</span></div>
        <h3>${t('cr.idea')}</h3><p>Aleksandar Bogdanović</p>
        <h3>${t('cr.cast')}</h3><p>${CHARACTERS.map(c => c.name).join(' · ')}<br><small>${t('cr.asThemselves')}</small></p>
        <h3>${t('cr.code')}</h3><p>${t('cr.codeText')}<br><a href="https://agentchatham.com" target="_blank" rel="noopener" class="ac">agentchatham.com</a></p>
        <h3>${t('cr.tech')}</h3><p>Three.js · Rapier (WASM) · Vite · Cloudflare Workers</p>
        <h3>${t('cr.data')}</h3><p><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> (ODbL)<br>Copernicus GLO-30 DEM: © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA<br>${t('cr.imagery')}</p>
        <h3>${t('cr.cars')}</h3><p>Tomislav Tomljenović (Yugo 45, Zastava 101) · freeReef (Fiat 500) · Bratva02 (Panda) · Ivaskiv Grigory (Niva) · Aslan (Lada 2107) · yugengen (Renault 4) · Nieve5677 (Audi 80, Audi 100) · lazercar (W123) · le0tard (IMT) · Fredrik Johansen (Ferguson TE20)<br><small>Sketchfab, <a href="cars/CREDITS.txt" target="_blank">CREDITS.txt</a></small></p>
        <h3>${t('cr.people')}</h3><p>Quaternius — Ultimate Modular Men, Animated Women &amp; Men (CC0)<br><small><a href="people/CREDITS.txt" target="_blank">people/CREDITS.txt</a></small></p>
        <h3>${t('cr.music')}</h3><p>${t('cr.sinkText')} <a href="https://sink.fm" target="_blank" rel="noopener" class="ac">sink.fm</a>.</p><ul>${music}</ul><p><small><a href="radio/CREDITS.txt" target="_blank">radio/CREDITS.txt</a></small></p>
        <h3>${t('cr.contact')}</h3><p>${t('cr.contactText')}<br><a href="mailto:svrljigautotheft@gmail.com?subject=Svrljig%20Auto%20Theft" class="ac">svrljigautotheft@gmail.com</a></p>
        <h3>${t('cr.thanks')}</h3><p class="thx">${t('cr.thanksText')}</p>
        <p class="acbig"><a href="https://agentchatham.com" target="_blank" rel="noopener">agentchatham.com</a></p>
        <button class="big" data-a="again">${t(about ? 'menu.back' : 'end.again')}</button>
      </div></div>`;
    });
    const next = () => { if (step < 2) { step++; ov.draw(); } };
    // close / again: back to where this was opened (the menu), or after a finished game a fresh start
    const done = () => { offE(); offX(); ov.close(); res('again'); };
    ov.o.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b) { if (step === 2 && document.body.classList.contains('mobile') && !e.target.closest('a')) done(); return; }
      if (b.dataset.a === 'again' || b.dataset.a === 'close') done(); else next();
    });
    const xk = e => { if (e.code === 'Escape' && step >= 1) done(); }; addEventListener('keydown', xk); const offX = () => removeEventListener('keydown', xk);
    const offE = onEnter(() => { if (step < 2) next(); });
  });
}

// ---------- small HUD helpers ----------
let toastT = 0;
export function toast(html, cls = '', secs = 2.6) {
  const e = document.getElementById('toast'); if (!e) return;
  e.innerHTML = html; e.className = cls; e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; toastT = secs;
}
export function tickToast(dt) { if (toastT > 0 && (toastT -= dt) <= 0) { const e = document.getElementById('toast'); if (e) { e.innerHTML = ''; e.className = 'hidden'; } } }
