import { createRootStoneGeometry } from './desert_rocks.js';
import { V3_TEXTURE_URLS } from './assets.js';
import { meadowHeight } from './grass.js';
import * as THREE from 'three';
import { createMoebiusMaterial } from './shaders.js';
import { LANDMARKS, OASIS_WATER_LEVEL, getTerrainHeight } from './terrain.js';

/**
 * ============================================================================
 *  CINEMA-GRADE BOTANICAL OASIS FOLIAGE  ·  "JARDINS D'ÉMERAUDE"
 * ============================================================================
 *  Self-contained procedural foliage system for the Emerald Oasis:
 *   1. 14 sculpted Moebius umbrella giant trees
 *        - fluted, leaning TubeGeometry trunks with exposed root buttresses
 *        - 6-7 forked primary + secondary + twig branches (merged per tree)
 *        - 4,760 GPU-instanced individual sculpted leaf blades (custom shader:
 *          wind flutter, subsurface backscatter, leaf veins, tint variation)
 *        - translucent inner canopy cores, hanging luminous tendrils + buds
 *   2. 360 detached falling leaves with full aerodynamic life-cycle
 *        (spiral wake lift from the hover-skiff, water landing with ripples,
 *         sand landing, fade-out & canopy recycling)
 *   3. 48 hand-drawn expanding water ripple rings
 *   4. 28 dynamic canopy sunbeam shafts (god rays aligned to -uSunDir)
 *   5. 420 instanced fern fronds & shoreline reed clusters
 *   6. 48 water lily pads + pink/cream blossoms
 *   7. 180 golden pollen motes / night fireflies inside the canopy air
 *
 *  Export contract:
 *    export function createOasisFoliage(scene, shared, excludeFromOutlines, mats)
 *      -> { group, treePositions, update(dt, elapsed, playerState) }
 * ============================================================================
 */

const TREE_COUNT = 14;
const CANOPY_LEAF_COUNT = 4760;
const CORE_CLUSTERS_PER_TREE = 6;
const TENDRILS_PER_TREE = 7;
const FALLING_LEAF_COUNT = 360;
const RIPPLE_COUNT = 48;
const SUNBEAM_COUNT = 28;
const FERN_COUNT = 420;
const LILY_PAD_COUNT = 48;
const POLLEN_COUNT = 180;

// Deterministic angular + radial slots around the oasis (degrees, local metres).
// The southern bridge corridor (~102 deg) and west lantern pier (~190 deg) stay open.
const TREE_SLOTS = [
  [143, 34.5] /* clear the west bridge approach */, [156, 37.2],
  [212, 36.5], [231, 31.6], [250, 37.0], [268, 32.0], [286, 36.2], [304, 31.2],
  [322, 38.0], [340, 32.6], [358, 36.6], [16, 31.6], [36, 37.4], [58, 33.2],
];

const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ----------------------------------------------------------------------------
// Small math / deterministic RNG helpers
// ----------------------------------------------------------------------------
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const randRange = (rng, a, b) => a + (b - a) * rng();

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function terrainNormalXZ(x, z, out) {
  const eps = 0.6;
  const hl = getTerrainHeight(x - eps, z);
  const hr = getTerrainHeight(x + eps, z);
  const hd = getTerrainHeight(x, z - eps);
  const hu = getTerrainHeight(x, z + eps);
  return out.set(hl - hr, 2 * eps, hd - hu).normalize();
}

// ----------------------------------------------------------------------------
// Shared uniform resolver (aliases the live `shared` uniforms, safe fallbacks)
// ----------------------------------------------------------------------------
function makeUniformRefs(shared) {
  const fb = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
    uSunDir: { value: new THREE.Vector3(0.62, 0.48, -0.62).normalize() },
    uSunColor: { value: new THREE.Color('#fff4d8') },
    uSunGlow: { value: new THREE.Color('#ffca96') },
    uMoonColor: { value: new THREE.Color('#f9f1e4') },
    uSkyHorizon: { value: new THREE.Color('#f8dcc2') },
    uSkyMid: { value: new THREE.Color('#8ec4d4') },
    uFogColor: { value: new THREE.Color('#f4d2b8') },
    uFogDensity: { value: 0.0024 },
    uFoliageLight: { value: new THREE.Color('#76b88e') },
    uFoliageShadow: { value: new THREE.Color('#3c7072') },
    uOasisShallow: { value: new THREE.Color('#72cbc0') },
    uOasisDeep: { value: new THREE.Color('#388590') },
    uTealAccent: { value: new THREE.Color('#5ba9a0') },
    uLanternGlow: { value: new THREE.Color('#ffb866') },
    uGlowColor: { value: new THREE.Color('#ffdc85') },
    uStarOpacity: { value: 0.1 },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
    uPulseOrigin: { value: new THREE.Vector3(0, -100, 0) },
    uPulseRadius: { value: -10 },
    uPulseStrength: { value: 0 },
  };
  const U = {};
  for (const k of Object.keys(fb)) {
    U[k] = shared && shared[k] ? shared[k] : fb[k];
  }
  U._ownTime = !(shared && shared.uTime);
  U._ownPlayerPos = !(shared && shared.uPlayerPos);
  return U;
}

// ============================================================================
//  GLSL CHUNKS
// ============================================================================
const FOLIAGE_COMMON_GLSL = /* glsl */ `
float fHash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float fHash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float fHash31(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float fNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = fHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = fHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = fHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = fHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = fHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = fHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = fHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = fHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

vec3 foliageFog(vec3 color, vec3 worldPos, vec3 camPos, vec3 skyHorizon, vec3 skyMid, vec3 fogColor, float fogDensity) {
  vec3 toFrag = worldPos - camPos;
  float dist = length(toFrag);
  vec3 dir = toFrag / max(dist, 0.001);
  float fogAmt = 1.0 - exp(-pow(dist * fogDensity, 1.42));
  fogAmt = clamp(fogAmt, 0.0, 0.90);
  float elev = clamp(dir.y * 2.4 + 0.15, 0.0, 1.0);
  vec3 aerial = mix(fogColor, mix(skyHorizon, skyMid, elev * 0.6), 0.45);
  return mix(color, aerial, fogAmt);
}

vec3 foliagePulse(vec3 color, vec3 worldPos, vec3 origin, float radius, float strength, vec3 glowColor) {
  if (strength <= 0.001) return color;
  float d = distance(worldPos.xz, origin.xz);
  float ring = exp(-pow((d - radius) * 0.42, 2.0));
  float innerGlow = exp(-pow((d - radius + 2.2) * 0.22, 2.0)) * 0.35;
  float wave = (ring + innerGlow) * strength;
  return mix(color, glowColor * 1.35, clamp(wave * 0.75, 0.0, 0.85));
}

vec3 foliageSafeNormal(vec3 n) {
  float l = length(n);
  return l > 0.0001 ? n / l : vec3(0.0, 1.0, 0.0);
}
`;

// ============================================================================
//  GEOMETRY BUILDERS
// ============================================================================

/** Merges a list of BufferGeometries (position / normal / uv) into one. */
function mergeGeometryList(geos) {
  let total = 0;
  const parts = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    if (!ng.attributes.normal) ng.computeVertexNormals();
    if (!ng.attributes.uv) {
      const n = ng.attributes.position.count;
      ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    parts.push(ng);
    total += ng.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const p of parts) {
    const c = p.attributes.position.count;
    pos.set(p.attributes.position.array.subarray(0, c * 3), o * 3);
    nor.set(p.attributes.normal.array.subarray(0, c * 3), o * 3);
    uv.set(p.attributes.uv.array.subarray(0, c * 2), o * 2);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/**
 * Builds a TubeGeometry along a CatmullRom curve whose radius is sculpted
 * per ring / per angle (fluted bark grooves, root flares, tapering limbs).
 */
function createSculptedTube(points, tubularSegments, radialSegments, radiusFn) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1.0, radialSegments, false);
  const pos = geo.attributes.position;
  const cp = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, cp);
    for (let j = 0; j <= radialSegments; j++) {
      const idx = i * (radialSegments + 1) + j;
      dir.set(pos.getX(idx) - cp.x, pos.getY(idx) - cp.y, pos.getZ(idx) - cp.z);
      const len = dir.length();
      if (len < 1e-6) continue;
      dir.divideScalar(len);
      const ang = Math.atan2(dir.z, dir.x);
      const r = radiusFn(u, ang, i, j);
      pos.setXYZ(idx, cp.x + dir.x * r, cp.y + dir.y * r, cp.z + dir.z * r);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return { geo, curve };
}

/**
 * Sculpted botanical leaf blade: pointed, slightly cupped, midrib fold,
 * 12 triangles, uv.y from stem 0 -> tip 1, extends along +Y.
 */
