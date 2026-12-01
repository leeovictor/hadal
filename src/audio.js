// Original score + sound design, synthesised from oscillators and noise and rendered offline
// (deterministic, sample-accurate to the picture), then peak-normalised for a clean mix.
import { rng } from './noise.js';

const SR = 48000;
const DUR = 34.6;
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const N = { D1: 26, A1: 33, D2: 38, Eb2: 39, A2: 45, C3: 48, Cs3: 49, D3: 50, Eb3: 51, E3: 52, F3: 53, Fs3: 54, G3: 55, Ab3: 56, A3: 57, Bb3: 58, D4: 62, E4: 64, F4: 65, Fs4: 66, A4: 69, D5: 74, E5: 76, F5: 77, Fs5: 78, A5: 81, D6: 86, E6: 88, F6: 89 };

function makeIR(ctx, seconds, decay, R) {
  const len = Math.floor(seconds * SR);
  const buf = ctx.createBuffer(2, len, SR);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const x = (R() * 2 - 1);
      const a = 0.9 * Math.exp(-t * 1.6) + 0.04; // tail gets darker over time (water absorbs highs)
      y += (x - y) * a;
      const pre = t < 0.025 ? 0 : 1;
      d[i] = y * Math.exp(-t * (6.9 / decay)) * pre * (1 - Math.exp(-(t - 0.025) * 200));
    }
  }
  return buf;
}
function noiseBuffer(ctx, seconds, R, brown = false) {
  const len = Math.floor(seconds * SR);
  const buf = ctx.createBuffer(2, len, SR);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = R() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
  }
  return buf;
}

