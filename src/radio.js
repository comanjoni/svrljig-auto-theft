// In-car radio: three stations of CC/public-domain music (see public/radio/CREDITS.txt).
// Self-contained, no dependencies.
//
//   import { createRadio } from './radio.js';
//   const radio = createRadio(import.meta.env.BASE_URL);
//   radio.onChange((station, track) => showHud(station.name, track?.title));
//   radio.setActive(true);   // player entered a car
//   radio.next();            // OFF -> Bubamara 1 -> Bubamara 2 -> Svrljig -> OFF
//   radio.setActive(false);  // player left the car (pauses)

/** Index 0 of the dial: radio switched off. */
export const RADIO_OFF = Object.freeze({
  id: 'off',
  name: 'Radio OFF',
  genre: { en: 'off', sr: 'isključen' },
  tracks: [],
});

const t = (file, title, artist, duration, license) => ({ file, title, artist, duration, license });

/** Hardcoded track manifest. Paths are relative to `${baseUrl}radio/`. Durations in seconds. */
export const STATIONS = [
  {
    id: 'bubamara1',
    name: 'Radio Bubamara 1',
    genre: { en: 'Balkan folk', sr: 'Narodna muzika' },
    tracks: [
      t('bubamara1/kali-deryav-horo-se-igrae.mp3', 'Horo Se Igrae', 'Kali Deryav', 217.4, 'CC BY-SA 3.0'),
      t('bubamara1/obrad-djurin-sto-se-bore-misli-moje.mp3', 'Što se bore misli moje', 'Obrad Đurin (1917)', 161.9, 'Public domain'),
      t('bubamara1/cicvarici-oj-javore-i-kolo.mp3', 'Oj javore i kolo', 'Muzička družina Cicvarić (1904)', 173.8, 'Public domain'),
    ],
  },
  {
    id: 'bubamara2',
    name: 'Radio Bubamara 2',
    genre: { en: 'Punk', sr: 'Pank' },
    tracks: [
      t('bubamara2/the-crypts-teenager.mp3', 'Teenager', 'The Crypts!', 129.4, 'CC BY 4.0'),
      t('bubamara2/the-crypts-one-eyed-ghost.mp3', 'One Eyed Ghost', 'The Crypts!', 132.0, 'CC BY 4.0'),
      t('bubamara2/chubby-mosh-punktrefaction.mp3', 'Punktrefaction', 'Chubby Mosh', 128.6, 'CC BY 3.0'),
    ],
  },
  {
    id: 'svrljig',
    name: 'Radio Svrljig',
    genre: { en: 'Techno & hip-hop', sr: 'Tehno i hip-hop' },
    tracks: [
      t('svrljig/techno-g-pumpin.mp3', 'Pumpin', 'Techno G', 240.0, 'CC BY-SA 4.0'),
      t('svrljig/ketsa-bap-boom.mp3', 'Bap Boom', 'Ketsa', 183.3, 'CC BY 4.0'),
      t('svrljig/holizna-only-human.mp3', 'ONLY HUMAN', 'HoliznaCC0', 235.0, 'CC0 1.0'),
      t('svrljig/aldous-ichnite-memory-cache-reset.mp3', 'Memory Cache Reset', 'Aldous Ichnite', 73.4, 'CC BY 4.0'),
    ],
  },
];

const VOLUME = 0.5;
const NOISE_SECONDS = 0.3;

function shuffled(n, avoidFirst = -1) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  // don't repeat the track that just finished when a new shuffle round starts
  if (n > 1 && a[0] === avoidFirst) [a[0], a[1]] = [a[1], a[0]];
  return a;
}

/**
 * @param {string} [baseUrl='/'] Vite BASE_URL (with trailing slash); files are at baseUrl + 'radio/...'.
 * @returns {{ setActive(on: boolean): void, next(): void, prev(): void,
 *             readonly station: object, readonly track: object|null, readonly index: number,
 *             onChange(fn: (station: object, track: object|null) => void): () => void }}
 */
