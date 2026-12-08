/* Upgraded Audio Engine:
   - BGM (storm-in-a-teacup-a.mp3) with smooth ducking
   - Master DynamicsCompressor bus so overlapping SFX in 8-player rooms never clip
   - Cozy procedural night-ocean wave ambience (toggleable)
   - Sampled 2D Pirate Tricks clips + rich layered pirate foley & acoustic SFX
   - Cinematic clash impacts for Mermaid-catches-King & King-catches-Pirates */

import { CLIPS } from './audio-clips.js';

const MUSIC_URL = './assets/storm-in-a-teacup-a.mp3';

function loadSetting(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {}
}

function clampPct(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback;
}

export const prefs = {
  music: loadSetting('pirate3d_music', 'on') !== 'off',
  musicVolume: clampPct(loadSetting('pirate3d_music_volume', '45'), 45),
  effects: loadSetting('pirate3d_sound', 'on') !== 'off',
  effectsVolume: clampPct(loadSetting('pirate3d_effects_volume', '80'), 80),
  ambience: loadSetting('pirate3d_ambience', 'on') !== 'off',
};

let ctx = null;
let effectsGain = null;
let effectsComp = null;
let musicGain = null;
let duckGain = null;
let ambGain = null;
let ambNodes = null;
let musicBuffer = null;
let musicSource = null;
let musicLoading = null;
let musicActive = false;
let musicFailed = false;
let duckUntil = 0;

const clipBuffers = new Map();
let sharedNoiseBuf = null;

function getNoiseBuffer() {
  if (!ctx) return null;
  if (!sharedNoiseBuf) {
    const sr = ctx.sampleRate;
    const len = sr * 3;
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    // Warm pink-tinted noise
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      d[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.12) * 1.4));
    }
    sharedNoiseBuf = buf;
  }
  return sharedNoiseBuf;
}

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();

      // Master compressor on SFX bus prevents distortion during multi-coin/clash bursts
      effectsComp = ctx.createDynamicsCompressor();
      effectsComp.threshold.value = -12;
      effectsComp.knee.value = 18;
      effectsComp.ratio.value = 5.5;
      effectsComp.attack.value = 0.004;
      effectsComp.release.value = 0.16;

      effectsGain = ctx.createGain();
      effectsGain.connect(effectsComp).connect(ctx.destination);

      musicGain = ctx.createGain();
      duckGain = ctx.createGain();
      musicGain.connect(duckGain).connect(ctx.destination);

      ambGain = ctx.createGain();
      ambGain.gain.value = 0;
      ambGain.connect(ctx.destination);

      ctx.addEventListener('statechange', () => {
        syncMusic();
        syncAmbience();
      });
      updateLevels();
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    syncMusic();
    syncAmbience();
    return ctx;
  } catch {
    return null;
  }
}

document.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
document.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
window.addEventListener('pageshow', () => { if (musicActive && ctx) unlockAudio(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && musicActive && ctx) unlockAudio();
});

// --- Cozy Procedural Night Ocean Wave Ambience ---
function syncAmbience() {
  if (!ctx || !ambGain) return;
  const shouldPlay = musicActive && prefs.ambience && ctx.state === 'running';
  const now = ctx.currentTime;
  if (shouldPlay && !ambNodes) {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer();
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 360;
    filter.Q.value = 0.7;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.13; // ~7.7s gentle ocean swell cycle
    const lfoFilterGain = ctx.createGain();
    lfoFilterGain.gain.value = 190;
    lfo.connect(lfoFilterGain).connect(filter.frequency);

    const waveGain = ctx.createGain();
    waveGain.gain.value = 0.075;
    const lfoAmpGain = ctx.createGain();
    lfoAmpGain.gain.value = 0.032;
    lfo.connect(lfoAmpGain).connect(waveGain.gain);

    src.connect(filter).connect(waveGain).connect(ambGain);
    src.start(now);
    lfo.start(now);
    ambNodes = { src, lfo, filter, waveGain };
  }
  const target = shouldPlay ? Math.max(0.22, prefs.musicVolume / 100) : 0;
  ambGain.gain.cancelScheduledValues(now);
  ambGain.gain.setTargetAtTime(target, now, 0.35);

  if (!shouldPlay && ambNodes) {
    const old = ambNodes;
    ambNodes = null;
    setTimeout(() => {
      try { old.src.stop(); old.lfo.stop(); old.src.disconnect(); } catch {}
    }, 900);
  }
}

