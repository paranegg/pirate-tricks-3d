/* Upgraded 2.5D Illustrated Pop-Up Standee Characters & Custom 3D VFX.
   - Uses high-res die-cut illustrated standee PNGs (matched 100% to 2D card art!)
   - Multi-layered 2.5D physical thickness + silhouette shadow + walnut/brass pedestal
   - Custom procedural particles (sparks, droplets, mist, stars, slash arcs) + light pillars
   - Pooled & preloaded (zero WebGL leaks, snappy 1.1–1.45s full timing, ~0.4s fast timing) */

import * as THREE from 'three';
import { canvasTex, easeBack, easeOut, lin } from './scene.js';
import { sfx } from './audio.js';
import { pickSubtitle } from './subtitles.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

const STANDEE_URLS = {
  pir: './assets/standee-pir.png',
  sk:  './assets/standee-sk.png',
  mer: './assets/standee-mer.png',
  tig: './assets/standee-parrot.png',
  esc: './assets/standee-esc.png',
};

// Expression art for situational moods: key = '<kind>-<expression>',
// file = assets/moods/standee-<key>.png. Swap or add a file to update an expression.
const MOOD_ART_KEYS = [
  'pir-smug', 'pir-scared', 'pir-crouch', 'pir-cheer', 'pir-sad',
  'sk-scared', 'sk-sad',
  'mer-hunt', 'mer-joy', 'mer-sweat', 'mer-sad',
  'tig-sad', 'tig-sweat', 'tig-panic',
  'esc-panic', 'esc-joy',
];
const MOOD_FILE_ALIAS = {
  'tig-sad': 'parrot-sad',
  'tig-sweat': 'parrot-sweat',
  'tig-panic': 'parrot-panic',
};
for (const key of MOOD_ART_KEYS) {
  STANDEE_URLS[key] = `./assets/moods/standee-${MOOD_FILE_ALIAS[key] || key}.png`;
}

// Which expression a card wears for an entry mood (missing = the card's own art).
const MOOD_ART = {
  'pir:steal': 'pir-smug',
  'pir:sweat': 'pir-scared',
  'pir:dumped': 'pir-crouch',
  'sk:sweat': 'sk-scared',
  'sk:scared': 'sk-scared',
  'mer:hunt': 'mer-hunt',
  'mer:steal': 'mer-hunt',
  'mer:sweat': 'mer-sweat',
  'mer:dumped': 'mer-sad',
  'tig:sweat': 'tig-sweat',
  'tig:dumped': 'tig-sad',
  'tig-esc:calm': 'tig-panic',
};

// --- Procedural Particle & Ribbon Textures (created once) ---
const texGlow = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.32, 'rgba(255,255,255,0.72)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
});

const texStar = canvasTex(64, 64, (g, w, h) => {
  const cx = w / 2, cy = h / 2;
  const gr = g.createRadialGradient(cx, cy, 1, cx, cy, 18);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    g.save();
    g.translate(cx, cy);
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(0, -30);
    g.quadraticCurveTo(4, -4, 0, 0);
    g.quadraticCurveTo(-4, -4, 0, -30);
    g.fill();
    g.restore();
  }
});

const texDroplet = canvasTex(64, 64, (g, w, h) => {
  const cx = w / 2, cy = h / 2;
  const gr = g.createRadialGradient(cx - 6, cy - 6, 3, cx, cy, 24);
  gr.addColorStop(0, 'rgba(255,255,255,0.98)');
  gr.addColorStop(0.45, 'rgba(135,235,255,0.85)');
  gr.addColorStop(0.85, 'rgba(55,180,225,0.35)');
  gr.addColorStop(1, 'rgba(55,180,225,0)');
  g.fillStyle = gr;
  g.beginPath(); g.arc(cx, cy, 24, 0, Math.PI * 2); g.fill();
});

const texMist = canvasTex(96, 96, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.62)');
  gr.addColorStop(0.55, 'rgba(220,230,245,0.22)');
  gr.addColorStop(1, 'rgba(220,230,245,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
});

const texSlash = canvasTex(256, 256, (g, w, h) => {
  g.save();
  g.translate(w / 2, h / 2);
  for (let i = 0; i < 24; i++) {
    const k = i / 23;
    const a0 = -1.15 + k * 2.15;
    const a1 = a0 + 0.14;
    const width = Math.sin(k * Math.PI) * 26;
    g.strokeStyle = `rgba(255,255,255,${(Math.sin(k * Math.PI) * 0.94).toFixed(3)})`;
    g.lineWidth = Math.max(2, width);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0, 0, 92, a0, a1);
    g.stroke();
  }
  g.restore();
});

// Royal sunburst halo behind Pirate King standee
const texSunburst = canvasTex(256, 256, (g, w, h) => {
  const cx = w / 2, cy = h / 2;
  g.save();
  g.translate(cx, cy);
  for (let i = 0; i < 16; i++) {
    g.rotate((Math.PI * 2) / 16);
    const gr = g.createLinearGradient(0, 0, 0, -124);
    gr.addColorStop(0, 'rgba(255, 224, 120, 0.72)');
    gr.addColorStop(0.65, 'rgba(255, 200, 80, 0.22)');
    gr.addColorStop(1, 'rgba(255, 200, 80, 0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(-7, -18);
    g.lineTo(0, -124);
    g.lineTo(7, -18);
    g.closePath();
    g.fill();
  }
  const core = g.createRadialGradient(0, 0, 12, 0, 0, 74);
  core.addColorStop(0, 'rgba(255, 232, 140, 0.65)');
  core.addColorStop(1, 'rgba(255, 232, 140, 0)');
  g.fillStyle = core;
  g.beginPath(); g.arc(0, 0, 74, 0, Math.PI * 2); g.fill();
  g.restore();
});

const PARTICLE_TEX = {
  glow: texGlow,
  star: texStar,
  drop: texDroplet,
  mist: texMist,
};

// Shared VFX geometries (never reallocated)
const sharedRingGeo = new THREE.RingGeometry(0.42, 0.56, 44);
const sharedThinRingGeo = new THREE.RingGeometry(0.54, 0.59, 44);
const sharedPillarGeo = new THREE.CylinderGeometry(0.32, 0.76, 3.0, 20, 1, true);
const sharedSlashGeo = new THREE.PlaneGeometry(2.25, 2.25);
const sharedHaloGeo = new THREE.PlaneGeometry(2.5, 2.5);
const sharedPedBaseGeo = new THREE.CylinderGeometry(0.58, 0.66, 0.09, 24);
const sharedPedRimGeo = new THREE.TorusGeometry(0.61, 0.028, 8, 28);
const sharedPedSlotGeo = new THREE.BoxGeometry(0.88, 0.07, 0.14);

const pedWoodMat = new THREE.MeshStandardMaterial({ color: 0x3a2010, roughness: 0.45, metalness: 0.12 });
const pedBrassMat = new THREE.MeshStandardMaterial({ color: 0xe6bc5c, roughness: 0.28, metalness: 0.78 });

// Small 3D white surrender flag prop for dual-mode Escape posture
function makeMiniFlag() {
  const f = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.028, 1.05, 6),
    new THREE.MeshStandardMaterial({ color: 0x7c4e24, roughness: 0.75 })
  );
  pole.position.y = 0.52;
  pole.castShadow = true;
  f.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.42, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xfefaf0, roughness: 0.8 })
  );
  cloth.position.set(0.32, 0.82, 0);
  cloth.castShadow = true;
  f.add(cloth);
  f.userData = { cloth };
  return f;
}

