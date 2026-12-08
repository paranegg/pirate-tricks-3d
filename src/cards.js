/* Illustrated card renderer & 3D card mesh builder.
   Uses the approved 2D artwork sheets for both 2D hand UI and 3D table cards.
   All geometries, textures, and materials are cached to avoid WebGL leaks. */

import * as THREE from 'three';
import { SUIT_IC, SPECIAL_META } from './engine.js';

const SHEET1_URL = './assets/cards-sheet-1.jpg';
const SHEET2_URL = './assets/cards-sheet-2.jpg';
const SPECIAL_ART_URLS = {
  pir: './assets/standee-pir.png',
  sk:  './assets/standee-sk.png',
  mer: './assets/standee-mer.png',
  tig: './assets/standee-parrot.png',
  'tig-esc': './assets/moods/standee-parrot-panic.png',
  esc: './assets/standee-esc.png',
};

const SPECIAL_BG = {
  pir: { top: '#6e1e18', mid: '#b83c24', bot: '#3a0e0c', ray: 'rgba(255, 214, 128, 0.16)', glow: 'rgba(255, 186, 92, 0.34)' },
  sk:  { top: '#141e4f', mid: '#2c3d8f', bot: '#0b0e26', ray: 'rgba(255, 224, 125, 0.22)', glow: 'rgba(255, 210, 96, 0.38)' },
  mer: { top: '#125e78', mid: '#2aa4b8', bot: '#092d42', ray: 'rgba(166, 250, 255, 0.18)', glow: 'rgba(135, 245, 240, 0.34)' },
  tig: { top: '#8c3d10', mid: '#d6741e', bot: '#3d1908', ray: 'rgba(255, 224, 140, 0.18)', glow: 'rgba(255, 194, 96, 0.36)' },
  esc: { top: '#185e58', mid: '#329688', bot: '#0d3236', ray: 'rgba(182, 255, 232, 0.16)', glow: 'rgba(148, 242, 214, 0.32)' },
};

const ACCENT = {
  p:   { main: '#168a8a', border: '#46d8d4', badge: '#0e5252' },
  c:   { main: '#c83430', border: '#ff7b73', badge: '#7c1a18' },
  m:   { main: '#c78a12', border: '#ffd254', badge: '#704b06' },
  b:   { main: '#5b2b8e', border: '#b284ff', badge: '#2c114a' },
  esc: { main: '#258a6b', border: '#7be3be', badge: '#144d3c' },
  pir: { main: '#bf5516', border: '#ffad5c', badge: '#6e2806' },
  tig: { main: '#c96214', border: '#ffbe70', badge: '#733006' },
  sk:  { main: '#1f3685', border: '#f5cf6e', badge: '#131d47' },
  mer: { main: '#b34696', border: '#f7a3df', badge: '#631d52' },
};

// Sprite coordinates: [sheetIndex, col, row, cols, rows]
const ART_MAP = {
  p:    [0, 0, 0, 4, 2],
  c:    [0, 1, 0, 4, 2],
  m:    [0, 2, 0, 4, 2],
  b:    [0, 3, 0, 4, 2],
  esc:  [0, 0, 1, 4, 2],
  pir:  [0, 1, 1, 4, 2],
  mer:  [0, 2, 1, 4, 2],
  back: [0, 3, 1, 4, 2],
  tig:  [1, 0, 0, 2, 1],
  sk:   [1, 1, 0, 2, 1],
};

let sheets = [null, null];
const specialImgs = {};
let loadedPromise = null;
let maxAnisotropy = 16;

