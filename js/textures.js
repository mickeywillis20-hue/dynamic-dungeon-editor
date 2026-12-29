// Textures 100 % procédurales (canvas) : albedo, normal maps, rugosité, occlusion (AO),
// vitraux peints, armure chrome et ciel HDRI synthétique.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, hash2 } from './noise.js';

// --- bruit périodique (pour des textures qui se répètent sans couture) ---
function wrap(i, p) { return ((i % p) + p) % p; }
function pvalue(x, y, per) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(wrap(xi, per), wrap(yi, per));
  const b = hash2(wrap(xi + 1, per), wrap(yi, per));
  const c = hash2(wrap(xi, per), wrap(yi + 1, per));
  const d = hash2(wrap(xi + 1, per), wrap(yi + 1, per));
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function pfbm(x, y, per, oct = 4, gain = 0.5) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * pvalue(x * f + i * 3.7, y * f + i * 5.1, Math.max(1, per * f));
    norm += amp; amp *= gain; f *= 2;
  }
  return sum / norm;
}

function canvasOf(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function toTex(canvas, srgb, repeat) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Construit une carte de normales à partir d'une fonction de hauteur périodique
function normalCanvas(size, heightFn, strength) {
  const c = canvasOf(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = heightFn(x, y);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hl = H[y * size + wrap(x - 1, size)], hr = H[y * size + wrap(x + 1, size)];
      const hu = H[wrap(y - 1, size) * size + x], hd = H[wrap(y + 1, size) * size + x];
      let nx = (hl - hr) * strength, ny = (hd - hu) * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function paintCanvas(size, fn, srgb) {
  const c = canvasOf(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const col = fn(x, y, size); // [r,g,b, a?] dans [0,1]
      const i = (y * size + x) * 4;
      d[i] = clamp(col[0], 0, 1) * 255; d[i + 1] = clamp(col[1], 0, 1) * 255;
      d[i + 2] = clamp(col[2], 0, 1) * 255; d[i + 3] = col[3] === undefined ? 255 : clamp(col[3], 0, 1) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTex(c, srgb, true);
}

// ---------------- ROCHE (relief + rugosité + AO) ----------------
export function makeRockSet() {
  const S = 256;
  const H = (x, y) => {
    const u = x / S * 5, v = y / S * 5;
    return 0.62 * pfbm(u, v, 5, 4) + 0.38 * Math.pow(1 - Math.abs(pfbm(u * 2 + 9, v * 2, 10, 3) * 2 - 1), 1.5);
  };
  const map = paintCanvas(S, (x, y) => {
    const h = H(x, y);
    const grain = pfbm(x / S * 24, y / S * 24, 24, 2);
    const lichen = smoothstep(0.58, 0.78, pfbm(x / S * 6 + 4, y / S * 6 + 2, 6, 3));
    const g = 0.40 + h * 0.34 + grain * 0.12;
    return [g * (1.0 - lichen * 0.22) + lichen * 0.06, g * 1.0 + lichen * 0.05, g * (0.95 - lichen * 0.25)];
  }, true);
  const normalMap = toTex(normalCanvas(S, H, 5.5), false, true);
  const roughnessMap = paintCanvas(S, (x, y) => {
    const r = 0.82 + (pfbm(x / S * 9 + 3, y / S * 9, 9, 2) - 0.5) * 0.22;
    return [r, r, r];
  }, false);
  const aoMap = paintCanvas(S, (x, y) => {
    const a = 0.5 + 0.5 * smoothstep(0.28, 0.72, H(x, y));
    return [a, a, a];
  }, false);
  return { map, normalMap, roughnessMap, aoMap };
}

// ---------------- ÉCORCE / TRONC ----------------
export function makeBarkSet() {
  const S = 256;
  const H = (x, y) => {
    const u = x / S * 7, v = y / S * 3;
    const ridge = Math.pow(1 - Math.abs(pfbm(u, v, 7, 3) * 2 - 1), 2.2);
    return ridge * 0.75 + pfbm(u * 3 + 5, v * 6 + 1, 21, 2) * 0.25;
  };
  const map = paintCanvas(S, (x, y) => {
    const h = H(x, y);
    const crack = smoothstep(0.18, 0.42, h);
    const warm = pfbm(x / S * 4 + 2, y / S * 2, 4, 2);
    return [lerp(0.16, 0.44 + warm * 0.12, crack), lerp(0.11, 0.31 + warm * 0.08, crack), lerp(0.08, 0.19 + warm * 0.04, crack)];
  }, true);
  const normalMap = toTex(normalCanvas(S, H, 7.5), false, true);
  const roughnessMap = paintCanvas(S, (x, y) => {
    const r = 0.86 + (H(x, y) - 0.5) * 0.14;
    return [r, r, r];
  }, false);
  const aoMap = paintCanvas(S, (x, y) => {
    const a = 0.45 + 0.55 * smoothstep(0.15, 0.55, H(x, y));
    return [a, a, a];
  }, false);
  return { map, normalMap, roughnessMap, aoMap };
}

// ---------------- PIERRE (murs du château) ----------------
export function makeStoneSet() {
  const S = 256;
  const rows = 8, cols = 4;
  const blockInfo = (x, y) => {
    const row = Math.floor(y / S * rows);
    const off = (row % 2) * 0.5;
    const bx = x / S * cols + off;
    const col = Math.floor(bx);
    const fx = bx - col, fy = (y / S * rows) - row;
    const mortar = Math.min(Math.min(fx, 1 - fx) * cols, Math.min(fy, 1 - fy) * rows);
    const edge = smoothstep(0.03, 0.11, mortar);
    const id = hash2(col * 7 + 1, row * 13 + 3);
    return { edge, id };
  };
  const H = (x, y) => {
    const { edge, id } = blockInfo(x, y);
    const chisel = pfbm(x / S * 16, y / S * 16, 16, 3);
    return edge * (0.55 + chisel * 0.35 + id * 0.1);
  };
  const map = paintCanvas(S, (x, y) => {
    const { edge, id } = blockInfo(x, y);
    const chisel = pfbm(x / S * 14 + 3, y / S * 14, 14, 3);
    const v = (0.36 + id * 0.16 + chisel * 0.16) * (0.55 + 0.45 * edge);
    return [v * 1.02, v, v * 0.94];
  }, true);
  const normalMap = toTex(normalCanvas(S, H, 4.2), false, true);
  const roughnessMap = paintCanvas(S, (x, y) => {
    const r = 0.88 + (pfbm(x / S * 10, y / S * 10, 10, 2) - 0.5) * 0.14;
    return [r, r, r];
  }, false);
  const aoMap = paintCanvas(S, (x, y) => {
    const { edge } = blockInfo(x, y);
    const a = 0.5 + 0.5 * edge;
    return [a, a, a];
  }, false);
  return { map, normalMap, roughnessMap, aoMap };
}

// ---------------- TOITURES (tuiles) ----------------
export function makeRoofSet() {
  const S = 256;
  const rows = 10, cols = 8;
  const tile = (x, y) => {
    const ry = y / S * rows, row = Math.floor(ry);
    const off = (row % 2) * 0.5;
    const cx = x / S * cols + off, col = Math.floor(cx);
    const fx = cx - col, fy = ry - row;
    const id = hash2(col + row * 31, row * 17 + 5);
    const round = Math.sqrt(Math.max(0, 1 - Math.pow(fx * 2 - 1, 2)) * 0.6 + 0.4) * (0.55 + 0.45 * smoothstep(0.0, 0.5, fy));
    return { round, id, fy };
  };
  const H = (x, y) => tile(x, y).round;
  const map = paintCanvas(S, (x, y) => {
    const { round, id } = tile(x, y);
    const base = 0.62 + id * 0.3;
    return [clamp((0.52 * base + 0.18) * round, 0, 1), clamp((0.22 * base + 0.07) * round, 0, 1), clamp((0.12 * base + 0.04) * round, 0, 1)];
  }, true);
  const normalMap = toTex(normalCanvas(S, H, 6.0), false, true);
  const roughnessMap = paintCanvas(S, (x, y) => {
    const r = 0.72 + (tile(x, y).id - 0.5) * 0.2;
    return [r, r, r];
  }, false);
  const aoMap = paintCanvas(S, (x, y) => {
    const a = 0.45 + 0.55 * smoothstep(0.05, 0.55, tile(x, y).fy);
    return [a, a, a];
  }, false);
  return { map, normalMap, roughnessMap, aoMap };
}

// ---------------- SOL (détail herbe / terre) ----------------
export function makeGroundSet() {
  const S = 256;
  const H = (x, y) => 0.6 * pfbm(x / S * 20, y / S * 20, 20, 3) + 0.4 * pfbm(x / S * 6, y / S * 6, 6, 3);
  const map = paintCanvas(S, (x, y) => {
    const a = pfbm(x / S * 18 + 2, y / S * 18, 18, 3);
    const b = pfbm(x / S * 5 + 9, y / S * 5, 5, 3);
    const v = 0.66 + a * 0.26 + (b - 0.5) * 0.14;
    return [v * 0.98, v, v * 0.9];
  }, true);
  const normalMap = toTex(normalCanvas(S, H, 3.4), false, true);
  return { map, normalMap };
}

// ---------------- ARMURE CHROME (rugosité presque lisse + micro-rayures) ----------------
export function makeChromeRoughness() {
  const S = 128;
  const c = canvasOf(S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let r = 0.10 + pfbm(x / S * 6, y / S * 6, 6, 2) * 0.06;
    const i = (y * S + x) * 4;
    const v = clamp(r, 0, 1) * 255;
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // micro-rayures
  ctx.strokeStyle = 'rgba(190,190,190,0.35)';
  for (let i = 0; i < 26; i++) {
    const y = hash2(i, 3) * S, x = hash2(i, 7) * S, l = 12 + hash2(i, 11) * 38;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y + (hash2(i, 13) - 0.5) * 6); ctx.stroke();
  }
  return toTex(c, false, true);
}

// ---------------- VITRAUX PEINTS (verre verni) ----------------
export function makeGlassSet() {
  const S = 512;
  const c = canvasOf(S);
  const ctx = c.getContext('2d');
  const rcanvas = canvasOf(S);
  const rctx = rcanvas.getContext('2d');

  // fond
  ctx.fillStyle = '#120a08'; ctx.fillRect(0, 0, S, S);
  rctx.fillStyle = 'rgb(20,20,20)'; rctx.fillRect(0, 0, S, S);

  const palette = ['#d7263d', '#f4b41a', '#1b6ca8', '#2a9d8f', '#7b2cbf', '#e76f51', '#3a86ff', '#ffd166'];
  const cell = 64;
  for (let gy = 0; gy < S / cell; gy++) {
    for (let gx = 0; gx < S / cell; gx++) {
      const id = hash2(gx * 3 + 11, gy * 5 + 7);
      const col = palette[Math.floor(id * palette.length) % palette.length];
      // losange peint
      const cx = gx * cell + cell / 2, cy = gy * cell + cell / 2;
      const grad = ctx.createRadialGradient(cx - 8, cy - 8, 4, cx, cy, cell * 0.62);
      grad.addColorStop(0, '#f6ddb8');
      grad.addColorStop(0.24, col);
      grad.addColorStop(1, '#1d0a0e');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx, gy * cell + 7); ctx.lineTo((gx + 1) * cell - 7, cy);
      ctx.lineTo(cx, (gy + 1) * cell - 7); ctx.lineTo(gx * cell + 7, cy); ctx.closePath();
      ctx.fill();
      // reflet de peinture vernie
      ctx.globalAlpha = 0.24; ctx.fillStyle = '#fff6e0';
      ctx.beginPath(); ctx.ellipse(cx - 10, cy - 12, 10, 5, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;

      // rugosité : le verre est lisse (0.1), le plomb des joints est mat (0.6)
      const rv = Math.round((0.06 + hash2(gx, gy) * 0.12) * 255);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(gx * cell, gy * cell, cell, cell);
    }
  }
  // rosace centrale
  const cx = S / 2, cy = S / 2;
  for (let ring = 0; ring < 3; ring++) {
    const rad = 190 - ring * 56;
    const n = 12 - ring * 2;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + ring * 0.2, a1 = ((i + 0.86) / n) * Math.PI * 2 + ring * 0.2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad, a0, a1); ctx.closePath();
      ctx.fillStyle = palette[(i + ring * 3) % palette.length];
      ctx.fill();
    }
  }
  ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(cx - 7, cy - 7, 13, 0, Math.PI * 2); ctx.fill();

  // plomb : joints entre losanges et cercles de la rosace
  ctx.strokeStyle = '#1b1512'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  for (let gy = 0; gy <= S / cell; gy++) {
    for (let gx = 0; gx <= S / cell; gx++) {
      const cx2 = gx * cell, cy2 = gy * cell + cell / 2;
      ctx.beginPath(); ctx.moveTo(cx2, cy2 - cell / 2); ctx.lineTo(cx2, cy2 + cell / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx2 - cell / 2, cy2); ctx.lineTo(cx2 + cell / 2, cy2); ctx.stroke();
    }
  }
  for (let ring = 0; ring < 3; ring++) {
    ctx.beginPath(); ctx.arc(cx, cy, 190 - ring * 56, 0, Math.PI * 2); ctx.stroke();
  }
  // cadres sombres qui raidissent la rugosité au plomb
  rctx.strokeStyle = 'rgb(170,170,170)'; rctx.lineWidth = 6;
  for (let i = 0; i <= S; i += cell) {
    rctx.beginPath(); rctx.moveTo(i, 0); rctx.lineTo(i, S); rctx.stroke();
    rctx.beginPath(); rctx.moveTo(0, i); rctx.lineTo(S, i); rctx.stroke();
  }
  return { map: toTex(c, true, false), roughnessMap: toTex(rcanvas, false, false) };
}

// ---------------- NORMALES DE L'EAU (vagues) ----------------
export function makeWaterNormal() {
  const S = 256;
  const H = (x, y) => {
    const u = x / S * 2 * Math.PI, v = y / S * 2 * Math.PI;
    let h = Math.sin(u * 3 + Math.sin(v * 2) * 1.3) * 0.5;
    h += Math.sin(v * 4 + Math.cos(u * 2) * 1.7) * 0.35;
    h += Math.sin((u + v) * 5) * 0.14;
    h += Math.sin((u - v * 2) * 7 + 1.3) * 0.08;
    h += pfbm(x / S * 6, y / S * 6, 6, 3) * 0.5;
    return h;
  };
  return toTex(normalCanvas(S, H, 4.0), false, true);
}

// ---------------- CIEL DE FIN DE JOURNÉE (HDRI synthétique) ----------------
// Direction du soleil : basse, venant de l'ouest / sud-ouest, pour allonger les ombres et traverser les vitraux.
export const SUN_DIR = new THREE.Vector3(-0.80, 0.205, 0.30).normalize();

// Fonction GLSL du ciel, partagée par le dôme visible et le rendu PMREM
export const SKY_GLSL = /* glsl */`
vec3 skyColor(vec3 d, vec3 sunDir) {
  float y = d.y;
  vec3 zenith = vec3(0.035, 0.09, 0.30);
  vec3 midSky = vec3(0.18, 0.27, 0.54);
  vec3 horizon = vec3(0.95, 0.40, 0.15);
  vec3 ground = vec3(0.07, 0.055, 0.05);
  float s = max(dot(d, sunDir), 0.0);
  vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, y));
  col = mix(col, zenith, smoothstep(0.16, 0.85, y));
  // lueur chaude du couchant près de l'horizon
  col += vec3(1.3, 0.52, 0.18) * pow(s, 5.0) * (1.0 - smoothstep(-0.02, 0.45, y)) * 0.85;
  // halo du soleil
  col += vec3(1.2, 0.62, 0.28) * pow(s, 46.0) * 1.0;
  // disque solaire (valeur HDR)
  col += vec3(7.0, 5.0, 2.6) * smoothstep(0.9990, 0.9998, s) * 9.0;
  // quelques nuages fins éclairés par dessous
  float band = smoothstep(0.02, 0.16, y) * (1.0 - smoothstep(0.32, 0.62, y));
  float cl = band * (0.5 + 0.5 * sin(d.x * 23.0 + sin(d.z * 17.0) * 1.4) * sin(d.z * 19.0 + d.x * 7.0));
  col += vec3(1.1, 0.5, 0.3) * cl * 0.35 * (0.4 + pow(s, 2.0));
  // sol
  col = mix(col, ground, smoothstep(0.0, -0.12, y));
  return max(col, vec3(0.0));
}`;

function skyJs(d, sun) {
  const y = d.y;
  const s = Math.max(d.x * sun.x + d.y * sun.y + d.z * sun.z, 0);
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  let col = mix3([0.95, 0.40, 0.15], [0.18, 0.27, 0.54], smoothstep(0.0, 0.28, y));
  col = mix3(col, [0.035, 0.09, 0.30], smoothstep(0.16, 0.85, y));
  const warm = Math.pow(s, 5) * (1 - smoothstep(-0.02, 0.45, y)) * 0.85;
  col = [col[0] + 1.3 * warm, col[1] + 0.52 * warm, col[2] + 0.18 * warm];
  const halo = Math.pow(s, 46) * 1.0;
  col = [col[0] + 1.2 * halo, col[1] + 0.62 * halo, col[2] + 0.28 * halo];
  const disc = smoothstep(0.9990, 0.9998, s) * 9;
  col = [col[0] + 7.0 * disc, col[1] + 5.0 * disc, col[2] + 2.6 * disc];
  const band = smoothstep(0.02, 0.16, y) * (1 - smoothstep(0.32, 0.62, y));
  const cl = band * (0.5 + 0.5 * Math.sin(d.x * 23 + Math.sin(d.z * 17) * 1.4) * Math.sin(d.z * 19 + d.x * 7));
  const w2 = cl * 0.35 * (0.4 + Math.pow(s, 2));
  col = [col[0] + 1.1 * w2, col[1] + 0.5 * w2, col[2] + 0.3 * w2];
  const g = smoothstep(0.0, -0.12, y);
  return [lerp(col[0], 0.07, g), lerp(col[1], 0.055, g), lerp(col[2], 0.05, g)];
}

// Carte équirectangulaire HDR (float) → PMREM : lumière et reflets venant du ciel
export function makeSkyEnvironment(renderer) {
  const W = 512, H = 256;
  const data = new Float32Array(W * H * 4);
  const dir = new THREE.Vector3();
  for (let j = 0; j < H; j++) {
    const theta = (j + 0.5) / H * Math.PI; // 0 en haut
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    for (let i = 0; i < W; i++) {
      const phi = (i + 0.5) / W * Math.PI * 2;
      dir.set(-Math.cos(phi) * sinT, cosT, Math.sin(phi) * sinT);
      const c = skyJs(dir, SUN_DIR);
      const k = (j * W + i) * 4;
      data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return envRT.texture;
}

// Petit disque doux pour les particules
export function makeSoftDot() {
  const S = 64;
  const c = canvasOf(S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c, false, false);
}