export function createRadio(baseUrl = '/') {
  const base = (baseUrl.endsWith('/') ? baseUrl : baseUrl + '/') + 'radio/';
  const dial = [RADIO_OFF, ...STATIONS];

  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = VOLUME;

  let index = 2;          // position on the dial (0 = off); starts on Radio Bubamara 2
  let active = false;     // player is in a car
  let blocked = false;    // last play() was rejected (autoplay policy) -> retry on next gesture
  let loadToken = 0;      // invalidates stale loadedmetadata handlers on fast switching
  let errorStreak = 0;
  const listeners = new Set();
  // per station: shuffled order + position, so each station keeps its own playlist
  const queues = STATIONS.map((s) => ({ order: shuffled(s.tracks.length), pos: 0 }));
  let current = null;     // current track object

  // ---- WebAudio tuning noise -------------------------------------------------
  let ctx = null;
  let noiseBuf = null;
  function ensureCtx() {
    if (ctx) return ctx;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      const len = Math.floor(ctx.sampleRate * NOISE_SECONDS);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      ctx = null;
    }
    return ctx;
  }
  function tuneNoise() {
    const c = ensureCtx();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    try {
      const src = c.createBufferSource();
      src.buffer = noiseBuf;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 1500;
      bp.Q.value = 0.7;
      const g = c.createGain();
      const now = c.currentTime;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.35 * VOLUME, now + 0.02);
      g.gain.setValueAtTime(0.35 * VOLUME, now + NOISE_SECONDS - 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + NOISE_SECONDS);
      src.connect(bp).connect(g).connect(c.destination);
      src.start(now);
      src.stop(now + NOISE_SECONDS);
    } catch { /* ignore */ }
  }

  // ---- playback ---------------------------------------------------------------
  const station = () => dial[index];
  const emit = () => {
    for (const fn of listeners) {
      try { fn(station(), current); } catch (e) { console.error(e); }
    }
  };

  function tryPlay() {
    if (!active || index === 0 || !audio.src) return;
    const p = audio.play();
    if (p && p.catch) {
      p.then(() => { blocked = false; }, () => { blocked = true; });
    }
  }

  function load(track, randomOffset) {
    const token = ++loadToken;
    current = track;
    audio.src = base + track.file;
    if (randomOffset) {
      const seek = () => {
        if (token !== loadToken) return;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.duration;
        const off = Math.random() * Math.max(0, dur - 20);
        try { audio.currentTime = off; } catch { /* ignore */ }
      };
      audio.addEventListener('loadedmetadata', seek, { once: true });
    }
    tryPlay();
    emit();
  }

  function advance(randomOffset) {
    const si = index - 1;
    if (si < 0) return;
    const q = queues[si];
    const n = STATIONS[si].tracks.length;
    if (!randomOffset) {
      q.pos++;
      if (q.pos >= n) {
        q.order = shuffled(n, q.order[n - 1]);
        q.pos = 0;
      }
    }
    load(STATIONS[si].tracks[q.order[q.pos]], randomOffset);
  }

  function tune(newIndex) {
    index = ((newIndex % dial.length) + dial.length) % dial.length;
    loadToken++;
    errorStreak = 0;
    if (index === 0) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      current = null;
      if (active) tuneNoise();
      emit();
      return;
    }
    if (active) tuneNoise();
    advance(true); // join the "broadcast" mid-track
  }

  audio.addEventListener('ended', () => { errorStreak = 0; advance(false); });
  audio.addEventListener('playing', () => { errorStreak = 0; });
  audio.addEventListener('error', () => {
    if (index === 0 || !audio.getAttribute('src')) return;
    const n = STATIONS[index - 1].tracks.length;
    if (++errorStreak <= n) advance(false); // skip broken file, but don't loop forever
  });

  // Autoplay: retry on the next user gesture after a rejected play().
  const onGesture = () => {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (blocked && active && index !== 0) tryPlay();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onGesture, true);
    window.addEventListener('pointerdown', onGesture, true);
  }

  return {
    setActive(on) {
      on = !!on;
      if (on === active) return;
      active = on;
      if (!active) {
        audio.pause();
      } else if (index !== 0) {
        if (!audio.getAttribute('src')) advance(true);
        else tryPlay();
      }
    },
    next() { tune(index + 1); },
    prev() { tune(index - 1); },
    /** Current dial entry: RADIO_OFF or one of STATIONS. */
    get station() { return station(); },
    /** Currently loaded track (manifest entry) or null when off. */
    get track() { return current; },
    /** Dial index: 0 = off, 1..3 = stations. */
    get index() { return index; },
    /** Subscribe to station/track changes; returns an unsubscribe function. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Stop playback and remove global listeners. */
    dispose() {
      audio.pause();
      listeners.clear();
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onGesture, true);
        window.removeEventListener('pointerdown', onGesture, true);
      }
      if (ctx) ctx.close().catch(() => {});
    },
  };
}