export function setMaxAnisotropy(val) {
  if (Number.isFinite(val) && val > 0) {
    maxAnisotropy = Math.min(16, val);
    for (const tex of cardTexCache.values()) {
      tex.anisotropy = maxAnisotropy;
      tex.needsUpdate = true;
    }
    if (backTexture) {
      backTexture.anisotropy = maxAnisotropy;
      backTexture.needsUpdate = true;
    }
  }
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function loadCardAssets() {
  if (!loadedPromise) {
    const spKeys = Object.keys(SPECIAL_ART_URLS);
    loadedPromise = Promise.all([
      loadImage(SHEET1_URL),
      loadImage(SHEET2_URL),
      ...spKeys.map((k) => loadImage(SPECIAL_ART_URLS[k]).then((img) => { specialImgs[k] = img; })),
    ]).then(([s1, s2]) => {
      sheets = [s1, s2];
      cardCanvasCache.clear();
      cardUrlCache.clear();
      refreshCachedTextures();
      return sheets;
    });
  }
  return loadedPromise;
}

const cardCanvasCache = new Map();
const cardUrlCache = new Map();
const cardTexCache = new Map();
const cardMatCache = new Map();

function drawArtCell(g, key, x, y, w, h) {
  const spec = ART_MAP[key];
  if (!spec) return false;
  const img = sheets[spec[0]];
  if (!img || !img.naturalWidth) return false;
  const [, col, row, cols, rows] = spec;
  const cw = img.naturalWidth / cols;
  const ch = img.naturalHeight / rows;
  // Inset slightly to avoid JPEG bleed from adjacent cells
  const padX = Math.max(2, cw * 0.015);
  const padY = Math.max(2, ch * 0.015);
  const sx = col * cw + padX;
  const sy = row * ch + padY;
  const sw = cw - padX * 2;
  const sh = ch - padY * 2;

  // Cover-fit into target rect
  const srcRatio = sw / sh;
  const dstRatio = w / h;
  let rx = sx, ry = sy, rw = sw, rh = sh;
  if (srcRatio > dstRatio) {
    rw = sh * dstRatio;
    rx = sx + (sw - rw) * 0.5;
  } else {
    rh = sw / dstRatio;
    ry = sy + (sh - rh) * 0.5;
  }
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  if ('filter' in g) g.filter = 'contrast(1.09) saturate(1.08)';
  g.drawImage(img, rx, ry, rw, rh, x, y, w, h);
  g.restore();
  return true;
}

function drawSpecialChibiArt(g, kind, tig, x, y, w, h) {
  const artKey = kind === 'tig' && tig === 'esc' ? 'tig-esc' : kind;
  const img = specialImgs[artKey] || specialImgs[kind];
  if (!img || !img.naturalWidth) return false;

  const bg = SPECIAL_BG[kind] || SPECIAL_BG.pir;
  const cx = x + w / 2;
  const cy = y + h * 0.48;

  // 1. Rich themed card backdrop
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, bg.top);
  grad.addColorStop(0.55, bg.mid);
  grad.addColorStop(1, bg.bot);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);

  // Dual-mode card diagonal accent when unchosen
  if (kind === 'tig' && !tig) {
    g.save();
    g.beginPath();
    g.moveTo(x + w, y);
    g.lineTo(x + w, y + h);
    g.lineTo(x, y + h);
    g.closePath();
    const g2 = g.createLinearGradient(x, y + h, x + w, y);
    g2.addColorStop(0, 'rgba(38, 138, 128, 0.52)');
    g2.addColorStop(1, 'rgba(38, 138, 128, 0.08)');
    g.fillStyle = g2;
    g.fillRect(x, y, w, h);
    g.restore();
  }

  // 2. Nautical sunburst rays behind character
  g.save();
  g.translate(cx, cy);
  g.fillStyle = bg.ray;
  const rays = 12;
  for (let i = 0; i < rays; i++) {
    g.rotate((Math.PI * 2) / rays);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-24, -h * 0.85);
    g.lineTo(24, -h * 0.85);
    g.closePath();
    g.fill();
  }
  g.restore();

  // 3. Soft center spotlight halo + compass ring so the chibi character pops off the card
  const halo = g.createRadialGradient(cx, cy, 18, cx, cy, w * 0.62);
  halo.addColorStop(0, bg.glow);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = halo;
  g.fillRect(x, y, w, h);

  g.save();
  g.strokeStyle = 'rgba(255, 244, 210, 0.18)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(cx, cy, w * 0.39, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  // 4. Crisp full-resolution chibi character centered cleanly above the title ribbon
  const padTop = 34;
  const padBot = 66;
  const availW = w - 16;
  const availH = h - padTop - padBot;
  const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + padTop + (availH - dh) * 0.58;

  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.shadowColor = 'rgba(10, 8, 6, 0.55)';
  g.shadowBlur = 16;
  g.shadowOffsetY = 8;
  g.drawImage(img, dx, dy, dw, dh);
  g.restore();
  return true;
}