export function createVfx(sceneApi, bannerEl) {
  const { world, TABLE_Y, tween, onFrame, shakeCamera, pulseCameraZoom, pulseFxLight } = sceneApi;
  const particles = [];

  // Particle updater wired into main scene render loop
  onFrame((dt) => {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age < 0) {
        p.sprite.visible = false;
        continue;
      }
      p.sprite.visible = true;
      p.v.y += p.g * dt;
      p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.sprite.position.addScaledVector(p.v, dt);
      const k = p.age / p.life;
      if (p.grow) p.sprite.scale.multiplyScalar(Math.exp(p.grow * dt));
      const fade = k < 0.2 ? k / 0.2 : Math.max(0, 1 - (k - 0.2) / 0.8);
      p.sprite.material.opacity = p.opacity * fade;
      if (k >= 1) {
        world.remove(p.sprite);
        p.sprite.material.dispose();
        particles.splice(i, 1);
      }
    }
  });

  function particleBurst(pos, type = 'glow', count = 14, opts = {}) {
    const {
      color = 0xffd877,
      speed = 2.4,
      up = 2.0,
      life = 0.72,
      size = 0.28,
      gravity = -3.8,
      drag = 1.4,
      grow = -0.3,
      additive = true,
      opacity = 0.95,
      spreadY = 0.2,
    } = opts;
    const tex = PARTICLE_TEX[type] || texGlow;
    for (let i = 0; i < count; i++) {
      const m = new THREE.SpriteMaterial({
        map: tex,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        fog: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const sp = new THREE.Sprite(m);
      sp.position.copy(pos);
      sp.position.y += (Math.random() - 0.5) * spreadY;
      sp.scale.setScalar(size * (0.65 + Math.random() * 0.75));
      world.add(sp);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        sprite: sp,
        v: new THREE.Vector3(Math.cos(a) * spd, up * (0.5 + Math.random() * 0.9), Math.sin(a) * spd),
        life: life * (0.75 + Math.random() * 0.45),
        age: -Math.random() * 0.08,
        g: gravity,
        drag,
        grow,
        opacity,
      });
    }
  }

  function ringWave(pos, color = 0xffd877, maxScale = 2.8, dur = 0.55) {
    const m1 = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m2 = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.65, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const r1 = new THREE.Mesh(sharedRingGeo, m1);
    const r2 = new THREE.Mesh(sharedThinRingGeo, m2);
    r1.rotation.x = r2.rotation.x = -Math.PI / 2;
    r1.position.set(pos.x, TABLE_Y + 0.03, pos.z);
    r2.position.set(pos.x, TABLE_Y + 0.035, pos.z);
    world.add(r1, r2);
    return tween(dur, (k) => {
      const e = easeOut(k);
      r1.scale.setScalar(0.35 + e * maxScale);
      r2.scale.setScalar(0.25 + e * maxScale * 1.25);
      m1.opacity = 0.88 * (1 - k);
      m2.opacity = 0.6 * (1 - k);
    }, lin).then(() => {
      world.remove(r1, r2);
      m1.dispose();
      m2.dispose();
    });
  }

  function lightPillar(pos, color = 0xffd877, dur = 0.72) {
    const m = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(sharedPillarGeo, m);
    mesh.position.set(pos.x, TABLE_Y + 1.5, pos.z);
    world.add(mesh);
    return tween(dur, (k) => {
      const env = Math.sin(k * Math.PI);
      m.opacity = 0.34 * env;
      const sc = 0.7 + k * 0.55;
      mesh.scale.set(sc, 0.85 + env * 0.35, sc);
      mesh.rotation.y = k * 1.8;
    }, lin).then(() => {
      world.remove(mesh);
      m.dispose();
    });
  }

  function slashArc(pos, color = 0xfff3cc, rotZ = 0, scale = 1.15) {
    const m = new THREE.MeshBasicMaterial({
      map: texSlash, color, transparent: true, opacity: 1,
      side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(sharedSlashGeo, m);
    mesh.position.copy(pos);
    mesh.rotation.set(-0.55, 0, rotZ);
    mesh.scale.setScalar(scale * 0.85);
    world.add(mesh);
    return tween(0.24, (k) => {
      mesh.rotation.z = rotZ + k * 0.55;
      mesh.scale.setScalar(scale * (0.85 + k * 0.52));
      m.opacity = 1 - k * k;
    }, lin).then(() => {
      world.remove(mesh);
      m.dispose();
    });
  }

  // Safe DOM banner (uses textContent, never innerHTML) + dynamic CSS duration so subtitles stay legible!
  const cineEl = document.getElementById('fx-cinematic');
  let cineTimer = null;
  function setCinematic(cls, autoClearMs = 0) {
    if (!cineEl) return;
    clearTimeout(cineTimer);
    cineEl.className = '';
    if (cls) {
      void cineEl.offsetWidth;
      cineEl.classList.add(cls);
      if (autoClearMs > 0) {
        cineTimer = setTimeout(() => { cineEl.className = ''; }, autoClearMs);
      }
    }
  }

  let bannerTimer = null;
  function showBanner(title, sub, accentColor, ms = 2250, clash = false) {
    if (!bannerEl) return;
    const tEl = bannerEl.querySelector('.b-title');
    const sEl = bannerEl.querySelector('.b-sub');
    if (tEl) tEl.textContent = title;
    if (sEl) sEl.textContent = sub || '';
    const durMs = Math.max(950, Math.round(ms));
    bannerEl.style.setProperty('--b-accent', accentColor || '#f5cf6e');
    bannerEl.style.setProperty('--b-dur', `${durMs}ms`);
    bannerEl.classList.toggle('clash', !!clash);
    bannerEl.classList.remove('on');
    void bannerEl.offsetWidth;
    bannerEl.classList.add('on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      bannerEl.classList.remove('on');
      bannerEl.classList.remove('clash');
    }, durMs + 60);
  }

  // --- 2.5D Illustrated Pop-Up Standee Loader & Pool ---
  const texLoader = new THREE.TextureLoader();
  const standeeTex = {};
  const standeeMaskTex = {};
  const standeePool = {};

  function buildAlphaSilhouetteTex(img) {
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth || img.width || 256;
    cv.height = img.naturalHeight || img.height || 360;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function loadTex(kind) {
    return new Promise((resolve) => {
      if (standeeTex[kind]) { resolve(standeeTex[kind]); return; }
      texLoader.load(
        STANDEE_URLS[kind],
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 8;
          standeeTex[kind] = t;
          if (t.image) standeeMaskTex[kind] = buildAlphaSilhouetteTex(t.image);
          resolve(t);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  // Base standees gate the title screen; expression art streams in behind it.
  function preloadStandees() {
    MOOD_ART_KEYS.forEach((key) => loadTex(key));
    return Promise.all(Object.keys(STANDEE_URLS).filter((k) => !k.includes('-')).map(loadTex));
  }
  const hasArt = (key) => !!standeeTex[key];

  const STANDEE_META = {
    pir: { height: 2.05, glowColor: 0xffa84c, edgeColor: 0xf0be54 },
    sk:  { height: 2.32, glowColor: 0xffd75e, edgeColor: 0xf7cf5c, sunburst: true },
    mer: { height: 2.08, glowColor: 0x52e8d8, edgeColor: 0x62dfd2 },
    tig: { height: 2.08, glowColor: 0xffa042, edgeColor: 0xf2b552, miniFlag: true },
    esc: { height: 1.92, glowColor: 0x6ce3bd, edgeColor: 0x6ce0ba },
  };

  function getStandee(key) {
    if (standeePool[key]) return standeePool[key];
    const kind = key.split('-')[0];
    const isBase = key === kind;
    const meta = isBase ? STANDEE_META[kind] : { ...STANDEE_META[kind], sunburst: false, miniFlag: false };
    const tex = standeeTex[key] || texLoader.load(STANDEE_URLS[key]);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const root = new THREE.Group();

    // 1. Sleek walnut & brass tabletop standee pedestal
    const pedestal = new THREE.Group();
    const base = new THREE.Mesh(sharedPedBaseGeo, pedWoodMat);
    base.position.y = 0.045;
    base.castShadow = true;
    base.receiveShadow = true;
    pedestal.add(base);

    const rim = new THREE.Mesh(sharedPedRimGeo, pedBrassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.075;
    pedestal.add(rim);

    const slot = new THREE.Mesh(sharedPedSlotGeo, pedWoodMat);
    slot.position.y = 0.1;
    pedestal.add(slot);
    root.add(pedestal);

    // 2. Hinged 2.5D layered cutout card (pivots cleanly at the base!)
    const figure = new THREE.Group();
    figure.position.y = 0.09;
    root.add(figure);

    // Use native texture aspect ratio so both 1:1 chibi standees and portrait cut-outs render undistorted.
    const img = tex.image;
    const aspect = img?.width && img?.height ? img.width / img.height : 432 / 604;
    const H = isBase
      ? Math.min(meta.height, 2.08 / Math.max(0.75, aspect))
      : Math.min(meta.height * 0.96, 2.02 / Math.max(0.75, aspect));
    const W = H * aspect;
    const planeGeo = new THREE.PlaneGeometry(W, H);

    // Front crisp illustrated face (casts exact silhouette shadow via alphaTest!)
    const frontMat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.45,
      transparent: false,
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: 0.26,
      side: THREE.FrontSide,
    });
    const front = new THREE.Mesh(planeGeo, frontMat);
    front.position.set(0, H * 0.5, 0.032);
    front.castShadow = true;
    front.receiveShadow = true;
    figure.add(front);

    // Physical 2.5D thickness slices (solid gold/cream die-cut edge using RGBA silhouette mask!)
    const maskTex = standeeMaskTex[key] || tex;
    const edgeMat = new THREE.MeshStandardMaterial({
      color: meta.edgeColor,
      map: maskTex,
      alphaTest: 0.45,
      roughness: 0.34,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    for (const zOff of [0.016, 0.0, -0.016]) {
      const slice = new THREE.Mesh(planeGeo, edgeMat);
      slice.position.set(0, H * 0.5, zOff);
      figure.add(slice);
    }

    // Back varnished walnut-gold backing face
    const backMat = new THREE.MeshStandardMaterial({
      color: 0x3b2615,
      map: maskTex,
      alphaTest: 0.45,
      roughness: 0.55,
      metalness: 0.2,
      side: THREE.BackSide,
    });
    const back = new THREE.Mesh(planeGeo, backMat);
    back.position.set(0, H * 0.5, -0.032);
    back.castShadow = true;
    figure.add(back);

    // Optional royal sunburst halo behind Pirate King
    let sunburst = null;
    if (meta.sunburst) {
      const sbMat = new THREE.MeshBasicMaterial({
        map: texSunburst,
        color: 0xffe07a,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      sunburst = new THREE.Mesh(sharedHaloGeo, sbMat);
      sunburst.position.set(0, H * 0.55, -0.08);
      figure.add(sunburst);
    }

    // Optional animated mini surrender flag for Tiger Escape mode
    let miniFlag = null;
    if (meta.miniFlag) {
      miniFlag = makeMiniFlag();
      miniFlag.position.set(W * 0.42, H * 0.46, 0.06);
      miniFlag.visible = false;
      figure.add(miniFlag);
    }

    root.userData = {
      pedestal, figure, sunburst, miniFlag, frontMat,
      reset() {
        root.rotation.set(0, 0, 0);
        root.scale.set(1, 1, 1);
        frontMat.color.setHex(0xffffff);
        frontMat.emissiveIntensity = 0.26;
        if (sunburst) sunburst.visible = true;
        figure.position.set(0, 0.09, 0);
        figure.rotation.set(0, 0, 0);
        figure.scale.set(1, 1, 1);
        pedestal.scale.set(1, 1, 1);
        if (sunburst) sunburst.rotation.z = 0;
        if (miniFlag) { miniFlag.visible = false; miniFlag.rotation.set(0, 0, 0); }
      },
    };
    standeePool[key] = root;
    return root;
  }

  // --- Crisp 2.5D Choreography (~2.1–2.45s in full mode so subtitles are clearly readable) ---
  const SPECIALS = {
    pir: {
      enterT: 0.28, dur: 1.62, exitT: 0.28,
      color: 0xff943d, accentCss: '#ffad5c',
      title: (_as, seed) => pickSubtitle('pir', seed),
      onStart: (b) => {
        sfx.pir();
        ringWave(b, 0xff943d, 2.6, 0.52);
        pulseFxLight(0xff8a3b, 46, 0.95, 0.2);
      },
      enter: (g, b, e, k) => {
        const u = g.userData;
        g.position.set(b.x, b.y, b.z);
        u.pedestal.scale.setScalar(Math.min(1, k * 2.2));
        // Storybook pop-up flip from flat card to upright standee!
        u.figure.rotation.x = -(Math.PI * 0.52) * (1 - Math.min(1.06, e));
        u.figure.scale.set(0.9 + 0.1 * Math.min(1, e), Math.max(0.05, e), 1);
      },
      land: (g, b) => {
        shakeCamera(0.14, 0.24);
        particleBurst(b.clone().add(V3(0, 0.6, 0.2)), 'glow', 16, { color: 0xffbe66, speed: 2.6, up: 2.1, size: 0.28 });
      },
      act: (t, g, b, ev) => {
        const u = g.userData;
        // Confident pirate laugh bounce + slight lunge toward camera
        const bounce = Math.abs(Math.sin(t * 11));
        u.figure.scale.set(1 + (1 - bounce) * 0.05, 0.96 + bounce * 0.08, 1);
        u.figure.rotation.z = Math.sin(t * 9) * 0.08;
        u.figure.rotation.y = Math.sin(t * 6) * 0.18;
        ev('sl1', 0.08, () => {
          slashArc(b.clone().add(V3(0, 1.1, 0.36)), 0xffe49c, -0.45, 1.25);
          particleBurst(b.clone().add(V3(0, 1.0, 0.38)), 'star', 9, { color: 0xffdf80, speed: 3.0, up: 1.7, size: 0.3 });
        });
        ev('sl2', 0.4, () => {
          sfx.slash();
          slashArc(b.clone().add(V3(0.08, 1.05, 0.4)), 0xffffff, 0.52, 1.2);
        });
      },
    },

    sk: {
      enterT: 0.34, dur: 1.78, exitT: 0.3,
      color: 0xffcf54, accentCss: '#ffe07d',
      title: (_as, seed) => pickSubtitle('sk', seed),
      onStart: (b) => {
        sfx.sk();
        lightPillar(b, 0x4b74ff, 0.98);
        ringWave(b, 0xffd154, 3.7, 0.72);
        pulseFxLight(0x527bff, 66, 1.25, 0.46);
        pulseCameraZoom(0.55, 0.95);
        shakeCamera(0.28, 0.52);
      },
      enter: (g, b, e, k) => {
        const u = g.userData;
        const kk = easeOut(k);
        g.position.set(b.x, b.y, b.z);
        u.pedestal.scale.setScalar(kk);
        u.figure.position.y = 0.09 - 0.8 * (1 - kk);
        u.figure.rotation.x = -(Math.PI * 0.38) * (1 - kk);
        u.figure.rotation.y = (1 - kk) * 0.55;
        u.figure.scale.setScalar(Math.max(0.05, Math.min(1.08, e)));
      },
      land: (g, b) => {
        ringWave(b, 0x6c92ff, 2.9, 0.55);
        particleBurst(b.clone().add(V3(0, 1.0, 0.15)), 'star', 18, { color: 0xffe07d, speed: 3.1, up: 2.5, size: 0.36, life: 0.85 });
        particleBurst(b.clone().add(V3(0, 0.45, 0)), 'mist', 10, { color: 0x3b64d9, speed: 1.8, up: 1.1, size: 0.78, gravity: 0.4, additive: false, opacity: 0.42 });
      },
      act: (t, g, b, ev) => {
        const u = g.userData;
        u.figure.position.y = 0.09 + Math.sin(t * 6) * 0.05;
        u.figure.rotation.y = Math.sin(t * 4.5) * 0.22;
        u.figure.rotation.z = Math.sin(t * 8) * 0.04;
        const s = 1.02 + Math.sin(t * 10) * 0.03;
        u.figure.scale.set(s, s, 1);
        if (u.sunburst) u.sunburst.rotation.z = t * 1.4;
        ev('burst', 0.42, () => {
          shakeCamera(0.16, 0.28);
          particleBurst(b.clone().add(V3(0, 1.45, 0.2)), 'glow', 16, { color: 0xffda6b, speed: 2.9, up: 2.2, size: 0.32 });
        });
      },
    },

    mer: {
      enterT: 0.32, dur: 1.68, exitT: 0.28,
      color: 0x4ae0d0, accentCss: '#85f2e6',
      title: (_as, seed) => pickSubtitle('mer', seed),
      onStart: (b) => {
        sfx.mer();
        ringWave(b, 0x4ae0d0, 3.0, 0.64);
        lightPillar(b, 0x45d4d4, 0.8);
        pulseFxLight(0x3ad6d0, 56, 1.15, 0.24);
        particleBurst(b.clone().add(V3(0, 0.35, 0)), 'drop', 20, { color: 0x8ef2ff, speed: 2.4, up: 3.1, size: 0.28, additive: false, opacity: 0.9 });
      },
      enter: (g, b, e, k) => {
        const u = g.userData;
        g.position.set(b.x, b.y, b.z);
        u.pedestal.scale.setScalar(Math.min(1, k * 2));
        u.figure.position.y = 0.09 - 0.5 * (1 - k) + Math.sin(k * Math.PI) * 0.65;
        u.figure.rotation.y = (1 - k) * Math.PI * 2;
        u.figure.scale.setScalar(Math.max(0.05, Math.min(1.04, e)));
      },
      land: (g, b) => {
        g.userData.figure.rotation.set(0, 0, 0);
        particleBurst(b.clone().add(V3(0, 0.7, 0.15)), 'star', 14, { color: 0xffa6d8, speed: 2.2, up: 2.0, size: 0.3 });
      },
      act: (t, g, b, ev) => {
        const u = g.userData;
        u.figure.position.y = 0.09 + Math.sin(t * 6.5) * 0.08;
        u.figure.rotation.z = Math.sin(t * 6) * 0.11;
        u.figure.rotation.y = Math.sin(t * 4) * 0.22;
        ev('sp', 0.36, () => {
          particleBurst(b.clone().add(V3(0, 1.2, 0.25)), 'drop', 12, { color: 0x9ef7ff, speed: 1.9, up: 2.0, size: 0.24, additive: false });
          particleBurst(b.clone().add(V3(0, 1.3, 0.25)), 'star', 10, { color: 0xffc2e6, speed: 2.1, up: 1.8, size: 0.28 });
        });
      },
    },

    tig: {
      enterT: 0.28, dur: 1.72, exitT: 0.28,
      color: 0xff922b, accentCss: '#ffb866',
      title: (as, seed) => pickSubtitle(as === 'pir' ? 'tig-pir' : 'tig-esc', seed),
      onStart: (b, as) => {
        sfx.tig(as);
        ringWave(b, as === 'pir' ? 0xff8c2b : 0x8cc2e0, 2.8, 0.56);
        pulseFxLight(as === 'pir' ? 0xff842b : 0x7cb8db, 46, 1.0, 0.18);
      },
      enter: (g, b, e, k) => {
        const u = g.userData;
        const kk = easeOut(k);
        g.position.set(b.x, b.y + Math.sin(kk * Math.PI) * 0.55, b.z + 1.15 * (1 - kk));
        u.pedestal.scale.setScalar(kk);
        u.figure.rotation.x = -(Math.PI * 0.4) * (1 - kk);
        u.figure.scale.set(0.95 + (1 - kk) * 0.12, Math.max(0.05, e), 1);
      },
      land: (g, b) => {
        shakeCamera(0.2, 0.3);
        particleBurst(b.clone().add(V3(0, 0.45, 0.15)), 'glow', 14, { color: 0xffaa44, speed: 2.6, up: 1.6, size: 0.28 });
      },
      act: (t, g, b, ev, as) => {
        const u = g.userData;
        if (as === 'pir') {
          const lunge = Math.sin(t * 10);
          u.figure.rotation.z = lunge * 0.09;
          u.figure.rotation.y = Math.sin(t * 6) * 0.2;
          u.figure.scale.set(1.04 - Math.abs(lunge) * 0.04, 1.0 + Math.abs(lunge) * 0.08, 1);
          ev('sl', 0.14, () => {
            sfx.slash();
            slashArc(b.clone().add(V3(0, 1.1, 0.36)), 0xffc966, -0.5, 1.25);
            particleBurst(b.clone().add(V3(0, 1.05, 0.38)), 'star', 10, { color: 0xffd275, speed: 2.8, up: 1.8, size: 0.3 });
          });
        } else {
          if (t < 0.32) {
            u.figure.scale.set(1.06, 1.06, 1);
            u.figure.rotation.z = Math.sin(t * 22) * 0.07;
          } else {
            const q = Math.min(1, (t - 0.32) * 4.0);
            // Comically squashes & shivers while waving white surrender flag
            u.figure.scale.set(1 + q * 0.12, 1 - q * 0.24, 1);
            u.figure.rotation.z = Math.sin(t * 32) * 0.045 * q;
            u.figure.rotation.y = Math.sin(t * 5) * 0.14;
            if (u.miniFlag) {
              u.miniFlag.visible = true;
              u.miniFlag.rotation.z = -0.35 + Math.sin(t * 18) * 0.28;
            }
          }
          ev('surr', 0.32, () => {
            particleBurst(b.clone().add(V3(0, 1.5, 0.2)), 'drop', 10, { color: 0xb8e6ff, speed: 1.5, up: 1.4, size: 0.22, additive: false });
          });
        }
      },
    },

    esc: {
      enterT: 0.28, dur: 1.48, exitT: 0.28,
      color: 0x6be0b8, accentCss: '#8bf0cd',
      title: (_as, seed) => pickSubtitle('esc', seed),
      onStart: (b) => {
        sfx.esc();
        ringWave(b, 0x70e3bd, 2.2, 0.5);
        pulseFxLight(0x52c9a8, 34, 0.85, 0.1);
      },
      enter: (g, b, e, k) => {
        const u = g.userData;
        g.position.set(b.x - 0.9 * (1 - k), b.y + Math.sin(k * Math.PI * 2) * 0.05, b.z);
        u.pedestal.scale.setScalar(Math.min(1, k * 2));
        u.figure.rotation.x = -(Math.PI * 0.35) * (1 - Math.min(1, k * 1.4));
        u.figure.scale.setScalar(Math.max(0.05, Math.min(1.02, e)));
      },
      land: (g, b) => {
        particleBurst(b.clone().add(V3(0, 0.25, 0.15)), 'drop', 12, { color: 0xaef5e8, speed: 1.8, up: 1.5, size: 0.22, additive: false });
      },
      act: (t, g) => {
        const u = g.userData;
        u.figure.rotation.z = Math.sin(t * 10) * 0.1;
        u.figure.rotation.y = Math.sin(t * 5) * 0.18;
        u.figure.position.y = 0.09 + Math.abs(Math.sin(t * 10)) * 0.05;
      },
      exit: (g, b, k) => {
        const q = k * k;
        g.position.set(b.x + 1.45 * q, b.y + Math.sin(k * Math.PI * 2) * 0.05, b.z);
        g.userData.figure.scale.setScalar(Math.max(0.01, 1 - 0.85 * q));
        g.userData.pedestal.scale.setScalar(Math.max(0.01, 1 - q));
      },
    },
  };

  // --- Situational moods (see moods.js & subtitles.js) ---
  const NAME = { pir: '해적', sk: '해적왕', mer: '머메이드', tig: '앵무새', esc: '백기' };
  const MOOD_TIMING = {
    sweat: { durMul: 1.0 },
    scared: { durMul: 1.0 },
    dumped: { enterT: 0.24, dur: 1.18, exitT: 0.24 },
  };

  function moodTitle(def, kind, as, mood, seed) {
    if (mood === 'steal' || mood === 'sweat' || mood === 'dumped') {
      return pickSubtitle(mood, seed, NAME[kind]);
    }
    if (mood === 'hunt' || mood === 'scared') {
      return pickSubtitle(mood, seed);
    }
    return def.title(as, seed);
  }

  function sweatDrops(b, count = 6) {
    particleBurst(b.clone().add(V3(0, 1.55, 0.25)), 'drop', count, {
      color: 0xbfe9ff, speed: 1.2, up: 1.2, size: 0.18, additive: false, opacity: 0.95, life: 0.6,
    });
  }

  // Shared "reluctant" body language used by sweat / scared / dumped.
  const MOOD_ACT = {
    sweat: (t, g, b, ev) => {
      const u = g.userData;
      u.figure.scale.set(1.02, 0.94, 1);
      u.figure.rotation.z = Math.sin(t * 30) * 0.025;
      u.figure.rotation.y = Math.sin(t * 5.5) * 0.55; // nervously looking around
      u.figure.position.y = 0.09;
      if (u.sunburst) u.sunburst.visible = false;
      ev('d1', 0.06, () => { sweatDrops(b); sfx.gulp(); });
      ev('d2', 0.42, () => sweatDrops(b, 4));
    },
    scared: (t, g, b, ev) => {
      const u = g.userData;
      const q = Math.min(1, t / 0.7);
      g.scale.setScalar(1 - q * 0.2);
      u.figure.rotation.z = Math.sin(t * 38) * 0.06;
      u.figure.rotation.y = -0.25 + Math.sin(t * 4) * 0.08; // shying away
      u.figure.scale.set(1.04, 0.96 - q * 0.06, 1);
      if (u.sunburst) u.sunburst.rotation.z = t * 0.3;
      ev('d1', 0.08, () => { sweatDrops(b, 8); sfx.tremble(); });
      ev('d2', 0.45, () => sweatDrops(b, 5));
    },
    dumped: (t, g, b, ev) => {
      const u = g.userData;
      u.figure.scale.set(1.08, 0.82, 1);
      u.figure.rotation.z = 0.2 + Math.sin(t * 3) * 0.03; // slumped
      u.figure.rotation.y = Math.sin(t * 2.5) * 0.08;
      ev('sigh', 0.12, () => particleBurst(b.clone().add(V3(0.2, 1.0, 0.2)), 'mist', 4, {
        color: 0xb9b4aa, speed: 0.6, up: 0.6, size: 0.4, gravity: 0.2, additive: false, opacity: 0.45, life: 0.7,
      }));
    },
  };

  function moodStart(def, kind, base, as, mood) {
    if (mood === 'dumped') { sfx.dumped(); return; }
    if (mood === 'sweat') {
      if (kind === 'tig') sfx.tig(as); else sfx[kind]?.();
      ringWave(base, 0x9fc7e8, 2.0, 0.5);
      return;
    }
    if (mood === 'scared') {
      sfx.sk();
      ringWave(base, 0x7f8fb8, 2.4, 0.6);
      pulseFxLight(0x4a5c9a, 36, 1.0, 0.3);
      return;
    }
    def.onStart(base, as);
    if (mood === 'steal') {
      shakeCamera(0.24, 0.4);
      pulseCameraZoom(0.4, 0.7);
      ringWave(base, 0xffffff, 3.4, 0.6);
    }
  }

  function runSpecial(kind, pos, as, mode = 'full', mood = 'proud', hooks = {}) {
    const def = SPECIALS[kind];
    if (!def) return Promise.resolve();
    const base = pos.clone();
    base.y = TABLE_Y + 0.04;
    const reluctant = !!MOOD_ACT[mood];

    if (mode === 'off') {
      moodStart(def, kind, base, as, mood);
      if (mood === 'hunt') hooks.onHunt?.();
      return Promise.resolve();
    }

    if (mode === 'fast') {
      const [t1, t2] = moodTitle(def, kind, as, mood, hooks.seed);
      showBanner(t1, t2, reluctant ? '#9fb3c8' : def.accentCss, 1450);
      moodStart(def, kind, base, as, mood);
      if (mood === 'hunt') hooks.onHunt?.();
      if (reluctant) {
        sweatDrops(base, mood === 'dumped' ? 3 : 7);
      } else {
        particleBurst(base.clone().add(V3(0, 0.55, 0)), kind === 'mer' || kind === 'esc' ? 'drop' : 'star', 14, {
          color: def.color, speed: 2.5, up: 2.1, size: 0.28, additive: kind !== 'mer' && kind !== 'esc',
        });
      }
      return tween(0.55, () => {}, lin);
    }

    // Full mode: crisp 2.5D illustrated standee pop-up!
    const wanted = MOOD_ART[`${kind === 'tig' && as === 'esc' ? 'tig-esc' : kind}:${mood}`];
    const artKey = wanted && hasArt(wanted) ? wanted : null;
    const g = getStandee(artKey || kind);
    g.userData.reset();
    if (g.parent) g.parent.remove(g);
    g.position.copy(base);
    world.add(g);

    const timing = MOOD_TIMING[mood] || {};
    const enterT = timing.enterT ?? def.enterT;
    const dur = timing.dur ?? def.dur * (timing.durMul ?? 1);
    const exitT = timing.exitT ?? def.exitT;
    const total = enterT + dur + exitT;
    const once = new Set();
    let cur = 0;
    const ev = (key, tt, fn) => {
      if (!once.has(key) && cur >= tt) {
        once.add(key);
        fn();
      }
    };

    if (mood === 'dumped') {
      g.scale.setScalar(artKey ? 0.72 : 0.58);
      g.userData.frontMat.color.setHex(artKey ? 0xd6d0c4 : 0xa29c90);
      g.userData.frontMat.emissiveIntensity = artKey ? 0.14 : 0.06;
      if (g.userData.sunburst) g.userData.sunburst.visible = false;
    } else if (artKey) {
      // the expression art already carries the emotion
    } else if (mood === 'sweat' || mood === 'scared') {
      g.userData.frontMat.color.setHex(0xdde6f2);
      g.userData.frontMat.emissiveIntensity = 0.14;
    }
    const rootScale = g.scale.x;

    const [t1, t2] = moodTitle(def, kind, as, mood, hooks.seed);
    showBanner(t1, t2, reluctant ? '#9fb3c8' : def.accentCss, Math.max(2100, total * 1000 + 250));
    moodStart(def, kind, base, as, mood);

    return tween(total, (k) => {
      cur = k * total;
      if (cur < enterT) {
        const kk = cur / enterT;
        def.enter(g, base, easeBack(kk), kk);
      } else {
        if (!once.has('land')) {
          once.add('land');
          def.enter(g, base, 1, 1);
          if (!reluctant) def.land(g, base);
          if (mood === 'hunt') hooks.onHunt?.();
        }
        if (cur < enterT + dur) {
          const act = MOOD_ACT[mood] || def.act;
          act(cur - enterT, g, base, (key, t2, fn) => ev('a_' + key, t2 + enterT, fn), as);
        } else {
          const kk = (cur - enterT - dur) / exitT;
          if (!once.has('poof')) {
            once.add('poof');
            particleBurst(base.clone().add(V3(0, 0.75 * rootScale, 0)), 'mist', 7, {
              color: 0xeae2d0, speed: 1.4, up: 0.9, size: 0.55 * rootScale, gravity: 0.3, additive: false, opacity: 0.42,
            });
          }
          if (def.exit && !reluctant) {
            def.exit(g, base, kk);
          } else {
            const u = g.userData;
            // Smooth fold-down pop-out back into the card!
            u.figure.rotation.x = -(Math.PI * 0.48) * kk * kk;
            u.figure.scale.setScalar(Math.max(0.01, 1 - kk * kk));
            u.pedestal.scale.setScalar(Math.max(0.01, 1 - kk));
          }
        }
      }
    }, lin).then(() => {
      if (g.parent) g.parent.remove(g);
      g.userData.reset();
    });
  }

  // --- Cinematic Finisher 1: Mermaid catches Pirate King (+50) ---
  // Darken deep-sea vignette -> vortex capture -> BANG cyan-gold flash & explosion!
  function clashMermaidKing(skPos, merPos, mode = 'full', seed = null) {
    const [t1, t2] = pickSubtitle('clashMermaidKing', seed);
    if (mode === 'off') {
      sfx.clashMermaid();
      showBanner(t1, t2, '#85f2e6', 2300, true);
      return Promise.resolve();
    }
    const from = skPos.clone(); from.y = TABLE_Y + 0.04;
    const to = merPos.clone(); to.y = TABLE_Y + 0.04;

    sfx.clashMermaid();
    setCinematic('dark-sea');
    pulseFxLight(0x28d6cc, 72, 1.8, 0.72);
    pulseCameraZoom(0.68, 1.6);
    lightPillar(to, 0x3ef0e0, 1.45);
    ringWave(from, 0x62f2e8, 2.8, 0.55);

    if (mode === 'fast') {
      showBanner(t1, t2, '#85f2e6', 1800, true);
      return tween(0.9, (k) => {
        if (k > 0.45 && cineEl?.classList.contains('dark-sea')) {
          setCinematic('flash-sea', 520);
          shakeCamera(0.32, 0.45);
          ringWave(to, 0x85f2e6, 4.4, 0.72);
          particleBurst(to.clone().add(V3(0, 0.7, 0)), 'star', 24, { color: 0xffe484, speed: 3.4, up: 3.0, size: 0.36 });
        }
      }, lin).then(() => setCinematic(''));
    }

    const kingG = getStandee(hasArt('sk-sad') ? 'sk-sad' : 'sk');
    const merG = getStandee(hasArt('mer-joy') ? 'mer-joy' : 'mer');
    kingG.userData.reset();
    merG.userData.reset();
    if (kingG.parent) kingG.parent.remove(kingG);
    if (merG.parent) merG.parent.remove(merG);
    kingG.position.copy(from);
    merG.position.copy(to);
    world.add(kingG);
    world.add(merG);

    const ku = kingG.userData;
    const mu = merG.userData;
    if (ku.sunburst) ku.sunburst.visible = false;
    ku.frontMat.color.setHex(0xd4e4f4);

    const total = 2.15;
    let flashed = false;
    let vortexBurst = false;
    return tween(total, (k) => {
      const t = k * total;
      if (t < 0.42) {
        const e = easeBack(t / 0.42);
        mu.figure.scale.set(1.12, Math.max(0.05, e * 1.12), 1);
        mu.figure.rotation.z = Math.sin(t * 14) * 0.06;
        ku.figure.scale.set(0.95, Math.max(0.05, e * 0.95), 1);
        ku.figure.rotation.z = Math.sin(t * 44) * 0.08;
      } else if (t < 1.18) {
        if (!flashed) {
          flashed = true;
          setCinematic('flash-sea', 540);
          showBanner(t1, t2, '#85f2e6', 2500, true);
          shakeCamera(0.4, 0.58);
          sfx.shrink();
          ringWave(to, 0xffffff, 4.6, 0.72);
          ringWave(to, 0x4ae0d0, 3.6, 0.65);
          particleBurst(from.clone().add(V3(0, 0.65, 0)), 'drop', 22, { color: 0x8ef2ff, speed: 2.8, up: 3.0, size: 0.28, additive: false, opacity: 0.92 });
        }
        const q = (t - 0.42) / 0.76;
        const e = q * q;
        kingG.position.lerpVectors(from, to, e);
        kingG.position.y = from.y + Math.sin(q * Math.PI) * 0.95;
        kingG.rotation.y = q * Math.PI * 4.5;
        kingG.scale.setScalar(Math.max(0.01, 0.9 * (1 - e)));
        mu.figure.position.y = 0.09 + Math.abs(Math.sin(t * 11)) * 0.16;
        mu.figure.rotation.z = Math.sin(t * 9) * 0.08;
        mu.figure.scale.set(1.14, 1.14, 1);
      } else {
        if (!vortexBurst) {
          vortexBurst = true;
          kingG.visible = false;
          shakeCamera(0.28, 0.4);
          ringWave(to, 0xffe27a, 4.2, 0.72);
          particleBurst(to.clone().add(V3(0, 0.85, 0)), 'star', 28, { color: 0xffe484, speed: 3.6, up: 3.2, size: 0.36, life: 0.95 });
          particleBurst(to.clone().add(V3(0, 0.7, 0)), 'drop', 18, { color: 0x9ef7ff, speed: 2.9, up: 2.8, size: 0.26, additive: false });
        }
        const q = (t - 1.18) / (total - 1.18);
        if (q < 0.72) {
          mu.figure.position.y = 0.09 + Math.abs(Math.sin(t * 12)) * 0.18;
          mu.figure.rotation.z = Math.sin(t * 8) * 0.07;
        } else {
          const out = (q - 0.72) / 0.28;
          mu.figure.scale.setScalar(Math.max(0.01, 1.14 * (1 - out * out)));
          mu.pedestal.scale.setScalar(Math.max(0.01, 1 - out));
        }
      }
    }, lin).then(() => {
      setCinematic('');
      kingG.visible = true;
      if (kingG.parent) kingG.parent.remove(kingG);
      if (merG.parent) merG.parent.remove(merG);
      kingG.userData.reset();
      merG.userData.reset();
    });
  }

  // --- Cinematic Finisher 2: Pirate King captures Pirates (+30 per pirate) ---
  // Royal crimson-gold darken -> giant King rises -> BANG golden thunder flash & pirate bow!
  function clashKingPirates(kingPos, capturedList, mode = 'full', seed = null) {
    const count = capturedList.length;
    const [t1, t2] = pickSubtitle('clashKingPirates', seed);
    const title = `${t1} (+${30 * count})`;
    if (mode === 'off') {
      sfx.clashKing();
      showBanner(title, t2, '#ffe07d', 2300, true);
      return Promise.resolve();
    }
    const base = kingPos.clone(); base.y = TABLE_Y + 0.04;

    sfx.clashKing();
    setCinematic('dark-king');
    pulseFxLight(0xffbe3b, 78, 1.85, 0.75);
    pulseCameraZoom(0.68, 1.55);
    lightPillar(base, 0xffc842, 1.5);

    if (mode === 'fast') {
      showBanner(title, t2, '#ffe07d', 1800, true);
      return tween(0.9, (k) => {
        if (k > 0.42 && cineEl?.classList.contains('dark-king')) {
          setCinematic('flash-gold', 560);
          shakeCamera(0.36, 0.5);
          ringWave(base, 0xffd866, 4.8, 0.72);
          particleBurst(base.clone().add(V3(0, 0.9, 0)), 'star', 26, { color: 0xffe484, speed: 3.6, up: 3.0, size: 0.36 });
        }
      }, lin).then(() => setCinematic(''));
    }

    const kingG = getStandee('sk');
    kingG.userData.reset();
    if (kingG.parent) kingG.parent.remove(kingG);
    kingG.position.copy(base);
    world.add(kingG);
    const ku = kingG.userData;

    const total = 2.05;
    let struck = false;
    return tween(total, (k) => {
      const t = k * total;
      if (t < 0.38) {
        const e = easeBack(t / 0.38);
        ku.pedestal.scale.setScalar(Math.min(1.15, e * 1.15));
        ku.figure.scale.setScalar(Math.max(0.05, e * 1.24));
        if (ku.sunburst) ku.sunburst.rotation.z = t * 2.5;
      } else if (t < 1.68) {
        if (!struck) {
          struck = true;
          setCinematic('flash-gold', 560);
          showBanner(title, t2, '#ffe07d', 2500, true);
          shakeCamera(0.44, 0.62);
          ringWave(base, 0xffffff, 5.2, 0.75);
          ringWave(base, 0xffcf4a, 4.1, 0.68);
          slashArc(base.clone().add(V3(0, 1.2, 0.42)), 0xffe699, -0.35, 1.55);
          particleBurst(base.clone().add(V3(0, 1.1, 0.2)), 'star', 30, { color: 0xffe27a, speed: 3.8, up: 3.2, size: 0.38, life: 0.95 });
          particleBurst(base.clone().add(V3(0, 0.5, 0)), 'glow', 20, { color: 0xffa838, speed: 3.2, up: 2.2, size: 0.34, life: 0.85 });
          capturedList.forEach((cap, idx) => {
            setTimeout(() => {
              sfx.bow();
              popStandee(cap.kind === 'tig' ? 'tig-sad' : 'pir-sad', cap.pos, { scale: 0.72, motion: 'sad', hold: 0.85, mode });
              coinsTo(cap.pos, base, 3);
            }, idx * 180);
          });
        }
        ku.figure.scale.setScalar(1.24 + Math.sin(t * 9) * 0.04);
        ku.figure.rotation.y = Math.sin(t * 4.5) * 0.16;
        if (ku.sunburst) ku.sunburst.rotation.z = t * 2.8;
      } else {
        const out = (t - 1.68) / (total - 1.68);
        ku.figure.scale.setScalar(Math.max(0.01, 1.24 * (1 - out * out)));
        ku.pedestal.scale.setScalar(Math.max(0.01, 1.15 * (1 - out)));
      }
    }, lin).then(() => {
      setCinematic('');
      if (kingG.parent) kingG.parent.remove(kingG);
      kingG.userData.reset();
    });
  }

  // --- Trick-end outcome beats ---
  // Pirate King shrinks and gets pulled toward the mermaid that caught him.
  function kingShrink(skPos, merPos, mode = 'full') {
    const from = skPos.clone(); from.y = TABLE_Y + 0.04;
    const to = merPos.clone(); to.y = TABLE_Y + 0.04;
    sfx.shrink();
    particleBurst(from.clone().add(V3(0, 0.5, 0)), 'drop', 16, { color: 0x8ef2ff, speed: 2.2, up: 2.6, size: 0.26, additive: false, opacity: 0.9 });
    if (mode !== 'full') return tween(0.35, () => {}, lin);
    const g = getStandee(hasArt('sk-sad') ? 'sk-sad' : 'sk');
    g.userData.reset();
    if (g.parent) g.parent.remove(g);
    g.position.copy(from);
    world.add(g);
    const u = g.userData;
    if (u.sunburst) u.sunburst.visible = false;
    u.frontMat.color.setHex(0xd8e2ef);
    const total = 1.05;
    return tween(total, (k) => {
      const t = k * total;
      if (t < 0.2) {
        // pops up in shock
        const e = easeBack(t / 0.2);
        u.figure.scale.set(1, Math.max(0.05, e), 1);
        g.scale.setScalar(0.85);
      } else if (t < 0.55) {
        // trembles and shrivels
        const q = (t - 0.2) / 0.35;
        g.scale.setScalar(0.85 - q * 0.45);
        u.figure.rotation.z = Math.sin(t * 40) * 0.08;
        u.figure.scale.set(1 + q * 0.1, 1 - q * 0.15, 1);
      } else {
        // sucked toward the mermaid and gone
        const q = (t - 0.55) / 0.5;
        const e = q * q;
        g.position.lerpVectors(from, to, e);
        g.position.y = from.y + Math.sin(q * Math.PI) * 0.6;
        g.rotation.y = q * Math.PI * 3;
        g.scale.setScalar(Math.max(0.01, 0.4 * (1 - e)));
      }
    }, lin).then(() => {
      if (g.parent) g.parent.remove(g);
      g.userData.reset();
      particleBurst(to.clone().add(V3(0, 0.6, 0)), 'star', 14, { color: 0x85f2e6, speed: 2.2, up: 2.2, size: 0.3 });
    });
  }

  // Short expression pop-up for trick-end reactions (joy, sulking, panic...).
  const POP_MOTION = {
    joy: (t, u) => {
      u.figure.position.y = 0.09 + Math.abs(Math.sin(t * 10)) * 0.14;
      u.figure.rotation.z = Math.sin(t * 8) * 0.06;
    },
    sad: (t, u) => {
      u.figure.rotation.z = 0.12 + Math.sin(t * 2.5) * 0.03;
      u.figure.scale.set(1.04, 0.95, 1);
    },
    panic: (t, u) => {
      u.figure.rotation.z = Math.sin(t * 34) * 0.06;
      u.figure.position.x = Math.sin(t * 17) * 0.05;
    },
  };
  function popStandee(key, pos, { scale = 0.8, motion = 'joy', hold = 0.6, mode = 'full' } = {}) {
    if (mode !== 'full' || !hasArt(key)) return Promise.resolve();
    const g = getStandee(key);
    g.userData.reset();
    if (g.parent) g.parent.remove(g);
    const b = pos.clone(); b.y = TABLE_Y + 0.04;
    g.position.copy(b);
    g.scale.setScalar(scale);
    world.add(g);
    const u = g.userData;
    const inT = 0.2;
    const outT = 0.2;
    const total = inT + hold + outT;
    const move = POP_MOTION[motion] || POP_MOTION.joy;
    return tween(total, (k) => {
      const t = k * total;
      if (t < inT) {
        const e = easeBack(t / inT);
        u.pedestal.scale.setScalar(Math.min(1, t / inT * 1.6));
        u.figure.rotation.x = -(Math.PI * 0.45) * (1 - Math.min(1, e));
        u.figure.scale.set(1, Math.max(0.05, e), 1);
      } else if (t < inT + hold) {
        move(t - inT, u);
      } else {
        const q = (t - inT - hold) / outT;
        u.figure.rotation.x = -(Math.PI * 0.48) * q * q;
        u.figure.scale.setScalar(Math.max(0.01, 1 - q * q));
        u.pedestal.scale.setScalar(Math.max(0.01, 1 - q));
      }
    }, lin).then(() => {
      if (g.parent) g.parent.remove(g);
      g.userData.reset();
    });
  }

  // Gold coins arcing from one spot to another (bonus points changing hands).
  function coinsTo(from, to, count = 3) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.SpriteMaterial({ map: texGlow, color: 0xffd04a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(m);
      sp.scale.setScalar(0.3);
      world.add(sp);
      const a = from.clone().add(V3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.3));
      const bpos = to.clone().add(V3(0, 0.25, 0));
      sfx.coin(i * 0.09);
      tween(0.55 + i * 0.07, (k) => {
        sp.position.lerpVectors(a, bpos, k);
        sp.position.y += Math.sin(k * Math.PI) * 0.9;
        m.opacity = k < 0.85 ? 1 : (1 - k) / 0.15;
      }, easeOut).then(() => { world.remove(sp); m.dispose(); });
    }
  }

  // Small storm cloud + sweat over a seat that just went over its bid.
  function bustCloud(pos, big = false) {
    sfx.bust();
    const p = pos.clone().add(V3(0, big ? 1.0 : 0.8, 0));
    particleBurst(p, 'mist', big ? 12 : 7, {
      color: 0x4c4f5c, speed: 0.5, up: 0.25, size: big ? 0.9 : 0.6, gravity: 0.05, additive: false, opacity: 0.75, life: 1.2,
    });
    sweatDrops(pos.clone().add(V3(0, -0.9, 0)), big ? 9 : 5);
  }

  function targetHit(pos) {
    sfx.target();
    ringWave(pos, 0x7cf0a0, 1.6, 0.5);
    setTimeout(() => ringWave(pos, 0xffffff, 1.1, 0.4), 120);
    particleBurst(pos.clone().add(V3(0, 0.3, 0)), 'star', 10, { color: 0x9cffb8, speed: 1.6, up: 2.0, size: 0.26 });
  }

  function cardImpact(pos, isBonus14 = false, isTrump = false) {
    particleBurst(pos.clone().add(V3(0, 0.08, 0)), 'mist', 5, {
      color: 0xd8c8a8, speed: 1.1, up: 0.45, size: 0.36, life: 0.42, gravity: -0.5, additive: false, opacity: 0.34,
    });
    if (isBonus14) {
      sfx.coin(0.05);
      particleBurst(pos.clone().add(V3(0, 0.32, 0)), 'star', 12, {
        color: isTrump ? 0xc494ff : 0xffdc6b, speed: 2.1, up: 2.0, size: 0.3, life: 0.72,
      });
    }
  }

  function trickWinBurst(pos, hasBonus = false) {
    ringWave(pos, 0xffd970, hasBonus ? 3.2 : 2.3, 0.62);
    particleBurst(pos.clone().add(V3(0, 0.22, 0)), 'star', hasBonus ? 20 : 12, {
      color: 0xffe484, speed: 2.3, up: 2.3, size: 0.3, life: 0.78,
    });
  }

  function medallionCheer(pos) {
    particleBurst(pos.clone().add(V3(0, 0.25, 0)), 'star', 10, {
      color: 0xffe280, speed: 1.7, up: 2.1, size: 0.26, life: 0.72,
    });
  }

  return {
    preloadStandees,
    isBusy: () => particles.length > 0,
    runSpecial,
    ringWave,
    lightPillar,
    slashArc,
    particleBurst,
    cardImpact,
    trickWinBurst,
    medallionCheer,
    showBanner,
    clashMermaidKing,
    clashKingPirates,
    kingShrink,
    popStandee,
    coinsTo,
    bustCloud,
    targetHit,
  };
}
