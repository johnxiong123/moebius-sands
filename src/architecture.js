import { approachCourses } from './physics.js';
import * as THREE from 'three';
import { createMoebiusMaterial } from './shaders.js';
import { LANDMARKS, OASIS_WATER_LEVEL, getTerrainHeight } from './terrain.js';

// ============================================================================
// MOEBIUS ARCHITECTURE MICRO-DETAIL LIBRARY
// Chipped-brick geometry, weathered masonry, volumetric sunbeams and the dense
// individual-stone rebuilds of every landmark wonder.
// Everything here is deterministic, self-contained and instanced aggressively.
// ============================================================================

const _UP = new THREE.Vector3(0, 1, 0);
const _AXIS_Z = new THREE.Vector3(0, 0, 1);
const _TMP_V1 = new THREE.Vector3();
const _TMP_V2 = new THREE.Vector3();
const _TMP_V3 = new THREE.Vector3();
const _TMP_Q1 = new THREE.Quaternion();
const _TMP_Q2 = new THREE.Quaternion();
const _TMP_M1 = new THREE.Matrix4();

// Deterministic PRNG
function createRng(seed = 1) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashNoise(a, b = 0, c = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

let _surfaceCounter = 911;
function allocSurfaceId() {
  _surfaceCounter += 1;
  return 0.12 + ((_surfaceCounter * 0.61803398875) % 1) * 0.86;
}

function tagPart(obj, inkScale) {
  obj.userData.surfaceId = allocSurfaceId();
  if (inkScale !== undefined) obj.userData.inkScale = inkScale;
  return obj;
}

function setShadow(obj, cast = true, receive = true) {
  obj.castShadow = cast;
  obj.receiveShadow = receive;
  return obj;
}

function addMesh(parent, geo, mat, { inkScale, cast = true, receive = true, name } = {}) {
  const mesh = new THREE.Mesh(geo, mat);
  tagPart(mesh, inkScale);
  setShadow(mesh, cast, receive);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

// ----------------------------------------------------------------------------
// Small geometry toolkit
// ----------------------------------------------------------------------------
function mergeGeos(geos) {
  const prepared = [];
  let total = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const cnt = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    prepared.push(g);
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const g of prepared) {
    const cnt = g.attributes.position.count;
    pos.set(g.attributes.position.array, off * 3);
    norm.set(g.attributes.normal.array, off * 3);
    uv.set(g.attributes.uv.array, off * 2);
    off += cnt;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function xformGeo(geo, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _TMP_M1.compose(
    _TMP_V1.set(px, py, pz),
    _TMP_Q1.setFromEuler(new THREE.Euler(rx, ry, rz)),
    _TMP_V2.set(sx, sy, sz)
  );
  geo.applyMatrix4(_TMP_M1);
  return geo;
}

// Cached geometry bank (tower builder is invoked five times with identical assets)
const _geoBank = new Map();
function bankGeo(key, make) {
  let g = _geoBank.get(key);
  if (!g) {
    g = make();
    _geoBank.set(key, g);
  }
  return g;
}

// ----------------------------------------------------------------------------
// Instanced batch helper: guarantees every instance matrix is written, sets
// shadow flags, surfaceId and inkScale once, then refreshes bounding volumes.
// ----------------------------------------------------------------------------
class InstBatch {
  constructor(parent, geo, mat, count, opts = {}) {
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    this.capacity = Math.max(1, count);
    this.i = 0;
    this.mesh.count = 0;
    tagPart(this.mesh, opts.inkScale);
    setShadow(this.mesh, opts.cast !== false, opts.receive !== false);
    if (opts.dynamic) this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (opts.name) this.mesh.name = opts.name;
    parent.add(this.mesh);
    this._o = new THREE.Object3D();
  }

  add(px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    if (this.i >= this.capacity) return this;
    const o = this._o;
    o.position.set(px, py, pz);
    o.rotation.set(rx, ry, rz);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    this.mesh.setMatrixAt(this.i++, o.matrix);
    return this;
  }

  addQ(px, py, pz, quat, sx = 1, sy = sx, sz = sx) {
    if (this.i >= this.capacity) return this;
    const o = this._o;
    o.position.set(px, py, pz);
    o.quaternion.copy(quat);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    this.mesh.setMatrixAt(this.i++, o.matrix);
    return this;
  }

  finalize() {
    this.mesh.count = this.i;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.computeBoundingSphere) this.mesh.computeBoundingSphere();
    if (this.mesh.computeBoundingBox) this.mesh.computeBoundingBox();
    return this.mesh;
  }
}

// ============================================================================
// 1. PROCEDURAL CHIPPED / WEATHERED MASONRY BLOCK GEOMETRY
// Real geometric corner chips, chamfered bevel seams, edge notches and
// wind-eroded facets. Non-indexed for crisp faceted Moebius planes.
// ============================================================================
function buildChippedBox(w, h, d, seed = 1, chipLevel = 0.25, segX = 0, segY = 0, segZ = 0) {
  const champ = Math.max(0.015, Math.min(0.95, chipLevel));
  const hero = champ >= 0.42 || Math.max(w, h, d) >= 2.6;
  if (!segX) segX = hero ? 3 : 2;
  if (!segY) segY = 2;
  if (!segZ) segZ = hero ? 3 : 2;

  const geo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ).toNonIndexed();
  const pos = geo.attributes.position;
  const hx = w * 0.5;
  const hy = h * 0.5;
  const hz = d * 0.5;

  // Decide which of the 8 corners are broken off, and how hard.
  const corners = [];
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        const cid = (sx + 1) * 0.5 + ((sy + 1) * 0.5) * 2 + ((sz + 1) * 0.5) * 4;
        const rPick = hashNoise(cid * 3.71 + 1.37, seed * 0.731 + 0.17, cid * 7.13);
        const rAmp = hashNoise(cid * 5.17 + 4.2, seed * 1.113 + 0.4, cid * 2.93);
        const active = rPick < 0.2 + champ * 1.35;
        const amp = active ? (0.09 + rAmp * 0.34) * (0.42 + champ * 0.95) : 0;
        corners.push({ sx, sy, sz, amp });
      }
    }
  }

  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i);
    const oy = pos.getY(i);
    const oz = pos.getZ(i);
    let u = Math.max(-1, Math.min(1, ox / hx));
    let v = Math.max(-1, Math.min(1, oy / hy));
    let t = Math.max(-1, Math.min(1, oz / hz));

    // Quantized coordinates so duplicated (non-indexed) vertices move together
    const qx = Math.round(ox * 400) * 0.0025;
    const qy = Math.round(oy * 400) * 0.0025;
    const qz = Math.round(oz * 400) * 0.0025;

    const bx = Math.abs(u) > 0.999;
    const by = Math.abs(v) > 0.999;
    const bz = Math.abs(t) > 0.999;
    const nb = (bx ? 1 : 0) + (by ? 1 : 0) + (bz ? 1 : 0);

    // Chamfer every edge & corner (beveled mortar seams)
    const bevel = 0.085 + champ * 0.13;
    if (nb >= 2) {
      if (bx) u *= 1 - bevel;
      if (by) v *= 1 - bevel;
      if (bz) t *= 1 - bevel;
    }

    let px = u * hx;
    let py = v * hy;
    let pz = t * hz;

    // Geometric corner chips
    let offX = 0;
    let offY = 0;
    let offZ = 0;
    let sumW = 0;
    for (let c = 0; c < 8; c++) {
      const cn = corners[c];
      if (cn.amp <= 0) continue;
      const dx = Math.abs(u - cn.sx) * 0.5;
      const dy = Math.abs(v - cn.sy) * 0.5;
      const dz = Math.abs(t - cn.sz) * 0.5;
      const dist = Math.max(dx, dy, dz);
      if (dist >= 0.8) continue;
      const wgt = 1 - dist / 0.8;
      const w2 = wgt * wgt;
      offX -= cn.sx * cn.amp * w2 * hx * (0.8 + 0.4 * hashNoise(cn.sx * 3.1 + seed, cn.sy * 2.7, seed + 1));
      offY -= cn.sy * cn.amp * w2 * hy * (0.8 + 0.4 * hashNoise(cn.sx * 1.9 + 2, cn.sy * 4.3 + seed, seed + 2));
      offZ -= cn.sz * cn.amp * w2 * hz * (0.8 + 0.4 * hashNoise(cn.sx * 2.3 + 3, cn.sy * 3.9 + seed, seed + 3));
      sumW += w2;
    }
    if (sumW > 0.0001) {
      const inv = 1 / Math.max(1, sumW);
      px += offX * inv;
      py += offY * inv;
      pz += offZ * inv;
    }

    // Edge notches (small bites along the arrises)
    const nH = hashNoise(qx * 8.13 + seed * 0.21, qy * 6.37 + 1.9, qz * 5.91 + seed * 0.13);
    if (nb >= 2 && nH < 0.14 + champ * 0.55) {
      const amt = (0.03 + 0.09 * champ) * (0.5 + hashNoise(qz * 7.7, qx * 4.1, qy * 9.3 + seed));
      if (bx) px -= Math.sign(u) * amt * hx * 1.4;
      if (by) py -= Math.sign(v) * amt * hy * 1.4;
      if (bz) pz -= Math.sign(t) * amt * hz * 1.4;
    }

    // Wind-eroded surface facets & gentle face pitting
    const eW = (nb <= 1 ? 0.12 : 0.05) * champ;
    px += (hashNoise(qx * 3.17 + 7.7, qy * 2.93 + seed, qz * 4.31 + 1.3) - 0.5) * eW * w;
    py += (hashNoise(qx * 5.31 + 2.2, qy * 3.71 + 2.1 + seed, qz * 1.97 + 0.7) - 0.5) * eW * h * 0.8;
    pz += (hashNoise(qx * 2.73 + 0.9, qy * 4.91 + seed, qz * 6.13 + 5.1) - 0.5) * eW * d;
    if (nb === 1) {
      const fPush = (hashNoise(qx * 4.1 + seed, qy * 5.3 + 0.4, qz * 6.7 + 2.2) - 0.5) * champ * 0.16;
      if (bx) px += Math.sign(u) * fPush * hx;
      if (by) py += Math.sign(v) * fPush * hy * 0.8;
      if (bz) pz += Math.sign(t) * fPush * hz;
    }

    pos.setXYZ(i, px, py, pz);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Procedural weathered stone block with real chipped corners, notched edges,
 * beveled seams and wind-eroded surface facets (never a plain box).
 */
export function buildChippedBrickGeo(w, h, d, seed = 1, chipLevel = 0.25) {
  return buildChippedBox(w, h, d, seed, chipLevel);
}

// Curved wedge voussoir: a chipped block bent around a circle.
// At rotation 0 the arch stone sits at angle 0 (+X axis) around (0,0).
function buildVoussoirGeo(midR, radialThick, arcLen, depth, seed = 1, chip = 0.34) {
  return bankGeo(`vous:${midR.toFixed(2)}:${radialThick}:${arcLen.toFixed(3)}:${depth}:${seed}:${chip}`, () => {
    const g = buildChippedBox(radialThick, arcLen, depth, seed, chip, 2, 3, 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ang = y / midR;
      const rr = midR + x;
      pos.setXYZ(i, Math.cos(ang) * rr, Math.sin(ang) * rr, z);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
}

// Fluted column / drum: CylinderGeometry with real concave flutes carved in.
function buildFlutedColumnGeo(radius = 0.54, height = 7.6, flutes = 10, depth = 0.09, taper = 0.86) {
  const radialSegs = flutes * 4;
  const hSegs = Math.max(2, Math.round(height / 1.1));
  const geo = new THREE.CylinderGeometry(radius * taper, radius, height, radialSegs, hSegs, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const ang = Math.atan2(z, x);
    const f = 1 - depth * (0.5 + 0.5 * Math.cos(ang * flutes));
    pos.setX(i, x * f);
    pos.setZ(i, z * f);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Hanging scalloped / tattered silk tapestry (uv.y: 0 at top mount -> 1 at bottom)
function buildTapestryGeo(length = 5.5, width = 2.3, seed = 1, scallops = 3) {
  const segV = 14;
  const segU = 8;
  const positions = [];
  const uvs = [];
  const indices = [];
  const rng = createRng(Math.round(seed * 7919) + 13);
  const jit = [];
  for (let u = 0; u <= segU; u++) jit.push([rng(), rng()]);
  for (let iv = 0; iv <= segV; iv++) {
    const t = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const hw = width * 0.5 * (1 - 0.1 * t);
      let x = (u - 0.5) * 2 * hw;
      let y = -t * length;
      // gentle swallow-tail taper at the bottom
      if (iv === segV) {
        const sc = Math.abs(Math.sin(u * Math.PI * scallops));
        y += 0.26 * sc;
        // tattered strips: a couple of deeper ragged bites
        if (u > 0.22 && u < 0.3) y += 0.32 * jit[iu][0];
        if (u > 0.64 && u < 0.74) y += 0.24 * jit[iu][1];
        if (u > 0.86) y += 0.2 * jit[iu][0];
      }
      const z = Math.sin(u * Math.PI * 2 + t * 2.6 + seed) * 0.1 * t;
      positions.push(x, y, z);
      uvs.push(u, t);
    }
  }
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Carved leaf wind-catcher (top mount at y = 0, leaf hangs down; uv.y 0 top -> 1 tip)
function buildLeafGeo(width = 0.46, length = 0.86) {
  const geo = new THREE.PlaneGeometry(width, length, 2, 5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y0 = pos.getY(i);
    const t = y0 / length + 0.5; // 0 at bottom tip .. 1 at top mount
    const shape = 0.16 + 0.84 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.75);
    const nx = x * shape;
    const wy = (0.5 - t) * length;
    const z = Math.sin(t * Math.PI) * 0.09 + nx * nx * 0.55;
    pos.setXYZ(i, nx, wy, z);
    uv.setY(i, 1 - t);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Brass lantern / belfry cage: curved ribs + rings, merged into one draw call
function buildCageGeo(radius = 0.26, height = 0.56, ribs = 6, bulge = 0.1, thickness = 0.032) {
  return bankGeo(`cage:${radius}:${height}:${ribs}:${bulge}:${thickness}`, () => {
    const geos = [];
    const h2 = height * 0.5;
    for (let r = 0; r < ribs; r++) {
      const a = (r / ribs) * Math.PI * 2;
      const pts = [];
      for (let s = 0; s <= 5; s++) {
        const t = s / 5;
        const rad = radius + Math.sin(t * Math.PI) * bulge;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, -h2 + t * height, Math.sin(a) * rad));
      }
      geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, thickness, 5, false));
    }
    const ringYs = [-h2, -h2 * 0.35, h2 * 0.35, h2];
    for (let k = 0; k < ringYs.length; k++) {
      const yy = ringYs[k];
      const rad = k === 0 || k === ringYs.length - 1 ? radius : radius + bulge * 0.92;
      const g = new THREE.TorusGeometry(rad, thickness * 1.05, 5, 16);
      g.rotateX(Math.PI / 2);
      g.translate(0, yy, 0);
      geos.push(g);
    }
    return mergeGeos(geos);
  });
}

// Small braided tassel (mount at y = 0, hangs down)
function buildTasselGeo(radius = 0.075, length = 0.34) {
  return bankGeo(`tassel:${radius}:${length}`, () => {
    const g = new THREE.ConeGeometry(radius, length, 6, 1);
    g.translate(0, -length * 0.5, 0);
    return g;
  });
}

// Lathe lotus finial (base at y = 0)
function buildLotusFinialGeo(scale = 1) {
  return bankGeo(`lotus:${scale}`, () => {
    const pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.14, 0.0),
      new THREE.Vector2(0.16, 0.05),
      new THREE.Vector2(0.08, 0.11),
      new THREE.Vector2(0.15, 0.2),
      new THREE.Vector2(0.1, 0.27),
      new THREE.Vector2(0.045, 0.33),
      new THREE.Vector2(0.0, 0.42),
    ].map((p) => new THREE.Vector2(p.x * scale, p.y * scale));
    const g = new THREE.LatheGeometry(pts, 10);
    g.computeVertexNormals();
    return g;
  });
}

// ============================================================================
// FX MATERIALS: sunbeams, translucent wind ribbons, ember sparks
// ============================================================================
function createSunbeamMaterial(shared, { strength = 0.6, phase = 0, colorUniform = 'uSunColor' } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: shared[colorUniform] || shared.uSunColor,
      uStrength: { value: strength },
      uPhase: { value: phase },
      uStarOpacity: shared.uStarOpacity || { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldAxis;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vWorldAxis = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uPhase;
      uniform float uStarOpacity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldAxis;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Steep radial edge feathering: soft centre, fully transparent silhouette
        float facing = abs(dot(N, V));
        float core = pow(facing, 2.5);
        float ends = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        // Painterly vertical light streaks drifting slowly
        float s1 = sin(vUv.x * 31.0 + vUv.y * 5.0 + uTime * 0.22 + uPhase);
        float s2 = sin(vUv.x * 13.0 - vUv.y * 3.0 - uTime * 0.16 + uPhase * 1.7);
        float streaks = 0.74 + 0.26 * s1 * s2;
        float dust = 0.86 + 0.14 * sin(vUv.y * 12.0 + uTime * 0.4 + uPhase);
        float dist = length(cameraPosition - vWorldPos);
        float nearFade = smoothstep(1.5, 8.0, dist);
        // Shimmer when inside / near the canyon, vanish into haze from afar
        float distFade = 1.0 - smoothstep(45.0, 160.0, dist);
        // Extra fade when a shaft is viewed end-on (prevents stacked glare balls)
        float endOn = abs(dot(normalize(vWorldAxis), V));
        float axisFade = 1.0 - 0.82 * endOn * endOn;
        // Daytime/dusk ~0.20 alpha, night ~0.06 alpha (driven by palette stars)
        float night = clamp(uStarOpacity, 0.0, 1.0);
        float alpha = core * ends * streaks * dust * nearFade * distFade * axisFade * uStrength * mix(0.24, 0.07, night);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * (1.06 + 0.1 * streaks), alpha);
      }
    `,
  });
}

function createUpdraftRibbonMaterial(shared, { colorUniform = 'uGlowColor', opacity = 0.5, speed = 1.4 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: shared[colorUniform] || shared.uGlowColor,
      uFogColor: shared.uFogColor || shared.uGlowColor,
      uFogDensity: shared.uFogDensity || { value: 0.004 },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uOpacity;
      uniform float uSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        float flow = fract(vUv.x * 1.4 - uTime * uSpeed * 0.3);
        float streak = smoothstep(0.0, 0.25, flow) * smoothstep(0.85, 0.4, flow);
        float endsFade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        float crossFade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
        float dist = length(cameraPosition - vWorldPos);
        float fogFade = exp(-pow(dist * uFogDensity * 0.8, 1.25));
        float alpha = streak * endsFade * crossFade * uOpacity * fogFade;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * 1.18, alpha);
      }
    `,
  });
}

// Create a sunbeam mesh + record so update() can aim its axis along -sunDir
function addSunbeam(parent, shared, excludeFromOutlines, { anchor, height, rTop, rBottom, strength = 0.62, phase = 0, colorUniform = 'uSunColor' }) {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, height, 22, 6, true);
  const mat = createSunbeamMaterial(shared, { strength, phase, colorUniform });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(anchor);
  mesh.renderOrder = 4;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.userData.surfaceId = allocSurfaceId();
  parent.add(mesh);
  if (excludeFromOutlines) excludeFromOutlines.push(mesh);
  const beam = {
    mesh,
    anchor: anchor.clone(),
    height,
    qInv: parent.quaternion.clone().invert(),
  };
  return beam;
}

function orientSunbeam(beam, shared) {
  const sun = shared.uSunDir.value;
  _TMP_V1.copy(sun).applyQuaternion(beam.qInv);
  if (_TMP_V1.lengthSq() < 1e-6) _TMP_V1.set(0.45, 0.75, -0.25);
  _TMP_V1.normalize();
  if (_TMP_V1.y < 0.22) {
    _TMP_V1.y = 0.22;
    _TMP_V1.normalize();
  }
  beam.mesh.quaternion.setFromUnitVectors(_UP, _TMP_V1);
  beam.mesh.position.copy(beam.anchor).addScaledVector(_TMP_V1, beam.height * 0.5);
}