function renderCardFace(c, tig) {
  // High-DPI 512x716 card canvas so 3D perspective mipmaps stay razor-sharp
  const BASE_W = 360;
  const BASE_H = 504;
  const SCALE = 512 / BASE_W;
  const W = BASE_W;
  const H = BASE_H;
  const cv = document.createElement('canvas');
  cv.width = Math.round(BASE_W * SCALE);
  cv.height = Math.round(BASE_H * SCALE);
  const g = cv.getContext('2d');
  g.scale(SCALE, SCALE);
  const kind = c.t === 's' ? c.suit : c.t;
  const pal = ACCENT[kind] || ACCENT.p;
  const isSpecial = c.t !== 's';
  const isTrump = kind === 'b';

  // Outer warm parchment card stock
  g.fillStyle = isSpecial || isTrump ? '#f7e5b7' : '#f7efe0';
  g.beginPath();
  g.roundRect(0, 0, W, H, 26);
  g.fill();

  // Inner illustration clipped panel
  const pad = 12;
  const ix = pad;
  const iy = pad;
  const iw = W - pad * 2;
  const ih = H - pad * 2;

  g.save();
  g.beginPath();
  g.roundRect(ix, iy, iw, ih, 18);
  g.clip();

  // Fallback fill if art hasn't loaded
  g.fillStyle = pal.main;
  g.fillRect(ix, iy, iw, ih);

  if (isSpecial) {
    if (!drawSpecialChibiArt(g, kind, tig, ix, iy, iw, ih)) {
      drawArtCell(g, kind, ix, iy, iw, ih);
    }
  } else {
    drawArtCell(g, kind, ix, iy, iw, ih);
  }

  // Subtle top/bottom vignette for badge legibility
  const topGrad = g.createLinearGradient(0, iy, 0, iy + 120);
  topGrad.addColorStop(0, 'rgba(10,8,6,0.32)');
  topGrad.addColorStop(1, 'rgba(10,8,6,0)');
  g.fillStyle = topGrad;
  g.fillRect(ix, iy, iw, 120);

  if (isSpecial) {
    const botGrad = g.createLinearGradient(0, H - 110, 0, H - pad);
    botGrad.addColorStop(0, 'rgba(10,8,6,0)');
    botGrad.addColorStop(1, 'rgba(10,8,6,0.68)');
    g.fillStyle = botGrad;
    g.fillRect(ix, H - 110, iw, 110);
  }
  g.restore();

  // Ornate inner metallic / suit frame
  g.strokeStyle = isSpecial ? '#f2cb6d' : pal.border;
  g.lineWidth = isSpecial || isTrump ? 5 : 3.5;
  g.beginPath();
  g.roundRect(ix + 1, iy + 1, iw - 2, ih - 2, 17);
  g.stroke();

  if (isSpecial || isTrump) {
    g.strokeStyle = 'rgba(255, 245, 205, 0.55)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(ix + 6, iy + 6, iw - 12, ih - 12, 13);
    g.stroke();
  }

  // Top-left corner badge (large & crisp in both 2D hand and 3D perspective)
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (c.t === 's') {
    const bw = 96;
    const bh = 128;
    const bx = 20;
    const by = 20;
    g.fillStyle = 'rgba(255, 250, 236, 0.97)';
    g.strokeStyle = pal.badge;
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(bx, by, bw, bh, 14);
    g.fill();
    g.stroke();

    g.fillStyle = '#14100a';
    g.font = '900 58px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.fillText(String(c.n), bx + bw / 2, by + 44);
    g.font = '40px "Segoe UI Emoji","Apple Color Emoji",serif';
    g.fillText(SUIT_IC[c.suit], bx + bw / 2, by + 98);

    // Subtle bottom-right mini badge
    g.save();
    g.translate(W - 20, H - 20);
    g.rotate(Math.PI);
    g.fillStyle = 'rgba(255, 250, 236, 0.92)';
    g.strokeStyle = pal.badge;
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(0, 0, 62, 82, 11);
    g.fill();
    g.stroke();
    g.fillStyle = '#14100a';
    g.font = '900 36px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.fillText(String(c.n), 31, 28);
    g.font = '24px "Segoe UI Emoji","Apple Color Emoji",serif';
    g.fillText(SUIT_IC[c.suit], 31, 60);
    g.restore();

    // High-value 14 gold corner pip
    if (c.n === 14) {
      g.fillStyle = isTrump ? '#ffd866' : '#f5c74c';
      g.strokeStyle = '#3a2204';
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(W - 110, 20, 90, 38, 19);
      g.fill();
      g.stroke();
      g.fillStyle = '#241402';
      g.font = '900 20px "Malgun Gothic",sans-serif';
      g.fillText(isTrump ? '+20 ★' : '+10 ★', W - 65, 40);
    }
  } else {
    const meta = SPECIAL_META[c.t];
    // Top-left icon pill
    g.fillStyle = 'rgba(255, 250, 236, 0.97)';
    g.strokeStyle = '#c4962c';
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(20, 20, 76, 76, 16);
    g.fill();
    g.stroke();
    g.font = '44px "Segoe UI Emoji","Apple Color Emoji",serif';
    g.fillText(meta.icon, 58, 60);

    // Bottom title ribbon
    const rw = W - 56;
    const rh = 54;
    const rx = 28;
    const ry = H - 74;
    const ribGrad = g.createLinearGradient(rx, ry, rx, ry + rh);
    ribGrad.addColorStop(0, '#fff9e6');
    ribGrad.addColorStop(1, '#ecd6a4');
    g.fillStyle = ribGrad;
    g.strokeStyle = pal.badge;
    g.lineWidth = 3.5;
    g.beginPath();
    g.roundRect(rx, ry, rw, rh, 13);
    g.fill();
    g.stroke();

    g.fillStyle = '#18120a';
    g.font = '900 30px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.fillText(meta.name, W / 2, ry + rh / 2 + 1);

    // Dual-mode chosen role pill
    if (tig) {
      const isPir = tig === 'pir';
      g.fillStyle = isPir ? '#a82328' : '#2c5973';
      g.strokeStyle = '#ffe599';
      g.lineWidth = 3.5;
      g.beginPath();
      g.roundRect(W - 154, 22, 134, 46, 23);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.font = '900 22px "Malgun Gothic",sans-serif';
      g.fillText(isPir ? '⚔ 해적' : '🏳 백기', W - 87, 46);
    }
  }

  return cv;
}

