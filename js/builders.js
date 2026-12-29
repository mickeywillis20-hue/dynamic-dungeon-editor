// Catalogue des éléments de la carte : chaque type est construit en géométries simples,
// avec des matériaux PBR (normales, rugosité, AO) et des shaders pour le verre et les faisceaux.
import * as THREE from 'three';
import { SUN_DIR } from './textures.js';
import { valueNoise, mulberry32 } from './noise.js';

export const ITEM_TYPES = {
  arbre:    { label: 'Arbre',    emoji: '🌳', radius: 1.9,  hover: 0.0 },
  sapin:    { label: 'Sapin',    emoji: '🌲', radius: 1.7,  hover: 0.0 },
  rocher:   { label: 'Rocher',   emoji: '🪨', radius: 1.7,  hover: 0.0 },
  buisson:  { label: 'Buisson',  emoji: '🌿', radius: 0.9,  hover: 0.0 },
  mur:      { label: 'Mur',      emoji: '🧱', radius: 3.4,  hover: 0.0 },
  tour:     { label: 'Tour',     emoji: '🗼', radius: 2.9,  hover: 0.0 },
  donjon:   { label: 'Donjon',   emoji: '🏰', radius: 7.0,  hover: 0.0 },
  portail:  { label: 'Portail',  emoji: '🚪', radius: 3.8,  hover: 0.0 },
  vitrail:  { label: 'Vitrail',  emoji: '🪟', radius: 2.6,  hover: 0.0 },
  phare:    { label: 'Phare',    emoji: '🗼', radius: 2.4,  hover: 0.0 },
  dragon:   { label: 'Dragon',   emoji: '🐉', radius: 2.8,  hover: 0.0 },
  lanterne: { label: 'Lanterne', emoji: '🏮', radius: 0.8,  hover: 0.0 },
  statue:   { label: 'Statue',   emoji: '🗿', radius: 1.2,  hover: 0.0 },
};