// Extruded spandrel panel: fills the wall between an arch extrados arc (radius
// rOut around y = cy) and a flat top edge (deck underside). Emitted double-sided
// so it reads cleanly from both faces of the aqueduct.
function buildArchSpandrelGeo(rOut, spanHalf, cy, topY, depth) {
  const N = 20;
  const hz = depth * 0.5;
  const bot = [];
  for (let i = 0; i <= N; i++) {
    const x = -spanHalf + (i / N) * spanHalf * 2;
    const y = cy + Math.sqrt(Math.max(0.0001, rOut * rOut - x * x));
    bot.push([x, Math.min(y, topY - 0.04)]);
  }
  const pos = [];
  const tri = (a, b, c) => { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
  const quad2 = (a, b, c, d) => {
    tri(a, b, c); tri(a, c, d);
    tri(a, c, b); tri(a, d, c);
  };
  for (let i = 0; i < N; i++) {
    const x0 = bot[i][0], y0 = bot[i][1];
    const x1 = bot[i + 1][0], y1 = bot[i + 1][1];
    for (const sz of [-1, 1]) {
      const z = sz * hz;
      quad2([x0, y0, z], [x1, y1, z], [x1, topY, z], [x0, topY, z]);
    }
    quad2([x0, topY, -hz], [x1, topY, -hz], [x1, topY, hz], [x0, topY, hz]);
  }
  for (const ci of [0, N]) {
    const x = bot[ci][0], y = bot[ci][1];
    quad2([x, y, -hz], [x, topY, -hz], [x, topY, hz], [x, y, hz]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 2. EMERALD OASIS ARCHED STONE FOOTBRIDGE (staggered individual masonry)
//    Centered at local (-4, OASIS_WATER_LEVEL, 19), rotation.y = 0.28,
//    span 24 m, peak 3.3 m above the lagoon.
// ============================================================================
export function buildMasonryOasisBridge(mats, shared, excludeFromOutlines = []) {
  const rng = createRng(7719);
  const group = new THREE.Group();
  group.name = 'MasonryOasisBridge';
  group.position.set(-4, OASIS_WATER_LEVEL, 19);
  group.rotation.y = 0.28;

  const deckY = (x) => 3.3 - 3.6 * (x / 12) * (x / 12);
  const deckSlope = (x) => (-7.2 * x) / 144;
  const bridgeTop = (x) => deckY(x) + 0.09;

  // -------------------------------------------------------------------------
  // Deck slab courses (chipped stone beams following the arch camber)
  // -------------------------------------------------------------------------
  const deckBatch = new InstBatch(group, bankGeo('bridge:deckslab', () => buildChippedBox(1.52, 0.44, 3.9, 71, 0.3)), mats.stoneWarm, 18, { inkScale: 0.62, name: 'bridgeDeckSlabs' });
  for (let i = 0; i < 17; i++) {
    const x = -11.2 + i * 1.4;
    deckBatch.add(x, deckY(x) - 0.24 + (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.015, (rng() - 0.5) * 0.02, Math.atan(deckSlope(x)));
  }
  deckBatch.finalize();

  // -------------------------------------------------------------------------
  // Individual weathered flagstones (staggered rows, corner chips, missing
  // corner fragments scattered as rubble)
  // -------------------------------------------------------------------------
  const flagBatch = new InstBatch(group, bankGeo('bridge:flag', () => buildChippedBox(1.22, 0.18, 1.08, 73, 0.36)), mats.stone, 72, { inkScale: 0.56, name: 'bridgeFlagstones' });
  const rubbleBatch = new InstBatch(group, bankGeo('bridge:rubble', () => buildChippedBox(0.42, 0.16, 0.36, 79, 0.52)), mats.stoneWarm, 36, { inkScale: 0.6, name: 'bridgeCornerFragments' });
  for (let r = 0; r < 17; r++) {
    const xc = -11.2 + r * 1.4;
    const slope = Math.atan(deckSlope(xc));
    const zs = r % 2 === 0 ? [-1.15, 0.0, 1.15] : [-1.2, 0.01, 1.2];
    for (let k = 0; k < 3; k++) {
      const z = zs[k] + (rng() - 0.5) * 0.06;
      if (rng() < 0.09) {
        // Missing corner fragment: only a chipped remnant stays, rubble beside it
        const s = 0.55 + rng() * 0.14;
        flagBatch.add(xc + (rng() - 0.5) * 0.2, bridgeTop(xc) + 0.045, z + (rng() - 0.5) * 0.25, (rng() - 0.5) * 0.1, rng() * 0.5, slope, s * 1.05, s, s * 0.9);
        for (let q = 0; q < 2; q++) {
          rubbleBatch.add(xc + (rng() - 0.5) * 1.0, bridgeTop(xc) + 0.085, z + (rng() - 0.5) * 0.9, rng() * 0.5, rng() * 3.1, rng() * 0.5, 0.7 + rng() * 0.6);
        }
      } else {
        flagBatch.add(
          xc + (rng() - 0.5) * 0.05,
          bridgeTop(xc) + 0.06 + (rng() - 0.5) * 0.03,
          z,
          (rng() - 0.5) * 0.03,
          (rng() - 0.5) * 0.04,
          slope + (rng() - 0.5) * 0.025,
          0.9 + rng() * 0.12,
          1,
          0.9 + rng() * 0.1
        );
      }
    }
  }
  flagBatch.finalize();
  rubbleBatch.finalize();

  // Staggered side curb stones
  const curbBatch = new InstBatch(group, bankGeo('bridge:curb', () => buildChippedBox(1.16, 0.3, 0.42, 83, 0.34)), mats.stoneWarm, 36, { inkScale: 0.6, name: 'bridgeCurbStones' });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 17; i++) {
      if (rng() < 0.07) continue;
      const x = -11.2 + i * 1.4;
      curbBatch.add(x, deckY(x) + 0.12, side * (1.86 + (i % 2 === 0 ? 0 : 0.04)), (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.06, Math.atan(deckSlope(x)) + (rng() - 0.5) * 0.02, 0.94 + rng() * 0.1, 1, 0.9 + rng() * 0.16);
    }
  }
  curbBatch.finalize();

  // Wind-blown sand drifts nestled along the parapet edges
  const driftBatch = new InstBatch(group, bankGeo('bridge:drift', () => new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)), mats.sandstone, 18, { inkScale: 0.66, name: 'bridgeSandDrifts', cast: false });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = -9.8 + i * 2.8 + (rng() - 0.5) * 1.0;
      const z = side * (1.44 + (rng() - 0.5) * 0.1);
      driftBatch.add(x, bridgeTop(x) + 0.05, z, 0, (rng() - 0.5) * 0.4, 0, 0.9 + rng() * 0.6, 0.09 + rng() * 0.08, 0.26 + rng() * 0.13);
    }
  }
  driftBatch.finalize();

  // -------------------------------------------------------------------------
  // Twin segmental arch ribs: 22 individual wedge-shaped chipped voussoirs
  // per side, recessed under the deck, with weathered micro-offsets.
  // -------------------------------------------------------------------------
  const R_IN = 18.25;
  const THICK = 0.62;
  const CY = 2.62 - R_IN; // circle center below the lagoon
  const PHI = Math.asin(11.3 / R_IN);
  const MID_R = R_IN + THICK * 0.5;
  const N_VOUS = 22;
  const VOUS_ARC = (2 * PHI * MID_R) / N_VOUS;
  const vBatch = new InstBatch(group, buildVoussoirGeo(MID_R, THICK, VOUS_ARC, 0.8, 101, 0.4), mats.stoneWarm, N_VOUS * 2, { inkScale: 0.55, name: 'bridgeVoussoirs' });
  const keyBatch = new InstBatch(group, bankGeo('bridge:key', () => buildChippedBox(1.15, 1.3, 0.92, 107, 0.5)), mats.stone, 2, { inkScale: 0.7, name: 'bridgeKeystones' });
  for (const side of [-1, 1]) {
    const z = side * 1.42;
    for (let i = 0; i < N_VOUS; i++) {
      const th = Math.PI * 0.5 + PHI - (i + 0.5) * ((2 * PHI) / N_VOUS);
      const off = (hashNoise(i * 3.3, side * 7.7, 5.1) - 0.5) * 0.06;
      const zJit = (rng() - 0.5) * 0.06;
      vBatch.add(Math.cos(th) * off, CY + Math.sin(th) * off, z + zJit, 0, 0, th + (rng() - 0.5) * 0.02, 0.97 + rng() * 0.06, 1, 1);
    }
    keyBatch.add(0, 2.72, z, 0, 0, 0, 1, 1, 1.05);
  }
  vBatch.finalize();
  keyBatch.finalize();

  // Carved brass keystone medallions on both arch crowns
  for (const side of [-1, 1]) {
    const mg = new THREE.Group();
    mg.position.set(0, 2.98, side * 1.99);
    addMesh(mg, bankGeo('bridge:medDisc', () => { const g = new THREE.CylinderGeometry(0.44, 0.46, 0.16, 16); g.rotateX(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.7 });
    addMesh(mg, bankGeo('bridge:medRing', () => new THREE.TorusGeometry(0.55, 0.075, 7, 22)), mats.brass, { inkScale: 0.7 }).position.z = side * 0.07;
    for (let s = 0; s < 4; s++) {
      const bar = addMesh(mg, bankGeo('bridge:medBar', () => new THREE.BoxGeometry(0.86, 0.075, 0.07)), mats.stoneWarm, { inkScale: 0.7 });
      bar.position.z = side * 0.11;
      bar.rotation.z = (s / 4) * Math.PI;
      if (s === 1 || s === 3) bar.scale.set(0.62, 1, 1);
    }
    group.add(mg);
  }

  // Haunch spandrel infill stones near the springing
  const spandrelBatch = new InstBatch(group, bankGeo('bridge:spandrel', () => buildChippedBox(0.62, 0.5, 0.72, 113, 0.34)), mats.stone, 12, { inkScale: 0.58, name: 'bridgeSpandrelFill' });
  for (const side of [-1, 1]) {
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = sx * (9.6 + k * 0.62);
        const y = Math.min(deckY(x) - 0.48, CY + Math.sqrt(Math.max(0.01, (R_IN + THICK) * (R_IN + THICK) - x * x)) + 0.2);
        spandrelBatch.add(x, y, side * 1.42, 0, (rng() - 0.5) * 0.08, 0, 0.95, 1, 1);
      }
    }
  }
  spandrelBatch.finalize();

  // Transverse stone tie-beams between the twin ribs
  const tieBatch = new InstBatch(group, bankGeo('bridge:tieBeam', () => buildChippedBox(0.5, 0.4, 2.5, 117, 0.32)), mats.stone, 5, { inkScale: 0.6, name: 'bridgeTieBeams' });
  for (const x of [-7.6, -3.8, 0, 3.8, 7.6]) {
    tieBatch.add(x, deckY(x) - 0.56, 0, 0, 0, Math.atan(deckSlope(x)));
  }
  tieBatch.finalize();

  // -------------------------------------------------------------------------
  // Stepped masonry abutments buried into the lagoon banks
  // -------------------------------------------------------------------------
  const abutBatch = new InstBatch(group, bankGeo('bridge:abut', () => buildChippedBox(1.35, 0.62, 0.98, 127, 0.32)), mats.stoneWarm, 60, { inkScale: 0.58, name: 'bridgeAbutmentBlocks' });
  for (const sx of [-1, 1]) {
    for (let c = 0; c < 6; c++) {
      const y = -3.35 + c * 0.66;
      for (let k = 0; k < 4; k++) {
        if (c >= 4 && rng() < 0.08) continue;
        const z = -1.5 + k * 1.0 + (c % 2 ? 0.12 : 0);
        abutBatch.add(sx * (12.05 + c * 0.05) + (rng() - 0.5) * 0.06, y, z, 0, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.03, 0.94 + rng() * 0.1, 1, 0.9 + rng() * 0.12);
      }
    }
  }
  abutBatch.finalize();

  // Stepped stone piers descending deep into the lagoon bed
  const pierBatch = new InstBatch(group, bankGeo('bridge:springPier', () => buildChippedBox(1.95, 1.5, 1.9, 131, 0.34)), mats.stoneWarm, 16, { inkScale: 0.58, name: 'bridgeSpringingPiers' });
  const pierTiers = [
    { y: -2.55, sx: 1.0, sy: 1.0, sz: 1.0 },
    { y: -1.28, sx: 0.86, sy: 0.86, sz: 0.92 },
    { y: -0.42, sx: 0.72, sy: 0.62, sz: 0.84 },
  ];
  for (const sx of [-1, 1]) {
    for (const t of pierTiers) {
      for (const k of [-1, 1]) {
        pierBatch.add(sx * 11.05 + (rng() - 0.5) * 0.05, t.y, k * (0.95 * t.sz), 0, (rng() - 0.5) * 0.05, 0, t.sx, t.sy, t.sz);
      }
    }
  }
  pierBatch.finalize();

  // Iron tie-rings around the piers + damp algae trim & mossy waterline blocks
  const tieRingGeo = bankGeo('bridge:tieRing', () => { const g = new THREE.TorusGeometry(1, 0.075, 6, 22); g.rotateX(Math.PI / 2); return g; });
  for (const sx of [-1, 1]) {
    for (const yy of [-0.18, -1.04]) {
      const ring = addMesh(group, tieRingGeo, mats.brass, { inkScale: 0.76 });
      ring.position.set(sx * 11.05, yy, 0);
      ring.scale.set(0.78, 1, 0.94);
    }
    const endRing = addMesh(group, tieRingGeo, mats.brass, { inkScale: 0.76 });
    endRing.position.set(sx * 12.25, -0.22, 0);
    endRing.scale.set(0.92, 1, 1.72);
  }

  const mossBatch = new InstBatch(group, bankGeo('bridge:mossBlob', () => new THREE.IcosahedronGeometry(1, 1)), mats.foliage, 48, { inkScale: 0.6, name: 'bridgeMossPatches' });
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 14; i++) {
      mossBatch.add(sx * (11.5 + rng() * 1.0), -0.38 + rng() * 0.64, (rng() - 0.5) * 3.4, rng() * 2, rng() * 3, rng(), 0.3 + rng() * 0.3, 0.11 + rng() * 0.12, 0.28 + rng() * 0.26);
    }
    for (let i = 0; i < 8; i++) {
      mossBatch.add(sx * (11.05 + (rng() - 0.5) * 1.1), -0.1 + rng() * 0.36, (rng() - 0.5) * 2.6, rng() * 2, rng() * 3, rng(), 0.24 + rng() * 0.22, 0.1 + rng() * 0.1, 0.24 + rng() * 0.2);
    }
  }
  mossBatch.finalize();
  const algaeBatch = new InstBatch(group, bankGeo('bridge:mossBlob', () => new THREE.IcosahedronGeometry(1, 1)), mats.teal, 20, { inkScale: 0.6, name: 'bridgeAlgaeTrim' });
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      algaeBatch.add(sx * (11.05 + (rng() - 0.5) * 1.2), 0.0 + rng() * 0.05, (rng() - 0.5) * 3.0, 0, rng() * 3, 0, 0.3 + rng() * 0.24, 0.07 + rng() * 0.05, 0.34 + rng() * 0.3);
    }
  }
  algaeBatch.finalize();

  // -------------------------------------------------------------------------
  // Sculpted parapet: staggered chipped ashlar, carved balusters, posts,
  // brass lotus finials, bronze tension rods, rope tassels.
  // -------------------------------------------------------------------------
  const postXs = [-10.8, -8.1, -5.4, -2.7, 0, 2.7, 5.4, 8.1, 10.8];
  const postBatch = new InstBatch(group, bankGeo('bridge:post', () => buildChippedBox(0.44, 1.52, 0.44, 151, 0.38)), mats.stoneWarm, 18, { inkScale: 0.58, name: 'bridgeParapetPosts' });
  const capBatch = new InstBatch(group, bankGeo('bridge:postcap', () => buildChippedBox(0.62, 0.16, 0.62, 157, 0.3)), mats.stone, 18, { inkScale: 0.6 });
  const finialBatch = new InstBatch(group, buildLotusFinialGeo(1.0), mats.brass, 18, { inkScale: 0.72, name: 'bridgeLotusFinials' });
  for (const side of [-1, 1]) {
    for (const x of postXs) {
      const base = deckY(x) + 0.07;
      postBatch.add(x, base + 0.76, side * 1.9, 0, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.015, 1, 1, 1);
      capBatch.add(x, base + 1.58, side * 1.9, 0, (rng() - 0.5) * 0.04, 0);
      finialBatch.add(x, base + 1.66, side * 1.9, 0, rng() * 6.28, 0, 1.05, 1.05, 1.05);
    }
  }
  postBatch.finalize();
  capBatch.finalize();
  finialBatch.finalize();

  const ashlarBatch = new InstBatch(group, bankGeo('bridge:parapetAshlar', () => buildChippedBox(1.3, 0.42, 0.32, 163, 0.36)), mats.stone, 80, { inkScale: 0.55, name: 'bridgeParapetAshlar' });
  for (const side of [-1, 1]) {
    for (let b = 0; b < 8; b++) {
      const xm = (postXs[b] + postXs[b + 1]) * 0.5;
      for (let c = 0; c < 2; c++) {
        for (let k = 0; k < 2; k++) {
          if (rng() < 0.07) continue;
          const xoff = c === 0 ? (k === 0 ? -0.66 : 0.66) : (k === 0 ? -0.44 : 0.44);
          const x = xm + xoff + (rng() - 0.5) * 0.04;
          const base = deckY(x) + 0.07;
          ashlarBatch.add(x, base + 0.24 + c * 0.43, side * 1.9, (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.05, Math.atan(deckSlope(x)) + (rng() - 0.5) * 0.02, c === 1 && k === 0 ? 0.68 : 1.0, 1, 1);
        }
      }
    }
  }
  ashlarBatch.finalize();

  const balusterGeo = bankGeo('bridge:baluster', () => {
    const pts = [
      new THREE.Vector2(0.001, 0), new THREE.Vector2(0.14, 0), new THREE.Vector2(0.14, 0.05),
      new THREE.Vector2(0.085, 0.1), new THREE.Vector2(0.15, 0.24), new THREE.Vector2(0.105, 0.38),
      new THREE.Vector2(0.07, 0.46), new THREE.Vector2(0.115, 0.5), new THREE.Vector2(0.001, 0.52),
    ];
    const g = new THREE.LatheGeometry(pts, 10);
    g.computeVertexNormals();
    return g;
  });
  const balusterBatch = new InstBatch(group, balusterGeo, mats.stone, 64, { inkScale: 0.56, name: 'bridgeBalusters' });
  for (const side of [-1, 1]) {
    for (let b = 0; b < 8; b++) {
      for (const frac of [1 / 3, 2 / 3]) {
        if (rng() < 0.06) continue;
        const x = postXs[b] + (postXs[b + 1] - postXs[b]) * frac;
        balusterBatch.add(x, deckY(x) + 0.25, side * 1.9, 0, rng() * 3, 0, 1, 1.32, 1);
      }
    }
  }
  balusterBatch.finalize();

  // Handrail following the camber + bronze tension rod outside it
  for (const side of [-1, 1]) {
    const railPts = [];
    const rodPts = [];
    for (let s = 0; s <= 28; s++) {
      const x = -11.4 + (s / 28) * 22.8;
      railPts.push(new THREE.Vector3(x, deckY(x) + 1.0, side * 1.9));
      rodPts.push(new THREE.Vector3(x, deckY(x) + 1.17, side * 2.05));
    }
    addMesh(group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 40, 0.085, 7, false), mats.stoneWarm, { inkScale: 0.62, name: 'bridgeHandrail' });
    addMesh(group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rodPts), 40, 0.032, 6, false), mats.brass, { inkScale: 0.75, name: 'bridgeTensionRod' });
  }
  const bracketBatch = new InstBatch(group, bankGeo('bridge:rodBracket', () => new THREE.BoxGeometry(0.1, 0.12, 0.2)), mats.brass, 18, { inkScale: 0.75 });
  for (const side of [-1, 1]) {
    for (const x of postXs) {
      bracketBatch.add(x, deckY(x) + 1.17, side * 1.98, 0, 0, 0);
    }
  }
  bracketBatch.finalize();

  // Hanging rope tassels under the tension rods
  const ropeBatch = new InstBatch(group, bankGeo('bridge:rope', () => new THREE.CylinderGeometry(0.022, 0.022, 0.42, 5)), mats.terracotta, 8, { inkScale: 0.7, name: 'bridgeRopeTassels' });
  const tasselBatch = new InstBatch(group, buildTasselGeo(0.08, 0.34), mats.terracotta, 8, { inkScale: 0.68 });
  const beadBatch = new InstBatch(group, bankGeo('bridge:tasselBead', () => new THREE.SphereGeometry(0.055, 6, 5)), mats.brass, 8, { inkScale: 0.74 });
  for (const side of [-1, 1]) {
    for (const pi of [1, 3, 5, 7]) {
      const x = postXs[pi];
      const top = deckY(x) + 1.15;
      ropeBatch.add(x, top - 0.21, side * 2.06);
      beadBatch.add(x, top - 0.43, side * 2.06);
      tasselBatch.add(x, top - 0.47, side * 2.06, 0, rng() * 2, (rng() - 0.5) * 0.12, 1, 1, 1);
    }
  }
  ropeBatch.finalize();
  tasselBatch.finalize();
  beadBatch.finalize();

  // -------------------------------------------------------------------------
  // 6 intricate brass-caged hanging lanterns with warm glowing flame crystals
  // -------------------------------------------------------------------------
  const lanterns = [];
  const chainGeo = bankGeo('bridge:lanternChain', () => new THREE.CylinderGeometry(0.018, 0.018, 0.3, 6));
  const capConeGeo = bankGeo('bridge:lanternCap', () => { const g = new THREE.ConeGeometry(0.3, 0.22, 8); g.translate(0, 0.39, 0); return g; });
  const finialConeGeo = bankGeo('bridge:lanternFinial', () => { const g = new THREE.ConeGeometry(0.09, 0.24, 6); g.translate(0, -0.4, 0); return g; });
  const flameGeo = bankGeo('bridge:flameCrystal', () => new THREE.OctahedronGeometry(0.13, 0));
  for (const side of [-1, 1]) {
    for (const pi of [1, 4, 7]) {
      const x = postXs[pi];
      const pivot = new THREE.Group();
      pivot.position.set(x, deckY(x) + 1.6, side * 1.9);
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.0, 0),
        new THREE.Vector3(0, 0.22, side * 0.18),
        new THREE.Vector3(0, 0.3, side * 0.44),
        new THREE.Vector3(0, 0.24, side * 0.5),
      ]);
      addMesh(pivot, new THREE.TubeGeometry(armCurve, 10, 0.036, 6, false), mats.brass, { inkScale: 0.75 });
      const swing = new THREE.Group();
      swing.position.set(0, 0.24, side * 0.5);
      pivot.add(swing);
      addMesh(swing, chainGeo, mats.brass, { inkScale: 0.75 }).position.y = -0.15;
      const body = new THREE.Group();
      body.position.y = -0.68;
      swing.add(body);
      addMesh(body, buildCageGeo(0.26, 0.56, 6, 0.1, 0.03), mats.brass, { inkScale: 0.7, name: 'bridgeLanternCage' });
      addMesh(body, capConeGeo, mats.brass, { inkScale: 0.72 });
      addMesh(body, finialConeGeo, mats.brass, { inkScale: 0.72 });
      const flame = addMesh(body, flameGeo, mats.lantern, { inkScale: 0.5, cast: false });
      flame.scale.set(0.85, 2.0, 0.85);
      group.add(pivot);
      lanterns.push({ swing, flame, phase: pi * 1.7 + side * 0.9 });
    }
  }

  function update(dt, elapsed) {
    for (let i = 0; i < lanterns.length; i++) {
      const L = lanterns[i];
      L.swing.rotation.z = Math.sin(elapsed * 1.25 + L.phase) * 0.1 + Math.sin(elapsed * 0.62 + L.phase * 1.7) * 0.05;
      L.swing.rotation.x = Math.cos(elapsed * 1.02 + L.phase * 0.8) * 0.07;
      const p = 1 + 0.1 * Math.sin(elapsed * 6.4 + L.phase) + 0.06 * Math.sin(elapsed * 11.1 + L.phase * 2.3);
      L.flame.scale.set(0.85 * p, 2.0 * p, 0.85 * p);
    }
  }

  return { group, update };
}