function renderCardBack() {
  const W = 360;
  const H = 504;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');

  // Rich brass-gold rim
  g.fillStyle = '#d9b152';
  g.beginPath();
  g.roundRect(0, 0, W, H, 26);
  g.fill();

  const pad = 12;
  g.save();
  g.beginPath();
  g.roundRect(pad, pad, W - pad * 2, H - pad * 2, 18);
  g.clip();
  g.fillStyle = '#0c1f3d';
  g.fillRect(pad, pad, W - pad * 2, H - pad * 2);

  if (!drawArtCell(g, 'back', pad, pad, W - pad * 2, H - pad * 2)) {
    g.strokeStyle = 'rgba(242, 199, 107, 0.45)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(W / 2, H / 2, 95, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f2c76b';
    g.font = '120px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('🧭', W / 2, H / 2);
  }
  g.restore();

  g.strokeStyle = '#f6dc93';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(pad + 2, pad + 2, W - pad * 2 - 4, H - pad * 2 - 4, 16);
  g.stroke();

  return cv;
}

export function getCardCanvas(c, tig) {
  const key = c.id + (tig ? ':' + tig : '');
  if (!cardCanvasCache.has(key)) {
    cardCanvasCache.set(key, renderCardFace(c, tig));
  }
  return cardCanvasCache.get(key);
}

export function getCardURL(c, tig) {
  const key = c.id + (tig ? ':' + tig : '');
  if (!cardUrlCache.has(key)) {
    cardUrlCache.set(key, getCardCanvas(c, tig).toDataURL('image/jpeg', 0.88));
  }
  return cardUrlCache.get(key);
}

function getCardTexture(c, tig) {
  const key = c.id + (tig ? ':' + tig : '');
  if (!cardTexCache.has(key)) {
    const tex = new THREE.CanvasTexture(getCardCanvas(c, tig));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    cardTexCache.set(key, tex);
  }
  return cardTexCache.get(key);
}

let backTexture = null;
function getBackTexture() {
  if (!backTexture) {
    backTexture = new THREE.CanvasTexture(renderCardBack());
    backTexture.colorSpace = THREE.SRGBColorSpace;
    backTexture.anisotropy = maxAnisotropy;
  }
  return backTexture;
}

function refreshCachedTextures() {
  if (backTexture) {
    backTexture.image = renderCardBack();
    backTexture.needsUpdate = true;
  }
  for (const [key, tex] of cardTexCache.entries()) {
    const [id, tig] = key.split(':');
    const c = idToCard(id);
    if (c) {
      tex.image = getCardCanvas(c, tig);
      tex.needsUpdate = true;
    }
  }
}

