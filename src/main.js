/* Main entry: connects 3D Captain's Cabin Scene, Illustrated 3D/2D Cards,
   Custom VFX, Solo/Multiplayer Session, Audio, and Hybrid 2D Fanned Hand + Drag-to-Play. */

import * as THREE from 'three';
import { SK, SUIT_IC, SUIT_NAME, SPECIAL_META } from './engine.js';
import { prefs, unlockAudio, setMusicActive, updateLevels, sfx } from './audio.js';
import { loadCardAssets, setMaxAnisotropy, getCardURL, makeCardMesh, setCardVisualState, releaseCardMesh } from './cards.js';
import { createScene, easeOut, easeInOut, lin } from './scene.js';
import { createVfx } from './vfx.js';
import { createSession, loadSavedRoom } from './network.js';
import { entryMood, trickEvents } from './moods.js';
import { pickSubtitle } from './subtitles.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const params = new URLSearchParams(location.search);
const SPEED = params.get('fast') ? 0.2 : 1;
const AUTO = !!params.get('auto');
const LS_NAME = 'pirate3d_name';
const LS_FX = 'pirate3d_fx_mode';

const FX_MODES = ['full', 'fast', 'off'];
const FX_LABELS = { full: '연출: 풀', fast: '연출: 빠름', off: '연출: 끄기' };
let fxMode = FX_MODES.includes(localStorage.getItem(LS_FX)) ? localStorage.getItem(LS_FX) : 'full';

// --- 3D Scene & VFX ---
const sceneApi = createScene($('#scene-canvas'), () => SPEED);
setMaxAnisotropy(sceneApi.renderer.capabilities.getMaxAnisotropy());
const { world, camera, TABLE_Y, tween, onFrame, createSeatMedallion, updateSeatChips, disposeSeatMedallion } = sceneApi;
const vfx = createVfx(sceneApi, $('#fx-banner'));
sceneApi.setDemandFn(() => (
  vfx.isBusy()
  || !!dragGhost
  || (!!view && view.phase === 'play' && view.turn === view.you && !sceneApi.isMobile)
));

// --- State ---
let view = null;
let sessionMode = 'home';
let noticeText = '';
let selectedCardId = null;
let tigPendingId = null;
let dealtRound = null;
let wasMyTurn = false;
let lastPhase = null;
let lastBidsIn = [];
let resolvedTrickKey = null;

// Active 3D table entities
let castKey = '';
let medallions = [];
let seatLabels = [];
let tableCards = new Map(); // cardId -> { mesh, seat, card, tig, to, baseYaw, beaten }
let pendingAnims = [];
let trickSweepPromise = null;
let dragGhost = null;
let lastDropPoint = null;

// Resolve after `p`, or after `ms` at the latest (a hidden tab pauses the
// render loop, so animation promises must never be able to stall the table).
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((r) => setTimeout(r, ms * SPEED))]);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SPEED));

function buzz(ms) {
  try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch {}
}

// --- Screen Wake Lock (prevents phone sleep during active games / online lobby) ---
let wakeLock = null;
let wantWakeLock = false;
async function keepAwake() {
  wantWakeLock = true;
  if (wakeLock || document.hidden || !navigator.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {}
}
function releaseWakeLock() {
  wantWakeLock = false;
  try { wakeLock?.release(); } catch {}
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && wantWakeLock) keepAwake();
});

// --- Seat Geometry (always places `view.you` at bottom center facing camera) ---
function seatAngle(seat, you, n) {
  const k = (seat - you + n) % n;
  return (2 * Math.PI * k) / n;
}
function seatPos(seat, r, y = 0, you = view?.you ?? 0, n = view?.n ?? 4) {
  const th = seatAngle(seat, you, n);
  return new THREE.Vector3(-r * Math.sin(th), y, r * Math.cos(th));
}
function seatMedallionPos(seat) {
  return seatPos(seat, 2.08, TABLE_Y + 0.045);
}
function seatLabelAnchor(seat) {
  return compactLabels ? seatPos(seat, 3.05, TABLE_Y + 0.55) : seatPos(seat, 2.72, TABLE_Y + 0.72);
}

// Many players on a narrow screen: one-line seat tags pushed off the felt.
let compactLabels = false;
function updateCompactLabels() {
  const n = view?.n ?? 0;
  const w = window.innerWidth;
  compactLabels = (n >= 6 && w < 760) || (n >= 5 && w < 420);
  $('#seat-labels').classList.toggle('compact', compactLabels);
}

// Push overlapping seat tags apart (boxes are bottom-centre anchored).
function relaxLabels(items, w, h, topSafe, botSafe) {
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        const A = items[a];
        const B = items[b];
        const ox = (A.w + B.w) / 2 + 4 - Math.abs(A.x - B.x);
        const oy = (A.h + B.h) / 2 + 4 - Math.abs((A.y - A.h / 2) - (B.y - B.h / 2));
        if (ox <= 0 || oy <= 0) continue;
        const dy = oy;
        moved = true;
        const upper = A.y <= B.y ? A : B;
        const lower = upper === A ? B : A;
        upper.y -= dy / 2;
        lower.y += dy / 2;
      }
    }
    for (const it of items) {
      it.x = Math.max(it.w / 2 + 4, Math.min(w - it.w / 2 - 4, it.x));
      it.y = Math.max(topSafe + it.h, Math.min(botSafe, it.y));
    }
    if (!moved) break;
  }
}

// --- Frame Loop Hook: Medallion Animation, Leading Card Halo Pulse, Projected Seat Labels ---
const proj = new THREE.Vector3();
onFrame((dt, t) => {
  if (!view) return;
  const activeSeat = view.phase === 'play' ? view.turn : -1;
  medallions.forEach((m, i) => {
    if (!m) return;
    const u = m.userData;
    const active = i === activeSeat;
    u.ring.visible = active;
    if (active) {
      u.ring.scale.setScalar(1 + Math.sin(t * 5.5) * 0.11);
      u.ringMat.opacity = 0.55 + Math.sin(t * 5.5) * 0.3;
    }
    u.disc.rotation.y = active ? t * 1.4 : 0;
  });

  // Pulse leading card halo smoothly
  for (const rec of tableCards.values()) {
    const u = rec.mesh?.userData;
    if (u?.leading) {
      u.haloMat.opacity = 0.58 + Math.sin(t * 5) * 0.25;
    }
  }

  // Project 3D seat anchors onto 2D overlay badges
  const w = window.innerWidth;
  const h = window.innerHeight;
  const hudBottom = $('#hud-top').getBoundingClientRect().bottom || 60;
  const topSafe = Math.max(56, hudBottom + 6);
  const botSafe = Math.max(165, h - 180);
  const items = [];
  view.players.forEach((p, i) => {
    const lab = seatLabels[i];
    if (!lab || i === view.you) return;
    proj.copy(seatLabelAnchor(i));
    world.localToWorld(proj);
    proj.project(camera);
    items.push({
      lab,
      x: (proj.x * 0.5 + 0.5) * w,
      y: (-proj.y * 0.5 + 0.5) * h,
      w: lab.offsetWidth || 120,
      h: lab.offsetHeight || 40,
    });
  });
  relaxLabels(items, w, h, topSafe, botSafe);
  for (const it of items) {
    it.lab.style.transform = `translate(${it.x.toFixed(1)}px,${it.y.toFixed(1)}px) translate(-50%,-100%)`;
  }
});

// --- Build / Clear 3D Cast & Table Cards ---
function clearTableCards() {
  for (const rec of tableCards.values()) releaseCardMesh(rec.mesh);
  tableCards.clear();
}

function clearCast() {
  medallions.forEach((m) => disposeSeatMedallion(m));
  medallions = [];
  $('#seat-labels').innerHTML = '';
  seatLabels = [];
  castKey = '';
  clearTableCards();
}