async function loadMusic() {
  const cache = await (window.caches?.open('pirate-tricks-3d-music-v1') ?? Promise.resolve()).catch(() => null);
  const cached = await cache?.match(MUSIC_URL).catch(() => null);
  const response = cached || await fetch(MUSIC_URL);
  if (!response.ok) throw new Error('BGM unavailable');
  const copy = !cached && cache ? response.clone() : null;
  const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
  if (copy) cache.put(MUSIC_URL, copy).catch(() => {});
  return decoded;
}

function syncMusic() {
  if (!musicActive || !prefs.music || ctx?.state !== 'running') return;
  if (musicSource || musicFailed) return;
  if (!musicBuffer) {
    musicLoading ??= loadMusic()
      .then((buf) => { musicBuffer = buf; syncMusic(); })
      .catch(() => { musicFailed = true; })
      .finally(() => { musicLoading = null; });
    return;
  }
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = musicBuffer;
  src.loop = true;
  src.connect(musicGain);
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setValueAtTime(0, now);
  musicGain.gain.linearRampToValueAtTime(prefs.musicVolume / 100, now + 1.4);
  src.start();
  musicSource = src;
}

export function setMusicActive(active) {
  if (active === musicActive) return;
  musicActive = active;
  musicFailed = false;
  if (active) {
    syncMusic();
  } else if (musicSource) {
    try { musicSource.stop(); } catch {}
    try { musicSource.disconnect(); } catch {}
    musicSource = null;
    duckUntil = 0;
    if (ctx && duckGain) {
      duckGain.gain.cancelScheduledValues(ctx.currentTime);
      duckGain.gain.value = 1;
    }
  }
  syncAmbience();
}

export function updateLevels() {
  saveSetting('pirate3d_music', prefs.music ? 'on' : 'off');
  saveSetting('pirate3d_music_volume', prefs.musicVolume);
  saveSetting('pirate3d_sound', prefs.effects ? 'on' : 'off');
  saveSetting('pirate3d_effects_volume', prefs.effectsVolume);
  saveSetting('pirate3d_ambience', prefs.ambience ? 'on' : 'off');
  if (prefs.music) musicFailed = false;
  if (!ctx || !effectsGain) return;
  const now = ctx.currentTime;
  effectsGain.gain.setTargetAtTime(prefs.effects ? prefs.effectsVolume / 100 : 0, now, 0.015);
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setTargetAtTime(prefs.music ? prefs.musicVolume / 100 : 0, now, 0.03);
  syncMusic();
  syncAmbience();
}

export function duckMusic(startOffset = 0, duration = 0.8, depth = 0.42) {
  if (!musicSource || !prefs.music || !prefs.effectsVolume || !duckGain || !ctx) return;
  const start = ctx.currentTime + startOffset;
  const g = duckGain.gain;
  if (start >= duckUntil) {
    g.setValueAtTime(1, start);
    g.linearRampToValueAtTime(depth, start + 0.06);
  } else {
    g.cancelScheduledValues(duckUntil);
    g.linearRampToValueAtTime(depth, start + 0.06);
  }
  duckUntil = Math.max(duckUntil, start + duration);
  g.setValueAtTime(depth, duckUntil);
  g.linearRampToValueAtTime(1, duckUntil + 0.35);
}

function getClipBuffer(key) {
  if (!CLIPS[key] || !ctx) return null;
  if (!clipBuffers.has(key)) {
    const packed = atob(CLIPS[key]);
    const buf = ctx.createBuffer(1, packed.length, 11025);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (packed.charCodeAt(i) - 128) / 128;
    clipBuffers.set(key, buf);
  }
  return clipBuffers.get(key);
}