function idToCard(id) {
  if (/^[pcmb]\d+$/.test(id)) return { id, t: 's', suit: id[0], n: Number(id.slice(1)) };
  if (id.startsWith('esc')) return { id, t: 'esc' };
  if (id.startsWith('pir')) return { id, t: 'pir' };
  if (id.startsWith('mer')) return { id, t: 'mer' };
  if (id === 'tig') return { id, t: 'tig' };
  if (id === 'sk') return { id, t: 'sk' };
  return null;
}

// Shared 3D card geometry & base materials (zero per-card leaks)
export const CARD_W = 1.02;
export const CARD_H = 1.428;
export const CARD_T = 0.024;

const cardGeo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_T);
const edgeMat = new THREE.MeshStandardMaterial({ color: 0xebd9b0, roughness: 0.55, metalness: 0.15 });
const goldEdgeMat = new THREE.MeshStandardMaterial({ color: 0xe8be58, roughness: 0.32, metalness: 0.65 });
let backMat = null;

// Shared leading-card golden halo border geometry
const winBorderGeo = new THREE.PlaneGeometry(CARD_W + 0.14, CARD_H + 0.14);
const winBorderTex = (() => {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 358;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 256, 358);
  g.shadowColor = '#ffd86b';
  g.shadowBlur = 22;
  g.strokeStyle = '#ffe99c';
  g.lineWidth = 10;
  g.beginPath();
  g.roundRect(18, 18, 220, 322, 24);
  g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

function getFrontMat(c, tig) {
  const key = c.id + (tig ? ':' + tig : '');
  if (!cardMatCache.has(key)) {
    const tex = getCardTexture(c, tig);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: 0.18,
      roughness: 0.76,
      metalness: 0.02,
    });
    cardMatCache.set(key, mat);
  }
  const m = cardMatCache.get(key);
  m.color.setHex(0xffffff);
  m.emissive.setHex(0xffffff);
  m.emissiveIntensity = 0.18;
  return m;
}

export function makeCardMesh(c, tig) {
  if (!backMat) {
    backMat = new THREE.MeshStandardMaterial({ map: getBackTexture(), roughness: 0.42, metalness: 0.15 });
  }
  const front = getFrontMat(c, tig);
  const side = c.t !== 's' ? goldEdgeMat : edgeMat;
  const mesh = new THREE.Mesh(cardGeo, [side, side, side, side, front, backMat]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.rotation.order = 'YXZ';

  // Golden leader halo attached slightly behind the front face
  const haloMat = new THREE.MeshBasicMaterial({
    map: winBorderTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(winBorderGeo, haloMat);
  halo.position.z = -0.014;
  mesh.add(halo);

  mesh.userData = { frontMat: front, halo, haloMat, beaten: false, leading: false };
  return mesh;
}

export function setCardVisualState(mesh, { leading = false, beaten = false } = {}) {
  const u = mesh?.userData;
  if (!u) return;
  u.leading = leading;
  u.beaten = beaten;
  if (beaten) {
    u.frontMat.color.setHex(0xbcb6aa);
    u.frontMat.emissive.setHex(0xffffff);
    u.frontMat.emissiveIntensity = 0.05;
    u.haloMat.opacity = 0;
  } else if (leading) {
    u.frontMat.color.setHex(0xffffff);
    u.frontMat.emissive.setHex(0xfff5dc);
    u.frontMat.emissiveIntensity = 0.28;
  } else {
    u.frontMat.color.setHex(0xffffff);
    u.frontMat.emissive.setHex(0xffffff);
    u.frontMat.emissiveIntensity = 0.18;
    u.haloMat.opacity = 0;
  }
}

export function releaseCardMesh(mesh) {
  if (!mesh) return;
  if (mesh.userData?.haloMat) mesh.userData.haloMat.dispose();
  if (mesh.parent) mesh.parent.remove(mesh);
}

export function makeDeckProp() {
  if (!backMat) {
    backMat = new THREE.MeshStandardMaterial({ map: getBackTexture(), roughness: 0.45, metalness: 0.15 });
  }
  const g = new THREE.Group();
  const stackGeo = new THREE.BoxGeometry(CARD_W * 0.85, 0.22, CARD_H * 0.85);
  const stackSide = new THREE.MeshStandardMaterial({ color: 0xe6d4aa, roughness: 0.72 });
  const stack = new THREE.Mesh(stackGeo, [stackSide, stackSide, backMat, stackSide, stackSide, stackSide]);
  stack.castShadow = true;
  stack.receiveShadow = true;
  g.add(stack);
  return g;
}