function ensureCast(v) {
  const key = v.you + '|' + v.players.map((p) => p.name).join(',');
  if (key === castKey) {
    v.players.forEach((_, i) => updateSeatChips(medallions[i], v.won[i]));
    return;
  }
  clearCast();
  castKey = key;
  const labelHost = $('#seat-labels');
  v.players.forEach((p, i) => {
    const med = createSeatMedallion(i, p.name);
    const pos = seatMedallionPos(i);
    med.position.copy(pos);
    med.userData.baseY = pos.y;
    world.add(med);
    medallions[i] = med;
    updateSeatChips(med, v.won[i]);

    const lab = document.createElement('div');
    lab.className = 'seat-tag';
    lab.innerHTML = '<div class="seat-bub"></div><div class="seat-card"><div class="seat-name"></div><div class="seat-meta"></div></div>';
    if (i === v.you) lab.style.display = 'none';
    labelHost.appendChild(lab);
    seatLabels[i] = lab;
  });
}

function saySeat(seat, text, ms = 1350) {
  const lab = seatLabels[seat];
  if (!lab || seat === view?.you) return;
  const b = lab.querySelector('.seat-bub');
  if (!b) return;
  b.textContent = text;
  b.classList.add('on');
  clearTimeout(lab._bt);
  lab._bt = setTimeout(() => b.classList.remove('on'), ms * SPEED);
}

function bounceMedallion(seat, celebrate = false) {
  const m = medallions[seat];
  if (!m) return;
  const y0 = m.userData.baseY;
  tween(0.68, (k) => {
    m.position.y = y0 + Math.abs(Math.sin(k * Math.PI * 2.5)) * 0.34 * (1 - k * 0.5);
  }, lin).then(() => { m.position.y = y0; });
  if (celebrate) vfx.medallionCheer(m.position);
}

// --- 3D Table Card Spawning & Beaten Choreography ---
function updateLeadingStates(v) {
  const leadingSeat = v.trick.length ? v.trick[SK.trickWinner(v.trick)].seat : -1;
  for (const rec of tableCards.values()) {
    const isLeading = rec.seat === leadingSeat;
    const isBeaten = !isLeading && v.trick.length > 1;
    const changed = rec.beaten !== isBeaten;
    rec.beaten = isBeaten;
    setCardVisualState(rec.mesh, { leading: isLeading, beaten: isBeaten });

    // Smoothly shrink & slightly nudge back beaten cards in 3D while keeping them readable
    if (changed && rec.landed) {
      const targetScale = isBeaten ? 0.9 : 1.0;
      const startScale = rec.mesh.scale.x;
      const startPos = rec.mesh.position.clone();
      const nudgeDir = seatPos(rec.seat, 1, 0, v.you, v.n).normalize();
      const targetPos = rec.to.clone().addScaledVector(nudgeDir, isBeaten ? 0.1 : 0);
      tween(0.28, (k) => {
        rec.mesh.scale.setScalar(startScale + (targetScale - startScale) * k);
        rec.mesh.position.lerpVectors(startPos, targetPos, k);
      }, easeOut);
    }
  }
}

function spawnTableCard(play, v, orderIdx) {
  const { seat, card, tig } = play;
  const mesh = makeCardMesh(card, tig);
  const tiltSeed = ([...String(card.id)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 9) - 4;

  // Always orient table cards upright toward the player's camera with only a subtle organic tilt,
  // and prop far cards gently upward toward the camera to eliminate perspective foreshortening!
  const baseYaw = tiltSeed * 0.022;
  const playRadius = v.n <= 5 ? 1.06 : 1.18;
  const to = seatPos(seat, playRadius, TABLE_Y + 0.03 + orderIdx * 0.015, v.you, v.n);
  const farFactor = Math.max(0, Math.min(1, (1.2 - to.z) / 2.4)); // 0 near player, 1 at far side
  const propPitch = 0.14 + farFactor * 0.24; // ~8° near player, ~22° across the table
  to.y += Math.sin(propPitch) * 0.56;

  const isMe = seat === v.you;
  let from;
  if (isMe && lastDropPoint) {
    from = new THREE.Vector3(lastDropPoint.x, TABLE_Y + 1.35, lastDropPoint.z + 1.4);
    lastDropPoint = null;
  } else if (isMe) {
    from = new THREE.Vector3(0, TABLE_Y + 1.4, 4.1);
  } else {
    from = seatPos(seat, 3.0, TABLE_Y + 1.25, v.you, v.n);
  }

  mesh.position.copy(from);
  const rx0 = isMe ? -0.9 : 0.8;
  const rx1 = -Math.PI / 2 + propPitch;
  const yaw0 = baseYaw + (isMe ? 0 : 0.35);
  mesh.rotation.set(rx0, yaw0, 0);
  world.add(mesh);

  const rec = { mesh, seat, card, tig, to, baseYaw, beaten: false, landed: false };
  tableCards.set(card.id, rec);

  const isHeavy = card.t === 'sk' || card.t === 'pir' || (card.t === 'tig' && tig === 'pir');
  const flyDur = isHeavy ? 0.42 : 0.36;

  const landPromise = tween(flyDur, (k) => {
    mesh.position.lerpVectors(from, to, k);
    mesh.position.y += Math.sin(k * Math.PI) * (isHeavy ? 1.1 : 0.78);
    mesh.rotation.x = rx0 + (rx1 - rx0) * k;
    mesh.rotation.y = yaw0 + (baseYaw - yaw0) * k;
    mesh.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.14);
  }, easeOut).then(() => {
    rec.landed = true;
    mesh.position.copy(to);
    mesh.rotation.set(rx1, baseYaw, 0);
    mesh.scale.setScalar(rec.beaten ? 0.9 : 1.0);
    sfx.cardLand(isHeavy);
    const isBonus14 = card.t === 's' && card.n === 14;
    vfx.cardImpact(to, isBonus14, card.suit === 'b');
    if (view) updateLeadingStates(view);
  });

  let fullAnim = landPromise;
  if (card.t !== 's') {
    const mood = entryMood(v.trick.slice(0, orderIdx), play, moodContext(v));
    rec.mood = mood;
    const seed = `${v.round}:${v.trick.length}:${play.seat}:${card.id}:${mood}`;
    fullAnim = landPromise.then(() => vfx.runSpecial(card.t, to, tig, fxMode, mood, {
      seed,
      onHunt: () => flinchKing(),
    }));
  }
  pendingAnims.push(fullAnim);
  fullAnim.finally(() => {
    pendingAnims = pendingAnims.filter((p) => p !== fullAnim);
  });
}

// Bids and tricks won as they stood while the current trick was being played.
// In the trickEnd view the winner's count already includes this trick.
function moodContext(v) {
  const won = v.won.slice();
  if (v.phase === 'trickEnd' && v.trickWinner != null) won[v.trickWinner] = Math.max(0, won[v.trickWinner] - 1);
  return { n: v.n, bids: v.bids, won };
}

// The Pirate King card on the table flinches when a mermaid comes for him.
function flinchKing() {
  const rec = [...tableCards.values()].find((r) => r.card.t === 'sk');
  if (!rec) return;
  const m = rec.mesh;
  const z0 = m.rotation.z;
  tween(0.5, (k) => {
    m.rotation.z = z0 + Math.sin(k * Math.PI * 6) * 0.12 * (1 - k);
    m.scale.setScalar(1 - Math.sin(k * Math.PI) * 0.12);
  }, lin).then(() => { m.rotation.z = z0; });
}

function recAt(trick, idx) {
  const play = trick[idx];
  return play ? tableCards.get(play.card.id) : null;
}