function createBotanicalLeafGeometry() {
  const rows = [
    { t: 0.0, w: 0.0, curl: 0.05 },
    { t: 0.34, w: 0.46, curl: -0.02 },
    { t: 0.70, w: 0.40, curl: -0.11 },
    { t: 1.0, w: 0.0, curl: -0.27 },
  ];
  const pos = [];
  const uv = [];
  for (let r = 0; r < rows.length; r++) {
    const { t, w, curl } = rows[r];
    const zc = curl + 0.06; // raised midrib -> cupped blade
    const ze = curl - 0.055; // drooping edges
    pos.push(-w, t, ze - 0.05 * w, 0, t, zc, w, t, ze - 0.05 * w);
    uv.push(0.0, t, 0.5, t, 1.0, t);
  }
  const idx = [];
  for (let r = 0; r < rows.length - 1; r++) {
    const a = r * 3;
    const b = (r + 1) * 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
    idx.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Layered arching oasis fern / reed cluster (8 fronds, 128 triangles). */
function createFernClusterGeometry() {
  const fronds = [
    // [azimuth, length, halfWidth, arch(0..1), droop]
    [0.0, 1.18, 0.21, 1.0, 0.38],
    [1.05, 0.96, 0.18, 0.95, 0.42],
    [2.1, 1.22, 0.21, 1.04, 0.35],
    [3.2, 0.9, 0.17, 0.9, 0.45],
    [4.25, 1.1, 0.2, 1.0, 0.38],
    [5.3, 1.0, 0.18, 0.92, 0.42],
    [0.55, 1.46, 0.078, 0.42, 0.12],
    [3.75, 1.32, 0.068, 0.36, 0.1],
  ];
  const SEG = 4;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let f = 0; f < fronds.length; f++) {
    const [az, L, W, arch, droop] = fronds[f];
    const ca = Math.cos(az);
    const sa = Math.sin(az);
    const base = pos.length / 3;
    for (let r = 0; r <= SEG; r++) {
      const t = r / SEG;
      const radial = L * 0.92 * arch * Math.pow(t, 1.25) + L * 0.05 * arch * t;
      const height = L * (t * 1.12 - droop * 1.9 * t * t);
      const cx = ca * radial;
      const cz = sa * radial;
      const w = W * Math.pow(Math.max(0.0001, Math.sin(Math.PI * (0.08 + 0.92 * t))), 0.75) * (1.0 - 0.22 * t);
      const px = -sa;
      const pz = ca;
      // left, raised midrib, right
      pos.push(cx - px * w, height - 0.04 * w, cz - pz * w);
      pos.push(cx, height + 0.16 * w, cz);
      pos.push(cx + px * w, height - 0.04 * w, cz + pz * w);
      uv.push(0.0, t, 0.5, t, 1.0, t);
    }
    for (let r = 0; r < SEG; r++) {
      const a = base + r * 3;
      const b = base + (r + 1) * 3;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
      idx.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Notched circular Moebius water-lily pad with cupped wavy rim (radius 1). */
function createLilyPadGeometry() {
  const SEG = 28;
  const RINGS = [0.06, 0.42, 0.78, 0.94, 1.0];
  const notch = 0.16;
  const a0 = notch;
  const a1 = Math.PI * 2 - notch;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let r = 0; r < RINGS.length; r++) {
    const rr = RINGS[r];
    for (let s = 0; s <= SEG; s++) {
      const a = a0 + (s / SEG) * (a1 - a0);
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const wob = rr > 0.5 ? 0.055 * Math.sin(a * 5.0 + 0.7) * rr : 0;
      const y = 0.17 * rr * rr + wob + 0.03 * Math.sin(a * 3.0 + rr * 4.0) * rr;
      pos.push(x, y, z);
      uv.push(x * 0.5 + 0.5, z * 0.5 + 0.5);
    }
  }
  const row = SEG + 1;
  for (let r = 0; r < RINGS.length - 1; r++) {
    for (let s = 0; s < SEG; s++) {
      const a = r * row + s;
      const b = a + 1;
      const c = (r + 1) * row + s;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Delicate layered water-lily blossom: 7 outer + 5 inner petals + glowing heart. */
function createLilyBlossomGeometry() {
  const pos = [];
  const nor = [];
  const uv = [];
  const glow = [];
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nn = new THREE.Vector3();

  function addTri(p0, p1, p2, g, u0, u1, u2) {
    e1.subVectors(p1, p0);
    e2.subVectors(p2, p0);
    nn.crossVectors(e1, e2).normalize();
    pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    nor.push(nn.x, nn.y, nn.z, nn.x, nn.y, nn.z, nn.x, nn.y, nn.z);
    uv.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]);
    glow.push(g, g, g);
  }

  function petal(az, tilt, len, wid, yBase) {
    const ca = Math.cos(az);
    const sa = Math.sin(az);
    const out = new THREE.Vector3(ca, 0, sa);
    const up = Y_AXIS;
    const axis = new THREE.Vector3().addScaledVector(up, Math.cos(tilt)).addScaledVector(out, Math.sin(tilt)).normalize();
    const side = new THREE.Vector3(-sa, 0, ca);
    const base = new THREE.Vector3(0, yBase, 0);
    const tip = base.clone().addScaledVector(axis, len);
    const mid = base.clone().addScaledVector(axis, len * 0.52).addScaledVector(up, 0.02);
    const l = mid.clone().addScaledVector(side, -wid).addScaledVector(axis, -0.02);
    const r = mid.clone().addScaledVector(side, wid).addScaledVector(axis, -0.02);
    const ridge = mid.clone().addScaledVector(up, 0.05);
    addTri(base, l, ridge, 0.0, [0.5, 0.0], [0.0, 0.45], [0.5, 0.5]);
    addTri(base, ridge, r, 0.0, [0.5, 0.0], [0.5, 0.5], [1.0, 0.45]);
    addTri(ridge, l, tip, 0.0, [0.5, 0.5], [0.0, 0.45], [0.5, 1.0]);
    addTri(ridge, tip, r, 0.0, [0.5, 0.5], [0.5, 1.0], [1.0, 0.45]);
  }

  for (let i = 0; i < 7; i++) petal((i / 7) * Math.PI * 2 + 0.2, 1.08, 0.95, 0.26, 0.02);
  for (let i = 0; i < 5; i++) petal((i / 5) * Math.PI * 2 + 0.55, 0.58, 0.72, 0.22, 0.06);

  // Glowing seed heart (octahedron)
  const oct = new THREE.OctahedronGeometry(0.2, 0);
  const op = oct.attributes.position;
  const on = oct.attributes.normal;
  const ou = oct.attributes.uv;
  for (let i = 0; i < op.count; i++) {
    pos.push(op.getX(i), op.getY(i) + 0.2, op.getZ(i));
    nor.push(on.getX(i), on.getY(i), on.getZ(i));
    uv.push(ou.getX(i), ou.getY(i));
    glow.push(1.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  return geo;
}

/** Crumpled low-poly foliage cluster for the translucent inner canopy cores. */
function createCanopyCoreGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const n =
      1 +
      0.2 * Math.sin(v.x * 4.3 + v.y * 3.1 + 1.2) * Math.sin(v.z * 5.1 + v.y * 2.3 - 0.7) +
      0.09 * Math.sin(v.x * 9.0 + v.z * 7.0 + v.y * 5.0);
    v.multiplyScalar(n);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// ---- Hanging tendril geometry accumulation (single merged mesh) ----
function tendPush(tend, p, u, v, glow, phase) {
  tend.pos.push(p.x, p.y, p.z);
  tend.uv.push(u, v);
  tend.glow.push(glow);
  tend.phase.push(phase);
}

function pushTendrilRibbon(tend, curve, w0, w1, segs, phase) {
  const pts = [];
  const side = [];
  const p = new THREE.Vector3();
  const tg = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tg);
    let sx = tg.z;
    let sz = -tg.x;
    const sl = Math.hypot(sx, sz) || 1;
    sx /= sl;
    sz /= sl;
    const w = lerp(w0, w1, t) * (0.82 + 0.18 * Math.sin(t * 13.0 + phase * 6.28));
    pts.push(p.clone());
    side.push(new THREE.Vector3(sx * w, 0, sz * w));
  }
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    a.copy(pts[i]).sub(side[i]);
    b.copy(pts[i]).add(side[i]);
    c.copy(pts[i + 1]).sub(side[i + 1]);
    d.copy(pts[i + 1]).add(side[i + 1]);
    tendPush(tend, a, 0, t0, 0, phase);
    tendPush(tend, c, 0, t1, 0, phase);
    tendPush(tend, b, 1, t0, 0, phase);
    tendPush(tend, b, 1, t0, 0, phase);
    tendPush(tend, c, 0, t1, 0, phase);
    tendPush(tend, d, 1, t1, 0, phase);
  }
}

function pushTendrilBud(tend, center, radius, tAlong, phase, budGeo) {
  const bp = budGeo.attributes.position;
  const bu = budGeo.attributes.uv;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < bp.count; i++) {
    tmp.set(bp.getX(i) * radius, bp.getY(i) * radius * 0.86 + center.y, bp.getZ(i) * radius);
    tmp.x += center.x;
    tmp.z += center.z;
    tendPush(tend, tmp, bu.getX(i), tAlong, 1.0, phase);
  }
}

// ============================================================================
//  SHADERS / MATERIALS
// ============================================================================

function buildLeafFragmentShader(falling) {
  return /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSunGlow;
    uniform vec3 uFoliageLight;
    uniform vec3 uFoliageShadow;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyMid;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform vec3 uGlowColor;
    uniform vec3 uPulseOrigin;
    uniform float uPulseRadius;
    uniform float uPulseStrength;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vLeafTint;
    varying vec2 vUv;
    varying float vPhase;
    ${FOLIAGE_COMMON_GLSL}
    void main() {
      vec3 N = foliageSafeNormal(vWorldNormal);
      if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(uSunDir);
      vec3 Ns = normalize(N + vec3(0.0, 0.26, 0.0));
      float ndl = dot(Ns, L);
      float hemi = Ns.y * 0.5 + 0.5;
      float term = clamp(ndl * 0.62 + 0.28 + hemi * 0.22, 0.0, 1.0);
      float b1 = smoothstep(0.30, 0.40, term);
      float b2 = smoothstep(0.62, 0.74, term);

      vec3 tint = vLeafTint;
      ${falling ? /* glsl */ `
      vec3 warmth = mix(vec3(1.0), tint, 0.32);
      vec3 litCol = uFoliageLight * tint * 1.16;
      litCol = mix(litCol, uSunGlow * warmth * 1.18 + uSunColor * 0.08, 0.34);
      vec3 shdCol = uFoliageShadow * mix(vec3(1.0), tint, 0.72) * 0.84;
      vec3 midCol = mix(shdCol, litCol, 0.55);
      ` : /* glsl */ `
      vec3 litCol = uFoliageLight * tint * 1.12;
      vec3 shdCol = uFoliageShadow * mix(vec3(1.0), tint, 0.66) * 0.82;
      vec3 midCol = mix(uFoliageShadow * tint, uFoliageLight * tint, 0.52) * 0.96;
      `}
      vec3 col = mix(shdCol, midCol, b1);
      col = mix(col, litCol, b2);

      // Leaf anatomy: midrib crease, delicate side veins, sunlit tip gradient
      float side = abs(vUv.x - 0.5) * 2.0;
      float midrib = 1.0 - smoothstep(0.0, 0.10, side);
      float tipT = smoothstep(0.30, 1.0, vUv.y);
      float veins = sin((vUv.y * 14.0 - side * 4.0) * 3.14159 + vPhase * 6.283);
      float veinLine = smoothstep(0.72, 0.98, abs(veins)) * smoothstep(0.14, 0.58, side) * 0.15;
      col = mix(col, shdCol * 0.82, midrib * 0.32);
      col += litCol * veinLine * (0.30 + 0.70 * b1);

      vec3 tipGlow = litCol * 1.18 + uSunGlow * 0.16 + uSunColor * 0.05;
      col = mix(col, col * 0.55 + tipGlow * 0.62, tipT * (0.20 + 0.24 * side * b2));

      // Subsurface translucent sunlight backscatter (sun passing through blade)
      float back = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
      float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.3);
      float sunUp = smoothstep(-0.35, 0.55, L.y);
      float thin = 0.35 + 0.65 * (1.0 - midrib);
      vec3 jade = uFoliageLight * 1.45 + uSunGlow * 0.22 + uSunColor * 0.12;
      float sss = back * (0.40 + 0.60 * rim) * thin + rim * 0.10 * b1;
      float shimmer = sin(uTime * 2.2 + vPhase * 21.0 + vWorldPos.x * 0.7);
      col += jade * sss * (0.58 + 0.42 * sunUp) * (0.92 + 0.17 * tipT + 0.07 * shimmer);
      col += uSunGlow * thin * back * tipT * (0.20 + 0.08 * shimmer);

      // Warm silhouette rim
      col += mix(litCol, uSunColor, 0.5) * rim * 0.14 * smoothstep(-0.1, 0.7, ndl);

      col = foliagePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
      col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
      gl_FragColor = vec4(col, 1.0);
    }
  `;
}

/** Canopy leaves: GPU wind flutter + gusts + slipstream + backlit translucency. */
function createCanopyLeafMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uPlayerPos;
      attribute vec3 aTint;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLeafTint;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vUv = uv;
        vLeafTint = aTint;
        vPhase = aPhase;

        float instId = float(gl_InstanceID);
        float id = fract(sin(instId * 12.9898 + 4.13) * 43758.5453);

        vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 originW = (modelMatrix * instOrigin).xyz;

        vec3 p = position;
        float bend = uv.y * uv.y;
        float t = uTime;

        // Spatial gust waves rolling across the oasis canopy
        float gust = sin(t * 1.55 + originW.x * 0.16 + originW.z * 0.12 + id * 1.7);
        float gust2 = sin(t * 2.7 - originW.x * 0.09 + originW.z * 0.21 + id * 4.3) * 0.6;
        // Per-leaf high-frequency shimmer / rustle
        float rustle = sin(t * (5.2 + aPhase * 3.0) + aPhase * 29.0 + id * 6.283);
        float rustle2 = sin(t * (8.3 + aPhase * 2.0) + aPhase * 11.0 + id * 3.1);
        float sway = (gust + gust2) * 0.5;

        p.z += (sway * 0.16 + rustle * 0.075 + rustle2 * 0.03) * bend;
        p.x += (rustle * 0.055 + gust2 * 0.06) * bend;
        p.y -= abs(sway) * 0.035 * bend;

        // Traveler slipstream parts nearby leaves gently
        vec2 toPlayer = originW.xz - uPlayerPos.xz;
        float pDist = length(toPlayer);
        float push = smoothstep(7.0, 1.0, pDist);
        if (pDist > 0.001 && push > 0.001) {
          vec2 pushDir = toPlayer / pDist;
          p.x += pushDir.x * push * 0.22 * bend;
          p.z += pushDir.y * push * 0.22 * bend;
          p.y -= push * 0.12 * bend;
        }

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: buildLeafFragmentShader(false),
  });
}

/** Falling leaves: transformed per-frame on CPU, same rich botanical shading. */
function createFallingLeafMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aTint;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLeafTint;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vUv = uv;
        vLeafTint = aTint;
        vPhase = aPhase;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: buildLeafFragmentShader(true),
  });
}

/** Hanging luminous vines + flower buds (one merged, wind-swayed mesh). */
function createTendrilMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uPlayerPos;
      attribute float aGlow;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vGlow;
      varying float vPhase;

      void main() {
        vUv = uv;
        vGlow = aGlow;
        vPhase = aPhase;
        vec3 p = position;
        vec4 wp0 = modelMatrix * vec4(position, 1.0);
        float t = uTime;
        float bend = uv.y * uv.y;
        float gust = sin(t * 1.25 + wp0.x * 0.14 + wp0.z * 0.11 + aPhase * 6.283);
        float swing = sin(t * (1.7 + aPhase * 0.9) + aPhase * 17.0 + uv.y * 2.6);
        p.x += (gust * 0.34 + swing * 0.14) * bend;
        p.z += (gust * 0.24 + swing * 0.10) * bend + gust * 0.1 * bend;
        p.y += sin(t * 1.1 + aPhase * 9.0) * 0.05 * bend;

        vec2 toPlayer = wp0.xz - uPlayerPos.xz;
        float pDist = length(toPlayer);
        float push = smoothstep(6.0, 0.8, pDist);
        if (pDist > 0.001 && push > 0.001) {
          p.x += (toPlayer.x / pDist) * push * 0.5 * bend;
          p.z += (toPlayer.y / pDist) * push * 0.5 * bend;
          p.y += push * 0.35 * bend;
        }

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFoliageLight;
      uniform vec3 uFoliageShadow;
      uniform vec3 uLanternGlow;
      uniform vec3 uGlowColor;
      uniform float uStarOpacity;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vGlow;
      varying float vPhase;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        float ndl = dot(N, L);
        float term = clamp(ndl * 0.6 + 0.42, 0.0, 1.0);

        vec3 col;
        if (vGlow > 0.5) {
          float pulse = 0.84 + 0.16 * sin(uTime * 2.1 + vPhase * 23.0 + vUv.y * 7.0);
          vec3 budCol = mix(uLanternGlow, uGlowColor, 0.42) * (1.12 + 0.32 * pulse);
          budCol *= mix(0.86, 1.22, smoothstep(0.4, 0.9, uStarOpacity));
          float rimB = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.8);
          col = budCol * (0.86 + 0.2 * term);
          col = mix(col, vec3(1.0, 0.96, 0.82) * 1.15, rimB * 0.25);
          col += budCol * 0.25 * smoothstep(0.35, 0.9, uStarOpacity);
        } else {
          vec3 lit = mix(uFoliageLight, uFoliageShadow, 0.35) * 0.78;
          vec3 shd = uFoliageShadow * 0.72;
          float band = smoothstep(0.34, 0.56, term);
          col = mix(shd, lit, band);
          float tipT = smoothstep(0.25, 1.0, vUv.y);
          col = mix(col, mix(col, uFoliageLight, 0.55), tipT * 0.45);
          float back = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
          col += mix(uFoliageLight, uSunColor, 0.4) * back * 0.32;
        }
        col = foliagePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Oasis fern fronds & shoreline reeds. */
function createFernMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uPlayerPos;
      attribute vec3 aTint;
      attribute vec3 aShape;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec3 vLeafTint;
      varying float vPhase;

      void main() {
        vUv = uv;
        vLeafTint = aTint;
        vPhase = aPhase;
        vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 originW = (modelMatrix * instOrigin).xyz;
        vec3 p = position;
        float bend = uv.y * uv.y;
        float t = uTime;
        float gust = sin(t * 1.7 + originW.x * 0.19 + originW.z * 0.15 + aPhase * 6.283);
        float flutter = sin(t * (4.2 + aPhase * 2.0) + aPhase * 23.0 + uv.y * 2.5);
        p.x += (gust * 0.16 + flutter * 0.05) * bend;
        p.z += (gust * 0.11 + flutter * 0.04) * bend;
        p.y -= abs(gust) * 0.05 * bend;

        vec2 toPlayer = originW.xz - uPlayerPos.xz;
        float pDist = length(toPlayer);
        float push = smoothstep(6.0, 0.8, pDist);
        if (pDist > 0.001 && push > 0.001) {
          vec2 pushDir = toPlayer / pDist;
          p.x += pushDir.x * push * 0.55 * bend;
          p.z += pushDir.y * push * 0.55 * bend;
          p.y -= push * 0.2 * bend;
        }

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p * aShape, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / aShape));
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uFoliageLight;
      uniform vec3 uFoliageShadow;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec3 vLeafTint;
      varying float vPhase;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 Ns = normalize(N + vec3(0.0, 0.3, 0.0));
        float ndl = dot(Ns, L);
        float hemi = Ns.y * 0.5 + 0.5;
        float term = clamp(ndl * 0.6 + 0.26 + hemi * 0.24, 0.0, 1.0);
        float b1 = smoothstep(0.30, 0.40, term);
        float b2 = smoothstep(0.62, 0.74, term);

        vec3 tint = vLeafTint;
        vec3 lit = uFoliageLight * tint * 1.14;
        vec3 shd = uFoliageShadow * mix(vec3(1.0), tint, 0.65) * 0.84;
        vec3 mid = mix(shd, uFoliageLight * tint, 0.55);
        vec3 col = mix(shd, mid, b1);
        col = mix(col, lit, b2);

        float side = abs(vUv.x - 0.5) * 2.0;
        float tipT = smoothstep(0.45, 1.0, vUv.y);
        col = mix(col, shd * 0.8, (1.0 - smoothstep(0.0, 0.10, side)) * 0.32);
        col = mix(col, mix(col, mix(lit, uSunGlow, 0.4), 0.7), tipT * 0.55);

        float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.2);
        float back = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
        col += mix(uFoliageLight * 1.3, uSunGlow, 0.5) * (back * 0.45 + rim * 0.12);

        col = foliagePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Water-lily pads: waxy, veined, slightly translucent notched leaves. */
function createLilyPadMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aTint;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocal;
      varying vec3 vLeafTint;
      varying float vPhase;
      void main() {
        vLocal = position;
        vLeafTint = aTint;
        vPhase = aPhase;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uFoliageLight;
      uniform vec3 uFoliageShadow;
      uniform vec3 uOasisShallow;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocal;
      varying vec3 vLeafTint;
      varying float vPhase;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 Ns = normalize(N + vec3(0.0, 0.35, 0.0));
        float ndl = dot(Ns, L);
        float term = clamp(ndl * 0.58 + 0.42, 0.0, 1.0);
        float b1 = smoothstep(0.32, 0.44, term);
        float b2 = smoothstep(0.64, 0.78, term);

        float r = clamp(length(vLocal.xz), 0.0, 1.0);
        float ang = atan(vLocal.z, vLocal.x);
        vec3 tint = vLeafTint;
        vec3 lit = uFoliageLight * tint * 1.18;
        vec3 shd = uFoliageShadow * tint * 0.86;
        vec3 col = mix(shd, lit, b1 * 0.6 + b2 * 0.4);

        float veins = abs(sin(ang * 9.0 + 0.35 + vPhase * 6.283));
        float veinLine = smoothstep(0.86, 1.0, veins) * smoothstep(0.10, 0.45, r) * (1.0 - smoothstep(0.82, 0.98, r));
        col = mix(col, shd * 0.84, veinLine * 0.45);
        col = mix(col, mix(lit, uSunGlow, 0.35), smoothstep(0.80, 1.0, r) * 0.5);

        float sheen = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.6);
        col += mix(uSunColor, uOasisShallow, 0.45) * sheen * 0.22;
        float back = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
        col += mix(uFoliageLight, uSunGlow, 0.5) * back * 0.28;

        col = foliagePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Pink / cream water-lily blossoms with a glowing golden heart. */
function createLilyBlossomMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aTint;
      attribute float aGlow;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vTint;
      varying float vGlow;
      varying float vPhase;
      void main() {
        vUv = uv;
        vTint = aTint;
        vGlow = aGlow;
        vPhase = aPhase;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uLanternGlow;
      uniform vec3 uGlowColor;
      uniform float uStarOpacity;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vTint;
      varying float vGlow;
      varying float vPhase;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 col;
        if (vGlow > 0.5) {
          float pulse = 0.86 + 0.14 * sin(uTime * 2.0 + vPhase * 20.0);
          col = mix(uLanternGlow, uGlowColor, 0.4) * (1.15 + 0.2 * pulse);
          col *= mix(0.9, 1.25, smoothstep(0.4, 0.9, uStarOpacity));
        } else {
          vec3 cream = vec3(1.0, 0.90, 0.82);
          vec3 pink = vec3(1.0, 0.50, 0.62);
          vec3 petal = mix(cream, pink, vTint);
          float tip = smoothstep(0.25, 1.0, vUv.y);
          petal = mix(petal * vec3(1.0, 0.84, 0.74), petal, tip);
          vec3 Ns = normalize(N + vec3(0.0, 0.25, 0.0));
          float ndl = dot(Ns, L);
          float term = clamp(ndl * 0.55 + 0.5, 0.0, 1.0);
          float b1 = smoothstep(0.30, 0.50, term);
          col = mix(petal * vec3(0.62, 0.52, 0.66), petal * (0.92 + 0.2 * term), b1);
          col = mix(col, petal * 1.08, tip * 0.45);
          float back = pow(clamp(dot(-V, L), 0.0, 1.0), 3.0);
          col += mix(uSunGlow, uSunColor, 0.4) * back * 0.35 + petal * 0.08;
        }
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Translucent inner canopy core: soft smoky jade mass tucked within branches. */
function createCanopyCoreMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec3 aTint;
      attribute vec3 aShape;
      attribute float aPhase;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLeafTint;
      void main() {
        vLeafTint = aTint;
        vec4 io = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 ow = (modelMatrix * io).xyz;
        vec3 p = position;
        float breathe = sin(uTime * 0.9 + ow.x * 0.2 + ow.z * 0.17 + aPhase * 6.283) * 0.045;
        p += normal * breathe;
        vec4 wp = modelMatrix * instanceMatrix * vec4(p * aShape, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / aShape));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlow;
      uniform vec3 uFoliageLight;
      uniform vec3 uFoliageShadow;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLeafTint;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 Ns = normalize(N + vec3(0.0, 0.35, 0.0));
        float ndl = dot(Ns, L);
        float term = clamp(ndl * 0.6 + 0.34 + Ns.y * 0.14, 0.0, 1.0);
        float b1 = smoothstep(0.28, 0.42, term);
        float b2 = smoothstep(0.62, 0.78, term);

        vec3 lit = uFoliageLight * vLeafTint * 1.02;
        vec3 shd = uFoliageShadow * mix(vec3(1.0), vLeafTint, 0.6) * 0.88;
        vec3 col = mix(shd, lit, b1 * 0.62 + b2 * 0.38);

        float mott = 0.86 + 0.14 * fNoise3(vWorldPos * 1.35 + vec3(0.0, uTime * 0.06, 0.0));
        col *= mott;
        col += mix(uFoliageLight, uSunGlow, 0.45) * pow(clamp(dot(-V, L), 0.0, 1.0), 3.0) * 0.35;

        float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
        float alpha = smoothstep(0.03, 0.62, facing) * (0.42 + 0.18 * b2);

        col = foliagePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}

/**
 * Self-contained painterly volumetric canopy sunbeam material (god rays).
 * Soft cylindrical edge fade + dappled leaf-gap caustic streaks + drifting dust.
 * The shaft geometry is pivoted at its TOP APEX (local y = 0) and its taper body
 * hangs strictly downward to local y = -1 (scaled by shaft length). The mesh is
 * oriented every frame so local -Y streams down along the clamped -uSunDir ray,
 * keeping every sunbeam strictly underneath the tree crowns.
 * NormalBlending only: delicate golden veil by day, gossamer moonbeams at night.
 */
export function createCanopySunbeamMaterial(shared, { seed = 0, strength = 1.0 } = {}) {
  const uniforms = {
    ...shared,
    uRaySeed: { value: seed },
    uBeamStrength: { value: strength },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        vLocal = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uMoonColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uStarOpacity;
      uniform float uBeamStrength;
      uniform float uRaySeed;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec3 vLocal;
      ${FOLIAGE_COMMON_GLSL}
      void main() {
        vec3 N = foliageSafeNormal(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 A = normalize(-uSunDir);

        // Silky cylindrical shell fade: strictly 0 at silhouette even when looking up from beneath,
        // plus gentle near-camera dissolve so standing inside a shaft never shows hard cone walls.
        float edge = pow(abs(dot(N, V)), 2.8);
        float camDist = length(cameraPosition - vWorldPos);
        float nearFade = smoothstep(2.8, 11.5, camDist);
        float shape = edge * nearFade;

        // Soft fade: bottom dissolves onto grass/water (uv.y 0), top melts up into the leaves (uv.y 1)
        float hfade = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.72, vUv.y);

        float ang = atan(vLocal.z, vLocal.x);
        float t = uTime;
        float s = uRaySeed * 6.283;

        // Animated dappled leaf-gap caustic streaks sliding down the beam
        float s1 = sin(ang * 4.0 + vUv.y * 5.0 - t * 0.45 + s);
        float s2 = sin(ang * 9.0 - vUv.y * 3.0 + t * 0.3 + s * 2.0);
        float s3 = sin(ang * 2.0 - vUv.y * 8.0 + t * 0.22 - s * 0.6);
        float gaps = 0.64 + 0.24 * s1 + 0.10 * s2 + 0.08 * s3;
        float dapple = smoothstep(0.22, 0.88, gaps);
        float dappleAmt = 0.5 + 0.5 * dapple;
        float streak = 0.82 + 0.18 * smoothstep(-0.1, 0.6, sin(vUv.y * 16.0 + ang * 3.0 - t * 0.6 + s));

        // Drifting golden dust / pollen motes suspended inside the shaft
        vec3 gp = vWorldPos * vec3(2.3, 1.35, 2.3);
        gp.y += t * 0.22;
        gp.x += sin(t * 0.3 + s) * 0.25;
        vec3 cell = floor(gp);
        vec3 f = fract(gp) - 0.5;
        float rnd = fHash31(cell + uRaySeed * 17.0);
        vec3 offs = (vec3(fHash31(cell + 1.7), fHash31(cell + 5.3), fHash31(cell + 9.1)) - 0.5) * 0.55;
        float mote = smoothstep(0.11, 0.0, length(f - offs)) * step(0.76, rnd);
        mote *= 0.55 + 0.45 * sin(t * 2.4 + rnd * 31.0);

        // Warm golden sun shafts -> gossamer cool moonbeams at night
        float night = smoothstep(0.45, 0.9, uStarOpacity);
        vec3 sunBeam = mix(uSunGlow, uSunColor, 0.42) * 1.05;
        vec3 moonBeam = mix(uMoonColor, uSunColor, 0.35) * 0.82;
        vec3 beamCol = mix(sunBeam, moonBeam, night);

        // Delicate opacity: poetic golden veil by day (core ~0.18..0.28, hard-capped 0.28),
        // gossamer moonbeams at night (~0.05..0.07, hard-capped 0.072)
        float baseOpacity = mix(0.34, 0.062, night);
        float strength = clamp(uBeamStrength, 0.0, 1.5);
        float alpha = shape * hfade * dappleAmt * streak * strength * baseOpacity;
        vec3 col = beamCol * (0.95 + 0.25 * dapple) + beamCol * mote * 1.2;
        alpha += mote * shape * hfade * strength * mix(0.3, 0.18, night);

        float maxAlpha = mix(0.28, 0.072, night);
        col = foliageFog(col, vWorldPos, cameraPosition, uSkyHorizon, uSkyMid, uFogColor, uFogDensity * 0.6);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, maxAlpha));
      }
    `,
  });
}