// ============================================================================
// 3. FLOATING SUNDIAL AQUEDUCT · 7-ARCH MONUMENT (105, -80)
//    Every pier is clad in staggered rusticated ashlar, five bays carry real
//    voussoir arches, the central bay is a fractured ruin with levitating
//    masonry, and a cinema-grade brass & jade astrolabe hovers inside it.
// ============================================================================
export function buildMasonrySundialAqueduct(mats, shared, excludeFromOutlines = []) {
  const rng = createRng(42611);
  const group = new THREE.Group();
  group.name = 'FloatingSundialAqueduct';
  group.position.set(LANDMARKS.sundial.x, 0, LANDMARKS.sundial.z);
  group.rotation.y = -0.42;

  const cosS = Math.cos(0.42);
  const sinS = Math.sin(0.42);
  const worldXZ = (lx, lz) => ({
    x: LANDMARKS.sundial.x + lx * cosS - lz * sinS,
    z: LANDMARKS.sundial.z + lx * sinS + lz * cosS,
  });

  const archSpan = 13.5;
  const numBays = 7;
  const deckY = 17.8;
  const capCenterY = deckY - 4.8; // 13.0
  const intactBays = [0, 1, 2, 4, 5, 6];

  // Arch geometry constants: segmental stone arches spring directly out of the
  // pier capital tops (cap top y = 13.275) and carry the deck at y = 17.125.
  // Intrados springs at (±5.6, 13.22), crown at y = 16.18, extrados crown 17.03.
  const R_IN = 6.777;
  const THICK = 0.85;
  const CYA = 9.403;
  const BETA = Math.acos(5.6 / R_IN);
  const MID_R = R_IN + THICK * 0.5;
  const R_OUT = R_IN + THICK;
  const N_VOUS = 15;
  const DTH = (Math.PI - 2 * BETA) / N_VOUS;
  const VOUS_ARC = MID_R * DTH * 1.05; // slight overlap => flush tight mortar joints
  const VOUS_DEPTH = 4.05;

  const vousGeo = buildVoussoirGeo(MID_R, THICK, VOUS_ARC, VOUS_DEPTH, 211, 0.4);
  const vousBatch = new InstBatch(group, vousGeo, mats.stoneWarm, N_VOUS * intactBays.length + 8, { inkScale: 0.55, name: 'aqueductVoussoirs' });

  // -------------------------------------------------------------------------
  // PIERS: deeply anchored cores + wrapped rusticated ashlar courses
  // -------------------------------------------------------------------------
  const pierBrickGeo = bankGeo('aqueduct:pierBrick', () => buildChippedBox(1.28, 0.74, 0.58, 213, 0.26));
  const ashlarBatch = new InstBatch(group, pierBrickGeo, mats.stoneWarm, 3200, { inkScale: 0.55, name: 'aqueductAshlarCourses' });
  const plinthBlockGeo = bankGeo('aqueduct:plinthBlock', () => buildChippedBox(1.9, 0.9, 0.92, 223, 0.36));
  const plinthBatch = new InstBatch(group, plinthBlockGeo, mats.sandstone, 420, { inkScale: 0.6, name: 'aqueductPlinthBlocks' });
  const trimBatch = new InstBatch(group, bankGeo('aqueduct:trimBrick', () => buildChippedBox(1.15, 0.52, 0.5, 227, 0.32)), mats.stone, 8 * 10, { inkScale: 0.6, name: 'aqueductCorniceBlocks' });

  for (let p = 0; p <= numBays; p++) {
    const px = (p - numBays / 2) * archSpan;
    const w = worldXZ(px, 0);
    const groundY = getTerrainHeight(w.x, w.z);
    const pierBase = groundY - 10.5; // deeply anchored below every sloping dune corner
    const brickTop = capCenterY - 0.25; // bricks run up into the capital (no seam gap)
    const nCourses = Math.max(8, Math.round((brickTop - pierBase) / 0.78));
    const courseH = (brickTop - pierBase) / nCourses;

    // Dark recessed mortar core (visible through missing bricks)
    const coreH = brickTop - pierBase + 0.6;
    const core = addMesh(group, bankGeo('aqueduct:pierCore', () => new THREE.BoxGeometry(2.16, 1, 3.78)), mats.stone, { inkScale: 0.72, name: 'aqueductPierCore' });
    core.position.set(px, pierBase - 0.3 + coreH * 0.5, 0);
    core.scale.set(1, coreH, 1);

    // Staggered rusticated courses wrapping all four faces
    for (let c = 0; c < nCourses; c++) {
      const y = pierBase + (c + 0.5) * courseH;
      const sy = (courseH * 0.95) / 0.74;
      const even = c % 2 === 0;
      const holeyAllowed = c > 1 && c < nCourses - 2;
      // Front & back faces (z = ±)
      const zSlots = even ? [[-0.65, 0.98], [0.65, 0.98]] : [[-0.96, 0.5], [0, 1.0], [0.96, 0.5]];
      for (const sz of [-1, 1]) {
        for (const [dx, sxm] of zSlots) {
          if (holeyAllowed && rng() < 0.04) continue;
          const poke = (rng() - 0.5) * 0.07;
          ashlarBatch.add(
            px + dx + (rng() - 0.5) * 0.03,
            y,
            sz * (1.84 + poke),
            (rng() - 0.5) * 0.02,
            (rng() - 0.5) * 0.03,
            (rng() - 0.5) * 0.015,
            sxm * (0.95 + rng() * 0.08),
            sy,
            0.96 + rng() * 0.08
          );
        }
      }
      // Side faces (x = ±), rotated 90 degrees
      const xSlots = even ? [[-1.4, 1.0], [0, 1.0], [1.4, 1.0]] : [[-1.56, 0.82], [-0.52, 0.82], [0.52, 0.82], [1.56, 0.82]];
      for (const sx of [-1, 1]) {
        for (const [dz, sxm] of xSlots) {
          if (holeyAllowed && rng() < 0.04) continue;
          const poke = (rng() - 0.5) * 0.07;
          ashlarBatch.add(
            px + sx * (1.04 + poke),
            y,
            dz + (rng() - 0.5) * 0.03,
            (rng() - 0.5) * 0.02,
            Math.PI * 0.5 + (rng() - 0.5) * 0.03,
            (rng() - 0.5) * 0.015,
            sxm * (0.95 + rng() * 0.08),
            sy,
            0.96 + rng() * 0.08
          );
        }
      }
    }

    // Stepped sandstone plinth tiers hugging the dune slope (4 courses,
    // broadest at the bottom so sloping sand never exposes a pier corner)
    for (let t = 0; t < 4; t++) {
      const halfW = 2.48 - t * 0.25;
      const halfD = 3.38 - t * 0.31;
      const yT = groundY - 2.55 + t * 0.9;
      const sFront = (halfW * 0.98) / 1.9;
      for (const sz of [-1, 1]) {
        for (const k of [-1, 1]) {
          if (rng() < 0.05) continue;
          plinthBatch.add(px + k * halfW * 0.49 + (rng() - 0.5) * 0.05, yT + (rng() - 0.5) * 0.03, sz * (halfD - 0.44), 0, (rng() - 0.5) * 0.05, 0, sFront * (0.96 + rng() * 0.08), 1, 0.98 + rng() * 0.06);
        }
      }
      const sSide = (halfD * 0.66) / 1.9;
      for (const sx of [-1, 1]) {
        for (let k = -1; k <= 1; k++) {
          if (rng() < 0.05) continue;
          plinthBatch.add(px + sx * (halfW - 0.44), yT + (rng() - 0.5) * 0.03, k * halfD * 0.65 + (rng() - 0.5) * 0.04, 0, Math.PI * 0.5 + (rng() - 0.5) * 0.05, 0, sSide * (0.96 + rng() * 0.07), 1, 0.98);
        }
      }
    }

    // Pier capital: stone core + chipped cornice blocks
    const cap = addMesh(group, bankGeo('aqueduct:capCore', () => new THREE.BoxGeometry(3.0, 0.55, 5.0)), mats.stone, { inkScale: 0.68, name: 'aqueductPierCapital' });
    cap.position.set(px, capCenterY, 0);
    for (const sz of [-1, 1]) {
      for (const dx of [-1.05, 0, 1.05]) {
        trimBatch.add(px + dx + (rng() - 0.5) * 0.04, capCenterY, sz * 2.34, 0, (rng() - 0.5) * 0.04, 0, 1.02, 1, 1);
      }
    }
    for (const sx of [-1, 1]) {
      for (const dz of [-0.72, 0.72]) {
        trimBatch.add(px + sx * 1.56, capCenterY, dz, 0, Math.PI * 0.5 + (rng() - 0.5) * 0.04, 0, 1.3, 1, 1);
      }
    }
  }
  ashlarBatch.finalize();
  plinthBatch.finalize();
  trimBatch.finalize();

  // -------------------------------------------------------------------------
  // INTACT BAYS: real solid stone arches springing from capital to capital,
  // flush interlocking chipped voussoirs, continuous inner soffit ring,
  // arch-shaped spandrel panels + proud chipped spandrel masonry, decks,
  // paving, broken parapets, drifted sand.
  // -------------------------------------------------------------------------
  const spandrelBrickGeo = bankGeo('aqueduct:spandrelBrick', () => buildChippedBox(0.62, 0.56, 0.5, 233, 0.36));
  const spandrelBatch = new InstBatch(group, spandrelBrickGeo, mats.stoneWarm, 300, { inkScale: 0.56, name: 'aqueductSpandrelFill' });
  const keyStoneBatch = new InstBatch(group, bankGeo('aqueduct:keyStone', () => buildChippedBox(1.06, 1.38, 4.25, 239, 0.48)), mats.terracotta, 6, { inkScale: 0.66, name: 'aqueductTerracottaKeystones' });
  const keyMedalBatch = new InstBatch(group, bankGeo('aqueduct:keyMedal', () => { const g = new THREE.CylinderGeometry(0.42, 0.44, 0.16, 16); g.rotateX(Math.PI / 2); return g; }), mats.brass, 12, { inkScale: 0.72, name: 'aqueductKeyMedallions' });

  const deckMat = mats.stoneWarm;
  const slabGeo = bankGeo('aqueduct:deckSlab', () => new THREE.BoxGeometry(13.95, 1.75, 4.5));
  const trimGeo = bankGeo('aqueduct:deckTrim', () => new THREE.BoxGeometry(13.95, 0.42, 5.0));

  // Continuous inner arch soffit (TubeGeometry along the intrados curve, scaled
  // to arch depth) so there is never a hole between adjacent voussoirs.
  const soffitPts = [];
  for (let s2 = 0; s2 <= 24; s2++) {
    const th = BETA + (s2 / 24) * (Math.PI - 2 * BETA);
    const rr = R_IN + 0.18;
    soffitPts.push(new THREE.Vector3(Math.cos(th) * rr, CYA + Math.sin(th) * rr, 0));
  }
  const soffitGeo = bankGeo('aqueduct:archSoffit', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(soffitPts), 44, 0.38, 8, false));
  // Extruded spandrel panel whose bottom edge follows the arch extrados
  const spandrelPanelGeo = bankGeo('aqueduct:spandrelPanel', () => buildArchSpandrelGeo(R_OUT, 5.54, CYA, 17.12, 2.7));

  const paveBatch = new InstBatch(group, bankGeo('aqueduct:pavingStone', () => buildChippedBox(1.2, 0.16, 1.3, 241, 0.34)), mats.stone, 190, { inkScale: 0.56, name: 'aqueductDeckPaving' });
  const parapetBaseGeo = bankGeo('aqueduct:parapetBase', () => buildChippedBox(2.0, 0.5, 0.48, 251, 0.34));
  const parapetBaseBatch = new InstBatch(group, parapetBaseGeo, mats.stoneWarm, 80, { inkScale: 0.56, name: 'aqueductParapetBase' });
  const merlonGeo = bankGeo('aqueduct:merlon', () => buildChippedBox(1.5, 0.62, 0.46, 257, 0.4));
  const merlonBatch = new InstBatch(group, merlonGeo, mats.stone, 52, { inkScale: 0.58, name: 'aqueductParapetMerlons' });
  const fallenBatch = new InstBatch(group, merlonGeo, mats.stoneWarm, 10, { inkScale: 0.58, name: 'aqueductFallenMerlons' });
  const moundBatch = new InstBatch(group, bankGeo('aqueduct:sandMound', () => new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)), mats.sandstone, 18, { inkScale: 0.66, name: 'aqueductDeckSandMounds', cast: false });

  const courses = approachCourses(LANDMARKS.sundial, group.rotation.y, true);
  const wall = new InstBatch(group, new THREE.BoxGeometry(), mats.stoneWarm, courses.length);
  const band = new InstBatch(group, new THREE.BoxGeometry(), mats.terracotta, courses.length);
  const flags = new InstBatch(group, buildChippedBox(1, 0.26, 1.56, 415, 0.22), mats.stone,
    courses.length * 3);
  const kerbs = new InstBatch(group, buildChippedBox(1, 0.33, 0.34, 416, 0.45), mats.stoneWarm,
    courses.length * 2);
  for (const { x, y, dx, slope, bottom } of courses) {
    const stretch = Math.hypot(1, slope), tilt = Math.atan(slope);
    // Vertical retaining faces with raked tops, including at changes of grade.
    wall.add(x, (y - 0.09 + bottom) / 2, 0, 0, 0, 0, dx + 0.004, y - 0.09 - bottom, 4.62);
    const matrix = new THREE.Matrix4();
    wall.mesh.getMatrixAt(wall.i - 1, matrix);
    matrix.elements[1] = slope * dx;
    wall.mesh.setMatrixAt(wall.i - 1, matrix);
    band.add(x, y - 0.47, 0, 0, 0, tilt, dx * stretch, 0.13, 4.68);
    for (const v of [-1.56, 0, 1.56])
      flags.add(x, y - 0.13 * stretch, v, 0, 0, tilt, dx * stretch, 1, 1);
    for (const v of [-2.18, 2.18])
      kerbs.add(x, y + 0.11, v, 0, 0, tilt, dx * stretch - 0.035, 1, 1);
  }
  for (const batch of [wall, band, flags, kerbs]) batch.finalize();

  for (const p of intactBays) {
    const bc = (p - 3) * archSpan;

    // 15 flush interlocking wedge-shaped chipped voussoirs. Each instance is
    // positioned on the arch axis (bc, CYA) and rotated by its angle, so the
    // whole ring lands exactly on the arch curve from springing to springing.
    for (let i = 0; i < N_VOUS; i++) {
      const th = (Math.PI - BETA) - (i + 0.5) * DTH;
      const off = (hashNoise(i * 2.7, p * 5.1, 3.3) - 0.5) * 0.035;
      vousBatch.add(bc + Math.cos(th) * off, CYA + Math.sin(th) * off, (rng() - 0.5) * 0.035, 0, 0, th + (rng() - 0.5) * 0.008, 0.985 + rng() * 0.03, 1, 1);
    }
    // Carved terracotta keystone + brass medallions on both faces
    keyStoneBatch.add(bc, 16.5, 0, 0, 0, 0, 1, 1, 1);
    keyMedalBatch.add(bc, 16.52, 2.22, 0, 0, 0);
    keyMedalBatch.add(bc, 16.52, -2.22, 0, 0, 0);

    // Proud chipped spandrel stones filling the haunches on both faces
    for (const sx of [-1, 1]) {
      for (const xo of [4.05, 4.68, 5.28]) {
        const ext = CYA + Math.sqrt(Math.max(0.01, R_OUT * R_OUT - xo * xo));
        for (let yy = ext + 0.36; yy <= 16.86; yy += 0.58) {
          for (const zf of [-1, 1]) {
            if (rng() < 0.07) continue;
            spandrelBatch.add(
              bc + sx * (xo + (rng() - 0.5) * 0.05),
              yy + (rng() - 0.5) * 0.04,
              zf * (1.56 + (rng() - 0.5) * 0.05),
              (rng() - 0.5) * 0.04,
              (rng() - 0.5) * 0.06,
              sx * (rng() - 0.5) * 0.04,
              0.95 + rng() * 0.12,
              1,
              0.94 + rng() * 0.1
            );
          }
        }
      }
    }

    // Arch-shaped spandrel panel (tucks behind the voussoirs, meets the deck)
    const panel = addMesh(group, spandrelPanelGeo, mats.stone, { inkScale: 0.66, name: 'aqueductSpandrelPanel' });
    panel.position.set(bc, 0, 0);
    // Continuous inner soffit ring sealing every joint under the voussoirs
    const soffit = addMesh(group, soffitGeo, mats.stone, { inkScale: 0.64, name: 'aqueductArchSoffit' });
    soffit.position.set(bc, 0, 0);
    soffit.scale.set(1, 1, 4.9);
    // Deck slab & terracotta trim band seated directly on the arch crown
    const slab = addMesh(group, slabGeo, deckMat, { inkScale: 0.64, name: 'aqueductDeckSlab' });
    slab.position.set(bc, 18.0, 0);
    const trim = addMesh(group, trimGeo, mats.terracotta, { inkScale: 0.64, name: 'aqueductTerracottaBand' });
    trim.position.set(bc, 18.38, 0);

    // Deck paving stones (staggered, a few missing / lifted)
    for (let r = 0; r < 9; r++) {
      const x = bc - 5.0 + r * 1.25;
      const zs = r % 2 === 0 ? [-1.42, 0.0, 1.42] : [-1.45, 0.02, 1.45];
      for (let k = 0; k < 3; k++) {
        if (rng() < 0.07) continue;
        const lifted = rng() < 0.12;
        paveBatch.add(
          x + (rng() - 0.5) * 0.05,
          18.94 + (rng() - 0.5) * 0.025 + (lifted ? 0.05 : 0),
          zs[k] + (rng() - 0.5) * 0.05,
          lifted ? (rng() - 0.5) * 0.16 : (rng() - 0.5) * 0.025,
          (rng() - 0.5) * 0.04,
          (rng() - 0.5) * 0.025,
          0.92 + rng() * 0.12,
          1,
          0.92 + rng() * 0.1
        );
      }
    }

    // Parapet base course + merlons (some missing, some fallen)
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        if (rng() < 0.05) continue;
        parapetBaseBatch.add(bc + (k - 2.5) * 2.05 + (rng() - 0.5) * 0.04, 19.14, side * 2.02, 0, (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.02, 0.98, 1, 1);
      }
      for (let k = 0; k < 4; k++) {
        const x = bc + (k - 1.5) * 2.6;
        if (rng() < 0.27) {
          // broken parapet: merlon has tumbled onto the deck
          fallenBatch.add(x + (rng() - 0.5) * 0.6, 19.2 + rng() * 0.08, side * (0.9 + rng() * 0.7), (rng() - 0.5) * 0.7, rng() * 3, (rng() - 0.5) * 0.8, 0.85 + rng() * 0.2, 1, 1);
          continue;
        }
        const tilt = rng() < 0.22 ? (rng() - 0.5) * 0.25 : 0;
        merlonBatch.add(x, 19.7, side * 2.02, tilt * 0.4, (rng() - 0.5) * 0.06, tilt, 0.96 + rng() * 0.07, 1, 1);
      }
      // drifted sand mounds against the parapet
      for (let k = 0; k < 2; k++) {
        if (rng() < 0.2) continue;
        const x = bc + (rng() - 0.5) * 9.0;
        moundBatch.add(x, 19.06, side * (1.55 + (rng() - 0.5) * 0.2), 0, (rng() - 0.5) * 0.5, 0, 0.9 + rng() * 0.6, 0.09 + rng() * 0.07, 0.3 + rng() * 0.14);
      }
    }
  }

  // -------------------------------------------------------------------------
  // CENTRAL FRACTURED BAY (#3): stepped jagged ruin edges, exposed iron
  // dowels, protruding bricks, broken springers, fallen deck chunks.
  // -------------------------------------------------------------------------
  const ruinBatch = new InstBatch(group, bankGeo('aqueduct:ruinBrick', () => buildChippedBox(1.15, 0.6, 0.72, 263, 0.38)), mats.stoneWarm, 440, { inkScale: 0.55, name: 'aqueductFracturedBricks' });
  for (const side of [-1, 1]) {
    // remaining springer voussoirs climbing from the pier
    for (let k = 0; k < 4; k++) {
      if (k === 2 && side > 0) continue;
      if (k === 3 && side < 0) continue;
      const th = side < 0 ? (Math.PI - BETA) - (k + 0.5) * DTH : BETA + (k + 0.5) * DTH;
      vousBatch.add(Math.cos(th) * 0.08, CYA + Math.sin(th) * 0.08, (rng() - 0.5) * 0.1, 0, 0, th + (rng() - 0.5) * 0.03, 1, 1, 0.97 + rng() * 0.06);
    }
    // jagged stepped-brick ruin edge descending toward the open bay
    for (let s = 0; s < 7; s++) {
      const xBase = side * (5.32 - s * 0.47);
      const maxL = Math.floor(8.4 - s * 1.15);
      for (let l = 0; l <= maxL; l++) {
        const y = 13.5 + l * 0.62;
        for (const zl of [-1.2, -0.4, 0.4, 1.2]) {
          const skipP = 0.06 + (l / 9) * 0.2 + (s / 7) * 0.1;
          if (rng() < skipP) continue;
          const protrude = rng() < 0.15;
          let z = zl + (rng() - 0.5) * 0.1;
          if (protrude) z += Math.sign(zl) * (0.14 + rng() * 0.24);
          const x = xBase + (rng() - 0.5) * 0.14 + (protrude ? side * 0.08 : 0);
          ruinBatch.add(
            x,
            y + (rng() - 0.5) * 0.04,
            z,
            (rng() - 0.5) * 0.14 + (protrude ? (rng() - 0.5) * 0.24 : 0),
            (rng() - 0.5) * 0.18 + (protrude ? (rng() - 0.5) * 0.35 : 0),
            (rng() - 0.5) * 0.08,
            0.96 + rng() * 0.08,
            1,
            0.94 + rng() * 0.12
          );
        }
      }
    }
  }
  ruinBatch.finalize();
  vousBatch.finalize();
  spandrelBatch.finalize();
  keyStoneBatch.finalize();
  keyMedalBatch.finalize();
  paveBatch.finalize();
  parapetBaseBatch.finalize();
  merlonBatch.finalize();
  fallenBatch.finalize();
  moundBatch.finalize();

  // Exposed iron dowel rods jutting out of the broken masonry
  const dowelGeo = bankGeo('aqueduct:ironDowel', () => { const g = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 6); g.rotateZ(Math.PI / 2); return g; });
  for (let d = 0; d < 12; d++) {
    const side = d % 2 === 0 ? 1 : -1;
    const rod = addMesh(group, dowelGeo, mats.stone, { inkScale: 0.72, name: 'aqueductIronDowel' });
    rod.position.set(side * (4.0 + rng() * 1.2), 13.8 + rng() * 4.6, (rng() - 0.5) * 2.7);
    rod.rotation.set((rng() - 0.5) * 0.4, (rng() - 0.5) * 0.45, (rng() - 0.5) * 0.3);
    rod.scale.set(0.8 + rng() * 0.8, 1, 1);
  }

  // Broken deck corner chunks & hanging tattered ribbons
  const chunkGeo = bankGeo('aqueduct:deckChunk', () => buildChippedBox(1.5, 0.5, 1.5, 269, 0.48));
  const chunkBatch = new InstBatch(group, chunkGeo, mats.stoneWarm, 10, { inkScale: 0.62, name: 'aqueductBrokenDeckChunks' });
  for (let c = 0; c < 8; c++) {
    const side = c % 2 === 0 ? 1 : -1;
    chunkBatch.add(side * (4.6 + rng() * 1.1), 18.55 + rng() * 0.5, (rng() - 0.5) * 3.2, (rng() - 0.5) * 0.8, rng() * 3, (rng() - 0.5) * 0.8, 0.6 + rng() * 0.5, 1, 0.6 + rng() * 0.5);
  }
  chunkBatch.finalize();
  for (const side of [-1, 1]) {
    const ban = addMesh(group, buildTapestryGeo(6.4, 0.95, 3 + side, 2), mats.tealBanner, { inkScale: 0.62, name: 'aqueductFractureRibbon' });
    ban.position.set(side * 3.9, 17.3, 1.85);
    ban.rotation.y = side * 0.12;
  }

  // -------------------------------------------------------------------------
  // HOVERING BRASS & JADE ASTROLABE inside the fractured central bay
  // -------------------------------------------------------------------------
  const astroBaseY = deckY + 3.2; // 21.0
  const astrolabe = new THREE.Group();
  astrolabe.position.set(0, astroBaseY, 0);
  group.add(astrolabe);

  const tickGeo = bankGeo('astro:tick', () => new THREE.BoxGeometry(0.42, 0.14, 0.2));
  const gearGeo = bankGeo('astro:gearTooth', () => new THREE.BoxGeometry(0.72, 0.3, 0.36));

  const ringStates = [];
  function makeAstroRing({ r, tube, mat, euler, spinSpeed, ticks = 0, longEvery = 4, gearTeeth = 0, phase = 0 }) {
    const rg = new THREE.Group();
    rg.rotation.set(euler[0], euler[1], euler[2]);
    astrolabe.add(rg);
    addMesh(rg, new THREE.TorusGeometry(r, tube, 10, 64), mat, { inkScale: 0.7, name: 'astrolabeRing' });
    if (ticks > 0) {
      const tb = new InstBatch(rg, tickGeo, mats.brass, ticks, { inkScale: 0.68, name: 'astrolabeDegreeTicks' });
      for (let i = 0; i < ticks; i++) {
        const a = (i / ticks) * Math.PI * 2;
        const long = i % longEvery === 0;
        tb.add(Math.cos(a) * (r + 0.44), Math.sin(a) * (r + 0.44), 0, 0, 0, a, long ? 1.45 : 0.82, 1, 1);
      }
      tb.finalize();
    }
    if (gearTeeth > 0) {
      const gb = new InstBatch(rg, gearGeo, mats.brass, gearTeeth, { inkScale: 0.66, name: 'astrolabeGearTeeth' });
      for (let i = 0; i < gearTeeth; i++) {
        const a = ((i + 0.5) / gearTeeth) * Math.PI * 2;
        gb.add(Math.cos(a) * (r + 0.58), Math.sin(a) * (r + 0.58), 0, 0, 0, a, 1, 1, 1);
      }
      gb.finalize();
    }
    ringStates.push({ group: rg, baseQuat: rg.quaternion.clone(), spin: 0, speed: spinSpeed, phase });
    return rg;
  }

  // Outer ring: 24 degree ticks + 12 gear teeth = 36 protruding brass teeth
  makeAstroRing({ r: 6.8, tube: 0.28, mat: mats.brass, euler: [0.1, 0.0, 0.06], spinSpeed: 0.3, ticks: 24, longEvery: 6, gearTeeth: 12, phase: 0.0 });
  // Middle ring: 16 ticks + 3 bronze vernier arcs
  const ringB = makeAstroRing({ r: 5.1, tube: 0.24, mat: mats.brass, euler: [0.58, 0.62, 0.22], spinSpeed: -0.4, ticks: 16, longEvery: 4, phase: 1.7 });
  for (let k = 0; k < 3; k++) {
    const arc = addMesh(ringB, bankGeo('astro:vernierArc', () => new THREE.TorusGeometry(4.08, 0.085, 6, 24, 0.84)), mats.terracotta, { inkScale: 0.7, name: 'astrolabeVernierArc' });
    arc.rotation.z = (k * Math.PI * 2) / 3 + 0.2;
    arc.position.z = 0.26;
  }
  // Inner jade ring: 8 ticks + brass inner hub hoop
  const ringC = makeAstroRing({ r: 3.4, tube: 0.2, mat: mats.teal, euler: [1.02, -0.52, 0.3], spinSpeed: 0.52, ticks: 8, longEvery: 2, phase: 3.1 });
  addMesh(ringC, bankGeo('astro:hubHoop', () => new THREE.TorusGeometry(2.58, 0.07, 7, 32)), mats.brass, { inkScale: 0.72, name: 'astrolabeHubHoop' });

  // Finely turned brass bearings & gimbal spindle
  const spindle = addMesh(astrolabe, bankGeo('astro:spindle', () => new THREE.CylinderGeometry(0.1, 0.13, 15.2, 10)), mats.brass, { inkScale: 0.72, name: 'astrolabeSpindle' });
  spindle.position.y = 0.3;
  addMesh(astrolabe, bankGeo('astro:spindleFinial', () => { const g = new THREE.ConeGeometry(0.24, 1.1, 8); g.translate(0, 0.55, 0); return g; }), mats.brass, { inkScale: 0.72 }).position.y = 7.9;
  addMesh(astrolabe, bankGeo('astro:spindleOrb', () => new THREE.IcosahedronGeometry(0.3, 1)), mats.teal, { inkScale: 0.7 }).position.y = 8.95;
  const hub = addMesh(astrolabe, bankGeo('astro:bearingHub', () => { const g = new THREE.CylinderGeometry(0.3, 0.3, 2.0, 12); g.rotateX(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'astrolabeBearingHub' });
  hub.name = 'astrolabeBearingHub';
  for (const sz of [-1, 1]) {
    addMesh(astrolabe, bankGeo('astro:bearingCollar', () => new THREE.TorusGeometry(0.44, 0.1, 7, 20)), mats.brass, { inkScale: 0.72 }).position.z = sz * 0.98;
  }
  // Horizontal gimbal axle piercing the bearing hub + turned end knobs
  const axle = addMesh(astrolabe, bankGeo('astro:gimbalAxle', () => { const g = new THREE.CylinderGeometry(0.075, 0.075, 14.6, 8); g.rotateZ(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'astrolabeGimbalAxle' });
  axle.name = 'astrolabeGimbalAxle';
  for (const sx of [-1, 1]) {
    const knob = addMesh(astrolabe, bankGeo('astro:axleKnob', () => new THREE.IcosahedronGeometry(0.24, 1)), mats.teal, { inkScale: 0.72 });
    knob.position.x = sx * 7.32;
  }

  // Plumb-bob weights on fine chains
  const plumbGeo = bankGeo('astro:plumbBob', () => {
    const cone = new THREE.ConeGeometry(0.2, 0.46, 10);
    cone.rotateX(Math.PI);
    cone.translate(0, -0.23, 0);
    const top = new THREE.SphereGeometry(0.115, 8, 6);
    top.translate(0, 0.03, 0);
    return mergeGeos([cone, top]);
  });
  const chainGeo = bankGeo('astro:plumbChain', () => new THREE.CylinderGeometry(0.02, 0.02, 2.0, 5));
  const pendulums = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const pg = new THREE.Group();
    pg.position.set(Math.cos(a) * 2.3, -1.15, Math.sin(a) * 2.3);
    astrolabe.add(pg);
    addMesh(pg, chainGeo, mats.brass, { inkScale: 0.74 }).position.y = -1.0;
    addMesh(pg, plumbGeo, mats.brass, { inkScale: 0.72 }).position.y = -2.24;
    pendulums.push({ group: pg, phase: k * 2.1 + 0.3 });
  }

  // Carved geometric rune-ring around the jade core
  const runeRing = new THREE.Group();
  astrolabe.add(runeRing);
  const runeTileBatch = new InstBatch(runeRing, bankGeo('astro:runeTile', () => buildChippedBox(0.52, 0.28, 0.16, 277, 0.36)), mats.stoneWarm, 16, { inkScale: 0.62, name: 'astrolabeRuneTiles' });
  const runeBarBatch = new InstBatch(runeRing, bankGeo('astro:runeBar', () => new THREE.BoxGeometry(0.3, 0.07, 0.07)), mats.brass, 16, { inkScale: 0.7, name: 'astrolabeRuneBars' });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    runeTileBatch.add(Math.cos(a) * 2.36, Math.sin(a) * 2.36, 0, 0, 0, a + Math.PI * 0.5, 1, 1, 1);
    runeBarBatch.add(Math.cos(a) * 2.34, Math.sin(a) * 2.34, 0.1, 0, 0, a + (i % 3 === 0 ? 0.85 : Math.PI * 0.5), i % 3 === 0 ? 0.8 : 1.1, 1, 1);
  }
  runeTileBatch.finalize();
  runeBarBatch.finalize();
  const glowA = addMesh(runeRing, bankGeo('astro:glowRing', () => new THREE.TorusGeometry(2.0, 0.085, 7, 36)), mats.lantern, { inkScale: 0.5, cast: false, name: 'astrolabeGlowRing' });
  glowA.position.z = 0;
  const glowB = addMesh(runeRing, bankGeo('astro:glowRingB', () => { const g = new THREE.TorusGeometry(1.86, 0.06, 7, 32); g.rotateX(Math.PI / 2); return g; }), mats.lantern, { inkScale: 0.5, cast: false });
  glowB.position.y = 0;

  // Jade core, gnomon needle & collars
  const jadeCore = addMesh(astrolabe, bankGeo('astro:jadeCore', () => new THREE.IcosahedronGeometry(1.55, 1)), mats.teal, { inkScale: 0.72, name: 'astrolabeJadeCore' });
  const gnomon = addMesh(astrolabe, bankGeo('astro:gnomon', () => new THREE.CylinderGeometry(0.07, 0.2, 16.5, 8)), mats.brass, { inkScale: 0.74, name: 'astrolabeGnomon' });
  gnomon.rotation.z = 0.42;
  for (const sz of [-1, 1]) {
    addMesh(astrolabe, bankGeo('astro:gnomonCollar', () => new THREE.TorusGeometry(0.3, 0.08, 7, 18)), mats.brass, { inkScale: 0.74 }).position.z = sz * 0.5;
  }

  // 2 cratered orbiting carved stone moons with equatorial brass bands
  const astroMoons = [];
  for (let m = 0; m < 2; m++) {
    const R = m === 0 ? 0.95 : 0.66;
    const moonGroup = new THREE.Group();
    astrolabe.add(moonGroup);
    addMesh(moonGroup, bankGeo(`astro:moon${m}`, () => new THREE.IcosahedronGeometry(R, 2)), mats.stoneWarm, { inkScale: 0.72, name: 'astrolabeMoon' });
    // Crater bumps merged into one mesh
    const craters = [];
    const crng = createRng(900 + m * 37);
    for (let c = 0; c < 6; c++) {
      const th = crng() * Math.PI * 2;
      const ph = Math.acos(2 * crng() - 1);
      const dir = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
      const cr = 0.14 + crng() * 0.11;
      const cg = new THREE.SphereGeometry(cr, 7, 5);
      cg.scale(1, 0.45, 1);
      cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_UP, dir));
      cg.translate(dir.x * R * 0.93, dir.y * R * 0.93, dir.z * R * 0.93);
      craters.push(cg);
    }
    addMesh(moonGroup, mergeGeos(craters), mats.sandstone, { inkScale: 0.72 });
    const band = addMesh(moonGroup, bankGeo('astro:moonBand', () => new THREE.TorusGeometry(R * 1.03, 0.065, 6, 28)), mats.brass, { inkScale: 0.74, name: 'astrolabeMoonBand' });
    band.rotation.x = Math.PI / 2;
    const band2 = addMesh(moonGroup, bankGeo('astro:moonBand', () => new THREE.TorusGeometry(R * 1.03, 0.065, 6, 28)), mats.brass, { inkScale: 0.74 });
    band2.rotation.set(0.5, 0.4, 0.2);
    astroMoons.push({
      mesh: moonGroup,
      group: moonGroup,
      r: m === 0 ? 9.4 : 11.8,
      speed: m === 0 ? 0.42 : -0.28,
      yAmp: m === 0 ? 1.8 : 2.8,
      phase: m * 2.5,
    });
  }

  // 14 slowly levitating / orbiting chipped masonry fragments
  const FRAG_COUNT = 14;
  const fragBatch = new InstBatch(group, bankGeo('aqueduct:leviFragment', () => buildChippedBox(0.95, 0.62, 0.8, 283, 0.46)), mats.stoneWarm, FRAG_COUNT, { inkScale: 0.58, name: 'aqueductLevitatingFragments', dynamic: true });
  const fragments = [];
  for (let i = 0; i < FRAG_COUNT; i++) {
    fragments.push({
      radius: 7.6 + rng() * 3.2,
      baseY: astroBaseY - 3.6 + rng() * 7.6,
      speed: (0.12 + rng() * 0.18) * (i % 2 === 0 ? 1 : -1),
      phase: rng() * Math.PI * 2,
      bob: 0.35 + rng() * 0.65,
      bobSpeed: 0.5 + rng() * 0.7,
      rotSpeed: 0.25 + rng() * 0.5,
      sx: 0.6 + rng() * 0.9,
      sy: 0.55 + rng() * 0.8,
      sz: 0.55 + rng() * 0.85,
      flat: 0.82 + rng() * 0.28,
    });
  }
  fragBatch.finalize();
  fragBatch.mesh.count = FRAG_COUNT;
  const fragDummy = new THREE.Object3D();
  // initialise matrices before first frame
  const _initFrag = (elapsed) => {
    for (let i = 0; i < FRAG_COUNT; i++) {
      const f = fragments[i];
      const a = elapsed * f.speed + f.phase;
      const r = f.radius + Math.sin(elapsed * 0.5 + f.phase * 2.1) * 0.5;
      fragDummy.position.set(Math.cos(a) * r, f.baseY + Math.sin(elapsed * f.bobSpeed + f.phase) * f.bob, Math.sin(a) * r * f.flat);
      fragDummy.rotation.set(Math.sin(elapsed * f.rotSpeed + f.phase) * 0.7, a * 1.7, Math.cos(elapsed * f.rotSpeed * 0.8 + f.phase) * 0.6);
      fragDummy.scale.set(f.sx, f.sy, f.sz);
      fragDummy.updateMatrix();
      fragBatch.mesh.setMatrixAt(i, fragDummy.matrix);
    }
    fragBatch.mesh.instanceMatrix.needsUpdate = true;
  };
  _initFrag(0);

  // -------------------------------------------------------------------------
  // 6 soft painterly diagonal sunbeam shafts streaming between the piers
  // -------------------------------------------------------------------------
  const beams = [];
  const beamXs = [-33.75, -20.25, -6.75, 6.75, 20.25, 33.75];
  for (let i = 0; i < beamXs.length; i++) {
    const bx = beamXs[i];
    const w = worldXZ(bx, 0);
    const gy = getTerrainHeight(w.x, w.z);
    beams.push(addSunbeam(group, shared, excludeFromOutlines, {
      anchor: new THREE.Vector3(bx, gy + 0.6, (i % 2 === 0 ? 1 : -1) * 0.8),
      height: 23 + (i % 3) * 3.2,
      rTop: 1.8,
      rBottom: 6.6 + (i % 2) * 0.8,
      strength: 0.7 + (i % 2) * 0.1,
      phase: i * 1.37,
    }));
  }
  for (const b of beams) orientSunbeam(b, shared);

  // -------------------------------------------------------------------------
  // Half-buried fluted column drums & tumbled chipped masonry on the dune slope
  // -------------------------------------------------------------------------
  const drumGeos = [
    buildFlutedColumnGeo(1.05, 3.6, 12, 0.1, 0.96),
    buildFlutedColumnGeo(0.9, 2.8, 10, 0.1, 0.96),
    buildFlutedColumnGeo(1.15, 4.3, 12, 0.1, 0.96),
  ];
  const drumSpots = [
    [-34, 12.5, 0], [-22, -14.5, 1], [-10, 16.5, 2], [4, -18.0, 0],
    [15, 11.0, 1], [26, -13.5, 2], [37, 14.0, 0], [-3, 19.5, 1],
  ];
  for (let d = 0; d < drumSpots.length; d++) {
    const [dx, dz, gi] = drumSpots[d];
    const w = worldXZ(dx, dz);
    const gy = getTerrainHeight(w.x, w.z);
    const drum = addMesh(group, drumGeos[gi], d % 2 === 0 ? mats.stone : mats.stoneWarm, { inkScale: 0.68, name: 'aqueductFlutedColumnDrum' });
    drum.position.set(dx, gy + 0.28, dz);
    drum.rotation.set(1.15 + rng() * 0.35, rng() * Math.PI, 0.3 + rng() * 0.6);
  }
  const rubbleBatch = new InstBatch(group, bankGeo('aqueduct:tumbledBlock', () => buildChippedBox(0.9, 0.55, 0.68, 293, 0.42)), mats.stoneWarm, 34, { inkScale: 0.58, name: 'aqueductTumbledBlocks' });
  for (let i = 0; i < 34; i++) {
    const dx = -38 + rng() * 76;
    const dz = (rng() < 0.5 ? -1 : 1) * (6.5 + rng() * 16);
    const w = worldXZ(dx, dz);
    const gy = getTerrainHeight(w.x, w.z);
    rubbleBatch.add(dx, gy + 0.12 + rng() * 0.1, dz, rng() * 0.7, rng() * 6.28, rng() * 0.7, 0.65 + rng() * 0.7, 0.8 + rng() * 0.4, 0.65 + rng() * 0.7);
  }
  rubbleBatch.finalize();

  // -------------------------------------------------------------------------
  // Per-frame animation
  // -------------------------------------------------------------------------
  function update(dt, elapsed) {
    for (let i = 0; i < ringStates.length; i++) {
      const rs = ringStates[i];
      rs.spin += dt * rs.speed;
      rs.group.quaternion.copy(rs.baseQuat);
      rs.group.rotateZ(rs.spin);
      rs.group.rotateX(Math.sin(elapsed * 0.4 + rs.phase) * 0.05);
    }
    astrolabe.position.y = astroBaseY + Math.sin(elapsed * 0.85) * 0.55;
    jadeCore.rotation.y = -elapsed * 0.42;
    jadeCore.rotation.x = Math.sin(elapsed * 0.5) * 0.14;
    runeRing.rotation.z = elapsed * 0.22;
    runeRing.rotation.x = Math.sin(elapsed * 0.37) * 0.09;
    for (let i = 0; i < astroMoons.length; i++) {
      const m = astroMoons[i];
      const a = elapsed * m.speed + m.phase;
      m.group.position.set(Math.cos(a) * m.r, Math.sin(a * 1.3) * m.yAmp, Math.sin(a) * m.r);
      m.group.rotation.y = elapsed * 0.7;
    }
    for (let i = 0; i < pendulums.length; i++) {
      const p = pendulums[i];
      p.group.rotation.z = Math.sin(elapsed * 1.1 + p.phase) * 0.11;
      p.group.rotation.x = Math.cos(elapsed * 0.9 + p.phase * 1.4) * 0.08;
    }
    _initFrag(elapsed);
    for (let i = 0; i < beams.length; i++) orientSunbeam(beams[i], shared);
  }

  return { group, astrolabe, astroMoons, update };
}