function medallionPos(seat) {
  return medallions[seat]?.position.clone() ?? seatMedallionPos(seat);
}

// Squash a table card down (beaten / caught) in place.
function deflateCard(rec, to = 0.72, dur = 0.34) {
  if (!rec) return Promise.resolve();
  const m = rec.mesh;
  const s0 = m.scale.x;
  const y0 = m.position.y;
  return tween(dur, (k) => {
    m.scale.set(s0 + (to - s0) * k, s0 + (to * 0.82 - s0) * k, s0);
    m.position.y = y0 - 0.04 * k;
  }, easeOut);
}

// Situational trick-end beats: who got caught, who over-bid, who hit exactly.
async function playTrickOutcome(v, w) {
  const events = trickEvents(v.trick, { bids: v.bids, won: v.won }, w);
  if (!events.length) return;
  const showFx = fxMode !== 'off';
  const isMe = (seat) => seat === v.you;
  const who = (seat) => (isMe(seat) ? '내' : `${v.players[seat].name}`);

  const trickSeed = `${v.round}:${v.trick.map((p) => p.card.id).join('-')}`;
  for (const e of events) {
    if (!view || view.phase !== 'trickEnd') return;
    if (e.type === 'mermaidCatchesKing') {
      const sk = recAt(v.trick, e.skIdx);
      const mer = recAt(v.trick, e.winIdx);
      if (sk && mer) {
        deflateCard(sk, 0.52, 0.42);
        await vfx.clashMermaidKing(sk.to, mer.to, fxMode, trickSeed);
        if (showFx) vfx.coinsTo(sk.to, medallionPos(w), 6);
      } else {
        const [t1, t2] = pickSubtitle('clashMermaidKing', trickSeed);
        vfx.showBanner(t1, t2, '#85f2e6', 2300, true);
      }
    } else if (e.type === 'kingCatchesPirates') {
      const sk = recAt(v.trick, e.winIdx);
      const captured = e.pirIdxs
        .map((i) => recAt(v.trick, i))
        .filter(Boolean)
        .map((r) => ({ rec: r, pos: r.to, kind: r.card.t }));
      if (sk && captured.length) {
        captured.forEach((c) => deflateCard(c.rec, 0.58, 0.35));
        await vfx.clashKingPirates(sk.to, captured, fxMode, trickSeed);
        if (showFx) vfx.coinsTo(sk.to, medallionPos(w), Math.min(8, captured.length * 3));
      } else {
        const [t1, t2] = pickSubtitle('clashKingPirates', trickSeed);
        vfx.showBanner(`${t1} (+${30 * e.pirIdxs.length})`, t2, '#ffe07d', 2300, true);
      }
    } else if (e.type === 'overtaken') {
      if (showFx) {
        const sadKey = { pir: 'pir-sad', tig: 'tig-sad', mer: 'mer-sad' };
        const r0 = recAt(v.trick, e.idxs[0]);
        if (r0 && sadKey[r0.card.t]) vfx.popStandee(sadKey[r0.card.t], r0.to, { scale: 0.72, motion: 'sad', hold: 0.85, mode: fxMode });
        e.idxs.forEach((i) => {
          const r = recAt(v.trick, i);
          deflateCard(r, 0.78, 0.3);
          if (r) vfx.particleBurst(r.to.clone().add(new THREE.Vector3(0, 0.25, 0)), 'mist', 4, {
            color: 0xb9b4aa, speed: 0.6, up: 0.6, size: 0.35, gravity: 0.2, additive: false, opacity: 0.45, life: 0.6,
          });
        });
        await sleep(fxMode === 'full' ? 850 : 300);
      }
    } else if (e.type === 'allEscape') {
      const r = recAt(v.trick, e.idx);
      const [t1, t2] = pickSubtitle('allEscape', trickSeed);
      if (showFx && r) vfx.popStandee('esc-panic', r.to, { scale: 0.8, motion: 'panic', hold: 1.05, mode: fxMode });
      vfx.showBanner(t1, `${who(w)} — ${t2}`, '#8bf0cd', 2200);
      if (!isMe(w)) saySeat(w, '어... 내가?!', 1600);
      await sleep(fxMode === 'full' ? 1300 : 400);
    } else if (e.type === 'exact') {
      if (showFx) vfx.targetHit(medallionPos(e.seat));
      const wr = recAt(v.trick, SK.trickWinner(v.trick));
      if (showFx && wr) {
        if (wr.card.t === 'pir') await vfx.popStandee('pir-cheer', wr.to, { scale: 0.8, motion: 'joy', hold: 0.95, mode: fxMode });
        else if (wr.card.t === 'esc') await vfx.popStandee('esc-joy', wr.to, { scale: 0.8, motion: 'joy', hold: 0.95, mode: fxMode });
        else if (wr.card.t === 'mer') await vfx.popStandee('mer-joy', wr.to, { scale: 0.8, motion: 'joy', hold: 0.95, mode: fxMode });
      }
      if (isMe(e.seat)) vfx.showBanner('🎯 예측 달성!', '이제부터는 지면 완벽합니다', '#9cffb8', 1900);
      else saySeat(e.seat, '🎯 딱 맞췄다!', 1500);
    } else if (e.type === 'bust' || e.type === 'zeroBust') {
      const zero = e.type === 'zeroBust';
      if (showFx) vfx.bustCloud(medallionPos(e.seat), zero);
      const text = zero ? '💥 0 예측이 깨졌다...' : '💥 예측 초과...';
      if (isMe(e.seat)) vfx.showBanner(text, zero ? '이번 라운드는 큰 감점!' : '원치 않는 트릭을 가져왔다', '#9fb3c8', 1900);
      else saySeat(e.seat, text, 1500);
    }
  }
}

function triggerTrickEndSweep(v) {
  const key = `${v.round}:${v.trick.map((p) => p.card.id).join(',')}`;
  if (resolvedTrickKey === key) return;
  resolvedTrickKey = key;

  const w = v.trickWinner;
  const bonus = v.trickBonus;
  const p = (async () => {
    await Promise.all(pendingAnims.slice());
    await new Promise((r) => setTimeout(r, 380 * SPEED));
    if (!view || view.phase !== 'trickEnd') return;

    const winRec = [...tableCards.values()].find((r) => r.seat === w);
    if (winRec) {
      vfx.trickWinBurst(winRec.to, bonus > 0);
      tween(0.32, (k) => {
        winRec.mesh.position.y = winRec.to.y + Math.sin(k * Math.PI) * 0.18;
      }, easeOut);
    }
    sfx.trickWin(w === v.you);
    bounceMedallion(w, true);
    if (w !== v.you) saySeat(w, bonus ? `보너스 +${bonus}!` : '내 트릭!', 1300);

    await sleep(360);
    await withTimeout(playTrickOutcome(v, w), 6200);
    await sleep(460);
    if (!view || view.phase !== 'trickEnd') return;

    const dest = w === v.you
      ? new THREE.Vector3(0, TABLE_Y + 0.8, 4.8)
      : seatPos(w, 3.25, TABLE_Y + 0.85, v.you, v.n);

    const recs = [...tableCards.values()];
    await Promise.all(recs.map((rec, i) => {
      const p0 = rec.mesh.position.clone();
      return tween(0.42 + i * 0.03, (k) => {
        rec.mesh.position.lerpVectors(p0, dest, k);
        rec.mesh.position.y += Math.sin(k * Math.PI) * 0.45;
        rec.mesh.scale.setScalar(Math.max(0.05, (rec.beaten ? 0.87 : 1) * (1 - k * 0.72)));
      }, easeInOut).then(() => {
        releaseCardMesh(rec.mesh);
        tableCards.delete(rec.card.id);
      });
    }));
  })();

  trickSweepPromise = p;
  p.finally(() => {
    if (trickSweepPromise === p) trickSweepPromise = null;
    session.trickAnimDone(key);
  });
}

