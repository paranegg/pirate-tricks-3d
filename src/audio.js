/* Audio engine: BGM (storm-in-a-teacup-a.mp3) with smooth ducking,
   sampled SFX clips from 2D Pirate Tricks, plus refined tactile WebAudio accents. */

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
};

let ctx = null;
let effectsGain = null;
let musicGain = null;
let duckGain = null;
let musicBuffer = null;
let musicSource = null;
let musicLoading = null;
let musicActive = false;
let musicFailed = false;
let duckUntil = 0;

const clipBuffers = new Map();

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      effectsGain = ctx.createGain();
      musicGain = ctx.createGain();
      duckGain = ctx.createGain();
      effectsGain.connect(ctx.destination);
      musicGain.connect(duckGain).connect(ctx.destination);
      ctx.addEventListener('statechange', syncMusic);
      updateLevels();
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    syncMusic();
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
}

export function updateLevels() {
  saveSetting('pirate3d_music', prefs.music ? 'on' : 'off');
  saveSetting('pirate3d_music_volume', prefs.musicVolume);
  saveSetting('pirate3d_sound', prefs.effects ? 'on' : 'off');
  saveSetting('pirate3d_effects_volume', prefs.effectsVolume);
  if (prefs.music) musicFailed = false;
  if (!ctx || !effectsGain) return;
  const now = ctx.currentTime;
  effectsGain.gain.setTargetAtTime(prefs.effects ? prefs.effectsVolume / 100 : 0, now, 0.015);
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setTargetAtTime(prefs.music ? prefs.musicVolume / 100 : 0, now, 0.03);
  syncMusic();
}

function duckMusic(start, duration) {
  if (!musicSource || !prefs.music || !prefs.effectsVolume || !duckGain) return;
  const g = duckGain.gain;
  if (start >= duckUntil) {
    g.setValueAtTime(1, start);
    g.linearRampToValueAtTime(0.45, start + 0.05);
  } else {
    g.cancelScheduledValues(duckUntil);
  }
  duckUntil = Math.max(duckUntil, start + duration);
  g.setValueAtTime(0.45, duckUntil);
  g.linearRampToValueAtTime(1, duckUntil + 0.28);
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
  if (duck) duckMusic(start, buf.duration);
  return buf.duration;
}

// Soft procedural accents routed through effectsGain
function oscTone(freq, dur, type = 'sine', vol = 0.14, delay = 0, freqEnd = null) {
  if (!prefs.effects || !ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(effectsGain);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, filterFreq, q = 1, vol = 0.3, delay = 0, type = 'lowpass') {
  if (!prefs.effects || !ctx || ctx.state !== 'running') return;
  const sr = ctx.sampleRate;
  const len = Math.max(256, Math.floor(sr * dur));
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const env = Math.pow(1 - i / len, 2.4);
    d[i] = (Math.random() * 2 - 1) * env;
  }
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  f.type = type;
  f.frequency.value = filterFreq;
  f.Q.value = q;
  g.gain.value = vol;
  s.buffer = buf;
  s.connect(f).connect(g).connect(effectsGain);
  s.start(ctx.currentTime + delay);
}

export const sfx = {
  select: () => oscTone(620, 0.045, 'triangle', 0.07, 0, 740),
  bid: () => {
    oscTone(440, 0.07, 'triangle', 0.08, 0, 520);
    playClip('tap', 0, 0.55);
  },
  deal: (delay = 0) => {
    playClip('tap', delay, 0.5);
    noiseBurst(0.06, 2200, 1.2, 0.08, delay, 'bandpass');
  },
  cardLand: (heavy = false) => {
    playClip('tap', 0, heavy ? 1.0 : 0.8);
    noiseBurst(heavy ? 0.14 : 0.08, heavy ? 520 : 820, 1, heavy ? 0.45 : 0.25);
    if (heavy) oscTone(115, 0.16, 'sine', 0.22, 0, 46);
  },
  slash: (delay = 0) => {
    noiseBurst(0.14, 2800, 2.2, 0.22, delay, 'bandpass');
    oscTone(880, 0.1, 'sawtooth', 0.05, delay, 260);
  },
  coin: (delay = 0) => {
    oscTone(1318, 0.12, 'sine', 0.08, delay);
    oscTone(1760, 0.18, 'sine', 0.07, delay + 0.05);
  },
  pir: () => {
    playClip('pir', 0, 1.0, true);
    sfx.slash(0.14);
  },
  sk: () => {
    playClip('sk', 0, 1.0, true);
    oscTone(92, 0.45, 'sawtooth', 0.11, 0, 58);
  },
  mer: () => {
    playClip('mer', 0, 1.0, true);
    noiseBurst(0.25, 1600, 0.9, 0.14, 0.04, 'bandpass');
  },
  tig: (as) => {
    if (as === 'pir') {
      playClip('pir', 0, 0.9, true);
      oscTone(155, 0.28, 'sawtooth', 0.12, 0, 95);
    } else {
      oscTone(180, 0.2, 'sawtooth', 0.09, 0, 110);
      [392, 349, 311].forEach((f, i) => oscTone(f, 0.14, 'triangle', 0.07, 0.28 + i * 0.1));
    }
  },
  esc: () => {
    noiseBurst(0.18, 1200, 1.0, 0.12, 0, 'bandpass');
    [440, 392, 349].forEach((f, i) => oscTone(f, 0.15, 'triangle', 0.07, i * 0.11));
  },
  trickWin: (mine = false) => {
    const notes = mine ? [523, 659, 784, 1047] : [440, 554, 659];
    notes.forEach((f, i) => oscTone(f, 0.18, 'triangle', mine ? 0.1 : 0.06, i * 0.07));
  },
  roundHit: () => [523, 659, 784, 1047].forEach((f, i) => oscTone(f, 0.24, 'triangle', 0.11, i * 0.085)),
  roundMiss: () => [370, 330, 277].forEach((f, i) => oscTone(f, 0.26, 'sawtooth', 0.055, i * 0.11)),
  // Mood accents for situational special-card animations
  gulp: (delay = 0) => {
    oscTone(330, 0.09, 'sine', 0.09, delay, 520);
    oscTone(260, 0.12, 'sine', 0.07, delay + 0.12, 180);
  },
  dumped: () => {
    playClip('tap', 0, 0.6);
    [294, 277, 262, 233].forEach((f, i) => oscTone(f, i === 3 ? 0.34 : 0.15, 'triangle', 0.06, i * 0.13, i === 3 ? 210 : null));
  },
  tremble: () => {
    for (let i = 0; i < 6; i++) oscTone(i % 2 ? 196 : 185, 0.07, 'square', 0.03, i * 0.075);
  },
  shrink: (delay = 0) => {
    oscTone(880, 0.55, 'triangle', 0.08, delay, 110);
    noiseBurst(0.3, 900, 1.1, 0.08, delay + 0.1, 'bandpass');
  },
  bow: (delay = 0) => oscTone(392, 0.16, 'triangle', 0.06, delay, 262),
  target: () => [784, 988, 1175].forEach((f, i) => oscTone(f, 0.16, 'sine', 0.08, i * 0.06)),
  bust: () => {
    oscTone(220, 0.4, 'sawtooth', 0.06, 0, 98);
    noiseBurst(0.35, 400, 0.8, 0.12, 0.05);
  },
};