// ============================================================================
// 4. CENTRAL SANCTUARY · 螺旋风铃大圣塔 (0, sY, 0)
//    3-tier plaza rimmed with individual coping blocks + brass dials, four
//    radial staircases, 8 fluted colonnades with voussoir arches & tapestries,
//    32 m double-helix tower with 18 articulated chimes, 3 resonance rings,
//    a crown-framed apex crystal and awakened triple-helix updraft ribbons.
// ============================================================================
export function buildDetailedSanctuary(mats, shared, excludeFromOutlines = []) {
  const rng = createRng(88021);
  const group = new THREE.Group();
  group.name = 'CentralSanctuaryDetailed';
  const sY = getTerrainHeight(0, 0);
  group.position.set(0, sY, 0);

  // -------------------------------------------------------------------------
  // TIERED TERRACED PLAZA cores (buried skirts so nothing floats on the dune)
  // -------------------------------------------------------------------------
  const tierDefs = [
    { rTop: 22.0, rBot: 23.95, top: 0.9, bottom: -3.9, seg: 56, mat: mats.stoneWarm },
    { rTop: 15.8, rBot: 16.95, top: 1.95, bottom: -0.2, seg: 48, mat: mats.stone },
    { rTop: 9.8, rBot: 10.75, top: 2.9, bottom: 1.0, seg: 40, mat: mats.stoneWarm },
  ];
  for (let i = 0; i < tierDefs.length; i++) {
    const t = tierDefs[i];
    const h = t.top - t.bottom;
    const core = addMesh(group, new THREE.CylinderGeometry(t.rTop, t.rBot, h, t.seg), t.mat, { inkScale: 0.66, name: `sanctuaryTier${i + 1}` });
    core.position.y = t.bottom + h * 0.5;
    const rim = addMesh(group, bankGeo(`sanc:rim${i}`, () => new THREE.TorusGeometry(t.rTop - 0.28, 0.14 - i * 0.02, 8, 64)), mats.brass, { inkScale: 0.7, name: 'sanctuaryBrassRim' });
    rim.rotation.x = Math.PI / 2;
    rim.position.y = t.top + 0.02;
  }

  // Individual weathered stone coping blocks rimming each terrace (some chipped/cracked)
  const copingGeo = bankGeo('sanc:coping', () => buildChippedBox(1.06, 0.44, 2.85, 301, 0.38));
  const copingBatch = new InstBatch(group, copingGeo, mats.stoneWarm, 108, { inkScale: 0.56, name: 'sanctuaryCopingBlocks' });
  const copingRings = [
    { r: 21.92, y: 1.02, count: 46 },
    { r: 15.7, y: 2.07, count: 34 },
    { r: 9.72, y: 3.02, count: 21 },
  ];
  for (let ri = 0; ri < copingRings.length; ri++) {
    const ring = copingRings[ri];
    const arc = (Math.PI * 2 * ring.r) / ring.count;
    const sz = (arc * 0.955) / 2.85;
    for (let k = 0; k < ring.count; k++) {
      const a = (k / ring.count) * Math.PI * 2 + ri * 0.07;
      if (hashNoise(k * 3.7, ri * 9.1, 2.2) < 0.045) continue; // missing / long-cracked block
      const cracked = hashNoise(k * 5.3, ri * 4.1, 7.7) < 0.1;
      const dy = cracked ? -0.06 : (rng() - 0.5) * 0.03;
      const tx = cracked ? 0.045 : (rng() - 0.5) * 0.02;
      const ty = (rng() - 0.5) * 0.035;
      copingBatch.add(
        Math.cos(a) * ring.r,
        ring.y + dy,
        Math.sin(a) * ring.r,
        tx,
        -a + ty,
        cracked ? 0.03 : 0,
        0.94 + rng() * 0.1,
        1,
        sz * (0.96 + rng() * 0.06)
      );
    }
  }
  copingBatch.finalize();

  // -------------------------------------------------------------------------
  // INLAID BRASS ASTRONOMICAL SUN-CLOCK DIAL & 12 ZODIAC / WIND MARKERS
  // -------------------------------------------------------------------------
  const dialY = 0.915;
  for (const rr of [20.1, 19.52, 17.62, 17.18]) {
    const ring = addMesh(group, bankGeo(`sanc:dialRing${rr}`, () => new THREE.TorusGeometry(rr, rr > 18 ? 0.065 : 0.045, 6, 72)), mats.brass, { inkScale: 0.7, name: 'sanctuaryDialRing' });
    ring.rotation.x = Math.PI / 2;
    ring.position.y = dialY;
  }
  const tickGeo = bankGeo('sanc:dialTick', () => new THREE.BoxGeometry(0.46, 0.05, 0.075));
  const dialTicks = new InstBatch(group, tickGeo, mats.brass, 60, { inkScale: 0.68, name: 'sanctuaryDialTicks' });
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * Math.PI * 2;
    const long = k % 5 === 0;
    dialTicks.add(Math.cos(a) * 19.82, dialY + 0.02, Math.sin(a) * 19.82, 0, -a, 0, long ? 1.5 : 0.85, 1, 1);
  }
  dialTicks.finalize();

  const zodiacBatch = new InstBatch(group, bankGeo('sanc:zodiacSlab', () => buildChippedBox(0.95, 0.14, 1.25, 311, 0.34)), mats.stoneWarm, 12, { inkScale: 0.6, name: 'sanctuaryZodiacSlabs' });
  const arrowGeo = bankGeo('sanc:compassArrow', () => { const g = new THREE.ConeGeometry(0.17, 0.56, 3); g.rotateZ(-Math.PI / 2); g.scale(1, 1, 0.28); return g; });
  const arrowBatch = new InstBatch(group, arrowGeo, mats.brass, 12, { inkScale: 0.68, name: 'sanctuaryZodiacArrows' });
  const runeBarGeo = bankGeo('sanc:runeBar', () => new THREE.BoxGeometry(0.34, 0.05, 0.09));
  const runeBarBatch = new InstBatch(group, runeBarGeo, mats.brass, 24, { inkScale: 0.68, name: 'sanctuaryZodiacRunes' });
  const gemGeo = bankGeo('sanc:dialGem', () => new THREE.OctahedronGeometry(0.11, 0));
  const gemBatch = new InstBatch(group, gemGeo, mats.teal, 12, { inkScale: 0.7, name: 'sanctuaryDialGems' });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = 18.55;
    zodiacBatch.add(ca * r, 0.95, sa * r, 0, -a, 0);
    arrowBatch.add(ca * r, 1.005, sa * r, 0, -a, 0, 1, 1, 1);
    // two glyph strokes per marker (one radial, one tangential), pattern varies
    runeBarBatch.add(ca * (r + 0.1) - sa * 0.32, 1.0, sa * (r + 0.1) + ca * 0.32, 0, -a, 0, 1, 1, 1);
    runeBarBatch.add(ca * (r - 0.18) + sa * 0.26, 1.0, sa * (r - 0.18) - ca * 0.26, 0, -a + Math.PI * 0.5, 0, k % 2 === 0 ? 1 : 0.72, 1, 1);
    gemBatch.add(ca * (r - 0.52), 1.02, sa * (r - 0.52), 0, -a, 0);
  }
  zodiacBatch.finalize();
  arrowBatch.finalize();
  runeBarBatch.finalize();
  gemBatch.finalize();

  // Tier-2 floor inlay: sun-clock rings, ticks and 8 wind-rose arrows
  for (const rr of [14.25, 12.75, 11.35]) {
    const ring = addMesh(group, bankGeo(`sanc:dialRing2_${rr}`, () => new THREE.TorusGeometry(rr, 0.055, 6, 60)), mats.brass, { inkScale: 0.7, name: 'sanctuaryUpperDialRing' });
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.965;
  }
  const upperTicks = new InstBatch(group, tickGeo, mats.brass, 24, { inkScale: 0.68, name: 'sanctuaryUpperDialTicks' });
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    upperTicks.add(Math.cos(a) * 14.02, 1.985, Math.sin(a) * 14.02, 0, -a, 0, k % 3 === 0 ? 1.35 : 0.8, 1, 1);
  }
  upperTicks.finalize();
  const roseBatch = new InstBatch(group, arrowGeo, mats.brass, 8, { inkScale: 0.68, name: 'sanctuaryWindRoseArrows' });
  const roseGemBatch = new InstBatch(group, gemGeo, mats.teal, 8, { inkScale: 0.7 });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    roseBatch.add(Math.cos(a) * 13.1, 2.005, Math.sin(a) * 13.1, 0, -a, 0, 1.15, 1, 1);
    roseGemBatch.add(Math.cos(a) * 12.1, 2.02, Math.sin(a) * 12.1, 0, -a, 0);
  }
  roseBatch.finalize();
  roseGemBatch.finalize();

  // -------------------------------------------------------------------------
  // 4 RADIAL STONE STAIRCASES: chipped treads, buried underlay, stepped
  // cheek walls with scroll ends, bronze-caged bollard lanterns.
  // -------------------------------------------------------------------------
  const stairAngles = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2 + Math.PI / 4);
  const treadGeo = buildChippedBox(4.4, 0.34, 1.12, 317, 0.36);
  const treadBatch = new InstBatch(group, treadGeo, mats.stone, 52, { inkScale: 0.56, name: 'sanctuaryStairTreads' });
  const underGeo = bankGeo('sanc:stairUnderlay', () => buildChippedBox(3.9, 0.9, 1.75, 321, 0.36));
  const underBatch = new InstBatch(group, underGeo, mats.stoneWarm, 28, { inkScale: 0.58, name: 'sanctuaryStairUnderlay' });
  const cheekGeo = bankGeo('sanc:cheekBlock', () => buildChippedBox(0.44, 0.74, 2.25, 331, 0.34));
  const cheekBatch = new InstBatch(group, cheekGeo, mats.stoneWarm, 44, { inkScale: 0.56, name: 'sanctuaryCheekWalls' });
  const scrollGeo = bankGeo('sanc:cheekScroll', () => new THREE.TorusGeometry(0.42, 0.13, 7, 16, Math.PI * 1.55));
  const scrollBatch = new InstBatch(group, scrollGeo, mats.stone, 8, { inkScale: 0.64, name: 'sanctuaryLionScrolls' });
  const scrollCapGeo = bankGeo('sanc:cheekCap', () => buildChippedBox(0.64, 0.5, 0.66, 337, 0.38));
  const scrollCapBatch = new InstBatch(group, scrollCapGeo, mats.stoneWarm, 8, { inkScale: 0.6 });
  const knobBatch = new InstBatch(group, bankGeo('sanc:scrollKnob', () => new THREE.IcosahedronGeometry(0.24, 1)), mats.brass, 8, { inkScale: 0.72 });
  const baseBlockGeo = bankGeo('sanc:bollardBase', () => buildChippedBox(0.64, 0.34, 0.64, 343, 0.36));
  const bollardBaseBatch = new InstBatch(group, baseBlockGeo, mats.stoneWarm, 8, { inkScale: 0.6, name: 'sanctuaryBollardBases' });
  const bollardPostGeo = bankGeo('sanc:bollardPost', () => new THREE.CylinderGeometry(0.15, 0.21, 1.42, 10));
  const bollardPostBatch = new InstBatch(group, bollardPostGeo, mats.stone, 8, { inkScale: 0.62, name: 'sanctuaryBollardPosts' });
  const bollardCageGeo = buildCageGeo(0.27, 0.54, 6, 0.1, 0.03);
  const bollardCageBatch = new InstBatch(group, bollardCageGeo, mats.brass, 8, { inkScale: 0.7, name: 'sanctuaryBollardCages' });
  const bollardCapGeo = bankGeo('sanc:bollardCap', () => new THREE.ConeGeometry(0.31, 0.24, 8));
  const bollardCapBatch = new InstBatch(group, bollardCapGeo, mats.brass, 8, { inkScale: 0.72 });
  const bollardFlameGeo = bankGeo('sanc:bollardFlame', () => new THREE.OctahedronGeometry(0.13, 0));
  const bollardFlameBatch = new InstBatch(group, bollardFlameGeo, mats.lantern, 8, { inkScale: 0.5, cast: false, name: 'sanctuaryBollardFlames' });

  for (let si = 0; si < 4; si++) {
    const a = stairAngles[si];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rotY = Math.PI * 0.5 - a; // local x = tangential, local z = radial
    // 12 chipped stone treads descending outward
    for (let t = 0; t < 12; t++) {
      const r = 22.95 + t * 0.95;
      const topY = 0.82 - t * 0.22;
      treadBatch.add(ca * r + (rng() - 0.5) * 0.04, topY - 0.17 + (rng() - 0.5) * 0.02, sa * r, 0, rotY + (rng() - 0.5) * 0.025, (rng() - 0.5) * 0.02, 0.96 + rng() * 0.06, 1, 0.95 + rng() * 0.08);
    }
    // stepped buried underlay so the flight never floats above the dune
    for (let j = 0; j < 6; j++) {
      const r = 23.9 + j * 1.62;
      const wx = ca * r;
      const wz = sa * r;
      const gy = getTerrainHeight(wx, wz) - sY;
      underBatch.add(ca * r, gy + 0.08 + (rng() - 0.5) * 0.05, sa * r, 0, rotY + (rng() - 0.5) * 0.03, 0, 0.96, 1, 0.95 + rng() * 0.1);
    }
    // carved stepped cheek walls on both sides
    for (const side of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        const r = 23.55 + j * 1.86;
        const treadTopAt = 0.82 - ((r - 22.95) / 0.95) * 0.22;
        const yTop = treadTopAt + 0.96;
        const off = side * 2.55;
        const px = ca * r - sa * off;
        const pz = sa * r + ca * off;
        cheekBatch.add(px, yTop - 0.37, pz, 0, rotY + (rng() - 0.5) * 0.02, 0, 1, 1, 1.0);
      }
      // outer scroll volute
      const rEnd = 33.1;
      const off = side * 2.58;
      const sx = ca * rEnd - sa * off;
      const sz = sa * rEnd + ca * off;
      const gyEnd = getTerrainHeight(sx, sz) - sY;
      scrollBatch.add(sx, gyEnd + 1.02, sz, 0, -a, side * 0.4, 1, 1, 1);
      // inner cheek post with carved lion-scroll cap
      const rIn = 23.15;
      const ix = ca * rIn - sa * off;
      const iz = sa * rIn + ca * off;
      scrollCapBatch.add(ix, 1.82, iz, 0, -a + Math.PI * 0.5, 0, 1, 1, 1);
      knobBatch.add(ix, 2.16, iz, 0, -a, 0, 1, 1, 1);
    }
    // bronze-caged bollard lanterns at the stair foot
    for (const side of [-1, 1]) {
      const r = 32.25;
      const off = side * 3.25;
      const bx = ca * r - sa * off;
      const bz = sa * r + ca * off;
      const gy = getTerrainHeight(bx, bz) - sY;
      bollardBaseBatch.add(bx, gy + 0.18, bz, 0, rotY, 0);
      bollardPostBatch.add(bx, gy + 0.3 + 0.71, bz, 0, rotY, 0);
      bollardCageBatch.add(bx, gy + 1.76, bz, 0, -a, 0);
      bollardFlameBatch.add(bx, gy + 1.76, bz, 0, -a, 0, 1, 1.85, 1);
      bollardCapBatch.add(bx, gy + 2.09, bz, 0, rotY, 0);
    }
  }
  treadBatch.finalize();
  underBatch.finalize();
  cheekBatch.finalize();
  scrollBatch.finalize();
  scrollCapBatch.finalize();
  knobBatch.finalize();
  bollardBaseBatch.finalize();
  bollardPostBatch.finalize();
  bollardCageBatch.finalize();
  bollardCapBatch.finalize();
  bollardFlameBatch.finalize();

  // -------------------------------------------------------------------------
  // 8 FLUTED ARCHED COLONNADES (r = 18.8) with ribbed capitals
  // -------------------------------------------------------------------------
  const colRadius = 18.8;
  const colBaseY = 0.9;
  const colShaftH = 7.0;
  const colShaftGeo = buildFlutedColumnGeo(0.52, colShaftH, 10, 0.09, 0.88);
  const colShaftBatch = new InstBatch(group, colShaftGeo, mats.stone, 8, { inkScale: 0.62, name: 'sanctuaryFlutedColumns' });
  const colBaseBatch = new InstBatch(group, bankGeo('sanc:colBase', () => buildChippedBox(0.98, 0.3, 0.98, 353, 0.32)), mats.stoneWarm, 8, { inkScale: 0.6, name: 'sanctuaryColumnBases' });
  const capGeo = bankGeo('sanc:colCapital', () => {
    const parts = [];
    const ech = new THREE.CylinderGeometry(0.64, 0.42, 0.3, 14);
    ech.translate(0, 0.15, 0);
    parts.push(ech);
    const ring1 = new THREE.TorusGeometry(0.5, 0.075, 6, 18);
    ring1.rotateX(Math.PI / 2);
    ring1.translate(0, 0.05, 0);
    parts.push(ring1);
    const ab = new THREE.BoxGeometry(1.34, 0.2, 1.34);
    ab.translate(0, 0.45, 0);
    parts.push(ab);
    for (let r = 0; r < 8; r++) {
      const a = (r / 8) * Math.PI * 2;
      const rib = new THREE.BoxGeometry(0.12, 0.28, 0.1);
      rib.rotateY(-a);
      rib.translate(Math.cos(a) * 0.56, 0.15, Math.sin(a) * 0.56);
      parts.push(rib);
    }
    return mergeGeos(parts);
  });
  const capBatch = new InstBatch(group, capGeo, mats.stoneWarm, 8, { inkScale: 0.6, name: 'sanctuaryRibbedCapitals' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * colRadius;
    const z = Math.sin(a) * colRadius;
    colBaseBatch.add(x, colBaseY + 0.13, z, 0, -a, 0);
    colShaftBatch.add(x, colBaseY + 0.26 + colShaftH * 0.5, z, 0, -a, 0);
    capBatch.add(x, colBaseY + 0.26 + colShaftH, z, 0, -a + Math.PI * 0.25, 0);
  }
  colBaseBatch.finalize();
  colShaftBatch.finalize();
  capBatch.finalize();

  // Segmental stone arches over every second bay (4 grand arches). Every arch
  // springs directly out of the column capital tops, is backed by a continuous
  // inner soffit ring (TubeGeometry), and is clad in 13 flush interlocking
  // chipped voussoirs rotated about the true arch axis (no floating dots!).
  const ARCH_HALF = colRadius * Math.sin(Math.PI / 8); // 7.195 chord half-span
  const ARCH_SPRING_Y = 8.74; // intrados springing sits right on the capital top
  const ARCH_CROWN_Y = 12.45; // intrados crown
  const ARCH_RISE = ARCH_CROWN_Y - ARCH_SPRING_Y;
  const ARCH_R = (ARCH_HALF * ARCH_HALF + ARCH_RISE * ARCH_RISE) / (2 * ARCH_RISE);
  const ARCH_CY = ARCH_CROWN_Y - ARCH_R;
  const ARCH_BETA = Math.acos(ARCH_HALF / ARCH_R); // springing angle from +X axis
  const ARCH_THICK = 0.84;
  const ARCH_MID_R = ARCH_R + ARCH_THICK * 0.5;
  const ARCH_N = 13;
  const ARCH_DTH = (Math.PI - 2 * ARCH_BETA) / ARCH_N;
  const ARCH_ARC = ARCH_MID_R * ARCH_DTH * 1.05; // slight overlap => tight joints
  const ARCH_DEPTH = 1.02;
  const archVousGeo = buildVoussoirGeo(ARCH_MID_R, ARCH_THICK, ARCH_ARC, ARCH_DEPTH, 359, 0.38);
  const archVousBatch = new InstBatch(group, archVousGeo, mats.stoneWarm, 4 * ARCH_N, { inkScale: 0.55, name: 'sanctuaryArchVoussoirs' });
  const archKeyGeo = bankGeo('sanc:archKey', () => buildChippedBox(1.0, 1.28, 1.2, 367, 0.46));
  const archKeyBatch = new InstBatch(group, archKeyGeo, mats.stone, 4, { inkScale: 0.68, name: 'sanctuaryArchKeystones' });
  const impostBatch = new InstBatch(group, bankGeo('sanc:archImpost', () => buildChippedBox(1.9, 0.3, 1.3, 373, 0.34)), mats.stone, 8, { inkScale: 0.6, name: 'sanctuaryArchImposts' });
  const archKeyY = 12.8; // keystone centre (drops below intrados, rises past extrados)
  const keyBottomY = archKeyY - 0.64; // 12.16
  // Continuous inner soffit ring (arch-local XY plane, radius ARCH_R + 0.14)
  const soffitPts = [];
  for (let s2 = 0; s2 <= 28; s2++) {
    const th = ARCH_BETA + (s2 / 28) * (Math.PI - 2 * ARCH_BETA);
    const rr = ARCH_R + 0.14;
    soffitPts.push(new THREE.Vector3(Math.cos(th) * rr, ARCH_CY + Math.sin(th) * rr, 0));
  }
  const archSoffitGeo = bankGeo('sanc:archSoffit', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(soffitPts), 44, 0.36, 8, false));
  const archRodGeo = bankGeo('sanc:bannerRod', () => { const g = new THREE.CylinderGeometry(0.045, 0.045, 1, 8); g.rotateZ(Math.PI * 0.5); return g; });
  const archChimePipes = [];
  const tasselBatch = new InstBatch(group, buildTasselGeo(0.08, 0.36), mats.terracotta, 24, { inkScale: 0.66, name: 'sanctuaryTapestryTassels' });
  const braidBatch = new InstBatch(group, bankGeo('sanc:braidBead', () => new THREE.SphereGeometry(0.062, 6, 5)), mats.brass, 24, { inkScale: 0.72 });

  const ribA = createRng(9401);
  for (let ai = 0; ai < 4; ai++) {
    const i0 = ai * 2;
    const a0 = (i0 / 8) * Math.PI * 2;
    const a1 = ((i0 + 1) / 8) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const chordMidR = colRadius * Math.cos(Math.PI / 8);
    const O = new THREE.Vector3(Math.cos(am) * chordMidR, 0, Math.sin(am) * chordMidR);
    const phi = -(am + Math.PI * 0.5);
    const qy = new THREE.Quaternion().setFromAxisAngle(_UP, phi);
    const framePoint = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyQuaternion(qy).add(O);
    // Arch circle centre in group space (x = 0 along the chord, y = ARCH_CY)
    const archCenter = framePoint(0, ARCH_CY, 0);

    // 13 wedge voussoirs: each instance sits on the arch axis and is rotated by
    // its own angle, so the full ring follows the arch curve springing-to-springing.
    for (let k = 0; k < ARCH_N; k++) {
      const th = (Math.PI - ARCH_BETA) - (k + 0.5) * ARCH_DTH;
      const q = _TMP_Q1.copy(qy).multiply(_TMP_Q2.setFromAxisAngle(_AXIS_Z, th + (rng() - 0.5) * 0.006)).clone();
      archVousBatch.addQ(archCenter.x + (rng() - 0.5) * 0.012, archCenter.y + (rng() - 0.5) * 0.012, archCenter.z + (rng() - 0.5) * 0.012, q, 1, 1, 0.985 + rng() * 0.03);
    }
    // Impost blocks anchored on the column tops + continuous inner soffit ring
    for (const cx of [-1, 1]) {
      const ip = framePoint(cx * ARCH_HALF, 8.8, 0);
      impostBatch.add(ip.x, ip.y, ip.z, 0, phi, 0, 1, 1, 1);
    }
    // (soffit geometry is authored in arch-local XY around the arch circle, so
    // it only needs the chord origin O — NOT the circle centre — as translation)
    const soffit = addMesh(group, archSoffitGeo, mats.stone, { inkScale: 0.66, name: 'sanctuaryArchSoffit' });
    soffit.position.copy(O);
    soffit.quaternion.copy(qy);
    soffit.scale.set(1, 1, 1.5); // soffit depth ≈ 1.08, nestled just inside the voussoirs

    // Keystone block at the crown
    const kp = framePoint(0, archKeyY, 0);
    archKeyBatch.add(kp.x, kp.y, kp.z, 0, phi, 0, 1, 1, 1);
    // Brass keystone medallions on both faces
    for (const fz of [-1, 1]) {
      const mp = framePoint(0, archKeyY, fz * 0.68);
      const med = addMesh(group, bankGeo('sanc:keyMedallion', () => { const g = new THREE.CylinderGeometry(0.36, 0.38, 0.14, 16); g.rotateX(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'sanctuaryKeystoneMedallion' });
      med.position.copy(mp);
      med.quaternion.copy(qy);
      med.rotateY(Math.PI * 0.5);
    }
    // Hanging brass chime on the inner face, anchored to the keystone underside
    const chimePivot = new THREE.Group();
    chimePivot.position.copy(framePoint(0, keyBottomY + 0.08, 0.74));
    chimePivot.quaternion.copy(qy);
    group.add(chimePivot);
    const rodLen = 0.7;
    const pipeLen = 1.6;
    const chimeHook = addMesh(chimePivot, bankGeo('sanc:chimeHook', () => { const g = new THREE.CylinderGeometry(0.04, 0.04, 0.24, 6); g.rotateX(Math.PI * 0.5); return g; }), mats.brass, { inkScale: 0.72, name: 'sanctuaryChimeHook' });
    chimeHook.position.set(0, 0.02, -0.09);
    const chimeRod = addMesh(chimePivot, bankGeo('sanc:chimeRod', () => new THREE.CylinderGeometry(0.022, 0.022, 1, 5)), mats.brass, { inkScale: 0.74 });
    chimeRod.scale.set(1, rodLen, 1);
    chimeRod.position.y = -rodLen * 0.5;
    addMesh(chimePivot, bankGeo('sanc:archChimePipe', () => new THREE.CylinderGeometry(0.08, 0.095, 1.6, 10)), mats.brass, { inkScale: 0.7, name: 'sanctuaryArchChime' }).position.y = -(rodLen + pipeLen * 0.5);
    addMesh(chimePivot, bankGeo('sanc:archChimeStriker', () => new THREE.IcosahedronGeometry(0.13, 1)), mats.terracotta, { inkScale: 0.7 }).position.y = -(rodLen + pipeLen + 0.05);
    const sail = addMesh(chimePivot, buildLeafGeo(0.42, 0.78), mats.tealBanner, { inkScale: 0.6, name: 'sanctuaryChimeSail' });
    sail.position.y = -(rodLen + pipeLen + 0.56);
    sail.rotation.y = ai * 1.3;
    archChimePipes.push({ group: chimePivot, phase: ai * 1.9 + 0.5 });

    // Hanging scalloped tapestry: brass rod mounted flush under the keystone,
    // silk panel starting at the rod so it is physically anchored to the arch.
    const tapMat = ai % 2 === 0 ? mats.terracottaBanner : mats.tealBanner;
    const tapLen = 5.4;
    const tapW = 2.35;
    const rod = addMesh(group, archRodGeo, mats.brass, { inkScale: 0.72, name: 'sanctuaryTapestryRod' });
    rod.position.copy(framePoint(0, keyBottomY - 0.02, 0));
    rod.quaternion.copy(qy);
    rod.scale.set(tapW + 0.36, 1, 1);
    const tap = addMesh(group, buildTapestryGeo(tapLen, tapW, 5 + ai, 3), tapMat, { inkScale: 0.62, name: 'sanctuarySilkTapestry' });
    tap.position.copy(framePoint(0, keyBottomY + 0.02, 0));
    tap.quaternion.copy(qy);
    // braided tassels along the scalloped hem
    for (let t = 0; t < 5; t++) {
      const u = 0.14 + t * 0.18;
      const lx = (u - 0.5) * tapW * 0.92;
      const ly = -tapLen + 0.06;
      const tp = framePoint(lx, keyBottomY + 0.02 + ly, 0.04);
      tasselBatch.add(tp.x, tp.y, tp.z, 0, phi + ribA() * 0.6, (ribA() - 0.5) * 0.16, 1, 1, 1);
      braidBatch.add(tp.x, tp.y + 0.3, tp.z, 0, phi, 0, 1, 1, 1);
    }
    // Tattered teal silk ribbon in the open bay beyond each arch
    const amOdd = ((i0 + 1.5) / 8) * Math.PI * 2;
    const rib = addMesh(group, buildTapestryGeo(4.5, 0.82, 9 + ai, 2), mats.tealBanner, { inkScale: 0.62, name: 'sanctuaryBayRibbon' });
    rib.position.set(Math.cos(amOdd) * 18.9, 8.5, Math.sin(amOdd) * 18.9);
    rib.rotation.y = Math.PI * 0.5 - amOdd;
  }
  archVousBatch.finalize();
  archKeyBatch.finalize();
  impostBatch.finalize();
  tasselBatch.finalize();
  braidBatch.finalize();

  // Small stone offering alcoves in the four open bays
  const alcAngles = [0, 1, 2, 3].map((i) => ((i * 2 + 1.5) / 8) * Math.PI * 2);
  const alcBase = new InstBatch(group, bankGeo('sanc:alcBase', () => buildChippedBox(2.0, 0.32, 1.0, 373, 0.34)), mats.stoneWarm, 4, { inkScale: 0.6, name: 'sanctuaryAlcoveBases' });
  const alcBack = new InstBatch(group, bankGeo('sanc:alcBack', () => buildChippedBox(1.9, 2.15, 0.3, 379, 0.36)), mats.stoneWarm, 4, { inkScale: 0.6, name: 'sanctuaryAlcoveSteles' });
  const alcCol = new InstBatch(group, buildFlutedColumnGeo(0.115, 1.7, 6, 0.08, 0.92), mats.stone, 8, { inkScale: 0.64, name: 'sanctuaryAlcoveColonettes' });
  const alcPed = new InstBatch(group, bankGeo('sanc:alcPediment', () => buildChippedBox(2.15, 0.24, 0.56, 383, 0.34)), mats.stone, 4, { inkScale: 0.62, name: 'sanctuaryAlcovePediments' });
  const alcBowl = new InstBatch(group, bankGeo('sanc:alcBowl', () => new THREE.CylinderGeometry(0.3, 0.18, 0.2, 12)), mats.brass, 4, { inkScale: 0.7, name: 'sanctuaryOfferingBowls' });
  const alcFlame = new InstBatch(group, bankGeo('sanc:alcFlame', () => new THREE.OctahedronGeometry(0.14, 0)), mats.lantern, 4, { inkScale: 0.5, cast: false, name: 'sanctuaryOfferingFlames' });
  for (let k = 0; k < 4; k++) {
    const a = alcAngles[k];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rB = 19.85;
    const rotT = -(a + Math.PI * 0.5); // local x tangential, local z radial
    const px = (rr, tt) => ca * rr - sa * tt;
    const pz = (rr, tt) => sa * rr + ca * tt;
    alcBase.add(px(rB, 0), 0.9 + 0.16, pz(rB, 0), 0, rotT, 0);
    alcBack.add(px(rB + 0.42, 0), 0.9 + 0.3 + 1.05, pz(rB + 0.42, 0), 0, rotT, 0);
    for (const tt of [-0.74, 0.74]) {
      alcCol.add(px(rB + 0.05, tt), 0.9 + 0.32 + 0.85, pz(rB + 0.05, tt), 0, rotT, 0);
    }
    alcPed.add(px(rB + 0.1, 0), 0.9 + 0.32 + 1.74, pz(rB + 0.1, 0), 0, rotT, 0);
    alcBowl.add(px(rB + 0.05, 0), 0.9 + 0.32 + 0.86 + 0.12, pz(rB + 0.05, 0), 0, rotT, 0);
    alcFlame.add(px(rB + 0.05, 0), 0.9 + 0.32 + 0.86 + 0.38, pz(rB + 0.05, 0), 0, rotT, 0, 1, 1.7, 1);
  }
  alcBase.finalize();
  alcBack.finalize();
  alcCol.finalize();
  alcPed.finalize();
  alcBowl.finalize();
  alcFlame.finalize();

  // -------------------------------------------------------------------------
  // 32 m DOUBLE-HELIX GRAND TOWER
  // -------------------------------------------------------------------------
  // Lotus pedestal
  const lotusPts = [
    new THREE.Vector2(0.01, 0), new THREE.Vector2(5.4, 0), new THREE.Vector2(4.6, 1.4),
    new THREE.Vector2(3.6, 3.2), new THREE.Vector2(4.2, 4.1), new THREE.Vector2(3.0, 5.2),
    new THREE.Vector2(2.4, 6.2), new THREE.Vector2(0.01, 6.4),
  ];
  const towerBase = addMesh(group, new THREE.LatheGeometry(lotusPts, 24), mats.stone, { inkScale: 0.66, name: 'sanctuaryLotusPedestal' });
  towerBase.position.y = 2.8;
  const baseRingBatch = new InstBatch(group, bankGeo('sanc:towerBaseBlock', () => buildChippedBox(1.2, 0.62, 1.02, 389, 0.38)), mats.stoneWarm, 18, { inkScale: 0.56, name: 'sanctuaryTowerPedestalBlocks' });
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    baseRingBatch.add(Math.cos(a) * 5.18, 3.16 + (rng() - 0.5) * 0.04, Math.sin(a) * 5.18, (rng() - 0.5) * 0.04, -a + (rng() - 0.5) * 0.05, 0, 1.0, 1, (Math.PI * 2 * 5.18 / 16 / 1.02) * 0.94);
  }
  baseRingBatch.finalize();

  // Helix curves
  const helixCurves = [];
  for (let hIdx = 0; hIdx < 2; hIdx++) {
    const startAngle = hIdx * Math.PI;
    const pts = [];
    const steps = 36;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const ang = startAngle + t * Math.PI * 4.2;
      const rad = lerp(4.4, 0.95, Math.pow(t, 0.82)) + Math.sin(t * Math.PI * 3) * 0.35;
      const y = 3.2 + t * 29.5;
      pts.push(new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad));
    }
    helixCurves.push(new THREE.CatmullRomCurve3(pts));
  }

  // Thin continuous structural spine (tapered) + individual stone cladding plates + brass rib-straps
  const helixPlateGeo = bankGeo('sanc:helixPlate', () => buildChippedBox(0.72, 0.98, 1.08, 397, 0.4));
  const helixBatch = new InstBatch(group, helixPlateGeo, mats.stoneWarm, 130, { inkScale: 0.55, name: 'sanctuaryHelixStoneCladding' });
  const strapGeo = bankGeo('sanc:helixStrap', () => new THREE.TorusGeometry(0.54, 0.085, 6, 14));
  const strapBatch = new InstBatch(group, strapGeo, mats.brass, 36, { inkScale: 0.7, name: 'sanctuaryBrassRibStraps' });
  const hDummy = new THREE.Object3D();
  for (let hIdx = 0; hIdx < 2; hIdx++) {
    const curve = helixCurves[hIdx];
    const tubeGeo = new THREE.TubeGeometry(curve, 72, 0.3, 7, false);
    const tp = tubeGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const y = tp.getY(i);
      const t = Math.max(0, Math.min(1, (y - 3.2) / 29.5));
      const cPt = curve.getPoint(t);
      const shrink = 1.0 - t * 0.52;
      tp.setXYZ(i, cPt.x + (tp.getX(i) - cPt.x) * shrink, cPt.y + (tp.getY(i) - cPt.y) * shrink, cPt.z + (tp.getZ(i) - cPt.z) * shrink);
    }
    tp.needsUpdate = true;
    tubeGeo.computeVertexNormals();
    addMesh(group, tubeGeo, hIdx === 0 ? mats.stone : mats.stoneWarm, { inkScale: 0.68, name: 'sanctuaryHelixSpine' });

    const SEG = 64;
    for (let s = 0; s < SEG; s++) {
      const t = (s + 0.5) / SEG;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const fs = 1.08 - t * 0.56;
      hDummy.position.copy(p);
      hDummy.lookAt(_TMP_V1.copy(p).add(tan));
      hDummy.rotateZ((rng() - 0.5) * 0.22);
      hDummy.rotateX((rng() - 0.5) * 0.1);
      hDummy.scale.set(fs, fs, 0.95 + rng() * 0.1);
      hDummy.updateMatrix();
      helixBatch.mesh.setMatrixAt(helixBatch.i++, hDummy.matrix);
      // Brass rib-strap every 4th segment
      if (s % 4 === 2) {
        hDummy.position.copy(p);
        hDummy.quaternion.setFromUnitVectors(_AXIS_Z, tan);
        hDummy.rotateZ(rng() * 6.28);
        hDummy.scale.set(fs, fs, fs);
        hDummy.updateMatrix();
        strapBatch.mesh.setMatrixAt(strapBatch.i++, hDummy.matrix);
      }
    }
  }
  helixBatch.finalize();
  strapBatch.finalize();

  // 4 ornate gallery decks with openwork railings
  const galleryHeights = [10.5, 17.5, 24.5, 30.2];
  const galleryRadii = [4.4, 3.6, 2.8, 2.2];
  const gPostGeo = bankGeo('sanc:galleryPost', () => buildChippedBox(0.15, 0.94, 0.15, 401, 0.26));
  const gPostBatch = new InstBatch(group, gPostGeo, mats.stone, 48, { inkScale: 0.6, name: 'sanctuaryGalleryPosts' });
  const gBalGeo = bankGeo('sanc:galleryBaluster', () => buildChippedBox(0.1, 0.62, 0.1, 409, 0.24));
  const gBalBatch = new InstBatch(group, gBalGeo, mats.stoneWarm, 64, { inkScale: 0.58, name: 'sanctuaryGalleryBalusters' });
  const gBracketGeo = bankGeo('sanc:galleryBracket', () => new THREE.BoxGeometry(0.56, 0.12, 0.16));
  const gBracketBatch = new InstBatch(group, gBracketGeo, mats.brass, 32, { inkScale: 0.7, name: 'sanctuaryGalleryBrackets' });
  for (let gi = 0; gi < 4; gi++) {
    const gy = galleryHeights[gi];
    const gr = galleryRadii[gi];
    const ring = addMesh(group, bankGeo(`sanc:galleryRing${gi}`, () => new THREE.TorusGeometry(gr, 0.34, 10, 40)), mats.stoneWarm, { inkScale: 0.66, name: 'sanctuaryGalleryRing' });
    ring.rotation.x = Math.PI / 2;
    ring.position.y = gy;
    const deckSlab = addMesh(group, bankGeo(`sanc:galleryDeck${gi}`, () => new THREE.CylinderGeometry(gr + 1.0, gr + 0.78, 0.24, 36)), mats.stone, { inkScale: 0.66, name: 'sanctuaryGalleryDeck' });
    deckSlab.position.y = gy - 0.04;
    const rail = addMesh(group, bankGeo(`sanc:galleryRail${gi}`, () => new THREE.TorusGeometry(gr + 1.02, 0.075, 7, 44)), mats.brass, { inkScale: 0.7, name: 'sanctuaryGalleryRail' });
    rail.rotation.x = Math.PI / 2;
    rail.position.y = gy + 0.98;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + gi * 0.2;
      gPostBatch.add(Math.cos(a) * (gr + 0.98), gy + 0.52, Math.sin(a) * (gr + 0.98), 0, -a, 0);
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + gi * 0.2 + 0.1;
      gBalBatch.add(Math.cos(a) * (gr + 1.0), gy + 0.42, Math.sin(a) * (gr + 1.0), 0, -a, 0);
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + gi * 0.3;
      gBracketBatch.add(Math.cos(a) * (gr + 0.42), gy - 0.42, Math.sin(a) * (gr + 0.42), 0.55, -a, 0);
    }
  }
  gPostBatch.finalize();
  gBalBatch.finalize();
  gBracketBatch.finalize();

  // 18 articulated brass wind-chime pipes (9 per helix) with rods, sails & clappers
  const chimes = [];
  const chimeRodGeo = bankGeo('sanc:chimeRodGeo', () => new THREE.CylinderGeometry(0.022, 0.022, 1, 5));
  const chimePipeGeos = [0, 1, 2, 3].map((k) => bankGeo(`sanc:chimePipe${k}`, () => new THREE.CylinderGeometry(0.075, 0.085, 1.72 + k * 0.34, 10)));
  const chimeRingGeo = bankGeo('sanc:chimeTopRing', () => new THREE.TorusGeometry(0.085, 0.028, 5, 10));
  const clapperGeo = bankGeo('sanc:chimeClapper', () => new THREE.CylinderGeometry(0.038, 0.048, 1, 6));
  const sailGeoB = buildLeafGeo(0.5, 0.9);
  for (let hIdx = 0; hIdx < 2; hIdx++) {
    const curve = helixCurves[hIdx];
    for (let c = 0; c < 9; c++) {
      const t = 0.2 + c * 0.086;
      const p = curve.getPointAt(t);
      const pivot = new THREE.Group();
      pivot.position.copy(p).multiplyScalar(0.94);
      pivot.position.y -= 0.12;
      group.add(pivot);
      const rodLen = 0.72;
      const pLen = 1.72 + ((c + hIdx) % 4) * 0.34;
      const rod = addMesh(pivot, chimeRodGeo, mats.brass, { inkScale: 0.74, name: 'sanctuaryChimeRod' });
      rod.scale.set(1, rodLen, 1);
      rod.position.y = -rodLen * 0.5;
      const topRing = addMesh(pivot, chimeRingGeo, mats.brass, { inkScale: 0.74 });
      topRing.rotation.x = Math.PI / 2;
      const pipe = addMesh(pivot, chimePipeGeos[(c + hIdx) % 4], mats.brass, { inkScale: 0.68, name: 'sanctuaryWindChimePipe' });
      pipe.position.y = -(rodLen + pLen * 0.5);
      const clapper = addMesh(pivot, clapperGeo, mats.terracotta, { inkScale: 0.7, name: 'sanctuaryChimeClapper' });
      clapper.scale.set(1, pLen * 0.55, 1);
      clapper.position.y = -(rodLen + pLen * 0.5);
      const sail = addMesh(pivot, sailGeoB, mats.tealBanner, { inkScale: 0.6, name: 'sanctuaryChimeSail' });
      sail.position.y = -(rodLen + pLen + 0.07);
      sail.rotation.y = (hIdx * 9 + c) * 0.7;
      // small brass sail collar
      const collar = addMesh(pivot, chimeRingGeo, mats.brass, { inkScale: 0.74 });
      collar.rotation.x = Math.PI / 2;
      collar.position.y = -(rodLen + pLen + 0.02);
      chimes.push({ group: pivot, clapper, phase: hIdx * 1.6 + c * 0.77, freq: 1.7 + (c % 3) * 0.22 });
    }
  }

  // 3 Giant Levitating Brass Resonance Rings with mechanical brackets, gear teeth & runes
  const grandRings = [];
  const ringConfigs = [
    { r: 8.6, tube: 0.24, y: 24.0, tiltX: 0.28, tiltZ: 0.15, speed: 0.32 },
    { r: 10.4, tube: 0.2, y: 25.2, tiltX: -0.35, tiltZ: 0.24, speed: -0.24 },
    { r: 6.4, tube: 0.18, y: 31.8, tiltX: 0.42, tiltZ: -0.3, speed: 0.48 },
  ];
  const ringGearGeo = bankGeo('sanc:ringGearTooth', () => new THREE.BoxGeometry(0.38, 0.24, 0.22));
  const ringRuneGeo = bankGeo('sanc:ringRune', () => new THREE.BoxGeometry(0.32, 0.08, 0.1));
  const ringBracketGeo = bankGeo('sanc:ringBracket', () => buildChippedBox(0.42, 0.5, 0.5, 419, 0.32));
  const ringBoltGeo = bankGeo('sanc:ringBolt', () => new THREE.IcosahedronGeometry(0.13, 1));
  for (let ri = 0; ri < ringConfigs.length; ri++) {
    const rc = ringConfigs[ri];
    const rGroup = new THREE.Group();
    rGroup.position.y = rc.y;
    rGroup.rotation.set(rc.tiltX, 0, rc.tiltZ);
    group.add(rGroup);
    addMesh(rGroup, bankGeo(`sanc:resonanceRing${ri}`, () => new THREE.TorusGeometry(rc.r, rc.tube, 10, 72)), mats.brass, { inkScale: 0.68, name: 'sanctuaryResonanceRing' });
    // 20 gear teeth around the rim
    const gear = new InstBatch(rGroup, ringGearGeo, mats.brass, 20, { inkScale: 0.66, name: 'sanctuaryRingGearTeeth' });
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      gear.add(Math.cos(a) * (rc.r + rc.tube + 0.16), Math.sin(a) * (rc.r + rc.tube + 0.16), 0, 0, 0, a, 1, 1, 1);
    }
    gear.finalize();
    // 20 engraved rune bars set proud on both faces of the ring
    const runes = new InstBatch(rGroup, ringRuneGeo, mats.terracotta, 40, { inkScale: 0.68, name: 'sanctuaryRingRunes' });
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2 + 0.1;
      for (const sz of [-1, 1]) {
        runes.add(Math.cos(a) * rc.r, Math.sin(a) * rc.r, sz * (rc.tube + 0.02), 0, 0, a + (k % 2 === 0 ? 0.6 : 1.57), 1, 1, 1);
      }
    }
    runes.finalize();
    // 4 mechanical bearing brackets with bronze bolts
    const brackets = new InstBatch(rGroup, ringBracketGeo, mats.stoneWarm, 4, { inkScale: 0.62, name: 'sanctuaryRingBrackets' });
    const bolts = new InstBatch(rGroup, ringBoltGeo, mats.brass, 8, { inkScale: 0.7 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
      brackets.add(Math.cos(a) * rc.r, Math.sin(a) * rc.r, 0, 0, 0, a, 1, 1, 1.0);
      for (const sz of [-1, 1]) {
        bolts.add(Math.cos(a) * (rc.r + rc.tube + 0.12), Math.sin(a) * (rc.r + rc.tube + 0.12), sz * 0.2, 0, 0, 0);
      }
    }
    brackets.finalize();
    bolts.finalize();
    const orbBatch = new InstBatch(rGroup, gemGeo, mats.teal, 4, { inkScale: 0.7 });
    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2;
      orbBatch.add(Math.cos(ba) * rc.r, Math.sin(ba) * rc.r, 0, 0, 0, ba, 2.4, 2.4, 2.4);
    }
    orbBatch.finalize();
    grandRings.push({ group: rGroup, speed: rc.speed, baseTiltX: rc.tiltX, baseTiltZ: rc.tiltZ, r: rc.r });
  }

  // Apex Grand Resonance Crystal framed by floating gold crown prongs
  const grandCrystalMat = createMoebiusMaterial(shared, {
    lightUniform: 'uTealAccent',
    shadowUniform: 'uFoliageShadow',
    emissive: 0.32,
    rimStrength: 0.6,
    hatchMult: 0.2,
  });
  const grandCrystal = addMesh(group, new THREE.OctahedronGeometry(2.35, 0), grandCrystalMat, { inkScale: 0.72, name: 'sanctuaryApexCrystal' });
  grandCrystal.scale.set(0.75, 1.75, 0.75);
  grandCrystal.position.y = 35.8;

  const crownGroup = new THREE.Group();
  group.add(crownGroup);
  const prongProfile = [
    [1.42, 32.55], [2.55, 33.25], [3.35, 34.9], [3.3, 37.0], [2.6, 39.2], [1.55, 41.15],
  ];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pts = prongProfile.map(([rad, y]) => new THREE.Vector3(ca * rad, y, sa * rad));
    const prong = addMesh(crownGroup, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.13, 6, false), mats.brass, { inkScale: 0.7, name: 'sanctuaryCrownProng' });
    prong.name = 'sanctuaryCrownProng';
    const tip = addMesh(crownGroup, bankGeo('sanc:crownTip', () => new THREE.IcosahedronGeometry(0.17, 1)), mats.brass, { inkScale: 0.72 });
    tip.position.set(ca * 1.55, 41.2, sa * 1.55);
    const gem = addMesh(crownGroup, bankGeo('sanc:crownGem', () => new THREE.OctahedronGeometry(0.16, 0)), mats.teal, { inkScale: 0.7 });
    gem.position.set(ca * 3.25, 36.1, sa * 3.25);
    gem.scale.set(0.8, 1.5, 0.8);
  }
  const crownCollar = addMesh(crownGroup, bankGeo('sanc:crownCollar', () => new THREE.TorusGeometry(1.42, 0.16, 8, 28)), mats.brass, { inkScale: 0.7, name: 'sanctuaryCrownCollar' });
  crownCollar.rotation.x = Math.PI / 2;
  crownCollar.position.y = 32.5;

  // Awakened triple-helix updraft ribbons (hidden until 5/5 towers awaken)
  const sanctuaryUpdraftRibbon = new THREE.Group();
  sanctuaryUpdraftRibbon.name = 'sanctuaryUpdraftRibbons';
  const sUpMat = createUpdraftRibbonMaterial(shared, { colorUniform: 'uGlowColor', opacity: 0.52, speed: 1.5 });
  for (let i = 0; i < 3; i++) {
    const pts = [];
    for (let s = 0; s <= 28; s++) {
      const t = s / 28;
      const a = (i * Math.PI * 2) / 3 + t * Math.PI * 3.5;
      const rad = 7.5 + t * 5.0;
      pts.push(new THREE.Vector3(Math.cos(a) * rad, 3.0 + t * 52, Math.sin(a) * rad));
    }
    const ribbon = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 42, 0.38, 5, false), sUpMat);
    ribbon.userData.surfaceId = allocSurfaceId();
    ribbon.castShadow = false;
    ribbon.receiveShadow = false;
    ribbon.renderOrder = 3;
    sanctuaryUpdraftRibbon.add(ribbon);
  }
  sanctuaryUpdraftRibbon.visible = false;
  group.add(sanctuaryUpdraftRibbon);
  if (excludeFromOutlines) excludeFromOutlines.push(sanctuaryUpdraftRibbon);

  // -------------------------------------------------------------------------
  // Per-frame animation
  // -------------------------------------------------------------------------
  function update(dt, elapsed, awakenedRatio = 0) {
    const awake = Math.max(0, Math.min(1, awakenedRatio));
    const boost = 1.0 + awake * 1.45;

    for (let i = 0; i < grandRings.length; i++) {
      const r = grandRings[i];
      r.group.rotation.y += dt * r.speed * boost;
      r.group.rotation.x = r.baseTiltX + Math.sin(elapsed * 0.45 + r.speed * 4) * 0.08;
    }

    grandCrystal.rotation.y = elapsed * 0.55 * boost;
    grandCrystal.position.y = 35.8 + Math.sin(elapsed * 1.4) * 0.65;
    const targetEm = 0.32 + awake * 0.68;
    grandCrystalMat.uniforms.uEmissive.value = lerp(grandCrystalMat.uniforms.uEmissive.value, targetEm, Math.min(1, dt * 1.5));

    crownGroup.rotation.y = -elapsed * (0.22 + awake * 0.3);
    crownGroup.position.y = Math.sin(elapsed * 1.1 + 0.7) * 0.24 + Math.sin(elapsed * 0.53) * 0.12;

    for (let i = 0; i < chimes.length; i++) {
      const c = chimes[i];
      const swingAmt = 0.075 + awake * 0.05 + (awake > 0.01 ? 0.05 : 0);
      c.group.rotation.z = Math.sin(elapsed * c.freq + c.phase) * swingAmt + Math.sin(elapsed * 0.63 + c.phase * 1.7) * 0.03;
      c.group.rotation.x = Math.cos(elapsed * c.freq * 0.76 + c.phase * 0.8) * swingAmt * 0.8;
      c.clapper.rotation.z = Math.sin(elapsed * 3.4 + c.phase * 2.0) * (0.18 + awake * 0.3);
    }
    for (let i = 0; i < archChimePipes.length; i++) {
      const c = archChimePipes[i];
      c.group.rotation.z = Math.sin(elapsed * 1.8 + c.phase) * 0.09 + Math.sin(elapsed * 0.7 + c.phase * 2.0) * 0.035;
      c.group.rotation.x = Math.cos(elapsed * 1.45 + c.phase * 0.7) * 0.06;
    }

    if (sanctuaryUpdraftRibbon.visible) {
      sanctuaryUpdraftRibbon.rotation.y += dt * (0.55 + awake * 0.9);
      const s = 0.92 + awake * 0.14 + Math.sin(elapsed * 1.6) * 0.035;
      sanctuaryUpdraftRibbon.scale.set(s, 1.0, s);
    }
  }

  return { group, grandRings, grandCrystal, grandCrystalMat, sanctuaryUpdraftRibbon, update };
}