// --- Session Controller ---
const session = createSession({
  getSpeed: () => SPEED,
  waitBeforeBotTurn: async () => {
    if (pendingAnims.length) await withTimeout(Promise.all(pendingAnims.slice()), 4800);
  },
  waitBeforeFinishTrick: async () => {
    if (trickSweepPromise) await withTimeout(trickSweepPromise, 10500);
    else if (pendingAnims.length) await withTimeout(Promise.all(pendingAnims.slice()), 4800);
  },
  onStatusMsg: (msg) => {
    noticeText = msg;
    const el = $('#title-notice');
    if (el) el.textContent = msg;
  },
  onHome: (msg, lastCode) => {
    view = null;
    sessionMode = 'home';
    noticeText = msg || '';
    selectedCardId = null;
    tigPendingId = null;
    dealtRound = null;
    lastPhase = null;
    resolvedTrickKey = null;
    clearCast();
    setMusicActive(false);
    releaseWakeLock();
    hidePopups();
    closeModal();
    $('#hud-top').classList.remove('on');
    $('#status-bar').classList.remove('on');
    $('#hand-dock').innerHTML = '';
    lastHandSignature = '';
    $('#lobby-overlay').classList.remove('on');
    $('#title-overlay').classList.add('on');
    if (lastCode) $('#inp-code').value = lastCode;
    $('#title-notice').textContent = noticeText;
  },
  onLobby: (lv, m, msg) => {
    view = null;
    sessionMode = m;
    noticeText = msg || '';
    setMusicActive(false);
    keepAwake();
    hidePopups();
    closeModal();
    $('#hud-top').classList.remove('on');
    $('#status-bar').classList.remove('on');
    $('#hand-dock').innerHTML = '';
    lastHandSignature = '';
    $('#title-overlay').classList.remove('on');
    renderLobby(lv, m);
    $('#lobby-overlay').classList.add('on');
  },
  onState: (v, m, msg) => {
    sessionMode = m;
    noticeText = msg || '';
    $('#title-overlay').classList.remove('on');
    $('#lobby-overlay').classList.remove('on');
    $('#hud-top').classList.add('on');
    setMusicActive(true);
    keepAwake();
    applyGameState(v);
  },
});

// --- Apply State & Sync 3D + 2D HUD ---
function applyGameState(v) {
  const prevRound = view?.round ?? null;
  const prevIds = new Set(view?.trick.map((p) => p.card.id) ?? []);
  view = v;

  ensureCast(v);

  // Clean table if new round or new trick cleared trick array
  if (prevRound !== v.round || (v.trick.length === 0 && tableCards.size > 0)) {
    clearTableCards();
    resolvedTrickKey = null;
  }

  // Bid chimes & bubbles
  if (v.phase === 'bid') {
    if (lastPhase !== 'bid') lastBidsIn = v.bidsIn.slice();
    v.bidsIn.forEach((done, i) => {
      if (done && !lastBidsIn[i]) {
        if (i !== v.you) {
          sfx.bid();
          saySeat(i, '예측 완료', 900);
        }
      }
    });
    lastBidsIn = v.bidsIn.slice();
  } else if (lastPhase === 'bid' && v.phase === 'play') {
    // Bids revealed!
    v.players.forEach((_, i) => {
      if (i !== v.you) saySeat(i, `${v.bids[i]}승 예측!`, 1250);
    });
  }

  // Spawn newly played cards onto 3D table
  v.trick.forEach((play, idx) => {
    if (!tableCards.has(play.card.id) && !prevIds.has(play.card.id)) {
      spawnTableCard(play, v, idx);
    }
  });
  if (v.trick.length > 0) updateLeadingStates(v);

  // Trigger trick end celebration & sweep
  if (v.phase === 'trickEnd') {
    triggerTrickEndSweep(v);
  }

  // Sync HUD, seat tags, hand, modals
  updateHud(v);
  updateSeatLabels(v);
  const shouldDeal = v.phase === 'bid' && dealtRound !== v.round;
  if (shouldDeal) {
    dealtRound = v.round;
    v.hand.forEach((_, i) => { if (i < 8) sfx.deal(i * 0.065); });
  }
  renderHand(v, shouldDeal);
  syncActionPanels(v);

  // Round / game end recap modal
  if ((v.phase === 'roundEnd' || v.phase === 'end') && lastPhase !== v.phase) {
    showRoundResult(v);
  } else if (v.phase !== 'roundEnd' && v.phase !== 'end' && modalKind === 'round') {
    closeModal();
  }

  // Haptic cue on my turn
  const myTurn = v.phase === 'play' && v.turn === v.you;
  if (myTurn && !wasMyTurn) buzz(20);
  wasMyTurn = myTurn;
  lastPhase = v.phase;

  // Optional automated test driver (?auto=1)
  if (AUTO) runAutoStep(v);
}

function updateHud(v) {
  const me = v.you;
  const bidStr = v.bids[me] === null ? '예측 전' : `예측 <b>${v.bids[me]}</b> · 승 <b>${v.won[me]}</b>`;
  const ls = SK.leadSuit(v.trick);
  const leadHtml = ls ? `<span class="lead-chip">리드: ${SUIT_IC[ls]} ${SUIT_NAME[ls]}</span>` : '';
  const noticeHtml = noticeText ? `<span>· ${esc(noticeText)}</span>` : '';
  $('#hud-info').innerHTML =
    `<div><b>라운드 ${v.round}/10</b> · 손패 ${v.hs}장 · 점수 <b>${v.scores[me]}</b></div>` +
    `<div class="hud-sub"><span>${bidStr}</span>${leadHtml}${noticeHtml}</div>`;
}

function cardShortLabel(play) {
  if (!play) return '';
  const c = play.card;
  if (c.t === 's') return `${SUIT_IC[c.suit]} ${c.n}`;
  const meta = SPECIAL_META[c.t];
  if (c.t === 'tig') return `🦜 ${play.tig === 'pir' ? '해적' : '백기'}`;
  return `${meta.icon} ${meta.name}`;
}

function updateSeatLabels(v) {
  updateCompactLabels();
  const leadingSeat = v.trick.length ? v.trick[SK.trickWinner(v.trick)].seat : -1;
  const playBySeat = new Map(v.trick.map((p) => [p.seat, p]));
  v.players.forEach((p, i) => {
    const lab = seatLabels[i];
    if (!lab || i === v.you) return;
    const isTurn = v.phase === 'play' && v.turn === i;
    const isLeading = leadingSeat === i;
    const laid = playBySeat.get(i);
    lab.classList.toggle('active', isTurn);
    lab.classList.toggle('leading', isLeading);

    const nameEl = lab.querySelector('.seat-name');
    nameEl.textContent = p.name + (p.bot && !compactLabels ? ' 🤖' : '');
    if (laid) {
      const cb = document.createElement('span');
      cb.className = 'seat-card-chip' + (isLeading ? ' win' : '');
      cb.textContent = cardShortLabel(laid);
      nameEl.appendChild(cb);
    }
    if (isLeading) {
      const b = document.createElement('span');
      b.className = 'seat-badge';
      b.textContent = '우세';
      nameEl.appendChild(b);
    } else if (v.leader === i && v.phase !== 'end') {
      const b = document.createElement('span');
      b.className = 'seat-badge';
      b.textContent = '선';
      nameEl.appendChild(b);
    }

    const metaEl = lab.querySelector('.seat-meta');
    if (compactLabels) {
      if (v.phase === 'bid') metaEl.textContent = v.bidsIn[i] ? '예측 완료' : '고민 중';
      else {
        const cls = v.won[i] === v.bids[i] ? 'hit' : v.won[i] > v.bids[i] ? 'over' : '';
        metaEl.innerHTML = `<span class="${cls}">승 ${v.won[i]}/${v.bids[i]}</span> · ${v.scores[i]}점`;
      }
    } else if (v.phase === 'bid') {
      metaEl.textContent = (v.bidsIn[i] ? '예측 완료' : '고민 중...') + ` · ${v.counts[i]}장`;
    } else {
      const cls = v.won[i] === v.bids[i] ? 'hit' : v.won[i] > v.bids[i] ? 'over' : '';
      metaEl.innerHTML = `예측 ${v.bids[i]} · <span class="${cls}">승 ${v.won[i]}</span> · ${v.counts[i]}장 · ${v.scores[i]}점`;
    }
  });
}

