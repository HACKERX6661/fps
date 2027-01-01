/* Rival Arena — game.js
   Original 1v1 round-based browser FPS duel (Rivals-inspired format, original code + assets).
   Built on three.js r128 (vendored locally as three.min.js). */
(function () {
  'use strict';

  /* ============================================================
     HELPERS
     ============================================================ */
  var $ = function (id) { return document.getElementById(id); };
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function t(key, vars) {
    try { if (window.FpsI18n && FpsI18n.t) return FpsI18n.t(key, vars); } catch (e) {}
    return key;
  }
  function isTouchDevice() {
    try { return (window.matchMedia && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window && navigator.maxTouchPoints > 0); } catch (e) { return false; }
  }
  var TOUCH = isTouchDevice() || /[?&]touch=1/.test(location.search);
  var NOLOCK = /[?&]nolock=1/.test(location.search);
  if (TOUCH) document.body.classList.add('touch');

  if (typeof THREE === 'undefined') {
    $('loading').classList.add('hidden');
    $('fatal').classList.remove('hidden');
    return;
  }

  /* ============================================================
     AUDIO FACADE (audio.js is optional, all calls are safe no-ops without it)
     ============================================================ */
  var SFX = {
    init: function () { if (window.FpsAudio) { try { FpsAudio.init(); } catch (e) {} } },
    play: function (name, opts) { if (window.FpsAudio) { try { FpsAudio.play(name, opts || {}); } catch (e) {} } },
    at: function (name, x, y, z, opts) { if (window.FpsAudio) { try { FpsAudio.playAt(name, x, y, z, opts || {}); } catch (e) {} } },
    listener: function (x, y, z, fx, fy, fz) { if (window.FpsAudio && FpsAudio.setListener) { try { FpsAudio.setListener({ x: x, y: y, z: z, fx: fx, fy: fy, fz: fz }); } catch (e) {} } },
    muted: function (m) { if (window.FpsAudio) { try { FpsAudio.setMuted(!!m); } catch (e) {} } },
    ambient: function (on) { if (window.FpsAudio) { try { if (on && FpsAudio.startAmbient) FpsAudio.startAmbient(); if (!on && FpsAudio.stopAmbient) FpsAudio.stopAmbient(); } catch (e) {} } }
  };

  /* ============================================================
     SAVE DATA (localStorage, guarded)
     ============================================================ */
  var SAVE_KEY = 'fps.save.v2';
  var save = {
    coins: 0, skin: 'default', skins: { 'default': true },
    difficulty: 'normal', map: 'random',
    sound: true, music: true, sens: 1,
    quality: TOUCH ? 'medium' : 'high'
  };
  var saveCustom = {};
  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          saveCustom = o;
          ['coins', 'skin', 'difficulty', 'map', 'sound', 'music', 'sens', 'quality'].forEach(function (k) { if (k in o) save[k] = o[k]; });
          if (o.skins && typeof o.skins === 'object') { save.skins = Object.assign({ 'default': true }, o.skins); }
        }
      }
    } catch (e) {}
    save.coins = Math.max(0, Math.floor(+save.coins || 0));
    if (['easy', 'normal', 'hard'].indexOf(save.difficulty) < 0) save.difficulty = 'normal';
    if (['random', 'warehouse', 'desert', 'cyber'].indexOf(save.map) < 0) save.map = 'random';
    if (['low', 'medium', 'high'].indexOf(save.quality) < 0) save.quality = TOUCH ? 'medium' : 'high';
    if (['default', 'gold', 'neon', 'lava'].indexOf(save.skin) < 0 || !save.skins[save.skin]) save.skin = 'default';
    save.sens = clamp(+save.sens || 1, 0.3, 2);
  }
  function writeSave() {
    try {
      var o = Object.assign({}, saveCustom, { coins: save.coins, skin: save.skin, skins: save.skins, difficulty: save.difficulty, map: save.map, sound: save.sound, music: save.music, sens: save.sens, quality: save.quality });
      localStorage.setItem(SAVE_KEY, JSON.stringify(o));
    } catch (e) {}
  }
  loadSave();

  /* ============================================================
     RENDERER / SCENE / LIGHTS
     ============================================================ */
  var canvas = $('game-canvas');
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    $('loading').classList.add('hidden');
    $('fatal').classList.remove('hidden');
    var fp = $('fatal').querySelector('p');
    if (fp) fp.textContent = 'WebGL is not available in this browser. Try Chrome, Edge or Firefox on a device with hardware acceleration enabled.';
    return;
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(1);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.06, 700);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  var hemi = new THREE.HemisphereLight(0xdfe9ff, 0x2c3550, 0.95);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff1dc, 1.3);
  sun.position.set(42, 78, 30);
  sun.castShadow = true;
  sun.shadow.camera.left = -58; sun.shadow.camera.right = 58;
  sun.shadow.camera.top = 58; sun.shadow.camera.bottom = -58;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  scene.add(sun.target);

  function applyQuality(q) {
    save.quality = q;
    var dpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : (q === 'medium' ? 1.5 : 1));
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    var shadows = q !== 'low';
    sun.castShadow = shadows;
    renderer.shadowMap.enabled = shadows;
    var size = q === 'high' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    if (scene.fog) { /* fog stays per map */ }
    scene.traverse(function (o) { if (o.isMesh && o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.needsUpdate = true; }); } });
  }

  /* ============================================================
     ARENA / MAPS  (all original layouts)
     ============================================================ */
  var ARENA_HALF = 56;          // play area: x,z in [-56, 56]
  var STEP = 0.8;               // max step-up height
  var world = new THREE.Group(); scene.add(world);
  var obstacles = [];           // {kind:'box'|'ramp', minX,maxX,minZ,maxZ, minY,maxY | z0,z1,h0,h1}
  var solidMeshes = [];         // meshes used for raycasts + collisions list
  var animatedMap = [];         // {mesh, fn(t)} per-frame map animations
  var currentMapKey = 'warehouse';

  var MAT = {
    metal: function (c, rough, metal) { return new THREE.MeshStandardMaterial({ color: c, roughness: rough === undefined ? 0.6 : rough, metalness: metal === undefined ? 0.25 : metal }); },
    glow: function (c, k) { return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k || 0.8, roughness: 0.4 }); }
  };

  function addBox(x, z, sx, sy, sz, mat, y) {
    y = y || 0;
    var m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y + sy / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    world.add(m); solidMeshes.push(m);
    obstacles.push({ kind: 'box', minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2, minY: y, maxY: y + sy });
    return m;
  }

  // Ramp rising along z: height h0 at z0, height h1 at z1 (z0 may be > z1). Width sx centered at x.
  function addRamp(x, z0, z1, sx, h0, h1, mat) {
    var w = sx / 2, xa = x - w, xb = x + w;
    var A = [xa, 0, z0], B = [xb, 0, z0], C = [xb, 0, z1], D = [xa, 0, z1];
    var E = [xa, h0, z0], F = [xb, h0, z0], G = [xb, h1, z1], H = [xa, h1, z1];
    var tris = [
      E, F, G, E, G, H,          // top
      A, B, F, A, F, E,          // low/high end at z0
      D, C, G, D, G, H,          // end at z1
      A, E, H, A, H, D,          // side x = xa
      B, F, G, B, G, C           // side x = xb
    ];
    var pos = new Float32Array(tris.length * 3);
    for (var i = 0; i < tris.length; i++) { pos[i * 3] = tris[i][0]; pos[i * 3 + 1] = tris[i][1]; pos[i * 3 + 2] = tris[i][2]; }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    var mm = mat.clone(); mm.side = THREE.DoubleSide;
    var mesh = new THREE.Mesh(geo, mm);
    mesh.castShadow = true; mesh.receiveShadow = true;
    world.add(mesh); solidMeshes.push(mesh);
    obstacles.push({ kind: 'ramp', minX: xa, maxX: xb, minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), z0: z0, z1: z1, h0: h0, h1: h1, minY: 0, maxY: Math.max(h0, h1) });
    return mesh;
  }

  function rampHeightAt(obs, z) {
    var k = clamp((z - obs.z0) / (obs.z1 - obs.z0), 0, 1);
    return obs.h0 + (obs.h1 - obs.h0) * k;
  }

  // Highest surface under (x,z) that the entity can stand on without climbing more than STEP.
  function groundAt(x, z, feetY) {
    var g = 0;
    for (var i = 0; i < obstacles.length; i++) {
      var o = obstacles[i];
      if (x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) continue;
      var h = o.kind === 'ramp' ? rampHeightAt(o, z) : o.maxY;
      if (h <= feetY + STEP && h > g) g = h;
    }
    return g;
  }

  // Would a body (radius r, from feetY+STEP to feetY+height) overlap any obstacle at (x,z)?
  function blockedAt(x, z, feetY, r, height) {
    var lo = feetY + STEP, hi = feetY + height;
    for (var i = 0; i < obstacles.length; i++) {
      var o = obstacles[i];
      if (x + r <= o.minX || x - r >= o.maxX || z + r <= o.minZ || z - r >= o.maxZ) continue;
      var top = o.kind === 'ramp' ? rampHeightAt(o, z) : o.maxY;
      var bot = o.kind === 'ramp' ? 0 : o.minY;
      if (top > lo && bot < hi) return true;
    }
    return false;
  }

  function clearWorld() {
    while (world.children.length) {
      var c = world.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) { (Array.isArray(c.material) ? c.material : [c.material]).forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); }); }
    }
    obstacles.length = 0; solidMeshes.length = 0; animatedMap.length = 0;
  }

  function addFloor(color, size) {
    var f = new THREE.Mesh(new THREE.PlaneGeometry(size || 160, size || 160), new THREE.MeshStandardMaterial({ color: color, roughness: 0.92 }));
    f.rotation.x = -Math.PI / 2; f.receiveShadow = true;
    world.add(f); solidMeshes.push(f);
    return f;
  }

  function addBoundaryWalls(mat, h) {
    var s = ARENA_HALF + 4, len = (s + 4) * 2;
    addBox(0, -(s), len, h, 4, mat);
    addBox(0, (s), len, h, 4, mat);
    addBox(-(s), 0, 4, h, len, mat);
    addBox((s), 0, 4, h, len, mat);
  }

  function makeLabel(text, color, bg, w, h, px) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 128;
    var ctx = c.getContext('2d');
    ctx.fillStyle = bg || '#0b1322'; ctx.fillRect(0, 0, 512, 128);
    ctx.font = '900 ' + (px || 64) + 'px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = color || '#ff7a1a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 68);
    var tex = new THREE.CanvasTexture(c);
    var mat = new THREE.MeshBasicMaterial({ map: tex });
    return new THREE.Mesh(new THREE.PlaneGeometry(w || 14, h || 3.5), mat);
  }

  /* ---------- MAP 1: DOCKSIDE (shipping containers, cranes) ---------- */
  function buildDockside() {
    scene.background = new THREE.Color(0x8ec5f0);
    scene.fog = new THREE.Fog(0x8ec5f0, 70, 190);
    hemi.intensity = 1.0; sun.intensity = 1.35; sun.color.setHex(0xfff1dc);
    addFloor(0x5d6b7d, 170);
    var asphalt = MAT.metal(0x3a4658, 0.9, 0.1);
    var blue = MAT.metal(0x1f6fb2, 0.55, 0.35), red = MAT.metal(0xc0392b, 0.55, 0.3), orange = MAT.metal(0xe67e22, 0.55, 0.3), green = MAT.metal(0x2e8b57, 0.6, 0.3);
    var grey = MAT.metal(0x8a97a8, 0.5, 0.5);

    // Central two-storey container stack with ramps on both sides
    addBox(0, 0, 16, 5, 16, blue);
    addBox(-4, -10.5, 8, 5, 5, red, 0);
    addBox(10, 12, 14, 5, 6, orange);
    addBox(10, 12, 14, 4.5, 6, green, 5);
    addBox(-12, 12, 6, 5, 14, green);
    addBox(-10, -18, 14, 5, 6, orange);
    addBox(20, -14, 6, 5, 16, blue);
    addBox(-22, -6, 6, 5, 12, red);
    addBox(-24, 24, 10, 6, 10, grey);
    addBox(26, 26, 10, 6, 10, grey);
    // Ramps to the central platform (north & south)
    addRamp(0, 14.5, 8.5, 6, 0, 5, asphalt);
    addRamp(0, -14.5, -8.5, 6, 0, 5, asphalt);
    // Low barriers around spawns
    addBox(0, 26, 22, 1.4, 1.2, grey);
    addBox(0, -26, 22, 1.4, 1.2, grey);
    addBox(22, 11, 1.2, 1.4, 10, grey);
    addBox(22, -11, 1.2, 1.4, 10, grey);
    addBox(-22, 11, 1.2, 1.4, 10, grey);
    addBox(-22, -11, 1.2, 1.4, 10, grey);
    // Cranes (decor, out of bounds)
    var craneMat = MAT.metal(0xe67e22, 0.5, 0.4);
    [-52, 52].forEach(function (z) {
      addBox(-70, z, 3, 34, 3, craneMat);
      addBox(-58, z, 27, 2, 2, craneMat, 33);
      var hook = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), MAT.metal(0x2d3748, 0.4, 0.6));
      hook.position.set(-46, 26, z); world.add(hook);
      animatedMap.push({ mesh: hook, t0: Math.random() * 6, fn: function (m, t) { m.position.y = 26 + Math.sin(t * 0.6 + 0) * 2.2; } });
    });
    var sign = makeLabel('DOCKSIDE', '#ffb020', '#0b1322', 20, 5, 78);
    sign.position.set(0, 13.5, -31); world.add(sign);
    addBoundaryWalls(MAT.metal(0x64748b, 0.85, 0.1), 9);
  }

  /* ---------- MAP 2: SANDSTONE RUINS ---------- */
  function buildSandstone() {
    scene.background = new THREE.Color(0xf3d9a4);
    scene.fog = new THREE.Fog(0xf3d9a4, 65, 185);
    hemi.intensity = 0.9; sun.intensity = 1.5; sun.color.setHex(0xffe8c4);
    addFloor(0xc99758, 170);
    var sand = MAT.metal(0xb9793f, 0.92, 0.02);
    var sand2 = MAT.metal(0xa86a35, 0.9, 0.02);
    var stone = MAT.metal(0xd9b27c, 0.85, 0.02);
    var col = MAT.metal(0xe4c28f, 0.8, 0.02);

    // Central raised temple
    addBox(0, 0, 14, 4.6, 14, stone);
    addBox(0, 0, 6, 3.4, 6, sand2, 4.6);
    addRamp(0, 13, 7, 5.4, 0, 4.6, sand);
    addRamp(0, -13, -7, 5.4, 0, 4.6, sand);
    // Corner ruins
    addBox(-20, -20, 12, 7, 12, sand);
    addBox(20, 20, 12, 7, 12, sand);
    addBox(-20, 20, 12, 5, 12, sand2);
    addBox(20, -20, 12, 5, 12, sand2);
    // Arch gate (north)
    addBox(-8, -30, 4, 12, 4, col);
    addBox(8, -30, 4, 12, 4, col);
    addBox(0, -30, 20, 3, 4, col, 12);
    // Pillars & walls
    [[-10, 10], [10, -10], [-30, 4], [30, -4]].forEach(function (p) { addBox(p[0], p[1], 2.6, 9, 2.6, col); });
    addBox(-8, 30, 16, 3, 1.6, sand2);
    addBox(8, -6, 1.6, 3, 16, sand2);
    addBox(-34, 24, 10, 3.5, 2, sand);
    addBox(34, -24, 10, 3.5, 2, sand);
    // Obelisks (decor)
    [[-44, -40], [44, 40], [44, -40], [-44, 40]].forEach(function (p) {
      addBox(p[0], p[1], 3, 14, 3, MAT.metal(0xc99556, 0.7, 0.05));
      addBox(p[0], p[1], 1.6, 2.6, 1.6, MAT.glow(0xffc23d, 0.6), 14);
    });
    var sign = makeLabel('SANDSTONE', '#5b2d0c', '#ffcf7a', 20, 5, 74);
    sign.position.set(0, 17.5, -32.6); world.add(sign);
    addBoundaryWalls(sand2, 10);
  }

  /* ---------- MAP 3: NEON GRID ---------- */
  function buildNeon() {
    scene.background = new THREE.Color(0x05060f);
    scene.fog = new THREE.Fog(0x05060f, 40, 150);
    hemi.intensity = 0.55; sun.intensity = 0.75; sun.color.setHex(0xbfd8ff);
    addFloor(0x0b1022, 170);
    var dark = MAT.metal(0x111a33, 0.35, 0.7);
    var cyan = MAT.glow(0x19e3ff, 0.9), pink = MAT.glow(0xff2e88, 0.9), yellow = MAT.glow(0xffd23f, 0.75);

    addBox(0, 0, 14, 5.2, 14, dark);
    addBox(-4, 0, 4, 0.25, 12, cyan, 5.2);
    addBox(4, 0, 4, 0.25, 12, pink, 5.2);
    addRamp(0, 14, 7, 6, 0, 5.2, dark);
    addRamp(0, -14, -7, 6, 0, 5.2, dark);
    addBox(-22, -16, 8, 6, 8, dark);
    addBox(-22, -16, 8.4, 0.5, 8.4, cyan, 3);
    addBox(22, 16, 8, 6, 8, dark);
    addBox(22, 16, 8.4, 0.5, 8.4, pink, 3);
    addBox(22, -18, 6, 8, 6, dark);
    addBox(-22, 18, 6, 8, 6, dark);
    addBox(0, 26, 18, 1.6, 1.4, dark);
    addBox(0, -26, 18, 1.6, 1.4, yellow);
    addBox(26, 0, 1.4, 1.6, 18, dark);
    addBox(-26, 0, 1.4, 1.6, 18, yellow);
    addBox(-12, 30, 10, 4, 5, dark);
    addBox(12, -30, 10, 4, 5, dark);
    [[-34, -34], [34, 34], [-34, 34], [34, -34]].forEach(function (p, i) {
      addBox(p[0], p[1], 5, 16, 5, dark);
      addBox(p[0], p[1], 5.3, 1.2, 5.3, i % 2 ? pink : cyan, 6);
      addBox(p[0], p[1], 5.3, 1.2, 5.3, i % 2 ? cyan : pink, 13);
    });
    // Neon strips on the floor edges
    var stripL = addBox(0, 50, 96, 0.12, 0.6, cyan, 0.0);
    var stripR = addBox(0, -50, 96, 0.12, 0.6, pink, 0.0);
    var sign = makeLabel('NEON GRID', '#19e3ff', '#0a0f22', 20, 5, 76);
    sign.position.set(0, 12, -31.8); world.add(sign);
    var glow1 = new THREE.PointLight(0x19e3ff, 1.2, 40); glow1.position.set(0, 9, 0); world.add(glow1);
    var glow2 = new THREE.PointLight(0xff2e88, 1.0, 40); glow2.position.set(-26, 7, 0); world.add(glow2);
    var glow3 = new THREE.PointLight(0x19e3ff, 1.0, 40); glow3.position.set(26, 7, 0); world.add(glow3);
    addBoundaryWalls(dark, 12);
  }

  function buildMap(key) {
    currentMapKey = key;
    clearWorld();
    if (key === 'desert') buildSandstone();
    else if (key === 'cyber') buildNeon();
    else buildDockside();
  }

  /* spawn points: player / rival pairs on opposite ends */
  var SPAWNS = [
    { you: { x: 0, z: 22 }, rival: { x: 0, z: -22 } },
    { you: { x: 0, z: -22 }, rival: { x: 0, z: 22 } },
    { you: { x: -24, z: 4 }, rival: { x: 24, z: -4 } },
    { you: { x: 24, z: -4 }, rival: { x: -24, z: 4 } }
  ];
  var lastSpawn = -1;
  function nextSpawns() {
    var i = Math.floor(Math.random() * SPAWNS.length);
    if (i === lastSpawn) i = (i + 1) % SPAWNS.length;
    lastSpawn = i;
    return SPAWNS[i];
  }


  /* ============================================================
     WEAPONS
     ============================================================ */
  var WEAPONS = {
    knife:    { nameKey: 'weapon.knife', descKey: 'weapon.knife.desc', melee: true, dmgBody: 55, dmgHead: 55, backstab: 100, range: 6.5, fireRate: 420, auto: false, sound: 'knife_swing', hitSound: 'knife_hit', move: 1.08, recoil: 0.4 },
    pistol:   { nameKey: 'weapon.pistol', descKey: 'weapon.pistol.desc', fireRate: 260, dmgBody: 34, dmgHead: 100, pellets: 1, spread: 0.55, range: 130, clip: 12, reserve: 60, reloadMs: 1300, auto: false, move: 1.0, adsFov: 62, recoil: 1.0, sound: 'pistol' },
    revolver: { nameKey: 'weapon.revolver', descKey: 'weapon.revolver.desc', fireRate: 520, dmgBody: 55, dmgHead: 110, pellets: 1, spread: 0.28, range: 160, clip: 6, reserve: 30, reloadMs: 1950, auto: false, move: 0.96, adsFov: 58, recoil: 2.3, sound: 'revolver' },
    smg:      { nameKey: 'weapon.smg', descKey: 'weapon.smg.desc', fireRate: 72, dmgBody: 15, dmgHead: 30, pellets: 1, spread: 1.5, range: 85, clip: 32, reserve: 128, reloadMs: 1500, auto: true, move: 1.06, adsFov: 68, recoil: 0.55, sound: 'smg' },
    rifle:    { nameKey: 'weapon.rifle', descKey: 'weapon.rifle.desc', fireRate: 105, dmgBody: 22, dmgHead: 46, pellets: 1, spread: 0.85, range: 170, clip: 30, reserve: 90, reloadMs: 1700, auto: true, move: 1.0, adsFov: 58, recoil: 0.95, sound: 'rifle' },
    burst:    { nameKey: 'weapon.burst', descKey: 'weapon.burst.desc', fireRate: 360, dmgBody: 30, dmgHead: 58, pellets: 1, spread: 0.22, range: 200, clip: 24, reserve: 72, reloadMs: 1800, auto: false, burst: 3, burstDelay: 62, move: 0.97, adsFov: 52, recoil: 1.3, sound: 'burst' },
    shotgun:  { nameKey: 'weapon.shotgun', descKey: 'weapon.shotgun.desc', fireRate: 760, dmgBody: 12, dmgHead: 20, pellets: 9, spread: 5.2, range: 38, clip: 6, reserve: 24, reloadMs: 1900, auto: false, move: 1.0, adsFov: 72, recoil: 2.5, sound: 'shotgun' },
    sniper:   { nameKey: 'weapon.sniper', descKey: 'weapon.sniper.desc', fireRate: 1250, dmgBody: 100, dmgHead: 250, pellets: 1, spread: 3.2, adsSpread: 0.02, range: 320, clip: 5, reserve: 20, reloadMs: 2250, auto: false, move: 0.9, adsFov: 20, recoil: 3.2, scope: true, sound: 'sniper' }
  };
  var ROUND_POOL = ['pistol', 'revolver', 'smg', 'rifle', 'burst', 'shotgun', 'sniper'];
  var BASE_FOV = 82;
  var EYE_STAND = 3.0, EYE_CROUCH = 2.15;
  var PLAYER_R = 0.72, PLAYER_H = 4.4, PLAYER_H_CROUCH = 3.3;
  var MOVE_SPEED = 11.0, GRAVITY = 40.0, JUMP_V = 13.6, DASH_SPEED = 27.0, DASH_TIME = 0.17, DASH_COOLDOWN = 1.5;

  var SKINS = {
    'default': { labelKey: 'skin.default', price: 0, body: 0x39465e, accent: 0xa9bad0, glow: 0x38e1ff, sw: 'linear-gradient(145deg,#5b6b85,#1c2434)' },
    gold:      { labelKey: 'skin.gold', price: 300, body: 0xc79a1e, accent: 0xffe08a, glow: 0xffd23f, sw: 'linear-gradient(145deg,#fff0a8,#c79a1e 55%,#7a5600)' },
    neon:      { labelKey: 'skin.neon', price: 500, body: 0x1b2340, accent: 0x19e3ff, glow: 0xff2e88, sw: 'linear-gradient(145deg,#19e3ff,#1b2340 55%,#ff2e88)' },
    lava:      { labelKey: 'skin.lava', price: 800, body: 0x3a1c14, accent: 0xff6a00, glow: 0xffb020, sw: 'linear-gradient(145deg,#ffcf5a,#ff6a00 55%,#3a1c14)' }
  };

  /* ============================================================
     VIEWMODELS
     ============================================================ */
  var weaponRoot = new THREE.Group();
  camera.add(weaponRoot);
  var vm = {};                // key -> {group, muzzle:Vector3}
  var skinMats = {};

  function makeSkinMats() {
    var s = SKINS[save.skin] || SKINS['default'];
    skinMats = {
      body: new THREE.MeshStandardMaterial({ color: s.body, roughness: 0.38, metalness: 0.55 }),
      accent: new THREE.MeshStandardMaterial({ color: s.accent, roughness: 0.28, metalness: 0.8 }),
      glow: new THREE.MeshStandardMaterial({ color: s.glow, emissive: s.glow, emissiveIntensity: 1.1, roughness: 0.3 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.55, metalness: 0.5 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x6b3f22, roughness: 0.7, metalness: 0.05 }),
      sleeve: new THREE.MeshStandardMaterial({ color: s.body, roughness: 0.7, metalness: 0.05 }),
      hand: new THREE.MeshStandardMaterial({ color: 0xd9a273, roughness: 0.75, metalness: 0.02 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.8 })
    };
  }

  function bx(parent, w, h, d, mat, x, y, z, rx, ry, rz) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0);
    parent.add(m); return m;
  }
  function cyl(parent, r1, r2, h, mat, x, y, z, rx, ry, rz, seg) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 14), mat);
    m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0);
    parent.add(m); return m;
  }
  function addArm(parent, x, y, z, left) {
    var g = new THREE.Group();
    // forearm from the hand down toward the bottom corner of the screen
    var sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.13, 0.85, 10), skinMats.sleeve);
    sleeve.position.set(0, -0.34, 0.30); sleeve.rotation.x = 0.75; g.add(sleeve);
    var cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), skinMats.glove);
    cuff.position.set(0, -0.02, 0.02); cuff.rotation.x = 0.75; g.add(cuff);
    var hand = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.15, 0.2), skinMats.hand);
    hand.position.set(0, 0.02, -0.03); g.add(hand);
    for (var i = 0; i < 3; i++) {
      var f = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.12, 0.05), skinMats.hand);
      f.position.set((i - 1) * 0.055, 0.02, -0.135); f.rotation.x = 0.5; g.add(f);
    }
    var thumb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.11), skinMats.hand);
    thumb.position.set((left ? 0.1 : -0.1), 0.04, -0.06); thumb.rotation.z = left ? -0.4 : 0.4; g.add(thumb);
    g.position.set(x, y, z);
    parent.add(g); return g;
  }

  function buildViewmodels() {
    makeSkinMats();
    while (weaponRoot.children.length) weaponRoot.remove(weaponRoot.children[0]);
    vm = {};
    var M = skinMats;

    /* --- knife --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.07, 0.09, 0.52, M.accent, 0, 0.14, -0.32, -0.12, 0, 0);        // blade
      bx(g, 0.075, 0.075, 0.12, M.accent, 0, 0.21, -0.58, -0.55, 0, 0);      // tip
      bx(g, 0.14, 0.045, 0.07, M.dark, 0, 0.06, -0.07);                       // guard
      bx(g, 0.075, 0.085, 0.24, M.dark, 0, 0.0, 0.07, 0.15, 0, 0);            // handle
      bx(g, 0.085, 0.095, 0.035, M.glow, 0, -0.015, 0.185, 0.15, 0, 0);       // pommel glow
      addArm(g, 0.0, 0.0, 0.1, false);
      g.position.set(0.34, -0.36, -0.5); g.rotation.set(0.28, 0.18, -0.32);
      weaponRoot.add(g); vm.knife = { group: g, muzzle: new THREE.Vector3(0.34, -0.12, -1.0) };
    })();

    /* --- pistol --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.085, 0.11, 0.40, M.body, 0, 0.10, -0.22);                      // slide
      bx(g, 0.05, 0.035, 0.07, M.accent, 0, 0.065, -0.44);                    // muzzle block
      bx(g, 0.03, 0.045, 0.03, M.glow, 0, 0.19, -0.38);                       // front sight
      bx(g, 0.07, 0.055, 0.03, M.glow, 0, 0.19, -0.04);                       // rear sight glow
      bx(g, 0.075, 0.22, 0.13, M.dark, 0, -0.045, 0.0, 0.22, 0, 0);           // grip
      bx(g, 0.03, 0.035, 0.10, M.dark, 0, 0.0, -0.12);                        // trigger guard
      addArm(g, 0.0, -0.06, 0.06, false);
      g.position.set(0.24, -0.34, -0.52);
      weaponRoot.add(g); vm.pistol = { group: g, muzzle: new THREE.Vector3(0.24, -0.175, -1.0) };
    })();

    /* --- revolver --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.075, 0.09, 0.46, M.body, 0, 0.12, -0.28);                       // top strap/barrel housing
      cyl(g, 0.035, 0.035, 0.34, M.accent, 0, 0.11, -0.55, Math.PI / 2, 0, 0);// barrel
      bx(g, 0.045, 0.055, 0.06, M.dark, 0, 0.16, -0.72);                      // front sight
      cyl(g, 0.115, 0.115, 0.2, M.accent, 0, 0.055, -0.16, 0, 0, Math.PI / 2);// drum
      bx(g, 0.03, 0.09, 0.05, M.dark, 0, 0.2, 0.02, -0.4, 0, 0);              // hammer
      bx(g, 0.075, 0.25, 0.14, M.wood, 0, -0.08, 0.05, 0.32, 0, 0);           // grip
      bx(g, 0.03, 0.035, 0.09, M.dark, 0, -0.02, -0.07);                      // trigger guard
      addArm(g, 0.0, -0.1, 0.1, false);
      g.position.set(0.25, -0.35, -0.5);
      weaponRoot.add(g); vm.revolver = { group: g, muzzle: new THREE.Vector3(0.25, -0.24, -1.23) };
    })();

    /* --- smg --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.095, 0.15, 0.46, M.body, 0, 0.09, -0.22);                       // receiver
      bx(g, 0.06, 0.06, 0.24, M.dark, 0, 0.11, -0.56);                        // barrel shroud
      cyl(g, 0.025, 0.025, 0.1, M.accent, 0, 0.11, -0.72, Math.PI / 2, 0, 0); // muzzle
      bx(g, 0.065, 0.3, 0.1, M.dark, 0, -0.14, -0.26, -0.12, 0, 0);           // magazine
      bx(g, 0.07, 0.2, 0.11, M.dark, 0, -0.07, 0.02, 0.25, 0, 0);             // grip
      bx(g, 0.05, 0.05, 0.2, M.dark, 0, 0.2, -0.02);                          // folded stock
      bx(g, 0.035, 0.05, 0.035, M.glow, 0, 0.2, -0.38);                       // sight
      addArm(g, -0.01, -0.1, 0.12, false);
      addArm(g, -0.02, -0.17, -0.33, true);
      g.position.set(0.25, -0.35, -0.48);
      weaponRoot.add(g); vm.smg = { group: g, muzzle: new THREE.Vector3(0.25, -0.24, -1.26) };
    })();

    /* --- rifle --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.095, 0.16, 0.62, M.body, 0, 0.09, -0.24);                        // receiver
      bx(g, 0.075, 0.085, 0.34, M.dark, 0, 0.11, -0.68);                       // handguard
      cyl(g, 0.026, 0.026, 0.5, M.dark, 0, 0.115, -1.02, Math.PI / 2, 0, 0);   // barrel
      cyl(g, 0.042, 0.042, 0.1, M.accent, 0, 0.115, -1.27, Math.PI / 2, 0, 0); // muzzle brake
      bx(g, 0.03, 0.08, 0.03, M.dark, 0, 0.2, -1.16);                          // front sight
      bx(g, 0.07, 0.36, 0.12, M.dark, 0, -0.17, -0.28, 0.3, 0, 0);             // curved magazine
      bx(g, 0.06, 0.2, 0.11, M.dark, 0, -0.06, 0.05, 0.3, 0, 0);               // grip
      bx(g, 0.075, 0.13, 0.3, M.wood, 0, 0.07, 0.24);                          // stock
      bx(g, 0.05, 0.04, 0.2, M.accent, 0, 0.185, -0.3);                        // dust cover accent
      addArm(g, -0.01, -0.09, 0.14, false);
      addArm(g, -0.02, -0.1, -0.62, true);
      g.position.set(0.25, -0.35, -0.42);
      weaponRoot.add(g); vm.rifle = { group: g, muzzle: new THREE.Vector3(0.25, -0.235, -1.72) };
    })();

    /* --- burst rifle --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.1, 0.17, 0.72, M.body, 0, 0.08, -0.2);                           // bullpup body
      bx(g, 0.09, 0.10, 0.3, M.accent, 0, 0.16, -0.12);                        // top accent rail
      bx(g, 0.035, 0.07, 0.24, M.dark, 0, 0.24, -0.2);                         // scope body
      cyl(g, 0.045, 0.045, 0.04, M.glow, 0, 0.24, -0.33, Math.PI / 2, 0, 0);   // scope lens glow
      cyl(g, 0.025, 0.025, 0.42, M.dark, 0, 0.11, -0.78, Math.PI / 2, 0, 0);   // barrel
      cyl(g, 0.038, 0.038, 0.09, M.accent, 0, 0.11, -0.98, Math.PI / 2, 0, 0); // muzzle
      bx(g, 0.07, 0.3, 0.1, M.dark, 0, -0.15, 0.06, -0.6, 0, 0);               // mag behind grip
      bx(g, 0.06, 0.2, 0.11, M.dark, 0, -0.07, -0.16, 0.3, 0, 0);              // grip
      bx(g, 0.1, 0.06, 0.16, M.dark, 0, 0.0, 0.24);                            // butt
      addArm(g, -0.01, -0.1, -0.02, false);
      addArm(g, -0.02, -0.11, -0.46, true);
      g.position.set(0.25, -0.35, -0.44);
      weaponRoot.add(g); vm.burst = { group: g, muzzle: new THREE.Vector3(0.25, -0.24, -1.46) };
    })();

    /* --- shotgun --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.11, 0.14, 0.4, M.body, 0, 0.08, -0.12);                          // receiver
      cyl(g, 0.045, 0.045, 0.72, M.dark, 0.028, 0.125, -0.62, Math.PI / 2, 0, 0);  // barrel
      cyl(g, 0.04, 0.04, 0.6, M.dark, -0.03, 0.04, -0.58, Math.PI / 2, 0, 0);      // tube magazine
      bx(g, 0.12, 0.075, 0.2, M.wood, 0, 0.03, -0.52);                         // pump fore-end
      bx(g, 0.05, 0.05, 0.05, M.glow, 0, 0.185, -0.96);                        // front bead
      bx(g, 0.085, 0.13, 0.34, M.wood, 0, 0.02, 0.26, -0.12, 0, 0);            // stock
      bx(g, 0.06, 0.18, 0.11, M.dark, 0, -0.07, 0.05, 0.35, 0, 0);             // grip
      addArm(g, 0.0, -0.09, 0.12, false);
      addArm(g, -0.02, -0.06, -0.5, true);
      g.position.set(0.25, -0.35, -0.42);
      weaponRoot.add(g); vm.shotgun = { group: g, muzzle: new THREE.Vector3(0.28, -0.23, -1.5) };
    })();

    /* --- sniper --- */
    (function () {
      var g = new THREE.Group();
      bx(g, 0.09, 0.15, 0.72, M.body, 0, 0.07, -0.16);                         // body
      cyl(g, 0.028, 0.024, 1.15, M.dark, 0, 0.1, -1.08, Math.PI / 2, 0, 0);    // long barrel
      cyl(g, 0.048, 0.048, 0.14, M.accent, 0, 0.1, -1.62, Math.PI / 2, 0, 0);  // muzzle brake
      cyl(g, 0.052, 0.052, 0.46, M.dark, 0, 0.235, -0.3, Math.PI / 2, 0, 0);   // scope tube
      cyl(g, 0.068, 0.068, 0.06, M.dark, 0, 0.235, -0.55, Math.PI / 2, 0, 0);  // objective bell
      cyl(g, 0.06, 0.06, 0.012, M.glow, 0, 0.235, -0.585, Math.PI / 2, 0, 0);  // lens glow
      bx(g, 0.04, 0.07, 0.04, M.dark, 0, 0.17, -0.42);                         // scope mount
      bx(g, 0.04, 0.1, 0.05, M.dark, 0, 0.15, -0.02, -0.5, 0, 0);              // bolt handle
      bx(g, 0.085, 0.14, 0.36, M.wood, 0, 0.0, 0.3, -0.1, 0, 0);               // stock
      bx(g, 0.06, 0.2, 0.11, M.dark, 0, -0.08, 0.06, 0.35, 0, 0);              // grip
      addArm(g, 0.0, -0.1, 0.14, false);
      addArm(g, -0.02, -0.07, -0.32, true);
      g.position.set(0.25, -0.35, -0.44);
      weaponRoot.add(g); vm.sniper = { group: g, muzzle: new THREE.Vector3(0.25, -0.25, -2.14) };
    })();

    for (var k in vm) vm[k].group.visible = false;
  }

  /* ============================================================
     EFFECTS (pools: tracers, flashes, impacts, particles)
     ============================================================ */
  var tracerPool = [], tracerIdx = 0;
  var impactPool = [], impactIdx = 0;
  var particles = [];
  var muzzleFlash, muzzleLight;

  function initEffects() {
    var tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    for (var i = 0; i < 20; i++) {
      var line = new THREE.Line(tg.clone(), new THREE.LineBasicMaterial({ color: 0xfff2c4, transparent: true, opacity: 0 }));
      line.frustumCulled = false; line.visible = false; scene.add(line);
      tracerPool.push({ line: line, life: 0 });
    }
    var ig = new THREE.SphereGeometry(0.16, 8, 6);
    for (var j = 0; j < 14; j++) {
      var im = new THREE.Mesh(ig, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0 }));
      im.visible = false; scene.add(im);
      impactPool.push({ mesh: im, life: 0 });
    }
    muzzleFlash = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0 }));
    muzzleFlash.visible = false; scene.add(muzzleFlash);
    muzzleLight = new THREE.PointLight(0xffc46a, 0, 14); scene.add(muzzleLight);
  }

  function spawnTracer(ax, ay, az, bx_, by_, bz, color) {
    var tr = tracerPool[tracerIdx++ % tracerPool.length];
    var pos = tr.line.geometry.attributes.position;
    pos.setXYZ(0, ax, ay, az); pos.setXYZ(1, bx_, by_, bz); pos.needsUpdate = true;
    tr.line.material.color.setHex(color || 0xfff2c4);
    tr.line.material.opacity = 0.85; tr.line.visible = true; tr.life = 0.07;
  }
  function spawnImpact(x, y, z, color) {
    var im = impactPool[impactIdx++ % impactPool.length];
    im.mesh.position.set(x, y, z); im.mesh.material.color.setHex(color || 0xffd27a);
    im.mesh.material.opacity = 0.95; im.mesh.scale.setScalar(1); im.mesh.visible = true; im.life = 0.16;
  }
  var sparkGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  function spawnBurst(pos, opts) {
    var colors = (opts && opts.colors) || [0xff7a1a, 0xffb020, 0xff4757, 0x2a2f3a];
    var n = (opts && opts.count) || 22;
    for (var i = 0; i < n; i++) {
      var m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: pick(colors) }));
      m.position.set(pos.x + rand(-0.6, 0.6), pos.y + rand(0.6, 3.6) + (opts && opts.yOff || 0), pos.z + rand(-0.6, 0.6));
      var s = rand(0.5, 1.5); m.scale.setScalar(s);
      scene.add(m);
      particles.push({ mesh: m, vx: rand(-3.5, 3.5), vy: rand(1.5, 6.5), vz: rand(-3.5, 3.5), life: rand(0.55, 1.1), max: 1.1, g: 9 });
    }
  }
  function updateEffects(dt) {
    var i, tr, im;
    for (i = 0; i < tracerPool.length; i++) {
      tr = tracerPool[i]; if (tr.life > 0) { tr.life -= dt; if (tr.life <= 0) tr.line.visible = false; else tr.line.material.opacity = Math.max(0, tr.life / 0.07) * 0.85; }
    }
    for (i = 0; i < impactPool.length; i++) {
      im = impactPool[i]; if (im.life > 0) { im.life -= dt; if (im.life <= 0) im.mesh.visible = false; else { im.mesh.material.opacity = im.life / 0.16; im.mesh.scale.setScalar(1 + (0.16 - im.life) * 8); } }
    }
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i]; p.life -= dt;
      if (p.life <= 0) { scene.remove(p.mesh); scene.remove && p.mesh.material.dispose(); particles.splice(i, 1); continue; }
      p.vy -= p.g * dt;
      p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.08) { p.mesh.position.y = 0.08; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      p.mesh.rotation.x += dt * 5; p.mesh.rotation.y += dt * 4;
      p.mesh.scale.multiplyScalar(Math.max(0.2, 1 - dt * 1.6));
    }
    if (muzzleFlash.visible) { muzzleFlash.userData.life -= dt; if (muzzleFlash.userData.life <= 0) { muzzleFlash.visible = false; muzzleLight.intensity = 0; } else { var k = muzzleFlash.userData.life / 0.05; muzzleFlash.material.opacity = k; muzzleLight.intensity = 2.2 * k; } }
  }
  function flashMuzzle(worldPos, color) {
    muzzleFlash.position.copy(worldPos);
    muzzleFlash.material.color.setHex(color || 0xffe2a0);
    muzzleFlash.visible = true; muzzleFlash.userData.life = 0.05;
    muzzleLight.position.copy(worldPos); muzzleLight.color.setHex(color || 0xffc46a); muzzleLight.intensity = 2.2;
  }

  /* ============================================================
     RIVAL (bot) MODEL
     ============================================================ */
  var rival = new THREE.Group();
  scene.add(rival);
  var rivalParts = {};
  var rivalHitboxes = [];

  function buildRival() {
    while (rival.children.length) rival.remove(rival.children[0]);
    rivalHitboxes.length = 0;
    var jacket = new THREE.MeshStandardMaterial({ color: 0x27354f, roughness: 0.62, metalness: 0.08 });
    var jacket2 = new THREE.MeshStandardMaterial({ color: 0x1c2740, roughness: 0.7, metalness: 0.05 });
    var skin = new THREE.MeshStandardMaterial({ color: 0xe2b184, roughness: 0.75 });
    var pants = new THREE.MeshStandardMaterial({ color: 0x232a3a, roughness: 0.8 });
    var boot = new THREE.MeshStandardMaterial({ color: 0x0d1018, roughness: 0.6 });
    var accent = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.45, metalness: 0.3 });
    var visor = new THREE.MeshStandardMaterial({ color: 0xff4757, emissive: 0xff4757, emissiveIntensity: 1.2, roughness: 0.3 });
    var gunMat = new THREE.MeshStandardMaterial({ color: 0x131720, roughness: 0.45, metalness: 0.6 });

    function part(mesh, kind) {
      mesh.castShadow = true; mesh.receiveShadow = false;
      mesh.userData.part = kind;
      rivalHitboxes.push(mesh);
      return mesh;
    }

    // Legs (front = +z)
    var legL = new THREE.Group(), legR = new THREE.Group();
    var legLm = part(new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.85, 0.6), pants), 'body'); legLm.position.y = -0.95;
    var legRm = part(new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.85, 0.6), pants), 'body'); legRm.position.y = -0.95;
    var bootL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.86), boot); bootL.position.set(0, -1.95, 0.1); legLm.add(bootL);
    var bootR = bootL.clone(); legRm.add(bootR);
    legL.add(legLm); legR.add(legRm);
    legL.position.set(-0.38, 2.05, 0); legR.position.set(0.38, 2.05, 0);
    rival.add(legL, legR);

    // Torso
    var torso = part(new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.05, 0.82), jacket), 'body'); torso.position.y = 3.05;
    var stripe = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.22, 0.84), accent); stripe.position.y = 3.35; torso.add(stripe);
    var belt = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.16, 0.9), jacket2); belt.position.y = 2.05; torso.add(belt);
    var pack = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.42), jacket2); pack.position.set(0, 3.15, -0.6); torso.add(pack);
    rival.add(torso);

    // Head
    var head = part(new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0), skin), 'head'); head.position.y = 4.64;
    var hood = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.42, 1.08), jacket2); hood.position.set(0, 0.42, -0.04); head.add(hood);
    var vis = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.26, 0.1), visor); vis.position.set(0, 0.08, 0.5); head.add(vis);
    var mask = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.12), jacket2); mask.position.set(0, -0.26, 0.48); head.add(mask);
    rival.add(head);

    // Arms
    var armL = new THREE.Group(), armR = new THREE.Group();
    var armLm = part(new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.9, 0.46), jacket), 'body'); armLm.position.y = -0.9;
    var armRm = part(new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.9, 0.46), jacket), 'body'); armRm.position.y = -0.9;
    var handL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.42), skin); handL.position.y = -1.92; armLm.add(handL);
    var handR = handL.clone(); armRm.add(handR);
    armL.add(armLm); armR.add(armRm);
    armL.position.set(-1.02, 3.95, 0); armR.position.set(1.02, 3.95, 0);
    rival.add(armL, armR);

    // Gun held in right arm (points toward +z when arm is raised)
    var gun = new THREE.Group();
    bx(gun, 0.16, 0.24, 1.15, gunMat, 0, 0.05, 0.5);
    bx(gun, 0.1, 0.1, 0.5, gunMat, 0, 0.11, 1.25);
    bx(gun, 0.1, 0.32, 0.18, gunMat, 0, -0.16, 0.42, 0.25, 0, 0);
    bx(gun, 0.06, 0.07, 0.2, accent, 0, 0.21, 0.42);
    gun.position.set(0, -1.95, 0.12);
    armR.add(gun);
    rivalParts = { legL: legL, legR: legR, armL: armL, armR: armR, torso: torso, head: head, gun: gun, gunTip: new THREE.Vector3(0, -1.95, 1.75) };
    rival.visible = true;
  }
  buildRival();

  // hit-test helper: which live rival part was hit
  function partFromObject(obj) {
    var o = obj;
    while (o) { if (o.userData && o.userData.part) return o; o = o.parent; }
    return null;
  }


  /* ============================================================
     GAME STATE
     ============================================================ */
  var ROUNDS_TO_WIN = 5;
  var state = 'menu';            // menu | intro | playing | roundend | matchend | paused
  var pausedFrom = null;
  var score = { you: 0, rival: 0 };
  var roundNum = 0;
  var roundWeaponKey = 'pistol';
  var lastRoundWeapon = null;
  var matchCoins = 0;
  var stats = { shots: 0, hits: 0, headshots: 0 };
  var curKey = 'pistol';         // 'knife' or gun.key
  var gun = { key: 'pistol', ammo: 0, reserve: 0 };
  var reload = { active: false, start: 0, end: 0, soundDone: false };
  var fire = { nextAllowed: 0, burstLeft: 0, nextBurst: 0, kick: 0, swap: 0, lastHitSound: 0 };
  var scoped = false, aiming = false;
  var lockTimer = null, pointerLocked = false, pointerLockFallback = false;
  var roundToken = 0;            // increments each round so old timers are ignored
  var introTimer = null, interTimer = null;
  var matchStartTime = 0;

  var DIFFS = {
    easy:   { nameKey: 'diff.easy', react: 0.95, accuracy: 0.30, headshot: 0.06, speed: 6.2, strafe: 0.55, turn: 4.5, jumpEvery: 3.5, dashEvery: 0, aimErr: 1.1 },
    normal: { nameKey: 'diff.normal', react: 0.55, accuracy: 0.50, headshot: 0.15, speed: 7.4, strafe: 0.85, turn: 7.0, jumpEvery: 2.4, dashEvery: 5.0, aimErr: 0.6 },
    hard:   { nameKey: 'diff.hard', react: 0.30, accuracy: 0.70, headshot: 0.28, speed: 8.6, strafe: 1.0, turn: 11.0, jumpEvery: 1.8, dashEvery: 2.8, aimErr: 0.3 }
  };
  var diff = DIFFS[save.difficulty] || DIFFS.normal;

  var player = {
    x: 0, y: 0, z: 22, vy: 0, grounded: true,
    yaw: 0, pitch: 0, eye: EYE_STAND,
    hp: 100, alive: false, crouch: false,
    dashTime: 0, dashCd: 0, dashX: 0, dashZ: -1,
    shield: 0, lastHit: -99999, bobPhase: 0, moving: false,
    pullPitch: 0, pullYaw: 0
  };

  var rivalAI = {
    pos: new THREE.Vector3(0, 0, -22), vy: 0, grounded: true,
    hp: 100, alive: false, yaw: 0, thinkYaw: 0,
    seePlayer: false, seenAt: 0, reactUntil: 0,
    nextShot: 0, nextThink: 0, strafeDir: 1, nextStrafeFlip: 0,
    nextJump: 0, nextDash: 0, dashTime: 0, dashX: 0, dashZ: 0,
    stuckTimer: 0, lastX: 0, lastZ: 0, detourUntil: 0, detourSide: 1,
    burstLeft: 0, nextBurst: 0, walkPhase: 0, hitFlash: 0, reloadUntil: 0,
    spawnYaw: 0, gunTip: new THREE.Vector3()
  };

  /* ---------- DOM refs ---------- */
  var el = {
    loading: $('loading'), fatal: $('fatal'), menu: $('menu-screen'), hud: $('hud'), touch: $('touch-ui'),
    pause: $('pause-screen'), shop: $('shop-modal'), settings: $('settings-modal'), match: $('match-screen'),
    banner: $('round-banner'), rbTitle: $('rb-title'), rbSub: $('rb-sub'), rbWeapon: $('rb-weapon'), rbWeaponName: $('rb-weapon-name'), rbWeaponDesc: $('rb-weapon-desc'),
    scoreYou: $('score-you'), scoreRival: $('score-rival'), rivalName: $('rival-name'), roundLabel: $('round-label'), roundSub: $('round-sub'),
    killfeed: $('killfeed'), crosshair: $('crosshair'), hitmarker: $('hitmarker'),
    healthVal: $('health-val'), healthFill: $('health-bar-fill'), weaponName: $('weapon-name'), ammo: $('ammo-display'), reloadHint: $('reload-hint'), altWeapon: $('alt-weapon'),
    vignette: $('vignette'), lowHp: $('low-hp'), scope: $('scope-overlay'),
    menuCoins: $('menu-coins'), shopCoins: $('shop-coins'), skinsGrid: $('skins-grid'), shopMsg: $('shop-msg'),
    selDifficulty: $('sel-difficulty'), selMap: $('sel-map'), selLang: $('set-lang'), setSound: $('set-sound'), setMusic: $('set-music'), setSens: $('set-sens'), setQuality: $('set-quality'),
    matchTitle: $('match-title'), matchDesc: $('match-desc'), matchScore: $('match-score'),
    stRounds: $('st-rounds'), stHeadshots: $('st-headshots'), stAccuracy: $('st-accuracy'), stCoins: $('st-coins'),
    stickZone: $('stick-zone'), stickBase: $('stick-base'), stickKnob: $('stick-knob'), lookZone: $('look-zone'), tbFire: $('tb-fire')
  };

  /* ============================================================
     VIEW LOOK INPUT
     ============================================================ */
  function viewDir(out) {
    var cp = Math.cos(player.pitch + player.pullPitch);
    out = out || new THREE.Vector3();
    out.set(-Math.sin(player.yaw + player.pullYaw) * cp, Math.sin(player.pitch + player.pullPitch), -Math.cos(player.yaw + player.pullYaw) * cp);
    return out;
  }
  function applyLook(dx, dy, base) {
    var sens = base * save.sens * (scoped ? 0.3 : 1);
    player.yaw -= dx * sens;
    player.pitch = clamp(player.pitch - dy * sens, -1.45, 1.45);
  }

  var drag = { down: false, moved: 0, lastX: 0, lastY: 0 };
  document.addEventListener('mousemove', function (e) {
    if (TOUCH) return;
    if (state !== 'playing' && state !== 'intro') return;
    if (pointerLocked) {
      applyLook(e.movementX || 0, e.movementY || 0, 0.0021);
    } else if (pointerLockFallback && drag.down) {
      var mx = e.clientX - drag.lastX, my = e.clientY - drag.lastY;
      drag.lastX = e.clientX; drag.lastY = e.clientY;
      drag.moved += Math.abs(mx) + Math.abs(my);
      applyLook(mx, my, 0.0032);
    }
  });
  document.addEventListener('mousedown', function (e) {
    if (TOUCH) return;
    if (state !== 'playing' && state !== 'intro') return;
    SFX.init();
    if (pointerLocked) {
      if (e.button === 0) { mouseDown = true; tryFire(performance.now()); }
      else if (e.button === 2) rightClick();
    } else if (pointerLockFallback) {
      if (e.button === 0) { mouseDown = true; drag.down = true; drag.moved = 0; drag.lastX = e.clientX; drag.lastY = e.clientY; var w = curWeapon(); if (w.auto) tryFire(performance.now()); }
      else if (e.button === 2) rightClick();
    }
  });
  document.addEventListener('mouseup', function (e) {
    if (e.button === 0) {
      if (pointerLockFallback && drag.down && drag.moved < 8 && (state === 'playing' || state === 'intro')) { var w = curWeapon(); if (!w.auto) tryFire(performance.now()); }
      mouseDown = false; drag.down = false;
    }
    if (e.button === 2) { if (!curWeapon().scope) aiming = false; }
  });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  function rightClick() {
    var w = curWeapon();
    if (w.melee) return;
    if (w.scope) { setScope(!scoped); }
    else { aiming = true; }
  }

  /* ============================================================
     KEYBOARD
     ============================================================ */
  var mouseDown = false;
  document.addEventListener('keydown', function (e) {
    var c = e.code;
    if (state === 'paused' && (c === 'Escape')) { /* handled by browser lock release */ }
    if (state !== 'playing' && state !== 'intro') {
      if (c === 'Enter' && state === 'menu' && !isOverlayOpen()) startMatchFromMenu();
      return;
    }
    if (c === 'Escape') { if (!pointerLocked) pauseGame(); return; }
    if (c === 'Space' || c === 'Tab') e.preventDefault();
    if (e.repeat) return;
    if (c === 'KeyW') keys.w = true;
    else if (c === 'KeyS') keys.s = true;
    else if (c === 'KeyA') keys.a = true;
    else if (c === 'KeyD') keys.d = true;
    else if (c === 'KeyC') { player.crouch = !player.crouch; }
    else if (c === 'ShiftLeft' || c === 'ShiftRight') doDash();
    else if (c === 'KeyR') startReload();
    else if (c === 'Digit1') switchTo('knife');
    else if (c === 'Digit2') switchTo('gun');
    else if (c === 'KeyQ') switchTo(curKey === 'knife' ? 'gun' : 'knife');
  });
  document.addEventListener('keyup', function (e) {
    var c = e.code;
    if (c === 'KeyW') keys.w = false;
    else if (c === 'KeyS') keys.s = false;
    else if (c === 'KeyA') keys.a = false;
    else if (c === 'KeyD') keys.d = false;
  });
  var keys = { w: false, a: false, s: false, d: false };
  function clearKeys() { keys.w = keys.a = keys.s = keys.d = false; mouseDown = false; drag.down = false; aiming = false; touch.fire = false; touch.mx = 0; touch.my = 0; touch.stickId = null; touch.lookId = null; if (typeof resetStickVisual === 'function') resetStickVisual(); }

  /* ============================================================
     POINTER LOCK / PAUSE
     ============================================================ */
  function requestLock() {
    if (TOUCH || NOLOCK) { pointerLockFallback = true; return; }
    try {
      var p = canvas.requestPointerLock ? canvas.requestPointerLock() : null;
      if (p && p.catch) p.catch(function () { pointerLockFallback = true; });
    } catch (err) { pointerLockFallback = true; }
    if (!canvas.requestPointerLock) pointerLockFallback = true;
    clearTimeout(lockTimer);
    lockTimer = setTimeout(function () { if ((state === 'playing' || state === 'intro') && !pointerLocked) pointerLockFallback = true; }, 450);
  }
  document.addEventListener('pointerlockchange', function () {
    pointerLocked = (document.pointerLockElement === canvas);
    if (pointerLocked) {
      pointerLockFallback = false; clearTimeout(lockTimer);
      if (state === 'paused') resumeGame();
    } else if (!pointerLockFallback && !TOUCH && (state === 'playing' || state === 'intro')) {
      pauseGame();
    }
  });
  document.addEventListener('pointerlockerror', function () { pointerLockFallback = true; if (state === 'paused') resumeGame(); });

  function pauseGame() {
    if (state !== 'playing' && state !== 'intro') return;
    pausedFrom = state; state = 'paused';
    clearKeys(); aiming = false;
    el.pause.classList.remove('hidden');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    el.pause.classList.add('hidden');
    state = pausedFrom || 'playing';
    if (!pointerLocked && !pointerLockFallback && !TOUCH) requestLock();
    if (pointerLocked) pointerLockFallback = false;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && (state === 'playing' || state === 'intro')) pauseGame();
  });
  $('btn-resume').addEventListener('click', function () {
    SFX.init(); SFX.play('ui_click');
    if (pointerLockFallback || TOUCH) resumeGame(); else requestLock();
  });
  $('btn-pause-menu').addEventListener('click', function () { SFX.play('ui_click'); toMenu(); });
  $('btn-pause-touch').addEventListener('click', function () { SFX.play('ui_click'); if (state === 'playing' || state === 'intro') pauseGame(); });

  /* ============================================================
     HUD UPDATE HELPERS
     ============================================================ */
  function setBanner(title, sub, cls, weaponKey, showMs) {
    el.rbTitle.textContent = title || '';
    el.rbSub.textContent = sub || '';
    el.banner.className = 'show ' + (cls || '');
    if (weaponKey && WEAPONS[weaponKey]) {
      el.rbWeapon.classList.remove('hidden');
      el.rbWeaponName.textContent = t(WEAPONS[weaponKey].nameKey);
      el.rbWeaponDesc.textContent = t(WEAPONS[weaponKey].descKey);
    } else el.rbWeapon.classList.add('hidden');
    clearTimeout(setBanner._t);
    if (showMs) setBanner._t = setTimeout(function () { hideBanner(); }, showMs);
  }
  function hideBanner() { el.banner.className = ''; }

  function updateScoreHud() {
    el.scoreYou.textContent = score.you;
    el.scoreRival.textContent = score.rival;
    el.rivalName.textContent = t(diff.nameKey);
    el.roundLabel.textContent = t('hud.round', { n: Math.max(1, roundNum) });
    el.roundSub.textContent = matchPointText();
  }
  function updateHealthHud() {
    var hp = Math.max(0, Math.round(player.hp));
    el.healthVal.textContent = hp;
    el.healthFill.style.width = clamp(player.hp, 0, 100) + '%';
    el.healthFill.style.background = player.hp > 55 ? '#2ee06f' : (player.hp > 28 ? '#ffb020' : '#ff4757');
    el.healthVal.style.color = player.hp > 55 ? '#2ee06f' : (player.hp > 28 ? '#ffb020' : '#ff4757');
    el.lowHp.style.opacity = (player.hp > 0 && player.hp < 35) ? '1' : '0';
  }
  function updateAmmoHud() {
    var w = curWeapon();
    el.ammo.classList.remove('low', 'reloading');
    if (w.melee) {
      el.ammo.textContent = '∞';
    } else if (reload.active) {
      el.ammo.classList.add('reloading'); el.ammo.textContent = '…';
    } else {
      el.ammo.textContent = gun.ammo + ' / ' + gun.reserve;
      if (gun.ammo === 0) el.ammo.classList.add('low');
    }
    var hint = reload.active ? false : (!w.melee && gun.ammo <= Math.max(1, Math.floor(w.clip * 0.2)) && gun.reserve > 0);
    el.reloadHint.style.display = hint ? 'block' : 'none';
    if (!w.melee) el.reloadHint.textContent = t('hud.reloadHint');
  }
  function updateWeaponHud() {
    var w = curWeapon();
    el.weaponName.textContent = t(w.nameKey);
    el.crosshair.classList.toggle('knife', !!w.melee);
    el.altWeapon.style.display = 'block';
    el.altWeapon.textContent = curKey === 'knife' ? t(WEAPONS[gun.key].nameKey) : t('weapon.knife');
    updateAmmoHud();
  }
  function updateViewmodel() {
    for (var k in vm) vm[k].group.visible = (curKey === 'knife') ? (k === 'knife') : (k === gun.key);
    weaponRoot.visible = (state === 'playing' || state === 'intro' || state === 'roundend') && !scoped;
  }
  function feed(html, cls) {
    var d = document.createElement('div');
    d.className = 'kill-msg ' + (cls || '');
    d.innerHTML = html;
    el.killfeed.appendChild(d);
    while (el.killfeed.children.length > 5) el.killfeed.removeChild(el.killfeed.firstChild);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 3600);
  }
  function hitmarker(kind) {
    el.hitmarker.className = 'on ' + (kind || '');
    clearTimeout(hitmarker._t);
    hitmarker._t = setTimeout(function () { el.hitmarker.className = ''; }, 110);
  }
  function flashVignette() {
    el.vignette.style.opacity = '1';
    clearTimeout(flashVignette._t);
    flashVignette._t = setTimeout(function () { el.vignette.style.opacity = '0'; }, 130);
  }

  /* ============================================================
     WEAPON HANDLING (player)
     ============================================================ */
  function curWeapon() { return curKey === 'knife' ? WEAPONS.knife : WEAPONS[gun.key]; }
  function setScope(on) {
    var w = curWeapon();
    if (on && (!w.scope || curKey === 'knife')) on = false;
    scoped = on;
    el.scope.style.display = on ? 'block' : 'none';
    el.crosshair.style.display = on ? 'none' : '';
    updateViewmodel();
  }
  function startReload() {
    var w = curWeapon();
    if (w.melee || reload.active || state !== 'playing') return;
    if (gun.ammo >= w.clip || gun.reserve <= 0) return;
    if (scoped) setScope(false);
    reload.active = true; reload.soundDone = false;
    reload.start = performance.now(); reload.end = reload.start + w.reloadMs;
    SFX.play('reload_out');
    updateAmmoHud();
  }
  function finishReload() {
    var w = WEAPONS[gun.key];
    var need = w.clip - gun.ammo, take = Math.min(need, gun.reserve);
    gun.ammo += take; gun.reserve -= take;
    reload.active = false;
    updateAmmoHud();
  }
  function switchTo(which) {
    if (which === 'knife') { if (curKey === 'knife') return; }
    else if (curKey === 'gun') return;
    if (reload.active) { reload.active = false; }
    if (scoped) setScope(false);
    curKey = (which === 'knife') ? 'knife' : 'gun';
    fire.burstLeft = 0; fire.kick = 0;
    fire.swap = 0.24;
    aiming = false;
    updateViewmodel(); updateWeaponHud();
    SFX.play('ui_click', { volume: 0.35 });
  }
  function doDash() {
    if (state !== 'playing' || !player.alive || player.dashCd > 0 || player.dashTime > 0) return;
    var fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    var wish = moveWish(); // {x: strafe right, y: forward}
    var rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    var dx = fx * wish.y + rx * wish.x, dz = fz * wish.y + rz * wish.x;
    var len = Math.hypot(dx, dz);
    if (len < 0.1) { dx = fx; dz = fz; len = 1; }
    player.dashX = dx / len; player.dashZ = dz / len;
    player.dashTime = DASH_TIME; player.dashCd = DASH_COOLDOWN;
    SFX.play('dash', { volume: 0.8 });
  }
  function moveWish() {
    var x = 0, y = 0;
    if (keys.w) y += 1; if (keys.s) y -= 1;
    if (keys.d) x += 1; if (keys.a) x -= 1;
    x += touch.mx; y += touch.my;
    var len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x: x, y: y };
  }
  function spreadHalfDeg(w) {
    if (w.melee) return 0;
    var base = w.spread;
    if (w.scope && scoped) base = w.adsSpread;
    else if (aiming) base *= 0.35;
    if (player.crouch) base *= 0.7;
    if (!player.grounded) base *= 1.7;
    else if (player.moving) base *= 1.25;
    if (player.dashTime > 0) base *= 1.8;
    return base;
  }

  var _ray = new THREE.Raycaster();
  var _tmpA = new THREE.Vector3(), _tmpB = new THREE.Vector3(), _tmpC = new THREE.Vector3();
  function rayHits(origin, dir, far) {
    rival.updateMatrixWorld(true);
    _ray.set(origin, dir);
    _ray.far = far;
    return _ray.intersectObjects(solidMeshes.concat(rivalHitboxes), false);
  }
  function spreadDir(forward, halfDeg) {
    if (halfDeg <= 0.001) return forward.clone();
    var a = Math.random() * Math.PI * 2, r = Math.tan(halfDeg * Math.PI / 180) * Math.sqrt(Math.random());
    var up = Math.abs(forward.y) < 0.98 ? _tmpA.set(0, 1, 0) : _tmpA.set(1, 0, 0);
    var right = _tmpB.crossVectors(forward, up).normalize();
    var up2 = _tmpC.crossVectors(right, forward).normalize();
    return forward.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up2, Math.sin(a) * r).normalize();
  }

  function tryFire(now) {
    if (state !== 'playing' || !player.alive || reload.active) return;
    var w = curWeapon();
    if (now < fire.nextAllowed) return;
    if (w.melee) { fire.nextAllowed = now + w.fireRate; meleeAttack(now, w); return; }
    if (gun.ammo <= 0) { fire.nextAllowed = now + 220; SFX.play('empty_click'); if (gun.reserve > 0) startReload(); return; }
    fire.nextAllowed = now + w.fireRate;
    fireSingle(now, w);
    if (w.burst) { fire.burstLeft = w.burst - 1; fire.nextBurst = now + w.burstDelay; }
  }
  function fireSingle(now, w) {
    gun.ammo--;
    stats.shots++;
    fire.kick = 1; fire.burstKey = gun.key;
    var fwd = viewDir(new THREE.Vector3());
    var half = spreadHalfDeg(w);
    var origin = camera.position.clone();
    camera.updateMatrixWorld(true);
    var mz = vm[gun.key] ? vm[gun.key].muzzle.clone() : new THREE.Vector3(0.25, -0.25, -1);
    weaponRoot.localToWorld(mz);
    flashMuzzle(scoped ? origin.clone().addScaledVector(fwd, 1.6) : mz);
    SFX.play(w.sound, { rate: rand(0.96, 1.04) });
    var didHit = false, killed = false, headKill = false;
    for (var p = 0; p < (w.pellets || 1); p++) {
      var dir = spreadDir(fwd, half);
      var hits = rayHits(origin, dir, w.range);
      var end = origin.clone().addScaledVector(dir, w.range);
      var part = null, hitPoint = null;
      for (var h = 0; h < hits.length; h++) {
        var hh = hits[h];
        var pt = partFromObject(hh.object);
        if (pt) {
          if (rivalAI.alive) { part = pt; hitPoint = hh.point; }
          continue; // dead rival hitboxes are ignored
        }
        break; // solid mesh blocks
      }
      if (part) {
        end.copy(hitPoint);
        var isHead = part.userData.part === 'head';
        var dmg = isHead ? w.dmgHead : w.dmgBody;
        if (w.key === 'shotgun') { var d = origin.distanceTo(hitPoint); dmg *= clamp(1.25 - d / 42, 0.3, 1.25); }
        didHit = true;
        var dead = damageRival(dmg, isHead, w);
        if (dead) { killed = true; headKill = isHead; }
      } else {
        // nearest solid hit point for the impact effect
        for (var q = 0; q < hits.length; q++) { if (!partFromObject(hits[q].object)) { end.copy(hits[q].point); spawnImpact(end.x, end.y, end.z, 0xffd27a); break; } }
      }
      spawnTracer(mz.x, mz.y, mz.z, end.x, end.y, end.z, 0xfff2c4);
    }
    if (didHit) {
      stats.hits++;
      SFX.play('hit', { volume: 0.8 });
      hitmarker(killed ? 'kill' : (rivalAI.lastHitHead ? 'head' : ''));
      if (killed && headKill) SFX.play('headshot');
    }
    // recoil
    var rc = (w.recoil || 1) * (aiming || scoped ? 0.8 : 1);
    player.pitch = clamp(player.pitch + rc * 0.0085, -1.45, 1.45);
    player.yaw += rand(-1, 1) * rc * 0.003;
    updateAmmoHud();
  }
  function meleeAttack(now, w) {
    fire.kick = 1.6;
    SFX.play('knife_swing', { rate: rand(0.95, 1.08) });
    var fwd = viewDir(new THREE.Vector3());
    var hits = rayHits(camera.position.clone(), fwd, w.range);
    for (var h = 0; h < hits.length; h++) {
      var pt = partFromObject(hits[h].object);
      if (pt) {
        if (!rivalAI.alive) continue;
        // backstab: rival facing roughly the same way the player looks (player is behind it)
        var rf = new THREE.Vector3(Math.sin(rivalAI.yaw), 0, Math.cos(rivalAI.yaw));
        var pf = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
        var back = pf.dot(rf) > 0.35;
        var dmg = back ? w.backstab : w.dmgBody;
        var dead = damageRival(dmg, false, w, back);
        SFX.play(back ? 'backstab' : 'knife_hit');
        stats.hits++;
        hitmarker(dead ? 'kill' : (back ? 'head' : ''));
        if (back) feed('<span class="kf-tag">' + t('feed.backstab') + '</span>');
        return;
      }
      break;
    }
  }

  /* ============================================================
     DAMAGE / DEATH (rival)
     ============================================================ */
  function damageRival(dmg, isHead, w, isBackstab) {
    if (!rivalAI.alive || state !== 'playing') return false;
    rivalAI.hp -= dmg;
    rivalAI.lastHitHead = !!isHead;
    rivalAI.hitFlash = 0.18;
    if (isHead) stats.headshots++;
    if (rivalAI.hp <= 0) {
      rivalAI.alive = false;
      rivalDies(isHead, isBackstab, w);
      return true;
    }
    return false;
  }
  function rivalDies(isHead, isBackstab, w) {
    rival.visible = false;
    spawnBurst(rivalAI.pos, { count: 30, colors: [0xff7a1a, 0xffb020, 0xff4757, 0x27354f, 0x38e1ff] });
    SFX.play('kill');
    var wn = t(w.nameKey);
    var html = t('feed.kill', { weapon: wn, name: t(diff.nameKey) });
    if (isBackstab) html += ' <span class="kf-tag">' + t('feed.backstab') + '</span>';
    else if (isHead) html += ' <span class="kf-tag">' + t('feed.headshot') + '</span>';
    feed(html, '');
    if (state === 'playing') roundWon(isHead, isBackstab);
  }
  function applyPlayerDamage(amount, opts) {
    if (state !== 'playing' || !player.alive) return;
    if (player.shield > 0) return;
    opts = opts || {};
    player.hp -= amount;
    player.lastHit = performance.now();
    SFX.play('hurt', { volume: 0.9 });
    flashVignette();
    updateHealthHud();
    if (player.hp <= 0) { player.hp = 0; updateHealthHud(); playerDies(opts); }
  }
  function playerDies(opts) {
    if (!player.alive) return;
    player.alive = false;
    SFX.play('death');
    spawnBurst(new THREE.Vector3(player.x, player.y, player.z), { count: 26, colors: [0xff4757, 0xffb020, 0x38e1ff, 0x39465e], yOff: 0.4 });
    var wn = opts && opts.weaponKey ? t(WEAPONS[opts.weaponKey].nameKey) : t('weapon.knife');
    feed(t('feed.death', { name: t(diff.nameKey), weapon: wn }), 'rival');
    if (state === 'playing') roundLost(opts);
  }

  /* ============================================================
     RIVAL AI
     ============================================================ */
  function rivalEye(out) { return out.set(rivalAI.pos.x, rivalAI.pos.y + 4.1, rivalAI.pos.z); }
  function hasLOS(from, to) {
    var d = from.distanceTo(to);
    if (d < 1.2) return true;
    var dir = to.clone().sub(from).normalize();
    _ray.set(from, dir); _ray.far = d - 0.5;
    var hits = _ray.intersectObjects(solidMeshes, false);
    return hits.length === 0;
  }
  function rivalResetWeapon() {
    rivalAI.burstLeft = 0; rivalAI.nextShot = 0; rivalAI.nextBurst = 0;
    rivalAI.reactUntil = 0; rivalAI.seenAt = -99999; rivalAI.seePlayer = false; rivalAI.thinkYaw = rivalAI.yaw;
  }
  function rivalThink(now) {
    var w = WEAPONS[roundWeaponKey] || WEAPONS.pistol;
    var eye = rivalEye(_tmpA);
    var peye = new THREE.Vector3(player.x, player.y + (player.crouch ? EYE_CROUCH : EYE_STAND), player.z);
    var dist = rivalAI.pos.distanceTo(new THREE.Vector3(player.x, rivalAI.pos.y, player.z));
    rivalAI.seePlayer = player.alive && hasLOS(eye, peye);
    if (rivalAI.seePlayer) rivalAI.seenAt = now;
  }
  function rivalMove(dx, dz) {
    // slide with obstacle checks, returns whether moved
    var moved = false, r = 0.78, feetY = rivalAI.pos.y;
    var nx = rivalAI.pos.x + dx;
    if (!blockedAt(nx, rivalAI.pos.z, feetY, r, 4.2)) { rivalAI.pos.x = clamp(nx, -ARENA_HALF, ARENA_HALF); moved = true; }
    var nz = rivalAI.pos.z + dz;
    if (!blockedAt(rivalAI.pos.x, nz, feetY, r, 4.2)) { rivalAI.pos.z = clamp(nz, -ARENA_HALF, ARENA_HALF); moved = true; }
    return moved;
  }
  function updateRival(dt, now) {
    var w = WEAPONS[roundWeaponKey] || WEAPONS.pistol;
    if (!rivalAI.alive) return;
    var px = player.x, pz = player.z;
    var dxp = px - rivalAI.pos.x, dzp = pz - rivalAI.pos.z;
    var distXZ = Math.hypot(dxp, dzp);
    var dirX = distXZ > 0.001 ? dxp / distXZ : 0, dirZ = distXZ > 0.001 ? dzp / distXZ : 0;

    if (now >= rivalAI.nextThink) {
      rivalThink(now);
      rivalAI.nextThink = now + 110;
    }
    // react timer: starts when rival first sees player again
    if (rivalAI.seePlayer) {
      if (now >= rivalAI.reactUntil && rivalAI.reactUntil < rivalAI.seenAt) rivalAI.reactUntil = rivalAI.seenAt + diff.react * 1000;
    }
    var engaged = player.alive && rivalAI.seePlayer && now >= rivalAI.reactUntil;

    // ---- aiming ----
    var targetYaw = Math.atan2(dirX, dirZ); // rival model front is +z
    if (engaged) {
      // small aim error wobble
      targetYaw += Math.sin(now * 0.004 + rivalAI.walkPhase) * 0.05 * diff.aimErr;
      var dy = targetYaw - rivalAI.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      var step = clamp(dy, -diff.turn * dt, diff.turn * dt);
      rivalAI.yaw += step;
    } else if (distXZ > 0.01) {
      var wantYaw = Math.atan2(dirX, dirZ);
      var d2 = wantYaw - rivalAI.yaw;
      while (d2 > Math.PI) d2 -= Math.PI * 2;
      while (d2 < -Math.PI) d2 += Math.PI * 2;
      rivalAI.yaw += clamp(d2, -diff.turn * 0.7 * dt, diff.turn * 0.7 * dt);
    }

    // ---- movement ----
    var pref = 14;
    if (w.melee) pref = 0.5;
    else if (w.key === 'shotgun') pref = 6;
    else if (w.key === 'smg') pref = 9;
    else if (w.key === 'pistol' || w.key === 'revolver') pref = 13;
    else if (w.key === 'rifle') pref = 16;
    else if (w.key === 'burst') pref = 22;
    else if (w.key === 'sniper') pref = 30;

    if (now >= rivalAI.nextStrafeFlip) {
      rivalAI.strafeDir = Math.random() < 0.5 ? -1 : 1;
      rivalAI.nextStrafeFlip = now + rand(700, 1900);
    }
    var mx = 0, mz = 0;
    var toward = (distXZ > pref * 1.15) ? 1 : ((distXZ < pref * 0.55 && !w.melee) ? -1 : 0);
    if (!rivalAI.seePlayer && distXZ > 4) toward = 1; // hunt the player when out of sight
    var strafeAmt = (rivalAI.seePlayer ? diff.strafe : 0.25) * rivalAI.strafeDir;
    // perpendicular vector (left of the player direction)
    var perpX = -dirZ, perpZ = dirX;
    mx = dirX * toward + perpX * strafeAmt;
    mz = dirZ * toward + perpZ * strafeAmt;
    if (w.melee && distXZ < 6) { mx = dirX; mz = dirZ; }
    var mlen = Math.hypot(mx, mz);
    if (mlen > 0.01) { mx /= mlen; mz /= mlen; }

    // dash for high difficulty
    if (diff.dashEvery > 0 && rivalAI.dashTime <= 0 && now >= rivalAI.nextDash && rivalAI.seePlayer && distXZ > 8 && distXZ < 30) {
      rivalAI.dashTime = 0.18; rivalAI.nextDash = now + rand(diff.dashEvery, diff.dashEvery + 2) * 1000;
      rivalAI.dashX = (mx || dirX); rivalAI.dashZ = (mz || dirZ);
      var dl = Math.hypot(rivalAI.dashX, rivalAI.dashZ) || 1; rivalAI.dashX /= dl; rivalAI.dashZ /= dl;
      SFX.at('dash', rivalAI.pos.x, rivalAI.pos.y + 2, rivalAI.pos.z, { volume: 0.6 });
    }
    var speed = diff.speed * (w.melee ? 1.12 : (w.move || 1));
    if (rivalAI.dashTime > 0) { speed = 24; mx = rivalAI.dashX; mz = rivalAI.dashZ; rivalAI.dashTime -= dt; }
    if (rivalAI.reloadUntil > now) { mx *= 0.55; mz *= 0.55; }

    // stuck detection -> detour
    if (now >= rivalAI.nextDetourCheck) { rivalAI.nextDetourCheck = now + 500; }
    if (now < rivalAI.detourUntil) {
      var dside = rivalAI.detourSide;
      mx = perpX * dside + dirX * 0.35; mz = perpZ * dside + dirZ * 0.35;
      var dl2 = Math.hypot(mx, mz) || 1; mx /= dl2; mz /= dl2;
    }
    var moved = false;
    if (mlen > 0.01 || rivalAI.dashTime > 0) {
      moved = rivalMove(mx * speed * dt, 0) | rivalMove(0, mz * speed * dt);
      // if blocked on one axis, slide along the other (already done); detect stuck
      var trav = Math.hypot(rivalAI.pos.x - rivalAI.lastX, rivalAI.pos.z - rivalAI.lastZ);
      if (trav < speed * dt * 0.3) rivalAI.stuckTimer += dt; else rivalAI.stuckTimer = 0;
      rivalAI.lastX = rivalAI.pos.x; rivalAI.lastZ = rivalAI.pos.z;
      if (rivalAI.stuckTimer > 0.45) {
        rivalAI.stuckTimer = 0;
        rivalAI.detourSide = Math.random() < 0.5 ? -1 : 1;
        rivalAI.detourUntil = now + rand(500, 900);
        if (rivalAI.grounded) { rivalAI.vy = JUMP_V * 0.85; rivalAI.grounded = false; }
      }
    }
    // jumping
    if (rivalAI.grounded && now >= rivalAI.nextJump && rivalAI.seePlayer && Math.random() < 0.6) {
      rivalAI.vy = JUMP_V * 0.85; rivalAI.grounded = false;
      rivalAI.nextJump = now + diff.jumpEvery * rand(700, 1600);
    }
    // vertical physics
    var g = groundAt(rivalAI.pos.x, rivalAI.pos.z, rivalAI.pos.y);
    if (rivalAI.grounded) rivalAI.pos.y = g;
    if (!rivalAI.grounded || rivalAI.pos.y > g + 0.02) {
      if (rivalAI.grounded && rivalAI.pos.y > g + 0.02) { rivalAI.grounded = false; }
      if (!rivalAI.grounded) {
        rivalAI.vy -= GRAVITY * dt;
        rivalAI.pos.y += rivalAI.vy * dt;
        if (rivalAI.pos.y <= g && rivalAI.vy <= 0) { rivalAI.pos.y = g; rivalAI.vy = 0; rivalAI.grounded = true; }
      }
    } else if (!rivalAI.grounded) {
      rivalAI.vy -= GRAVITY * dt; rivalAI.pos.y += rivalAI.vy * dt;
      if (rivalAI.pos.y <= g) { rivalAI.pos.y = g; rivalAI.vy = 0; rivalAI.grounded = true; }
    }

    // ---- shooting ----
    if (engaged && now >= rivalAI.nextShot) {
      if (w.melee) {
        if (distXZ < w.range - 0.5) {
          rivalAI.nextShot = now + w.fireRate * rand(1.0, 1.4);
          swingRivalArm();
          SFX.at('knife_swing', rivalAI.pos.x, rivalAI.pos.y + 3, rivalAI.pos.z);
          if (Math.random() < 0.86) {
            var back = 0; // player facing away from rival?
            applyPlayerDamage(rand(28, 42), { weaponKey: 'knife' });
          }
        }
      } else {
        rivalShoot(now, w, distXZ);
      }
    }
  }
  var rivalSwing = 0;
  function swingRivalArm() { rivalSwing = 0.22; }
  function rivalShoot(now, w, distXZ) {
    // line of sight + range gate
    if (distXZ > w.range) { rivalAI.nextShot = now + 250; return; }
    if (rivalAI.burstLeft > 0) {
      if (now < rivalAI.nextBurst) return;
      rivalAI.burstLeft--;
      rivalAI.nextBurst = now + w.burstDelay;
      if (rivalAI.burstLeft <= 0) rivalAI.nextShot = now + w.fireRate;
    } else {
      rivalAI.nextShot = now + w.fireRate * rand(1.05, 1.45);
      if (w.burst) { rivalAI.burstLeft = w.burst - 1; rivalAI.nextBurst = now + w.burstDelay; }
    }
    // muzzle position
    rival.updateMatrixWorld(true);
    var tip = rivalParts.gunTip ? rivalParts.gunTip.clone() : new THREE.Vector3(0, 3.5, 1.5);
    rivalParts.armR.localToWorld(tip);
    var target = new THREE.Vector3(player.x, player.y + (player.crouch ? 2.4 : 3.2), player.z);
    var hitChance = botHitChance(w, distXZ);
    var willHit = Math.random() < hitChance;
    if (willHit) { target.x += rand(-0.25, 0.25); target.z += rand(-0.25, 0.25); }
    else { target.x += rand(-3.2, 3.2); target.y += rand(-1.4, 1.8); target.z += rand(-3.2, 3.2); }
    spawnTracer(tip.x, tip.y, tip.z, target.x, target.y, target.z, 0xff8a5a);
    flashMuzzle(tip, 0xffb070);
    SFX.at(w.sound, rivalAI.pos.x, rivalAI.pos.y + 3.2, rivalAI.pos.z, { rate: rand(0.95, 1.05) });
    if (willHit) {
      var isHead = Math.random() < diff.headshot;
      var dmg = isHead ? w.dmgHead : w.dmgBody;
      if (w.key === 'shotgun') dmg = w.dmgBody * (1 + (Math.random() < 0.5 ? 1 : 0) + (Math.random() < 0.3 ? 1 : 0)); // 1-3 pellets land
      applyPlayerDamage(dmg, { weaponKey: w.key, head: isHead });
    }
    rivalSwing = 0.12;
  }
  function botHitChance(w, dist) {
    var base = diff.accuracy;
    var f;
    if (w.melee) f = 0.86;
    else if (w.key === 'shotgun') f = clamp(1.2 - dist / 26, 0.12, 1.15);
    else if (w.key === 'sniper') f = clamp(0.72 + dist / 160, 0.72, 1.1);
    else if (w.key === 'smg') f = clamp(1.08 - dist / 60, 0.22, 1.08);
    else if (w.key === 'revolver') f = clamp(1.0 - dist / 260, 0.6, 1.0);
    else if (w.key === 'burst') f = clamp(1.05 - dist / 320, 0.55, 1.05);
    else if (w.key === 'pistol') f = clamp(1.0 - dist / 140, 0.4, 1.0);
    else f = clamp(1.0 - dist / 220, 0.55, 1.0);
    if (player.moving) f *= 0.84;
    if (player.crouch) f *= 0.9;
    if (player.dashTime > 0) f *= 0.6;
    if (player.shield > 0) f *= 0.5;
    return clamp(base * f, 0.03, 0.95);
  }
  function animateRival(dt, now) {
    rival.position.copy(rivalAI.pos);
    rival.rotation.y = rivalAI.yaw;
    if (!rivalAI.alive) return;
    var w = WEAPONS[roundWeaponKey] || WEAPONS.pistol;
    var spd = Math.hypot(rivalAI.pos.x - rivalAI.lastX, rivalAI.pos.z - rivalAI.lastZ);
    rivalAI.walkPhase += dt * 10;
    var moving = spd > 0.001 || (rivalAI.strafeDir !== 0);
    var s = Math.sin(rivalAI.walkPhase) * 0.55;
    rivalParts.legL.rotation.x = s; rivalParts.legR.rotation.x = -s;
    // arms: right arm raised holding the weapon; left arm supports for long guns
    rivalParts.armR.rotation.x = -1.35 - rivalSwing * 2.2;
    rivalParts.armL.rotation.x = w.melee ? s * 0.6 : -1.2;
    rivalParts.armL.rotation.z = w.melee ? 0 : -0.35;
    if (rivalSwing > 0) rivalSwing = Math.max(0, rivalSwing - dt);
    // hit flash
    if (rivalAI.hitFlash > 0) {
      rivalAI.hitFlash -= dt;
      rival.scale.setScalar(1 + Math.max(0, rivalAI.hitFlash) * 0.35);
    } else rival.scale.setScalar(1);
  }


  /* ============================================================
     TOUCH CONTROLS
     ============================================================ */
  var touch = { mx: 0, my: 0, fire: false, stickId: null, lookId: null, lx: 0, ly: 0, ox: 0, oy: 0 };
  var STICK_MAX = 52;

  function resetStickVisual() {
    if (!el.stickBase) return;
    el.stickBase.classList.remove('active');
    el.stickKnob.style.transform = 'translate(0px,0px)';
  }
  function doJump() {
    if (state !== 'playing' || !player.alive || !player.grounded) return;
    player.crouch = false;
    player.vy = JUMP_V; player.grounded = false;
    SFX.play('jump', { volume: 0.5 });
  }
  function setupTouch() {
    var tbJump = $('tb-jump'), tbDash = $('tb-dash'), tbReload = $('tb-reload'), tbScope = $('tb-scope'), tbSwap = $('tb-swap');
    function onBtn(btn, down, up) {
      if (!btn) return;
      btn.addEventListener('touchstart', function (e) { e.preventDefault(); e.stopPropagation(); SFX.init(); btn.classList.add('on'); down(e); }, { passive: false });
      var end = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } btn.classList.remove('on'); if (up) up(e); };
      btn.addEventListener('touchend', end, { passive: false });
      btn.addEventListener('touchcancel', end, { passive: false });
    }
    onBtn(el.tbFire, function () {
      touch.fire = true;
      if (state === 'playing' && !curWeapon().auto) tryFire(performance.now());
    }, function () { touch.fire = false; });
    onBtn(tbJump, function () { doJump(); });
    onBtn(tbDash, function () { doDash(); });
    onBtn(tbReload, function () { startReload(); });
    onBtn(tbScope, function () { if (state === 'playing') rightClick(); });
    onBtn(tbSwap, function () { if (state === 'playing') switchTo(curKey === 'knife' ? 'gun' : 'knife'); });

    function inZone(zone, t) {
      var r = zone.getBoundingClientRect();
      return t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom;
    }
    function stickStart(t) {
      var zr = el.stickZone.getBoundingClientRect();
      touch.stickId = t.identifier; touch.ox = t.clientX; touch.oy = t.clientY;
      el.stickBase.style.left = (t.clientX - zr.left) + 'px';
      el.stickBase.style.top = (t.clientY - zr.top) + 'px';
      el.stickBase.classList.add('active');
      el.stickKnob.style.transform = 'translate(0px,0px)';
      touch.mx = 0; touch.my = 0;
    }
    function stickMove(t) {
      var dx = t.clientX - touch.ox, dy = t.clientY - touch.oy;
      var len = Math.hypot(dx, dy);
      if (len > STICK_MAX) { dx = dx / len * STICK_MAX; dy = dy / len * STICK_MAX; }
      el.stickKnob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      var nx = dx / STICK_MAX, ny = -dy / STICK_MAX;
      touch.mx = Math.abs(nx) < 0.14 ? 0 : nx;
      touch.my = Math.abs(ny) < 0.2 ? 0 : ny;
    }
    function byId(list, id) {
      for (var i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
      return null;
    }
    document.addEventListener('touchstart', function (e) {
      if (!TOUCH || (state !== 'playing' && state !== 'intro')) return;
      SFX.init();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var tt = e.changedTouches[i];
        if (touch.stickId === null && inZone(el.stickZone, tt)) { stickStart(tt); e.preventDefault(); }
        else if (touch.lookId === null && inZone(el.lookZone, tt)) { touch.lookId = tt.identifier; touch.lx = tt.clientX; touch.ly = tt.clientY; }
      }
    }, { passive: false });
    document.addEventListener('touchmove', function (e) {
      if (state !== 'playing' && state !== 'intro') return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        var tt = e.changedTouches[i];
        if (tt.identifier === touch.stickId) { stickMove(tt); e.preventDefault(); }
        else if (tt.identifier === touch.lookId) {
          var dx = tt.clientX - touch.lx, dy = tt.clientY - touch.ly;
          touch.lx = tt.clientX; touch.ly = tt.clientY;
          applyLook(dx, dy, 0.0052);
          e.preventDefault();
        }
      }
    }, { passive: false });
    function touchEnd(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var tt = e.changedTouches[i];
        if (tt.identifier === touch.stickId) { touch.stickId = null; touch.mx = 0; touch.my = 0; resetStickVisual(); }
        else if (tt.identifier === touch.lookId) { touch.lookId = null; }
      }
    }
    document.addEventListener('touchend', touchEnd, { passive: true });
    document.addEventListener('touchcancel', touchEnd, { passive: true });
  }

  /* extra keyboard keys (Space jump, P pause) */
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') {
      if (state === 'playing') { e.preventDefault(); doJump(); }
    } else if (e.code === 'KeyP') {
      if (state === 'playing' || state === 'intro') pauseGame();
    } else if (e.code === 'Enter' && state === 'paused') {
      var b = $('btn-resume'); if (b) b.click();
    }
  });

  /* ============================================================
     ROUND / MATCH FLOW
     ============================================================ */
  var interTimers = [];
  var endTimer = null;
  var ambientOn = false;
  function clearInterTimers() { for (var i = 0; i < interTimers.length; i++) clearTimeout(interTimers[i]); interTimers.length = 0; }

  function previewMapKey() { return save.map === 'random' ? pick(['warehouse', 'desert', 'cyber']) : save.map; }

  function chooseRoundWeapon() {
    var pool = ROUND_POOL.filter(function (k) { return k !== lastRoundWeapon; });
    return pick(pool.length ? pool : ROUND_POOL);
  }
  function matchPointText() {
    if (score.you === ROUNDS_TO_WIN - 1 && score.rival < ROUNDS_TO_WIN - 1) return t('round.matchPointYou');
    if (score.rival === ROUNDS_TO_WIN - 1 && score.you < ROUNDS_TO_WIN - 1) return t('round.matchPointRival');
    return '';
  }
  function roundSubText() { return matchPointText() || t('menu.roundsToWin', { n: ROUNDS_TO_WIN }); }
  function updateCoinsUI() {
    el.menuCoins.textContent = save.coins;
    el.shopCoins.textContent = save.coins;
  }
  function isOverlayOpen() {
    return !el.shop.classList.contains('hidden') || !el.settings.classList.contains('hidden');
  }
  function applyAudio() { SFX.muted(!save.sound); }
  function syncAmbient() {
    var inGame = (state === 'playing' || state === 'intro' || state === 'roundend' || state === 'paused');
    var want = !!(save.music && save.sound && inGame);
    if (want !== ambientOn) { ambientOn = want; SFX.ambient(want); }
  }

  function startMatchFromMenu() {
    if (state !== 'menu' && state !== 'matchend') return;
    SFX.init(); SFX.play('ui_click');
    el.shop.classList.add('hidden'); el.settings.classList.add('hidden');
    clearTimeout(endTimer); clearInterTimers(); clearTimeout(introTimer);
    score.you = 0; score.rival = 0; roundNum = 0; matchCoins = 0;
    stats.shots = 0; stats.hits = 0; stats.headshots = 0;
    diff = DIFFS[save.difficulty] || DIFFS.normal;
    lastRoundWeapon = null;
    pointerLocked = false; pointerLockFallback = false;
    applyAudio();
    buildMap(previewMapKey());
    el.menu.classList.add('hidden'); el.match.classList.add('hidden'); el.pause.classList.add('hidden');
    el.hud.classList.remove('hidden');
    if (TOUCH) el.touch.classList.remove('hidden');
    el.killfeed.innerHTML = '';
    startRound(1);
    requestLock();
    syncAmbient();
  }

  function startRound(n) {
    clearInterTimers(); clearTimeout(introTimer);
    roundToken++;
    var tok = roundToken;
    roundNum = n;
    state = 'intro';
    clearKeys(); aiming = false; mouseDown = false; if (scoped) setScope(false);
    el.banner.className = ''; el.killfeed.innerHTML = '';

    roundWeaponKey = chooseRoundWeapon(); lastRoundWeapon = roundWeaponKey;
    var w = WEAPONS[roundWeaponKey];
    gun.key = roundWeaponKey; gun.ammo = w.clip; gun.reserve = w.reserve;
    reload.active = false; curKey = 'gun'; scoped = false;
    fire.nextAllowed = 0; fire.burstLeft = 0; fire.nextBurst = 0; fire.kick = 0; fire.swap = 0.3;

    var sp = nextSpawns();
    player.x = sp.you.x; player.z = sp.you.z; player.y = groundAt(sp.you.x, sp.you.z, 0);
    player.vy = 0; player.grounded = true; player.hp = 100; player.alive = true; player.crouch = false; player.eye = EYE_STAND;
    player.dashTime = 0; player.dashCd = 0; player.bobPhase = 0; player.moving = false; player.pullPitch = 0; player.pullYaw = 0;
    player.lastHit = -99999;
    var dx = sp.rival.x - sp.you.x, dz = sp.rival.z - sp.you.z, dl = Math.hypot(dx, dz) || 1;
    player.yaw = Math.atan2(-dx / dl, -dz / dl); player.pitch = 0;

    rivalAI.pos.set(sp.rival.x, groundAt(sp.rival.x, sp.rival.z, 0), sp.rival.z);
    rivalAI.vy = 0; rivalAI.grounded = true; rivalAI.hp = 100; rivalAI.alive = true;
    rivalAI.yaw = Math.atan2(dx / dl, dz / dl); rivalAI.thinkYaw = rivalAI.yaw;
    rivalAI.lastX = sp.rival.x; rivalAI.lastZ = sp.rival.z; rivalAI.stuckTimer = 0; rivalAI.detourUntil = 0;
    rivalAI.hitFlash = 0; rivalAI.reloadUntil = 0; rivalAI.dashTime = 0; rivalAI.walkPhase = 0; rivalAI.lastHitHead = false;
    rivalSwing = 0;
    rivalResetWeapon();
    var now = performance.now();
    rivalAI.nextThink = 0; rivalAI.nextDetourCheck = 0;
    rivalAI.nextShot = now + 450 + diff.react * 1000;
    rivalAI.nextStrafeFlip = now + rand(500, 1400);
    rivalAI.nextJump = now + rand(900, 2200);
    rivalAI.nextDash = now + rand(2500, 5000);
    rival.visible = true; rival.scale.setScalar(1); rival.position.copy(rivalAI.pos);

    setScope(false); updateViewmodel(); updateWeaponHud(); updateHealthHud(); updateScoreHud();
    el.roundSub.textContent = matchPointText();
    setBanner(t('round.intro', { n: n }), roundSubText(), '', roundWeaponKey);
    SFX.play('round_start');

    introTimer = setTimeout(function () { introTick(tok); }, 2000);
  }

  function introTick(tok) {
    if (tok !== roundToken) return;
    if (state === 'paused') { introTimer = setTimeout(function () { introTick(tok); }, 250); return; }
    if (state !== 'intro') return;
    state = 'playing';
    setBanner(t('round.fight'), '', 'fight', null, 700);
  }

  function scheduleNextRound(tok) {
    function sub2(sec) { if (tok === roundToken && state === 'roundend') el.rbSub.textContent = t('round.next', { s: sec }); }
    interTimers.push(setTimeout(function () { sub2(2); }, 700));
    interTimers.push(setTimeout(function () { sub2(1); }, 1700));
    interTimers.push(setTimeout(function () { if (tok === roundToken && state === 'roundend') startRound(roundNum + 1); }, 2700));
  }

  function roundWon(isHead, isBackstab) {
    if (state !== 'playing') return;
    state = 'roundend';
    clearKeys(); mouseDown = false; aiming = false; if (scoped) setScope(false);
    roundToken++; var tok = roundToken;
    score.you++; matchCoins += 100;
    updateScoreHud(); el.roundSub.textContent = matchPointText();
    SFX.play('round_end');
    var tag = isBackstab ? t('round.backstab') : (isHead ? t('round.headshot') : '');
    setBanner(t('round.won'), t('round.wonDesc') + (tag ? ' · ' + tag : ''), 'win');
    if (score.you >= ROUNDS_TO_WIN) {
      endTimer = setTimeout(function () { if (tok === roundToken && state === 'roundend') endMatch(true); }, 1400);
    } else scheduleNextRound(tok);
  }

  function roundLost(opts) {
    if (state !== 'playing') return;
    state = 'roundend';
    clearKeys(); mouseDown = false; aiming = false; if (scoped) setScope(false);
    roundToken++; var tok = roundToken;
    score.rival++;
    updateScoreHud(); el.roundSub.textContent = matchPointText();
    SFX.play('round_end');
    var tag = opts && opts.head ? t('round.headshot') : '';
    setBanner(t('round.lost'), t('round.lostDesc') + (tag ? ' · ' + tag : ''), 'lose');
    if (score.rival >= ROUNDS_TO_WIN) {
      endTimer = setTimeout(function () { if (tok === roundToken && state === 'roundend') endMatch(false); }, 1400);
    } else scheduleNextRound(tok);
  }

  function endMatch(win) {
    if (state === 'matchend' || state === 'menu') return;
    roundToken++;
    clearTimeout(endTimer); clearInterTimers(); clearTimeout(introTimer);
    state = 'matchend';
    clearKeys(); mouseDown = false; aiming = false; if (scoped) setScope(false);
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    pointerLocked = false; pointerLockFallback = false;
    var earned = matchCoins + (win ? 400 : 0);
    save.coins += earned; writeSave();
    hideBanner();
    var acc = stats.shots > 0 ? Math.round(stats.hits / stats.shots * 100) : 0;
    el.matchTitle.textContent = t(win ? 'match.win' : 'match.lose');
    el.matchTitle.className = win ? 'win' : 'lose';
    el.matchDesc.textContent = t(win ? 'round.wonDesc' : 'round.lostDesc');
    var meEl = el.matchScore.querySelector('.me'), rvEl = el.matchScore.querySelector('.rv');
    if (meEl) meEl.textContent = score.you;
    if (rvEl) rvEl.textContent = score.rival;
    el.stRounds.textContent = score.you; el.stHeadshots.textContent = stats.headshots;
    el.stAccuracy.textContent = acc + '%'; el.stCoins.textContent = '+' + earned;
    el.hud.classList.add('hidden'); el.touch.classList.add('hidden'); el.pause.classList.add('hidden');
    rival.visible = false; weaponRoot.visible = false;
    el.match.classList.remove('hidden');
    updateCoinsUI(); renderShop();
    SFX.play(win ? 'coin' : 'round_end');
    syncAmbient();
  }

  function toMenu() {
    roundToken++;
    clearTimeout(endTimer); clearInterTimers(); clearTimeout(introTimer);
    state = 'menu'; pausedFrom = null;
    clearKeys(); mouseDown = false; aiming = false; if (scoped) setScope(false);
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    pointerLocked = false; pointerLockFallback = false;
    el.pause.classList.add('hidden'); el.match.classList.add('hidden'); el.hud.classList.add('hidden');
    el.touch.classList.add('hidden'); el.killfeed.innerHTML = ''; hideBanner();
    el.shop.classList.add('hidden'); el.settings.classList.add('hidden');
    rival.visible = false; weaponRoot.visible = false;
    buildMap(previewMapKey());
    updateCoinsUI(); renderShop();
    el.menu.classList.remove('hidden');
    syncAmbient();
  }

  /* ============================================================
     SHOP
     ============================================================ */
  function renderShop() {
    updateCoinsUI();
    var html = '';
    for (var k in SKINS) {
      var s = SKINS[k];
      var owned = !!save.skins[k], eq = save.skin === k;
      var btn;
      if (eq) btn = '<button class="btn" disabled>' + t('shop.active') + '</button>';
      else if (owned) btn = '<button class="btn primary" data-skin="' + k + '" data-act="equip">' + t('shop.equip') + '</button>';
      else btn = '<button class="btn primary" data-skin="' + k + '" data-act="buy">' + t('shop.buy', { price: s.price }) + '</button>';
      html += '<div class="skin-card' + (eq ? ' equipped' : '') + '">' +
        '<div class="skin-swatch" style="background:' + s.sw + '"></div>' +
        '<h4>' + t(s.labelKey) + '</h4>' + btn + '</div>';
    }
    el.skinsGrid.innerHTML = html;
  }
  function setupShop() {
    el.skinsGrid.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-skin]') : null;
      if (!b) return;
      SFX.init();
      var k = b.getAttribute('data-skin'), act = b.getAttribute('data-act'), s = SKINS[k];
      if (!s) return;
      if (act === 'buy') {
        if (save.coins >= s.price) {
          save.coins -= s.price; save.skins[k] = true; save.skin = k; writeSave();
          SFX.play('ui_buy'); el.shopMsg.textContent = '';
          buildViewmodels(); updateViewmodel(); renderShop();
        } else {
          SFX.play('ui_error'); el.shopMsg.textContent = t('shop.notEnough');
        }
      } else if (act === 'equip') {
        save.skin = k; writeSave(); SFX.play('ui_click'); el.shopMsg.textContent = '';
        buildViewmodels(); updateViewmodel(); renderShop();
      }
    });
  }

  /* ============================================================
     SETTINGS / MENU BINDINGS
     ============================================================ */
  function syncSwitches() {
    el.setSound.classList.toggle('on', !!save.sound); el.setSound.setAttribute('aria-checked', save.sound ? 'true' : 'false');
    el.setMusic.classList.toggle('on', !!save.music); el.setMusic.setAttribute('aria-checked', save.music ? 'true' : 'false');
  }
  function populateSettings() {
    if (window.FpsI18n) {
      var langs = FpsI18n.langs || [];
      var h = '';
      for (var i = 0; i < langs.length; i++) h += '<option value="' + langs[i].code + '">' + langs[i].label + '</option>';
      el.selLang.innerHTML = h;
      el.selLang.value = FpsI18n.lang || 'en';
      if (el.selLang.value !== (FpsI18n.lang || 'en')) el.selLang.value = 'en';
    }
    el.selDifficulty.value = save.difficulty;
    el.selMap.value = save.map;
    el.setSens.value = save.sens;
    el.setQuality.value = save.quality;
    syncSwitches();
  }
  function setupSettings() {
    el.selDifficulty.addEventListener('change', function () {
      save.difficulty = el.selDifficulty.value; diff = DIFFS[save.difficulty] || DIFFS.normal; writeSave();
      SFX.play('ui_click'); updateScoreHud();
    });
    el.selMap.addEventListener('change', function () {
      save.map = el.selMap.value; writeSave(); SFX.play('ui_click');
      if (state === 'menu') buildMap(previewMapKey());
    });
    el.selLang.addEventListener('change', function () {
      SFX.init(); if (window.FpsI18n) FpsI18n.setLang(el.selLang.value); SFX.play('ui_click');
    });
    el.setSound.addEventListener('click', function () {
      save.sound = !save.sound; writeSave(); applyAudio(); syncSwitches(); SFX.init(); SFX.play('ui_click');
    });
    el.setMusic.addEventListener('click', function () {
      save.music = !save.music; writeSave(); syncSwitches(); SFX.init(); SFX.play('ui_click'); syncAmbient();
    });
    el.setSens.addEventListener('input', function () {
      save.sens = clamp(+el.setSens.value || 1, 0.3, 2); writeSave();
    });
    el.setQuality.addEventListener('change', function () {
      applyQuality(el.setQuality.value); writeSave(); SFX.play('ui_click');
    });
  }
  function bindButtons() {
    $('btn-play').addEventListener('click', function () { startMatchFromMenu(); });
    $('btn-again').addEventListener('click', function () { startMatchFromMenu(); });
    $('btn-match-menu').addEventListener('click', function () { SFX.play('ui_click'); toMenu(); });
    $('btn-menu-shop').addEventListener('click', function () { SFX.init(); SFX.play('ui_click'); el.shopMsg.textContent = ''; renderShop(); el.shop.classList.remove('hidden'); });
    $('btn-shop-close').addEventListener('click', function () { SFX.play('ui_click'); el.shop.classList.add('hidden'); });
    $('btn-menu-settings').addEventListener('click', function () { SFX.init(); SFX.play('ui_click'); populateSettings(); el.settings.classList.remove('hidden'); });
    $('btn-settings-close').addEventListener('click', function () { SFX.play('ui_click'); el.settings.classList.add('hidden'); updateCoinsUI(); });
  }

  /* ============================================================
     PER-FRAME PLAYER / WEAPON UPDATES
     ============================================================ */
  var stepPhase = 0;
  function updatePlayer(dt, now) {
    if (state !== 'playing' && state !== 'intro' && state !== 'roundend') return;
    var w = curWeapon();
    if (player.dashCd > 0) player.dashCd = Math.max(0, player.dashCd - dt);

    var canMove = state === 'playing' && player.alive;
    var wish = canMove ? moveWish() : { x: 0, y: 0 };
    var wishLen = Math.min(1, Math.hypot(wish.x, wish.y));
    var speed = MOVE_SPEED * (w.move || 1) * (player.crouch ? 0.62 : 1) * (scoped ? 0.4 : (aiming ? 0.82 : 1));
    if (reload.active) speed *= 0.9;
    var fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    var rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    var vx = (fx * wish.y + rx * wish.x) * speed;
    var vz = (fz * wish.y + rz * wish.x) * speed;
    if (player.dashTime > 0 && canMove) {
      vx = player.dashX * DASH_SPEED; vz = player.dashZ * DASH_SPEED;
      player.dashTime = Math.max(0, player.dashTime - dt);
    }
    var bodyH = player.crouch ? PLAYER_H_CROUCH : PLAYER_H;
    if (canMove) {
      if (vx !== 0) {
        var nx = clamp(player.x + vx * dt, -ARENA_HALF, ARENA_HALF);
        if (!blockedAt(nx, player.z, player.y, PLAYER_R, bodyH)) player.x = nx;
      }
      if (vz !== 0) {
        var nz = clamp(player.z + vz * dt, -ARENA_HALF, ARENA_HALF);
        if (!blockedAt(player.x, nz, player.y, PLAYER_R, bodyH)) player.z = nz;
      }
    }
    // vertical physics
    var g = groundAt(player.x, player.z, player.y + 0.06);
    if (player.grounded) {
      if (g < player.y - 0.5) { player.grounded = false; player.vy = 0; }
      else player.y = g;
    }
    if (!player.grounded) {
      player.vy -= GRAVITY * dt;
      player.y += player.vy * dt;
      if (player.y <= g && player.vy <= 0) {
        var impact = -player.vy;
        player.y = g; player.vy = 0; player.grounded = true;
        SFX.play('land', { volume: clamp(0.25 + impact * 0.025, 0.2, 0.8) });
      }
    }
    player.moving = canMove && wishLen > 0.1 && player.grounded;
    // crouch eye height
    var targetEye = player.crouch ? EYE_CROUCH : EYE_STAND;
    player.eye += (targetEye - player.eye) * Math.min(1, dt * 12);
    // head bob + footsteps
    var bobAmt = player.moving ? wishLen : 0;
    if (bobAmt > 0) {
      player.bobPhase += dt * 10.5 * (player.dashTime > 0 ? 1.5 : 1);
      var st = Math.floor(player.bobPhase / Math.PI);
      if (st !== stepPhase) { stepPhase = st; SFX.play('footstep', { volume: 0.32, rate: rand(0.9, 1.12) }); }
    } else {
      stepPhase = Math.floor(player.bobPhase / Math.PI);
    }
    // recoil pull recovery
    player.pullPitch += (0 - player.pullPitch) * Math.min(1, dt * 10);
    player.pullYaw += (0 - player.pullYaw) * Math.min(1, dt * 10);

    // camera
    var bobY = Math.sin(player.bobPhase * 2) * 0.05 * bobAmt;
    var bobX = Math.cos(player.bobPhase) * 0.03 * bobAmt;
    camera.position.set(player.x + rx * bobX, player.y + player.eye + bobY, player.z + rz * bobX);
    camera.rotation.set(player.pitch + player.pullPitch, player.yaw + player.pullYaw, Math.sin(player.bobPhase) * 0.004 * bobAmt);
  }

  function updateWeaponVisual(dt, now) {
    var w = curWeapon();
    var moving = player.moving ? 1 : 0;
    fire.kick = Math.max(0, fire.kick - dt * 8.5);
    fire.swap = Math.max(0, fire.swap - dt);
    var k = fire.kick;
    var sw = fire.swap / 0.24;
    var x = Math.sin(player.bobPhase) * 0.014 * moving;
    var y = -Math.abs(Math.sin(player.bobPhase)) * 0.012 * moving - sw * 0.42;
    var z = k * 0.075;
    var rX = k * 0.07 - sw * 0.9, rZ = 0;
    if (reload.active) {
      var rp = clamp((now - reload.start) / Math.max(1, reload.end - reload.start), 0, 1);
      var dip = Math.sin(Math.min(1, rp * 1.08) * Math.PI);
      y -= dip * 0.2; rX -= dip * 0.55; rZ += dip * 0.35;
      if (!reload.soundDone && rp >= 0.55) { reload.soundDone = true; SFX.play('reload_in'); }
    }
    if (aiming && !w.melee && !scoped) { x -= 0.085; y += 0.028; }
    weaponRoot.position.set(x, y, z);
    weaponRoot.rotation.set(rX, 0, rZ);
    var gap = 7 + spreadHalfDeg(w) * 6.5 + (player.dashTime > 0 ? 6 : 0) + (player.moving ? 2 : 0);
    if (Math.abs(gap - (updateWeaponVisual._lastGap || -1)) > 0.25) {
      updateWeaponVisual._lastGap = gap;
      el.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
    }
  }

  function burstStep(now) {
    var w = curWeapon();
    if (!w.burst || reload.active || gun.ammo <= 0) { fire.burstLeft = 0; return; }
    fire.burstLeft--;
    fire.nextBurst = now + w.burstDelay;
    fireSingle(now, w);
  }

  /* ============================================================
     MAIN LOOP
     ============================================================ */
  var lastT = 0, menuT = 0;
  function frame() {
    requestAnimationFrame(frame);
    var now = performance.now();
    if (!lastT) lastT = now;
    var dt = clamp((now - lastT) / 1000, 0.0001, 0.05);
    lastT = now;

    for (var i = 0; i < animatedMap.length; i++) {
      var am = animatedMap[i];
      try { am.fn(am.mesh, now / 1000 + (am.t0 || 0)); } catch (e) {}
    }

    if (state === 'menu' || state === 'matchend') {
      menuT += dt;
      var a = menuT * 0.07 + 0.6;
      camera.position.set(Math.cos(a) * 47, 24 + Math.sin(menuT * 0.25) * 2.5, Math.sin(a) * 47);
      camera.lookAt(0, 3.5, 0);
      if (Math.abs(camera.fov - BASE_FOV) > 0.05) { camera.fov = BASE_FOV; camera.updateProjectionMatrix(); }
    } else if (state !== 'paused') {
      if (reload.active && now >= reload.end) finishReload();
      if (state === 'playing' && curKey === 'gun' && fire.burstLeft > 0 && now >= fire.nextBurst) burstStep(now);
      if (state !== 'playing') fire.burstLeft = 0;
      if (state === 'playing' && player.alive) {
        var w = curWeapon();
        if (w.auto && (mouseDown || touch.fire) && !reload.active) tryFire(now);
      }
      updatePlayer(dt, now);
      updateWeaponVisual(dt, now);
      if (state === 'playing') updateRival(dt, now);
      animateRival(dt, now);
      // FOV lerp (ADS / scope)
      var wv = curWeapon();
      var tf = BASE_FOV;
      if (scoped) tf = wv.adsFov || 30;
      else if (aiming && !wv.melee) tf = (wv.adsFov || BASE_FOV) + (wv.scope ? 0 : 8);
      if (Math.abs(camera.fov - tf) > 0.05) {
        camera.fov += (tf - camera.fov) * Math.min(1, dt * 14);
        if (Math.abs(camera.fov - tf) < 0.08) camera.fov = tf;
        camera.updateProjectionMatrix();
      }
      var fwd = viewDir(_tmpA);
      SFX.listener(camera.position.x, camera.position.y, camera.position.z, fwd.x, fwd.y, fwd.z);
    }
    updateEffects(dt);
    syncAmbient();
    renderer.render(scene, camera);
  }

  /* ============================================================
     INIT
     ============================================================ */
  function init() {
    if (window.FpsI18n) {
      try { FpsI18n.init(); } catch (e) {}
      try { FpsI18n.applyToDom(document); } catch (e) {}
      try {
        FpsI18n.onChange(function () {
          try { FpsI18n.applyToDom(document); } catch (e) {}
          updateScoreHud(); updateWeaponHud(); renderShop();
        });
      } catch (e) {}
    }
    setupTouch();
    bindButtons();
    setupShop();
    setupSettings();
    initEffects();
    buildViewmodels();
    applyQuality(save.quality);
    buildMap(previewMapKey());
    rival.visible = false;
    weaponRoot.visible = false;
    populateSettings();
    updateCoinsUI(); renderShop();
    applyAudio();
    updateHealthHud();
    el.loading.classList.add('hidden');
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  if (/[?&]debug=1/.test(location.search)) {
    window.__RA = {
      get state() { return state; }, get score() { return score; }, get player() { return player; }, get rivalAI() { return rivalAI; }, get gun() { return gun; },
      get roundNum() { return roundNum; }, get roundWeaponKey() { return roundWeaponKey; }, get stats() { return stats; }, get save() { return save; },
      get camera() { return camera; }, get curKey() { return curKey; }, get reload() { return reload; }, get scoped() { return scoped; },
      get pointerLocked() { return pointerLocked; }, get pointerLockFallback() { return pointerLockFallback; }, get diff() { return diff; },
      get TOUCH() { return TOUCH; },
      startRound: startRound, roundWon: roundWon, roundLost: roundLost, endMatch: endMatch, toMenu: toMenu, startMatchFromMenu: startMatchFromMenu,
      damageRival: damageRival, applyPlayerDamage: applyPlayerDamage, doJump: doJump, doDash: doDash, tryFire: tryFire, switchTo: switchTo, setScope: setScope
    };
  }

  init();
})();