export function playClip(key, delay = 0, gain = 1.0, duck = false) {
  if (!prefs.effects || !ctx || ctx.state !== 'running') return 0;
  const buf = getClipBuffer(key);
  if (!buf) return 0;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g).connect(effectsGain);
  const start = ctx.currentTime + delay;
  src.start(start);
  if (duck) duckMusic(delay, buf.duration);
  return buf.duration;
}

// --- Acoustic Synthesis Building Blocks ---
function ready() {
  return prefs.effects && ctx && ctx.state === 'running';
}

function tone(freq, dur, {
  type = 'sine', vol = 0.14, delay = 0, freqEnd = null,
  attack = 0.01, filterFreq = null, filterEnd = null, q = 1.0,
  vibratoHz = 0, vibratoDepth = 0,
} = {}) {
  if (!ready()) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (freqEnd !== null) {
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  }
  if (vibratoHz > 0 && vibratoDepth > 0) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = vibratoHz;
    lg.gain.value = vibratoDepth;
    lfo.connect(lg).connect(o.frequency);
    lfo.start(t0);
    lfo.stop(t0 + dur + 0.04);
  }

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  let tail = o;
  if (filterFreq !== null) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(filterFreq, t0);
    if (filterEnd !== null) f.frequency.exponentialRampToValueAtTime(Math.max(60, filterEnd), t0 + dur);
    f.Q.value = q;
    tail.connect(f);
    tail = f;
  }
  tail.connect(g).connect(effectsGain);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

function noiseBurst(dur, {
  filterFreq = 1200, filterEnd = null, q = 1.0, vol = 0.25,
  delay = 0, type = 'bandpass', attack = 0.008,
} = {}) {
  if (!ready()) return;
  const buf = getNoiseBuffer();
  if (!buf) return;
  const t0 = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const offset = Math.random() * Math.max(0.1, buf.duration - dur - 0.1);

  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(filterFreq, t0);
  if (filterEnd !== null) f.frequency.exponentialRampToValueAtTime(Math.max(60, filterEnd), t0 + dur);
  f.Q.value = q;

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  s.connect(f).connect(g).connect(effectsGain);
  s.start(t0, offset, dur + 0.03);
}

// Warm tavern brass / accordion voice (filtered detuned saws)
function brassNote(freq, dur, vol = 0.085, delay = 0, freqEnd = null, vibrato = false) {
  tone(freq, dur, {
    type: 'sawtooth', vol: vol * 0.65, delay, freqEnd,
    attack: 0.025, filterFreq: freq * 4.2, filterEnd: freq * 1.9, q: 1.4,
    vibratoHz: vibrato ? 5.5 : 0, vibratoDepth: vibrato ? freq * 0.018 : 0,
  });
  tone(freq * 1.004, dur, {
    type: 'triangle', vol: vol * 0.55, delay, freqEnd: freqEnd ? freqEnd * 1.004 : null,
    attack: 0.018,
  });
}

// Sparkling harp pluck (bright attack decaying into pure harmonic)
function harpNote(freq, dur = 0.42, vol = 0.08, delay = 0) {
  tone(freq, dur, { type: 'triangle', vol, delay, attack: 0.004, filterFreq: freq * 5, filterEnd: freq * 1.2 });
  tone(freq * 2, dur * 0.45, { type: 'sine', vol: vol * 0.4, delay, attack: 0.003 });
}

// Heavy ship war drum / table boom
function drumHit(baseFreq = 95, dur = 0.36, vol = 0.34, delay = 0) {
  tone(baseFreq, dur, { type: 'sine', vol, delay, freqEnd: baseFreq * 0.38, attack: 0.004 });
  tone(baseFreq * 1.6, dur * 0.4, { type: 'triangle', vol: vol * 0.35, delay, freqEnd: baseFreq * 0.5, attack: 0.003 });
  noiseBurst(0.09, { filterFreq: 380, filterEnd: 110, q: 0.9, vol: vol * 0.42, delay, type: 'lowpass', attack: 0.003 });
}