function setStatus(text, isMine = false) {
  const el = $('#status-bar');
  el.textContent = text;
  el.classList.toggle('mine', isMine);
  el.classList.toggle('on', !!text);
}

function hidePopups() {
  $('#bid-panel').classList.remove('on');
  $('#tig-panel').classList.remove('on');
  $('#play-confirm').classList.remove('on');
}

function syncActionPanels(v) {
  const me = v.you;
  const bidPanel = $('#bid-panel');
  const tigPanel = $('#tig-panel');
  const playBtn = $('#play-confirm');

  if (!v.playable.includes(selectedCardId)) selectedCardId = null;

  if (v.phase === 'bid') {
    tigPendingId = null;
    tigPanel.classList.remove('on');
    playBtn.classList.remove('on');
    if (!v.bidsIn[me]) {
      setStatus(`손패를 보고 이번 라운드 승리 횟수를 예측하세요 (0~${v.hs})`, true);
      $('#bid-desc').textContent = `이번 라운드 손패는 ${v.hs}장입니다.`;
      const box = $('#bid-btns');
      box.innerHTML = '';
      for (let i = 0; i <= v.hs; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(i);
        b.onclick = () => {
          unlockAudio();
          sfx.bid();
          bidPanel.classList.remove('on');
          session.sendBid(i);
        };
        box.appendChild(b);
      }
      bidPanel.classList.add('on');
    } else {
      bidPanel.classList.remove('on');
      const done = v.bidsIn.filter(Boolean).length;
      setStatus(`내 예측: ${v.bids[me]}승 · 다른 선장 기다리는 중 (${done}/${v.n})`, false);
    }
    return;
  }

  bidPanel.classList.remove('on');

  if (v.phase === 'play') {
    const isMyTurn = v.turn === me;
    if (!isMyTurn) {
      tigPendingId = null;
      tigPanel.classList.remove('on');
      playBtn.classList.remove('on');
      setStatus(`${v.players[v.turn].name} 님의 차례...`, false);
    } else {
      tigPanel.classList.toggle('on', !!tigPendingId);
      playBtn.classList.toggle('on', !!selectedCardId && !tigPendingId);
      setStatus('내 차례! 카드를 테이블로 드래그하거나 두 번 탭하세요', true);
    }
    return;
  }

  tigPendingId = null;
  tigPanel.classList.remove('on');
  playBtn.classList.remove('on');

  if (v.phase === 'trickEnd') {
    const w = v.trickWinner;
    const who = w === me ? '내가' : `${v.players[w].name} 님이`;
    setStatus(`${who} 트릭 승리!` + (v.trickBonus ? ` (보너스 +${v.trickBonus})` : ''), w === me);
  } else {
    setStatus('', false);
  }
}

// --- 2D Fanned Hand & Drag-to-Play onto 3D Table ---
function clearDragGhost() {
  if (dragGhost) {
    dragGhost.remove();
    dragGhost = null;
  }
  $('#drop-hint').classList.remove('on');
}

let lastHandSignature = '';
let lastDockSize = { w: 0, h: 0 };

