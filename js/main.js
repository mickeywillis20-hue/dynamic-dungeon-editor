// Dynamic Dungeon Editor : moteur du jeu et de l'éditeur (Three.js).
// 12 effets graphiques : bruit procédural, normal maps, rugosité, AO, ciel HDRI (PMREM),
// ombres douces, réflexion planaire, translucidité des vitraux, particules, lumière volumétrique,
// flou de mouvement accumulé (net sur le personnage) et étalonnage cinéma.
import * as THREE from 'three';
import { terrainHeight, terrainSlope, pathInfo, pathPoint, inLagoon, WATER_Y, WORLD, HALF, LAGOON, CASTLE } from './terrain.js';
import { clamp, lerp, smoothstep, mulberry32 } from './noise.js';
import {
  makeRockSet, makeBarkSet, makeStoneSet, makeRoofSet, makeGroundSet, makeChromeRoughness,
  makeGlassSet, makeWaterNormal, makeSkyEnvironment, makeSoftDot, SUN_DIR, SKY_GLSL
} from './textures.js';
import { ITEM_TYPES, createMaterials } from './builders.js';
import { createItem, createCharacter } from './items.js';

const SAVE_KEY = 'julu-dynamic-dungeon-map-v1';
const QUALITY_KEY = 'julu-dynamic-dungeon-quality-v1';

// ------------------------------------------------------------------ Qualité
const QUALITIES = {
  bas: {
    label: 'Bas', prMax: 1.0, scale: 0.85, terrainSeg: 80, shadows: false, shadowSize: 512,
    reflection: false, post: false, beams: 'none', particles: 60, fog: 0.0048
  },
  moyen: {
    label: 'Moyen', prMax: 1.25, scale: 1.0, terrainSeg: 108, shadows: true, shadowSize: 1024,
    reflection: true, post: true, beams: 'lighthouse', particles: 110, fog: 0.0044, bloom: 0.42, accum: 0.7
  },
  haut: {
    label: 'Haut', prMax: 1.75, scale: 1.0, terrainSeg: 140, shadows: true, shadowSize: 2048,
    reflection: true, post: true, beams: 'all', particles: 180, fog: 0.0040, bloom: 0.55, accum: 0.86
  }
};

function detectQuality() {
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (mobile) return (cores >= 8 && mem >= 6) ? 'moyen' : 'bas';
  return cores >= 8 ? 'haut' : 'moyen';
}

let qualityMode = 'auto';
let Q = QUALITIES.bas;

function loadQuality() {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    if (v === 'bas' || v === 'moyen' || v === 'haut' || v === 'auto') qualityMode = v;
  } catch (e) {}
  Q = QUALITIES[qualityMode === 'auto' ? detectQuality() : qualityMode];
}

// ------------------------------------------------------------------ État global
let renderer, scene, camera, canvas;
let M, tex;
let sunLight, hemiLight, skyDome;
let terrainMesh, waterMesh, waterMat, reflectionCam, reflectionRT;
let character, charState;
let particles;
let accum = { read: null, write: null, reset: true };
let rtScene = null, rtBrightA = null, rtBrightB = null;
let reflTexMatrix = new THREE.Matrix4();
let pSize = new THREE.Vector2();

let items = [];        // { id, type, x, z, y, rotY, scale, group, beams: [] }
let itemSeq = 1;
let selectedId = null;
let selectionRing, charShadow;
let mode = 'play';     // 'play' | 'editor'
let beamsAll = [];

const cameraState = {
  yaw: 0, pitch: 0.24, dist: 8.2,
  pos: new THREE.Vector3(0, 8, 110),
  target: new THREE.Vector3(),
  focus: new THREE.Vector3(0, 4, 96)
};

const input = { fwd: 0, right: 0, joy: false, keys: {} };
const raycaster = new THREE.Raycaster();
const clock = new THREE.Clock();
let elapsed = 0;
let arrived = false;
let ui = {};

// ------------------------------------------------------------------ Initialisation
async function boot() {
  loadQuality();
  ui = {
    loading: document.getElementById('loading'), loadingText: document.getElementById('loading-text'),
    canvasWrap: document.getElementById('scene'), hud: document.getElementById('hud'),
    btnMode: document.getElementById('btn-mode'), selQuality: document.getElementById('sel-quality'),
    btnHelp: document.getElementById('btn-help'), help: document.getElementById('help'), btnHelpClose: document.getElementById('help-close'),
    hint: document.getElementById('hint'), joy: document.getElementById('joy'), joyKnob: document.getElementById('joy-knob'),
    editorUI: document.getElementById('editor-ui'), palette: document.getElementById('palette'),
    selPanel: document.getElementById('sel-panel'), selName: document.getElementById('sel-name'),
    sRot: document.getElementById('s-rot'), sHeight: document.getElementById('s-height'), sScale: document.getElementById('s-scale'),
    vRot: document.getElementById('v-rot'), vHeight: document.getElementById('v-height'), vScale: document.getElementById('v-scale'),
    btnDel: document.getElementById('btn-del'), btnDesel: document.getElementById('btn-desel'), btnReset: document.getElementById('btn-reset'),
    edStatus: document.getElementById('ed-status'), toast: document.getElementById('toast'), effects: document.getElementById('effects-list'),
    btnSave: document.getElementById('btn-save'), btnCenter: document.getElementById('btn-center')
  };
  ui.selQuality.value = qualityMode;

  const setLoad = async (t) => { ui.loadingText.textContent = t; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
  await setLoad('Préparation de la scène…');

  canvas = document.createElement('canvas');
  canvas.id = 'game-canvas';
  ui.canvasWrap.appendChild(canvas);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x0b0d14, 1);
  renderer.autoClear = true;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('Le rendu 3D a été interrompu. Recharge la page.'); });

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.2, 900);
  camera.position.copy(cameraState.pos);
  reflectionCam = new THREE.PerspectiveCamera(58, 1, 0.2, 900);

  await setLoad('Génération des textures procédurales…');
  tex = {
    rock: makeRockSet(), bark: makeBarkSet(), stone: makeStoneSet(), roof: makeRoofSet(),
    ground: makeGroundSet(), chromeRough: makeChromeRoughness(), glass: makeGlassSet(),
    waterNormal: makeWaterNormal(), dot: makeSoftDot()
  };
  tex.ground.map.repeat.set(34, 34); tex.ground.normalMap.repeat.set(34, 34);
  M = createMaterials(tex);

  await setLoad('Ciel de fin de journée (HDRI)…');
  setupSky();

  await setLoad('Relief de la carte (bruit procédural)…');
  buildTerrain(Q.terrainSeg);

  await setLoad('Lagune et reflets…');
  buildWater();

  await setLoad('Personnage…');
  character = createCharacter(M);
  scene.add(character);
  charState = {
    pos: new THREE.Vector3(0, 0, 0), yaw: Math.PI, speed: 0, prevSpeed: 0, accel: 0, phase: 0, stepSide: 1,
    vel: new THREE.Vector3(), start: new THREE.Vector3()
  };
  const startPt = pathPoint(10);
  charState.start.set(startPt.x, terrainHeight(startPt.x, startPt.z), startPt.z);
  charState.pos.copy(charState.start);

  // halo d'occlusion (AO de contact) sous le personnage
  {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const gr = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    charShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.9 }));
    charShadow.rotation.x = -Math.PI / 2;
    scene.add(charShadow);
  }

  buildSelectionRing();
  particles = createParticles(180);

  // UI éditeur
  buildPalette();
  bindUI();
  bindPointer();
  bindKeys();
  fillEffectsList();

  await setLoad('Construction de la carte…');
  loadOrCreateMap();

  applyQuality(true);
  window.addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
  onResize();
  selectItem(null);
  setMode('play');

  ui.loading.classList.add('hidden');
  clock.start();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ Ciel, lumière, brume
function setupSky() {
  const env = makeSkyEnvironment(renderer);
  scene.environment = env;

  const domeMat = new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: SUN_DIR.clone() } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 sunDir; varying vec3 vDir;
      ${SKY_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = skyColor(d, sunDir);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 18), domeMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  sunLight = new THREE.DirectionalLight(0xffb06a, 3.6);
  sunLight.castShadow = true;
  sunLight.shadow.camera.left = -46; sunLight.shadow.camera.right = 46;
  sunLight.shadow.camera.top = 46; sunLight.shadow.camera.bottom = -46;
  sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 240;
  sunLight.shadow.bias = -0.0007;
  sunLight.shadow.normalBias = 0.07;
  scene.add(sunLight);
  scene.add(sunLight.target);

  hemiLight = new THREE.HemisphereLight(0x9ab4e6, 0x55402e, 0.72);
  scene.add(hemiLight);

  scene.fog = new THREE.FogExp2(0xc98a63, Q.fog);
}