// --- Rich Game SFX Palette ---
export const sfx = {
  select: () => {
    // Crisp card-edge flick
    noiseBurst(0.032, { filterFreq: 2800, filterEnd: 4200, q: 1.8, vol: 0.14, type: 'bandpass', attack: 0.002 });
    tone(540, 0.04, { type: 'triangle', vol: 0.065, freqEnd: 720, attack: 0.003 });
  },

  bid: () => {
    // Solid wooden betting chip knock + warm chime
    playClip('tap', 0, 0.5);
    tone(210, 0.065, { type: 'sine', vol: 0.14, freqEnd: 120, attack: 0.003 });
    harpNote(587.3, 0.18, 0.075, 0.015);
  },

  deal: (delay = 0) => {
    // Paper slide whoosh + light snap
    noiseBurst(0.075, { filterFreq: 1800, filterEnd: 3400, q: 1.4, vol: 0.14, delay, type: 'bandpass', attack: 0.005 });
    playClip('tap', delay + 0.02, 0.38);
  },

  cardLand: (heavy = false) => {
    playClip('tap', 0, heavy ? 0.95 : 0.72);
    if (heavy) {
      drumHit(118, 0.24, 0.32, 0);
      noiseBurst(0.11, { filterFreq: 950, filterEnd: 260, q: 0.9, vol: 0.32, type: 'lowpass', attack: 0.003 });
    } else {
      noiseBurst(0.065, { filterFreq: 1350, filterEnd: 520, q: 1.0, vol: 0.18, type: 'lowpass', attack: 0.003 });
      tone(145, 0.07, { type: 'sine', vol: 0.11, freqEnd: 72, attack: 0.003 });
    }
  },

  slash: (delay = 0) => {
    // Metallic cutlass ring + rapid air swish
    noiseBurst(0.16, { filterFreq: 3800, filterEnd: 1100, q: 1.8, vol: 0.24, delay, type: 'bandpass', attack: 0.006 });
    tone(2340, 0.24, { type: 'sine', vol: 0.055, delay, freqEnd: 2180, attack: 0.003 });
    tone(3690, 0.18, { type: 'triangle', vol: 0.04, delay: delay + 0.005, freqEnd: 3420, attack: 0.003 });
  },

  coin: (delay = 0) => {
    // Authentic multi-harmonic gold doubloon clink
    const base = 1480 + (Math.random() - 0.5) * 90;
    tone(base, 0.22, { type: 'sine', vol: 0.085, delay, attack: 0.002 });
    tone(base * 2.02, 0.19, { type: 'sine', vol: 0.06, delay: delay + 0.012, attack: 0.002 });
    tone(base * 2.98, 0.14, { type: 'triangle', vol: 0.035, delay: delay + 0.025, attack: 0.002 });
  },

  pir: () => {
    playClip('pir', 0, 0.95, true);
    sfx.slash(0.12);
    brassNote(293.7, 0.22, 0.07, 0.04);
    brassNote(440, 0.28, 0.08, 0.12);
  },

  sk: () => {
    playClip('sk', 0, 0.95, true);
    drumHit(84, 0.48, 0.36, 0);
    brassNote(110, 0.52, 0.1, 0.03);
    brassNote(164.8, 0.5, 0.08, 0.06);
    brassNote(220, 0.48, 0.075, 0.09);
  },

  mer: () => {
    playClip('mer', 0, 0.95, true);
    // Water splash + sparkling ocean harp cascade
    noiseBurst(0.32, { filterFreq: 900, filterEnd: 2600, q: 1.1, vol: 0.18, delay: 0.02, type: 'bandpass' });
    [523.3, 659.3, 784, 987.8, 1174.7, 1568].forEach((f, i) => harpNote(f, 0.42, 0.075, 0.04 + i * 0.045));
  },

  tig: (as) => {
    if (as === 'pir') {
      playClip('pir', 0, 0.8, true);
      // Cheeky pirate parrot squawk + wing flap + cutlass ring!
      tone(980, 0.14, { type: 'sawtooth', vol: 0.09, delay: 0.02, freqEnd: 1420, filterFreq: 2400, q: 3.5, vibratoHz: 32, vibratoDepth: 45 });
      tone(1320, 0.16, { type: 'sawtooth', vol: 0.08, delay: 0.14, freqEnd: 780, filterFreq: 2100, q: 3.0 });
      noiseBurst(0.14, { filterFreq: 950, filterEnd: 480, q: 1.1, vol: 0.16, delay: 0.04, type: 'bandpass' });
      sfx.slash(0.2);
    } else {
      // Quick startled parrot squawk -> rapid feather flutter + comedic surrender slide!
      tone(1050, 0.11, { type: 'sawtooth', vol: 0.08, freqEnd: 1380, filterFreq: 2200, q: 3.0 });
      noiseBurst(0.12, { filterFreq: 1400, filterEnd: 650, q: 1.2, vol: 0.15, delay: 0.1, type: 'bandpass' });
      noiseBurst(0.12, { filterFreq: 1300, filterEnd: 600, q: 1.2, vol: 0.13, delay: 0.21, type: 'bandpass' });
      tone(620, 0.22, { type: 'triangle', vol: 0.08, delay: 0.24, freqEnd: 320, attack: 0.01 });
      tone(320, 0.26, { type: 'triangle', vol: 0.075, delay: 0.44, freqEnd: 210, attack: 0.01 });
    }
  },

  esc: () => {
    // Oar splash + wooden boat creak + carefree escape whistle
    noiseBurst(0.24, { filterFreq: 620, filterEnd: 1350, q: 1.1, vol: 0.17, type: 'bandpass', attack: 0.02 });
    tone(587.3, 0.14, { type: 'sine', vol: 0.07, delay: 0.06, freqEnd: 523.3 });
    tone(523.3, 0.16, { type: 'sine', vol: 0.07, delay: 0.18, freqEnd: 440 });
    tone(440, 0.22, { type: 'sine', vol: 0.065, delay: 0.31, freqEnd: 392 });
  },

  trickWin: (mine = false) => {
    if (mine) {
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => {
        brassNote(f, 0.24, 0.075, i * 0.065);
        harpNote(f * 2, 0.28, 0.045, i * 0.065 + 0.02);
      });
      sfx.coin(0.18);
    } else {
      [440, 554.4, 659.3].forEach((f, i) => harpNote(f, 0.24, 0.065, i * 0.065));
    }
  },

  roundHit: () => {
    // Triumphant pirate tavern fanfare
    duckMusic(0, 0.9, 0.5);
    drumHit(104, 0.26, 0.26, 0);
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => brassNote(f, i === 3 ? 0.48 : 0.2, 0.09, i * 0.085, null, i === 3));
    [1046.5, 1318.5, 1568].forEach((f, i) => harpNote(f, 0.55, 0.06, 0.26 + i * 0.045));
  },

  roundMiss: () => {
    // Classic comedic sad-trombone wah-wah-waaaah
    duckMusic(0, 1.0, 0.55);
    const seq = [
      [311.1, 0.22, 0.00, null, false],
      [293.7, 0.22, 0.23, null, false],
      [277.2, 0.22, 0.46, null, false],
      [261.6, 0.56, 0.69, 238, true],
    ];
    for (const [f, d, dl, fe, vib] of seq) brassNote(f, d, 0.08, dl, fe, vib);
  },

  // --- Situational Mood Accents ---
  gulp: (delay = 0) => {
    // Comic nervous gulp + water-drop plop
    tone(210, 0.08, { type: 'sine', vol: 0.12, delay, freqEnd: 460, attack: 0.005 });
    tone(380, 0.11, { type: 'sine', vol: 0.1, delay: delay + 0.09, freqEnd: 165, attack: 0.005 });
  },

  dumped: () => {
    playClip('tap', 0, 0.5);
    // Soft deflated slide down + sigh puff
    brassNote(293.7, 0.16, 0.06, 0.02, 277.2);
    brassNote(261.6, 0.34, 0.06, 0.18, 215, true);
    noiseBurst(0.24, { filterFreq: 950, filterEnd: 420, q: 0.9, vol: 0.1, delay: 0.12, type: 'bandpass' });
  },

  tremble: () => {
    // Nervous teeth-chatter / wooden rattle
    for (let i = 0; i < 7; i++) {
      const dl = i * 0.065;
      tone(i % 2 ? 235 : 210, 0.05, { type: 'triangle', vol: 0.055, delay: dl, filterFreq: 900 });
      noiseBurst(0.03, { filterFreq: 1800, q: 2.2, vol: 0.06, delay: dl, type: 'bandpass', attack: 0.002 });
    }
  },

  shrink: (delay = 0) => {
    // Swirling vortex suction + comical downward slide whistle
    tone(1080, 0.65, { type: 'sine', vol: 0.11, delay, freqEnd: 135, vibratoHz: 11, vibratoDepth: 28 });
    noiseBurst(0.55, { filterFreq: 1800, filterEnd: 320, q: 2.2, vol: 0.18, delay: delay + 0.05, type: 'bandpass' });
  },

  bow: (delay = 0) => {
    harpNote(392, 0.22, 0.065, delay);
    harpNote(293.7, 0.28, 0.06, delay + 0.09);
  },

  target: () => {
    // Crisp bullseye bell + bright sparkle chord
    [784, 987.8, 1174.7, 1568].forEach((f, i) => harpNote(f, 0.36, 0.085, i * 0.055));
    sfx.coin(0.16);
  },

  bust: () => {
    // Storm cloud thunder rumble + descending brass groan
    drumHit(76, 0.45, 0.32, 0);
    noiseBurst(0.55, { filterFreq: 420, filterEnd: 110, q: 0.8, vol: 0.24, delay: 0.04, type: 'lowpass', attack: 0.02 });
    brassNote(233, 0.44, 0.08, 0.05, 138, true);
  },

  // --- NEW Cinematic Finisher Clash Sounds ---
  clashMermaid: () => {
    // Tension underwater swell -> BOOM splash explosion + glorious harp fanfare!
    duckMusic(0, 1.9, 0.22);
    noiseBurst(0.42, { filterFreq: 320, filterEnd: 1800, q: 2.0, vol: 0.18, delay: 0, type: 'bandpass', attack: 0.15 });
    tone(140, 0.38, { type: 'sine', vol: 0.14, delay: 0, freqEnd: 420, attack: 0.12 });
    // Impact BANG at 0.42s!
    drumHit(82, 0.55, 0.44, 0.42);
    noiseBurst(0.45, { filterFreq: 2400, filterEnd: 650, q: 0.9, vol: 0.3, delay: 0.42, type: 'bandpass', attack: 0.005 });
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach((f, i) => {
      harpNote(f, 0.65, 0.09, 0.46 + i * 0.055);
    });
    brassNote(523.3, 0.55, 0.09, 0.52);
    brassNote(784, 0.6, 0.09, 0.58);
  },

  clashKing: () => {
    // Suspense rumble -> thunderous golden lightning strike + royal brass chord!
    duckMusic(0, 1.9, 0.2);
    drumHit(68, 0.36, 0.32, 0);
    tone(95, 0.36, { type: 'sawtooth', vol: 0.1, delay: 0, freqEnd: 146.8, filterFreq: 420, filterEnd: 1100 });
    // Thunderous BANG at 0.38s!
    drumHit(72, 0.62, 0.48, 0.38);
    noiseBurst(0.5, { filterFreq: 1800, filterEnd: 260, q: 0.85, vol: 0.34, delay: 0.38, type: 'lowpass', attack: 0.004 });
    sfx.slash(0.42);
    brassNote(146.8, 0.72, 0.12, 0.4);
    brassNote(220, 0.72, 0.11, 0.42);
    brassNote(293.7, 0.72, 0.1, 0.44);
    brassNote(440, 0.75, 0.09, 0.48, null, true);
  },
};