/** Hand-drawn expanding water ripple ring material. */
function createRippleMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aLife;
      attribute float aStretch;
      varying float vLife;
      varying vec3 vLocal;
      void main() {
        vLife = aLife;
        vLocal = position;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position * vec3(aStretch, 1.0, 1.0/aStretch), 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uOasisShallow;
      uniform vec3 uSunColor;
      uniform vec3 uGlowColor;
      varying float vLife;
      varying vec3 vLocal;
      void main() {
        if (vLife <= 0.001) discard;
        float rr = length(vLocal.xz);
        float ang = atan(vLocal.z, vLocal.x);
        float wob = sin(ang * 5.0 + vLocal.x * 3.0 + uTime * 1.2) * 0.035 + sin(ang * 9.0 - uTime * 0.8) * 0.018;
        float band = smoothstep(0.0, 0.10, rr - (0.68 + wob)) * smoothstep(0.0, 0.12, (1.0 + wob) - rr);
        float dash = 0.55 + 0.45 * smoothstep(-0.35, 0.25, sin(ang * 11.0 + uTime * 0.7 + rr * 5.0));
        float foam = 0.85 + 0.15 * sin(ang * 3.0 + uTime * 1.6 + rr * 14.0);
        vec3 col = mix(uOasisShallow * 1.35, uSunColor, 0.55) + uGlowColor * 0.18;
        float alpha = band * dash * foam * vLife * 0.78;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Golden pollen motes (day / dusk) that become turquoise fireflies at night. */
function createPollenMaterial(U, pixelRatio) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uPixelRatio: { value: pixelRatio },
      uPlayerLocal: { value: new THREE.Vector3(0, 0, 0) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec3 uPlayerLocal;
      attribute vec3 aAnchor;
      attribute vec3 aSeed;
      attribute float aKind;
      varying float vTwinkle;
      varying float vKind;
      void main() {
        vKind = aKind;
        float t = uTime * (0.35 + aSeed.x * 0.4);
        vec3 p = aAnchor;
        float rad = 0.55 + aSeed.y * 1.5;
        p.x += sin(t * (0.6 + aSeed.z) + aSeed.x * 20.0) * rad + sin(t * 0.23 + aSeed.y * 9.0) * rad * 0.6;
        p.z += cos(t * (0.5 + aSeed.x) + aSeed.z * 17.0) * rad + cos(t * 0.19 + aSeed.x * 5.0) * rad * 0.6;
        p.y += sin(t * (0.75 + aSeed.y * 0.5) + aSeed.z * 13.0) * (0.35 + aSeed.x * 0.6) + sin(uTime * 0.4 + aSeed.y * 30.0) * 0.25;

        // Startled lazily away when the hover-skiff glides through
        vec3 dp = p - uPlayerLocal;
        float dl = length(dp);
        p += normalize(dp + vec3(0.001)) * smoothstep(4.5, 0.5, dl) * 0.9;

        vTwinkle = 0.55 + 0.45 * sin(uTime * (1.2 + aSeed.z * 1.8) + aSeed.x * 40.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.6 + aKind * 1.3 + aSeed.y * 1.6) * uPixelRatio * (90.0 / max(1.0, -mv.z)), 1.5, 22.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uGlowColor;
      uniform vec3 uLanternGlow;
      uniform vec3 uTealAccent;
      uniform float uStarOpacity;
      varying float vTwinkle;
      varying float vKind;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.02, d);
        float glow = smoothstep(0.5, 0.14, d);
        float night = smoothstep(0.45, 0.9, uStarOpacity);
        vec3 dayCol = mix(mix(uGlowColor, uLanternGlow, 0.35 + vKind * 0.3), vec3(1.0, 0.95, 0.8), 0.2);
        vec3 nightCol = mix(uTealAccent, uGlowColor, 0.45 + vKind * 0.2) * 1.25;
        vec3 col = mix(dayCol, nightCol, night);
        float boost = mix(0.72, 1.0, night);
        float alpha = (glow * 0.55 + core * core * 0.85) * vTwinkle * boost;
        gl_FragColor = vec4(col * (0.9 + core * 0.9), alpha);
      }
    `,
  });
}

// ============================================================================
//  MAIN FACTORY
// ============================================================================
export function createOasisFoliage(scene, shared, excludeFromOutlines, mats) {
  const oasis = LANDMARKS.oasis;
  const exclude = Array.isArray(excludeFromOutlines) ? excludeFromOutlines : [];
  const U = makeUniformRefs(shared);
  const rng = makeRng(0x5eed0a51);
  const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  // ---- Material contract with safe internal fallbacks ----------------------
  const matBank = mats || {};
  const M = {
    bark:
      matBank.bark ||
      createMoebiusMaterial(U, {
        lightUniform: 'uStoneLight',
        shadowUniform: 'uTerracottaShadow',
        tint: '#d9c0a8',
        shadowTint: '#8f7282',
        rimStrength: 0.2,
        hatchMult: 1.15,
      }),
    foliage:
      matBank.foliage ||
      createMoebiusMaterial(U, {
        lightUniform: 'uFoliageLight',
        shadowUniform: 'uFoliageShadow',
        rimStrength: 0.3,
        hatchMult: 0.85,
        doubleSided: true,
      }),
    tealBanner:
      matBank.tealBanner ||
      createMoebiusMaterial(U, {
        lightUniform: 'uTealAccent',
        shadowUniform: 'uFoliageShadow',
        rimStrength: 0.32,
        hatchMult: 0.6,
        windStrength: 0.64,
        windFreq: 2.6,
        doubleSided: true,
      }),
    lantern:
      matBank.lantern ||
      createMoebiusMaterial(U, {
        lightUniform: 'uLanternGlow',
        shadowUniform: 'uBrassColor',
        emissive: 0.92,
        hatchMult: 0.0,
        rimStrength: 0.4,
      }),
  };
  // Note: mats.teal / mats.stoneWarm are accepted in the contract; our custom
  // palette-synced shaders supersede them for micro-flora, while bark/foliage
  // keep the world's Moebius cel material for crisp ink cohesion.
  void matBank.teal;
  void matBank.stoneWarm;

  const group = new THREE.Group();
  group.name = 'OasisFoliageCinema';
  group.position.set(oasis.x, 0, oasis.z);
  if (scene) scene.add(group);

  const dummy = new THREE.Object3D();
  const treePositions = [];
  const treeDatas = [];
  const proceduralBarkMeshes = [];

  // Shared palette-synced materials
  const canopyLeafMat = createCanopyLeafMaterial(U);
  const fallingLeafMat = createFallingLeafMaterial(U);
  const tendrilMat = createTendrilMaterial(U);
  const coreMat = createCanopyCoreMaterial(U);
  const fernMat = createFernMaterial(U);
  const padMat = createLilyPadMaterial(U);
  const blossomMat = createLilyBlossomMaterial(U);

  const leafGeoBase = createBotanicalLeafGeometry();
  const budGeo = new THREE.OctahedronGeometry(1, 0);
  const tend = { pos: [], uv: [], glow: [], phase: [] };
  const corePlacements = [];

  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _v3 = new THREE.Vector3();
  const _q1 = new THREE.Quaternion();
  const _q2 = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _n3 = new THREE.Vector3();

  // --------------------------------------------------------------------------
  //  1. SCULPTED MOEBIUS UMBRELLA GIANT TREES
  // --------------------------------------------------------------------------
  for (let ti = 0; ti < TREE_COUNT; ti++) {
    const slot = TREE_SLOTS[ti];
    const angDeg = slot[0] + (rng() - 0.5) * 4.0;
    const ang = (angDeg * Math.PI) / 180;
    const rad = slot[1] + (rng() - 0.5) * 1.6;
    const lx = Math.cos(ang) * rad;
    const lz = Math.sin(ang) * rad;
    const worldX = oasis.x + lx;
    const worldZ = oasis.z + lz;
    const wy = getTerrainHeight(worldX, worldZ);
    const scale = randRange(rng, 0.88, 1.24);
    const treeBase = new THREE.Vector3(lx, wy - 0.28, lz);
    const barkGeos = [];
    const anchors = [];

    // ---- Fluted, leaning trunk -------------------------------------------
    const H = randRange(rng, 7.8, 10.6) * scale;
    const leanMag = randRange(rng, 1.6, 3.0) * scale;
    const leanX = -Math.cos(ang) * leanMag + (rng() - 0.5) * 1.0 * scale;
    const leanZ = -Math.sin(ang) * leanMag + (rng() - 0.5) * 1.0 * scale;
    const trunkPts = [
      new THREE.Vector3(0, -0.65, 0),
      new THREE.Vector3(leanX * 0.14 + 0.28 * scale * Math.sin(ti * 1.7), H * 0.3, leanZ * 0.14 + 0.28 * scale * Math.cos(ti * 2.3)),
      new THREE.Vector3(leanX * 0.42, H * 0.58, leanZ * 0.42),
      new THREE.Vector3(leanX * 0.74, H * 0.83, leanZ * 0.74 + 0.22 * scale * Math.sin(ti * 1.1)),
      new THREE.Vector3(leanX, H, leanZ),
    ];
    const trunkBaseR = 0.5 * scale;
    const trunkPhase = rng() * 10;
    const trunk = createSculptedTube(trunkPts, 22, 14, (u, a) => {
      const taper = 1 - 0.7 * Math.pow(u, 0.85);
      const flare = 1 + 0.92 * Math.exp(-u * 7.0) + 0.18 * Math.exp(-u * 2.0);
      const flute =
        1 +
        0.135 * Math.sin(a * 7 + u * 9.5 + trunkPhase) +
        0.055 * Math.sin(a * 3 - u * 16 + trunkPhase * 2.0) +
        0.03 * Math.sin(a * 11 + u * 22 + trunkPhase);
      const gnarl = 1 + 0.06 * Math.sin(u * 13 + trunkPhase);
      return trunkBaseR * taper * flare * flute * gnarl;
    });
    barkGeos.push(trunk.geo);
    const trunkCurve = trunk.curve;

    // ---- Exposed flaring root buttresses gripping damp earth --------------
    const rootCount = 5;
    const rootPhase = rng() * Math.PI * 2;
    for (let k = 0; k < rootCount; k++) {
      const ra = rootPhase + (k / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const ca = Math.cos(ra);
      const sa = Math.sin(ra);
      const reach = randRange(rng, 2.1, 3.2) * scale;
      const bend = (rng() - 0.5) * 0.9;
      const rPts = [
        new THREE.Vector3(ca * 0.16 * scale, 1.55 * scale, sa * 0.16 * scale),
        new THREE.Vector3(ca * reach * 0.34 - sa * bend * 0.3, 0.92 * scale, sa * reach * 0.34 + ca * bend * 0.3),
        new THREE.Vector3(ca * reach * 0.66 + sa * bend * 0.25, 0.38 * scale, sa * reach * 0.66 - ca * bend * 0.25),
        new THREE.Vector3(ca * reach, -0.42 * scale, sa * reach),
      ];
      const r0 = randRange(rng, 0.3, 0.4) * scale;
      const root = createSculptedTube(rPts, 12, 7, (u, a) => {
        const tR = r0 * (1.0 - 0.82 * u) + 0.04 * scale;
        const ridge = 1 + 0.1 * Math.sin(a * 5 + u * 6 + k * 1.7) - 0.1 * Math.max(0, (u - 0.55) / 0.45) * Math.sin(a * 3 + k);
        return tR * ridge;
      });
      barkGeos.push(root.geo);
    }

    // ---- Branch bough lattice --------------------------------------------
    const top = trunkCurve.getPointAt(1.0);
    const canopyCenter = new THREE.Vector3(top.x, top.y + 1.25 * scale, top.z);
    const canopyR = randRange(rng, 4.5, 5.4) * scale;

    const addCurveAnchors = (curve, t0, t1, count, sizeMul, outward) => {
      const pt = new THREE.Vector3();
      const tn = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        const t = clamp(lerp(t0, t1, (i + rng() * 0.85) / count), 0.02, 0.995);
        curve.getPointAt(t, pt);
        curve.getTangentAt(t, tn);
        const dir = new THREE.Vector3(
          tn.x * 0.55 + outward.x * 0.35 + (rng() - 0.5) * 0.9,
          0.28 + (rng() - 0.5) * 1.1 - 0.25 * t,
          tn.z * 0.55 + outward.z * 0.35 + (rng() - 0.5) * 0.9
        ).normalize();
        anchors.push({
          p: new THREE.Vector3(
            pt.x + (rng() - 0.5) * 0.46,
            pt.y + (rng() - 0.5) * 0.46 + 0.08,
            pt.z + (rng() - 0.5) * 0.46
          ),
          dir,
          sizeMul: sizeMul * randRange(rng, 0.8, 1.2),
        });
      }
    };

    const primaryCount = rng() < 0.35 ? 7 : 6;
    const primaryAz0 = rng() * Math.PI * 2;
    for (let b = 0; b < primaryCount; b++) {
      const az = primaryAz0 + (b / primaryCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
      const ca = Math.cos(az);
      const sa = Math.sin(az);
      const uS = clamp(0.6 + (b % 3) * 0.1 + (rng() - 0.5) * 0.06, 0.5, 0.95);
      const S = trunkCurve.getPointAt(uS);
      const L = canopyR * randRange(rng, 0.82, 1.06);
      const perp = (rng() - 0.5) * 1.1 * scale;
      const hEnd = canopyCenter.y + (rng() - 0.5) * 0.85 * scale - 0.15 * scale;
      const E = new THREE.Vector3(S.x + ca * L - sa * perp, hEnd, S.z + sa * L + ca * perp);
      const dy = E.y - S.y;
      const p1 = new THREE.Vector3(
        S.x + ca * L * 0.24 - sa * perp * 0.15,
        S.y + dy * 0.52 + 0.22 * scale,
        S.z + sa * L * 0.24 + ca * perp * 0.15
      );
      const p2 = new THREE.Vector3(
        S.x + ca * L * 0.64 - sa * perp * 0.8,
        S.y + dy * 0.94 + 0.16 * scale,
        S.z + sa * L * 0.64 + ca * perp * 0.8
      );
      const r0 = randRange(rng, 0.21, 0.28) * scale * (0.85 + 0.15 * (1 - uS));
      const branch = createSculptedTube([S, p1, p2, E], 11, 7, (u, a) => {
        const r = r0 * Math.pow(1 - u, 0.72) * 0.92 + 0.045 * scale;
        return r * (1 + 0.075 * Math.sin(a * 5 + u * 7 + b));
      });
      barkGeos.push(branch.geo);
      const outPrimary = new THREE.Vector3(ca, 0, sa);
      addCurveAnchors(branch.curve, 0.42, 1.0, 6, 1.0, outPrimary);

      // Secondary forked limbs
      for (let k = 0; k < 2; k++) {
        const uf = k === 0 ? randRange(rng, 0.46, 0.56) : randRange(rng, 0.74, 0.86);
        const F = branch.curve.getPointAt(uf);
        const sideSign = (b + k) % 2 === 0 ? 1 : -1;
        const az2 = az + sideSign * randRange(rng, 0.4, 0.72);
        const ca2 = Math.cos(az2);
        const sa2 = Math.sin(az2);
        const L2 = L * randRange(rng, 0.4, 0.56) * (1.12 - uf * 0.32);
        const eY = Math.min(canopyCenter.y + 0.9 * scale, F.y + randRange(rng, -0.25, 0.7) * scale);
        const E2 = new THREE.Vector3(F.x + ca2 * L2, eY, F.z + sa2 * L2);
        const m1 = new THREE.Vector3(
          F.x + ca2 * L2 * 0.42,
          F.y + (E2.y - F.y) * 0.62 + 0.18 * scale,
          F.z + sa2 * L2 * 0.42
        );
        const r02 = randRange(rng, 0.085, 0.115) * scale;
        const sec = createSculptedTube([F, m1, E2], 8, 6, (u, a) => {
          const r = r02 * Math.pow(1 - u, 0.7) + 0.022 * scale;
          return r * (1 + 0.07 * Math.sin(a * 4 + u * 6 + k * 2.1));
        });
        barkGeos.push(sec.geo);
        addCurveAnchors(sec.curve, 0.3, 1.0, 6, 0.95, new THREE.Vector3(ca2, 0, sa2));

        // Fine twig sub-branches peeking through when looking up
        for (let tw = 0; tw < 2; tw++) {
          const utf = tw === 0 ? randRange(rng, 0.42, 0.58) : randRange(rng, 0.78, 0.95);
          const T0 = sec.curve.getPointAt(utf);
          const az3 = az2 + (tw === 0 ? -sideSign : sideSign) * randRange(rng, 0.5, 0.95) + (rng() - 0.5) * 0.3;
          const ca3 = Math.cos(az3);
          const sa3 = Math.sin(az3);
          const L3 = randRange(rng, 0.85, 1.55) * scale * (1.2 - utf * 0.35);
          const E3 = new THREE.Vector3(T0.x + ca3 * L3, T0.y + randRange(rng, -0.55, 0.35) * scale, T0.z + sa3 * L3);
          const tm = new THREE.Vector3(T0.x + ca3 * L3 * 0.5, T0.y + (E3.y - T0.y) * 0.45 + 0.14 * scale, T0.z + sa3 * L3 * 0.5);
          const twig = createSculptedTube([T0, tm, E3], 5, 4, (u) => 0.038 * scale * (1 - 0.82 * u) + 0.008 * scale);
          barkGeos.push(twig.geo);
          addCurveAnchors(twig.curve, 0.2, 1.0, 4, 0.92, new THREE.Vector3(ca3, 0, sa3));
        }
      }
    }

    // ---- Umbrella shell scatter anchors (airy dome silhouette) ------------
    const shellCount = 88;
    for (let s = 0; s < shellCount; s++) {
      const sa = rng() * Math.PI * 2;
      const rr = canopyR * (0.3 + 0.72 * Math.sqrt(rng()));
      const rimT = rr / canopyR;
      const yOff = (0.78 - 0.9 * rimT * rimT) * scale + (rng() - 0.5) * 0.75 * scale;
      const p = new THREE.Vector3(
        canopyCenter.x + Math.cos(sa) * rr,
        canopyCenter.y + yOff,
        canopyCenter.z + Math.sin(sa) * rr
      );
      const dir = new THREE.Vector3(
        Math.cos(sa) * 0.6 + (rng() - 0.5) * 0.8,
        0.25 + (rng() - 0.5) * 0.9 - 0.3 * rimT,
        Math.sin(sa) * 0.6 + (rng() - 0.5) * 0.8
      ).normalize();
      anchors.push({ p, dir, sizeMul: randRange(rng, 0.85, 1.2) * (1.0 - 0.15 * rimT) });
    }

    // ---- Merge bark pieces into one mesh per tree -------------------------
    const barkMesh = new THREE.Mesh(mergeGeometryList(barkGeos), M.bark);
    barkMesh.position.copy(treeBase);
    barkMesh.castShadow = true;
    barkMesh.receiveShadow = true;
    barkMesh.userData.inkScale = 0.78;
    barkMesh.name = `OasisGiantTree_${ti}`;
    group.add(barkMesh);
    proceduralBarkMeshes.push(barkMesh);
    for (const g of barkGeos) g.dispose();

    // ---- Convert anchors to foliage-group local coordinates ---------------
    let maxR = canopyR;
    for (const a of anchors) {
      a.p.add(treeBase);
      const hr = Math.hypot(a.p.x - (canopyCenter.x + treeBase.x), a.p.z - (canopyCenter.z + treeBase.z));
      if (hr > maxR) maxR = hr;
    }
    const ccLocal = new THREE.Vector3(canopyCenter.x + treeBase.x, canopyCenter.y + treeBase.y, canopyCenter.z + treeBase.z);
    maxR = Math.max(maxR + 0.55, canopyR);
    const treeData = {
      base: treeBase,
      cc: ccLocal,
      canopyR: maxR,
      scale,
      anchors,
      worldX,
      worldZ,
      groundWorldY: wy,
      burstCool: 0,
    };
    treeDatas.push(treeData);
    treePositions.push({
      x: worldX,
      y: wy,
      z: worldZ,
      canopyY: ccLocal.y,
      canopyRadius: maxR,
      scale,
    });

    // ---- Translucent inner canopy cores (soft inner mass, no domes!) ------
    for (let c = 0; c < CORE_CLUSTERS_PER_TREE; c++) {
      const a = anchors[(rng() * anchors.length) | 0];
      const pos = new THREE.Vector3().copy(a.p).addScaledVector(a.dir, -0.55 * scale);
      pos.x = lerp(pos.x, ccLocal.x, c === 0 ? 0.75 : 0.28);
      pos.z = lerp(pos.z, ccLocal.z, c === 0 ? 0.75 : 0.28);
      pos.y += (c === 0 ? 0.15 : -0.3) * scale;
      const r = randRange(rng, 0.85, 1.42) * scale;
      corePlacements.push({
        pos,
        rot: [rng() * 0.5, rng() * 6.283, rng() * 0.5],
        scale: [r * 1.25, r * 0.62, r * 1.15],
        tint: [0.78 + rng() * 0.12, 0.96 + rng() * 0.1, 0.82 + rng() * 0.1],
        phase: rng(),
      });
    }

    // ---- Hanging luminous botanical tendrils + seed pods -------------------
    for (let f = 0; f < TENDRILS_PER_TREE; f++) {
      const fa = (f / TENDRILS_PER_TREE) * Math.PI * 2 + rng() * 0.7;
      const fr = randRange(rng, 1.4, 3.4) * scale * (0.75 + 0.25 * (f % 2));
      const ax = ccLocal.x + Math.cos(fa) * fr;
      const az = ccLocal.z + Math.sin(fa) * fr;
      const ay = ccLocal.y - randRange(rng, 0.15, 0.7) * scale;
      const len = randRange(rng, 2.0, 3.6) * scale;
      const swayAmp = randRange(rng, 0.15, 0.4) * scale;
      const pts = [];
      const tSegs = 5;
      for (let q = 0; q <= tSegs; q++) {
        const t = q / tSegs;
        pts.push(
          new THREE.Vector3(
            ax + Math.sin(t * 3.0 + f * 1.3 + ti) * swayAmp * t + Math.cos(fa) * 0.25 * t,
            ay - len * t,
            az + Math.cos(t * 2.6 + f * 0.7 + ti * 1.7) * swayAmp * t + Math.sin(fa) * 0.25 * t
          )
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const phase = rng();
      const w0 = 0.052 * scale + 0.025;
      const w1 = 0.02 * scale + 0.008;
      pushTendrilRibbon(tend, curve, w0, w1, 10, phase);
      const budTs = f % 3 === 0 ? [0.7, 0.97] : [0.88, 1.0];
      for (let bi = 0; bi < budTs.length; bi++) {
        const tb = budTs[bi];
        const c = curve.getPointAt(clamp(tb, 0.02, 1.0));
        pushTendrilBud(tend, c, (bi === 0 ? 0.13 : 0.19) * scale * 1.08, tb, phase, budGeo);
      }
    }
  }

  // ---- Merged tendril mesh -------------------------------------------------
  const tendrilGeo = new THREE.BufferGeometry();
  tendrilGeo.setAttribute('position', new THREE.Float32BufferAttribute(tend.pos, 3));
  tendrilGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tend.uv, 2));
  tendrilGeo.setAttribute('aGlow', new THREE.Float32BufferAttribute(tend.glow, 1));
  tendrilGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(tend.phase, 1));
  tendrilGeo.computeVertexNormals();
  const tendrilMesh = new THREE.Mesh(tendrilGeo, tendrilMat);
  tendrilMesh.name = 'OasisLuminousTendrils';
  tendrilMesh.frustumCulled = false;
  tendrilMesh.castShadow = false;
  tendrilMesh.receiveShadow = false;
  group.add(tendrilMesh);
  exclude.push(tendrilMesh);
  budGeo.dispose();

  // ---- Inner canopy core InstancedMesh -------------------------------------
  const coreCount = corePlacements.length;
  const coreInst = new THREE.InstancedMesh(createCanopyCoreGeometry(), coreMat, coreCount);
  coreInst.name = 'OasisCanopyCores';
  coreInst.frustumCulled = false;
  coreInst.castShadow = false;
  coreInst.receiveShadow = true;
  coreInst.renderOrder = 2;
  {
    // Keep anisotropic shape in local space so instance matrices stay uniform.
    const coreShape = new THREE.InstancedBufferAttribute(new Float32Array(coreCount * 3), 3);
    coreInst.geometry.setAttribute('aShape', coreShape);
    const coreTint = new Float32Array(coreCount * 3);
    const corePhase = new Float32Array(coreCount);
    for (let i = 0; i < coreCount; i++) {
      const cp = corePlacements[i];
      dummy.position.copy(cp.pos);
      dummy.rotation.set(cp.rot[0], cp.rot[1], cp.rot[2]);
      coreShape.setXYZ(i, cp.scale[0], cp.scale[1], cp.scale[2]);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      coreInst.setMatrixAt(i, dummy.matrix);
      coreTint[i * 3] = cp.tint[0];
      coreTint[i * 3 + 1] = cp.tint[1];
      coreTint[i * 3 + 2] = cp.tint[2];
      corePhase[i] = cp.phase;
    }
    coreInst.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(coreTint, 3));
    coreInst.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(corePhase, 1));
    coreInst.instanceMatrix.needsUpdate = true;
  }
  group.add(coreInst);
  exclude.push(coreInst);

  // --------------------------------------------------------------------------
  //  1b. 4,760 GPU-INSTANCED INDIVIDUAL CANOPY LEAVES
  // --------------------------------------------------------------------------
  // One terrain-conforming batch, independent of the procedural tree visibility switch.
  {
    const xyz = [], uv = [], indices = [];
    const n = 32;
    for (const { cc, canopyR } of treeDatas) {
      const start = xyz.length / 3;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        const u = 2 * i / n - 1, v = 2 * j / n - 1;
        const x = cc.x + u * canopyR, z = cc.z + v * canopyR;
        const h = meadowHeight(oasis.x + x, oasis.z + z);
        xyz.push(x, Math.max(h, OASIS_WATER_LEVEL) + 0.035, z);
        uv.push(u, v);
        if (!i || !j) continue;
        const k = start + j * (n + 1) + i;
        indices.push(k - n - 2, k - 1, k - n - 1, k - 1, k, k - n - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    const pools = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 p, disc;
        void main(){
          p = position.xz;
          disc = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 p, disc;
        uniform float uTime, uStarOpacity;
        uniform vec2 uWindDir;
        uniform vec3 uSunGlow, uSunDir;
        void main(){
          float daylight = (1.-smoothstep(.12,.53,uStarOpacity))*smoothstep(.16,.5,uSunDir.y);
          vec2 q = p - uWindDir * (.28*sin(1.25*uTime + .42*p.y) + .10*uTime);
          q += .23*sin(q.yx*3.2 + uTime*.45);
          float gaps = sin(4.7*q.x + q.y)*cos(6.1*q.y) + .49*sin(dot(q,vec2(8.3,5.2)));
          float a = smoothstep(.24,1.27,gaps)*(1.-smoothstep(.32,1.,length(disc)));
          gl_FragColor = vec4(uSunGlow, .32*a*daylight);
        }`,
    }));
    pools.name = 'OasisDappledSunlight';
    pools.renderOrder = 4;
    group.add(pools);
    exclude.push(pools);
  }

  const leafGeo = leafGeoBase.clone().scale(0.92, 1, 1);
  const leavesInst = new THREE.InstancedMesh(leafGeo, canopyLeafMat, CANOPY_LEAF_COUNT);
  leavesInst.name = 'BotanicalCanopyLeaves';
  leavesInst.frustumCulled = false;
  leavesInst.castShadow = true;
  leavesInst.receiveShadow = true;
  leavesInst.userData.inkScale = 0.3;
  {
    const tintArr = new Float32Array(CANOPY_LEAF_COUNT * 3);
    const phaseArr = new Float32Array(CANOPY_LEAF_COUNT);
    const totalAnchors = treeDatas.reduce((s, td) => s + td.anchors.length, 0);
    let cursor = 0;
    for (let ti = 0; ti < treeDatas.length; ti++) {
      const td = treeDatas[ti];
      const isLast = ti === treeDatas.length - 1;
      const quota = isLast
        ? CANOPY_LEAF_COUNT - cursor
        : Math.min(CANOPY_LEAF_COUNT - cursor, Math.round((CANOPY_LEAF_COUNT * td.anchors.length) / totalAnchors));
      const hLo = td.cc.y - 1.15 * td.scale;
      const hHi = td.cc.y + 1.15 * td.scale;
      for (let i = 0; i < quota; i++) {
        const a = td.anchors[(rng() * td.anchors.length) | 0];
        const px = a.p.x + (rng() - 0.5) * 0.75;
        const py = a.p.y + (rng() - 0.5) * 0.6;
        const pz = a.p.z + (rng() - 0.5) * 0.75;
        dummy.position.set(px, py, pz);
        _v1.set(a.dir.x + (rng() - 0.5) * 0.55, a.dir.y + (rng() - 0.5) * 0.5, a.dir.z + (rng() - 0.5) * 0.55).normalize();
        _q1.setFromUnitVectors(Y_AXIS, _v1);
        _q2.setFromAxisAngle(_v1, rng() * Math.PI * 2);
        dummy.quaternion.copy(_q1).multiply(_q2);
        const size = randRange(rng, 0.72, 1.18) * a.sizeMul * (0.86 + 0.16 * td.scale);
        dummy.scale.setScalar(size);
        dummy.updateMatrix();
        leavesInst.setMatrixAt(cursor, dummy.matrix);

        const hf = clamp((py - hLo) / (hHi - hLo), 0, 1);
        const pick = rng();
        let tr;
        let tg;
        let tb;
        if (pick < 0.34) {
          // sunlit chartreuse-emerald (brighter toward canopy crown)
          tr = 0.86 + 0.24 * hf + rng() * 0.12;
          tg = 1.02 + 0.1 * hf + rng() * 0.06;
          tb = 0.8 - 0.16 * hf + rng() * 0.08;
        } else if (pick < 0.58) {
          // soft sage
          tr = 0.84 + rng() * 0.1;
          tg = 0.98 + rng() * 0.08;
          tb = 0.88 + rng() * 0.1;
        } else if (pick < 0.8) {
          // deep emerald teal
          tr = 0.72 + rng() * 0.12;
          tg = 0.96 + rng() * 0.1;
          tb = 0.86 + rng() * 0.12;
        } else {
          // warm golden-chartreuse accent
          tr = 1.14 + rng() * 0.16;
          tg = 1.04 + rng() * 0.08;
          tb = 0.62 + rng() * 0.12;
        }
        const ao = 0.78 + 0.22 * hf;
        tintArr[cursor * 3] = tr * ao;
        tintArr[cursor * 3 + 1] = tg * ao;
        tintArr[cursor * 3 + 2] = tb * ao;
        phaseArr[cursor] = rng();
        cursor++;
      }
    }
    leavesInst.count = cursor;
    leafGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tintArr, 3));
    leafGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phaseArr, 1));
    leavesInst.instanceMatrix.needsUpdate = true;
  }
  group.add(leavesInst);
  exclude.push(leavesInst);

  // --------------------------------------------------------------------------
  //  3. DAPPLED CANOPY VOLUMETRIC SUNBEAM SHAFTS (28 god-ray beams)
  // --------------------------------------------------------------------------
  const sunbeamGroup = new THREE.Group();
  sunbeamGroup.name = 'OasisCanopySunbeams';
  group.add(sunbeamGroup);
  exclude.push(sunbeamGroup);
  const beams = [];
  {
    let beamIdx = 0;
    for (let ti = 0; ti < treeDatas.length && beamIdx < SUNBEAM_COUNT; ti++) {
      const td = treeDatas[ti];
      for (let k = 0; k < 2 && beamIdx < SUNBEAM_COUNT; k++) {
        const a = rng() * Math.PI * 2;
        // Tucked beneath the foliage (toward the crown skirt) so shafts seep out under the leaves
        const off = td.canopyR * randRange(rng, 0.12, 0.5);
        const bx = td.cc.x + Math.cos(a) * off;
        const bz = td.cc.z + Math.sin(a) * off;
        const treeCanopyY = td.cc.y; // matches treePositions[ti].canopyY for this tree
        const groundW = Math.max(getTerrainHeight(oasis.x + bx, oasis.z + bz), OASIS_WATER_LEVEL);
        const rTop = randRange(rng, 0.5, 0.95) * td.scale;
        const rBot = rTop * randRange(rng, 2.1, 3.0);
        // Pivot at the TOP APEX (local y = 0): the taper body hangs strictly downward to y = -1
        const geo = new THREE.CylinderGeometry(rTop, rBot, 1.0, 24, 1, true);
        geo.translate(0, -0.5, 0);
        const mat = createCanopySunbeamMaterial(U, { seed: rng(), strength: 1.0 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `CanopySunbeam_${beamIdx}`;
        mesh.renderOrder = 6;
        mesh.frustumCulled = true;
        sunbeamGroup.add(mesh);
        beams.push({
          mesh,
          mat,
          treeIndex: ti,
          offAngle: a,
          offFrac: off / td.canopyR,
          rTopBase: rTop / Math.max(td.canopyR, 0.001),
          rBotRatio: rBot / rTop,
          geomRTop: rTop,
          radialScale: 1,
          x: bx,
          z: bz,
          canopyY: treeCanopyY,
          groundY: groundW,
          rTop,
          rBot,
          strength: randRange(rng, 0.8, 1.1),
          flickerPhase: rng() * 6.283,
        });
        beamIdx++;
      }
    }
  }

  // --------------------------------------------------------------------------
  //  4a. 420 INSTANCED OASIS FERN FRONDS & SHORELINE REED CLUSTERS
  // --------------------------------------------------------------------------
  const fernInst = new THREE.InstancedMesh(createFernClusterGeometry(), fernMat, FERN_COUNT);
  fernInst.name = 'OasisFernReeds';
  fernInst.frustumCulled = false;
  fernInst.castShadow = false;
  fernInst.receiveShadow = true;
  fernInst.userData.inkScale = 0.4;
  {
    const tintArr = new Float32Array(FERN_COUNT * 3);
    const phaseArr = new Float32Array(FERN_COUNT);
    let placed = 0;

    const fernShape = new THREE.InstancedBufferAttribute(new Float32Array(FERN_COUNT * 3), 3);
    fernInst.geometry.setAttribute('aShape', fernShape);
    const writeFern = (lx, lz, s, yaw) => {
      const wx = oasis.x + lx;
      const wz = oasis.z + lz;
      const ty = getTerrainHeight(wx, wz);
      dummy.position.set(lx, Math.max(ty, OASIS_WATER_LEVEL - 0.22) - 0.03, lz);
      dummy.rotation.set((rng() - 0.5) * 0.16, yaw, (rng() - 0.5) * 0.16, 'YXZ');
      fernShape.setXYZ(placed, randRange(rng, 0.85, 1.15), 1, randRange(rng, 0.85, 1.15));
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      fernInst.setMatrixAt(placed, dummy.matrix);
      const pick = rng();
      let tr;
      let tg;
      let tb;
      if (pick < 0.5) {
        tr = 0.8 + rng() * 0.12;
        tg = 1.0 + rng() * 0.08;
        tb = 0.8 + rng() * 0.1;
      } else if (pick < 0.82) {
        tr = 0.76 + rng() * 0.1;
        tg = 0.95 + rng() * 0.1;
        tb = 0.86 + rng() * 0.1;
      } else {
        tr = 1.1 + rng() * 0.12;
        tg = 1.02 + rng() * 0.08;
        tb = 0.66 + rng() * 0.1;
      }
      tintArr[placed * 3] = tr;
      tintArr[placed * 3 + 1] = tg;
      tintArr[placed * 3 + 2] = tb;
      phaseArr[placed] = rng();
      placed++;
    };

    // Damp shoreline ring & reeds emerging from the shallows
    const SHORE_TARGET = 232;
    let tries = 0;
    while (placed < SHORE_TARGET && tries < 6000) {
      tries++;
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 21.6, 34.0);
      const lx = Math.cos(a) * rr;
      const lz = Math.sin(a) * rr;
      const wx = oasis.x + lx;
      const wz = oasis.z + lz;
      const ty = getTerrainHeight(wx, wz);
      if (ty < OASIS_WATER_LEVEL - 0.34) continue; // too deep for rooted reeds
      if (ty > 3.4) continue;
      // Keep bridge & pier approaches readable
      if (Math.hypot(lx + 4, lz - 19) < 3.2) continue;
      if (Math.hypot(lx + 22, lz + 4) < 2.8) continue;
      const shoreBoost = 1.0 - smoothstep(24, 34, rr) * 0.25;
      const s = randRange(rng, 0.72, 1.5) * shoreBoost;
      writeFern(lx, lz, s, rng() * Math.PI * 2);
    }

    // Lush fern clumps hugging tree root buttresses
    let treeCursor = 0;
    tries = 0;
    while (placed < FERN_COUNT && tries < 6000) {
      tries++;
      const td = treeDatas[treeCursor % treeDatas.length];
      treeCursor++;
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 0.85, 3.2) * td.scale;
      const lx = td.base.x + Math.cos(a) * rr;
      const lz = td.base.z + Math.sin(a) * rr;
      const ty = getTerrainHeight(oasis.x + lx, oasis.z + lz);
      if (ty < OASIS_WATER_LEVEL - 0.1) continue;
      writeFern(lx, lz, randRange(rng, 0.68, 1.32), rng() * Math.PI * 2);
    }
    // Safety fill if constraints pruned too many
    while (placed < FERN_COUNT) {
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 26, 36);
      writeFern(Math.cos(a) * rr, Math.sin(a) * rr, randRange(rng, 0.7, 1.2), rng() * Math.PI * 2);
    }

    fernInst.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tintArr, 3));
    fernInst.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phaseArr, 1));
    fernInst.instanceMatrix.needsUpdate = true;
  }
  group.add(fernInst);
  exclude.push(fernInst);

  // --------------------------------------------------------------------------
  //  4b. 48 WATER LILY PADS + PINK/CREAM BLOSSOMS IN SHELTERED COVES
  // --------------------------------------------------------------------------
  const lilyPads = [];
  const lilyBlossoms = [];
  {
    const coveAngles = [0.32, 1.18, 2.62, 3.95, 5.08];
    const padQuota = Math.ceil(LILY_PAD_COUNT / coveAngles.length);
    for (let c = 0; c < coveAngles.length && lilyPads.length < LILY_PAD_COUNT; c++) {
      for (let k = 0; k < padQuota && lilyPads.length < LILY_PAD_COUNT; k++) {
        let lx = 0;
        let lz = 0;
        let ok = false;
        for (let tries = 0; tries < 40 && !ok; tries++) {
          const a = coveAngles[c] + (rng() - 0.5) * 0.62;
          const rr = randRange(rng, 6.5, 20.5);
          lx = Math.cos(a) * rr;
          lz = Math.sin(a) * rr;
          if (Math.hypot(lx + 4, lz - 19) < 4.2) continue;
          if (Math.hypot(lx + 22, lz + 4) < 3.6) continue;
          const ty = getTerrainHeight(oasis.x + lx, oasis.z + lz);
          if (ty > OASIS_WATER_LEVEL - 0.35) continue;
          ok = true;
        }
        if (!ok) continue;
        const pad = {
          x: lx,
          z: lz,
          baseY: OASIS_WATER_LEVEL + 0.035,
          yaw: rng() * Math.PI * 2,
          drift: randRange(rng, -0.055, 0.055),
          phase: rng() * Math.PI * 2,
          scale: randRange(rng, 0.55, 1.22),
        };
        lilyPads.push(pad);
        const tintPick = rng();
        pad.tint = [0.8 + tintPick * 0.2, 0.98 + rng() * 0.1, 0.82 + rng() * 0.1];
        pad.phaseSeed = rng();
        if (rng() < 0.64) {
          const oa = rng() * Math.PI * 2;
          const od = rng() * 0.16;
          lilyBlossoms.push({
            padIdx: lilyPads.length - 1,
            offX: Math.cos(oa) * od,
            offZ: Math.sin(oa) * od,
            yaw: rng() * Math.PI * 2,
            dir: rng() < 0.5 ? -1 : 1,
            scale: randRange(rng, 0.62, 0.86),
            tint: rng(),
            phase: rng() * Math.PI * 2,
          });
        }
      }
    }

    // If coves were pruned, top up pads in the safest inner lagoon ring
    while (lilyPads.length < LILY_PAD_COUNT) {
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 5.5, 14.5);
      lilyPads.push({
        x: Math.cos(a) * rr,
        z: Math.sin(a) * rr,
        baseY: OASIS_WATER_LEVEL + 0.035,
        yaw: rng() * Math.PI * 2,
        drift: randRange(rng, -0.055, 0.055),
        phase: rng() * Math.PI * 2,
        scale: randRange(rng, 0.55, 1.15),
        tint: [0.84 + rng() * 0.14, 1.0 + rng() * 0.08, 0.84 + rng() * 0.08],
        phaseSeed: rng(),
      });
    }
  }

  const padGeo = createLilyPadGeometry();
  {
    const padTint = new Float32Array(lilyPads.length * 3);
    const padPhase = new Float32Array(lilyPads.length);
    for (let i = 0; i < lilyPads.length; i++) {
      padTint[i * 3] = lilyPads[i].tint[0];
      padTint[i * 3 + 1] = lilyPads[i].tint[1];
      padTint[i * 3 + 2] = lilyPads[i].tint[2];
      padPhase[i] = lilyPads[i].phaseSeed;
    }
    padGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(padTint, 3));
    padGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(padPhase, 1));
  }
  const padInst = new THREE.InstancedMesh(padGeo, padMat, lilyPads.length);
  padInst.name = 'OasisLilyPads';
  padInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  padInst.frustumCulled = false;
  padInst.castShadow = false;
  padInst.receiveShadow = true;
  group.add(padInst);
  exclude.push(padInst);

  let blossomInst = null;
  if (lilyBlossoms.length > 0) {
    const blossomGeo = createLilyBlossomGeometry();
    const bTint = new Float32Array(lilyBlossoms.length);
    const bGlow = new Float32Array(lilyBlossoms.length);
    const bPhase = new Float32Array(lilyBlossoms.length);
    for (let i = 0; i < lilyBlossoms.length; i++) {
      bTint[i] = lilyBlossoms[i].tint;
      bGlow[i] = 0;
      bPhase[i] = lilyBlossoms[i].phase;
    }
    blossomGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(bTint, 1));
    blossomGeo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(bGlow, 1));
    blossomGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(bPhase, 1));
    blossomInst = new THREE.InstancedMesh(blossomGeo, blossomMat, lilyBlossoms.length);
    blossomInst.name = 'OasisLilyBlossoms';
    blossomInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    blossomInst.frustumCulled = false;
    blossomInst.castShadow = false;
    blossomInst.receiveShadow = false;
    group.add(blossomInst);
  }

  // --------------------------------------------------------------------------
  //  4c. 180 POLLEN / FIREFLY MOTES DANCING BENEATH THE CANOPIES
  // --------------------------------------------------------------------------
  const pollenGeo = new THREE.BufferGeometry();
  {
    const posArr = new Float32Array(POLLEN_COUNT * 3);
    const seedArr = new Float32Array(POLLEN_COUNT * 3);
    const kindArr = new Float32Array(POLLEN_COUNT);
    const baseQuota = Math.floor(POLLEN_COUNT / treeDatas.length);
    let idx = 0;
    for (let ti = 0; ti < treeDatas.length && idx < POLLEN_COUNT; ti++) {
      const td = treeDatas[ti];
      const count = ti < POLLEN_COUNT - baseQuota * treeDatas.length ? baseQuota + 1 : baseQuota;
      for (let k = 0; k < count && idx < POLLEN_COUNT; k++) {
        const a = rng() * Math.PI * 2;
        const rr = td.canopyR * randRange(rng, 0.12, 0.82);
        const px = td.cc.x + Math.cos(a) * rr;
        const pz = td.cc.z + Math.sin(a) * rr;
        const py = lerp(td.groundWorldY + 0.9, td.cc.y + 0.8, rng());
        posArr[idx * 3] = px;
        posArr[idx * 3 + 1] = py;
        posArr[idx * 3 + 2] = pz;
        seedArr[idx * 3] = rng();
        seedArr[idx * 3 + 1] = rng();
        seedArr[idx * 3 + 2] = rng();
        kindArr[idx] = rng() < 0.42 ? 1.0 : 0.0;
        idx++;
      }
    }
    pollenGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    pollenGeo.setAttribute('aAnchor', new THREE.BufferAttribute(posArr, 3));
    pollenGeo.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 3));
    pollenGeo.setAttribute('aKind', new THREE.BufferAttribute(kindArr, 1));
  }
  const pollenMat = createPollenMaterial(U, pixelRatio);
  const pollenPoints = new THREE.Points(pollenGeo, pollenMat);
  pollenPoints.name = 'OasisPollenFireflies';
  pollenPoints.frustumCulled = false;
  pollenPoints.renderOrder = 7;
  group.add(pollenPoints);
  exclude.push(pollenPoints);

  // --------------------------------------------------------------------------
  //  2. REAL-TIME FALLING LEAF PHYSICS (360 detached leaves + 48 ripples)
  // --------------------------------------------------------------------------
  const fallGeo = leafGeoBase.clone().scale(0.95, 1, 1);
  const fallInst = new THREE.InstancedMesh(fallGeo, fallingLeafMat, FALLING_LEAF_COUNT);
  fallInst.name = 'OasisFallingLeaves';
  fallInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fallInst.frustumCulled = false;
  fallInst.castShadow = false;
  fallInst.receiveShadow = false;
  fallInst.userData.inkScale = 0.3;
  group.add(fallInst);
  exclude.push(fallInst);
  fallInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // Ripple ring InstancedMesh (48)
  const rippleGeo = new THREE.RingGeometry(0.78, 1.0, 36, 1);
  rippleGeo.rotateX(-Math.PI / 2);
  const ringLife = new Float32Array(RIPPLE_COUNT);
  const ringLifeAttr = new THREE.InstancedBufferAttribute(ringLife, 1);
  const stretch = new THREE.InstancedBufferAttribute(new Float32Array(RIPPLE_COUNT).fill(1), 1);
  rippleGeo.setAttribute('aStretch', stretch);
  ringLifeAttr.setUsage(THREE.DynamicDrawUsage);
  rippleGeo.setAttribute('aLife', ringLifeAttr);
  const rippleMat = createRippleMaterial(U);
  const rippleInst = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleInst.name = 'OasisWaterRipples';
  rippleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rippleInst.frustumCulled = false;
  rippleInst.castShadow = false;
  rippleInst.receiveShadow = false;
  rippleInst.renderOrder = 3;
  group.add(rippleInst);
  exclude.push(rippleInst);

  const ripples = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    ripples.push({
      active: false,
      age: 0,
      life: 1,
      x: 0,
      z: 0,
      r0: 0.3,
      r1: 2.2,
      yaw: 0,
      stretch: 1,
      seed: rng(),
    });
  }
  let rippleCursor = 0;

  function spawnRipple(worldX, worldZ, scaleR, delay) {
    let pick = -1;
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      if (!ripples[i].active) {
        pick = i;
        break;
      }
    }
    if (pick < 0) {
      pick = rippleCursor % RIPPLE_COUNT;
      rippleCursor++;
    }
    const r = ripples[pick];
    r.active = true;
    r.age = -delay;
    r.life = randRange(rng, 2.4, 3.4) * (0.85 + 0.3 * scaleR);
    r.x = worldX + (rng() - 0.5) * 0.25;
    r.z = worldZ + (rng() - 0.5) * 0.25;
    r.r0 = 0.24 * scaleR;
    r.r1 = randRange(rng, 1.9, 2.9) * scaleR;
    r.seed = rng();
    r.yaw = rng() * Math.PI * 2;
    r.stretch = randRange(rng, 0.88, 1.12);
  }

  // Falling leaf pool
  const FL = [];
  const fallTintPalette = [
    // [r, g, b, weight]  sunlit emerald, golden ochre, honey amber, rose-amber, pale sage-gold
    [0.74, 1.05, 0.74, 0.3],
    [1.52, 1.12, 0.46, 0.24],
    [1.36, 0.86, 0.42, 0.16],
    [1.34, 0.62, 0.56, 0.13],
    [1.15, 1.06, 0.72, 0.17],
  ];
  const fallTintArr = new Float32Array(FALLING_LEAF_COUNT * 3);
  const fallPhaseArr = new Float32Array(FALLING_LEAF_COUNT);
  for (let i = 0; i < FALLING_LEAF_COUNT; i++) {
    const q = rng();
    let acc = 0;
    let chosen = fallTintPalette[0];
    for (let k = 0; k < fallTintPalette.length; k++) {
      acc += fallTintPalette[k][3];
      if (q <= acc) {
        chosen = fallTintPalette[k];
        break;
      }
    }
    const v = randRange(rng, 0.9, 1.1);
    fallTintArr[i * 3] = chosen[0] * v;
    fallTintArr[i * 3 + 1] = chosen[1] * v;
    fallTintArr[i * 3 + 2] = chosen[2] * v;
    fallPhaseArr[i] = rng();
    FL.push({
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      state: 0,
      phase: 0,
      swingDirX: 1,
      swingDirZ: 0,
      swing: 0,
      omega: 2,
      amp: 0.8,
      fallSpeed: 0.9,
      breezePhase: 0,
      yaw: 0,
      flatYaw: 0,
      driftDir: 1,
      scale: 0.45,
      restTimer: 0,
      restDuration: 8,
      fade: 1,
      landQ: new THREE.Quaternion(),
      lastX: 0,
      lastY: 0,
      lastZ: 0,
    });
  }
  fallGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(fallTintArr, 3));
  fallGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(fallPhaseArr, 1));

  const _fallUp = new THREE.Vector3();
  const _landQa = new THREE.Quaternion();
  const _landQb = new THREE.Quaternion();

  function spawnFallingLeaf(leaf, treeIndex, opts) {
    const o = opts || {};
    const ti = treeIndex >= 0 ? treeIndex : (rng() * treeDatas.length) | 0;
    const td = treeDatas[ti % treeDatas.length];
    const anchor = td.anchors[(rng() * td.anchors.length) | 0];
    leaf.x = oasis.x + anchor.p.x + (rng() - 0.5) * 1.3;
    leaf.y = anchor.p.y + (rng() - 0.1) * 0.9;
    leaf.z = oasis.z + anchor.p.z + (rng() - 0.5) * 1.3;
    if (o.aboveWater) {
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 4.5, 17.0);
      leaf.x = oasis.x + Math.cos(a) * rr;
      leaf.z = oasis.z + Math.sin(a) * rr;
      leaf.y = OASIS_WATER_LEVEL + randRange(rng, 1.4, 5.2);
    }
    leaf.vx = o.vx !== undefined ? o.vx : (rng() - 0.5) * 0.9;
    leaf.vy = o.vy !== undefined ? o.vy : randRange(rng, 0.0, 0.4);
    leaf.vz = o.vz !== undefined ? o.vz : (rng() - 0.5) * 0.9;
    leaf.state = 0;
    leaf.phase = rng() * Math.PI * 2;
    const sd = rng() * Math.PI * 2;
    leaf.swingDirX = Math.cos(sd);
    leaf.swingDirZ = Math.sin(sd);
    leaf.swing = rng() * Math.PI * 2;
    leaf.omega = randRange(rng, 1.6, 2.8);
    leaf.amp = randRange(rng, 0.45, 1.15);
    leaf.fallSpeed = randRange(rng, 0.65, 1.25) * (o.burst ? 1.12 : 1.0);
    leaf.breezePhase = rng() * Math.PI * 2;
    leaf.yaw = rng() * Math.PI * 2;
    leaf.flatYaw = rng() * Math.PI * 2;
    leaf.driftDir = rng() < 0.5 ? -1 : 1;
    leaf.scale = randRange(rng, 0.36, 0.62) * (o.scale || 1);
    leaf.restTimer = 0;
    leaf.restDuration = 0;
    leaf.fade = 1;
    leaf.lastX = leaf.x;
    leaf.lastY = leaf.y;
    leaf.lastZ = leaf.z;
    return leaf;
  }

  // Initial fill: canopy leaves + a few already floating / low over the lagoon
  for (let i = 0; i < FALLING_LEAF_COUNT; i++) {
    spawnFallingLeaf(FL[i], -1, i < 24 ? { aboveWater: true } : {});
    if (i >= 26 && i < 42) {
      const lf = FL[i];
      const a = rng() * Math.PI * 2;
      const rr = randRange(rng, 5.0, 16.5);
      lf.x = oasis.x + Math.cos(a) * rr;
      lf.z = oasis.z + Math.sin(a) * rr;
      lf.y = OASIS_WATER_LEVEL + 0.035;
      lf.vx = 0;
      lf.vy = 0;
      lf.vz = 0;
      lf.state = 1;
      lf.restTimer = randRange(rng, 0.2, 5.0);
      lf.restDuration = randRange(rng, 8.0, 14.0);
      lf.flatYaw = rng() * Math.PI * 2;
      lf.driftDir = rng() < 0.5 ? -1 : 1;
      _e.set(0, lf.flatYaw, 0, 'YXZ');
      lf.landQ.setFromEuler(_e);
      spawnRipple(lf.x, lf.z, randRange(rng, 0.8, 1.2), 0);
    }
  }

  let burstCool = 0;
  let fallRespawnCursor = 0;

  function pickRecycleLeaf() {
    for (let k = 0; k < 24; k++) {
      const idx = (fallRespawnCursor + k) % FALLING_LEAF_COUNT;
      if (FL[idx].state !== 0 || FL[idx].fade < 0.6) {
        fallRespawnCursor = (idx + 1) % FALLING_LEAF_COUNT;
        return FL[idx];
      }
    }
    const idx = fallRespawnCursor % FALLING_LEAF_COUNT;
    fallRespawnCursor = (idx + 1) % FALLING_LEAF_COUNT;
    return FL[idx];
  }

  function triggerBurst(td, count, outward) {
    const dx = td.worldX - oasis.x;
    const dz = td.worldZ - oasis.z;
    const dl = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < count; k++) {
      const lf = pickRecycleLeaf();
      const burstV = outward ? outward * randRange(rng, 0.8, 1.8) : 0.6;
      spawnFallingLeaf(lf, treeDatas.indexOf(td), {
        burst: true,
        vx: (dx / dl) * burstV + (rng() - 0.5) * 1.4,
        vz: (dz / dl) * burstV + (rng() - 0.5) * 1.4,
        vy: randRange(rng, -0.2, 0.6),
      });
    }
  }

  // --------------------------------------------------------------------------
  //  PER-FRAME UPDATE
  // --------------------------------------------------------------------------
  const _sunVec = new THREE.Vector3();
  const _upRay = new THREE.Vector3();
  const _qBeam = new THREE.Quaternion();
  const _zeroVel = { x: 0, y: 0, z: 0 };
  const _fallQa = new THREE.Quaternion();
  const _fallQb = new THREE.Quaternion();

  // Shaft orientation convention:
  //   local +Y -> _upRay (back up toward the sun/moon), so local -Y streams DOWN along the light ray.
  //   Geometry top apex is local y = 0; body extends to local y = -1 (scaled to H = 8.5..12.5 m).
  //   Pivot = (bx, canopyY - 0.7 - tiltSag, bz), where tiltSag = rTop * sqrt(1 - upRay.y^2) is the
  //   vertical rise of the tilted top ring. Hence max vertex worldY = canopyY - 0.7 < canopyY ALWAYS.
  function updateSunbeams(elapsed) {
    _sunVec.copy(U.uSunDir.value);
    if (_sunVec.lengthSq() < 1e-6) _sunVec.set(0.4, 0.7, -0.4);
    _sunVec.normalize();

    // Clamp vertical component so downRay.y <= -0.38 (low dusk sun still slants gracefully downward)
    const yMin = 0.38;
    const uy = Math.max(_sunVec.y, yMin);
    const hLen = Math.hypot(_sunVec.x, _sunVec.z) || 1e-4;
    const hTarget = Math.sqrt(Math.max(0, 1 - uy * uy));
    _upRay.set((_sunVec.x / hLen) * hTarget, uy, (_sunVec.z / hLen) * hTarget);
    _qBeam.setFromUnitVectors(Y_AXIS, _upRay);

    const elev = _sunVec.y;
    const sunStrength = 0.72 + 0.28 * smoothstep(0.08, 0.42, elev);
    const horiz = Math.sqrt(Math.max(0, 1 - _upRay.y * _upRay.y));

    for (let i = 0; i < beams.length; i++) {
      const b = beams[i];
      const sag = b.rTop * horiz;
      const pivotY = b.canopyY - 0.7 - sag;
      b.mesh.quaternion.copy(_qBeam);
      b.mesh.position.set(b.x, pivotY, b.z);
      // Downward shaft length 8.5..12.5 m, reaching toward the grass/water surface
      const drop = Math.max(1.0, pivotY - (b.groundY - 0.25));
      const H = clamp(drop / _upRay.y, 8.5, 12.5);
      const rs = b.radialScale || 1;
      b.mesh.scale.set(rs, H, rs);
      const flicker = 0.92 + 0.08 * Math.sin(elapsed * 0.6 + b.flickerPhase);
      b.mat.uniforms.uBeamStrength.value = sunStrength * b.strength * flicker;
    }
  }

  function updateLilies(elapsed) {
    for (let i = 0; i < lilyPads.length; i++) {
      const p = lilyPads[i];
      const bob = Math.sin(elapsed * 0.85 + p.phase) * 0.02 + Math.sin(elapsed * 1.7 + p.phase * 2.0) * 0.008;
      dummy.position.set(p.x, p.baseY + bob, p.z);
      dummy.rotation.set(
        Math.sin(elapsed * 0.7 + p.phase) * 0.035,
        p.yaw + elapsed * p.drift + Math.sin(elapsed * 0.3 + p.phase) * 0.07,
        Math.cos(elapsed * 0.6 + p.phase * 1.4) * 0.03,
        'YXZ'
      );
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      padInst.setMatrixAt(i, dummy.matrix);
    }
    padInst.instanceMatrix.needsUpdate = true;

    if (blossomInst) {
      for (let i = 0; i < lilyBlossoms.length; i++) {
        const b = lilyBlossoms[i];
        const p = lilyPads[b.padIdx];
        const bob = Math.sin(elapsed * 0.85 + p.phase) * 0.02 + Math.sin(elapsed * 1.7 + p.phase * 2.0) * 0.008;
        const tiltX = Math.sin(elapsed * 0.7 + p.phase) * 0.035;
        const tiltZ = Math.cos(elapsed * 0.6 + p.phase * 1.4) * 0.03;
        // Blossom sits on the pad, inheriting the pad's tilt and drift
        const ox = b.offX * p.scale;
        const oz = b.offZ * p.scale;
        const ry = p.yaw + elapsed * p.drift + Math.sin(elapsed * 0.3 + p.phase) * 0.07;
        const cosY = Math.cos(ry);
        const sinY = Math.sin(ry);
        dummy.position.set(
          p.x + ox * cosY + oz * sinY,
          p.baseY + bob + 0.085 * p.scale + Math.abs(tiltX) * 0.1,
          p.z - ox * sinY + oz * cosY
        );
        dummy.rotation.set(tiltX, b.yaw + elapsed * 0.05 * b.dir, tiltZ, 'YXZ');
        dummy.scale.setScalar(p.scale * b.scale);
        dummy.updateMatrix();
        blossomInst.setMatrixAt(i, dummy.matrix);
      }
      blossomInst.instanceMatrix.needsUpdate = true;
    }
  }

  function updateRipples(dt) {
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const r = ripples[i];
      if (!r.active) {
        if (ringLife[i] !== 0) {
          ringLife[i] = 0;
          dummy.position.set(0, OASIS_WATER_LEVEL - 5, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          rippleInst.setMatrixAt(i, dummy.matrix);
        }
        continue;
      }
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        r.active = false;
        ringLife[i] = 0;
        dummy.position.set(0, OASIS_WATER_LEVEL - 5, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        rippleInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      if (k < 0) {
        ringLife[i] = 0;
        dummy.position.set(0, OASIS_WATER_LEVEL - 5, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        rippleInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const e = 1 - Math.pow(1 - k, 2.4);
      const rad = lerp(r.r0, r.r1, e);
      const alpha = Math.pow(1 - k, 1.5) * smoothstep(0, 0.06, k);
      ringLife[i] = alpha;
      dummy.position.set(r.x, OASIS_WATER_LEVEL + 0.045 + i * 0.0002, r.z);
      dummy.rotation.set(0, r.yaw, 0);
      stretch.setX(i, r.stretch);
      dummy.scale.setScalar(rad);
      dummy.updateMatrix();
      rippleInst.setMatrixAt(i, dummy.matrix);
    }
    rippleInst.instanceMatrix.needsUpdate = true;
    ringLifeAttr.needsUpdate = true;
    stretch.needsUpdate = true;
  }

  function updateFallingLeaves(dt, elapsed, playerState) {
    const pp = playerState && playerState.position ? playerState.position : U.uPlayerPos.value;
    const pvel = playerState && playerState.velocity ? playerState.velocity : _zeroVel;
    const hv = Math.hypot(pvel.x, pvel.z);
    const pSpeed = playerState && typeof playerState.speed === 'number' ? Math.max(playerState.speed, hv) : hv;
    const t = elapsed;
    const waterY = OASIS_WATER_LEVEL + 0.035;

    for (let i = 0; i < FALLING_LEAF_COUNT; i++) {
      const p = FL[i];

      // ---- Wake / slipstream from the Traveler's hover-skiff --------------
      let wake = 0;
      {
        const dx = p.x - pp.x;
        const dy = p.y - (pp.y + 0.6);
        const dz = p.z - pp.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 81) {
          const d = Math.sqrt(d2) || 0.001;
          const moveF = clamp(pSpeed / 16, 0.28, 1.0);
          wake = smoothstep(9.0, 2.2, d) * moveF;
        }
      }

      if (p.state === 0) {
        // ---- Aerodynamic pendulum glide, tumble & breeze ------------------
        p.swing += dt * p.omega * (1 + 0.35 * Math.sin(t * 0.6 + p.phase)) * (1 + wake * 1.25);
        p.yaw += dt * (0.7 * Math.sin(p.phase * 3.0 + t * 0.4) + wake * 2.6);

        const bx = 0.55 + 0.3 * Math.sin(t * 0.23 + p.breezePhase) + 0.18 * Math.sin(t * 0.61 + p.phase);
        const bz = 0.16 + 0.25 * Math.cos(t * 0.19 + p.breezePhase * 1.7) + 0.12 * Math.sin(t * 0.47 + p.phase * 2.0);
        const swingVel = Math.cos(p.swing) * p.omega * p.amp;
        const tx = bx + p.swingDirX * swingVel;
        const tz = bz + p.swingDirZ * swingVel * 0.8;
        let ty = -p.fallSpeed * (1.0 + 0.22 * Math.sin(p.swing * 0.5 + p.phase)) + Math.sin(p.swing * 2.0 + p.phase) * 0.14;

        p.vx += (tx - p.vx) * (1 - Math.exp(-2.6 * dt));
        p.vz += (tz - p.vz) * (1 - Math.exp(-2.6 * dt));
        p.vy += (ty - p.vy) * (1 - Math.exp(-3.0 * dt));

        if (wake > 0.01) {
          const dx = p.x - pp.x;
          const dz = p.z - pp.z;
          const dl = Math.hypot(dx, dz) || 0.001;
          const tanX = -dz / dl;
          const tanZ = dx / dl;
          const lift = wake * (11.5 + 6.0 * Math.sin(p.swing * 1.7 + p.phase * 2.0));
          p.vy += lift * dt * 3.6;
          p.vx += (tanX * 7.5 * wake + (dx / dl) * 1.6 * wake) * dt;
          p.vz += (tanZ * 7.5 * wake + (dz / dl) * 1.6 * wake) * dt;
          p.vy += (pp.y + 2.6 - p.y) * wake * 0.6 * dt;
          p.vx += pvel.x * wake * 0.42 * dt;
          p.vz += pvel.z * wake * 0.42 * dt;
        }
        if (p.vy > 7.5) p.vy = 7.5;
        if (p.vy < -4.5) p.vy = -4.5;
        const hs = Math.hypot(p.vx, p.vz);
        if (hs > 11) {
          p.vx *= 11 / hs;
          p.vz *= 11 / hs;
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        // ---- Landing: water vs. sand ---------------------------------------
        const lx = p.x - oasis.x;
        const lz = p.z - oasis.z;
        const rLag = Math.hypot(lx, lz);
        const terrainY = getTerrainHeight(p.x, p.z);
        if (wake < 0.3 && p.y <= waterY && rLag < 33.0 && terrainY < waterY - 0.03) {
          // Settle flat on the lagoon surface, announce with two ripples
          p.state = 1;
          p.y = waterY;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.restTimer = 0;
          p.restDuration = randRange(rng, 7.0, 13.0);
          p.flatYaw = rng() * Math.PI * 2;
          p.driftDir = rng() < 0.5 ? -1 : 1;
          p.fade = 1;
          _e.set(0, p.flatYaw, 0, 'YXZ');
          p.landQ.setFromEuler(_e);
          spawnRipple(p.x, p.z, randRange(rng, 0.85, 1.3), 0);
          spawnRipple(p.x, p.z, randRange(rng, 0.72, 1.12), 0.34);
        } else if (wake < 0.3 && p.y <= terrainY + 0.05) {
          // Rest on sand / grass bank, aligned to the slope
          p.state = 2;
          p.y = terrainY + 0.04;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.restTimer = 0;
          p.restDuration = randRange(rng, 5.0, 9.0);
          p.flatYaw = rng() * Math.PI * 2;
          p.fade = 1;
          terrainNormalXZ(p.x, p.z, _n3);
          _landQa.setFromUnitVectors(Y_AXIS, _n3);
          _landQb.setFromAxisAngle(Y_AXIS, p.flatYaw);
          p.landQ.copy(_landQa).multiply(_landQb);
        } else if (p.y < -6 || rLag > 66) {
          spawnFallingLeaf(p, -1, {});
        }
      } else if (p.state === 1) {
        // ---- Floating on the Emerald Oasis ---------------------------------
        p.restTimer += dt;
        const cx = p.x - oasis.x;
        const cz = p.z - oasis.z;
        const rr = Math.hypot(cx, cz) || 1;
        const swirl = 0.1 * p.driftDir * (0.5 + 0.5 * Math.sin(t * 0.2 + p.phase));
        p.x += ((-cz / rr) * swirl + Math.sin(t * 0.35 + p.phase) * 0.05) * dt;
        p.z += ((cx / rr) * swirl + Math.cos(t * 0.3 + p.phase) * 0.05) * dt;
        p.y = waterY + Math.sin(t * 1.6 + p.phase) * 0.014;
        p.flatYaw += dt * 0.06 * p.driftDir;
        _e.set(Math.sin(t * 1.1 + p.phase) * 0.045, p.flatYaw, Math.cos(t * 0.9 + p.phase) * 0.04, 'YXZ');
        p.landQ.setFromEuler(_e);
        p.fade = 1 - smoothstep(0, 1.3, p.restTimer - p.restDuration);
        if (p.restTimer > p.restDuration + 1.35) {
          spawnFallingLeaf(p, -1, {});
        }
      } else {
        // ---- Resting on sand ------------------------------------------------
        p.restTimer += dt;
        p.y = getTerrainHeight(p.x, p.z) + 0.04;
        p.fade = 1 - smoothstep(0, 1.3, p.restTimer - p.restDuration);
        if (p.restTimer > p.restDuration + 1.35) {
          spawnFallingLeaf(p, -1, {});
        }
      }

      // ---- Compose instance matrix -----------------------------------------
      if (p.state === 0) {
        _e.set(
          Math.sin(p.swing * 1.15 + p.phase) * 0.95,
          p.yaw,
          Math.cos(p.swing * 0.85 + p.phase * 1.3) * 0.85,
          'YXZ'
        );
        _fallQa.setFromEuler(_e);
        _fallQb.copy(_fallQa);
      } else {
        _fallQb.copy(p.landQ);
      }
      const s = Math.max(0.0001, p.scale * p.fade);
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(_fallQb);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      fallInst.setMatrixAt(i, dummy.matrix);
    }
    fallInst.instanceMatrix.needsUpdate = true;

    // ---- Detachment bursts: fast gliding near a canopy, or resonance E pulse
    burstCool -= dt;
    const pulseStrength = U.uPulseStrength.value;
    const pulseRadius = U.uPulseRadius.value;
    const pulseOrigin = U.uPulseOrigin.value;
    const pulseOn = pulseStrength > 0.08;

    for (let ti = 0; ti < treeDatas.length; ti++) {
      const td = treeDatas[ti];
      if (td.burstCool > 0) td.burstCool -= dt;
      if (td.burstCool > 0) continue;

      // Resonance ring sweeping across the tree crown shakes leaves loose
      if (pulseOn) {
        const pd = Math.hypot(td.worldX - pulseOrigin.x, td.worldZ - pulseOrigin.z);
        if (Math.abs(pd - pulseRadius) < 5.5) {
          triggerBurst(td, 3, 1.2);
          td.burstCool = 0.55;
          continue;
        }
      }

      // Fast low pass / glide beside the canopy
      const dx = pp.x - td.worldX;
      const dz = pp.z - td.worldZ;
      const dCanopy = Math.hypot(dx, dz);
      if (dCanopy < td.canopyR + 4.2 && pSpeed > 8.5) {
        triggerBurst(td, 2, 0.8 + pSpeed * 0.05);
        td.burstCool = 0.22;
      }
    }
  }

  function update(dt, elapsed, playerState) {
    const step = clamp(typeof dt === 'number' && isFinite(dt) ? dt : 0.016, 0, 0.05);
    if (U._ownTime) U.uTime.value = elapsed;
    if (U._ownPlayerPos && playerState && playerState.position) U.uPlayerPos.value.copy(playerState.position);

    updateSunbeams(elapsed);
    updateLilies(elapsed);
    updateFallingLeaves(step, elapsed, playerState);
    updateRipples(step);

    // Pollen / firefly player-relative uniform (group-local space)
    pollenMat.uniforms.uPlayerLocal.value.set(
      U.uPlayerPos.value.x - oasis.x,
      U.uPlayerPos.value.y,
      U.uPlayerPos.value.z - oasis.z
    );
  }

  // Prime every dynamic buffer once so the very first rendered frame is alive
  updateSunbeams(0);
  updateLilies(0);
  {
    // initial falling-leaf matrices (no physics step yet)
    updateFallingLeaves(0.0001, 0, null);
    updateRipples(0.0001);
  }

  // Toggle only the procedural trunk/canopy geometry; canopy sunbeams, ferns, lilies,
  // blossoms, pollen, falling leaves and water ripples stay live at all times.
  function setProceduralTreesVisible(visible) {
    const v = Boolean(visible);
    for (const mesh of proceduralBarkMeshes) mesh.visible = v;
    coreInst.visible = v;
    leavesInst.visible = v;
    tendrilMesh.visible = v;
  }

  // Re-anchor the 28 canopy sunbeams and 360 falling-leaf emitters to the exact
  // underside height & radius of externally replaced (sculpted Blender) canopies.
  function updateTreeCanopyAnchors(newAnchors) {
    if (!Array.isArray(newAnchors)) return;
    for (let ti = 0; ti < treeDatas.length && ti < newAnchors.length; ti++) {
      const na = newAnchors[ti];
      if (!na) continue;
      const td = treeDatas[ti];
      const canopyY = Number.isFinite(na.canopyY) ? na.canopyY : td.cc.y;
      const canopyRadius = Number.isFinite(na.canopyRadius) && na.canopyRadius > 0.5
        ? na.canopyRadius
        : td.canopyR;
      const ratio = canopyRadius / Math.max(td.canopyR, 0.001);
      const oldCcY = td.cc.y;
      const cx = td.cc.x;
      const cz = td.cc.z;

      td.cc.y = canopyY;
      td.canopyR = canopyRadius;
      if (treePositions[ti]) {
        treePositions[ti].canopyY = canopyY;
        treePositions[ti].canopyRadius = canopyRadius;
      }

      // Pull the leaf-emitter anchors onto the new canopy skirt, strictly under canopyY.
      for (const a of td.anchors) {
        const oy = a.p.y - oldCcY;
        a.p.x = cx + (a.p.x - cx) * ratio * 0.85;
        a.p.z = cz + (a.p.z - cz) * ratio * 0.85;
        const off = clamp(oy * ratio, -0.55, 0.35);
        a.p.y = canopyY - 1.35 + off;
      }

      // Re-seat sunbeams under the actual sculpted canopy (updateSunbeams keeps max Y = canopyY - 0.7).
      for (let bi = 0; bi < beams.length; bi++) {
        const b = beams[bi];
        if (b.treeIndex !== ti) continue;
        const bx = cx + Math.cos(b.offAngle) * canopyRadius * b.offFrac;
        const bz = cz + Math.sin(b.offAngle) * canopyRadius * b.offFrac;
        b.x = bx;
        b.z = bz;
        b.canopyY = canopyY;
        b.groundY = Math.max(getTerrainHeight(oasis.x + bx, oasis.z + bz), OASIS_WATER_LEVEL);
        b.rTop = b.rTopBase * canopyRadius;
        b.rBot = b.rTop * b.rBotRatio;
        b.radialScale = b.rTop / Math.max(b.geomRTop, 0.0001);
      }
    }
    // Re-seat shafts immediately so the first frame after swapping is already correct.
    updateSunbeams(0);
  }

  let details;
  function attachV3TreeDetails(treeDescriptors) {
    if (details) {
      for (const mesh of details.children) {
        const i = exclude.indexOf(mesh);
        if (i >= 0) exclude.splice(i, 1);
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
      details.userData.maps.forEach(t => t.dispose());
      details.removeFromParent();
      details = null;
    }
    if (!treeDescriptors?.length) return;

    details = new THREE.Group();
    details.name = 'V3RootAndCanopyDetails';
    details.position.copy(group.position).negate();
    group.add(details);
    const random = makeRng(4529);
    const loader = new THREE.TextureLoader();
    const maps = details.userData.maps = ['sandstoneAlbedo','sandstoneNormal','sandstoneRoughness'].map((key,i) => {
      const map = loader.load(V3_TEXTURE_URLS[key]);
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      return map;
    });
    // Local underside samples from the two Blender foliage meshes, inset 38 cm.
    const anchors = [
      [[4.59,6.39,.07],[3.53,5.69,2.13],[.94,5.02,4.69],[-1.54,5.14,3.59],[-3.74,5.77,2.42],[-3.83,5.49,.26],[-3.49,5.79,-2.7],[-.54,5.18,-3.76],[.31,4.68,-4.99],[3.85,5.43,-2.09]],
      [[3.19,8.02,.36],[2.74,8.13,2.08],[.99,8.29,4.05],[-1.19,6.83,3.87],[-4.21,7.38,2.02],[-3.53,7.04,-.08],[-2.86,6.82,-1.93],[-1.07,7.63,-4.59],[1.2,8.22,-4.53],[3.41,8.1,-2.13]]
    ];
    const stones = [], moss = [], vines = [], collar = [];
    function instance(list, x, y, z, angle, size) {
      const o = new THREE.Object3D();
      o.position.set(x,y,z);
      o.rotation.y = angle;
      o.scale.setScalar(size);
      o.updateMatrix();
      list.push(o.matrix);
    }
    treeDescriptors.forEach(({x,y,z,scale:s=1,isTreeB,rotY:a=0}, index) => {
      instance(collar,x,y-.18*s,z,a,1.44*s);
      for (let i=0; i<3+index%2; i++) {
        const b = a + i*1.77 + random()*.5;
        const d = (.98+random()*.6)*s;
        const u = x+Math.cos(b)*d, v = z-Math.sin(b)*d;
        const h = meadowHeight(u,v), size = (.49+random()*.54)*s;
        instance(stones,u,h,v,b,size);
        instance(moss,u,h+.66*size,v,b,size);
        instance(moss,u+.78*size,h,v,b+1,.88*size);
      }
      for (const [u,h,v] of anchors[isTreeB ? 1 : 0]) {
        instance(vines,x+s*(u*Math.cos(a)+v*Math.sin(a)),y+h*s,
          z+s*(v*Math.cos(a)-u*Math.sin(a)),random()*6.28,.6+.8*random());
      }
    });
    function batch(name,geo,opts,list,id,delicate=false) {
      const mesh = new THREE.InstancedMesh(geo,createMoebiusMaterial(U,opts),list.length);
      mesh.userData.surfaceId = id;
      mesh.name = name;
      list.forEach((m,i)=>mesh.setMatrixAt(i,m));
      mesh.receiveShadow = true;
      mesh.castShadow = !delicate;
      if (delicate) exclude.push(mesh);
      details.add(mesh);
    }
    const rock = {map:maps[0],normalMap:maps[1],roughnessMap:maps[2],normalScale:1.35,
      roughness:.86,weathering:.5,vertexColors:true,mapStrength:.55,tint:'#a8bc77',shadowTint:'#84afa0'};
    batch('Root stones',createRootStoneGeometry(),rock,stones,48);
    batch('Earth collar',createRootStoneGeometry().scale(1,.36,1),{...rock,tint:'#a08861'},collar,48);
    const jade = {lightUniform:'uFoliageLight',shadowUniform:'uFoliageShadow',tint:'#d2df83',subsurface:.42};
    const tufts = [];
    for (let i=0;i<18;i++) {
      tufts.push(new THREE.IcosahedronGeometry(1,0).scale(.046,.12+random()*.09,.043)
        .rotateZ(random()-.5).translate(.28*random(),.09,0).rotateY(i*2.4));
    }
    batch('Root moss',mergeGeometryList(tufts),jade,moss,37,true);

    const path = new THREE.CatmullRomCurve3([new THREE.Vector3(),
      new THREE.Vector3(.11,-.63,.08),new THREE.Vector3(-.04,-1.38,.13),new THREE.Vector3(.14,-2,.2)]);
    const stems = [new THREE.TubeGeometry(path,16,.021,5,false)], buds = [];
    for (let i=1;i<=14;i++) {
      const p = path.getPoint(i/14), gold = i%5===0 || i>=13;
      const parts = gold ? buds : stems;
      for(let k=0;k<(gold?3:1);k++) {
        const blade = new THREE.OctahedronGeometry(1).scale(.046,gold?.096:.14,.029)
          .rotateZ(.67).translate(.055,-.064,0).rotateY(i*2.4+k*2.09);
        parts.push(blade.translate(p.x,p.y,p.z));
      }
    }
    // Match bend weights on the stems and buds, keeping the attachments fixed.
    for (const parts of [stems,buds]) {
      const geo = mergeGeometryList(parts);
      const {uv,position} = geo.attributes;
      for (let i=0;i<uv.count;i++) uv.setY(i,-position.getY(i)*.5);
      const gold = parts===buds;
      batch(gold?'Canopy blossoms':'Air vines',geo,{
        ...(gold?{lightUniform:'uStoneLight',tint:'#ffe195',subsurface:.55}:jade),
        windStrength:.15,windFreq:1.8
      },vines,37,true);
    }
    return details;
  }

  return {
    group,
    attachV3TreeDetails,
    treePositions,
    update,
    setProceduralTreesVisible,
    updateTreeCanopyAnchors,
  };
}
