/* Synthesized sound: racket hits, bounces, net, crowd murmur, "ooh", applause and cheers, plus an umpire voice.
   Everything is generated with Web Audio, so there are no sound files to load. */
(function (root) {
  'use strict';
  let ctx = null, master = null, sfxBus = null, crowdBus = null, amb = null, ambGain = null;
  let clapBuf = null, noiseBuf = null;
  const st = { sfx: true, crowd: true, voice: true };

  function makeNoise(sec) {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate), d = b.getChannelData(0);
    let p = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p = 0.97 * p + 0.03 * w; d[i] = w * 0.6 + p * 3; }
    return b;
  }
  // A few seconds of many people clapping, built once.
  function makeClaps(sec, people) {
    const sr = ctx.sampleRate, b = ctx.createBuffer(2, Math.floor(sr * sec), sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let p = 0; p < people; p++) {
        const rate = 3.2 + Math.random() * 2.6, amp = 0.25 + Math.random() * 0.75, tone = 0.3 + Math.random() * 0.6;
        let t = Math.random() / rate;
        while (t < sec) {
          const i0 = Math.floor(t * sr), len = Math.floor(sr * (0.006 + Math.random() * 0.01));
          let lp = 0;
          for (let k = 0; k < len && i0 + k < d.length; k++) {
            const e = Math.exp(-k / (len * 0.28));
            const w = Math.random() * 2 - 1; lp = lp + tone * (w - lp);
            d[i0 + k] += (w - lp) * e * amp * 0.09;
          }
          t += (1 / rate) * (0.85 + Math.random() * 0.3);
        }
      }
    }
    return b;
  }

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    master = ctx.createDynamicsCompressor(); master.threshold.value = -14; master.ratio.value = 4; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    crowdBus = ctx.createGain(); crowdBus.connect(master);
    noiseBuf = makeNoise(4);
    clapBuf = makeClaps(3.2, 140);
    // crowd murmur: filtered noise with slow swells
    amb = ctx.createBufferSource(); amb.buffer = makeNoise(6); amb.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650;
    const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 420; bp.gain.value = 8; bp.Q.value = 1.2;
    ambGain = ctx.createGain(); ambGain.gain.value = 0.0;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.13; lfoG.gain.value = 0.012; lfo.connect(lfoG); lfoG.connect(ambGain.gain); lfo.start();
    amb.connect(lp); lp.connect(bp); bp.connect(ambGain); ambGain.connect(crowdBus); amb.start();
    apply();
  }
  function apply() {
    if (!ctx) return;
    const t = ctx.currentTime;
    sfxBus.gain.setTargetAtTime(st.sfx ? 1 : 0, t, 0.05);
    crowdBus.gain.setTargetAtTime(st.crowd ? 1 : 0, t, 0.1);
    ambGain.gain.setTargetAtTime(st.crowd ? 0.035 : 0, t, 0.5);
  }
  function set(k, v) { st[k] = !!v; apply(); if (k === 'voice' && !v) try { speechSynthesis.cancel(); } catch (e) {} }

  function panner(x) {
    if (!ctx.createStereoPanner) return null;
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, x / 7)); return p;
  }
  function chain(nodes, dest) { for (let i = 0; i < nodes.length - 1; i++) if (nodes[i] && nodes[i + 1]) nodes[i].connect(nodes[i + 1]); const last = nodes.filter(Boolean).pop(); last.connect(dest); }
  function noiseHit(t, dur, type, freq, q, gain, x, dest) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    chain([s, f, g, panner(x)], dest || sfxBus);
    s.start(t, Math.random() * 3); s.stop(t + dur + 0.05);
  }
  function tone(t, f0, f1, dur, gain, x, type) {
    const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    chain([o, g, panner(x)], sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }

  // Racket on ball: a sharp string "ping", a hollow pock and a low body thump. Louder for faster shots.
  function hit(speed, x, dist) {
    if (!ctx || !st.sfx) return;
    const t = ctx.currentTime, v = Math.min(1, (speed || 20) / 28) * Math.max(0.25, 1 - (dist || 0) / 40);
    noiseHit(t, 0.035, 'bandpass', 2600 + Math.random() * 500, 1.4, 0.9 * v, x);
    tone(t, 620 + Math.random() * 60, 360, 0.07, 0.45 * v, x, 'triangle');
    tone(t, 170, 90, 0.09, 0.5 * v, x);
  }
  // Ball on court: surface-dependent thud. Clay is soft and gritty, grass muffled, hard and indoor crisp.
  function bounce(surface, vy, x, dist) {
    if (!ctx || !st.sfx) return;
    const t = ctx.currentTime, v = Math.min(1, (vy || 4) / 7) * Math.max(0.2, 1 - (dist || 0) / 40);
    const S = { hard: [1100, 0.05, 210], clay: [700, 0.07, 170], grass: [420, 0.06, 140], indoor: [1300, 0.045, 230] }[surface] || [1000, 0.05, 200];
    noiseHit(t, S[1], 'lowpass', S[0], 0.8, 0.7 * v, x);
    tone(t, S[2], S[2] * 0.6, 0.06, 0.35 * v, x);
    if (surface === 'clay') noiseHit(t + 0.01, 0.12, 'highpass', 3500, 0.7, 0.08 * v, x);
  }
  function net(x) {
    if (!ctx || !st.sfx) return;
    const t = ctx.currentTime;
    noiseHit(t, 0.18, 'bandpass', 380, 2, 0.6, x);
    for (let i = 1; i < 5; i++) noiseHit(t + i * 0.035, 0.05, 'bandpass', 900, 3, 0.12 / i, x);
  }

  function claps(intensity, dur) {
    if (!ctx || !st.crowd) return;
    const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = clapBuf; s.playbackRate.value = 0.94 + Math.random() * 0.1;
    const g = ctx.createGain(), peak = 0.35 * intensity;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.25); g.gain.setValueAtTime(peak, t + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    s.connect(hp); hp.connect(g); g.connect(crowdBus); s.start(t, Math.random() * 0.6); s.stop(t + dur + 0.1);
  }
  // Many voices: noise through vowel formants with a rising-falling envelope.
  function voices(kind, intensity) {
    if (!ctx || !st.crowd) return;
    const t = ctx.currentTime;
    const F = kind === 'ooh' ? [[320, 6], [800, 8]] : [[650, 5], [1100, 7], [2400, 9]];
    const dur = kind === 'ooh' ? 1.1 : 1.6;
    for (let k = 0; k < 2; k++) {
      const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + k * 0.25;
      const g = ctx.createGain(), peak = (kind === 'ooh' ? 0.5 : 0.32) * intensity;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.18 + k * 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      const merge = ctx.createGain();
      F.forEach(([f, q]) => { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (kind === 'ooh' ? 1 : 1) ; bp.Q.value = q;
        if (kind === 'ooh') { bp.frequency.setValueAtTime(f * 1.15, t); bp.frequency.linearRampToValueAtTime(f * 0.85, t + dur); }
        s.connect(bp); bp.connect(merge); });
      merge.connect(g); g.connect(crowdBus); s.start(t, Math.random() * 2); s.stop(t + dur + 0.1);
    }
  }
  const crowd = {
    ooh: () => voices('ooh', 1),
    polite: () => claps(0.5, 2.0),
    applause: () => claps(1, 3.0),
    cheer: () => { claps(1.2, 3.2); voices('cheer', 1); }
  };

  let voicePick = null;
  function speak(text) {
    if (!st.voice) return;
    try {
      const synth = root.speechSynthesis; if (!synth) return;
      if (!voicePick) { const vs = synth.getVoices(); voicePick = vs.find(v => /en-GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null; }
      const u = new SpeechSynthesisUtterance(text.replace(/–/g, ' ').replace(/\b15\b/g, 'fifteen').replace(/\b30\b/g, 'thirty').replace(/\b40\b/g, 'forty'));
      if (voicePick) u.voice = voicePick;
      u.rate = 0.95; u.pitch = 1;
      synth.cancel(); synth.speak(u);
    } catch (e) {}
  }

  root.SFX = { init, set, hit, bounce, net, crowd, speak, state: st };
})(typeof self !== 'undefined' ? self : this);