// ============================================================================
// 5. LEVIATHAN RIBS · SUNKEN STARSHIP CORRIDOR (-95, -65)
//    9 monumental curving ribs clad in segmented hull armor plates, riveted
//    brass collars, recessed glyph panels, scalloped prayer banners, sagging
//    mooring cables, 12 ember braziers with rising sparks, 8 canyon sunbeams.
// ============================================================================
export function buildDetailedLeviathanRibs(mats, shared, excludeFromOutlines = []) {
  const rng = createRng(59233);
  const group = new THREE.Group();
  group.name = 'LeviathanRibsDetailed';

  const ribCount = 9;
  const sides = [-1, 1];
  const shoulders = Array.from({ length: ribCount }, () => [null, null]); // [rib][sideIndex]

  const armorGeo = buildChippedBox(0.96, 0.44, 2.5, 433, 0.38);
  const armorBatch = new InstBatch(group, armorGeo, mats.stone, 900, { inkScale: 0.55, name: 'leviathanHullArmorPlates' });
  const armorBatchWarm = new InstBatch(group, armorGeo, mats.stoneWarm, 520, { inkScale: 0.55, name: 'leviathanHullArmorPlatesWarm' });
  const panelGeo = buildChippedBox(0.74, 0.16, 0.62, 439, 0.3);
  const panelBatch = new InstBatch(group, panelGeo, mats.sandstone, 120, { inkScale: 0.6, name: 'leviathanGlyphPanels' });
  const glyphGeo = bankGeo('levi:glyphBar', () => new THREE.BoxGeometry(0.34, 0.1, 0.1));
  const glyphBatch = new InstBatch(group, glyphGeo, mats.brass, 450, { inkScale: 0.66, name: 'leviathanGlyphBars' });
  const rivetGeo = bankGeo('levi:rivet', () => new THREE.CylinderGeometry(0.095, 0.11, 0.16, 6));
  const rivetBatch = new InstBatch(group, rivetGeo, mats.brass, 450, { inkScale: 0.7, name: 'leviathanCollarRivets' });

  const d = new THREE.Object3D();
  const qFrame = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  const pW = new THREE.Vector3();
  const nLocal = new THREE.Vector3();
  const tW = new THREE.Vector3();
  const nW = new THREE.Vector3();
  const bW = new THREE.Vector3();
  const radialL = new THREE.Vector3();

  const setFrameAt = (pLocal, tanLocal, rotY, side, archH) => {
    // outward normal in the rib's local XY plane
    nLocal.set(-tanLocal.y, tanLocal.x, 0).normalize();
    radialL.set(pLocal.x - side * 1.4, pLocal.y - archH * 0.32, 0);
    if (nLocal.dot(radialL) < 0) nLocal.negate();
    // rotate into group/world space
    pW.copy(pLocal).applyAxisAngle(_UP, rotY);
    tW.copy(tanLocal).applyAxisAngle(_UP, rotY).normalize();
    nW.copy(nLocal).applyAxisAngle(_UP, rotY).normalize();
    bW.crossVectors(nW, tW).normalize();
    basis.makeBasis(bW, nW, tW);
    qFrame.setFromRotationMatrix(basis);
  };

  const stationTs = [];
  for (let s = 0; s < 16; s++) stationTs.push(0.035 + (s / 15) * 0.93);
  const glyphTs = [0.4, 0.49, 0.66];
  const glyphRolls = [0.62, -0.62];
  const plateRolls = [0, 1.15, -1.15];
  const collarHs = [0.28, 0.56, 0.8];
  const brazierRibs = [0, 2, 3, 5, 6, 8];
  const brazierSpots = [];

  for (let i = 0; i < ribCount; i++) {
    const t = i / (ribCount - 1);
    const along = lerp(-52, 52, t);
    const acrossOffset = Math.sin(along * 0.025) * 9.5;
    const cx = LANDMARKS.leviathan.x + along * -0.7071 + acrossOffset * 0.7071;
    const cz = LANDMARKS.leviathan.z + along * -0.7071 - acrossOffset * 0.7071;
    const cy = getTerrainHeight(cx, cz);

    const archScale = 0.66 + Math.sin(t * Math.PI) * 0.44;
    const halfSpan = 12.5 + Math.sin(t * Math.PI) * 4.5;
    const archH = 27.5 * archScale;
    const tubeR = 1.38 * (0.72 + Math.sin(t * Math.PI) * 0.35);

    const ribPair = new THREE.Group();
    ribPair.position.set(cx, cy - 1.5, cz);
    const tangentAcrossSlope = Math.cos(along * 0.025) * 9.5 * 0.025;
    const rotY = Math.PI * 0.25 - Math.atan(tangentAcrossSlope);
    ribPair.rotation.y = rotY;
    group.add(ribPair);

    for (let si = 0; si < 2; si++) {
      const side = sides[si];
      const ribPts = [
        new THREE.Vector3(side * (halfSpan + 3.2), -3.0, 0),
        new THREE.Vector3(side * (halfSpan + 1.2), archH * 0.28, 0.8),
        new THREE.Vector3(side * (halfSpan * 0.78), archH * 0.66, 1.5),
        new THREE.Vector3(side * (halfSpan * 0.34), archH * 0.94, 0.9),
        new THREE.Vector3(side * 1.45, archH * 1.02, 0.0),
      ];
      const ribCurve = new THREE.CatmullRomCurve3(ribPts);

      // Continuous dark vertebral spine (tapered tube)
      const rGeo = new THREE.TubeGeometry(ribCurve, 30, tubeR * 0.72, 9, false);
      const rp = rGeo.attributes.position;
      for (let vi = 0; vi < rp.count; vi++) {
        const y = rp.getY(vi);
        const nt = Math.max(0, Math.min(1, (y + 3.0) / (archH * 1.05 + 3.0)));
        const pt = ribCurve.getPoint(nt);
        const sc = 1.08 - nt * 0.56;
        rp.setXYZ(vi, pt.x + (rp.getX(vi) - pt.x) * sc, pt.y + (rp.getY(vi) - pt.y) * sc, pt.z + (rp.getZ(vi) - pt.z) * sc);
      }
      rp.needsUpdate = true;
      rGeo.computeVertexNormals();
      const spine = addMesh(ribPair, rGeo, i % 2 === 0 ? mats.stone : mats.stoneWarm, { inkScale: 0.68, name: 'leviathanRibSpine' });
      spine.name = 'leviathanRibSpine';

      // Segmented carved hull armor plates wrapping the rib
      for (let s = 0; s < stationTs.length; s++) {
        const ts = stationTs[s];
        const fs = 1.08 - ts * 0.56;
        const pL = ribCurve.getPoint(ts);
        const tanL = ribCurve.getTangent(ts);
        setFrameAt(pL, tanL, rotY, side, archH);
        const rOff = tubeR * fs * 0.74 + 0.15;
        for (let ri = 0; ri < plateRolls.length; ri++) {
          const roll = plateRolls[ri] + (rng() - 0.5) * 0.07;
          const miss = hashNoise(i * 7.1 + s * 3.3, si * 5.7 + ri * 2.9, 4.4) < 0.035;
          if (miss) continue;
          d.position.copy(pW).add(ribPair.position);
          d.quaternion.copy(qFrame);
          d.rotateZ(roll);
          d.translateY(rOff * fs * (0.98 + rng() * 0.05));
          d.translateX((rng() - 0.5) * 0.06);
          d.rotateY((rng() - 0.5) * 0.05);
          d.rotateX((rng() - 0.5) * 0.06);
          d.scale.set(0.9 + hashNoise(s * 2.1, ri * 3.7, i * 1.3) * 0.24, fs * (0.9 + rng() * 0.2), fs * (0.9 + rng() * 0.12));
          d.updateMatrix();
          const batch = (i + ri + s) % 2 === 0 ? armorBatch : armorBatchWarm;
          batch.mesh.setMatrixAt(batch.i++, d.matrix);
        }
      }

      // Recessed Moebius glyph panels with raised brass rune strokes
      for (let g = 0; g < glyphTs.length; g++) {
        const tg = glyphTs[g];
        const fg = 1.08 - tg * 0.56;
        const pL = ribCurve.getPoint(tg);
        const tanL = ribCurve.getTangent(tg);
        setFrameAt(pL, tanL, rotY, side, archH);
        const rPanel = tubeR * fg * 0.74 + 0.13;
        for (let ri = 0; ri < glyphRolls.length; ri++) {
          const roll = glyphRolls[ri];
          // panel
          d.position.copy(pW).add(ribPair.position);
          d.quaternion.copy(qFrame);
          d.rotateZ(roll);
          d.translateY(rPanel);
          d.scale.set(fg, fg, fg);
          d.updateMatrix();
          panelBatch.mesh.setMatrixAt(panelBatch.i++, d.matrix);
          // 4 rune strokes on the panel outer face
          for (let k = 0; k < 4; k++) {
            d.position.copy(pW).add(ribPair.position);
            d.quaternion.copy(qFrame);
            d.rotateZ(roll);
            const dz = -0.2 + k * 0.135;
            const dx = (k % 2 === 0 ? -0.1 : 0.12) * (g % 2 === 0 ? 1 : -1);
            d.translateX(dx * fg);
            d.translateY((rPanel + 0.1) * fg);
            d.translateZ((dz + (ri === 0 ? 0.02 : -0.02)) * fg);
            d.rotateZ(k % 2 === 0 ? 0.6 : Math.PI * 0.5);
            d.scale.set((0.62 + 0.38 * hashNoise(g * 5.1 + k * 2.3, i * 3.7, si * 1.9 + ri)) * fg, fg, fg);
            d.updateMatrix();
            glyphBatch.mesh.setMatrixAt(glyphBatch.i++, d.matrix);
          }
        }
      }

      // 3 riveted brass collar bands with visible protruding rivet bolts
      for (let ci = 0; ci < collarHs.length; ci++) {
        const ht = collarHs[ci];
        const hp = ribCurve.getPoint(ht);
        const hTan = ribCurve.getTangent(ht);
        const rC = tubeR * (1.16 - ht * 0.5);
        const hoop = addMesh(ribPair, new THREE.TorusGeometry(rC, 0.22, 8, 22), mats.brass, { inkScale: 0.7, name: 'leviathanBrassCollar' });
        hoop.position.copy(hp);
        hoop.quaternion.setFromUnitVectors(_AXIS_Z, hTan);
        hoop.name = 'leviathanBrassCollar';
        // rivet bolts around the collar
        _TMP_V1.crossVectors(hTan, _UP);
        if (_TMP_V1.lengthSq() < 1e-4) _TMP_V1.set(1, 0, 0);
        _TMP_V1.normalize();
        _TMP_V2.crossVectors(hTan, _TMP_V1).normalize();
        for (let rv = 0; rv < 8; rv++) {
          const a = (rv / 8) * Math.PI * 2 + ci * 0.3;
          _TMP_V3.copy(_TMP_V1).multiplyScalar(Math.cos(a)).addScaledVector(_TMP_V2, Math.sin(a));
          const pLocalR = _TMP_V3.clone().multiplyScalar(rC + 0.2).add(hp);
          pLocalR.applyAxisAngle(_UP, rotY).add(ribPair.position);
          _TMP_Q1.setFromUnitVectors(_UP, _TMP_V3.clone().applyAxisAngle(_UP, rotY).normalize());
          rivetBatch.addQ(pLocalR.x, pLocalR.y, pLocalR.z, _TMP_Q1, 1, 1, 1);
        }
      }

      // Shoulder anchor point for sagging mooring cables
      const shL = ribCurve.getPoint(0.72);
      shoulders[i][si] = shL.clone().applyAxisAngle(_UP, rotY).add(ribPair.position);

      // Scalloped tattered prayer banner hung from an iron crossbar with hooks
      const bp = ribCurve.getPoint(0.6);
      const barMesh = addMesh(ribPair, bankGeo('levi:crossbar', () => {
        const bar = new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6);
        bar.rotateX(Math.PI / 2);
        bar.translate(0, 0, 0);
        const hookA = new THREE.TorusGeometry(0.15, 0.035, 5, 12);
        hookA.translate(0, -0.06, 1.3);
        const hookB = new THREE.TorusGeometry(0.15, 0.035, 5, 12);
        hookB.translate(0, -0.06, -1.3);
        return mergeGeos([bar, hookA, hookB]);
      }), mats.stone, { inkScale: 0.74, name: 'leviathanBannerCrossbar' });
      barMesh.position.set(bp.x, bp.y - 0.82, bp.z);
      const banLen = 5.2 * archScale;
      const banMat = (i + si) % 2 === 0 ? mats.terracottaBanner : mats.tealBanner;
      const ban = addMesh(ribPair, buildTapestryGeo(banLen, 1.32, 11 + i * 2 + si, 3), banMat, { inkScale: 0.62, name: 'leviathanPrayerBanner' });
      ban.position.set(bp.x, bp.y - 0.9, bp.z + (si === 0 ? 0.42 : -0.42));
      ban.name = 'leviathanPrayerBanner';
    }

    // Sculpted nave stone braziers on selected ribs (both sides)
    if (brazierRibs.indexOf(i) !== -1) {
      for (let si = 0; si < 2; si++) {
        const side = sides[si];
        const lx = side * (halfSpan * 0.6);
        brazierSpots.push({ x: cx + lx * Math.cos(rotY), y: cy - 1.5, z: cz - lx * Math.sin(rotY), rib: i, side });
      }
    }
  }
  armorBatch.mesh.count = armorBatch.i;
  armorBatch.mesh.instanceMatrix.needsUpdate = true;
  armorBatch.mesh.computeBoundingSphere();
  armorBatchWarm.mesh.count = armorBatchWarm.i;
  armorBatchWarm.mesh.instanceMatrix.needsUpdate = true;
  armorBatchWarm.mesh.computeBoundingSphere();
  panelBatch.finalize();
  glyphBatch.finalize();
  rivetBatch.finalize();

  // Sagging braided mooring cables linking adjacent rib shoulders
  for (let i = 0; i < ribCount - 1; i++) {
    for (let si = 0; si < 2; si++) {
      const pA = shoulders[i][si];
      const pB = shoulders[i + 1][si];
      const sag = 1.7 + hashNoise(i * 3.1, si * 5.7, 1.9) * 1.6;
      const mid = pA.clone().add(pB).multiplyScalar(0.5);
      const dir = pB.clone().sub(pA);
      const pts = [
        pA.clone(),
        pA.clone().addScaledVector(dir, 0.24).add(new THREE.Vector3(0, -sag * 0.42, 0)),
        mid.clone().add(new THREE.Vector3(0, -sag, 0)),
        pA.clone().addScaledVector(dir, 0.76).add(new THREE.Vector3(0, -sag * 0.42, 0)),
        pB.clone(),
      ];
      const cable = addMesh(group, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.075, 5, false), mats.terracotta, { inkScale: 0.68, name: 'leviathanMooringCable' });
      cable.name = 'leviathanMooringCable';
    }
  }

  // -------------------------------------------------------------------------
  // 12 sculpted nave stone braziers with glowing ember coals & rising sparks
  // -------------------------------------------------------------------------
  const emberMat = createMoebiusMaterial(shared, {
    lightUniform: 'uLanternGlow',
    shadowUniform: 'uTerracottaShadow',
    emissive: 0.82,
    rimStrength: 0.4,
    hatchMult: 0.15,
  });
  if (shared.uLanternGlow) emberMat.uniforms.uEmissiveColor = shared.uLanternGlow;

  const brazBaseBatch = new InstBatch(group, bankGeo('levi:brazierBase', () => buildChippedBox(0.92, 0.32, 0.92, 443, 0.38)), mats.stoneWarm, 12, { inkScale: 0.6, name: 'leviathanBrazierBases' });
  const brazShaftGeo = buildFlutedColumnGeo(0.3, 2.5, 8, 0.06, 0.78);
  const brazShaftBatch = new InstBatch(group, brazShaftGeo, mats.stone, 12, { inkScale: 0.62, name: 'leviathanBrazierPedestals' });
  const bowlGeo = bankGeo('levi:brazierBowl', () => {
    const pts = [
      new THREE.Vector2(0.05, 0.0), new THREE.Vector2(0.42, 0.02), new THREE.Vector2(0.58, 0.2),
      new THREE.Vector2(0.64, 0.44), new THREE.Vector2(0.56, 0.46), new THREE.Vector2(0.46, 0.25),
      new THREE.Vector2(0.06, 0.12),
    ];
    const g = new THREE.LatheGeometry(pts, 14);
    g.computeVertexNormals();
    return g;
  });
  const brazBowlBatch = new InstBatch(group, bowlGeo, mats.terracotta, 12, { inkScale: 0.66, name: 'leviathanBrazierBowls' });
  const coalGeo = bankGeo('levi:emberCoal', () => new THREE.OctahedronGeometry(0.16, 0));
  const coalBatch = new InstBatch(group, coalGeo, emberMat, 64, { inkScale: 0.6, cast: false, name: 'leviathanEmberCoals' });

  for (let b = 0; b < brazierSpots.length; b++) {
    const sp = brazierSpots[b];
    brazBaseBatch.add(sp.x, sp.y + 0.18, sp.z, 0, b * 0.7, 0);
    brazShaftBatch.add(sp.x, sp.y + 0.34 + 1.25, sp.z, 0, b * 0.5, 0, 1, 1, 1);
    brazBowlBatch.add(sp.x, sp.y + 2.72, sp.z, 0, b * 0.9, 0, 1, 1, 1);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + b * 0.8;
      const rr = k === 0 ? 0 : 0.3 + (k % 2) * 0.08;
      coalBatch.add(sp.x + Math.cos(a) * rr, sp.y + 2.94 + (k % 2) * 0.05, sp.z + Math.sin(a) * rr, a * 0.7, a, a * 0.5, 0.8 + (k % 3) * 0.22, 0.8, 0.8 + (k % 3) * 0.22);
    }
  }
  brazBaseBatch.finalize();
  brazShaftBatch.finalize();
  brazBowlBatch.finalize();
  coalBatch.finalize();

  // Rising glowing ember sparks (animated InstancedMesh)
  const SPARKS_PER = 12;
  const sparkMat = createMoebiusMaterial(shared, {
    lightUniform: 'uLanternGlow',
    shadowUniform: 'uLanternGlow',
    emissive: 1.0,
    rimStrength: 0.2,
    hatchMult: 0.0,
    gouacheStrength: 0.0,
  });
  if (shared.uLanternGlow) sparkMat.uniforms.uEmissiveColor = shared.uLanternGlow;
  sparkMat.uniforms.uEmissive.value = 1.0;
  const sparkBatch = new InstBatch(group, bankGeo('levi:spark', () => new THREE.OctahedronGeometry(0.06, 0)), sparkMat, brazierSpots.length * SPARKS_PER, { inkScale: 0.5, cast: false, receive: false, dynamic: true, name: 'leviathanEmberSparks' });
  const sparks = [];
  for (let b = 0; b < brazierSpots.length; b++) {
    const sp = brazierSpots[b];
    for (let k = 0; k < SPARKS_PER; k++) {
      sparks.push({
        x: sp.x + (rng() - 0.5) * 0.42,
        y: sp.y + 2.98,
        z: sp.z + (rng() - 0.5) * 0.42,
        phase: rng(),
        speed: 0.12 + rng() * 0.15,
        rise: 3.0 + rng() * 2.9,
        swirl: 0.14 + rng() * 0.42,
        swirlSpeed: 1.1 + rng() * 1.8,
        drift: (rng() - 0.5) * 0.9,
        size: 0.7 + rng() * 0.9,
      });
    }
  }
  const sparkDummy = new THREE.Object3D();
  const updateSparks = (elapsed) => {
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      let cyc = (elapsed * s.speed + s.phase) % 1;
      if (cyc < 0) cyc += 1;
      const ang = elapsed * s.swirlSpeed + s.phase * 31.0;
      const rad = s.swirl * (0.4 + cyc);
      sparkDummy.position.set(
        s.x + Math.cos(ang) * rad + s.drift * cyc,
        s.y + cyc * s.rise,
        s.z + Math.sin(ang) * rad + s.drift * 0.7 * cyc
      );
      const sc = s.size * (1 - cyc * 0.7) * (0.55 + 0.45 * Math.sin(Math.min(1, cyc * 6) * Math.PI * 0.5));
      sparkDummy.rotation.set(ang * 0.7, ang, ang * 0.5);
      sparkDummy.scale.setScalar(Math.max(0.05, sc));
      sparkDummy.updateMatrix();
      sparkBatch.mesh.setMatrixAt(i, sparkDummy.matrix);
    }
    sparkBatch.mesh.instanceMatrix.needsUpdate = true;
  };
  sparkBatch.mesh.count = sparks.length;
  updateSparks(0);

  // -------------------------------------------------------------------------
  // 8 dramatic volumetric canyon sunbeams slanting through the rib gaps
  // -------------------------------------------------------------------------
  const beams = [];
  for (let g = 0; g < ribCount - 1; g++) {
    const along = lerp(-52, 52, (g + 0.5) / (ribCount - 1));
    const acrossOffset = Math.sin(along * 0.025) * 9.5;
    const bx = LANDMARKS.leviathan.x + along * -0.7071 + acrossOffset * 0.7071;
    const bz = LANDMARKS.leviathan.z + along * -0.7071 - acrossOffset * 0.7071;
    const gy = getTerrainHeight(bx, bz);
    beams.push(addSunbeam(group, shared, excludeFromOutlines, {
      anchor: new THREE.Vector3(bx, gy + 1.2, bz),
      height: 31 + (g % 2) * 4.0,
      rTop: 2.1,
      rBottom: 8.8 + (g % 3) * 0.9,
      strength: 0.78 + (g % 2) * 0.1,
      phase: g * 1.61,
    }));
  }
  for (let i = 0; i < beams.length; i++) orientSunbeam(beams[i], shared);

  function update(dt, elapsed) {
    updateSparks(elapsed);
    for (let i = 0; i < beams.length; i++) orientSunbeam(beams[i], shared);
  }

  return { group, update };
}