export async function buildScore() {
  const R = rng(99);
  const ctx = new OfflineAudioContext(2, Math.floor(SR * DUR), SR);
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 2.5; comp.attack.value = 0.008; comp.release.value = 0.3;
  const cut = ctx.createGain(); // the smash-cut to silence
  master.connect(cut); cut.connect(comp); comp.connect(ctx.destination);
  cut.gain.setValueAtTime(1, 0);
  cut.gain.setValueAtTime(1, 25.985);
  cut.gain.linearRampToValueAtTime(0, 26.03);
  cut.gain.setValueAtTime(0, 26.38);
  cut.gain.linearRampToValueAtTime(1, 26.42);

  const verb = ctx.createConvolver(); verb.normalize = true; verb.buffer = makeIR(ctx, 6.5, 4.8, R);
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.55;
  verb.connect(verbOut); verbOut.connect(master);
  const white = noiseBuffer(ctx, 4, R);
  const brown = noiseBuffer(ctx, 8, R, true);

  // ---- routing helper: dry + reverb send + pan
  function out(node, { gain = 1, wet = 0.3, pan = 0 } = {}) {
    const g = ctx.createGain(); g.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    node.connect(g); g.connect(p); p.connect(master);
    const s = ctx.createGain(); s.gain.value = wet; p.connect(s); s.connect(verb);
    return { g, p };
  }
  function env(param, t0, a, peak, hold, rel, floor = 0.00001) {
    param.setValueAtTime(floor, Math.max(0, t0 - 0.001));
    param.linearRampToValueAtTime(peak, t0 + a);
    param.setValueAtTime(peak, t0 + a + hold);
    param.exponentialRampToValueAtTime(floor, t0 + a + hold + rel);
  }
  function noiseSrc(t0, dur, buf = white) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    s.start(t0, R() * 2); s.stop(t0 + dur + 0.05);
    return s;
  }

  // ---- string ensemble: detuned saws, slow bow attack, gentle vibrato
  function strings(notes, t0, t1, { gain = 0.05, att = 1.2, rel = 1.5, cut = 1800, pan = 0, wet = 0.45, trem = 0, glide = null } = {}) {
    for (const m of notes) {
      const f = midi(m);
      const vg = ctx.createGain(); vg.gain.value = 0;
      env(vg.gain, t0, att, gain, Math.max(0, t1 - t0 - att), rel);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(cut * 0.45, t0); lp.frequency.linearRampToValueAtTime(cut, t0 + att * 1.2);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 40;
      lp.connect(hp); hp.connect(vg);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 4.8 + R() * 0.8;
      const lfoG = ctx.createGain(); lfoG.gain.setValueAtTime(0, t0); lfoG.gain.linearRampToValueAtTime(7, t0 + att + 0.5);
      lfo.connect(lfoG); lfo.start(t0); lfo.stop(t1 + rel + 0.1);
      for (const dc of [-11, -4, 3, 9, 15]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t0);
        if (glide) o.frequency.exponentialRampToValueAtTime(f * glide.ratio, glide.t1);
        o.detune.value = dc + (R() - 0.5) * 3;
        lfoG.connect(o.detune);
        const og = ctx.createGain(); og.gain.value = 0.2;
        o.connect(og); og.connect(lp);
        o.start(Math.max(0, t0 - 0.01)); o.stop(t1 + rel + 0.1);
      }
      if (trem) {
        const tl = ctx.createOscillator(); tl.frequency.value = trem;
        const tg = ctx.createGain(); tg.gain.value = gain * 0.45;
        tl.connect(tg); tg.connect(vg.gain); tl.start(t0); tl.stop(t1 + rel);
      }
      out(vg, { pan: pan + (R() - 0.5) * 0.4, wet });
    }
  }
  // ---- celesta / music box
  function bell(m, t, { gain = 0.1, pan = 0, wet = 0.55, detune = 0 } = {}) {
    const f = midi(m) * Math.pow(2, detune / 1200);
    const parts = [[1, 1, 2.6], [2, 0.32, 1.3], [3.0, 0.1, 0.8], [6.27, 0.06, 0.25]];
    const g = ctx.createGain(); g.gain.value = 1;
    for (const [r, a, d] of parts) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * r;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a * gain, t + 0.004); og.gain.exponentialRampToValueAtTime(0.00001, t + d);
      o.connect(og); og.connect(g); o.start(t); o.stop(t + d + 0.05);
    }
    out(g, { pan, wet });
  }
  // ---- deep trailer "braam"
  function braam(t, dur, gain = 0.25) {
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.5); }
    ws.curve = curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
    lp.frequency.setValueAtTime(120, t); lp.frequency.exponentialRampToValueAtTime(1400, t + 0.25); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    const g = ctx.createGain(); env(g.gain, t, 0.04, gain, 0.3, dur);
    ws.connect(lp); lp.connect(g);
    for (const [m, a] of [[N.D1, 0.5], [N.D2, 0.45], [N.A2, 0.3], [N.D3, 0.15]]) {
      for (const dc of [-8, 6]) {
        const o = ctx.createOscillator(); o.type = m === N.D1 ? 'square' : 'sawtooth';
        o.frequency.value = midi(m); o.detune.value = dc;
        const og = ctx.createGain(); og.gain.value = a * 0.4;
        o.connect(og); og.connect(ws); o.start(t); o.stop(t + dur + 0.6);
      }
    }
    out(g, { wet: 0.5 });
    boom(t, gain * 2.2, dur * 0.8);
  }
  function boom(t, gain = 0.4, dur = 2.5) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(27, t + dur * 0.6);
    const g = ctx.createGain(); env(g.gain, t, 0.006, gain, 0.05, dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.2);
    out(g, { wet: 0.2 });
    const n = noiseSrc(t, 0.6); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const ng = ctx.createGain(); env(ng.gain, t, 0.004, gain * 0.9, 0.02, 0.5);
    n.connect(lp); lp.connect(ng); out(ng, { wet: 0.35 });
  }
  function ping(t, f = 1480, gain = 0.07, pan = 0) {
    for (const [r, a, d] of [[1, 1, 2.2], [2.01, 0.12, 0.8]]) {
      const o = ctx.createOscillator(); o.frequency.value = f * r;
      const g = ctx.createGain(); env(g.gain, t, 0.003, gain * a, 0.02, d);
      o.connect(g); o.start(t); o.stop(t + d + 0.1); out(g, { wet: 0.9, pan });
    }
  }
  function heartbeat(t, gain = 0.32) {
    for (const [dt, a] of [[0, 1], [0.27, 0.65]]) {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(78, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.14);
      const g = ctx.createGain(); env(g.gain, t + dt, 0.008, gain * a, 0.01, 0.22);
      o.connect(g); o.start(t + dt); o.stop(t + dt + 0.4); out(g, { wet: 0.12 });
    }
  }
  // Pip's little voice: filtered triangle with a pitch contour and a warble
  function chirp(t, curve, dur, { gain = 0.09, warble = 0, wf = 28, pan = 0 } = {}) {
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueCurveAtTime(new Float32Array(curve), t, dur);
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    o2.frequency.setValueCurveAtTime(new Float32Array(curve.map((f) => f * 2)), t, dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.setValueAtTime(gain, t + dur - 0.06); g.gain.linearRampToValueAtTime(0, t + dur);
    if (warble) {
      const l = ctx.createOscillator(); l.frequency.value = wf; const lg = ctx.createGain(); lg.gain.value = warble;
      l.connect(lg); lg.connect(o.detune); lg.connect(o2.detune); l.start(t); l.stop(t + dur);
    }
    o.connect(bp); o2.connect(g2); g2.connect(bp); bp.connect(g);
    o.start(t); o2.start(t); o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
    out(g, { wet: 0.3, pan });
  }
  function bubble(t, gain = 0.03, pan = 0) {
    const f0 = 350 + R() * 900;
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * (2 + R()), t + 0.05);
    const g = ctx.createGain(); env(g.gain, t, 0.003, gain, 0.005, 0.05);
    o.connect(g); o.start(t); o.stop(t + 0.1); out(g, { wet: 0.35, pan });
  }
  function noiseSweep(t, dur, f0, f1, gain, { q = 1.5, wet = 0.4, pan = 0, att = 0.4 } = {}) {
    const n = noiseSrc(t, dur + 0.5);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.00001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * att); g.gain.setValueAtTime(gain, t + dur * 0.95); g.gain.exponentialRampToValueAtTime(0.00001, t + dur + 0.3);
    n.connect(bp); bp.connect(g); out(g, { wet, pan });
  }
  function click(t, gain = 0.06, pan = 0, f = 3000) {
    const n = noiseSrc(t, 0.03); const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = f; hp.Q.value = 3;
    const g = ctx.createGain(); env(g.gain, t, 0.0008, gain, 0.002, 0.025);
    n.connect(hp); hp.connect(g); out(g, { wet: 0.4, pan });
  }
  function groan(t, dur, f0, f1, gain, { pan0 = 0, pan1 = 0, formant = 260 } = {}) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const fm = ctx.createOscillator(); fm.frequency.value = 7.3; const fmg = ctx.createGain(); fmg.gain.value = 30;
    fm.connect(fmg); fmg.connect(o.detune); fm.start(t); fm.stop(t + dur + 0.2);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = formant; bp.Q.value = 3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.00001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.00001, t + dur);
    const p = ctx.createStereoPanner(); p.pan.setValueAtTime(pan0, t); p.pan.linearRampToValueAtTime(pan1, t + dur);
    o.connect(bp); bp.connect(lp); lp.connect(g); g.connect(p);
    o.start(t); o.stop(t + dur + 0.1);
    out(p, { wet: 0.6 });
  }
  function creak(t, dur, gain = 0.05, pan = 0) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(55 + R() * 20, t); o.frequency.linearRampToValueAtTime(45, t + dur);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 22;
    bp.frequency.setValueAtTime(380, t); bp.frequency.exponentialRampToValueAtTime(950, t + dur * 0.6); bp.frequency.exponentialRampToValueAtTime(520, t + dur);
    const g = ctx.createGain();
    const steps = 40, c = new Float32Array(steps);
    for (let i = 0; i < steps; i++) { const u = i / (steps - 1); c[i] = gain * Math.sin(Math.PI * u) * (0.4 + 0.6 * R()); }
    c[0] = 0; c[steps - 1] = 0;
    g.gain.setValueCurveAtTime(c, t, dur);
    o.connect(bp); bp.connect(g); o.start(t); o.stop(t + dur + 0.05);
    out(g, { wet: 0.6, pan });
  }

  // ================================================================ THE SCORE
  // ambience bed (water pressure, distant movement)
  {
    const n = ctx.createBufferSource(); n.buffer = brown; n.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, 0); lp.frequency.setValueAtTime(420, 3); lp.frequency.linearRampToValueAtTime(260, 8.4); lp.frequency.setValueAtTime(150, 8.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0, 0); g.gain.linearRampToValueAtTime(0.07, 1.5); g.gain.setValueAtTime(0.07, 8.4); g.gain.linearRampToValueAtTime(0.11, 8.6);
    g.gain.setValueAtTime(0.11, 20.1); g.gain.linearRampToValueAtTime(0.05, 20.4); g.gain.setValueAtTime(0.05, 23.2); g.gain.linearRampToValueAtTime(0.12, 25.5);
    g.gain.setValueAtTime(0.12, 26.0); g.gain.setValueAtTime(0.06, 26.5);
    g.gain.setValueAtTime(0.06, 33); g.gain.linearRampToValueAtTime(0, 34.4);
    n.connect(lp); lp.connect(g); n.start(0); n.stop(DUR);
    out(g, { wet: 0.1 });
  }
  // 0-3: the void
  strings([N.D1 + 12, N.A1 + 12], 0.0, 3.2, { gain: 0.05, att: 2.2, rel: 2.5, cut: 500 });
  ping(0.35, 1480, 0.09); ping(1.25, 1480, 0.03, 0.4); ping(2.1, 1480, 0.012, -0.4);
  strings([N.E6], 0.5, 3.0, { gain: 0.006, att: 1.5, rel: 1.5, cut: 4000, wet: 0.9 });

  // 3-8.5: descent — a fragile theme (D A F E) over Dm(add9)
  strings([N.D3, N.A3, N.F4], 3.0, 8.6, { gain: 0.035, att: 1.8, rel: 1.2, cut: 1500 });
  strings([N.D2], 3.0, 8.6, { gain: 0.04, att: 2.0, rel: 1.2, cut: 600 });
  [[N.D5, 3.9], [N.A4, 4.5], [N.F4, 5.1], [N.E4, 5.7], [N.D4, 6.6], [N.A4, 7.2]].forEach(([m, t], i) => bell(m, t, { gain: 0.07, pan: (i % 2 ? 0.25 : -0.25) }));
  for (let i = 0; i < 26; i++) bubble(3.2 + R() * 5.2, 0.015 + R() * 0.02, (R() - 0.5) * 0.6);
  chirp(5.55, [620, 700, 680, 820, 1150], 0.42, { gain: 0.08, pan: 0.05 });               // "hm?"
  chirp(6.98, [800, 1050, 1250], 0.13, { gain: 0.08 }); chirp(7.13, [1000, 1350, 1650], 0.16, { gain: 0.075 }); // happy
  click(7.2, 0.08, 0, 2200); click(7.31, 0.05, 0, 2400); click(7.36, 0.07, 0, 2000);    // lamp on
  noiseSweep(7.85, 0.6, 300, 1400, 0.06, { q: 0.8 });                                      // dive whoosh
  for (let i = 0; i < 14; i++) bubble(7.9 + R() * 0.6, 0.03, (R() - 0.5) * 0.5);

  // 8.5: the trench
  braam(8.5, 3.6, 0.22);
  strings([N.Cs3, N.D3, N.Eb3], 8.6, 12.6, { gain: 0.03, att: 2.0, rel: 0.8, cut: 900, trem: 6.5 });
  strings([N.D1 + 12], 8.5, 16.6, { gain: 0.05, att: 1.0, rel: 1.0, cut: 300 });
  ping(9.4, 1240, 0.05, -0.2); ping(10.6, 1240, 0.02, 0.5); ping(11.3, 1238, 0.012, -0.6);
  creak(10.1, 1.1, 0.05, 0.3); creak(11.7, 0.8, 0.035, -0.2);

  // 12.5-16.5: something passes
  strings([N.E6, N.F6], 12.5, 16.6, { gain: 0.006, att: 2.5, rel: 0.6, cut: 5000, wet: 0.8 });
  groan(13.6, 3.2, 46, 31, 0.32, { pan0: -0.7, pan1: 0.7, formant: 220 });
  noiseSweep(13.8, 2.6, 120, 380, 0.05, { q: 0.7, wet: 0.6, pan: 0.2 });
  [13.9, 14.85, 15.7, 16.4].forEach((t) => heartbeat(t, 0.3));
  strings([N.D3, N.Eb3], 14.25, 16.6, { gain: 0.03, att: 0.08, rel: 0.6, cut: 1200, trem: 9 });     // sting as Pip senses it
  chirp(14.3, [900, 760, 640], 0.22, { gain: 0.05, warble: 40 });

  // 16.5-20.2: eyes in the dark
  strings([N.D3, N.Ab3, N.Eb3 + 12], 16.5, 19.15, { gain: 0.04, att: 2.4, rel: 0.25, cut: 2200, trem: 11 });
  [17.0, 17.6, 18.15, 18.62].forEach((t) => heartbeat(t, 0.34));
  for (let i = 0; i < 34; i++) { const t = 16.8 + Math.pow(R(), 0.7) * 2.3; click(t, 0.02 + R() * 0.04, (R() - 0.5) * 1.6, 1500 + R() * 3500); }
  noiseSweep(16.6, 2.4, 2000, 7000, 0.012, { q: 6, wet: 0.8, pan: -0.5 });
  // recoil hit
  boom(19.1, 0.38, 1.6);
  strings([N.D2, N.D3, N.Ab3], 19.1, 19.6, { gain: 0.05, att: 0.02, rel: 0.7, cut: 2600 });
  chirp(19.12, [1700, 1300, 1550, 1050, 1250, 700], 0.42, { gain: 0.09, warble: 70, wf: 30 });
  for (let i = 0; i < 16; i++) bubble(19.1 + R() * 0.45, 0.04, (R() - 0.5) * 0.4);
  noiseSweep(19.75, 0.45, 400, 1600, 0.04, { q: 0.8 });

  // 20.2-23.2: the lure sings (false comfort)
  strings([N.D3, N.Fs3, N.A3, N.E4], 20.2, 23.4, { gain: 0.026, att: 1.4, rel: 0.6, cut: 1300 });
  {
    const o1 = ctx.createOscillator(); o1.frequency.value = midi(N.A4); const o2 = ctx.createOscillator(); o2.frequency.value = midi(N.A4) * 1.5 * 1.004;
    const tl = ctx.createOscillator(); tl.frequency.value = 4.2; const tg = ctx.createGain(); tg.gain.value = 0.008;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, 20.2); g.gain.linearRampToValueAtTime(0.014, 21.2); g.gain.setValueAtTime(0.014, 24.6); g.gain.linearRampToValueAtTime(0, 25.6);
    tl.connect(tg); tg.connect(g.gain);
    o1.connect(g); o2.connect(g); [o1, o2, tl].forEach((o) => { o.start(20.2); o.stop(25.7); });
    out(g, { wet: 0.8 });
  }
  [[N.A5, 20.7], [N.F5, 21.3], [N.E5, 21.9], [N.D5, 22.5], [N.A4, 23.1]].forEach(([m, t]) => bell(m, t, { gain: 0.045, detune: -18, wet: 0.8, pan: 0.1 }));
  chirp(21.05, [520, 600, 760, 980], 0.4, { gain: 0.07 });           // curious "ooh?"
  chirp(21.85, [700, 820, 760], 0.22, { gain: 0.05 });

  // 23.2-26: reveal -> snap
  noiseSweep(23.2, 2.75, 180, 5200, 0.08, { q: 1.4, att: 0.95, wet: 0.4 });
  strings([N.D2, N.D3, N.A3], 23.2, 25.95, { gain: 0.05, att: 2.4, rel: 0.05, cut: 2600, glide: { ratio: 2.0, t1: 25.95 } });
  groan(23.7, 1.8, 40, 33, 0.3, { formant: 180 });
  chirp(24.0, [900, 1600], 0.12, { gain: 0.08 });
  [24.2, 24.62, 25.0, 25.35, 25.65].forEach((t) => heartbeat(t, 0.36));
  creak(25.0, 0.5, 0.08, 0); groan(25.0, 0.55, 60, 38, 0.25, { formant: 300 });
  chirp(25.12, [1800, 2100, 1500], 0.2, { gain: 0.08, warble: 90 });
  noiseSweep(25.45, 0.52, 200, 3000, 0.14, { q: 0.6, att: 0.9 });
  boom(25.93, 0.5, 1.0);
  { const n = noiseSrc(25.93, 0.1); const g = ctx.createGain(); env(g.gain, 25.93, 0.002, 0.35, 0.02, 0.06); n.connect(g); out(g, { wet: 0.1 }); }

  // 26.45: title
  braam(26.45, 3.2, 0.26);
  ping(27.35, 1480, 0.04, 0.3);
  strings([N.D1 + 12], 26.45, 29.2, { gain: 0.04, att: 0.3, rel: 1.0, cut: 300 });

  // 29-34: a small warm light
  strings([N.D2 + 12], 29.0, 33.6, { gain: 0.025, att: 1.5, rel: 1.0, cut: 500 });
  ping(29.08, 1480, 0.02, -0.3);
  [29.4, 29.47, 29.55, 29.62, 29.7].forEach((t, i) => click(t, 0.035, 0.15, 2600 - i * 100));
  chirp(30.1, [420, 520, 470], 0.3, { gain: 0.05 });                         // sleepy wake
  chirp(31.0, [560, 700, 900, 1100], 0.38, { gain: 0.06 });                   // wonder
  chirp(31.62, [820, 1080, 1300], 0.12, { gain: 0.075 }); chirp(31.77, [1050, 1400, 1750], 0.18, { gain: 0.07 }); // joy
  strings([N.D3, N.Fs3, N.A3, N.E4], 30.0, 33.5, { gain: 0.03, att: 2.0, rel: 1.4, cut: 1700, wet: 0.6 });
  strings([N.D4, N.A4], 31.6, 33.5, { gain: 0.016, att: 1.5, rel: 1.4, cut: 2500, wet: 0.7 });
  [[N.D5, 30.55], [N.A4, 31.0], [N.Fs4, 31.45], [N.E4, 31.9], [N.Fs4, 32.5], [N.A4, 32.95], [N.D5, 33.0]].forEach(([m, t], i) => bell(m + 12, t, { gain: 0.055, pan: i % 2 ? 0.2 : -0.2 }));
  for (let i = 0; i < 18; i++) { const t = 30.0 + R() * 3.5; const o = ctx.createOscillator(); o.frequency.value = 2400 + R() * 2600; const g = ctx.createGain(); env(g.gain, t, 0.01, 0.006, 0.02, 0.9); o.connect(g); o.start(t); o.stop(t + 1.0); out(g, { wet: 0.9, pan: (R() - 0.5) * 1.4 }); }

  master.gain.value = 0.9;
  const buf = await ctx.startRendering();
  // peak normalise to -1.0 dBFS
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); }
  const k = peak > 0 ? 0.89 / peak : 1;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] *= k;
    // 5 ms fades at the file edges
    const f = Math.floor(0.005 * SR);
    for (let i = 0; i < f; i++) { d[i] *= i / f; d[d.length - 1 - i] *= i / f; }
  }
  window.__audioPeak = peak;
  window.__audioBuffer = buf;
  return buf;
}
