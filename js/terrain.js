// Relief de la carte : bruit procédural multi-échelle (collines, rochers, petites bosses),
// bassin de la lagune, plateau du château et chemin forestier.
import { clamp, lerp, smoothstep, fbm, valueNoise } from './noise.js';

export const WORLD = 240;          // côté de la carte
export const HALF = WORLD / 2;
export const WATER_Y = -0.9;       // niveau de la lagune
export const LAGOON = { x: 58, z: 44, rx: 34, rz: 28, depth: 8.6 };
export const CASTLE = { x: -6, z: -64 };

// Points de passage du chemin (du sud vers le château au nord)
const WAYPOINTS = [
  [2, 108], [4, 94], [0, 80], [-8, 64], [-3, 48], [9, 35], [7, 21],
  [-5, 8], [-12, -8], [-7, -24], [-4, -38], [-6, -52], [-6, -58]
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function samplePath(count) {
  const pts = [];
  const n = WAYPOINTS.length;
  for (let i = 0; i < count; i++) {
    const f = (i / (count - 1)) * (n - 1);
    const k = Math.min(n - 2, Math.floor(f));
    const t = f - k;
    const p0 = WAYPOINTS[Math.max(0, k - 1)], p1 = WAYPOINTS[k], p2 = WAYPOINTS[k + 1], p3 = WAYPOINTS[Math.min(n - 1, k + 2)];
    pts.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
  }
  return pts;
}

// Relief brut (sans le chemin) : collines + rochers + bosses + plateau du château + bassin de la lagune
function baseTerrain(x, z) {
  const n1 = (fbm(x * 0.013 + 4.2, z * 0.013 - 2.1, 4) - 0.5) * 15.0;   // grandes collines
  const n2 = (fbm(x * 0.05 + 31.7, z * 0.05 + 12.3, 3) - 0.5) * 4.4;      // monticules
  const n3 = (fbm(x * 0.16 + 7.7, z * 0.16 - 3.3, 2) - 0.5) * 1.15;       // rochers
  const n4 = (valueNoise(x * 0.62 + 1.3, z * 0.62 + 8.1) - 0.5) * 0.34;   // petites bosses
  let h = n1 + n2 + n3 + n4 + 3.2;

  // plateau du château
  const dx = (x - CASTLE.x) / 30, dz = (z - CASTLE.z) / 22;
  const castle = Math.exp(-(dx * dx + dz * dz) * 1.6);
  h += castle * 6.0;

  // bassin de la lagune
  const lx = (x - LAGOON.x) / LAGOON.rx, lz = (z - LAGOON.z) / LAGOON.rz;
  const lr = Math.sqrt(lx * lx + lz * lz) + (fbm(x * 0.07 + 50, z * 0.07 + 50, 2) - 0.5) * 0.28;
  const lag = 1 - smoothstep(0.62, 1.0, lr);
  h = h * (1 - 0.55 * lag) - LAGOON.depth * lag;
  return h;
}

// Chemin échantillonné, avec un profil de hauteur lissé
const PATH_N = 260;
const PATH = samplePath(PATH_N);
const PATH_H = PATH.map(p => baseTerrain(p[0], p[1]));
for (let pass = 0; pass < 14; pass++) {
  for (let i = 1; i < PATH_N - 1; i++) PATH_H[i] = (PATH_H[i - 1] + PATH_H[i] * 2 + PATH_H[i + 1]) * 0.25;
}

// Distance au chemin et hauteur du chemin au point le plus proche
export function pathInfo(x, z) {
  let best = 1e9, bestH = 0, bestI = 0;
  for (let i = 0; i < PATH_N - 1; i++) {
    const ax = PATH[i][0], az = PATH[i][1], bx = PATH[i + 1][0], bz = PATH[i + 1][1];
    const vx = bx - ax, vz = bz - az;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    const px = ax + vx * t, pz = az + vz * t;
    const d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < best) { best = d; bestH = lerp(PATH_H[i], PATH_H[i + 1], t); bestI = i; }
  }
  return { dist: Math.sqrt(best), h: bestH, index: bestI };
}

export function terrainHeight(x, z) {
  let h = baseTerrain(x, z);
  const info = pathInfo(x, z);
  const n4 = (valueNoise(x * 0.62 + 1.3, z * 0.62 + 8.1) - 0.5) * 0.34;
  const t = 1 - smoothstep(2.4, 6.5, info.dist);
  if (t > 0) h = lerp(h, info.h + n4 * 0.45, t);
  return h;
}

// Hauteur d'un point du chemin (pour placer des éléments le long du chemin)
export function pathPoint(index) {
  const i = clamp(Math.round(index), 0, PATH_N - 1);
  return { x: PATH[i][0], z: PATH[i][1], h: PATH_H[i] };
}

// Pente du terrain (0 = plat, 1 = très raide)
export function terrainSlope(x, z) {
  const e = 0.8;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.sqrt(hx * hx + hz * hz) / (2 * e);
}

export function inLagoon(x, z) {
  const lx = (x - LAGOON.x) / LAGOON.rx, lz = (z - LAGOON.z) / LAGOON.rz;
  return lx * lx + lz * lz < 1.05;
}