// ============================================================================
// 6. WIND-CHIME TOWER MICRO-DETAIL ENHANCER
//    Adds individual dais border stones, an inlaid brass compass ring with
//    rune wedges, 4 buttress brackets with bronze bolts, an anemometer axle
//    gear & bearings, leaf wind-catchers + clappers on every chime, and a
//    slender brass lantern cage around the resonance crystal.
// ============================================================================
export function buildTowerMicroDetails(towerGroup, towerIndex, mats, shared) {
  const rng = createRng(3100 + towerIndex * 97);
  const added = new THREE.Group();
  added.name = `towerMicroDetails_${towerIndex}`;
  towerGroup.add(added);

  // --- Chipped dais border stones + buried foundation skirt ---
  const borderGeo = bankGeo('tower:daisBorder', () => buildChippedBox(0.64, 0.26, 1.9, 503, 0.36));
  const borderBatch = new InstBatch(added, borderGeo, mats.stoneWarm, 34, { inkScale: 0.56, name: 'towerDaisBorderStones' });
  const n1 = 18;
  for (let k = 0; k < n1; k++) {
    if (hashNoise(k * 3.1, towerIndex * 7.7, 1.9) < 0.05) continue;
    const a = (k / n1) * Math.PI * 2 + towerIndex * 0.11;
    const arc = (Math.PI * 2 * 5.88) / n1;
    borderBatch.add(Math.cos(a) * 5.88, 0.72 + (rng() - 0.5) * 0.03, Math.sin(a) * 5.88, (rng() - 0.5) * 0.03, -a + (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.025, 0.93 + rng() * 0.1, 1, (arc * 0.95) / 1.9);
  }
  const skirtGeo = bankGeo('tower:daisSkirt', () => buildChippedBox(0.72, 0.95, 2.0, 509, 0.36));
  const skirtBatch = new InstBatch(added, skirtGeo, mats.stone, 16, { inkScale: 0.58, name: 'towerDaisFoundationStones' });
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.22 + towerIndex * 0.17;
    const arc = (Math.PI * 2 * 6.14) / 14;
    skirtBatch.add(Math.cos(a) * 6.14, -0.22 + (rng() - 0.5) * 0.05, Math.sin(a) * 6.14, 0, -a, 0, 0.94 + rng() * 0.08, 0.9 + rng() * 0.16, (arc * 0.95) / 2.0);
  }
  const n2 = 12;
  for (let k = 0; k < n2; k++) {
    if (hashNoise(k * 5.3, towerIndex * 3.3, 4.4) < 0.06) continue;
    const a = (k / n2) * Math.PI * 2 + 0.1;
    const arc = (Math.PI * 2 * 4.06) / n2;
    borderBatch.add(Math.cos(a) * 4.06, 1.3 + (rng() - 0.5) * 0.025, Math.sin(a) * 4.06, (rng() - 0.5) * 0.025, -a + (rng() - 0.5) * 0.03, 0, 0.88 + rng() * 0.08, 1, (arc * 0.95) / 1.9);
  }
  borderBatch.finalize();
  skirtBatch.finalize();

  // --- Inlaid brass compass ring & directional rune wedges on dais-2 floor ---
  const floorY = 1.215;
  for (const rr of [3.02, 2.56, 2.08]) {
    const ring = addMesh(added, bankGeo(`tower:compassRing${rr}`, () => new THREE.TorusGeometry(rr, rr > 2.9 ? 0.06 : 0.045, 6, 48)), mats.brass, { inkScale: 0.7, name: 'towerCompassRing' });
    ring.rotation.x = Math.PI / 2;
    ring.position.y = floorY;
  }
  const cTickGeo = bankGeo('tower:compassTick', () => new THREE.BoxGeometry(0.34, 0.045, 0.065));
  const cTickBatch = new InstBatch(added, cTickGeo, mats.brass, 32, { inkScale: 0.68, name: 'towerCompassTicks' });
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2;
    cTickBatch.add(Math.cos(a) * 2.86, floorY + 0.02, Math.sin(a) * 2.86, 0, -a, 0, k % 4 === 0 ? 1.45 : 0.8, 1, 1);
  }
  cTickBatch.finalize();
  const wedgeGeo = bankGeo('tower:runeWedge', () => { const g = new THREE.ConeGeometry(0.15, 0.5, 3); g.rotateZ(-Math.PI / 2); g.scale(1, 1, 0.26); return g; });
  const wedgeBatch = new InstBatch(added, wedgeGeo, mats.brass, 8, { inkScale: 0.68, name: 'towerDirectionalRuneWedges' });
  const wGemBatch = new InstBatch(added, bankGeo('tower:compassGem', () => new THREE.OctahedronGeometry(0.095, 0)), mats.teal, 8, { inkScale: 0.7, name: 'towerCompassGems' });
  const runeBarGeo = bankGeo('tower:compassRune', () => new THREE.BoxGeometry(0.26, 0.045, 0.075));
  const runeBarBatch = new InstBatch(added, runeBarGeo, mats.brass, 24, { inkScale: 0.68, name: 'towerCompassRunes' });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = 2.56;
    wedgeBatch.add(ca * r, floorY + 0.075, sa * r, 0, -a, 0, 1, 1, 1);
    wGemBatch.add(ca * (r - 0.32), floorY + 0.085, sa * (r - 0.32), 0, -a, 0, 1, 1, 1);
    // three broken-stroke rune bars per direction
    runeBarBatch.add(ca * 3.24 - sa * 0.2, floorY + 0.06, sa * 3.24 + ca * 0.2, 0, -a, 0, k % 2 === 0 ? 1 : 0.72, 1, 1);
    runeBarBatch.add(ca * 3.36 + sa * 0.22, floorY + 0.06, sa * 3.36 - ca * 0.22, 0, -a + Math.PI * 0.5, 0, 0.72, 1, 1);
    runeBarBatch.add(ca * 3.46 - sa * 0.12, floorY + 0.06, sa * 3.46 + ca * 0.12, 0, -a + 0.6, 0, k % 3 === 0 ? 0.9 : 0.55, 1, 1);
  }
  wedgeBatch.finalize();
  wGemBatch.finalize();
  runeBarBatch.finalize();

  // --- 4 carved buttress collar brackets with bronze bolts & volute scrolls ---
  const bracketGeo = bankGeo('tower:buttressBracket', () => buildChippedBox(0.64, 0.62, 0.96, 521, 0.38));
  const bracketBatch = new InstBatch(added, bracketGeo, mats.stoneWarm, 4, { inkScale: 0.6, name: 'towerButtressBrackets' });
  const boltGeo = bankGeo('tower:bronzeBolt', () => new THREE.CylinderGeometry(0.075, 0.085, 0.14, 6));
  const boltBatch = new InstBatch(added, boltGeo, mats.brass, 8, { inkScale: 0.72, name: 'towerBracketBolts' });
  const voluteGeo = bankGeo('tower:bracketVolute', () => new THREE.TorusGeometry(0.21, 0.07, 6, 14, Math.PI * 1.45));
  const voluteBatch = new InstBatch(added, voluteGeo, mats.stone, 4, { inkScale: 0.64, name: 'towerBracketScrolls' });
  for (let leg = 0; leg < 4; leg++) {
    const a = (leg / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    bracketBatch.add(ca * 3.52, 0.98, sa * 3.52, 0, -a, 0, 1, 1, 1.0);
    voluteBatch.add(ca * 3.86, 1.34, sa * 3.86, 0, -a, leg * 0.5 + 0.6, 1, 1, 1);
    for (const dy of [-0.16, 0.16]) {
      _TMP_Q1.setFromUnitVectors(_UP, _TMP_V1.set(ca, 0, sa));
      boltBatch.addQ(ca * 3.86, 0.98 + dy, sa * 3.86, _TMP_Q1, 1, 1, 1);
    }
  }
  bracketBatch.finalize();
  boltBatch.finalize();
  voluteBatch.finalize();

  // --- Articulated anemometer axle gear & bearings ---
  let vaneGroup = null;
  towerGroup.traverse((o) => {
    if (o.isGroup && Math.abs(o.position.y - 18.8) < 0.02) vaneGroup = o;
  });
  const gearHost = vaneGroup || added;
  const gearY = vaneGroup ? -0.5 : 18.3;
  const gearRing = addMesh(gearHost, bankGeo('tower:axleGearRing', () => { const g = new THREE.TorusGeometry(0.52, 0.085, 7, 22); g.rotateX(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'towerAnemometerGearRing' });
  gearRing.position.y = gearY;
  const gearHub = addMesh(gearHost, bankGeo('tower:axleGearHub', () => new THREE.CylinderGeometry(0.24, 0.28, 0.24, 10)), mats.brass, { inkScale: 0.72, name: 'towerAnemometerGearHub' });
  gearHub.position.y = gearY;
  const toothGeo = bankGeo('tower:axleGearTooth', () => new THREE.BoxGeometry(0.26, 0.2, 0.1));
  const toothBatch = new InstBatch(gearHost, toothGeo, mats.brass, 12, { inkScale: 0.68, name: 'towerAnemometerGearTeeth' });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    toothBatch.add(Math.cos(a) * 0.7, gearY, Math.sin(a) * 0.7, 0, -a + Math.PI * 0.5, 0, 1, 1, 1);
  }
  toothBatch.finalize();
  // static bronze pillow bearings clamped around the mast
  for (const by of [17.86, 18.46]) {
    const collar = addMesh(added, bankGeo('tower:mastBearing', () => { const g = new THREE.TorusGeometry(0.24, 0.09, 6, 16); g.rotateX(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'towerAnemometerBearing' });
    collar.position.y = by;
  }
  const yoke = addMesh(added, bankGeo('tower:bearingYoke', () => new THREE.BoxGeometry(1.16, 0.12, 0.22)), mats.stoneWarm, { inkScale: 0.64, name: 'towerBearingYoke' });
  yoke.position.y = 18.0;
  yoke.rotation.y = Math.PI * 0.5;
  for (const sx of [-1, 1]) {
    const yokeBolt = addMesh(added, bankGeo('tower:yokeBolt', () => new THREE.IcosahedronGeometry(0.09, 0)), mats.brass, { inkScale: 0.72 });
    yokeBolt.position.set(sx * 0.5, 18.0, 0);
  }

  // --- Clapper striker + carved leaf wind-catcher on each of the 6 chime pipes ---
  const pipes = [];
  towerGroup.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.type === 'CylinderGeometry') {
      const p = o.geometry.parameters;
      if (p.height > 1.0 && Math.abs(p.radiusTop - 0.075) < 0.002 && Math.abs(p.radiusBottom - 0.085) < 0.002) pipes.push(o);
    }
  });
  pipes.sort((a, b) => Math.atan2(a.position.z, a.position.x) - Math.atan2(b.position.z, b.position.x));
  const leafGeo = buildLeafGeo(0.4, 0.8);
  const clapRodGeo = bankGeo('tower:clapRod', () => new THREE.CylinderGeometry(0.024, 0.024, 1, 5));
  const strikerGeo = bankGeo('tower:clapStriker', () => new THREE.IcosahedronGeometry(0.085, 1));
  const mouthRingGeo = bankGeo('tower:chimeMouthRing', () => { const g = new THREE.TorusGeometry(0.1, 0.03, 5, 12); g.rotateX(Math.PI / 2); return g; });
  for (let c = 0; c < pipes.length; c++) {
    const pipe = pipes[c];
    const pLen = pipe.geometry.parameters.height;
    const rod = addMesh(pipe, clapRodGeo, mats.terracotta, { inkScale: 0.68, name: 'towerChimeClapperRod' });
    rod.scale.set(1, pLen - 0.34, 1);
    rod.position.y = 0.02;
    const striker = addMesh(pipe, strikerGeo, mats.terracotta, { inkScale: 0.68, name: 'towerChimeStriker' });
    striker.position.y = -pLen * 0.5 + 0.3;
    const leaf = addMesh(pipe, leafGeo, mats.tealBanner, { inkScale: 0.6, name: 'towerChimeLeafCatcher' });
    leaf.position.y = -pLen * 0.5 - 0.44;
    leaf.rotation.y = c * 1.05 + towerIndex * 0.4;
    const mouth = addMesh(pipe, mouthRingGeo, mats.brass, { inkScale: 0.72 });
    mouth.position.y = -pLen * 0.5 - 0.05;
    const tip = addMesh(pipe, bankGeo('tower:leafTipBead', () => new THREE.SphereGeometry(0.055, 6, 5)), mats.brass, { inkScale: 0.72 });
    tip.position.y = -pLen * 0.5 - 0.46;
    // subtle per-tower rotation so leaf faces vary
    pipe.rotation.y = (c % 2 === 0 ? 0.16 : -0.12) * (towerIndex % 2 === 0 ? 1 : -1);
  }

  // --- Delicate lantern cage bars around the resonance crystal ---
  const cageParts = [];
  const cageTop = 8.12;
  const cageBot = 4.3;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.2;
    const pts = [];
    for (let s = 0; s <= 6; s++) {
      const t = s / 6;
      const rad = 0.94 + Math.sin(t * Math.PI) * 0.36;
      pts.push(new THREE.Vector3(Math.cos(a) * rad, lerp(cageBot, cageTop, t), Math.sin(a) * rad));
    }
    cageParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.032, 5, false));
  }
  for (const yy of [cageBot, lerp(cageBot, cageTop, 0.25), lerp(cageBot, cageTop, 0.75), cageTop]) {
    const rad = yy < cageBot + 0.01 || yy > cageTop - 0.01 ? 0.94 : 1.24;
    const g = new THREE.TorusGeometry(rad, 0.042, 5, 20);
    g.rotateX(Math.PI / 2);
    g.translate(0, yy, 0);
    cageParts.push(g);
  }
  const cage = addMesh(added, mergeGeos(cageParts), mats.brass, { inkScale: 0.66, name: 'towerCrystalLanternCage' });
  cage.name = 'towerCrystalLanternCage';
  const cageKnobBatch = new InstBatch(added, bankGeo('tower:cageKnob', () => new THREE.IcosahedronGeometry(0.06, 0)), mats.brass, 12, { inkScale: 0.72, name: 'towerCageFinials' });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.2;
    cageKnobBatch.add(Math.cos(a) * 0.94, cageTop + 0.05, Math.sin(a) * 0.94, 0, 0, 0);
    cageKnobBatch.add(Math.cos(a) * 0.94, cageBot - 0.05, Math.sin(a) * 0.94, 0, 0, 0);
  }
  cageKnobBatch.mesh.count = cageKnobBatch.i;
  cageKnobBatch.mesh.instanceMatrix.needsUpdate = true;
  cageKnobBatch.mesh.computeBoundingSphere();
  // halo ring at -1.5 scale? keep existing.

  return added;
}

