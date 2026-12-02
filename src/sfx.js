// Sound effects, all synthesised with Web Audio (no files to download): the engine, the town around you (birds by day,
// crickets at night, a low wind, an owl and a drone near the cemetery at night), footsteps, crashes and tyre screech.
// Web Audio runs on its own thread, so none of this costs frame time. Starts after the first tap or key press.
//   const sfx = createSfx(); every frame: sfx.update(dt, state); on a hit: sfx.crash(strength 0..1)

export function createSfx() {
  let ctx = null, master = null, noise = null;
  const S = {}; // nodes once started

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ctx = new AC(); } catch { return; }
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    // 2 s of brown-ish noise, shared by everything that hisses or rumbles
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3.2 + w * 0.08; }
    const loop = () => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    const gain = (v = 0, to = master) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filter = (type, f, q = 1, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };

    // engine: two saws a fifth-ish apart (firing frequency), a bit of noise, through a lowpass that opens with the throttle
    S.eng = gain(0);
    S.engF = filter('lowpass', 400, 2.5, S.eng);
    S.engShape = ctx.createWaveShaper(); { const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2); } S.engShape.curve = c; }
    S.engShape.connect(S.engF);
    S.o1 = ctx.createOscillator(); S.o1.type = 'sawtooth'; S.o2 = ctx.createOscillator(); S.o2.type = 'sawtooth'; S.o3 = ctx.createOscillator(); S.o3.type = 'square';
    const g1 = gain(0.5, S.engShape), g2 = gain(0.3, S.engShape), g3 = gain(0.12, S.engShape);
    S.o1.connect(g1); S.o2.connect(g2); S.o3.connect(g3); S.o1.start(); S.o2.start(); S.o3.start();
    S.engN = gain(0, S.engShape); const nb = filter('bandpass', 180, 1.2, S.engN); loop().connect(nb);

    // tyres screeching: narrow band noise around 2-3 kHz
    S.scr = gain(0); S.scrF = filter('bandpass', 2400, 9, S.scr); loop().connect(S.scrF);

    // the town: a low wind/traffic bed
    S.bed = gain(0); const bf = filter('lowpass', 380, 0.7, S.bed); loop().connect(bf);
    // the cemetery at night: two low detuned tones
    S.drone = gain(0);
    for (const f of [55, 58.3, 110.4]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(S.drone); o.start(); }
    S.amb = gain(1); // birds, crickets, owl go through here
    S.t = { bird: 1, cricket: 0.5, owl: 6, step: 0 };
  }
  addEventListener('pointerdown', start, true); addEventListener('keydown', start, true); addEventListener('touchstart', start, true);

  const set = (p, v, tc = 0.08) => p.setTargetAtTime(v, ctx.currentTime, tc);
  function blip(f0, f1, dur, vol, type = 'sine', pan = 0, at = 0, to = S.amb) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(to); } else g.connect(to);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function burst(dur, vol, type, f, q = 1, at = 0) {
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b); b.connect(g); g.connect(master); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  const bird = vol => { // a little song: 2-6 quick rising/falling notes
    const pan = Math.random() * 1.6 - 0.8, n = 2 + Math.floor(Math.random() * 5), base = 2200 + Math.random() * 1800;
    for (let i = 0; i < n; i++) { const up = Math.random() < 0.5; blip(base * (up ? 0.85 : 1.2), base * (up ? 1.25 : 0.8), 0.06 + Math.random() * 0.07, vol, 'sine', pan, i * (0.09 + Math.random() * 0.05)); }
  };
  const cricket = vol => { const pan = Math.random() * 1.6 - 0.8, f = 4200 + Math.random() * 600; for (let i = 0; i < 3; i++) blip(f, f * 0.98, 0.025, vol, 'sine', pan, i * 0.045); };
  const owl = vol => { blip(390, 330, 0.35, vol, 'sine', -0.4, 0); blip(400, 330, 0.55, vol, 'sine', -0.4, 0.55); };

  let lastSpeed = 0;
  return {
    start,
    // state: { playing, inCar, kmh, throttle, heavy, radioOn, walking, running, swimming, night (0..1), cemetery (m), slip (m/s) }
    update(dt, st) {
      if (!ctx || ctx.state !== 'running') return;
      const on = st.playing ? 1 : 0;
      // engine
      if (st.inCar && on) {
        const kmh = Math.abs(st.kmh), gears = [0, 22, 42, 66, 95, 130], gi = Math.max(0, gears.findIndex((g, i) => kmh < (gears[i + 1] ?? 999)));
        const lo = gears[gi], hi = gears[gi + 1] ?? 180, k = Math.min(1, (kmh - lo) / (hi - lo));
        const rpm = kmh < 3 ? 850 + (st.throttle ? 900 : 0) : 1300 + k * 3200 + (st.throttle ? 250 : 0);
        const f = rpm / 60 * 2 * (st.heavy ? 0.62 : 1); // 4 cylinders: two firings per revolution
        set(S.o1.frequency, f, 0.05); set(S.o2.frequency, f * 1.5 + 0.7, 0.05); set(S.o3.frequency, f * 0.5, 0.05);
        set(S.engF.frequency, 220 + rpm * 0.14 + (st.throttle ? 500 : 0), 0.08);
        set(S.engN.gain, st.throttle ? 0.5 : 0.25, 0.1);
        set(S.eng.gain, (st.radioOn ? 0.045 : 0.085) * (st.throttle ? 1 : 0.7), 0.1);
        set(S.scr.gain, Math.min(1, Math.max(0, (st.slip - 3.5) / 6)) * (kmh > 12 ? 0.09 : 0), 0.06);
        set(S.scrF.frequency, 2200 + Math.sin(performance.now() / 70) * 250, 0.05);
      } else { set(S.eng.gain, 0, 0.15); set(S.scr.gain, 0, 0.05); }
      // the town around you: louder on foot, under the radio in the car
      const out = on * (st.inCar ? (st.radioOn ? 0.15 : 0.45) : 1), night = st.night;
      set(S.bed.gain, 0.05 * out * (0.6 + 0.4 * night), 0.5);
      const cem = st.cemetery < 260 ? (1 - st.cemetery / 260) * night : 0;
      set(S.drone.gain, 0.05 * cem * on, 0.8);
      set(S.amb.gain, out, 0.3);
      if (on) {
        const T = S.t;
        if ((T.bird -= dt) < 0) { T.bird = 0.6 + Math.random() * 3.2; if (night < 0.5) bird(0.035 * (1 - night)); }
        if ((T.cricket -= dt) < 0) { T.cricket = 0.25 + Math.random() * 0.6; if (night > 0.3) cricket(0.012 * night); }
        if ((T.owl -= dt) < 0) { T.owl = 7 + Math.random() * 12; if (cem > 0.2 || (night > 0.7 && Math.random() < 0.25)) owl(0.05 * Math.max(cem, 0.4)); }
        // footsteps (and splashes in the pool)
        if (!st.inCar && st.walking) {
          if ((T.step -= dt) < 0) {
            T.step = st.running ? 0.3 : 0.5;
            if (st.swimming) burst(0.25, 0.06, 'bandpass', 700, 0.8);
            else { burst(0.07, st.running ? 0.11 : 0.07, 'bandpass', 900 + Math.random() * 300, 1.2); blip(110, 60, 0.06, st.running ? 0.12 : 0.08, 'sine', 0, 0, master); }
          }
        } else S.t.step = 0.05;
      }
      lastSpeed = st.kmh;
    },
    crash(strength) { // a thump and a crunch, louder for harder hits
      if (!ctx || ctx.state !== 'running') return;
      const k = Math.max(0.15, Math.min(1, strength));
      blip(90, 38, 0.35, 0.35 * k, 'sine', 0, 0, master);
      burst(0.3 + 0.3 * k, 0.28 * k, 'lowpass', 1800, 0.7);
      burst(0.12, 0.12 * k, 'highpass', 3500, 0.7, 0.03); // glass and metal
    },
  };
}
