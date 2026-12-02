// In-game house editor: walk/drive up to a house, press K, set storeys, facade, roof.
// Edits are kept in localStorage and applied on load; "Izvezi" downloads them as JSON
// (data/overrides.json for scripts/bake.mjs, keyed by OSM way id).
import * as THREE from 'three';
import { t, onLangChange } from './i18n.js';

const KEY = 'svrljig-overrides';
export const loadOverrides = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
export function applyOverrides(data) {
  const ov = loadOverrides(); let n = 0;
  for (const b of data.buildings) if (ov[b.id]) { Object.assign(b, ov[b.id]); n++; }
  return n;
}

const FACADES = ['#f3efe6', '#f1ece0', '#efe3c4', '#e9d39c', '#e8c48f', '#efc9ae', '#e3b7a0', '#d9d6cf', '#c9c3b6', '#d7e0c8', '#cfdbe0', '#b9b2a6'];
const ROOFS = ['#b8623a', '#a8512f', '#9c472b', '#7f3a26', '#c47a4a', '#8a8580', '#5d5a57', '#6b3a2a'];

export function createEditor({ data, scene, camera, getFocus, H, onOpen }) {
  const el = document.getElementById('editor');
  let sel = null, cands = [], ci = 0, outline = null;
  const ov = loadOverrides();
  const cur = () => ({ ...sel, ...(ov[sel.id] || {}) });

  function setOutline(b) {
    if (outline) { scene.remove(outline); outline.geometry.dispose(); outline = null; }
    if (!b) return;
    const pts = [];
    let top = 0; for (const p of b.p) top = Math.max(top, H(p[0], p[1]));
    const h = top + (cur().l || 1) * 3 + 0.8;
    for (const y of [top + 0.3, h]) for (let i = 0; i <= b.p.length; i++) { const p = b.p[i % b.p.length]; pts.push(new THREE.Vector3(p[0], y, p[1])); }
    outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffd400', depthTest: false }));
    outline.renderOrder = 999; scene.add(outline);
  }
  function pickCandidates() {
    const f = getFocus(), dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
    cands = data.buildings.map(b => {
      const dx = b.o[0] - f.x, dz = b.o[1] - f.z, d = Math.hypot(dx, dz);
      return { b, s: d - 12 * ((dx * dir.x + dz * dir.z) / (d || 1)) };
    }).filter(c => Math.hypot(c.b.o[0] - f.x, c.b.o[1] - f.z) < 45).sort((a, b) => a.s - b.s).map(c => c.b);
    ci = 0;
  }
  function render() {
    if (!sel) { el.innerHTML = t('ed.none'); return; }
    const c = cur(), edited = !!ov[sel.id];
    const sw = (list, val, attr) => list.map(col => `<span class="sw${col === val ? ' on' : ''}" data-${attr}="${col}" style="background:${col}"></span>`).join('');
    el.innerHTML = `
      <div class="hdr">${sel.ad || t('ed.noAddr')} <small>OSM ${sel.id}${edited ? ' · ' + t('ed.edited') : ''}</small></div>
      <div>${t('ed.kind')}: ${['h', 'o', 'a'].map(k => `<button data-k="${k}" class="${c.k === k ? 'on' : ''}">${t('ed.k.' + k)}</button>`).join('')}</div>
      <div>${t('ed.storeys')}: <button data-l="-1">−</button> <b>${c.l === 1 ? t('ed.ground') : t('ed.ground')[0] + '+' + (c.l - 1)}</b> <button data-l="1">+</button></div>
      <div>${t('ed.facade')}: ${sw(FACADES, c.b ? null : c.c, 'c')} <button data-brick="1" class="${c.b ? 'on' : ''}">${t('ed.brick')}</button></div>
      <div>${t('ed.roof')}: ${['hip', 'gable', 'flat'].map(k => `<button data-rf="${k}" class="${c.rf === k ? 'on' : ''}">${t('ed.rf.' + k)}</button>`).join('')}</div>
      <div>${t('ed.roofCol')}: ${sw(ROOFS, c.r, 'r')}</div>
      <div class="row"><button data-act="prev">${t('ed.prev')}</button><button data-act="next">${t('ed.next')}</button>
      <button data-act="reload" class="pri">${t('ed.apply')}</button><button data-act="reset">${t('ed.reset')}</button>
      <button data-act="export">${t('ed.export', { n: Object.keys(ov).length })}</button><button data-act="close">${t('ed.close')}</button></div>`;
  }
  function edit(patch) {
    ov[sel.id] = { ...(ov[sel.id] || {}), ...patch };
    localStorage.setItem(KEY, JSON.stringify(ov)); render(); setOutline(sel);
  }
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-l],[data-c],[data-r],[data-k],[data-rf],[data-brick],[data-act]'); if (!t || !sel) return;
    const c = cur(), d = t.dataset;
    if (d.l) edit({ l: Math.max(1, Math.min(6, c.l + +d.l)) });
    else if (d.c) edit({ c: d.c, b: 0 });
    else if (d.brick) edit({ b: c.b ? 0 : 1 });
    else if (d.r) edit({ r: d.r, rlock: 1 });
    else if (d.k) edit({ k: d.k, s: d.k === 'o' ? 1 : 0 });
    else if (d.rf) edit({ rf: d.rf });
    else if (d.act === 'next' || d.act === 'prev') { if (cands.length) { ci = (ci + (d.act === 'next' ? 1 : cands.length - 1)) % cands.length; sel = cands[ci]; render(); setOutline(sel); } }
    else if (d.act === 'reset') { delete ov[sel.id]; localStorage.setItem(KEY, JSON.stringify(ov)); render(); setOutline(sel); }
    else if (d.act === 'reload') location.reload();
    else if (d.act === 'export') {
      const blob = new Blob([JSON.stringify(ov, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'svrljig-overrides.json'; a.click();
    } else if (d.act === 'close') toggle();
  });
  function toggle() {
    const open = el.classList.toggle('hidden') === false;
    if (open) { pickCandidates(); sel = cands[0] || null; render(); setOutline(sel); document.exitPointerLock?.(); onOpen?.(true); }
    else { setOutline(null); onOpen?.(false); }
  }
  onLangChange(() => { if (!el.classList.contains('hidden')) render(); });
  return { toggle, get open() { return !el.classList.contains('hidden'); } };
}