function layoutHand(instant = false) {
  const dock = $('#hand-dock');
  const cards = [...dock.children];
  const n = cards.length;
  if (!n) return;
  const W = dock.clientWidth || window.innerWidth;
  const H = dock.clientHeight || 160;
  lastDockSize = { w: W, h: H };
  const cw = Math.min(114, (H - 18) / 1.4, Math.max(64, W / (n * 0.56 + 1.1)));
  dock.style.setProperty('--cw', cw.toFixed(1) + 'px');
  const step = n > 1 ? Math.min(cw * 0.8, (W - cw - 24) / (n - 1)) : 0;
  const total = (n - 1) * step + cw;
  const start = (W - total) / 2;
  const mid = (n - 1) / 2;
  const spread = n > 1 ? Math.min(4.2, 26 / Math.max(1, n - 1)) : 0;

  if (instant) dock.classList.add('no-trans');
  cards.forEach((el, i) => {
    const sel = el.dataset.id === selectedCardId;
    const off = i - mid;
    const x = start + i * step;
    const arcY = n > 2 ? Math.pow(off / Math.max(mid, 1), 2) * 14 : 0;
    const y = sel ? -32 : arcY;
    const rot = sel ? 0 : off * spread;
    const sc = sel ? 1.12 : 1;
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc})`;
    el.style.zIndex = sel ? '50' : String(i + 1);
  });
  if (instant) {
    void dock.offsetWidth;
    dock.classList.remove('no-trans');
  }
}

function attachHandCardEvents(el, cardId) {
  el.addEventListener('pointerdown', (e) => {
    if (el.disabled) return;
    startCardDrag(e, el, cardId);
  });
  el.addEventListener('keydown', (e) => {
    if (el.disabled) return;
    const dock = $('#hand-dock');
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      unlockAudio();
      if (selectedCardId === cardId) {
        tryPlayCard(cardId, true);
      } else {
        selectedCardId = cardId;
        sfx.select();
        renderHand(view, false, cardId);
        syncActionPanels(view);
      }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      const playableBtns = [...dock.querySelectorAll('.hcard.ok')];
      if (!playableBtns.length) return;
      e.preventDefault();
      const curIdx = playableBtns.indexOf(el);
      let nextIdx = curIdx;
      if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + playableBtns.length) % playableBtns.length;
      else if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % playableBtns.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = playableBtns.length - 1;
      playableBtns[nextIdx]?.focus();
    }
  });
}

function updateHandCardButton(el, c, myTurn, canPlay, isSel) {
  const cardLabel = c.t === 's' ? `${SUIT_NAME[c.suit]} ${c.n}` : (SPECIAL_META[c.t]?.name || c.t);
  el.classList.toggle('ok', canPlay);
  el.classList.toggle('dim', myTurn && !canPlay);
  el.classList.toggle('sel', isSel);
  el.disabled = !canPlay;
  el.setAttribute('aria-pressed', String(isSel));
  el.setAttribute('aria-label', canPlay
    ? `${cardLabel}${isSel ? ' (선택됨, 엔터로 내기)' : ' (낼 수 있음)'}`
    : `${cardLabel} (지금 낼 수 없음)`);
}

function renderHand(v, deal = false, focusCardId = null) {
  const dock = $('#hand-dock');
  const prevFocusId = focusCardId ?? (document.activeElement?.closest?.('.hcard')?.dataset?.id || null);
  const myTurn = v.phase === 'play' && v.turn === v.you;
  const okSet = new Set(myTurn ? v.playable : []);
  const sig = v.hand.map((c) => c.id).join(',');

  // Reconcile in-place when card list hasn't changed (prevents swooshing/jitter on every bot action!)
  if (!deal && sig === lastHandSignature && dock.children.length === v.hand.length) {
    v.hand.forEach((c, i) => {
      const el = dock.children[i];
      if (!el) return;
      const canPlay = myTurn && okSet.has(c.id);
      updateHandCardButton(el, c, myTurn, canPlay, c.id === selectedCardId);
    });
    layoutHand(false);
    if (prevFocusId && myTurn && okSet.has(prevFocusId)) {
      const target = dock.querySelector(`.hcard.ok[data-id="${CSS.escape(prevFocusId)}"]`);
      if (target) target.focus({ preventScroll: true });
    }
    return;
  }

  // Reuse existing DOM nodes for cards still in hand (smoothly closes the gap when 1 card is played)
  const existing = new Map();
  if (!deal) {
    for (const el of [...dock.children]) {
      if (el.dataset.id) existing.set(el.dataset.id, el);
    }
  }
  dock.innerHTML = '';
  lastHandSignature = sig;

  v.hand.forEach((c, i) => {
    const canPlay = myTurn && okSet.has(c.id);
    const isSel = c.id === selectedCardId;
    let el = existing.get(c.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'hcard';
      el.dataset.id = c.id;
      const img = new Image();
      img.src = getCardURL(c);
      img.alt = '';
      img.draggable = false;
      el.appendChild(img);
      attachHandCardEvents(el, c.id);
    }
    el.classList.remove('dragging-src');
    updateHandCardButton(el, c, myTurn, canPlay, isSel);
    if (deal) {
      el.classList.add('deal');
      const img = el.querySelector('img');
      if (img) img.style.animationDelay = (i * 45) + 'ms';
    } else {
      el.classList.remove('deal');
    }
    dock.appendChild(el);
  });

  // Place freshly dealt cards directly at their final fan coordinates (no horizontal fly-in!)
  layoutHand(deal || existing.size === 0);

  if (prevFocusId && myTurn && okSet.has(prevFocusId)) {
    const target = dock.querySelector(`.hcard.ok[data-id="${CSS.escape(prevFocusId)}"]`);
    if (target) target.focus({ preventScroll: true });
  }
}

function tryPlayCard(cardId, fromKeyboard = false) {
  if (!view || view.phase !== 'play' || view.turn !== view.you) return false;
  if (!view.playable.includes(cardId)) return false;
  const c = view.hand.find((x) => x.id === cardId);
  if (!c) return false;
  buzz(14);
  if (c.t === 'tig') {
    tigPendingId = cardId;
    selectedCardId = null;
    layoutHand();
    syncActionPanels(view);
    if (fromKeyboard) $('#tig-panel [data-tig="pir"]')?.focus();
    return true;
  }
  selectedCardId = null;
  session.sendPlay(cardId);
  return true;
}

function startCardDrag(e, el, cardId) {
  if (e.button !== undefined && e.button !== 0) return;
  unlockAudio();
  const sx = e.clientX;
  const sy = e.clientY;
  const home = el.getBoundingClientRect();
  let ghost = null;
  let moved = false;

  const isOverTable = (y) => y < window.innerHeight - $('#hand-dock').clientHeight - 12;

  const onMove = (ev) => {
    const dist = Math.hypot(ev.clientX - sx, ev.clientY - sy);
    if (!moved && dist < 10) return;
    if (!moved) {
      moved = true;
      clearDragGhost();
      ghost = el.cloneNode(true);
      ghost.className = 'drag-ghost';
      ghost.style.width = home.width + 'px';
      document.body.appendChild(ghost);
      dragGhost = ghost;
      el.classList.add('dragging-src');
    }
    const gx = ev.clientX - home.width / 2;
    const gy = ev.clientY - home.height / 2;
    const tilt = Math.max(-14, Math.min(14, (ev.clientX - sx) * 0.08));
    ghost.style.transform = `translate(${gx.toFixed(1)}px,${gy.toFixed(1)}px) rotate(${tilt.toFixed(1)}deg) scale(1.08)`;
    $('#drop-hint').classList.toggle('on', isOverTable(ev.clientY));
  };

  const finish = (ev, cancelled) => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onCancel);
    $('#drop-hint').classList.remove('on');

    if (!moved) {
      // Treat as a crisp tap: first tap selects, second tap plays
      if (selectedCardId === cardId) {
        tryPlayCard(cardId);
      } else {
        selectedCardId = cardId;
        sfx.select();
        renderHand(view, false);
        syncActionPanels(view);
      }
      return;
    }

    const dropped = !cancelled && isOverTable(ev.clientY);
    if (dropped) {
      const nx = ((ev.clientX / Math.max(1, window.innerWidth)) - 0.5) * 4.2;
      lastDropPoint = { x: nx, z: 1.5 };
      clearDragGhost();
      if (!tryPlayCard(cardId)) el.classList.remove('dragging-src');
      return;
    }

    // Spring ghost back smoothly
    const g = ghost;
    dragGhost = null;
    el.classList.remove('dragging-src');
    if (g && typeof g.animate === 'function') {
      const anim = g.animate(
        [{ transform: g.style.transform }, { transform: `translate(${home.left}px,${home.top}px) scale(1)` }],
        { duration: 180, easing: 'ease-out', fill: 'forwards' }
      );
      anim.onfinish = () => g.remove();
    } else if (g) {
      g.remove();
    }
  };

  const onUp = (ev) => finish(ev, false);
  const onCancel = (ev) => finish(ev, true);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onCancel);
}

// Confirm button & dual-mode card choice
$('#play-confirm').onclick = () => {
  if (selectedCardId) tryPlayCard(selectedCardId);
};
$('#tig-panel').addEventListener('click', (e) => {
  const v = e.target?.dataset?.tig;
  if (!v) return;
  const id = tigPendingId;
  tigPendingId = null;
  $('#tig-panel').classList.remove('on');
  if (v !== 'cancel' && id) session.sendPlay(id, v);
  else if (view) syncActionPanels(view);
});

// Keyboard Escape cancels selection / dual-mode choice / info modals
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (tigPendingId) {
    tigPendingId = null;
    $('#tig-panel').classList.remove('on');
    if (view) syncActionPanels(view);
  } else if (selectedCardId) {
    selectedCardId = null;
    if (view) {
      renderHand(view, false);
      syncActionPanels(view);
    }
  } else if (modalKind === 'score' || modalKind === 'audio') {
    closeModal();
  }
});

// --- Lobby Overlay ---
function renderLobby(lv, m) {
  const isHost = m === 'host';
  const link = `${location.origin}${location.pathname}?room=${lv.code}`;
  const mySeat = lv.seat ?? (isHost ? 0 : -1);
  $('#lobby-box').innerHTML = `
    <div class="brand-sub">ONLINE LOBBY</div>
    <h2>온라인 선장실</h2>
    <div class="room-code">${esc(lv.code)}</div>
    <div class="row" style="margin-bottom:8px">
      <input id="lobby-link" class="grow" readonly value="${esc(link)}" style="flex:1;min-width:160px">
      <button type="button" class="btn sec sm" id="btn-copy-link">링크 복사</button>
    </div>
    <div class="sub" style="margin-bottom:8px">친구에게 링크나 코드를 공유하세요 (현재 ${lv.players.length}/8명)</div>
    <ul class="plist">
      ${lv.players.map((p, i) => `
        <li>
          <span>${esc(p.name)}${p.host ? '<span class="tag host">방장</span>' : ''}${p.bot ? '<span class="tag">봇</span>' : ''}${i === mySeat ? '<span class="tag">나</span>' : ''}</span>
          ${isHost && !p.host ? `<button type="button" class="btn sec sm" data-kick="${i}">내보내기</button>` : ''}
        </li>`).join('')}
    </ul>
    ${isHost ? `
      <div class="row" style="margin:10px 0">
        <label for="lobby-bot-lv" style="font-size:13px;color:var(--muted)">봇 난이도</label>
        <select id="lobby-bot-lv" style="flex:1">
          ${['입문', '쉬움', '보통', '어려움', '전문가'].map((nm, i) => `<option value="${i + 1}" ${lv.botLevel === i + 1 ? 'selected' : ''}>${i + 1} · ${nm}</option>`).join('')}
        </select>
        <button type="button" class="btn sec sm" id="btn-add-bot" ${lv.players.length >= 8 ? 'disabled' : ''}>봇 추가</button>
      </div>
      <div class="row" style="margin-top:12px">
        <button type="button" class="btn sec" id="btn-lobby-leave">나가기</button>
        <button type="button" class="btn grow" id="btn-host-start" ${lv.players.length < 2 ? 'disabled' : ''}>⚓ 출항하기 (${lv.players.length}명)</button>
      </div>
    ` : `
      <div class="sub">방장이 게임을 시작하기를 기다리는 중...</div>
      <div class="row center"><button type="button" class="btn sec" id="btn-lobby-leave">나가기</button></div>
    `}
    <div class="notice">${esc(noticeText)}</div>
  `;

  $('#btn-copy-link').onclick = () => {
    const inp = $('#lobby-link');
    inp.select();
    (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject())
      .catch(() => document.execCommand('copy'));
    $('#btn-copy-link').textContent = '복사됨 ✓';
  };
  $('#btn-lobby-leave').onclick = () => session.leaveToHome();

  if (isHost) {
    $('#lobby-bot-lv').onchange = (e) => session.hostSetBotLevel(e.target.value);
    $('#btn-add-bot').onclick = () => session.hostAddBot();
    $('#btn-host-start').onclick = () => { unlockAudio(); session.hostStartGame(); };
    $('#lobby-box').querySelectorAll('[data-kick]').forEach((b) => {
      b.onclick = () => session.hostKick(Number(b.dataset.kick));
    });
  }
}

// --- Modals (Round Result / Scoreboard / Audio Settings) ---
let modalKind = null;
function openModal(html, kind) {
  modalKind = kind;
  $('#modal-box').innerHTML = html;
  $('#modal-overlay').classList.add('on');
}
function closeModal() {
  modalKind = null;
  $('#modal-overlay').classList.remove('on');
}

function showRoundResult(v) {
  const end = v.phase === 'end';
  const rr = v.roundResults;
  const mine = rr[v.you];
  const hit = mine.bid === mine.won;
  const rows = v.players
    .map((p, i) => ({ i, name: p.name, r: rr[i], s: v.scores[i] }))
    .sort((a, b) => (end ? b.s - a.s : a.i - b.i));

  if (end) {
    if (rows[0].i === v.you) sfx.roundHit();
    else sfx.roundMiss();
    bounceMedallion(rows[0].i, true);
  } else {
    if (hit) sfx.roundHit();
    else sfx.roundMiss();
    v.players.forEach((_, i) => { if (rr[i].ok) bounceMedallion(i, true); });
  }

  const canAdvance = sessionMode === 'solo' || sessionMode === 'host';
  openModal(`
    <h2>${end ? '🏆 최종 항해 결과' : `라운드 ${v.round} 정산`}</h2>
    <div class="sub">${end ? `${esc(rows[0].name)} 선장이 최종 우승!` : '예측을 맞히면 보너스까지 모두 획득합니다'}</div>
    <div class="recap">
      <div>
        <strong>${hit ? '예측 적중! 🎯' : '예측 빗나감'}</strong>
        <p>예측 ${mine.bid} · 획득 ${mine.won}${mine.bonus ? ` · 보너스 +${mine.bonus}` : ''} · 누적 ${v.scores[v.you]}점</p>
      </div>
      <span class="recap-delta ${mine.delta >= 0 ? 'pos' : 'neg'}">${mine.delta > 0 ? '+' : ''}${mine.delta}</span>
    </div>
    <table class="score-tbl">
      <tr><th>${end ? '순위' : ''}</th><th class="l">이름</th><th>예측/승</th><th>보너스</th><th>이번</th><th>합계</th></tr>
      ${rows.map((x, idx) => `
        <tr class="${x.i === v.you ? 'me' : ''}">
          <td>${end ? idx + 1 : ''}</td>
          <td class="l">${esc(x.name)}</td>
          <td>${x.r.bid}/${x.r.won} ${x.r.ok ? '✅' : '❌'}</td>
          <td>${x.r.bonus ? '+' + x.r.bonus : '–'}</td>
          <td class="${x.r.delta >= 0 ? 'pos' : 'neg'}">${x.r.delta > 0 ? '+' : ''}${x.r.delta}</td>
          <td><b>${x.s}</b></td>
        </tr>`).join('')}
    </table>
    <div class="row center" style="margin-top:16px">
      ${canAdvance
        ? `<button type="button" class="btn grow" id="btn-round-next">${end ? (sessionMode === 'solo' ? '다시 출항하기' : '로비로 돌아가기') : '다음 라운드'}</button>`
        : '<span class="sub" style="margin:0">방장이 다음 라운드를 시작하길 기다리는 중...</span>'}
      ${end ? '<button type="button" class="btn sec" id="btn-round-home">타이틀로</button>' : ''}
    </div>
  `, 'round');

  const nextBtn = $('#btn-round-next');
  if (nextBtn) {
    nextBtn.onclick = () => {
      closeModal();
      if (end) session.restartMatch();
      else session.nextRound();
    };
  }
  const homeBtn = $('#btn-round-home');
  if (homeBtn) homeBtn.onclick = () => session.leaveToHome();

  if (AUTO && nextBtn) setTimeout(() => nextBtn.click(), 350);
}

function showScoreboard() {
  if (!view) return;
  const v = view;
  openModal(`
    <h2>📜 라운드별 점수표</h2>
    <div class="sub">현재 ${v.round}라운드 진행 중</div>
    <table class="score-tbl">
      <tr><th class="l">이름</th>${v.hist.map((_, r) => `<th>R${r + 1}</th>`).join('')}<th>합계</th></tr>
      ${v.players.map((p, i) => `
        <tr class="${i === v.you ? 'me' : ''}">
          <td class="l">${esc(p.name)}</td>
          ${v.hist.map((h) => `<td class="${h[i] >= 0 ? 'pos' : 'neg'}">${h[i] > 0 ? '+' : ''}${h[i]}</td>`).join('')}
          <td><b>${v.scores[i]}</b></td>
        </tr>`).join('')}
    </table>
    <div class="row center" style="margin-top:14px">
      <button type="button" class="btn sec" id="btn-modal-close">닫기</button>
    </div>
  `, 'score');
  $('#btn-modal-close').onclick = closeModal;
}

function showAudioModal() {
  openModal(`
    <h2>🔊 소리 설정</h2>
    <div class="sub">배경음악과 효과음 볼륨을 조절하세요</div>
    <div class="audio-row">
      <label for="aud-bgm">배경음악</label>
      <input type="checkbox" id="aud-bgm" ${prefs.music ? 'checked' : ''}>
    </div>
    <div class="audio-row">
      <label for="aud-bgm-v">배경음악 볼륨 (<span id="aud-bgm-out">${prefs.musicVolume}%</span>)</label>
      <input type="range" id="aud-bgm-v" min="0" max="100" value="${prefs.musicVolume}">
    </div>
    <div class="audio-row">
      <label for="aud-sfx">효과음</label>
      <input type="checkbox" id="aud-sfx" ${prefs.effects ? 'checked' : ''}>
    </div>
    <div class="audio-row">
      <label for="aud-sfx-v">효과음 볼륨 (<span id="aud-sfx-out">${prefs.effectsVolume}%</span>)</label>
      <input type="range" id="aud-sfx-v" min="0" max="100" value="${prefs.effectsVolume}">
    </div>
    <div class="audio-row">
      <label for="aud-amb">밤바다 파도 환경음</label>
      <input type="checkbox" id="aud-amb" ${prefs.ambience ? 'checked' : ''}>
    </div>
    <div class="row center" style="margin-top:16px">
      <button type="button" class="btn" id="btn-modal-close">확인</button>
    </div>
  `, 'audio');

  $('#aud-bgm').onchange = (e) => { unlockAudio(); prefs.music = e.target.checked; updateLevels(); };
  $('#aud-bgm-v').oninput = (e) => { unlockAudio(); prefs.musicVolume = Number(e.target.value); $('#aud-bgm-out').textContent = prefs.musicVolume + '%'; updateLevels(); };
  $('#aud-sfx').onchange = (e) => { unlockAudio(); prefs.effects = e.target.checked; updateLevels(); };
  $('#aud-sfx-v').oninput = (e) => { unlockAudio(); prefs.effectsVolume = Number(e.target.value); $('#aud-sfx-out').textContent = prefs.effectsVolume + '%'; updateLevels(); };
  $('#aud-amb').onchange = (e) => { unlockAudio(); prefs.ambience = e.target.checked; updateLevels(); };
  $('#btn-modal-close').onclick = closeModal;
}

// --- Top HUD Controls ---
function updateFxBtn() {
  $('#btn-fx').textContent = FX_LABELS[fxMode];
}
updateFxBtn();

$('#btn-fx').onclick = () => {
  fxMode = FX_MODES[(FX_MODES.indexOf(fxMode) + 1) % FX_MODES.length];
  localStorage.setItem(LS_FX, fxMode);
  updateFxBtn();
};
$('#btn-score').onclick = showScoreboard;
$('#btn-audio').onclick = () => { unlockAudio(); showAudioModal(); };
$('#btn-exit').onclick = () => {
  if (!view || view.phase === 'end' || confirm('현재 게임을 나가고 타이틀로 돌아갈까요?')) {
    session.leaveToHome();
  }
};

// --- Title Screen Wiring ---
function selectTab(which) {
  const solo = which === 'solo';
  $('#tab-solo').classList.toggle('on', solo);
  $('#tab-online').classList.toggle('on', !solo);
  $('#tab-solo').setAttribute('aria-selected', String(solo));
  $('#tab-online').setAttribute('aria-selected', String(!solo));
  $('#pane-solo').classList.toggle('hide', !solo);
  $('#pane-online').classList.toggle('hide', solo);
}
$('#tab-solo').onclick = () => selectTab('solo');
$('#tab-online').onclick = () => selectTab('online');

function readName() {
  const v = $('#inp-name').value.trim();
  const nm = (v || '선장').slice(0, 10);
  $('#inp-name').value = nm;
  try { localStorage.setItem(LS_NAME, nm); } catch {}
  return nm;
}

$('#btn-start-solo').onclick = () => {
  unlockAudio();
  session.startSolo({
    name: readName(),
    count: Number($('#sel-count').value),
    level: Number($('#sel-level').value),
  });
};

$('#btn-create-room').onclick = () => {
  unlockAudio();
  session.startHost(readName());
};

$('#btn-join-room').onclick = () => {
  unlockAudio();
  const code = $('#inp-code').value.trim();
  if (!/^(?:\d{8}|\d{4})$/.test(code)) {
    $('#title-notice').textContent = '8자리 숫자 코드를 입력해 주세요.';
    return;
  }
  session.startClient(readName(), code);
};

// --- Auto-play helper for ?auto=1 testing ---
let autoTimer = null;
function runAutoStep(v) {
  clearTimeout(autoTimer);
  if (v.phase === 'bid' && !v.bidsIn[v.you]) {
    autoTimer = setTimeout(() => {
      if (view?.phase === 'bid' && !view.bidsIn[view.you]) {
        session.sendBid(Math.min(1, view.hs));
      }
    }, 220);
  } else if (v.phase === 'play' && v.turn === v.you && v.playable.length) {
    autoTimer = setTimeout(() => {
      if (view?.phase === 'play' && view.turn === view.you && view.playable.length) {
        const cid = view.playable[0];
        const c = view.hand.find((x) => x.id === cid);
        session.sendPlay(cid, c?.t === 'tig' ? 'pir' : undefined);
      }
    }, 280);
  }
}

window.addEventListener('resize', () => {
  if (view) {
    layoutHand(true);
    updateSeatLabels(view);
  }
});
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => {
    if (!view) return;
    const dock = $('#hand-dock');
    const w = dock.clientWidth;
    const h = dock.clientHeight;
    if (Math.abs(w - lastDockSize.w) >= 2 || Math.abs(h - lastDockSize.h) >= 2) {
      layoutHand(true);
    }
  }).observe($('#hand-dock'));
}

// --- Boot: Load card artwork sheets, render title fan, restore or auto-start ---
async function boot() {
  $('#inp-name').value = localStorage.getItem(LS_NAME) || '';
  if (params.get('n')) $('#sel-count').value = params.get('n');
  if (params.get('level')) $('#sel-level').value = params.get('level');

  await Promise.all([loadCardAssets(), vfx.preloadStandees()]);

  // Populate decorative title card fan with real illustrated cards
  const fanCards = [
    { id: 'p7', t: 's', suit: 'p', n: 7 },
    { id: 'mer1', t: 'mer' },
    { id: 'sk', t: 'sk' },
    { id: 'pir1', t: 'pir' },
    { id: 'tig', t: 'tig' },
  ];
  const fanHost = $('#title-fan');
  fanHost.innerHTML = '';
  fanCards.forEach((c, i) => {
    const img = new Image();
    img.src = getCardURL(c);
    img.style.setProperty('--r', ((i - 2) * 11) + 'deg');
    img.style.setProperty('--y', (Math.abs(i - 2) * 5) + 'px');
    fanHost.appendChild(img);
  });

  $('#loading').classList.add('hide');

  // Expose debug handle
  window.__pt3d = {
    sceneApi, vfx, session, SK, sfx,
    getView: () => view,
    demoSpecial: (kind = 'sk', as = 'pir', mood = 'proud') => vfx.runSpecial(kind, new THREE.Vector3(0, TABLE_Y + 0.04, 0), as, fxMode, mood),
    demoMermaidClash: () => vfx.clashMermaidKing(new THREE.Vector3(-0.9, TABLE_Y + 0.04, -0.3), new THREE.Vector3(0.9, TABLE_Y + 0.04, 0.3), fxMode),
    demoKingClash: () => vfx.clashKingPirates(new THREE.Vector3(0, TABLE_Y + 0.04, 0), [{ pos: new THREE.Vector3(-1.1, TABLE_Y + 0.04, 0.2), kind: 'pir' }, { pos: new THREE.Vector3(1.1, TABLE_Y + 0.04, -0.2), kind: 'tig' }], fxMode),
  };

  const invitedRoom = params.get('room');
  const savedRoom = loadSavedRoom();
  if (invitedRoom) {
    selectTab('online');
    $('#inp-code').value = invitedRoom;
    $('#title-notice').textContent = '초대 코드가 입력되어 있어요. 이름 확인 후 입장을 누르세요.';
  } else if (savedRoom?.code) {
    $('#inp-name').value = savedRoom.name || '';
    if (savedRoom.role === 'host') session.startHost(savedRoom.name, savedRoom);
    else session.startClient(savedRoom.name, savedRoom.code, true, 0, savedRoom.token);
    return;
  }

  if (params.get('start') || AUTO) {
    session.startSolo({
      name: readName(),
      count: Number($('#sel-count').value),
      level: Number($('#sel-level').value),
    });
  }
}

boot();
