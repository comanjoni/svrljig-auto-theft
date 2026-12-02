// Browsers built into apps (Facebook, Messenger, Instagram, Reddit, TikTok...) often cannot turn sideways and run
// WebGL badly. Tell the player to open the game in a real browser, with a button that tries to do it for them.
import { t, lang, onLangChange } from './i18n.js';

const UA = navigator.userAgent || '';
export const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Reddit|TikTok|musical_ly|BytedanceWebview|Snapchat|LinkedInApp|Twitter|Line\//i.test(UA);
const ANDROID = /Android/i.test(UA), IOS = /iPhone|iPad|iPod/i.test(UA);
const APP = (UA.match(/FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Reddit|TikTok|Snapchat|LinkedIn|Twitter/i) || [''])[0].replace(/^FB.*/i, 'Facebook');

export function showInAppNotice() {
  if (!IN_APP || sessionStorage.getItem('inapp-ok')) return;
  const url = location.href;
  const d = document.createElement('div'); d.id = 'inapp';
  const draw = () => {
    d.innerHTML = `<div class="ibox">
      <div class="it">${t('inapp.title')}</div>
      <p>${t('inapp.text', { app: APP || t('inapp.thisApp') })}</p>
      <p class="ihow">${t(IOS ? 'inapp.howIos' : 'inapp.howAndroid')}</p>
      <button class="big" data-a="open">${t('inapp.open')}</button>
      <button class="sec" data-a="copy">${t('inapp.copy')}</button>
      <button class="link" data-a="stay">${t('inapp.stay')}</button>
      <div class="langsw"><button data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button><button data-lang="sr" class="${lang === 'sr' ? 'on' : ''}">SR</button></div></div>`;
  };
  draw(); document.body.appendChild(d);
  const off = onLangChange(draw);
  d.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'stay') { sessionStorage.setItem('inapp-ok', '1'); off(); d.remove(); }
    if (a === 'copy') { try { await navigator.clipboard.writeText(url); e.target.textContent = t('inapp.copied'); } catch { prompt(t('inapp.copy'), url); } }
    if (a === 'open') {
      if (ANDROID) location.href = `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;action=android.intent.action.VIEW;end`;
      else if (IOS) location.href = 'x-safari-' + url; // newer iOS opens this in Safari; older ones ignore it
      else window.open(url, '_blank');
    }
  });
}