export const GLASS_SHADER = {
  vertex: /* glsl */`
    varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
    void main(){
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  frag: /* glsl */`
    uniform sampler2D tMap; uniform sampler2D tRough; uniform vec3 sunDir;
    varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
    void main(){
      vec4 c = texture2D(tMap, vUv);
      float r = texture2D(tRough, vUv).g;
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 L = normalize(sunDir);
      float back = abs(dot(N, L));
      // translucidité : le soleil traverse le vitrail quand il est à contre-jour
      float through = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 1.6);
      float glow = 0.24 + back * (0.5 + 1.9 * through);
      vec3 col = pow(c.rgb, vec3(2.2)) * glow * 1.45;
      // reflet vernis (peinture lisse)
      vec3 R = reflect(-V, N);
      float spec = pow(max(dot(R, L), 0.0), mix(140.0, 10.0, r)) * (1.0 - r) * 3.0;
      col += vec3(1.0, 0.82, 0.55) * spec;
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      col += vec3(0.35, 0.48, 0.75) * fres * 0.7;
      gl_FragColor = vec4(col, 1.0);
    }`
};

export const BEAM_SHADER = {
  vertex: /* glsl */`
    varying vec3 vWorld; varying vec3 vN; varying float vAlong;
    void main(){
      vAlong = clamp(-position.y, 0.0, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  frag: /* glsl */`
    uniform vec3 color; uniform float intensity; uniform float time;
    varying vec3 vWorld; varying vec3 vN; varying float vAlong;
    void main(){
      vec3 V = normalize(cameraPosition - vWorld);
      float body = pow(abs(dot(normalize(vN), V)), 1.35);
      float fall = smoothstep(0.0, 0.06, vAlong) * (1.0 - smoothstep(0.5, 1.0, vAlong)) * (1.0 - vAlong * 0.55);
      float n = 0.68 + 0.32 * sin(vWorld.y * 2.6 + time * 0.5 + sin(vWorld.x * 1.3 + time * 0.23) * 2.0)
                     * sin(vWorld.z * 2.1 - time * 0.37);
      float a = body * fall * n * intensity;
      gl_FragColor = vec4(color * a, a);
    }`
};

export function createMaterials(tex) {
  const std = (o) => new THREE.MeshStandardMaterial(o);

  const M = {};
  M.rock = std({
    map: tex.rock.map, normalMap: tex.rock.normalMap, roughnessMap: tex.rock.roughnessMap, aoMap: tex.rock.aoMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.6, 1.6)
  });
  M.bark = std({
    map: tex.bark.map, normalMap: tex.bark.normalMap, roughnessMap: tex.bark.roughnessMap, aoMap: tex.bark.aoMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.5, 1.5)
  });
  M.stone = std({
    map: tex.stone.map, normalMap: tex.stone.normalMap, roughnessMap: tex.stone.roughnessMap, aoMap: tex.stone.aoMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.35, 1.35)
  });
  M.stoneDark = std({
    color: 0x6f6a66, map: tex.stone.map, normalMap: tex.stone.normalMap, roughness: 0.92, metalness: 0.0,
    normalScale: new THREE.Vector2(1.2, 1.2)
  });
  M.roof = std({
    map: tex.roof.map, normalMap: tex.roof.normalMap, roughnessMap: tex.roof.roughnessMap, aoMap: tex.roof.aoMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.5, 1.5)
  });
  M.wood = std({ color: 0x5a3a22, roughness: 0.88, metalness: 0.0, normalMap: tex.bark.normalMap, normalScale: new THREE.Vector2(0.8, 0.8) });
  M.leaves = std({ color: 0x2f6b2a, roughness: 0.92, metalness: 0.0, flatShading: true });
  M.leavesGold = std({ color: 0xb5651d, roughness: 0.9, metalness: 0.0, flatShading: true });
  M.leavesDeep = std({ color: 0x1f4d2a, roughness: 0.93, metalness: 0.0, flatShading: true });
  // armure chrome presque lisse (rugosité ~0.1 via carte)
  M.chrome = std({
    color: 0xd8dee8, metalness: 1.0, roughness: 1.0, roughnessMap: tex.chromeRough, envMapIntensity: 1.15
  });
  M.steel = std({ color: 0x8a939d, metalness: 1.0, roughness: 0.42, envMapIntensity: 0.9 });
  M.gold = std({ color: 0xffc24d, metalness: 1.0, roughness: 0.28, envMapIntensity: 1.5 });
  M.cloth = std({ color: 0x7c1622, roughness: 0.88, metalness: 0.0 });
  M.skin = std({ color: 0xd9a47a, roughness: 0.72, metalness: 0.0 });
  M.darkMetal = std({ color: 0x2b2d33, metalness: 0.75, roughness: 0.5 });
  M.lampGlow = std({ color: 0xffdc9a, emissive: 0xffa63a, emissiveIntensity: 1.5, roughness: 0.4 });
  M.dragon = std({
    color: 0x8f1d2c, roughness: 0.55, metalness: 0.15, normalMap: tex.rock.normalMap, normalScale: new THREE.Vector2(1.1, 1.1)
  });
  M.dragonGreen = std({
    color: 0x1f5a48, roughness: 0.5, metalness: 0.2, normalMap: tex.rock.normalMap, normalScale: new THREE.Vector2(1.1, 1.1)
  });
  M.dragonBelly = std({ color: 0xd8a24a, roughness: 0.6, metalness: 0.1 });
  M.eye = std({ color: 0xffe066, emissive: 0xffc400, emissiveIntensity: 4.0, roughness: 0.2 });
  M.white = std({ color: 0xe8e2d6, roughness: 0.8, metalness: 0.0 });
  M.red = std({ color: 0xb02a2a, roughness: 0.75, metalness: 0.0 });
  M.glass = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: tex.glass.map }, tRough: { value: tex.glass.roughnessMap }, sunDir: { value: SUN_DIR } },
    vertexShader: GLASS_SHADER.vertex, fragmentShader: GLASS_SHADER.frag, side: THREE.DoubleSide
  });
  M.beam = (color, intensity) => new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Vector3(color[0], color[1], color[2]) }, intensity: { value: intensity }, time: { value: 0 } },
    vertexShader: BEAM_SHADER.vertex, fragmentShader: BEAM_SHADER.frag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  });
  return M;
}

const GEO = {};
function geo(key, make) { return GEO[key] || (GEO[key] = make()); }

function add(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Rocher déformé par du bruit
function rockGeometry(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1.35, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.72 + 0.5 * valueNoise(x * 1.6 + seed, z * 1.6 + y * 0.9 - seed) + 0.16 * valueNoise(x * 4.1 - seed, y * 4.1 + z * 2.3);
    p.setXYZ(i, x * n, y * n * 0.82, z * n);
  }
  g.computeVertexNormals();
  g.setAttribute('uv2', g.attributes.uv.clone());
  return g;
}

function addBeamDefs(group, defs) { group.userData.beamDefs = defs; }
