/* 3D Captain's Cabin / Ship Deck Table Scene
   Rich nocturnal atmosphere: hanging brass ship lantern, moonlit ocean,
   carved walnut captain's table with brass studs, woven emerald felt,
   nautical props (brass compass, scroll map, candle, gold doubloons, deck barrels),
   per-seat enameled brass medallions + 3D trick-win gold chips, dynamic VFX lighting & camera. */

import * as THREE from 'three';

export function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

export const easeOut = (k) => 1 - Math.pow(1 - k, 3);
export const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
export const easeBack = (k) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
export const lin = (k) => k;

export function createScene(canvas, speedGetter) {
  const isMobile = (window.matchMedia?.('(pointer: coarse)').matches ?? false)
    || Math.min(window.innerWidth, window.innerHeight) < 680;
  const maxDpr = isMobile ? 1.35 : 2;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile || (window.devicePixelRatio || 1) < 2,
    powerPreference: isMobile ? 'default' : 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x071325);
  scene.fog = new THREE.FogExp2(0x08172d, 0.02);

  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 350);

  // --- Lighting ---
  const hemi = new THREE.HemisphereLight(0x8db2f0, 0x2c1b0e, 0.72);
  scene.add(hemi);

  const moonLight = new THREE.DirectionalLight(0xaec8ff, 1.05);
  moonLight.position.set(-8, 15, -7);
  moonLight.castShadow = true;
  const moonShadowRes = isMobile ? 512 : 1024;
  moonLight.shadow.mapSize.set(moonShadowRes, moonShadowRes);
  moonLight.shadow.bias = -0.0004;
  Object.assign(moonLight.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 38 });
  scene.add(moonLight);

  // Subtle warm rim from behind right to separate cards & table edge
  const rimLight = new THREE.DirectionalLight(0xffcb85, 0.35);
  rimLight.position.set(7, 5, 6);
  scene.add(rimLight);

  // Main warm overhead brass lantern light (skip 6-face point shadow passes on mobile)
  const lanternLight = new THREE.PointLight(0xffbc62, 68, 22, 1.85);
  lanternLight.position.set(0, 4.55, 0.25);
  lanternLight.castShadow = !isMobile;
  if (!isMobile) {
    lanternLight.shadow.mapSize.set(1024, 1024);
    lanternLight.shadow.bias = -0.0005;
  }
  scene.add(lanternLight);

  // Accent light controlled by special card VFX
  const fxLight = new THREE.PointLight(0x8a5cff, 0, 14, 1.6);
  fxLight.position.set(0, 3.2, 0.4);
  scene.add(fxLight);

  const world = new THREE.Group();
  scene.add(world);

  // --- Deck planks ---
  const plankTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#3b2414';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      const y = (i * h) / 16;
      const ph = h / 16;
      g.fillStyle = `hsl(26, ${34 + (i % 3) * 5}%, ${16 + ((i * 7) % 6)}%)`;
      g.fillRect(0, y + 1, w, ph - 2);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, y, w, 2);
      // Wood grain lines
      for (let k = 0; k < 5; k++) {
        g.fillStyle = 'rgba(0,0,0,0.09)';
        g.fillRect(((i * 97 + k * 83) % w), y + 4 + ((k * 7) % (ph - 8)), 70 + (k * 23) % 90, 1.5);
      }
      // Plank butt joint & treenails
      const jx = ((i * 173 + 60) % (w - 80)) + 40;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(jx, y, 2, ph);
      g.fillStyle = 'rgba(20,12,6,0.75)';
      for (const dx of [-7, 7]) {
        g.beginPath(); g.arc(jx + dx, y + ph * 0.3, 2, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(jx + dx, y + ph * 0.7, 2, 0, Math.PI * 2); g.fill();
      }
    }
  }, [4, 4]);

  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x3b2110, roughness: 0.78 });
  const walnutMat = new THREE.MeshStandardMaterial({ color: 0x4b2914, roughness: 0.45, metalness: 0.08 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9ad4d, roughness: 0.3, metalness: 0.78 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.5, metalness: 0.7 });

  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(9.6, 10.2, 0.8, 64),
    new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.86 })
  );
  deck.position.y = -0.4;
  deck.receiveShadow = true;
  world.add(deck);

  // Bulwark & ship railing
  const rail = new THREE.Mesh(new THREE.TorusGeometry(9.45, 0.16, 10, 64), walnutMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 1.55;
  world.add(rail);

  const midRail = new THREE.Mesh(new THREE.TorusGeometry(9.45, 0.06, 8, 64), brassMat);
  midRail.rotation.x = Math.PI / 2;
  midRail.position.y = 0.9;
  world.add(midRail);

  const postGeo = new THREE.CylinderGeometry(0.085, 0.11, 1.55, 8);
  const capGeo = new THREE.SphereGeometry(0.11, 10, 8);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = Math.cos(a) * 9.45;
    const z = Math.sin(a) * 9.45;
    const p = new THREE.Mesh(postGeo, darkWoodMat);
    p.position.set(x, 0.77, z);
    world.add(p);
    if (i % 4 === 0) {
      const cap = new THREE.Mesh(capGeo, brassMat);
      cap.position.set(x, 1.66, z);
      world.add(cap);
    }
  }

  // Background barrels on deck edge for depth
  function addBarrel(x, z, rotY = 0) {
    const b = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.05, 14), darkWoodMat);
    body.position.y = 0.525;
    body.castShadow = true;
    body.receiveShadow = true;
    b.add(body);
    for (const hy of [0.22, 0.82]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.415, 0.024, 6, 18), ironMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      b.add(hoop);
    }
    b.position.set(x, 0, z);
    b.rotation.y = rotY;
    world.add(b);
  }
  addBarrel(-6.1, -4.6, 0.3);
  addBarrel(-5.2, -5.2, 1.1);
  addBarrel(5.8, -4.7, -0.4);

  // Masts & gently billowing moonlit sails
  const sailTex = canvasTex(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#e8ddc0');
    gr.addColorStop(1, '#c9ba96');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(85, 62, 35, 0.22)';
    g.lineWidth = 3;
    for (let i = 1; i < 8; i++) {
      g.beginPath(); g.moveTo(0, (i * h) / 8); g.lineTo(w, (i * h) / 8); g.stroke();
    }
    // Compass star emblem on sail
    g.save();
    g.translate(w / 2, h / 2);
    g.strokeStyle = 'rgba(30, 22, 14, 0.34)';
    g.fillStyle = 'rgba(30, 22, 14, 0.26)';
    g.lineWidth = 6;
    g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4);
      g.beginPath();
      g.moveTo(0, -110 * (i % 2 ? 0.6 : 1));
      g.lineTo(18, 0);
      g.lineTo(0, 18);
      g.closePath();
      g.fill();
    }
    g.restore();
  });

  const sails = [];
  for (const [x, z, s] of [[-7.6, -5.2, 1], [7.6, -5.2, 0.88]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 16, 10), darkWoodMat);
    mast.position.set(x, 8, z);
    mast.castShadow = true;
    world.add(mast);

    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 7.6 * s, 8), darkWoodMat);
    yard.rotation.z = Math.PI / 2;
    yard.position.set(x, 12.1 * s, z + 0.25);
    yard.rotation.y = x < 0 ? 0.28 : -0.28;
    world.add(yard);

    const sailGeo = new THREE.PlaneGeometry(7 * s, 5.8 * s, isMobile ? 5 : 8, isMobile ? 4 : 6);
    const sailMat = new THREE.MeshStandardMaterial({ map: sailTex, side: THREE.DoubleSide, roughness: 0.94 });
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(x, 9.1 * s, z + 0.35);
    sail.rotation.y = x < 0 ? 0.28 : -0.28;
    world.add(sail);
    sails.push({ geo: sailGeo, base: Float32Array.from(sailGeo.attributes.position.array), phase: x < 0 ? 0 : 1.7 });
  }

  // --- Ornate Captain's Table ---
  const table = new THREE.Group();
  world.add(table);

  // Carved pedestal base
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.35, 0.24, 24), walnutMat);
  pedBase.position.y = 0.12;
  pedBase.receiveShadow = true;
  table.add(pedBase);
  const pedLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.78, 1.05, 16), walnutMat);
  pedLeg.position.y = 0.72;
  pedLeg.castShadow = true;
  table.add(pedLeg);
  const pedRing = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 8, 24), brassMat);
  pedRing.rotation.x = Math.PI / 2;
  pedRing.position.y = 0.72;
  table.add(pedRing);

  // Table wooden body & raised rim
  const TABLE_R = 2.72;
  const FELT_R = 2.46;
  const TABLE_Y = 1.42;

  const tableWoodTex = canvasTex(512, 512, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, w * 0.36, w / 2, h / 2, w * 0.5);
    gr.addColorStop(0, '#5a3118');
    gr.addColorStop(0.55, '#472511');
    gr.addColorStop(1, '#311709');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,210,130,0.08)';
    for (let i = 0; i < 36; i++) {
      g.beginPath();
      g.arc(w / 2, h / 2, w * (0.36 + i * 0.004), 0, Math.PI * 2);
      g.stroke();
    }
  });
  const tableWoodMat = new THREE.MeshStandardMaterial({ map: tableWoodTex, roughness: 0.42, metalness: 0.1 });

  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R - 0.08, 0.22, 64), tableWoodMat);
  tableTop.position.y = TABLE_Y - 0.11;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  table.add(tableTop);

  // Raised molded rim + brass trim ring + studs
  const outerRim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R - 0.09, 0.085, 12, 64), walnutMat);
  outerRim.rotation.x = Math.PI / 2;
  outerRim.position.y = TABLE_Y + 0.025;
  outerRim.castShadow = true;
  outerRim.receiveShadow = true;
  table.add(outerRim);

  const innerBrassRing = new THREE.Mesh(new THREE.TorusGeometry(FELT_R + 0.02, 0.025, 8, 64), brassMat);
  innerBrassRing.rotation.x = Math.PI / 2;
  innerBrassRing.position.y = TABLE_Y + 0.015;
  table.add(innerBrassRing);

  const studGeo = new THREE.SphereGeometry(0.036, 8, 8);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const s = new THREE.Mesh(studGeo, brassMat);
    s.position.set(Math.cos(a) * (TABLE_R - 0.09), TABLE_Y + 0.1, Math.sin(a) * (TABLE_R - 0.09));
    s.scale.y = 0.55;
    table.add(s);
  }

  // Woven emerald felt with ornate compass rose & gold filigree
  const feltTex = canvasTex(1024, 1024, (g, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const gr = g.createRadialGradient(cx, cy, 40, cx, cy, w * 0.5);
    gr.addColorStop(0, '#1f6450');
    gr.addColorStop(0.58, '#14473a');
    gr.addColorStop(1, '#0b2b23');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);

    // Subtle felt cloth grain
    for (let i = 0; i < 9000; i++) {
      const x = (i * 1973) % w;
      const y = (i * 4127) % h;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.032)';
      g.fillRect(x, y, 2, 2);
    }

    // Concentric gold inlay rings
    g.strokeStyle = 'rgba(235, 194, 102, 0.62)';
    g.lineWidth = 7;
    g.beginPath(); g.arc(cx, cy, w * 0.465, 0, Math.PI * 2); g.stroke();

    g.strokeStyle = 'rgba(235, 194, 102, 0.35)';
    g.lineWidth = 2.5;
    g.beginPath(); g.arc(cx, cy, w * 0.442, 0, Math.PI * 2); g.stroke();

    // Degree tick marks around outer felt ring
    g.save();
    g.translate(cx, cy);
    for (let i = 0; i < 48; i++) {
      g.rotate((Math.PI * 2) / 48);
      g.strokeStyle = i % 6 === 0 ? 'rgba(242, 206, 120, 0.55)' : 'rgba(242, 206, 120, 0.22)';
      g.lineWidth = i % 6 === 0 ? 3 : 1.5;
      g.beginPath();
      g.moveTo(0, -w * 0.442);
      g.lineTo(0, -w * (i % 6 === 0 ? 0.415 : 0.428));
      g.stroke();
    }

    // Subtle center compass rose watermark
    g.strokeStyle = 'rgba(242, 206, 120, 0.16)';
    g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 148, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4);
      const len = i % 2 === 0 ? 185 : 125;
      g.fillStyle = 'rgba(242, 206, 120, 0.12)';
      g.beginPath();
      g.moveTo(0, -len);
      g.lineTo(22, 0);
      g.lineTo(0, 22);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(242, 206, 120, 0.22)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -len);
      g.lineTo(-22, 0);
      g.lineTo(0, 22);
      g.closePath();
      g.stroke();
    }
    g.restore();
  });

  const felt = new THREE.Mesh(
    new THREE.CircleGeometry(FELT_R, 64),
    new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.92, metalness: 0.02 })
  );
  felt.rotation.x = -Math.PI / 2;
  felt.position.y = TABLE_Y + 0.004;
  felt.receiveShadow = true;
  table.add(felt);

  // --- Tabletop atmospheric props (placed cleanly outside play circle) ---
  // 1. Small brass compass on back-right rim
  const compass = new THREE.Group();
  const cBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.07, 20), brassMat);
  cBase.castShadow = true;
  compass.add(cBase);
  const cDial = new THREE.Mesh(
    new THREE.CircleGeometry(0.18, 20),
    new THREE.MeshStandardMaterial({ color: 0xf4e8c8, roughness: 0.4 })
  );
  cDial.rotation.x = -Math.PI / 2;
  cDial.position.y = 0.037;
  compass.add(cDial);
  const cNeedle = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, 0.01, 0.26),
    new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.3, metalness: 0.5 })
  );
  cNeedle.position.y = 0.044;
  compass.add(cNeedle);
  compass.position.set(1.88, TABLE_Y + 0.04, -1.86);
  table.add(compass);

  // 2. Rolled treasure map scroll on back-left rim
  const scroll = new THREE.Group();
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xdec896, roughness: 0.85 });
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 12), paperMat);
  roll.rotation.z = Math.PI / 2;
  roll.castShadow = true;
  scroll.add(roll);
  const ribbon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.081, 0.081, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.6 })
  );
  ribbon.rotation.z = Math.PI / 2;
  scroll.add(ribbon);
  scroll.position.set(-1.9, TABLE_Y + 0.08, -1.82);
  scroll.rotation.y = 0.72;
  table.add(scroll);

  // 3. Small doubloon pile near compass
  const doubloonGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.024, 14);
  for (const [dx, dy, dz] of [[1.52, 0.012, -2.02], [1.54, 0.036, -2.01], [1.51, 0.06, -2.03], [1.67, 0.012, -2.07]]) {
    const coin = new THREE.Mesh(doubloonGeo, brassMat);
    coin.position.set(dx, TABLE_Y + dy, dz);
    coin.castShadow = true;
    table.add(coin);
  }

  // 4. Hanging brass ship lantern above the table (gentle sway)
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(0, 7.6, 0.25);
  world.add(lanternGroup);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.8, 6), darkWoodMat);
  rope.position.y = -1.4;
  lanternGroup.add(rope);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 8), brassMat);
  lanternCap.position.y = -2.85;
  lanternGroup.add(lanternCap);
  const lanternGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.14, 0.34, 8),
    new THREE.MeshBasicMaterial({ color: 0xffdf96 })
  );
  lanternGlass.position.y = -3.1;
  lanternGroup.add(lanternGlass);
  const lanternBot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.08, 8), brassMat);
  lanternBot.position.y = -3.3;
  lanternGroup.add(lanternBot);

  // --- Moonlit Ocean & Night Sky ---
  const seaSegs = isMobile ? 28 : 48;
  const seaGeo = new THREE.PlaneGeometry(240, 240, seaSegs, seaSegs);
  const sea = new THREE.Mesh(
    seaGeo,
    new THREE.MeshStandardMaterial({ color: 0x0a2748, roughness: 0.28, metalness: 0.35, flatShading: true })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -2.25;
  scene.add(sea);
  const seaBase = Float32Array.from(seaGeo.attributes.position.array);

  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(7.2, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff3cc, fog: false })
  );
  moonMesh.position.set(-54, 48, -125);
  scene.add(moonMesh);

  // Moon soft glow sprite
  const moonHaloTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255, 244, 200, 0.55)');
    gr.addColorStop(0.45, 'rgba(170, 205, 255, 0.18)');
    gr.addColorStop(1, 'rgba(170, 205, 255, 0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: moonHaloTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })
  );
  moonHalo.position.copy(moonMesh.position);
  moonHalo.scale.setScalar(42);
  scene.add(moonHalo);

  // Starfield
  {
    const N = 450;
    const arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * 1.15 + 0.12;
      const r = 175;
      arr[i * 3] = Math.cos(th) * Math.sin(ph) * r;
      arr[i * 3 + 1] = Math.cos(ph) * r * 0.85 + 12;
      arr[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r - 35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xdce9ff, size: 1.8, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.82 })));
  }

  // --- Per-seat Captain Medallions & Trick-Win Chips ---
  const COATS = [0x1c7a7a, 0xc93a36, 0xd4961c, 0x6f43b8, 0x2f8c56, 0x3b72ba, 0xb85828, 0x8a4b76];
  const coinDiscGeo = new THREE.CylinderGeometry(0.3, 0.31, 0.068, 28);
  const coinFaceGeo = new THREE.CircleGeometry(0.255, 28);
  const coinRingGeo = new THREE.RingGeometry(0.36, 0.45, 32);
  const winPipGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.032, 16);

  function makeCoinTex(letter, hex) {
    return canvasTex(128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w * 0.4, h * 0.35, 6, w / 2, h / 2, w * 0.5);
      gr.addColorStop(0, '#' + hex.toString(16).padStart(6, '0'));
      gr.addColorStop(1, '#18120c');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(246, 214, 128, 0.85)';
      g.lineWidth = 7;
      g.beginPath(); g.arc(w / 2, h / 2, 54, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff9e6';
      g.font = '900 58px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(letter, w / 2, h / 2 + 3);
    });
  }

  function createSeatMedallion(seatIndex, name) {
    const g = new THREE.Group();
    const col = COATS[seatIndex % COATS.length];
    const disc = new THREE.Mesh(coinDiscGeo, brassMat);
    disc.castShadow = true;
    disc.receiveShadow = true;
    g.add(disc);

    const tex = makeCoinTex([...name][0] || '?', col);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
    const face = new THREE.Mesh(coinFaceGeo, faceMat);
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.036;
    disc.add(face);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe084,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(coinRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.visible = false;
    g.add(ring);

    // Container for won-trick gold chip stack beside the medallion
    const chips = new THREE.Group();
    chips.position.set(0.42, -0.02, 0.14);
    g.add(chips);

    g.userData = { disc, ring, ringMat, faceMat, tex, chips, chipCount: 0, baseY: TABLE_Y + 0.04 };
    return g;
  }

  function updateSeatChips(medallion, wonCount) {
    if (!medallion?.userData) return;
    const u = medallion.userData;
    if (u.chipCount === wonCount) return;
    while (u.chips.children.length > wonCount) {
      u.chips.remove(u.chips.children[u.chips.children.length - 1]);
    }
    for (let i = u.chips.children.length; i < wonCount; i++) {
      const pip = new THREE.Mesh(winPipGeo, brassMat);
      const col = Math.floor(i / 5);
      const row = i % 5;
      pip.position.set(col * 0.19, 0.016 + row * 0.034, (row % 2 ? 0.008 : -0.008));
      pip.castShadow = true;
      u.chips.add(pip);
    }
    u.chipCount = wonCount;
  }

  function disposeSeatMedallion(medallion) {
    if (!medallion?.userData) return;
    medallion.userData.tex?.dispose();
    medallion.userData.faceMat?.dispose();
    medallion.userData.ringMat?.dispose();
    if (medallion.parent) medallion.parent.remove(medallion);
  }

  // --- Tweens (dt-driven, pause-safe) ---
  const tweens = [];
  function tween(dur, fn, ease = easeOut) {
    const speed = speedGetter ? speedGetter() : 1;
    return new Promise((res) => {
      tweens.push({ t: 0, dur: Math.max(0.001, dur * speed), fn, ease, res });
    });
  }

  // --- Camera framing, parallax, push, and damped shake ---
  const camBase = new THREE.Vector3();
  const camLook = new THREE.Vector3(0, 1.42, 0.35);
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const camFx = { shakeMag: 0, shakeT: 0, shakeDur: 0.001, push: 0, pushTarget: 0 };

  window.addEventListener('pointermove', (e) => {
    pointer.tx = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * 2;
    pointer.ty = ((e.clientY / Math.max(1, window.innerHeight)) - 0.5) * 2;
  }, { passive: true });

  function shakeCamera(mag = 0.2, dur = 0.45) {
    const speed = speedGetter ? speedGetter() : 1;
    camFx.shakeMag = Math.max(camFx.shakeMag, mag);
    camFx.shakeT = 0;
    camFx.shakeDur = Math.max(0.05, dur * speed);
  }

  function pulseCameraZoom(amount = 0.45, dur = 0.6) {
    const prev = camFx.pushTarget;
    camFx.pushTarget = Math.max(prev, amount);
    return tween(dur, (k) => {
      camFx.pushTarget = amount * (1 - k);
    }, easeInOut).then(() => { camFx.pushTarget = 0; });
  }

  function pulseFxLight(hexColor, intensity = 52, dur = 1.0, dimLantern = 0) {
    fxLight.color.setHex(hexColor);
    const baseLantern = 68;
    return tween(dur, (k) => {
      const env = Math.sin(k * Math.PI);
      fxLight.intensity = intensity * env;
      if (dimLantern > 0) lanternBias = -baseLantern * dimLantern * env;
    }, lin).then(() => {
      fxLight.intensity = 0;
      lanternBias = 0;
    });
  }

  let lanternBias = 0;

  function fit() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    const portrait = w / Math.max(1, h) < 1.08;
    if (portrait) {
      const d = Math.min(16.0, Math.max(8.5, 7.6 / (2 * Math.tan((25 * Math.PI) / 180) * camera.aspect)));
      camera.fov = 47;
      camBase.set(0, d * 0.78, d * 0.56);
      camLook.set(0, 1.32, 0.72);
    } else {
      camera.fov = 43;
      camBase.set(0, 6.45, 5.95);
      camLook.set(0, 1.42, 0.26);
    }
    camera.position.copy(camBase);
    camera.lookAt(camLook);
    camera.updateProjectionMatrix();
  }

  // --- Render Loop (adaptive FPS + throttled CPU wave/sail updates + hidden-tab pause) ---
  const frameHooks = new Set();
  function onFrame(fn) {
    frameHooks.add(fn);
    return () => frameHooks.delete(fn);
  }

  let demandFn = null;
  function setDemandFn(fn) {
    demandFn = fn;
  }

  const _dirToLook = new THREE.Vector3();
  const waveInterval = isMobile ? 0.08 : 0.045;
  const idleFrameMs = isMobile ? 50 : 38;
  let waveAccum = waveInterval;
  let last = performance.now();
  let lastRender = 0;
  let elapsed = 0;

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) last = performance.now();
  });

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;

    const highActivity = tweens.length > 0
      || camFx.shakeMag > 0.001
      || fxLight.intensity > 0.01
      || (demandFn ? demandFn() : false);

    if (!highActivity && now - lastRender < idleFrameMs) return;
    lastRender = now;

    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    elapsed += dt;
    const t = elapsed;

    // Step tweens
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.fn(tw.ease(k));
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.res();
      }
    }

    // Gentle ship sway & compass needle drift
    world.rotation.z = Math.sin(t * 0.55) * 0.0085;
    world.rotation.x = Math.sin(t * 0.42 + 1.2) * 0.0055;
    lanternGroup.rotation.z = -world.rotation.z * 2.1 + Math.sin(t * 1.15) * 0.03;
    lanternGroup.rotation.x = -world.rotation.x * 2.1 + Math.cos(t * 0.9) * 0.02;
    cNeedle.rotation.y = Math.sin(t * 0.7) * 0.25 + 0.6;

    // Lantern subtle warm flicker
    const flicker = Math.sin(t * 6.5) * 3.2 + Math.sin(t * 13.7) * 1.6;
    lanternLight.intensity = Math.max(12, 68 + flicker + lanternBias);

    // Throttled CPU ocean wave & sail billow updates (~12.5Hz mobile / ~22Hz desktop)
    waveAccum += dt;
    if (waveAccum >= waveInterval) {
      waveAccum = 0;
      const pa = seaGeo.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const x = seaBase[i * 3];
        const y = seaBase[i * 3 + 1];
        pa.array[i * 3 + 2] = Math.sin(x * 0.11 + t * 0.85) * 0.42 + Math.cos(y * 0.14 + t * 0.65) * 0.36;
      }
      pa.needsUpdate = true;

      for (const s of sails) {
        const sp = s.geo.attributes.position;
        for (let i = 0; i < sp.count; i++) {
          const bx = s.base[i * 3];
          const by = s.base[i * 3 + 1];
          const edge = 1 - Math.abs(by) / 3.2;
          sp.array[i * 3 + 2] = Math.max(0, edge) * (0.55 + Math.sin(t * 1.4 + bx * 0.5 + s.phase) * 0.18);
        }
        sp.needsUpdate = true;
      }
    }

    // Smooth camera parallax + zoom push + damped shake
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 4);
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 4);
    camFx.push += (camFx.pushTarget - camFx.push) * Math.min(1, dt * 7);

    _dirToLook.subVectors(camLook, camBase).normalize();
    camera.position.copy(camBase)
      .addScaledVector(_dirToLook, camFx.push);
    camera.position.x += pointer.x * 0.22;
    camera.position.y -= pointer.y * 0.12;

    if (camFx.shakeT < camFx.shakeDur && camFx.shakeMag > 0.001) {
      camFx.shakeT += dt;
      const decay = Math.max(0, 1 - camFx.shakeT / camFx.shakeDur);
      const m = camFx.shakeMag * decay * decay;
      camera.position.x += (Math.random() - 0.5) * m;
      camera.position.y += (Math.random() - 0.5) * m;
      camera.position.z += (Math.random() - 0.5) * m * 0.5;
      if (decay <= 0) camFx.shakeMag = 0;
    }
    camera.lookAt(camLook);

    for (const fn of frameHooks) fn(dt, t);
    renderer.render(scene, camera);
  }

  window.addEventListener('resize', fit);
  fit();
  requestAnimationFrame(loop);

  return {
    THREE,
    renderer,
    scene,
    camera,
    world,
    table,
    TABLE_Y,
    TABLE_R,
    FELT_R,
    isMobile,
    tween,
    onFrame,
    setDemandFn,
    fit,
    shakeCamera,
    pulseCameraZoom,
    pulseFxLight,
    createSeatMedallion,
    updateSeatChips,
    disposeSeatMedallion,
  };
}