// ------------------------------------------------------------------ Terrain (bruit procédural + AO/couleurs)
const _c = new THREE.Color();
function buildTerrain(seg) {
  if (terrainMesh) {
    scene.remove(terrainMesh);
    terrainMesh.geometry.dispose();
    terrainMesh.material.dispose();
  }
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const n = seg + 1;
  const H = new Float32Array(n * n);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    H[i] = h;
    pos.setY(i, h);
  }
  geo.computeVertexNormals();
  const colors = new Float32Array(pos.count * 3);
  const cGrassA = new THREE.Color('#4d6b2c'), cGrassB = new THREE.Color('#7d8f3c');
  const cDirt = new THREE.Color('#a07c55'), cSand = new THREE.Color('#cdb282'), cRock = new THREE.Color('#948d82');
  const cMud = new THREE.Color('#3e4a40'), cAutumn = new THREE.Color('#8e7a34');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = H[i];
    const ix = i % n, iz = Math.floor(i / n);
    const hx = (H[Math.min(n * n - 1, i + 1)] - H[Math.max(0, i - 1)]) / (WORLD / seg) * 1.0;
    const hz = (H[Math.min(n * n - 1, i + n)] - H[Math.max(0, i - n)]) / (WORLD / seg) * 1.0;
    const slope = Math.min(1, Math.hypot(ix > 0 && ix < seg ? hx : 0, iz > 0 && iz < seg ? hz : 0));
    const info = pathInfo(x, z);
    const g = smoothstep(0.25, 0.75, (Math.sin(x * 0.05) * Math.cos(z * 0.043) + 1) * 0.5);
    _c.copy(cGrassA).lerp(cGrassB, g);
    // taches dorées d'automne
    const au = smoothstep(0.62, 0.8, Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.09 - 0.4) * 0.5 + 0.5);
    _c.lerp(cAutumn, au * 0.35);
    // chemin de terre
    const p = 1 - smoothstep(1.8, 4.0, info.dist);
    _c.lerp(cDirt, p * 0.92);
    // sable au bord de l'eau
    const sand = 1 - smoothstep(WATER_Y + 0.15, WATER_Y + 1.3, h);
    _c.lerp(cSand, sand * 0.85);
    // fond de la lagune
    const mud = 1 - smoothstep(WATER_Y - 1.6, WATER_Y - 0.1, h);
    _c.lerp(cMud, mud * 0.9);
    // pentes rocheuses
    _c.lerp(cRock, smoothstep(0.55, 0.95, slope) * 0.8);
    colors[i * 3] = _c.r; colors[i * 3 + 1] = _c.g; colors[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv2', geo.attributes.uv.clone());
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: tex.ground.map, normalMap: tex.ground.normalMap,
    roughness: 0.95, metalness: 0.0, normalScale: new THREE.Vector2(0.8, 0.8)
  });
  terrainMesh = new THREE.Mesh(geo, mat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);
}