// ============================================================================
// 7. CLOUD-GATE SKY-ARCHWAY LAUNCH GATE & STEPPED WIND-ALTAR (-105, 85)
// ============================================================================
export function buildCloudGateSanctuary(mats, shared, excludeFromOutlines = []) {
  const rng = createRng(63701);
  const group = new THREE.Group();
  group.name = 'CloudGateSanctuary';
  const cwX = LANDMARKS.cloudGate.x;
  const cwZ = LANDMARKS.cloudGate.z;
  const plateauY = getTerrainHeight(cwX, cwZ);
  group.position.set(cwX, plateauY, cwZ);
  const gateAngle = Math.atan2(85, 105); // local +X points toward the Central Sanctuary
  group.rotation.y = gateAngle;
  const cosG = Math.cos(gateAngle);
  const sinG = Math.sin(gateAngle);
  const toLocal = (wx, wz) => {
    const dx = wx - cwX;
    const dz = wz - cwZ;
    return { x: dx * cosG - dz * sinG, z: dx * sinG + dz * cosG };
  };
  const localToWorld = (lx, lz) => ({
    x: cwX + lx * cosG + lz * sinG,
    z: cwZ - lx * sinG + lz * cosG,
  });

  // -------------------------------------------------------------------------
  // Twin weathered masonry gate pylons framing the launch ramp
  // -------------------------------------------------------------------------
  const gateX = 11.0;
  const pylonHalfX = 1.15;
  const pylonHalfZ = 1.05;
  const pylonZ = 4.7;
  const pylonTop = 10.05;
  const pylonBaseY = -4.6;
  const COURSE_H = 0.64;
  const nCourses = Math.round((pylonTop - pylonBaseY) / COURSE_H);
  const pylonBrickGeo = buildChippedBox(1.05, 0.6, 0.56, 547, 0.34);
  const pylonBatch = new InstBatch(group, pylonBrickGeo, mats.stoneWarm, 560, { inkScale: 0.55, name: 'cloudGatePylonCourses' });

  for (const sz of [-1, 1]) {
    const pz = sz * pylonZ;
    // dark recessed mortar core
    const core = addMesh(group, bankGeo('cloud:pylonCore', () => new THREE.BoxGeometry(1.86, 1, 1.66)), mats.stone, { inkScale: 0.72, name: 'cloudGatePylonCore' });
    core.position.set(gateX, (pylonBaseY + pylonTop) * 0.5, pz);
    core.scale.set(1, pylonTop - pylonBaseY + 0.2, 1);

    for (let c = 0; c < nCourses; c++) {
      const y = pylonBaseY + (c + 0.5) * COURSE_H;
      const sy = (COURSE_H * 0.95) / 0.6;
      const even = c % 2 === 0;
      const taper = 1 - smoothstep(5.5, 10.2, y) * 0.09;
      const holey = y > -2 && y < pylonTop - 1.4;
      const hx = pylonHalfX * taper;
      const hz = pylonHalfZ * taper;
      // faces normal ±Z: bricks run along X
      const xSlots = even ? [[-0.5, 0.94], [0.5, 0.94]] : [[-0.79, 0.5], [0, 1.0], [0.79, 0.5]];
      for (const fx of [-1, 1]) {
        for (const [dx, sxm] of xSlots) {
          if (holey && rng() < 0.045) continue;
          pylonBatch.add(gateX + dx * taper + (rng() - 0.5) * 0.03, y, pz + fx * (hz - 0.28 + 0.02 + (rng() - 0.5) * 0.05), (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.012, sxm * (0.94 + rng() * 0.08), sy, 0.96 + rng() * 0.08);
        }
      }
      // faces normal ±X: bricks run along Z
      const zSlots = even ? [[-0.52, 1.0], [0.52, 1.0]] : [[-0.79, 0.5], [0, 1.0], [0.79, 0.5]];
      for (const fx of [-1, 1]) {
        for (const [dz, szm] of zSlots) {
          if (holey && rng() < 0.045) continue;
          pylonBatch.add(gateX + fx * (hx - 0.28 + 0.02 + (rng() - 0.5) * 0.05), y, pz + dz * taper + (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.02, Math.PI * 0.5 + (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.012, szm * (0.94 + rng() * 0.08), sy, 0.96 + rng() * 0.08);
        }
      }
    }

    // Stepped capital + broken merlons
    const capCore = addMesh(group, bankGeo('cloud:pylonCap', () => new THREE.BoxGeometry(2.74, 0.5, 2.56)), mats.stone, { inkScale: 0.68, name: 'cloudGatePylonCapital' });
    capCore.position.set(gateX, pylonTop + 0.1, pz);
    const trimBatch = new InstBatch(group, bankGeo('cloud:pylonTrim', () => buildChippedBox(1.08, 0.5, 0.52, 557, 0.34)), mats.stone, 22, { inkScale: 0.6, name: 'cloudGatePylonCornice' });
    for (const fx of [-1, 1]) {
      for (const dx of [-0.9, 0, 0.9]) trimBatch.add(gateX + dx, pylonTop + 0.1, pz + fx * 1.3, 0, (rng() - 0.5) * 0.04, 0, 1.0, 1, 1);
      for (const dz of [-0.58, 0.58]) trimBatch.add(gateX + fx * 1.38, pylonTop + 0.1, pz + dz, 0, Math.PI * 0.5, 0, 1.28, 1, 1);
    }
    trimBatch.finalize();
    // broken merlons crowning each pylon
    const merlonGeo = bankGeo('cloud:pylonMerlon', () => buildChippedBox(1.05, 0.72, 0.62, 563, 0.44));
    for (let m = 0; m < 3; m++) {
      if (m === 1 && sz > 0) continue;
      const mer = addMesh(group, merlonGeo, mats.stoneWarm, { inkScale: 0.6, name: 'cloudGateBrokenMerlon' });
      mer.position.set(gateX, pylonTop + 0.55, pz + (m - 1) * 0.86 + (rng() - 0.5) * 0.06);
      mer.rotation.set((rng() - 0.5) * 0.18, (rng() - 0.5) * 0.22, (rng() - 0.5) * 0.14);
      mer.scale.set(1.0, 0.86 + rng() * 0.24, 0.95 + rng() * 0.15);
    }
  }
  pylonBatch.finalize();

  // Ruined sky-arch between the pylons: 9 individual voussoirs springing
  // straight out of the pylon shafts (two stones collapsed near the shoulders).
  const AR = 3.914;
  const ATHICK = 0.72;
  const ACY = 6.786;
  const AY_SPRING = 8.2;
  const A_THETA0 = Math.atan2(AY_SPRING - ACY, 3.985);
  const AN = 9;
  const ADTH = (Math.PI - 2 * A_THETA0) / AN;
  const AMID_R = AR + ATHICK * 0.5;
  const A_ARC = AMID_R * ADTH * 1.05;
  const gateVousGeo = buildVoussoirGeo(AMID_R, ATHICK, A_ARC, 1.9, 571, 0.42);
  const gateVousBatch = new InstBatch(group, gateVousGeo, mats.stone, AN, { inkScale: 0.56, name: 'cloudGateArchVoussoirs' });
  // geometry XY plane (radial +X) -> arch plane ZY (radial +Z via qY(-90deg)),
  // then rotated about X by -theta so stones sweep from +Z springing over +Y.
  const qMap = new THREE.Quaternion().setFromAxisAngle(_UP, -Math.PI * 0.5);
  const qArch = new THREE.Quaternion();
  for (let k = 0; k < AN; k++) {
    if (k === 2 || k === 7) continue; // collapsed voussoirs
    const th = A_THETA0 + (k + 0.5) * ADTH;
    qArch.setFromAxisAngle(_TMP_V1.set(1, 0, 0), -th).multiply(qMap);
    gateVousBatch.addQ(gateX + (rng() - 0.5) * 0.03, ACY + (rng() - 0.5) * 0.025, (rng() - 0.5) * 0.035, qArch, 0.985 + rng() * 0.03, 1, 1);
  }
  gateVousBatch.finalize();
  // Continuous inner soffit ring sealing every joint behind the voussoirs
  const gateSoffitPts = [];
  for (let s2 = 0; s2 <= 26; s2++) {
    const th = A_THETA0 + (s2 / 26) * (Math.PI - 2 * A_THETA0);
    const rr = AR + 0.14;
    gateSoffitPts.push(new THREE.Vector3(0, ACY + Math.sin(th) * rr, Math.cos(th) * rr));
  }
  const gateSoffitGeo = bankGeo('cloud:archSoffit', () => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gateSoffitPts), 40, 0.34, 8, false);
    g.scale(2.5, 1, 1); // scaled about x=0 => depth 1.7, recessed 0.1 inside the 1.9 m voussoirs
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
  const gateSoffit = addMesh(group, gateSoffitGeo, mats.stone, { inkScale: 0.64, name: 'cloudGateArchSoffit' });
  gateSoffit.position.x = gateX;

  // Jagged broken shoulders: corbelled remnant stones stacked from each pylon
  // cap top toward the collapsed gap. Every stone overlaps the capital or the
  // stone beneath it by >= 0.3 m so nothing ever floats in mid-air.
  const capTopY = pylonTop + 0.35; // 10.40 = top of the pylon capital
  const gapGeo = bankGeo('cloud:archGapBrick', () => buildChippedBox(1, 1, 1, 577, 0.44));
  const gapBatch = new InstBatch(group, gapGeo, mats.stoneWarm, 8, { inkScale: 0.58, name: 'cloudGateArchRuinBricks' });
  // [z offset from pylon centre toward opening, centre y, width x, height, depth z, tilt x, yaw]
  const shoulderDefs = [
    [-0.05, capTopY + 0.22, 1.72, 0.5, 0.9, 0.04, 0.05],
    [-0.42, capTopY + 0.2, 1.6, 0.52, 0.86, -0.05, -0.06],
    [-0.86, capTopY + 0.48, 1.5, 0.5, 0.76, 0.08, 0.08],
    [-1.16, capTopY + 0.68, 1.24, 0.44, 0.56, 0.12, -0.1],
  ];
  for (const k of [2, 7]) {
    const dir = k === 2 ? 1 : -1; // +Z shoulder for k=2, -Z shoulder for k=7
    const pz = dir * pylonZ;
    for (let b = 0; b < shoulderDefs.length; b++) {
      const d = shoulderDefs[b];
      gapBatch.add(gateX + (rng() - 0.5) * 0.04, d[1], pz + dir * d[0], d[5], dir * 0.04 + d[6], (rng() - 0.5) * 0.05, d[2], d[3], d[4]);
    }
  }
  gapBatch.finalize();
  // Terracotta keystone + brass "sky-gate eye" medallions with jade pupils
  const gateKey = addMesh(group, bankGeo('cloud:gateKeyStone', () => buildChippedBox(2.1, 1.24, 2.02, 587, 0.46)), mats.terracotta, { inkScale: 0.66, name: 'cloudGateKeystone' });
  gateKey.position.set(gateX, ACY + AMID_R - 0.04, 0);
  for (const fx of [-1, 1]) {
    const eye = addMesh(group, bankGeo('cloud:gateEye', () => { const g = new THREE.CylinderGeometry(0.42, 0.44, 0.16, 16); g.rotateZ(Math.PI / 2); return g; }), mats.brass, { inkScale: 0.72, name: 'cloudGateEyeMedallion' });
    eye.position.set(gateX + fx * 1.1, ACY + AMID_R - 0.02, 0);
    const pupil = addMesh(group, bankGeo('cloud:gatePupil', () => new THREE.OctahedronGeometry(0.2, 0)), mats.teal, { inkScale: 0.72, name: 'cloudGateEyePupil' });
    pupil.position.set(gateX + fx * 1.2, ACY + AMID_R - 0.02, 0);
    pupil.scale.set(0.6, 1, 1);
  }

  // -------------------------------------------------------------------------
  // Stepped wind-altar on the plateau (toward the mesa center, local -X)
  // -------------------------------------------------------------------------
  const altar = new THREE.Group();
  altar.position.set(-5.2, 0, 0);
  group.add(altar);
  const altarTiers = [
    { r: 3.35, y: 0.15, n: 16, w: 0.64, h: 0.3, d: 1.5 },
    { r: 2.5, y: 0.45, n: 12, w: 0.6, h: 0.3, d: 1.36 },
    { r: 1.66, y: 0.75, n: 8, w: 0.56, h: 0.3, d: 1.22 },
  ];
  const altarCoreMat = mats.stoneWarm;
  for (let t = 0; t < altarTiers.length; t++) {
    const tr = altarTiers[t];
    const core = addMesh(altar, new THREE.CylinderGeometry(tr.r - 0.22, tr.r - 0.16, tr.h, 24), altarCoreMat, { inkScale: 0.66, name: 'cloudGateAltarCore' });
    core.position.y = tr.y - tr.h * 0.5;
  }
  const altarBlockGeo = bankGeo('cloud:altarBlock', () => buildChippedBox(0.62, 0.32, 1.42, 593, 0.36));
  const altarBatch = new InstBatch(altar, altarBlockGeo, mats.stone, 44, { inkScale: 0.56, name: 'cloudGateAltarRingStones' });
  for (let t = 0; t < altarTiers.length; t++) {
    const tr = altarTiers[t];
    const arc = (Math.PI * 2 * tr.r) / tr.n;
    for (let k = 0; k < tr.n; k++) {
      const a = (k / tr.n) * Math.PI * 2 + t * 0.21;
      if (rng() < 0.05) continue;
      altarBatch.add(Math.cos(a) * tr.r, tr.y, Math.sin(a) * tr.r, (rng() - 0.5) * 0.03, -a + (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.02, (tr.w / 0.62) * (0.94 + rng() * 0.1), 1, (arc * 0.94) / 1.42);
    }
  }
  altarBatch.finalize();

  // central fluted pedestal, brass wind-bowl, levitating wind crystal & glow ring
  const ped = addMesh(altar, bankGeo('cloud:altarPedestal', () => buildFlutedColumnGeo(0.36, 0.92, 10, 0.08, 0.84)), mats.stoneWarm, { inkScale: 0.64, name: 'cloudGateAltarPedestal' });
  ped.position.y = 0.9 + 0.46;
  const bowl = addMesh(altar, bankGeo('cloud:altarBowl', () => {
    const pts = [
      new THREE.Vector2(0.05, 0.0), new THREE.Vector2(0.4, 0.03), new THREE.Vector2(0.54, 0.2),
      new THREE.Vector2(0.6, 0.42), new THREE.Vector2(0.52, 0.44), new THREE.Vector2(0.42, 0.24), new THREE.Vector2(0.06, 0.12),
    ];
    const g = new THREE.LatheGeometry(pts, 14);
    g.computeVertexNormals();
    return g;
  }), mats.brass, { inkScale: 0.7, name: 'cloudGateWindBowl' });
  bowl.position.y = 1.82;
  const altarCrystal = addMesh(altar, bankGeo('cloud:altarCrystal', () => new THREE.OctahedronGeometry(0.3, 0)), mats.teal, { inkScale: 0.72, name: 'cloudGateWindCrystal' });
  altarCrystal.position.y = 2.7;
  altarCrystal.scale.set(0.8, 1.7, 0.8);
  const altarRing = addMesh(altar, bankGeo('cloud:altarGlowRing', () => new THREE.TorusGeometry(0.52, 0.05, 6, 28)), mats.lantern, { inkScale: 0.5, cast: false, name: 'cloudGateAltarGlowRing' });
  altarRing.position.y = 2.7;
  altarRing.rotation.x = Math.PI * 0.32;
  const altarFlameBatch = new InstBatch(altar, bankGeo('cloud:altarFlame', () => new THREE.OctahedronGeometry(0.12, 0)), mats.lantern, 4, { inkScale: 0.5, cast: false, name: 'cloudGateAltarFlames' });
  const altarDishBatch = new InstBatch(altar, bankGeo('cloud:altarDish', () => new THREE.CylinderGeometry(0.2, 0.12, 0.14, 10)), mats.brass, 4, { inkScale: 0.7, name: 'cloudGateAltarDishes' });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
    altarDishBatch.add(Math.cos(a) * 1.15, 0.97, Math.sin(a) * 1.15, 0, -a, 0);
    altarFlameBatch.add(Math.cos(a) * 1.15, 1.17, Math.sin(a) * 1.15, 0, -a, 0, 1, 1.7, 1);
  }
  altarDishBatch.finalize();
  altarFlameBatch.finalize();

  // -------------------------------------------------------------------------
  // Fluttering silk wind-socks showing the updraft direction
  // -------------------------------------------------------------------------
  const sockGeo = bankGeo('cloud:windSock', () => {
    const g = new THREE.ConeGeometry(0.36, 2.1, 10, 6, true);
    g.rotateZ(-Math.PI * 0.5); // apex toward +X, mouth at x=0
    g.translate(1.05, 0, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const f = Math.max(0, x / 2.1);
      pos.setY(i, pos.getY(i) - f * f * 0.38 + Math.sin(x * 3.1) * 0.03 * f);
      pos.setZ(i, pos.getZ(i) * (0.86 + 0.14 * Math.sin(f * 3.0)));
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  });
  const socks = [];
  const sockDefs = [
    { x: 7.0, z: -6.2, h: 4.9, yaw: 0.12, teal: false },
    { x: 7.0, z: 6.2, h: 4.4, yaw: -0.06, teal: true },
    { x: -1.2, z: -6.9, h: 5.4, yaw: 0.2, teal: true },
    { x: -1.2, z: 6.9, h: 4.7, yaw: 0.04, teal: false },
  ];
  const poleGeoBase = new THREE.CylinderGeometry(0.05, 0.085, 1, 7);
  const poleBaseGeo = bankGeo('cloud:sockBase', () => buildChippedBox(0.54, 0.32, 0.54, 599, 0.36));
  for (let s = 0; s < sockDefs.length; s++) {
    const sd = sockDefs[s];
    const base = addMesh(group, poleBaseGeo, mats.stoneWarm, { inkScale: 0.6, name: 'cloudGateSockPoleBase' });
    base.position.set(sd.x, 0.14, sd.z);
    base.rotation.y = s * 0.4;
    const pole = addMesh(group, poleGeoBase, mats.brass, { inkScale: 0.72, name: 'cloudGateSockPole' });
    pole.position.set(sd.x, 0.28 + sd.h * 0.5, sd.z);
    pole.scale.set(1, sd.h, 1);
    const finial = addMesh(group, bankGeo('cloud:sockFinial', () => new THREE.IcosahedronGeometry(0.11, 1)), mats.brass, { inkScale: 0.72 });
    finial.position.set(sd.x, 0.28 + sd.h + 0.08, sd.z);
    const sockGroup = new THREE.Group();
    sockGroup.position.set(sd.x, 0.28 + sd.h - 0.1, sd.z);
    sockGroup.rotation.y = sd.yaw;
    group.add(sockGroup);
    const sock = addMesh(sockGroup, sockGeo, sd.teal ? mats.tealBanner : mats.terracottaBanner, { inkScale: 0.62, name: 'cloudGateWindSock' });
    sock.name = 'cloudGateWindSock';
    const mouth = addMesh(sockGroup, bankGeo('cloud:sockMouth', () => new THREE.TorusGeometry(0.37, 0.045, 6, 16)), mats.brass, { inkScale: 0.72 });
    mouth.rotation.y = Math.PI * 0.5;
    mouth.position.x = 0.02;
    socks.push({ group: sockGroup, phase: s * 1.3, baseYaw: sd.yaw });
  }

  // -------------------------------------------------------------------------
  // Stone launch markers along the sand ramp (paired beacon posts + brass discs)
  // -------------------------------------------------------------------------
  const rampA = { x: -55, z: 45 };
  const rampB = { x: -94, z: 76 };
  const rampDir = { x: rampB.x - rampA.x, z: rampB.z - rampA.z };
  const rdLen = Math.hypot(rampDir.x, rampDir.z);
  rampDir.x /= rdLen;
  rampDir.z /= rdLen;
  const perp = { x: -rampDir.z, z: rampDir.x };
  const markerBlockGeo = bankGeo('cloud:markerBlock', () => buildChippedBox(0.56, 0.5, 0.56, 601, 0.42));
  const markerTopGeo = bankGeo('cloud:markerTop', () => buildChippedBox(0.42, 0.62, 0.42, 607, 0.44));
  const markerCapGeo = bankGeo('cloud:markerCap', () => { const g = new THREE.ConeGeometry(0.22, 0.42, 6); g.translate(0, 0.21, 0); return g; });
  const markerRingGeo = bankGeo('cloud:markerRing', () => { const g = new THREE.TorusGeometry(0.2, 0.045, 6, 14); g.rotateX(Math.PI / 2); return g; });
  const markerBaseBatch = new InstBatch(group, markerBlockGeo, mats.stoneWarm, 16, { inkScale: 0.58, name: 'cloudGateRampMarkerBlocks' });
  const markerTopBatch = new InstBatch(group, markerTopGeo, mats.stone, 16, { inkScale: 0.58, name: 'cloudGateRampMarkerPosts' });
  const markerCapBatch = new InstBatch(group, markerCapGeo, mats.brass, 16, { inkScale: 0.72, name: 'cloudGateRampMarkerFinials' });
  const markerRingBatch = new InstBatch(group, markerRingGeo, mats.brass, 16, { inkScale: 0.72 });
  const discGeo = bankGeo('cloud:launchDisc', () => new THREE.CylinderGeometry(0.62, 0.66, 0.07, 14));
  const discBatch = new InstBatch(group, discGeo, mats.brass, 7, { inkScale: 0.68, name: 'cloudGateRampLaunchDiscs' });
  const stationCount = 7;
  for (let s = 0; s < stationCount; s++) {
    const t = 0.05 + (s / (stationCount - 1)) * 0.9;
    const wx = lerp(rampA.x, rampB.x, t);
    const wz = lerp(rampA.z, rampB.z, t);
    const cL = toLocal(wx, wz);
    const gyC = getTerrainHeight(wx, wz) - plateauY;
    // brass launch disc inlaid on the ramp centre
    discBatch.add(cL.x, gyC + 0.05, cL.z, 0, 0.3 + s * 0.4, 0, 1, 1, 1);
    // flanking marker posts
    for (const side of [-1, 1]) {
      const mx = wx + perp.x * 3.5 * side;
      const mz = wz + perp.z * 3.5 * side;
      const mL = toLocal(mx, mz);
      const gy = getTerrainHeight(mx, mz) - plateauY;
      markerBaseBatch.add(mL.x, gy + 0.16, mL.z, 0, s * 0.5 + side * 0.3, 0);
      markerTopBatch.add(mL.x, gy + 0.62, mL.z, (rng() - 0.5) * 0.14, s * 0.7 + side, (rng() - 0.5) * 0.14, 1, 0.86 + rng() * 0.26, 1);
      markerRingBatch.add(mL.x, gy + 0.96, mL.z, 0, 0, 0);
      markerCapBatch.add(mL.x, gy + 0.99, mL.z, 0, s + side, 0, 1, 1, 1);
    }
  }
  markerBaseBatch.finalize();
  markerTopBatch.finalize();
  markerCapBatch.finalize();
  markerRingBatch.finalize();
  discBatch.finalize();

  // -------------------------------------------------------------------------
  // Carved sandstone ledge retaining stones hugging the mesa terraces
  // -------------------------------------------------------------------------
  const retainGeo = buildChippedBox(1.15, 0.86, 2.95, 613, 0.38);
  const retainBatch = new InstBatch(group, retainGeo, mats.sandstone, 190, { inkScale: 0.56, name: 'cloudGateLedgeRetainingStones' });
  const retainRings = [
    { r: 15.35, count: 32 },
    { r: 16.25, count: 36 },
    { r: 17.15, count: 40 },
    { r: 18.05, count: 44 },
  ];
  const rampOpeningAngle = Math.atan2(76 - 85, -94 + 105) - gateAngle; // local angle of the ramp mouth
  for (let ri = 0; ri < retainRings.length; ri++) {
    const ring = retainRings[ri];
    const arc = (Math.PI * 2 * ring.r) / ring.count;
    for (let k = 0; k < ring.count; k++) {
      const a = (k / ring.count) * Math.PI * 2 + ri * 0.045;
      let da = a - rampOpeningAngle;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) < 0.42) continue; // leave the launch ramp mouth open
      if (hashNoise(k * 3.7, ri * 9.3, 6.1) < 0.055) continue;
      const lx = Math.cos(a) * ring.r;
      const lz = Math.sin(a) * ring.r;
      const w = localToWorld(lx, lz);
      const gy = getTerrainHeight(w.x, w.z) - plateauY;
      retainBatch.add(lx, gy + 0.16 + (rng() - 0.5) * 0.08, lz, (rng() - 0.5) * 0.04, -a + (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.03, 0.94 + rng() * 0.1, 0.9 + rng() * 0.18, (arc * 0.96) / 2.95);
    }
  }
  retainBatch.finalize();

  // -------------------------------------------------------------------------
  // Per-frame animation
  // -------------------------------------------------------------------------
  function update(dt, elapsed) {
    for (let i = 0; i < socks.length; i++) {
      const s = socks[i];
      s.group.rotation.y = s.baseYaw + Math.sin(elapsed * 1.7 + s.phase) * 0.09 + Math.sin(elapsed * 0.8 + s.phase * 2.1) * 0.04;
      s.group.rotation.z = Math.sin(elapsed * 2.3 + s.phase * 1.4) * 0.055;
    }
    altarCrystal.rotation.y = elapsed * 0.8;
    altarCrystal.position.y = 2.7 + Math.sin(elapsed * 1.6) * 0.16;
    altarRing.rotation.y = elapsed * 0.5;
    altarRing.rotation.z = Math.sin(elapsed * 0.9) * 0.2;
  }

  return { group, update };
}
