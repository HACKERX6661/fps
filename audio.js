/*!
 * FpsAudio — procedural WebAudio sound engine for the browser FPS.
 * Plain browser script, no modules, no external assets, no dependencies.
 * Every public method is safe to call at any time and never throws.
 */
(function (global) {
  'use strict';

  var AC = global.AudioContext || global.webkitAudioContext;
  var MAX_VOICES = 24;
  var FULL_DISTANCE = 6;
  var MAX_DISTANCE = 90;

  var ctx = null;
  var master = null;
  var compressor = null;
  var ambienceBus = null;
  var noise = null;
  var voices = [];
  var ambient = null;

  var volume = 0.8;
  var muted = false;
  var listener = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, rx: 1, ry: 0, rz: 0 };

  // ---------- tiny utils ----------
  function noop() {}
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function clamp(n, lo, hi) { return n < lo ? lo : (n > hi ? hi : n); }
  function fin(n, fallback) { return isNum(n) ? n : fallback; }
  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  // Deterministic PRNG so the pre-rendered noise is identical every run.
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- noise buffers (created once on init) ----------
  function makeNoiseBuffer(kind, seconds, seed) {
    var sr = ctx.sampleRate;
    var len = Math.max(1, Math.floor(sr * seconds));
    var buf = ctx.createBuffer(1, len, sr);
    var d = buf.getChannelData(0);
    var r = rng(seed);
    var i, w, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (i = 0; i < len; i++) {
      w = r() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      } else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        d[i] = w * 0.55;
      }
    }
    // Short fade at both ends so a wrapped loop never clicks.
    var fade = Math.min(256, len >> 4);
    for (i = 0; i < fade; i++) {
      var k = i / fade;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
    return buf;
  }

  function buildNoise() {
    noise = {
      white: makeNoiseBuffer('white', 2.0, 1337),
      pink: makeNoiseBuffer('pink', 2.5, 4242),
      brown: makeNoiseBuffer('brown', 3.0, 9001)
    };
  }

  // ---------- graph setup ----------
  function init() {
    try {
      if (!AC) return;
      if (!ctx) {
        try {
          ctx = new AC({ latencyHint: 'interactive' });
        } catch (e) {
          ctx = new AC();
        }
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 14;
        compressor.ratio.value = 9;
        compressor.attack.value = 0.002;
        compressor.release.value = 0.16;

        master = ctx.createGain();
        master.gain.value = muted ? 0 : volume;
        master.connect(compressor);
        compressor.connect(ctx.destination);

        ambienceBus = ctx.createGain();
        ambienceBus.gain.value = 1;
        ambienceBus.connect(master);

        buildNoise();

        // If audio was locked by autoplay policy, start a requested ambience as soon as it unlocks.
        ctx.onstatechange = function () {
          try {
            if (ctx.state === 'running' && wantAmbient && (!ambient || ambient.stopping)) buildAmbient();
          } catch (e) { /* ignore */ }
        };

        // Best-effort unlock: the first pointer/key/touch gesture resumes a suspended context,
        // even if the game itself does not call init() again from its input handlers.
        if (typeof global.addEventListener === 'function') {
          var unlock = function () { kickResume(); };
          var opts = { once: true, capture: true, passive: true };
          var types = ['pointerdown', 'keydown', 'touchstart'];
          for (var u = 0; u < types.length; u++) {
            try { global.addEventListener(types[u], unlock, opts); }
            catch (e3) {
              try { global.addEventListener(types[u], unlock, true); } catch (e4) {}
            }
          }
        }
      }
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(noop);
      }
    } catch (e) { /* stay silent */ }
  }

  function applyMasterGain() {
    if (!ctx || !master) return;
    try {
      var t = ctx.currentTime;
      var target = muted ? 0 : clamp(volume, 0, 1);
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(target, t, 0.012);
    } catch (e) { /* ignore */ }
  }

  function setVolume(v) {
    try {
      if (isNum(v)) volume = clamp(v, 0, 1);
      applyMasterGain();
    } catch (e) { /* ignore */ }
  }
  function getVolume() { return volume; }

  function setMuted(m) {
    try {
      muted = !!m;
      applyMasterGain();
    } catch (e) { /* ignore */ }
  }
  function isMuted() { return muted; }

  function setListener(l) {
    try {
      if (!l || typeof l !== 'object') return;
      if (isNum(l.x)) listener.x = l.x;
      if (isNum(l.y)) listener.y = l.y;
      if (isNum(l.z)) listener.z = l.z;
      var fx = isNum(l.fx) ? l.fx : 0;
      var fy = isNum(l.fy) ? l.fy : 0;
      var fz = isNum(l.fz) ? l.fz : -1;
      var fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (fl < 1e-6) { fx = 0; fy = 0; fz = -1; fl = 1; }
      fx /= fl; fy /= fl; fz /= fl;
      // right = normalize(forward x worldUp), worldUp = (0,1,0)
      var rx = -fz, rz = fx;
      var rl = Math.sqrt(rx * rx + rz * rz);
      if (rl < 1e-4) { rx = 1; rz = 0; rl = 1; }
      listener.fx = fx; listener.fy = fy; listener.fz = fz;
      listener.rx = rx / rl; listener.ry = 0; listener.rz = rz / rl;
    } catch (e) { /* ignore */ }
  }

  // ---------- voice management ----------
  function finishVoice(v) {
    if (!v || v.finished) return;
    v.finished = true;
    var i = voices.indexOf(v);
    if (i !== -1) voices.splice(i, 1);
    try { v.out.disconnect(); } catch (e) {}
    if (v.panNode) { try { v.panNode.disconnect(); } catch (e2) {} }
  }

  function pruneVoices() {
    if (!ctx) return;
    var now = ctx.currentTime;
    for (var i = voices.length - 1; i >= 0; i--) {
      if (now > voices[i].endsAt + 0.15) finishVoice(voices[i]);
    }
  }

  function kickResume() {
    if (!ctx || ctx.state === 'running' || typeof ctx.resume !== 'function') return;
    try {
      var p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(noop);
    } catch (e) { /* ignore */ }
  }

  function beginVoice(gain, pan, rate) {
    pruneVoices();
    if (!ctx || ctx.state !== 'running' || voices.length >= MAX_VOICES) return null;
    if (!(gain > 0.0005)) return null;
    var v = null;
    try {
      v = {
        out: ctx.createGain(),
        panNode: null,
        pending: 0,
        endsAt: 0,
        rate: rate,
        finished: false
      };
      v.out.gain.value = clamp(gain, 0, 1);
      if (pan !== null && pan !== undefined && typeof ctx.createStereoPanner === 'function') {
        v.panNode = ctx.createStereoPanner();
        v.panNode.pan.value = clamp(pan, -1, 1);
        v.out.connect(v.panNode);
        v.panNode.connect(master);
      } else {
        v.out.connect(master);
      }
      voices.push(v);
      return v;
    } catch (e) {
      if (v) finishVoice(v);
      return null;
    }
  }

  function track(v, src, stopAt) {
    v.pending += 1;
    if (stopAt > v.endsAt) v.endsAt = stopAt;
    src.onended = function () {
      v.pending -= 1;
      if (v.pending <= 0) finishVoice(v);
    };
  }

  // ---------- synthesis primitives ----------
  function envDur(a, h, d) {
    return Math.max(0.001, a) + Math.max(0, h) + Math.max(0.005, d);
  }

  // Attack (linear) -> optional hold -> exponential decay. Returns GainNode wired to the voice bus.
  function adsr(v, t, a, h, d, peak) {
    var g = ctx.createGain();
    var p = g.gain;
    var at = t + Math.max(0.001, a);
    var p0 = Math.max(0.0002, peak);
    p.setValueAtTime(0.0001, t);
    p.linearRampToValueAtTime(p0, at);
    if (h > 0) p.setValueAtTime(p0, at + h);
    p.exponentialRampToValueAtTime(0.0001, at + Math.max(0, h) + Math.max(0.005, d));
    g.connect(v.out);
    return g;
  }

  function filterNode(input, t, dur, f) {
    var bq = ctx.createBiquadFilter();
    bq.type = f.type || 'lowpass';
    bq.frequency.setValueAtTime(clamp(fin(f.f, 1000), 20, 18000), t);
    if (isNum(f.f1)) {
      var gl = isNum(f.gliss) ? Math.max(0.002, f.gliss) : dur;
      bq.frequency.exponentialRampToValueAtTime(clamp(f.f1, 20, 18000), t + gl);
    }
    bq.Q.value = clamp(fin(f.q, 0.7), 0.0001, 30);
    if (isNum(f.gain)) bq.gain.value = f.gain;
    input.connect(bq);
    return bq;
  }

  // Oscillator with pitch glide + envelope + optional filter.
  function tone(v, t, type, f0, f1, a, h, d, peak, opts) {
    opts = opts || {};
    var R = v.rate;
    var len = envDur(a, h, d);
    var osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(clamp(f0 * R, 15, 18000), t);
    if (f1 !== null && f1 !== undefined) {
      var gl = isNum(opts.gliss) ? Math.max(0.002, opts.gliss) : len;
      osc.frequency.exponentialRampToValueAtTime(clamp(f1 * R, 15, 18000), t + Math.min(gl, len));
    }
    if (isNum(opts.detune)) osc.detune.setValueAtTime(opts.detune, t);
    var g = adsr(v, t, a, h, d, peak);
    var last = osc;
    if (opts.filter) last = filterNode(last, t, len, opts.filter);
    last.connect(g);
    track(v, osc, t + len + 0.04);
    osc.start(t);
    osc.stop(t + len + 0.04);
    return osc;
  }

  // Pre-rendered noise burst with envelope + optional filter.
  function noiseHit(v, t, a, h, d, peak, opts) {
    opts = opts || {};
    var len = envDur(a, h, d);
    var src = ctx.createBufferSource();
    src.buffer = noise[opts.kind || 'white'] || noise.white;
    src.loop = true;
    src.playbackRate.value = clamp(v.rate * fin(opts.rate, 1), 0.1, 8);
    var g = adsr(v, t, a, h, d, peak);
    var last = src;
    if (opts.filter) last = filterNode(last, t, len, opts.filter);
    last.connect(g);
    track(v, src, t + len + 0.04);
    var maxOff = Math.max(0.01, src.buffer.duration - 0.05);
    var off = isNum(opts.offset) ? clamp(opts.offset, 0, maxOff) : Math.random() * maxOff;
    src.start(t, off);
    src.stop(t + len + 0.04);
    return src;
  }

  function note(v, t, m, type, a, h, d, peak, opts) {
    opts = opts || {};
    var f = midi(m);
    var f1 = opts.to !== undefined ? midi(opts.to) : null;
    return tone(v, t, type, f, f1, a, h, d, peak, opts);
  }

  // A quick click made of a tiny band-passed noise tick plus an optional blip.
  function tick(v, t, freq, peak, dur, kind) {
    noiseHit(v, t, 0.001, 0, dur || 0.03, peak, {
      kind: kind || 'white',
      filter: { type: 'bandpass', f: freq, q: 1.1 }
    });
  }

  // ---------- sound library ----------
  var SOUNDS = {};

  SOUNDS.knife_swing = function (v, t) {
    noiseHit(v, t, 0.016, 0, 0.14, 0.34, {
      kind: 'pink', rate: 1.25,
      filter: { type: 'bandpass', f: 650, f1: 3400, gliss: 0.11, q: 1.3 }
    });
    noiseHit(v, t + 0.01, 0.006, 0, 0.07, 0.11, {
      kind: 'white', rate: 1.5,
      filter: { type: 'highpass', f: 3200, q: 0.7 }
    });
  };

  SOUNDS.knife_hit = function (v, t) {
    tone(v, t, 'sine', 180, 55, 0.002, 0, 0.13, 0.5, { gliss: 0.09 });
    tone(v, t, 'triangle', 440, 170, 0.001, 0, 0.05, 0.13, { gliss: 0.04 });
    noiseHit(v, t, 0.002, 0, 0.07, 0.32, {
      kind: 'brown',
      filter: { type: 'lowpass', f: 520, f1: 180, q: 0.8 }
    });
  };

  SOUNDS.backstab = function (v, t) {
    noiseHit(v, t, 0.004, 0, 0.16, 0.4, {
      kind: 'white', rate: 1.3,
      filter: { type: 'bandpass', f: 850, f1: 5600, gliss: 0.1, q: 1.2 }
    });
    noiseHit(v, t + 0.01, 0.003, 0, 0.1, 0.22, {
      kind: 'pink', rate: 1.5,
      filter: { type: 'bandpass', f: 1600, f1: 6800, gliss: 0.08, q: 1.5 }
    });
    tone(v, t + 0.005, 'sawtooth', 260, 980, 0.002, 0, 0.12, 0.13, {
      gliss: 0.1, filter: { type: 'lowpass', f: 4200, q: 0.9 }
    });
    tone(v, t + 0.02, 'sine', 95, 38, 0.003, 0, 0.3, 0.6, { gliss: 0.18 });
    tone(v, t + 0.035, 'sine', 1900, 2500, 0.002, 0, 0.08, 0.08, { gliss: 0.04 });
  };

  SOUNDS.pistol = function (v, t) {
    noiseHit(v, t, 0.0012, 0, 0.045, 0.55, {
      kind: 'white', rate: 1.15, filter: { type: 'highpass', f: 1200, q: 0.7 }
    });
    noiseHit(v, t, 0.002, 0, 0.085, 0.32, {
      kind: 'pink', rate: 1.2,
      filter: { type: 'bandpass', f: 2100, f1: 700, gliss: 0.07, q: 0.8 }
    });
    tone(v, t, 'sine', 200, 62, 0.0015, 0, 0.12, 0.62, { gliss: 0.07 });
    tone(v, t, 'triangle', 330, 95, 0.001, 0, 0.055, 0.24, { gliss: 0.035 });
    noiseHit(v, t + 0.004, 0.008, 0, 0.22, 0.075, {
      kind: 'pink', rate: 0.85,
      filter: { type: 'lowpass', f: 2200, f1: 500, q: 0.7 }
    });
  };

  SOUNDS.sniper = function (v, t) {
    noiseHit(v, t, 0.0012, 0, 0.085, 0.55, {
      kind: 'white', rate: 1.1,
      filter: { type: 'bandpass', f: 2600, f1: 700, gliss: 0.07, q: 0.7 }
    });
    tone(v, t, 'sine', 115, 28, 0.003, 0, 0.8, 0.8, { gliss: 0.45 });
    tone(v, t, 'sine', 58, 24, 0.006, 0, 1.0, 0.42, { gliss: 0.6 });
    tone(v, t, 'triangle', 210, 46, 0.002, 0, 0.25, 0.38, { gliss: 0.14 });
    noiseHit(v, t, 0.004, 0, 0.9, 0.5, {
      kind: 'brown', rate: 0.9,
      filter: { type: 'lowpass', f: 1500, f1: 190, gliss: 0.4, q: 0.8 }
    });
    noiseHit(v, t + 0.04, 0.07, 0, 1.35, 0.2, {
      kind: 'pink', rate: 0.8,
      filter: { type: 'lowpass', f: 1000, f1: 130, gliss: 1.0, q: 0.6 }
    });
  };

  SOUNDS.shotgun = function (v, t) {
    noiseHit(v, t, 0.0015, 0, 0.2, 0.6, {
      kind: 'white', rate: 0.85,
      filter: { type: 'bandpass', f: 1300, f1: 380, gliss: 0.12, q: 0.65 }
    });
    noiseHit(v, t, 0.003, 0, 0.38, 0.45, {
      kind: 'brown', rate: 0.95,
      filter: { type: 'lowpass', f: 900, f1: 150, gliss: 0.25, q: 0.8 }
    });
    tone(v, t, 'sine', 150, 36, 0.003, 0, 0.3, 0.72, { gliss: 0.14 });
    tone(v, t, 'triangle', 260, 62, 0.002, 0, 0.11, 0.3, { gliss: 0.08 });
    noiseHit(v, t + 0.01, 0.025, 0, 0.42, 0.16, {
      kind: 'pink', rate: 0.7,
      filter: { type: 'lowpass', f: 1200, f1: 250, gliss: 0.3, q: 0.7 }
    });
  };

  SOUNDS.rifle = function (v, t) {
    noiseHit(v, t, 0.0012, 0, 0.038, 0.42, {
      kind: 'white', rate: 1.2,
      filter: { type: 'bandpass', f: 2400, f1: 900, gliss: 0.03, q: 0.8 }
    });
    noiseHit(v, t, 0.0015, 0, 0.065, 0.26, {
      kind: 'pink', rate: 1.2,
      filter: { type: 'lowpass', f: 3200, f1: 800, gliss: 0.05, q: 0.6 }
    });
    tone(v, t, 'sine', 230, 80, 0.001, 0, 0.055, 0.42, { gliss: 0.03 });
    tone(v, t, 'square', 420, 140, 0.001, 0, 0.025, 0.08, {
      gliss: 0.02, filter: { type: 'lowpass', f: 2500, q: 0.7 }
    });
    noiseHit(v, t + 0.003, 0.005, 0, 0.1, 0.05, {
      kind: 'pink', rate: 0.9,
      filter: { type: 'lowpass', f: 1400, f1: 400, q: 0.6 }
    });
  };

  SOUNDS.revolver = function (v, t) {
    noiseHit(v, t, 0.0015, 0, 0.06, 0.5, {
      kind: 'white', rate: 0.9, filter: { type: 'highpass', f: 700, q: 0.7 }
    });
    noiseHit(v, t, 0.003, 0, 0.14, 0.45, {
      kind: 'pink', rate: 0.8,
      filter: { type: 'bandpass', f: 1400, f1: 420, gliss: 0.1, q: 0.7 }
    });
    tone(v, t, 'sine', 150, 42, 0.002, 0, 0.3, 0.82, { gliss: 0.12 });
    tone(v, t, 'triangle', 260, 70, 0.002, 0, 0.1, 0.34, { gliss: 0.06 });
    noiseHit(v, t + 0.005, 0.012, 0, 0.38, 0.15, {
      kind: 'brown', rate: 0.8,
      filter: { type: 'lowpass', f: 1100, f1: 220, gliss: 0.28, q: 0.8 }
    });
    noiseHit(v, t + 0.05, 0.03, 0, 0.35, 0.1, {
      kind: 'pink', rate: 0.7,
      filter: { type: 'lowpass', f: 1600, f1: 350, gliss: 0.25, q: 0.6 }
    });
  };

  SOUNDS.smg = function (v, t) {
    noiseHit(v, t, 0.001, 0, 0.028, 0.36, {
      kind: 'white', rate: 1.35,
      filter: { type: 'bandpass', f: 3100, f1: 1400, gliss: 0.02, q: 0.9 }
    });
    noiseHit(v, t, 0.001, 0, 0.045, 0.2, {
      kind: 'pink', rate: 1.3, filter: { type: 'highpass', f: 900, q: 0.7 }
    });
    tone(v, t, 'sine', 320, 130, 0.001, 0, 0.04, 0.3, { gliss: 0.02 });
    tone(v, t, 'square', 620, 280, 0.001, 0, 0.018, 0.06, {
      gliss: 0.015, filter: { type: 'lowpass', f: 3000, q: 0.7 }
    });
  };

  SOUNDS.burst = function (v, t) {
    noiseHit(v, t, 0.0012, 0, 0.045, 0.5, {
      kind: 'white', rate: 1.25,
      filter: { type: 'bandpass', f: 2900, f1: 900, gliss: 0.035, q: 0.85 }
    });
    noiseHit(v, t, 0.002, 0, 0.085, 0.3, {
      kind: 'pink', rate: 1.1,
      filter: { type: 'lowpass', f: 3800, f1: 750, gliss: 0.06, q: 0.7 }
    });
    tone(v, t, 'sine', 260, 72, 0.001, 0, 0.07, 0.48, { gliss: 0.04 });
    tone(v, t, 'square', 500, 150, 0.001, 0, 0.03, 0.09, {
      gliss: 0.025, filter: { type: 'lowpass', f: 2800, q: 0.7 }
    });
    noiseHit(v, t + 0.004, 0.008, 0, 0.14, 0.06, {
      kind: 'pink', rate: 0.9,
      filter: { type: 'lowpass', f: 1800, f1: 450, q: 0.6 }
    });
  };

  SOUNDS.dash = function (v, t) {
    noiseHit(v, t, 0.025, 0, 0.24, 0.3, {
      kind: 'pink', rate: 1.0,
      filter: { type: 'bandpass', f: 420, f1: 2200, gliss: 0.16, q: 1.1 }
    });
    noiseHit(v, t + 0.02, 0.012, 0, 0.13, 0.12, {
      kind: 'white', rate: 1.3,
      filter: { type: 'highpass', f: 2400, q: 0.7 }
    });
  };

  SOUNDS.reload_out = function (v, t) {
    tick(v, t, 1900, 0.3, 0.026);
    tone(v, t, 'triangle', 160, 92, 0.001, 0, 0.05, 0.16, { gliss: 0.03 });
    noiseHit(v, t + 0.025, 0.015, 0, 0.14, 0.15, {
      kind: 'pink', rate: 1.1,
      filter: { type: 'bandpass', f: 700, f1: 1700, gliss: 0.11, q: 2.4 }
    });
    tick(v, t + 0.17, 1150, 0.2, 0.03);
  };

  SOUNDS.reload_in = function (v, t) {
    noiseHit(v, t, 0.012, 0, 0.1, 0.15, {
      kind: 'pink', rate: 1.1,
      filter: { type: 'bandpass', f: 1500, f1: 650, gliss: 0.08, q: 2.2 }
    });
    tick(v, t + 0.1, 1400, 0.38, 0.028);
    noiseHit(v, t + 0.1, 0.002, 0, 0.055, 0.3, {
      kind: 'brown', filter: { type: 'lowpass', f: 900, f1: 300, gliss: 0.04, q: 0.8 }
    });
    tone(v, t + 0.1, 'triangle', 195, 80, 0.001, 0, 0.06, 0.24, { gliss: 0.035 });
    tick(v, t + 0.19, 2200, 0.24, 0.03);
    tone(v, t + 0.19, 'square', 310, 180, 0.001, 0, 0.03, 0.06, {
      gliss: 0.02, filter: { type: 'lowpass', f: 1800, q: 0.7 }
    });
  };

  SOUNDS.empty_click = function (v, t) {
    tick(v, t, 2400, 0.3, 0.022);
    tick(v, t + 0.035, 1500, 0.2, 0.03);
    tone(v, t, 'square', 500, 300, 0.001, 0, 0.025, 0.05, {
      gliss: 0.02, filter: { type: 'lowpass', f: 1800, q: 0.7 }
    });
  };

  SOUNDS.hit = function (v, t) {
    tick(v, t, 3200, 0.13, 0.016);
    tone(v, t, 'sine', 1550, 1150, 0.001, 0, 0.028, 0.13, { gliss: 0.02 });
  };

  SOUNDS.headshot = function (v, t) {
    tick(v, t, 5200, 0.16, 0.02);
    tone(v, t, 'sine', 2200, 2280, 0.001, 0, 0.28, 0.25, { gliss: 0.05 });
    tone(v, t, 'sine', 3320, 3400, 0.001, 0, 0.17, 0.12, { gliss: 0.04 });
    tone(v, t, 'triangle', 4480, 4600, 0.001, 0, 0.07, 0.07, { gliss: 0.03 });
  };

  SOUNDS.kill = function (v, t) {
    note(v, t, 88, 'triangle', 0.003, 0, 0.11, 0.25);
    tone(v, t, 'sine', midi(88), null, 0.003, 0, 0.1, 0.1);
    note(v, t + 0.09, 95, 'triangle', 0.003, 0, 0.2, 0.28);
    tone(v, t + 0.09, 'sine', midi(95), null, 0.003, 0, 0.19, 0.12);
    tone(v, t + 0.09, 'sine', midi(107), null, 0.003, 0, 0.12, 0.05);
  };

  SOUNDS.hurt = function (v, t) {
    tone(v, t, 'sine', 145, 62, 0.003, 0, 0.2, 0.55, { gliss: 0.11 });
    tone(v, t, 'triangle', 235, 108, 0.002, 0, 0.075, 0.19, { gliss: 0.055 });
    noiseHit(v, t, 0.003, 0, 0.12, 0.3, {
      kind: 'brown',
      filter: { type: 'lowpass', f: 520, f1: 130, gliss: 0.1, q: 0.8 }
    });
    tone(v, t, 'sawtooth', 310, 170, 0.002, 0, 0.06, 0.06, {
      gliss: 0.05, filter: { type: 'lowpass', f: 700, q: 1.2 }
    });
  };

  SOUNDS.death = function (v, t) {
    tone(v, t, 'sawtooth', 420, 88, 0.01, 0, 0.85, 0.27, {
      gliss: 0.75, filter: { type: 'lowpass', f: 1800, f1: 280, gliss: 0.7, q: 1.2 }
    });
    tone(v, t, 'sine', 210, 45, 0.01, 0, 0.95, 0.4, { gliss: 0.8 });
    noiseHit(v, t, 0.02, 0, 0.7, 0.11, {
      kind: 'pink', rate: 0.8,
      filter: { type: 'lowpass', f: 800, f1: 120, gliss: 0.6, q: 0.7 }
    });
  };

  SOUNDS.footstep = function (v, t) {
    noiseHit(v, t, 0.004, 0, 0.055, 0.155, {
      kind: 'pink', rate: 0.9,
      filter: { type: 'lowpass', f: 520, f1: 180, gliss: 0.04, q: 0.8 }
    });
    tone(v, t, 'sine', 96, 55, 0.003, 0, 0.055, 0.13, { gliss: 0.04 });
  };

  SOUNDS.jump = function (v, t) {
    noiseHit(v, t, 0.012, 0, 0.12, 0.12, {
      kind: 'pink', rate: 1.0,
      filter: { type: 'bandpass', f: 420, f1: 1300, gliss: 0.1, q: 1.1 }
    });
    tone(v, t, 'sine', 200, 330, 0.006, 0, 0.11, 0.09, { gliss: 0.09 });
  };

  SOUNDS.land = function (v, t) {
    tone(v, t, 'sine', 130, 50, 0.002, 0, 0.13, 0.42, { gliss: 0.07 });
    tone(v, t, 'triangle', 180, 80, 0.002, 0, 0.05, 0.12, { gliss: 0.035 });
    noiseHit(v, t, 0.003, 0, 0.09, 0.21, {
      kind: 'brown',
      filter: { type: 'lowpass', f: 600, f1: 150, gliss: 0.07, q: 0.8 }
    });
  };

  SOUNDS.coin = function (v, t) {
    note(v, t, 83, 'triangle', 0.002, 0, 0.08, 0.23);
    tone(v, t, 'sine', midi(83), null, 0.002, 0, 0.07, 0.07);
    note(v, t + 0.065, 88, 'triangle', 0.002, 0, 0.2, 0.26);
    tone(v, t + 0.065, 'sine', midi(88), null, 0.002, 0, 0.19, 0.11);
    tone(v, t + 0.065, 'sine', midi(100), null, 0.002, 0, 0.1, 0.045);
  };

  SOUNDS.heal = function (v, t) {
    tone(v, t, 'sine', 520, 780, 0.03, 0, 0.35, 0.16, { gliss: 0.25 });
    tone(v, t + 0.1, 'sine', 780, 1175, 0.03, 0, 0.35, 0.13, { gliss: 0.25 });
    tone(v, t + 0.2, 'triangle', 1560, 1560, 0.03, 0, 0.3, 0.07, {
      filter: { type: 'lowpass', f: 5000, q: 0.7 }
    });
    noiseHit(v, t + 0.05, 0.06, 0, 0.4, 0.035, {
      kind: 'pink', rate: 1.2, filter: { type: 'highpass', f: 2600, q: 0.7 }
    });
  };

  SOUNDS.ammo = function (v, t) {
    var seq = [660, 880, 1100];
    for (var i = 0; i < 3; i++) {
      var ti = t + i * 0.055;
      tone(v, ti, 'square', seq[i], null, 0.002, 0, 0.055, 0.13, {
        filter: { type: 'lowpass', f: 2600, q: 0.7 }
      });
      tone(v, ti, 'triangle', seq[i] * 2, null, 0.002, 0, 0.04, 0.07);
      tick(v, ti, 3000, 0.1, 0.014);
    }
  };

  SOUNDS.vote = function (v, t) {
    tone(v, t, 'sine', midi(88), null, 0.003, 0, 0.3, 0.21);
    tone(v, t, 'sine', midi(100), null, 0.003, 0, 0.15, 0.07);
    tone(v, t, 'triangle', midi(95), null, 0.003, 0, 0.18, 0.055);
  };

  SOUNDS.round_start = function (v, t) {
    var seq = [72, 76, 79];
    for (var i = 0; i < 3; i++) {
      var ti = t + i * 0.095;
      var last = i === 2;
      note(v, ti, seq[i], 'triangle', 0.004, 0, last ? 0.34 : 0.2, last ? 0.29 : 0.24);
      tone(v, ti, 'sine', midi(seq[i]), null, 0.004, 0, last ? 0.32 : 0.18, last ? 0.12 : 0.08);
      if (last) {
        tone(v, ti, 'sine', midi(seq[i] + 12), null, 0.004, 0, 0.3, 0.07);
        noiseHit(v, ti, 0.004, 0, 0.05, 0.07, {
          kind: 'white', filter: { type: 'bandpass', f: 4200, q: 1.2 }
        });
      }
    }
  };

  SOUNDS.round_end = function (v, t) {
    note(v, t, 79, 'triangle', 0.005, 0, 0.22, 0.2);
    note(v, t + 0.09, 76, 'triangle', 0.005, 0, 0.22, 0.2);
    var c = t + 0.18;
    note(v, c, 72, 'triangle', 0.006, 0, 0.5, 0.22);
    note(v, c, 60, 'sine', 0.008, 0, 0.55, 0.17);
    note(v, c, 64, 'triangle', 0.008, 0, 0.5, 0.11);
    note(v, c, 67, 'sine', 0.008, 0, 0.5, 0.13);
    note(v, c, 48, 'sine', 0.01, 0, 0.5, 0.14);
  };

  SOUNDS.ui_click = function (v, t) {
    tick(v, t, 1800, 0.26, 0.022);
    tick(v, t, 2800, 0.1, 0.014);
    tone(v, t, 'sine', 900, 700, 0.001, 0, 0.025, 0.13, { gliss: 0.018 });
  };

  SOUNDS.ui_buy = function (v, t) {
    tick(v, t, 3200, 0.3, 0.03);
    tone(v, t, 'square', 1200, 1500, 0.001, 0, 0.04, 0.09, {
      gliss: 0.03, filter: { type: 'lowpass', f: 3600, q: 0.7 }
    });
    noiseHit(v, t, 0.01, 0, 0.1, 0.075, {
      kind: 'pink', rate: 0.8, filter: { type: 'lowpass', f: 800, f1: 300, q: 0.8 }
    });
    tick(v, t + 0.075, 2400, 0.26, 0.03);
    tone(v, t + 0.075, 'sine', 2093, null, 0.002, 0, 0.34, 0.2);
    tone(v, t + 0.075, 'sine', 3136, null, 0.002, 0, 0.22, 0.09);
    tone(v, t + 0.075, 'triangle', 2637, null, 0.002, 0, 0.18, 0.055);
  };

  SOUNDS.ui_error = function (v, t) {
    for (var i = 0; i < 2; i++) {
      var ti = t + i * 0.13;
      tone(v, ti, 'sawtooth', 110, 100, 0.004, 0.07, 0.04, 0.17, {
        gliss: 0.08, filter: { type: 'lowpass', f: 900, q: 2 }
      });
      tone(v, ti, 'square', 82.5, 80, 0.004, 0.07, 0.04, 0.1, {
        gliss: 0.08, filter: { type: 'lowpass', f: 700, q: 1.2 }
      });
    }
  };

  // ---------- ambient bed ----------
  var wantAmbient = false;

  function startAmbSource(a, src, t, offset) {
    a.sources.push(src);
    if (offset !== undefined) src.start(t, offset);
    else src.start(t);
  }

  function cleanupAmbient(a) {
    if (!a || a.cleaned) return;
    a.cleaned = true;
    if (a.timer) {
      try { global.clearTimeout(a.timer); } catch (e) {}
      a.timer = 0;
    }
    for (var i = 0; i < a.sources.length; i++) {
      try { a.sources[i].stop(); } catch (e) {}
    }
    for (var j = 0; j < a.nodes.length; j++) {
      try { a.nodes[j].disconnect(); } catch (e) {}
    }
    if (ambient === a) ambient = null;
  }

  function buildAmbient() {
    if (!ctx || ctx.state !== 'running' || !ambienceBus) return null;
    if (ambient && !ambient.stopping) return ambient;
    var now = ctx.currentTime;
    var a = { gain: null, nodes: [], sources: [], stopping: false, cleaned: false, timer: 0 };
    function reg(n) { a.nodes.push(n); return n; }

    try {
      var g = a.gain = reg(ctx.createGain());
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.9, now + 1.4);
      g.connect(ambienceBus);

      // 1) Low brown-noise wind bed with a slow LFO swell.
      var bed = reg(ctx.createBufferSource());
      bed.buffer = noise.brown;
      bed.loop = true;
      bed.playbackRate.value = 0.8;
      var bedLp = reg(ctx.createBiquadFilter());
      bedLp.type = 'lowpass';
      bedLp.frequency.value = 260;
      bedLp.Q.value = 0.6;
      var bedGain = reg(ctx.createGain());
      bedGain.gain.value = 0.17;
      var bedLfo = reg(ctx.createOscillator());
      bedLfo.type = 'sine';
      bedLfo.frequency.value = 0.06;
      var bedLfoAmt = reg(ctx.createGain());
      bedLfoAmt.gain.value = 0.07;
      bed.connect(bedLp);
      bedLp.connect(bedGain);
      bedGain.connect(g);
      bedLfo.connect(bedLfoAmt);
      bedLfoAmt.connect(bedGain.gain);
      startAmbSource(a, bed, now, 0.4);
      startAmbSource(a, bedLfo, now);

      // 2) Airy pink-noise layer, band-pass filter drifting slowly.
      var air = reg(ctx.createBufferSource());
      air.buffer = noise.pink;
      air.loop = true;
      air.playbackRate.value = 0.6;
      var airBp = reg(ctx.createBiquadFilter());
      airBp.type = 'bandpass';
      airBp.frequency.value = 560;
      airBp.Q.value = 0.9;
      var airGain = reg(ctx.createGain());
      airGain.gain.value = 0.04;
      var airLfo = reg(ctx.createOscillator());
      airLfo.type = 'sine';
      airLfo.frequency.value = 0.085;
      var airLfoAmt = reg(ctx.createGain());
      airLfoAmt.gain.value = 190;
      air.connect(airBp);
      airBp.connect(airGain);
      airGain.connect(g);
      airLfo.connect(airLfoAmt);
      airLfoAmt.connect(airBp.frequency);
      startAmbSource(a, air, now, 1.1);
      startAmbSource(a, airLfo, now);

      // 3) Night hum: low sine partials with a very slow breathing LFO.
      var humBus = reg(ctx.createGain());
      humBus.gain.value = 0.052;
      humBus.connect(g);
      var humSpecs = [
        { type: 'sine', f: 55, g: 0.6 },
        { type: 'sine', f: 82.5, g: 0.34 },
        { type: 'triangle', f: 110.3, g: 0.12 }
      ];
      for (var i = 0; i < humSpecs.length; i++) {
        var spec = humSpecs[i];
        var osc = reg(ctx.createOscillator());
        osc.type = spec.type;
        osc.frequency.value = spec.f;
        var og = reg(ctx.createGain());
        og.gain.value = spec.g;
        osc.connect(og);
        og.connect(humBus);
        startAmbSource(a, osc, now);
      }
      var humLfo = reg(ctx.createOscillator());
      humLfo.type = 'sine';
      humLfo.frequency.value = 0.045;
      var humLfoAmt = reg(ctx.createGain());
      humLfoAmt.gain.value = 0.015;
      humLfo.connect(humLfoAmt);
      humLfoAmt.connect(humBus.gain);
      startAmbSource(a, humLfo, now);

      ambient = a;
      return a;
    } catch (e) {
      cleanupAmbient(a);
      return null;
    }
  }

  function startAmbient() {
    try {
      if (!ctx) return;
      wantAmbient = true;
      if (ctx.state !== 'running') { kickResume(); return; }
      if (ambient && !ambient.stopping) return;
      buildAmbient();
    } catch (e) { /* ignore */ }
  }

  function stopAmbient() {
    try {
      wantAmbient = false;
      var a = ambient;
      if (!a || a.stopping) return;
      a.stopping = true;
      var now = ctx.currentTime;
      try {
        var p = a.gain.gain;
        if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
        else {
          p.cancelScheduledValues(now);
          p.setValueAtTime(Math.max(0.0001, p.value), now);
        }
        p.exponentialRampToValueAtTime(0.0001, now + 0.5);
      } catch (e) {}
      for (var i = 0; i < a.sources.length; i++) {
        try { a.sources[i].stop(now + 0.55); } catch (e2) {}
      }
      a.timer = global.setTimeout(function () { cleanupAmbient(a); }, 700);
    } catch (e) { /* ignore */ }
  }

  // ---------- public playback ----------
  function play(name, opts) {
    try {
      if (!ctx || typeof SOUNDS[name] !== 'function') return;
      if (ctx.state !== 'running') { kickResume(); return; }
      opts = opts || {};
      var vol = clamp(fin(opts.volume, 1), 0, 1);
      var rate = clamp(fin(opts.rate, 1), 0.25, 4);
      if (!(vol > 0)) return;
      var v = beginVoice(vol, null, rate);
      if (!v) return;
      try { SOUNDS[name](v, ctx.currentTime + 0.005); } catch (e) { /* ignore */ }
      if (v.pending === 0) finishVoice(v);
    } catch (e) { /* ignore */ }
  }

  function playAt(name, x, y, z, opts) {
    try {
      if (!ctx || typeof SOUNDS[name] !== 'function') return;
      if (ctx.state !== 'running') { kickResume(); return; }
      opts = opts || {};
      var px = fin(x, listener.x), py = fin(y, listener.y), pz = fin(z, listener.z);
      var dx = px - listener.x, dy = py - listener.y, dz = pz - listener.z;
      var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= MAX_DISTANCE) return;
      var q = clamp((d - FULL_DISTANCE) / (MAX_DISTANCE - FULL_DISTANCE), 0, 1);
      // Raised-cosine fade: flat 1.0 out to 6 units, smoothly reaching 0 at 90.
      var att = 0.5 * (1 + Math.cos(Math.PI * q));
      var vol = clamp(fin(opts.volume, 1), 0, 1) * att;
      var rate = clamp(fin(opts.rate, 1), 0.25, 4);
      if (!(vol > 0.0005)) return;
      var pan = d > 0.0001
        ? clamp((dx * listener.rx + dy * listener.ry + dz * listener.rz) / d, -1, 1)
        : 0;
      var v = beginVoice(vol, pan, rate);
      if (!v) return;
      try { SOUNDS[name](v, ctx.currentTime + 0.005); } catch (e) { /* ignore */ }
      if (v.pending === 0) finishVoice(v);
    } catch (e) { /* ignore */ }
  }

  // ---------- public API ----------
  var NAMES = [
    'knife_swing', 'knife_hit', 'backstab',
    'pistol', 'sniper', 'shotgun', 'rifle',
    'revolver', 'smg', 'burst', 'dash',
    'reload_out', 'reload_in', 'empty_click',
    'hit', 'headshot', 'kill', 'hurt', 'death',
    'footstep', 'jump', 'land', 'coin', 'heal', 'ammo', 'vote',
    'round_start', 'round_end',
    'ui_click', 'ui_buy', 'ui_error'
  ];

  global.FpsAudio = {
    init: init,
    setVolume: setVolume,
    getVolume: getVolume,
    setMuted: setMuted,
    isMuted: isMuted,
    setListener: setListener,
    play: play,
    playAt: playAt,
    startAmbient: startAmbient,
    stopAmbient: stopAmbient,
    names: NAMES.slice()
  };
})(typeof window !== 'undefined' ? window : this);