// ------------------------------------------------------------------ Lagune : eau + réflexion planaire
const WATER_VERT = /* glsl */`
  uniform mat4 textureMatrix;
  varying vec3 vWorld; varying vec4 vRefl;
  void main(){
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vRefl = textureMatrix * wp;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const WATER_FRAG = /* glsl */`
  uniform sampler2D tReflection; uniform sampler2D tNormal;
  uniform float time; uniform float useReflection; uniform vec3 sunDir;
  varying vec3 vWorld; varying vec4 vRefl;
  void main(){
    vec2 wuv = vWorld.xz * 0.045;
    vec3 n1 = texture2D(tNormal, wuv + vec2(time * 0.017, time * 0.012)).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D(tNormal, wuv * 2.4 - vec2(time * 0.029, time * 0.008)).xyz * 2.0 - 1.0;
    vec3 N = normalize(vec3((n1.x * 0.6 + n2.x * 0.45) * 0.36, 1.0, (n1.y * 0.6 + n2.y * 0.45) * 0.36));
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    fres = clamp(0.05 + 0.95 * fres, 0.0, 1.0);
    vec3 refl;
    if (useReflection > 0.5) {
      vec4 rc = vRefl;
      vec2 off = (n1.xy * 0.7 + n2.xy * 0.5) * 0.024 * rc.w;
      vec4 rc2 = rc; rc.xy += off; rc2.xy += off * 0.4;
      refl = 0.5 * (texture2DProj(tReflection, rc).rgb + texture2DProj(tReflection, rc2).rgb);
    } else {
      vec3 sky = mix(vec3(0.95, 0.42, 0.18), vec3(0.08, 0.16, 0.38), pow(clamp(R.y, 0.0, 1.0), 0.5));
      sky += vec3(1.2, 0.62, 0.3) * pow(max(dot(R, sunDir), 0.0), 30.0);
      refl = sky;
    }
    vec3 deep = vec3(0.018, 0.085, 0.095);
    vec3 col = mix(deep, refl * 0.82, fres);
    // reflet spéculaire du soleil
    float spec = pow(max(dot(R, normalize(sunDir)), 0.0), 220.0) * 5.0;
    col += vec3(1.0, 0.72, 0.4) * spec;
    gl_FragColor = vec4(col, 1.0);
  }`;

function buildWater() {
  const geo = new THREE.CircleGeometry(1, 56);
  geo.rotateX(-Math.PI / 2);
  waterMat = new THREE.ShaderMaterial({
    uniforms: {
      tReflection: { value: null }, tNormal: { value: tex.waterNormal }, textureMatrix: { value: reflTexMatrix },
      time: { value: 0 }, useReflection: { value: 0 }, sunDir: { value: SUN_DIR.clone() }
    },
    vertexShader: WATER_VERT, fragmentShader: WATER_FRAG
  });
  waterMesh = new THREE.Mesh(geo, waterMat);
  waterMesh.scale.set(LAGOON.rx * 1.09, 1, LAGOON.rz * 1.09);
  waterMesh.position.set(LAGOON.x, WATER_Y, LAGOON.z);
  scene.add(waterMesh);
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion();
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const clipAboveWater = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y - 0.02);

function renderReflection() {
  if (!Q.reflection || !reflectionRT) return;
  // caméra miroir : symétrique par rapport au plan d'eau
  camera.getWorldPosition(_v1);
  camera.getWorldDirection(_v2);
  reflectionCam.position.set(_v1.x, 2 * WATER_Y - _v1.y, _v1.z);
  reflectionCam.up.set(0, -1, 0);
  _v3.copy(_v2); _v3.y = -_v3.y;
  reflectionCam.lookAt(_v1.x + _v3.x, (2 * WATER_Y - _v1.y) + _v3.y, _v1.z + _v3.z);
  reflectionCam.projectionMatrix.copy(camera.projectionMatrix);
  reflectionCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  reflectionCam.updateMatrixWorld(true);
  reflTexMatrix.copy(BIAS).multiply(reflectionCam.projectionMatrix).multiply(reflectionCam.matrixWorldInverse);

  waterMesh.visible = false;
  const prevShadow = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.clippingPlanes = [clipAboveWater];
  renderer.setRenderTarget(reflectionRT);
  renderer.clear();
  renderer.render(scene, reflectionCam);
  renderer.clippingPlanes = [];
  renderer.shadowMap.autoUpdate = prevShadow;
  waterMesh.visible = true;
  renderer.setRenderTarget(null);
}

// ------------------------------------------------------------------ Éléments de la carte
function makeGroupFor(type) {
  const m = M;
  const g = createItem(type, m);
  // identifiant unique pour la variété (couleur des arbres, ailes des dragons…)
  g.userData.isItem = true;
  return g;
}

function addItem(type, x, z, y = 0, rotY = 0, scale = 1, id = null, silent = false) {
  if (!ITEM_TYPES[type]) return null;
  const g = makeGroupFor(type);
  const entry = { id: id || ('i' + (itemSeq++)), type, x, z, y, rotY, scale, group: g, beams: [] };
  g.userData.entry = entry;
  scene.add(g);
  items.push(entry);
  applyTransform(entry);
  buildBeams(entry);
  if (!silent) { autosave(); }
  return entry;
}

function removeItem(entry) {
  if (!entry) return;
  dropBeams(entry);
  scene.remove(entry.group);
  entry.group.traverse(o => { if (o.isMesh) { /* géométries partagées : on ne les libère pas */ } });
  items = items.filter(e => e !== entry);
  if (selectedId === entry.id) selectItem(null);
  autosave();
}

function applyTransform(entry) {
  const e = entry;
  const gy = terrainHeight(e.x, e.z);
  e.group.position.set(e.x, gy + e.y, e.z);
  e.group.rotation.y = e.rotY;
  e.group.scale.setScalar(e.scale);
  e.group.userData.groundY = gy;
}

function updateSelectionRing() {
  const entry = items.find(e => e.id === selectedId);
  if (!entry || mode !== 'editor') { selectionRing.visible = false; return; }
  selectionRing.visible = true;
  const gy = terrainHeight(entry.x, entry.z);
  const r = (ITEM_TYPES[entry.type].radius + 0.35) * entry.scale;
  selectionRing.position.set(entry.x, gy + entry.y + 0.14, entry.z);
  selectionRing.scale.set(r, r, r);
}

// --- Faisceaux volumétriques (soleil à travers les vitraux + phares) ---
let beamGeo = null;
function getBeamGeo() {
  if (!beamGeo) {
    beamGeo = new THREE.CylinderGeometry(0.55, 1.0, 1, 18, 1, true);
    beamGeo.translate(0, -0.5, 0);
  }
  return beamGeo;
}

function buildBeams(entry) {
  const defs = entry.group.userData.beamDefs;
  if (!defs) return;
  for (const def of defs) {
    if (def.kind === 'sun') {
      const mat = M.beam(def.color, def.intensity);
      const mesh = new THREE.Mesh(getBeamGeo(), mat);
      mesh.scale.set(def.radiusBottom, def.length, def.radiusBottom);
      mesh.frustumCulled = false;
      const pivot = new THREE.Group();
      pivot.add(mesh);
      pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), _v3.copy(SUN_DIR).negate().clone());
      const beam = { kind: 'sun', def, pivot, meshes: [mesh], mats: [mat] };
      scene.add(pivot);
      entry.beams.push(beam);
      beamsAll.push(beam);
    } else if (def.kind === 'lighthouse') {
      const mats = [M.beam(def.color, def.intensity), M.beam(def.color, def.intensity * 0.8)];
      const pivot = new THREE.Group();
      const meshes = [];
      for (let k = 0; k < 2; k++) {
        const mesh = new THREE.Mesh(getBeamGeo(), mats[k]);
        mesh.scale.set(def.radiusBottom, def.length, def.radiusBottom);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(k === 0 ? 1 : -1, -0.045, 0).normalize());
        mesh.frustumCulled = false;
        pivot.add(mesh);
        meshes.push(mesh);
      }
      const beam = { kind: 'lighthouse', def, pivot, meshes, mats, spin: 0 };
      scene.add(pivot);
      entry.beams.push(beam);
      beamsAll.push(beam);
    }
  }
}

function dropBeams(entry) {
  for (const b of entry.beams) {
    scene.remove(b.pivot);
    for (const m of b.mats) m.dispose();
    beamsAll = beamsAll.filter(x => x !== b);
  }
  entry.beams = [];
}

const _travel = new THREE.Vector3();
function updateBeams(dt) {
  // mise à jour liée aux éléments
  for (const entry of items) {
    if (!entry.beams.length) continue;
    entry.group.updateWorldMatrix(true, false);
    for (const b of entry.beams) {
      const def = b.def;
      _v1.set(def.pos[0], def.pos[1], def.pos[2]);
      entry.group.localToWorld(_v1);
      b.pivot.position.copy(_v1);
      if (b.kind === 'lighthouse') {
        b.spin += dt * 0.75;
        b.pivot.rotation.y = entry.rotY + b.spin;
      }
      for (const m of b.mats) m.uniforms.time.value = elapsed;
    }
  }
  const showSun = Q.beams === 'all';
  const showLight = Q.beams !== 'none';
  for (const entry of items) {
    for (const b of entry.beams) {
      const vis = b.kind === 'sun' ? showSun : showLight;
      b.pivot.visible = vis;
    }
  }
}

// ------------------------------------------------------------------ Carte par défaut
function defaultMap() {
  const list = [];
  const rand = mulberry32(20261229);
  const add = (type, x, z, y, rotY, scale) => list.push({ type, x: +x.toFixed(2), z: +z.toFixed(2), y, rotY: +(rotY || 0).toFixed(3), scale });

  // --- Château au nord ---
  add('donjon', CASTLE.x, CASTLE.z, 0, 0, 1.0);
  add('portail', CASTLE.x, -47, 0, 0, 1.0);
  add('mur', CASTLE.x - 6.1, -47, 0, 0, 1.0);
  add('mur', CASTLE.x + 6.1, -47, 0, 0, 1.0);
  add('tour', CASTLE.x - 11.4, -47, 0, 0.3, 1.0);
  add('tour', CASTLE.x + 11.4, -47, 0, -0.2, 1.0);
  add('mur', CASTLE.x - 17.6, -47, 0, 0.35, 1.0);
  add('mur', CASTLE.x + 17.6, -47, 0, -0.35, 1.0);
  add('tour', CASTLE.x - 23.8, -44, 0, 0.1, 0.92);
  add('tour', CASTLE.x + 23.8, -44, 0, 0, 0.92);
  // vitraux autour du château et sur le chemin
  add('vitrail', CASTLE.x - 7.5, -40.5, 0, 0.55, 1.0);
  add('vitrail', CASTLE.x + 7.5, -40.5, 0, -0.55, 1.0);
  add('vitrail', -16.5, -19, 0, 1.05, 1.15);
  add('vitrail', 15.5, 27, 0, -0.9, 1.1);
  add('vitrail', 30.5, 18.5, 0, -1.25, 1.25);

  // --- Phare au bord de la lagune ---
  add('phare', 25.5, 65.5, 0, 0.4, 1.0);
  add('phare', 92, 30, 0, 0, 0.8);

  // --- Dragons ---
  add('dragon', 39, 17, 3.2, -2.4, 1.1);
  add('dragon', 70, 63, 4.0, 0.9, 1.25);
  add('dragon', 13, -41, 2.4, -2.9, 0.95);
  add('dragon', -27, 14, 3.0, 2.2, 1.0);
  add('dragon', 20, 84, 3.6, 0.4, 1.05);

  // --- Statues et lanternes le long du chemin ---
  add('statue', -14, -33, 0, 0.5, 1.0);
  add('statue', 2.5, -33, 0, -0.5, 1.0);
  for (let i = 24; i < 236; i += 26) {
    const p = pathPoint(i);
    // décalage perpendiculaire au chemin
    const p2 = pathPoint(i + 4);
    let dx = p2.x - p.x, dz = p2.z - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const side = ((i / 26) % 2 < 1) ? 1 : -1;
    const lx = p.x + dz * 3.0 * side, lz = p.z - dx * 3.0 * side;
    add('lanterne', lx, lz, 0, rand() * 6.28, 1.0);
  }

  // --- Forêt : arbres, sapins, rochers, buissons ---
  let placed = 0, guard = 0;
  while (placed < 86 && guard < 3000) {
    guard++;
    const a = rand() * Math.PI * 2, r = 8 + Math.sqrt(rand()) * 96;
    const x = Math.cos(a) * r - 2, z = Math.sin(a) * r + 6;
    if (Math.abs(x) > 106 || Math.abs(z) > 108) continue;
    const h = terrainHeight(x, z);
    if (h < WATER_Y + 0.9 || inLagoon(x, z)) continue;
    if (pathInfo(x, z).dist < 4.6) continue;
    if (Math.hypot(x - CASTLE.x, z - CASTLE.z) < 24 || Math.hypot(x - CASTLE.x, z + 47) < 12) continue;
    if (terrainSlope(x, z) > 0.75) continue;
    // densifier la forêt de part et d'autre du chemin
    const forest = pathInfo(x, z).dist < 26 || (x > -70 && x < -10) || z > 70;
    const roll = rand();
    let type;
    if (forest && roll < 0.5) type = roll < 0.27 ? 'arbre' : 'sapin';
    else if (roll < 0.62) type = 'arbre';
    else if (roll < 0.76) type = 'sapin';
    else if (roll < 0.9) type = 'rocher';
    else type = 'buisson';
    const s = 0.8 + rand() * 0.6;
    add(type, x, z, type === 'rocher' ? -0.15 : 0, rand() * Math.PI * 2, s);
    placed++;
  }
  // quelques rochers et buissons près de l'eau et du chemin
  for (let i = 0; i < 26; i++) {
    const p = pathPoint(6 + rand() * 240);
    const ang = rand() * Math.PI * 2, d = 4.2 + rand() * 5;
    const x = p.x + Math.cos(ang) * d, z = p.z + Math.sin(ang) * d;
    if (inLagoon(x, z) || terrainHeight(x, z) < WATER_Y + 0.5) continue;
    add(rand() < 0.5 ? 'buisson' : 'rocher', x, z, 0, rand() * 6.28, 0.65 + rand() * 0.5);
  }
  // rochers dans la lagune
  add('rocher', 58, 44, -0.9, 0.5, 1.8);
  add('rocher', 67, 50, -0.9, 2.1, 1.2);
  add('rocher', 49, 38, -0.9, 1.2, 0.9);
  add('dragon', 58, 44, 1.4, 0.8, 1.35);
  return list;
}

function mapData() {
  return { v: 1, items: items.map(e => ({ id: e.id, type: e.type, x: +e.x.toFixed(3), z: +e.z.toFixed(3), y: +e.y.toFixed(3), rotY: +e.rotY.toFixed(4), scale: +e.scale.toFixed(4) })) };
}

function loadOrCreateMap() {
  let data = null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) data = parsed.items;
    }
  } catch (e) { data = null; }
  if (!data || !data.length) {
    data = defaultMap();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, items: data })); } catch (e) {}
  }
  for (const it of data) {
    if (!it || !ITEM_TYPES[it.type]) continue;
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    addItem(it.type, num(it.x, 0), num(it.z, 0), num(it.y, 0), num(it.rotY, 0), clamp(num(it.scale, 1), 0.3, 4), it.id || null, true);
  }
}

let saveTimer = null;
function autosave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveNow(true); }, 450);
}
function saveNow(quiet) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(mapData()));
    if (ui.edStatus) {
      const d = new Date();
      ui.edStatus.textContent = 'Sauvegardé sur ce téléphone · ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      ui.edStatus.classList.add('flash');
      setTimeout(() => ui.edStatus.classList.remove('flash'), 500);
    }
  } catch (e) {
    toast('Sauvegarde impossible (stockage plein ?)');
  }
}

// ------------------------------------------------------------------ Particules (poussière + feuilles)
const PARTICLE_VERT = /* glsl */`
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  varying float vA; varying vec3 vC;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (340.0 / max(0.5, -mv.z));
    gl_Position = projectionMatrix * mv;
    vA = aAlpha; vC = aColor;
  }`;
const PARTICLE_FRAG = /* glsl */`
  uniform sampler2D tDot;
  varying float vA; varying vec3 vC;
  void main(){
    vec4 t = texture2D(tDot, gl_PointCoord);
    float a = t.a * vA;
    if (a < 0.015) discard;
    gl_FragColor = vec4(vC, a);
  }`;

function createParticles(max) {
  const pos = new Float32Array(max * 3);
  const size = new Float32Array(max);
  const alpha = new Float32Array(max);
  const color = new Float32Array(max * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { tDot: { value: tex.dot } },
    vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
    transparent: true, depthWrite: false, depthTest: true
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  const P = {
    max, points, geo, pos, size, alpha, color,
    data: [], cursor: 0
  };
  for (let i = 0; i < max; i++) {
    P.data.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, x: 0, y: -999, z: 0, type: 0, baseSize: 1, seed: Math.random() * 10 });
    pos[i * 3 + 1] = -999;
  }
  return P;
}

function emitParticle(x, y, z, vx, vy, vz, type, baseSize, life) {
  const P = particles;
  if (!P) return;
  const d = P.data[P.cursor];
  P.cursor = (P.cursor + 1) % P.max;
  d.life = life; d.maxLife = life; d.vx = vx; d.vy = vy; d.vz = vz;
  d.x = x; d.y = y; d.z = z; d.type = type; d.baseSize = baseSize;
}

function updateParticles(dt) {
  const P = particles;
  if (!P) return;
  const active = Math.min(Q.particles, P.max);
  const pos = P.pos, size = P.size, alpha = P.alpha, color = P.color;
  for (let i = 0; i < P.max; i++) {
    const d = P.data[i];
    if (i >= active || d.life <= 0) {
      alpha[i] = 0; pos[i * 3 + 1] = -999;
      continue;
    }
    d.life -= dt;
    const t = 1 - d.life / d.maxLife;
    if (d.type === 0) {
      // poussière : monte doucement, freine
      d.vx *= (1 - 1.6 * dt); d.vz *= (1 - 1.6 * dt);
      d.vy = d.vy * (1 - 1.2 * dt) + 0.32 * dt;
      d.x += d.vx * dt + Math.sin(elapsed * 2.1 + d.seed) * 0.12 * dt;
      d.z += d.vz * dt;
      d.y += d.vy * dt;
      color[i * 3] = 0.88; color[i * 3 + 1] = 0.72; color[i * 3 + 2] = 0.5;
      size[i] = d.baseSize * (0.7 + t * 1.6);
      alpha[i] = Math.pow(1 - t, 1.4) * 0.5;
    } else {
      // feuille : flotte, tourbillonne et retombe
      d.vy -= 0.9 * dt;
      d.vy = Math.max(d.vy, -1.1);
      d.vx *= (1 - 0.7 * dt); d.vz *= (1 - 0.7 * dt);
      d.x += (d.vx + Math.sin(elapsed * 3.4 + d.seed) * 0.9) * dt;
      d.z += (d.vz + Math.cos(elapsed * 2.7 + d.seed * 1.3) * 0.9) * dt;
      d.y += d.vy * dt;
      color[i * 3] = 0.92; color[i * 3 + 1] = 0.42 + Math.sin(d.seed) * 0.08; color[i * 3 + 2] = 0.1;
      size[i] = d.baseSize * (0.8 + Math.abs(Math.sin(elapsed * 5 + d.seed)) * 0.5);
      alpha[i] = Math.min(1, (1 - t) * 2.2) * 0.9;
    }
    pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
  }
  P.geo.attributes.position.needsUpdate = true;
  P.geo.attributes.aSize.needsUpdate = true;
  P.geo.attributes.aAlpha.needsUpdate = true;
  P.geo.attributes.aColor.needsUpdate = true;
}

function emitFootstep(power, dirX, dirZ) {
  if (!particles) return;
  const p = charState.pos;
  const n = Math.round(3 + power * 4);
  for (let i = 0; i < n; i++) {
    const isLeaf = Math.random() < 0.32;
    const a = Math.random() * Math.PI * 2;
    const sp = 0.4 + power * 1.3;
    emitParticle(
      p.x + (Math.random() - 0.5) * 0.5, p.y + 0.12 + Math.random() * 0.15, p.z + (Math.random() - 0.5) * 0.5,
      -dirX * (0.7 + power * 1.6) + Math.cos(a) * sp * 0.6 + charState.vel.x * 0.35,
      0.55 + Math.random() * 0.9 + power * 0.8,
      -dirZ * (0.7 + power * 1.6) + Math.sin(a) * sp * 0.6 + charState.vel.z * 0.35,
      isLeaf ? 1 : 0,
      isLeaf ? 0.22 + Math.random() * 0.14 : 0.34 + Math.random() * 0.38,
      isLeaf ? 1.3 + Math.random() * 1.1 : 0.6 + Math.random() * 0.7
    );
  }
}

// ------------------------------------------------------------------ Post-traitement (flou de mouvement, halo, étalonnage)
const QUAD_VERT = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = /* glsl */`
  uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float k = smoothstep(threshold, threshold + 0.6, l);
    gl_FragColor = vec4(c * k, 1.0);
  }`;
const BLUR_FRAG = /* glsl */`
  uniform sampler2D tDiffuse; uniform vec2 dir; varying vec2 vUv;
  void main(){
    vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227;
    s += (texture2D(tDiffuse, vUv + dir * 1.3846).rgb + texture2D(tDiffuse, vUv - dir * 1.3846).rgb) * 0.316;
    s += (texture2D(tDiffuse, vUv + dir * 3.2308).rgb + texture2D(tDiffuse, vUv - dir * 3.2308).rgb) * 0.070;
    gl_FragColor = vec4(s, 1.0);
  }`;
// Accumulation temporelle : moyenne avec l'image précédente, sauf autour du personnage (net)
const ACCUM_FRAG = /* glsl */`
  uniform sampler2D tCur; uniform sampler2D tPrev;
  uniform vec2 focus; uniform float aspect; uniform float strength; uniform float reset;
  varying vec2 vUv;
  void main(){
    vec3 cur = texture2D(tCur, vUv).rgb;
    vec3 prev = texture2D(tPrev, vUv).rgb;
    vec2 d2 = (vUv - focus) * vec2(aspect, 1.0) * 2.0;
    float dist = length(d2);
    float edge = smoothstep(0.20, 0.70, dist);
    float w = mix(1.0, 1.0 - strength, edge);
    w = mix(w, 1.0, reset);
    gl_FragColor = vec4(mix(prev, cur, w), 1.0);
  }`;
const FINAL_FRAG = /* glsl */`
  uniform sampler2D tColor; uniform sampler2D tBloom;
  uniform float bloomStrength; uniform float time; uniform float exposure;
  varying vec2 vUv;
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main(){
    vec2 uv = vUv;
    vec3 col = texture2D(tColor, uv).rgb;
    vec3 bloom = texture2D(tBloom, uv).rgb;
    col += bloom * bloomStrength;
    col *= exposure;
    col = aces(col);
    // étalonnage cinéma : ombres froides, lumières chaudes
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 shadowTint = vec3(-0.010, 0.004, 0.032);
    col += shadowTint * (1.0 - smoothstep(0.0, 0.42, l));
    vec3 highlightTint = vec3(1.075, 1.005, 0.86);
    col *= mix(vec3(1.0), highlightTint, smoothstep(0.32, 0.92, l));
    // petit contraste en S et saturation
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.28);
    float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l2), col, 1.14);
    // léger halo chaud autour des zones très claires
    col += bloom * bloomStrength * vec3(1.0, 0.78, 0.55) * 0.35;
    // vignette (bords assombris)
    vec2 vc = (uv - 0.5) * vec2(1.0, 0.92);
    float vig = smoothstep(0.78, 0.28, length(vc) * 1.15);
    col *= mix(0.52, 1.0, vig);
    // bruit de film très léger
    float grain = (fract(sin(dot(uv * vec2(1031.0, 997.0) + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.018;
    col += grain;
    col = max(col, vec3(0.0));
    // linéaire -> sRGB
    col = pow(col, vec3(1.0 / 2.2));
    gl_FragColor = vec4(col, 1.0);
  }`;

const post = { scene: null, cam: null, quad: null, mats: null };

function makePassMat(frag, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
}

function ensurePost() {
  if (post.scene) return;
  post.scene = new THREE.Scene();
  post.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  post.mats = {
    bright: makePassMat(BRIGHT_FRAG, { tDiffuse: { value: null }, threshold: { value: 1.15 } }),
    blur: makePassMat(BLUR_FRAG, { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() } }),
    accum: makePassMat(ACCUM_FRAG, {
      tCur: { value: null }, tPrev: { value: null }, focus: { value: new THREE.Vector2(0.5, 0.5) },
      aspect: { value: 1 }, strength: { value: 0.9 }, reset: { value: 1 }
    }),
    final: makePassMat(FINAL_FRAG, {
      tColor: { value: null }, tBloom: { value: null }, bloomStrength: { value: 0.7 }, time: { value: 0 }, exposure: { value: 1.05 }
    })
  };
  post.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post.mats.bright);
  post.quad.frustumCulled = false;
  post.scene.add(post.quad);
}

function runPass(mat, target) {
  post.quad.material = mat;
  renderer.setRenderTarget(target);
  renderer.render(post.scene, post.cam);
}

function makeRT(w, h, depth) {
  return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: !!depth, stencilBuffer: false
  });
}

function resizeTargets() {
  renderer.getDrawingBufferSize(pSize);
  const w = Math.max(2, pSize.x | 0), h = Math.max(2, pSize.y | 0);
  for (const k of ['rtScene', 'rtBrightA', 'rtBrightB']) {
    if (accum[k]) { accum[k].dispose(); accum[k] = null; }
  }
  if (accum.read) { accum.read.dispose(); accum.read = null; accum.write.dispose(); accum.write = null; }
  if (reflectionRT) { reflectionRT.dispose(); reflectionRT = null; }
  if (Q.post) {
    accum.rtScene = makeRT(w, h, true);
    accum.rtBrightA = makeRT(w >> 2, h >> 2, false);
    accum.rtBrightB = makeRT(w >> 2, h >> 2, false);
    accum.read = makeRT(w, h, false);
    accum.write = makeRT(w, h, false);
    accum.reset = true;
  }
  if (Q.reflection) {
    reflectionRT = makeRT(Math.max(2, w >> 1), Math.max(2, h >> 1), true);
  }
  if (waterMat) waterMat.uniforms.tReflection.value = reflectionRT ? reflectionRT.texture : null;
}

function renderPost(dt) {
  const w = Math.max(2, pSize.x | 0), h = Math.max(2, pSize.y | 0);
  // 1. scène → rtScene
  renderer.setRenderTarget(accum.rtScene);
  renderer.clear();
  renderer.render(scene, camera);

  const ms = post.mats;
  // 2. extraction des hautes lumières + flou séparable (halo)
  const bw = w >> 2, bh = h >> 2;
  ms.bright.uniforms.tDiffuse.value = accum.rtScene.texture;
  runPass(ms.bright, accum.rtBrightA);
  ms.blur.uniforms.tDiffuse.value = accum.rtBrightA.texture;
  ms.blur.uniforms.dir.value.set(1.6 / bw, 0);
  runPass(ms.blur, accum.rtBrightB);
  ms.blur.uniforms.tDiffuse.value = accum.rtBrightB.texture;
  ms.blur.uniforms.dir.value.set(0, 1.6 / bh);
  runPass(ms.blur, accum.rtBrightA);
  ms.blur.uniforms.tDiffuse.value = accum.rtBrightA.texture;
  ms.blur.uniforms.dir.value.set(2.6 / bw, 0);
  runPass(ms.blur, accum.rtBrightB);
  ms.blur.uniforms.tDiffuse.value = accum.rtBrightB.texture;
  ms.blur.uniforms.dir.value.set(0, 2.6 / bh);
  runPass(ms.blur, accum.rtBrightA);

  // 3. flou de mouvement par accumulation (personnage net, bords de la carte qui filent)
  _v1.copy(charState.pos); _v1.y += 2.3; _v1.project(camera);
  const fx = clamp(_v1.x * 0.5 + 0.5, -0.2, 1.2), fy = clamp(_v1.y * 0.5 + 0.5, -0.2, 1.2);
  const doReset = (mode === 'editor' || accum.reset) ? 1 : 0;
  const au = ms.accum.uniforms;
  au.tCur.value = accum.rtScene.texture; au.tPrev.value = accum.read.texture;
  au.focus.value.set(fx, fy); au.aspect.value = w / h;
  au.strength.value = Q.accum === undefined ? 0.9 : Q.accum; au.reset.value = doReset;
  runPass(ms.accum, accum.write);
  const tmp = accum.read; accum.read = accum.write; accum.write = tmp;
  accum.reset = false;

  // 4. étalonnage final vers l'écran
  const fu = ms.final.uniforms;
  fu.tColor.value = accum.read.texture; fu.tBloom.value = accum.rtBrightA.texture;
  fu.bloomStrength.value = Q.bloom === undefined ? 0.7 : Q.bloom; fu.time.value = elapsed % 100; fu.exposure.value = 1.05;
  runPass(ms.final, null);
}

// ------------------------------------------------------------------ Qualité (application / changement)
function applyQuality(initial) {
  const q = Q;
  const basePr = Math.min(window.devicePixelRatio || 1, q.prMax) * q.scale;
  renderer.setPixelRatio(basePr);
  renderer.shadowMap.enabled = !!q.shadows;
  renderer.toneMapping = q.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  if (sunLight) {
    sunLight.castShadow = !!q.shadows;
    if (q.shadows) {
      sunLight.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
    }
  }
  if (scene && scene.fog) scene.fog.density = q.fog;
  if (waterMat) waterMat.uniforms.useReflection.value = q.reflection ? 1 : 0;
  if (terrainMesh && terrainMesh.geometry.parameters.widthSegments !== q.terrainSeg) buildTerrain(q.terrainSeg);
  ensurePost();
  accum.reset = true;
  onResize();
  selectItem(selectedId); // met à jour l'anneau
  const eff = document.getElementById('q-current');
  if (eff) eff.textContent = (qualityMode === 'auto' ? 'Auto → ' : '') + q.label;
  if (ui.selQuality) ui.selQuality.value = qualityMode;
}

function onResize() {
  if (!renderer) return;
  const w = ui.canvasWrap.clientWidth || window.innerWidth;
  const h = ui.canvasWrap.clientHeight || window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  reflectionCam.aspect = w / h;
  reflectionCam.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  resizeTargets();
}

// ------------------------------------------------------------------ Anneau de sélection
function buildSelectionRing() {
  const g = new THREE.RingGeometry(0.84, 1.0, 48);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshBasicMaterial({ color: 0xb6ff6b, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
  selectionRing = new THREE.Mesh(g, m);
  selectionRing.visible = false;
  selectionRing.renderOrder = 5;
  scene.add(selectionRing);
}

// ------------------------------------------------------------------ Personnage et caméra
function updateCharacter(dt) {
  const cs = charState;
  // entrées : joystick + clavier
  let fwd = input.fwd, right = input.right;
  const k = input.keys;
  if (k.KeyW || k.ArrowUp) fwd += 1;
  if (k.KeyS || k.ArrowDown) fwd -= 1;
  if (k.KeyD || k.ArrowRight) right += 1;
  if (k.KeyA || k.ArrowLeft) right -= 1;
  const len = Math.hypot(fwd, right);
  if (len > 1) { fwd /= len; right /= len; }
  const moving = mode === 'play' && len > 0.08;

  // direction monde par rapport à la caméra
  const cy = cameraState.yaw;
  const fX = -Math.sin(cy), fZ = -Math.cos(cy);
  const rX = Math.cos(cy), rZ = -Math.sin(cy);
  let dx = fX * fwd + rX * right, dz = fZ * fwd + rZ * right;
  const dl = Math.hypot(dx, dz);
  if (dl > 1) { dx /= dl; dz /= dl; }

  const maxSpeed = 6.4;
  const targetSpeed = moving ? maxSpeed * Math.min(1, len) : 0;
  const accelRate = targetSpeed > cs.speed ? 16 : 22;
  cs.prevSpeed = cs.speed;
  cs.speed += (targetSpeed - cs.speed) * Math.min(1, accelRate * dt);
  if (cs.speed < 0.02 && !moving) cs.speed = 0;

  if (moving) {
    cs.vel.x = dx * cs.speed; cs.vel.z = dz * cs.speed;
    const nx = cs.pos.x + cs.vel.x * dt, nz = cs.pos.z + cs.vel.z * dt;
    const nh = terrainHeight(nx, nz);
    if (nh > WATER_Y + 0.28 && Math.hypot(nx, nz + 4) < 108) {
      cs.pos.x = nx; cs.pos.z = nz;
    } else {
      // glisse le long de l'eau
      const hx = terrainHeight(nx, cs.pos.z), hz = terrainHeight(cs.pos.x, nz);
      if (hx > WATER_Y + 0.28) cs.pos.x = nx;
      if (hz > WATER_Y + 0.28) cs.pos.z = nz;
      cs.vel.multiplyScalar(0.4);
    }
    const targetYaw = Math.atan2(dx, dz);
    let dyaw = targetYaw - cs.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    cs.yaw += dyaw * Math.min(1, 12 * dt);
  } else {
    cs.vel.multiplyScalar(Math.max(0, 1 - 10 * dt));
  }
  cs.pos.y = terrainHeight(cs.pos.x, cs.pos.z);
  cs.accel = Math.abs(cs.speed - cs.prevSpeed) / Math.max(dt, 0.001);

  // animation de marche
  const rig = character.userData.rig;
  const movingNow = cs.speed > 0.25;
  const prevPhase = cs.phase;
  cs.phase += dt * (2.2 + cs.speed * 1.55) * (movingNow ? 1 : 0);
  const sw = Math.sin(cs.phase), sw2 = Math.sin(cs.phase * 2);
  character.userData.legL.rotation.x = movingNow ? sw * 0.72 : 0;
  character.userData.legR.rotation.x = movingNow ? -sw * 0.72 : 0;
  character.userData.armL.rotation.x = movingNow ? -sw * 0.6 : 0;
  character.userData.armR.rotation.x = movingNow ? sw * 0.6 : 0;
  rig.position.y = movingNow ? Math.abs(Math.sin(cs.phase)) * 0.09 : Math.sin(elapsed * 1.6) * 0.02;
  rig.rotation.z = movingNow ? sw * 0.035 : 0;
  character.position.copy(cs.pos);
  character.rotation.y = cs.yaw;

  // particules à chaque pas, plus fort quand le personnage accélère ou freine
  if (movingNow && mode === 'play') {
    const stepIndex = Math.floor(cs.phase / Math.PI);
    const prevStep = Math.floor(prevPhase / Math.PI);
    if (stepIndex !== prevStep) {
      const power = clamp(0.35 + cs.speed / maxSpeed * 0.45 + cs.accel * 0.06, 0.2, 1.6);
      emitFootstep(power, dx, dz);
    }
    if (cs.accel > 9 && Math.random() < 0.5) {
      emitFootstep(clamp(cs.accel * 0.07, 0.3, 1.4), dx, dz);
    }
  }
  // petite poussière quand on s'arrête net
  if (!movingNow && cs.prevSpeed > 2.5 && cs.speed < cs.prevSpeed) {
    emitFootstep(0.5, 0, 0);
  }

  // halo d'occlusion sous le personnage
  charShadow.position.set(cs.pos.x, cs.pos.y + 0.06, cs.pos.z);
  charShadow.material.opacity = 0.85;

  // arrivée au château
  const dCastle = Math.hypot(cs.pos.x - CASTLE.x, cs.pos.z + 47.5);
  if (mode === 'play') {
    ui.hint.textContent = dCastle < 7 ? '🏰 Tu es arrivé au château !' : 'Suis le chemin jusqu\'au château · ' + Math.round(dCastle) + ' m';
    if (dCastle < 7 && !arrived) { arrived = true; toast('🏰 Tu es arrivé au château ! Passe en mode Éditeur pour transformer la carte.'); }
    if (dCastle > 16) arrived = false;
  }
}

function updateAnimatedItems() {
  for (const e of items) {
    if (e.type !== 'dragon') continue;
    const a = e.group.userData.anim;
    if (!a) continue;
    a.phase += 0.016 * 2.0 * (0.6 + (e.scale % 0.4));
    const hover = Math.sin(elapsed * 1.3 + a.phase) * 0.32 + 0.25;
    e.group.position.y = terrainHeight(e.x, e.z) + e.y + hover * e.scale;
    const flap = Math.sin(elapsed * 3.6 + a.phase) * 0.42;
    a.wingL.rotation.z = 0.22 + flap;
    a.wingR.rotation.z = -0.22 - flap;
  }
}

const _camTarget = new THREE.Vector3(), _camDesired = new THREE.Vector3();

function updateCamera(dt) {
  const st = cameraState;
  if (mode === 'play') {
    const cs = charState;
    const cy = st.yaw;
    const rX = Math.cos(cy), rZ = -Math.sin(cy);
    _camTarget.set(cs.pos.x + rX * 0.95, cs.pos.y + 2.35, cs.pos.z + rZ * 0.95);
    const cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
    _camDesired.set(
      _camTarget.x + Math.sin(cy) * cp * st.dist,
      _camTarget.y + sp * st.dist,
      _camTarget.z + Math.cos(cy) * cp * st.dist
    );
    const groundY = terrainHeight(_camDesired.x, _camDesired.z) + 0.9;
    if (_camDesired.y < groundY) _camDesired.y = groundY;
    // suit le personnage avec un léger lissage
    st.pos.lerp(_camDesired, Math.min(1, 9 * dt));
    st.target.lerp(_camTarget, Math.min(1, 12 * dt));
    camera.position.copy(st.pos);
    camera.lookAt(st.target.x - rX * 0.05, st.target.y - 0.15, st.target.z - rZ * 0.05);
    st.focus.copy(cs.pos);
  } else {
    // caméra libre autour du point de focus (élément sélectionné ou dernier point)
    const entry = items.find(e => e.id === selectedId);
    _camTarget.copy(entry ? _v1.set(entry.x, terrainHeight(entry.x, entry.z) + 1.6 * entry.scale, entry.z) : _v1.set(st.focus.x, terrainHeight(st.focus.x, st.focus.z) + 1.6, st.focus.z));
    st.target.lerp(_camTarget, Math.min(1, 8 * dt));
    const cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
    const dist = st.dist * 1.45 + (entry ? ITEM_TYPES[entry.type].radius * entry.scale * 1.6 : 0);
    _camDesired.set(st.target.x + Math.sin(st.yaw) * cp * dist, st.target.y + sp * dist + 1.0, st.target.z + Math.cos(st.yaw) * cp * dist);
    const groundY = terrainHeight(_camDesired.x, _camDesired.z) + 1.0;
    if (_camDesired.y < groundY) _camDesired.y = groundY;
    st.pos.lerp(_camDesired, Math.min(1, 10 * dt));
    camera.position.copy(st.pos);
    st.focus.x = lerp(st.focus.x, st.target.x, Math.min(1, 8 * dt));
    st.focus.z = lerp(st.focus.z, st.target.z, Math.min(1, 8 * dt));
    // décale le point visé vers le bas pour que l'élément choisi reste au-dessus du panneau
    camera.lookAt(st.target.x, st.target.y - st.dist * 0.22, st.target.z);
  }
}

function updateSun() {
  const cs = charState;
  const focus = mode === 'play' ? cs.pos : cameraState.target;
  sunLight.position.set(focus.x + SUN_DIR.x * 120, focus.y + SUN_DIR.y * 120 + 4, focus.z + SUN_DIR.z * 120);
  sunLight.target.position.set(focus.x, focus.y, focus.z);
  sunLight.target.updateMatrixWorld();
  skyDome.position.copy(camera.position);
}

// ------------------------------------------------------------------ Boucle de rendu
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta());
  elapsed += dt;

  updateCharacter(dt);
  updateAnimatedItems();
  updateBeams(dt);
  updateParticles(dt);
  updateSelectionRing();
  updateCamera(dt);
  updateSun();
  if (waterMat) waterMat.uniforms.time.value = elapsed;

  renderReflection();
  if (Q.post) {
    renderPost(dt);
  } else {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }
}

// ------------------------------------------------------------------ Éditeur : sélection, déplacement, ajout, suppression
function itemFromObject(obj) {
  let o = obj;
  while (o) { if (o.userData && o.userData.entry) return o.userData.entry; o = o.parent; }
  return null;
}

function pickItem(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera({ x: nx, y: ny }, camera);
  const groups = items.map(e => e.group);
  const hits = raycaster.intersectObjects(groups, true);
  for (const h of hits) {
    const e = itemFromObject(h.object);
    if (e) return { entry: e, point: h.point };
  }
  return null;
}

function pickGround(clientX, clientY, planeY) {
  const rect = canvas.getBoundingClientRect();
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera({ x: nx, y: ny }, camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
  const pt = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, pt)) return null;
  // raffine avec la vraie hauteur du terrain
  for (let i = 0; i < 2; i++) {
    plane.constant = -terrainHeight(pt.x, pt.z) - 0.15;
    const pt2 = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(plane, pt2)) pt.copy(pt2); else break;
  }
  return pt;
}

function selectItem(id) {
  selectedId = id;
  const entry = items.find(e => e.id === id);
  if (ui.selPanel) {
    if (entry) {
      ui.selPanel.classList.remove('hidden');
      ui.selName.textContent = ITEM_TYPES[entry.type].emoji + ' ' + ITEM_TYPES[entry.type].label;
      syncPanelFromEntry(entry);
    } else {
      ui.selPanel.classList.add('hidden');
    }
  }
  updateSelectionRing();
}

function syncPanelFromEntry(entry) {
  if (!entry) return;
  const rotDeg = Math.round(entry.rotY * 180 / Math.PI);
  ui.sRot.value = rotDeg;
  ui.vRot.textContent = rotDeg + '°';
  ui.sHeight.value = Math.round(entry.y * 10);
  ui.vHeight.textContent = entry.y.toFixed(1) + ' m';
  ui.sScale.value = Math.round(entry.scale * 100);
  ui.vScale.textContent = '×' + entry.scale.toFixed(2);
}

function applyPanelToEntry() {
  const entry = items.find(e => e.id === selectedId);
  if (!entry) return;
  entry.rotY = (+ui.sRot.value) * Math.PI / 180;
  entry.y = (+ui.sHeight.value) / 10;
  entry.scale = clamp((+ui.sScale.value) / 100, 0.3, 4);
  applyTransform(entry);
  ui.vRot.textContent = Math.round(entry.rotY * 180 / Math.PI) + '°';
  ui.vHeight.textContent = entry.y.toFixed(1) + ' m';
  ui.vScale.textContent = '×' + entry.scale.toFixed(2);
  updateSelectionRing();
  autosave();
}

function addNewItem(type) {
  if (mode !== 'editor') setMode('editor');
  // place l'élément devant la caméra, sur le terrain
  const st = cameraState;
  const cy = st.yaw;
  const baseX = st.focus.x - Math.sin(cy) * 7, baseZ = st.focus.z - Math.cos(cy) * 7;
  let x = baseX, z = baseZ;
  if (inLagoon(x, z)) { x = st.focus.x; z = st.focus.z; }
  const entry = addItem(type, clamp(x, -104, 104), clamp(z, -106, 104), 0, 0, 1);
  if (entry) {
    selectItem(entry.id);
    toast(ITEM_TYPES[type].emoji + ' ' + ITEM_TYPES[type].label + ' ajouté. Glisse-le où tu veux.');
    saveNow();
  }
}

function deleteSelected() {
  const entry = items.find(e => e.id === selectedId);
  if (!entry) return;
  removeItem(entry);
  selectedId = null;
  selectItem(null);
  toast('Élément supprimé.');
}

function resetMap() {
  if (!confirm('Remettre la carte de départ ? Ta carte actuelle sera effacée.')) return;
  for (const e of [...items]) { dropBeams(e); scene.remove(e.group); }
  items = [];
  selectedId = null;
  const data = defaultMap();
  for (const it of data) addItem(it.type, it.x, it.z, it.y, it.rotY, it.scale, null, true);
  saveNow();
  selectItem(null);
  character.position.copy(charState.start);
  charState.pos.copy(charState.start);
  cameraState.yaw = 0;
  toast('Carte de départ restaurée.');
}

// ------------------------------------------------------------------ Mode jeu / éditeur
function setMode(m) {
  mode = m;
  document.body.classList.toggle('mode-editor', m === 'editor');
  ui.btnMode.textContent = m === 'editor' ? '🎮 Jouer' : '✏️ Éditeur';
  ui.btnMode.classList.toggle('editing', m === 'editor');
  if (m === 'editor') {
    if (!selectedId) { cameraState.focus.set(charState.pos.x, charState.pos.y, charState.pos.z); }
    ui.hint.textContent = 'Touche un élément pour le choisir, puis glisse-le au doigt.';
  } else {
    selectItem(null);
    ui.joy.classList.remove('hidden');
    cameraState.yaw = charState.yaw + Math.PI; // caméra derrière le personnage
    cameraState.resetAccum = true;
  }
  accum.reset = true;
  resizeUI();
}

function resizeUI() {
  // rien de spécial : la mise en page est en CSS
}

// ------------------------------------------------------------------ Toasts
let toastTimer = null;
function toast(msg) {
  if (!ui.toast) return;
  ui.toast.textContent = msg;
  ui.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2600);
}

// ------------------------------------------------------------------ Palette et panneau éditeur
function buildPalette() {
  ui.palette.innerHTML = '';
  for (const [type, info] of Object.entries(ITEM_TYPES)) {
    const b = document.createElement('button');
    b.className = 'pal-btn';
    b.type = 'button';
    b.innerHTML = '<span class="pal-emoji">' + info.emoji + '</span><span>' + info.label + '</span>';
    b.addEventListener('click', () => addNewItem(type));
    ui.palette.appendChild(b);
  }
}

function fillEffectsList() {
  const list = [
    ['1. Bruit procédural', 'terrain déformé à plusieurs échelles (collines, rochers, bosses)'],
    ['2. Cartes de relief', 'normal maps sur la roche, les troncs, la pierre et les toits'],
    ['3. Rugosité', 'armure chrome lisse, vitraux vernis, pierre et bois mats'],
    ['4. Occlusion ambiante', 'AO précalculée dans les textures, ombres de contact sous le personnage'],
    ['5. Ciel HDRI', 'ciel de fin de journée généré, lumière et reflets par PMREM'],
    ['6. Ombres douces', 'soleil bas, ombres longues filtrées (PCF doux)'],
    ['7. Réflexion planaire', 'la lagune rend la scène une 2e fois, reflet déformé par les vagues'],
    ['8. Translucidité', 'les vitraux s\'illuminent à contre-jour et laissent passer la lumière'],
    ['9. Particules', 'poussière et feuilles à chaque pas, plus fort en accélérant'],
    ['10. Lumière volumétrique', 'faisceaux des phares et rayons du soleil à travers les vitraux'],
    ['11. Flou de mouvement', 'accumulation d\'images : le personnage reste net, les bords filent'],
    ['12. Étalonnage', 'ombres froides, lumières chaudes, halo et vignette']
  ];
  ui.effects.innerHTML = list.map(([a, b]) => '<li><b>' + a + '</b><span>' + b + '</span></li>').join('');
}

function bindUI() {
  ui.btnMode.addEventListener('click', () => setMode(mode === 'play' ? 'editor' : 'play'));
  ui.selQuality.addEventListener('change', () => {
    qualityMode = ui.selQuality.value;
    try { localStorage.setItem(QUALITY_KEY, qualityMode); } catch (e) {}
    Q = QUALITIES[qualityMode === 'auto' ? detectQuality() : qualityMode];
    applyQuality(false);
    toast('Qualité : ' + (qualityMode === 'auto' ? 'Auto → ' : '') + Q.label);
  });
  ui.btnHelp.addEventListener('click', () => ui.help.classList.toggle('hidden'));
  ui.btnHelpClose.addEventListener('click', () => ui.help.classList.add('hidden'));
  ui.help.addEventListener('click', (e) => { if (e.target === ui.help) ui.help.classList.add('hidden'); });
  ui.btnDel.addEventListener('click', deleteSelected);
  ui.btnDesel.addEventListener('click', () => selectItem(null));
  ui.btnReset.addEventListener('click', resetMap);
  ui.btnSave.addEventListener('click', () => { saveNow(); toast('Carte sauvegardée sur ce téléphone.'); });
  ui.btnCenter.addEventListener('click', () => {
    const entry = items.find(e => e.id === selectedId);
    if (entry) {
      cameraState.focus.set(entry.x, terrainHeight(entry.x, entry.z), entry.z);
      cameraState.dist = clamp(ITEM_TYPES[entry.type].radius * entry.scale * 0.9 + 4.2, 5, 16) / 1.45;
    }
  });
  for (const s of [ui.sRot, ui.sHeight, ui.sScale]) s.addEventListener('input', applyPanelToEntry);

  // Joystick tactile
  let joyId = null;
  const rectOf = () => ui.joy.getBoundingClientRect();
  const moveJoy = (e) => {
    const r = rectOf();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const max = r.width * 0.36;
    const d = Math.hypot(dx, dy);
    if (d > max) { dx = dx / d * max; dy = dy / d * max; }
    ui.joyKnob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    input.right = dx / max; input.fwd = -dy / max;
    input.joy = true;
  };
  ui.joy.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    joyId = e.pointerId;
    try { ui.joy.setPointerCapture(e.pointerId); } catch (err) {}
    moveJoy(e);
  });
  ui.joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) { e.preventDefault(); moveJoy(e); } });
  const endJoy = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; input.fwd = 0; input.right = 0; input.joy = false;
    ui.joyKnob.style.transform = 'translate(0px,0px)';
  };
  ui.joy.addEventListener('pointerup', endJoy);
  ui.joy.addEventListener('pointercancel', endJoy);
  ui.joy.addEventListener('lostpointercapture', endJoy);
  ui.palette.addEventListener('pointerdown', (e) => e.stopPropagation());
  for (const id of ['hud', 'editor-ui', 'help']) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
}

function bindKeys() {
  window.addEventListener('keydown', (e) => {
    input.keys[e.code] = true;
    if (e.code === 'KeyE' && !e.repeat) setMode(mode === 'play' ? 'editor' : 'play');
    if (e.code === 'Escape') selectItem(null);
    if ((e.code === 'Delete' || e.code === 'Backspace') && mode === 'editor' && selectedId) deleteSelected();
  });
  window.addEventListener('keyup', (e) => { input.keys[e.code] = false; });
}

// ------------------------------------------------------------------ Pointeurs : caméra, sélection et glisser au doigt
function bindPointer() {
  const pointers = new Map();
  let drag = null;         // { kind: 'orbit' | 'item', ... }
  let pinchDist = 0;

  const pos = (e) => ({ x: e.clientX, y: e.clientY });

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    if (pointers.size === 1) {
      if (mode === 'editor') {
        const hit = pickItem(e.clientX, e.clientY);
        if (hit) {
          drag = { kind: 'item', id: hit.entry.id, sx: e.clientX, sy: e.clientY, moved: false, offsetX: 0, offsetZ: 0, pid: e.pointerId };
        } else {
          drag = { kind: 'orbit', sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, pid: e.pointerId, moved: false };
        }
      } else {
        drag = { kind: 'orbit', sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, pid: e.pointerId, moved: false };
      }
    } else if (pointers.size === 2) {
      // pincement : zoom caméra
      const pts = [...pointers.values()];
      pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      drag = { kind: 'pinch', moved: true };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pos(e));
    if (!drag) return;
    if (drag.kind === 'pinch' && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchDist > 0) {
        const k = pinchDist / Math.max(d, 1);
        cameraState.dist = clamp(cameraState.dist * k, 4, 22);
        pinchDist = d;
      }
      return;
    }
    if (drag.pid !== e.pointerId) return;
    const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
    if (drag.kind === 'orbit') {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
      if (drag.moved) {
        cameraState.yaw -= dx * 0.0055;
        cameraState.pitch = clamp(cameraState.pitch + dy * 0.004, 0.04, 0.95);
        drag.lx = e.clientX; drag.ly = e.clientY;
      }
    } else if (drag.kind === 'item') {
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 7) {
        drag.moved = true;
        const entry = items.find(it => it.id === drag.id);
        if (entry) {
          selectItem(entry.id);
          const g = pickGround(e.clientX, e.clientY, terrainHeight(entry.x, entry.z));
          if (g) { drag.offsetX = entry.x - g.x; drag.offsetZ = entry.z - g.z; }
        }
      }
      if (drag.moved) {
        const entry = items.find(it => it.id === drag.id);
        if (entry) {
          const g = pickGround(e.clientX, e.clientY, terrainHeight(entry.x, entry.z));
          if (g) {
            let nx = clamp(g.x + drag.offsetX, -104, 104), nz = clamp(g.z + drag.offsetZ, -106, 104);
            entry.x = nx; entry.z = nz;
            applyTransform(entry);
            updateSelectionRing();
            cameraState.focus.set(nx, terrainHeight(nx, nz), nz);
          }
        }
      }
    }
  });

  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (drag && drag.kind === 'item' && drag.pid === e.pointerId) {
      if (!drag.moved) {
        // simple toucher : sélection
        selectItem(drag.id);
        const entry = items.find(it => it.id === drag.id);
        if (entry) cameraState.focus.set(entry.x, terrainHeight(entry.x, entry.z), entry.z);
      } else {
        autosave();
      }
      drag = null;
    } else if (drag && drag.kind === 'orbit' && drag.pid === e.pointerId) {
      if (!drag.moved && mode === 'editor' && e.type !== 'mousemove') {
        // toucher le sol = désélectionner
        selectItem(null);
      }
      if (drag.moved && mode === 'play') accum.reset = true;
      drag = null;
    }
    if (pointers.size === 0) drag = null;
    else if (pointers.size === 1) {
      const p = [...pointers.entries()][0];
      drag = { kind: 'orbit', sx: p[1].x, sy: p[1].y, lx: p[1].x, ly: p[1].y, pid: p[0], moved: true };
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // molette pour le zoom (bureau)
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cameraState.dist = clamp(cameraState.dist + Math.sign(e.deltaY) * 0.8, 4, 22);
  }, { passive: false });
}

// ------------------------------------------------------------------ Démarrage
boot().catch(err => {
  console.error(err);
  const t = document.getElementById('loading-text');
  if (t) t.textContent = 'Erreur au démarrage : ' + (err && err.message ? err.message : err);
});

// Accès de contrôle pour les tests (utile aussi pour diagnostiquer)
window.__dde = {
  get items() { return items; },
  get mode() { return mode; },
  get quality() { return qualityMode === 'auto' ? 'auto:' + Q.label : Q.label; },
  setMode, addItem, removeItem, selectItem, saveNow, resetMap, terrainHeight, cameraState,
  get charState() { return charState; },
  get scene() { return scene; }, get renderer() { return renderer; }, get camera() { return camera; }
};
