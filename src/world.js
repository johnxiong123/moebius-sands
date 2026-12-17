import { bridgeLocalY } from './physics.js';
import { createDesertRockFormations } from './desert_rocks.js';
import { createVolumetricMoebiusClouds, createFlappingBirdFlock, createRadiantMoteMesh } from './vfx.js';
import { createZeldaGrassField } from './grass.js';
import { createWeatheredOasisProps } from './oasis_props.js';
import * as THREE from 'three';
import {
  createMoebiusMaterial,
  createSkyMaterial,
  createWaterMaterial,
} from './shaders.js';
import { createOasisFoliage } from './foliage.js';
import { cloneTreeInstance } from './assets.js';
import {
  buildMasonryOasisBridge,
  buildMasonrySundialAqueduct,
  buildDetailedSanctuary,
  buildDetailedLeviathanRibs,
  buildTowerMicroDetails,
  buildCloudGateSanctuary,
} from './architecture.js';
import { createSceneNpcs } from './npcs.js';
import {
  LANDMARKS,
  OASIS_WATER_LEVEL,
  TOWER_SPECS,
  getTerrainHeight,
  createDuneSandStreamers,
} from './terrain.js';

// Deterministic PRNG so the sculpted world is reproducible and compositionally curated
function createRng(seed = 19750412) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextSurfaceId = 1;
function allocId() {
  // Golden-ratio progression ensures adjacent meshes get widely separated IDs in [0.12..0.98]
  nextSurfaceId += 1;
  return 0.12 + ((nextSurfaceId * 0.61803398875) % 1) * 0.86;
}

function tag(mesh, id = allocId()) {
  mesh.userData.surfaceId = id;
  return mesh;
}

// Lightweight geometry merger for non-indexed / indexed BufferGeometries with pos/normal/uv
function mergeGeometries(geos) {
  let totalVerts = 0;
  const prepared = geos.map((g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
    if (!nonIdx.attributes.uv) {
      const cnt = nonIdx.attributes.position.count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    totalVerts += nonIdx.attributes.position.count;
    return nonIdx;
  });

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of prepared) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const u = g.attributes.uv.array;
    pos.set(p, offset * 3);
    norm.set(n, offset * 3);
    uv.set(u, offset * 2);
    offset += g.attributes.position.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// Creates a graceful sculpted Moebius tapered column using LatheGeometry
function createSculptedColumnGeo(height = 8, radius = 0.52) {
  const pts = [
    new THREE.Vector2(radius * 1.48, 0.0),
    new THREE.Vector2(radius * 1.48, height * 0.05),
    new THREE.Vector2(radius * 1.24, height * 0.09),
    new THREE.Vector2(radius * 1.05, height * 0.14),
    new THREE.Vector2(radius * 0.94, height * 0.52),
    new THREE.Vector2(radius * 0.80, height * 0.84),
    new THREE.Vector2(radius * 1.08, height * 0.90),
    new THREE.Vector2(radius * 1.38, height * 0.95),
    new THREE.Vector2(radius * 1.38, height * 1.0),
    new THREE.Vector2(0.01, height * 1.0),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

// Creates a Moebius amphora / ceramic desert urn
function createUrnGeo() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.45, 0.25),
    new THREE.Vector2(0.58, 0.72),
    new THREE.Vector2(0.44, 1.12),
    new THREE.Vector2(0.24, 1.38),
    new THREE.Vector2(0.34, 1.56),
    new THREE.Vector2(0.28, 1.62),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

// Creates a stacked pilgrim cairn (4 organic river stones)
function createCairnGeo() {
  const parts = [];
  const specs = [
    { r: 0.72, sy: 0.52, y: 0.32, ox: 0, oz: 0 },
    { r: 0.56, sy: 0.54, y: 0.88, ox: 0.05, oz: -0.04 },
    { r: 0.40, sy: 0.58, y: 1.36, ox: -0.04, oz: 0.03 },
    { r: 0.24, sy: 0.70, y: 1.78, ox: 0.02, oz: 0.02 },
  ];
  for (const s of specs) {
    const g = new THREE.IcosahedronGeometry(s.r, 1);
    g.scale(1.08, s.sy, 0.94);
    g.translate(s.ox, s.y, s.oz);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

// Creates a fluttering Moebius pennant flag (uv.y runs from mast 0 -> tip 1 so wind ripples the tail!)
function createBannerGeo(length = 4.2, width = 0.95) {
  const segs = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = t * length;
    const halfW = width * 0.5 * (1 - t * 0.88);
    const droop = -t * t * 0.45;
    positions.push(x, droop - halfW, 0);
    positions.push(x, droop + halfW, 0);
    uvs.push(0, t, 1, t);
  }

  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2);
    indices.push(k + 1, k + 3, k + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Vertical hanging temple tapestry / silk ribbon (uv.y = 0 at top mount -> 1 at swaying bottom)
function createHangingRibbonGeo(length = 7.5, width = 0.72) {
  const segs = 12;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = -t * length;
    const hw = width * 0.5 * (1 - t * 0.55);
    positions.push(-hw, y, 0);
    positions.push(hw, y, 0);
    uvs.push(0, t, 1, t);
  }

  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2);
    indices.push(k + 1, k + 3, k + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Creates a translucent scrolling wind-ribbon ShaderMaterial (used for updrafts & breeze currents)
function createWindRibbonMaterial(shared, { colorUniform = 'uSandRim', opacity = 0.42, speed = 1.15 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: shared[colorUniform] || shared.uGlowColor,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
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
        float flow = fract(vUv.x * 1.4 - uTime * uSpeed * 0.32);
        float streak = smoothstep(0.0, 0.25, flow) * smoothstep(0.85, 0.38, flow);
        float endsFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float crossFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        float dist = length(cameraPosition - vWorldPos);
        float fogFade = exp(-pow(dist * uFogDensity * 0.85, 1.3));
        float alpha = streak * endsFade * crossFade * uOpacity * fogFade;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * 1.18, alpha);
      }
    `,
  });
}

// Creates the majestic Cloud-Sea Sky-Manta (multi-segment undulating wings + glowing glyphs)
function createSkyManta(shared) {
  const group = new THREE.Group();
  group.name = 'SkyManta';

  // Sculpted high-resolution manta wing surface (x in [-11, 11], z in [-7, 9])
  const wingGeo = new THREE.PlaneGeometry(22, 14, 34, 22);
  wingGeo.rotateX(-Math.PI / 2);
  const pos = wingGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / 11.0; // -1..1
    const v = pos.getZ(i) / 7.0;  // -1 (nose) .. +1 (rear)
    const au = Math.abs(u);

    // Swept crescent manta silhouette converging cleanly into graceful pointed wingtips
    const frontEdge = -0.92 + Math.pow(au, 0.88) * 1.18;
    const backEdge = 0.88 - Math.pow(au, 0.62) * 0.62 + Math.sin(au * Math.PI) * 0.14;
    const zNew = (frontEdge + (v * 0.5 + 0.5) * (backEdge - frontEdge)) * 6.8;

    // Gentle swept-back wingtip curve & arched muscular dorsal spine
    const xNew = u * 11.4;
    const spine = Math.exp(-au * au * 10.0) * (1.0 - Math.abs(v) * 0.65) * 1.15;
    const camber = Math.sin((v * 0.5 + 0.5) * Math.PI) * (1.0 - au * 0.88) * 0.45;
    const tipLift = Math.pow(au, 2.2) * 0.65;
    pos.setXYZ(i, xNew, spine + camber + tipLift, zNew);
  }
  wingGeo.computeVertexNormals();

  const mantaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uLight: shared.uStoneLight,
      uShadow: shared.uStoneShadow,
      uAccent: shared.uTealAccent,
      uGlow: shared.uGlowColor,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
      uSkyHorizon: shared.uSkyHorizon,
      uAuroraStrength: shared.uAuroraStrength,
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 p = position;
        vLocalPos = p;
        float span = abs(p.x) / 11.4;
        // Travelling fluid underwater/sky-swimming sine wave across the wing chord!
        float wave = sin(uTime * 1.75 - span * 2.8 - p.z * 0.16);
        p.y += wave * (0.35 + span * span * 2.25);

        // Approximate normal perturbation along wingspan
        vec3 n = normal;
        n.x -= cos(uTime * 1.75 - span * 2.8 - p.z * 0.16) * sign(p.x) * span * 0.35;
        n = normalize(n);

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uLight;
      uniform vec3 uShadow;
      uniform vec3 uAccent;
      uniform vec3 uGlow;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSkyHorizon;
      uniform float uAuroraStrength;

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        float ndl = dot(N, normalize(uSunDir)) * 0.5 + 0.5;
        float cel = smoothstep(0.32, 0.52, ndl);

        vec3 base = mix(uShadow, uLight * 1.06, cel);
        // Moebius decorative dorsal stripes & glowing turquoise sacred circles
        float span = abs(vLocalPos.x) / 11.4;
        float stripe = smoothstep(0.72, 0.85, abs(sin(span * 14.0 - vLocalPos.z * 0.35))) * smoothstep(0.18, 0.78, span);
        float centerRing = smoothstep(0.85, 0.55, abs(length(vec2(vLocalPos.x * 0.7, vLocalPos.z + 0.8)) - 2.2));
        base = mix(base, mix(uAccent, uGlow, 0.35 + uAuroraStrength * 0.45), clamp(stripe * 0.48 + centerRing * 0.65, 0.0, 0.85));

        // Subtle luminous belly & rim
        float glowBoost = (0.18 + uAuroraStrength * 0.55) * smoothstep(0.55, 1.0, span);
        base += uGlow * glowBoost;

        float dist = length(cameraPosition - vWorldPos);
        float fogAmt = clamp(1.0 - exp(-pow(dist * uFogDensity * 0.82, 1.4)), 0.0, 0.80);
        base = mix(base, mix(uFogColor, uSkyHorizon, 0.5), fogAmt);

        gl_FragColor = vec4(base, 1.0);
      }
    `,
  });

  const body = tag(new THREE.Mesh(wingGeo, mantaMat));
  group.add(body);

  // Twin gracefully tapered forward cephalic fins curving sleekly from brow
  for (const side of [-1, 1]) {
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.15, 0.22, -4.9),
      new THREE.Vector3(side * 1.72, 0.08, -6.9),
      new THREE.Vector3(side * 1.15, 0.20, -8.7),
    ]);
    const hGeo = new THREE.TubeGeometry(hornCurve, 14, 0.28, 8, false);
    const hp = hGeo.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const z = hp.getZ(i);
      const t = Math.max(0, Math.min(1, (-4.9 - z) / 3.85));
      const cp = hornCurve.getPoint(t);
      const shrink = Math.max(0.08, 1.0 - t * 0.88);
      hp.setXYZ(i, cp.x + (hp.getX(i) - cp.x) * shrink, cp.y + (hp.getY(i) - cp.y) * shrink, cp.z + (hp.getZ(i) - cp.z) * shrink);
    }
    hGeo.computeVertexNormals();
    group.add(tag(new THREE.Mesh(hGeo, mantaMat)));
  }

  // Long smoothly-tapered whip tail
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.15, 5.2),
    new THREE.Vector3(0, -0.35, 11.5),
    new THREE.Vector3(0, 0.25, 18.5),
    new THREE.Vector3(0, -0.1, 24.0),
  ]);
  const tailGeo = new THREE.TubeGeometry(tailCurve, 22, 0.26, 7, false);
  const tp = tailGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const z = tp.getZ(i);
    const t = Math.max(0, Math.min(1, (z - 5.2) / 18.8));
    const cp = tailCurve.getPoint(t);
    const shrink = Math.max(0.1, 1.0 - t * 0.88);
    tp.setXYZ(i, cp.x + (tp.getX(i) - cp.x) * shrink, cp.y + (tp.getY(i) - cp.y) * shrink, cp.z + (tp.getZ(i) - cp.z) * shrink);
  }
  tailGeo.computeVertexNormals();
  group.add(tag(new THREE.Mesh(tailGeo, mantaMat)));

  // Twin trailing ethereal starlight wingtip ribbons (excluded from outlines)
  const ribbonMat = createWindRibbonMaterial(shared, { colorUniform: 'uGlowColor', opacity: 0.62, speed: 1.6 });
  const ribbons = [];
  for (const side of [-1, 1]) {
    const rCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 10.6, 0.6, 2.2),
      new THREE.Vector3(side * 11.4, 0.1, 10.5),
      new THREE.Vector3(side * 10.2, 0.8, 19.0),
      new THREE.Vector3(side * 11.0, -0.2, 28.0),
    ]);
    const rMesh = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 24, 0.18, 5, false), ribbonMat);
    group.add(rMesh);
    ribbons.push(rMesh);
  }

  return { group, ribbons, mat: mantaMat };
}

/**
 * Builds the entire Moebius desert world:
 * - Painted Sky Dome & layered cumulus clouds
 * - All 7 architectural wonders & landmarks
 * - 5 interactive Wind-Chime Resonance Towers with helical updrafts
 * - 45 collectible Starlight Motes along glide paths
 * - Flapping desert flock & Cloud-Sea Sky-Manta
 */
export function createWorld(scene, shared) {
  const rng = createRng(20261217);
  const excludeFromOutlines = [];
  const updrafts = []; // { x, z, baseY, height, radius, active, strength }

  // V3 cinema asset swap state (populated by applyV3Assets; procedural world is the fallback)
  const v3Oasis = {
    bridgeMounted: false,
    treeCount: 0,
    heroTrees: 0,
    lod1Trees: 0,
    bridgeYOffset: 0,
    bridgeTriangles: 0,
    treeTriangles: 0,
  };
  const v3BridgeState = { group: null, root: null };
  const v3TreesState = { group: null };
  const v3ExcludeAdded = [];
  const bridgeCollider = {
    active: false,
    centerX: LANDMARKS.oasis.x - 4,
    centerZ: LANDMARKS.oasis.z + 19,
    rotationY: 0.28,
    halfLength: 12.5,
    halfWidth: 2.0,
    crestHeight: 3.55,
    edgeDeckHeight: bridgeLocalY(12.5),
    abutmentDepth: 1.6,
    waterLevel: OASIS_WATER_LEVEL,
    baseY: OASIS_WATER_LEVEL,
  };
  const BRIDGE_LOCAL_X = -4;
  const BRIDGE_LOCAL_Z = 19;
  const BRIDGE_ROT_Y = 0.28;

  function addV3ExcludeMesh(mesh) {
    if (!mesh || excludeFromOutlines.includes(mesh)) return;
    excludeFromOutlines.push(mesh);
    v3ExcludeAdded.push(mesh);
  }

  // Analytic proxy deck surface in bridge-local space X[-12.5, 12.5], Z[-2.0, 2.0].
  // Returns world-space deck Y at (wx, wz), or null when outside the bridge footprint.
  function getBridgeDeckHeight(wx, wz) {
    const dx = wx - bridgeCollider.centerX;
    const dz = wz - bridgeCollider.centerZ;
    const c = Math.cos(bridgeCollider.rotationY);
    const s = Math.sin(bridgeCollider.rotationY);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) > bridgeCollider.halfLength + 1e-8 || Math.abs(lz) > bridgeCollider.halfWidth) {
      return null;
    }
    return bridgeCollider.baseY + bridgeLocalY(lx);
  }

  // --- Shared Palette-Synced Materials ---
  const mats = {
    stone: createMoebiusMaterial(shared, {
      lightUniform: 'uStoneLight',
      shadowUniform: 'uStoneShadow',
      rimStrength: 0.28,
      hatchMult: 1.0,
    }),
    stoneWarm: createMoebiusMaterial(shared, {
      lightUniform: 'uStoneLight',
      shadowUniform: 'uStoneShadow',
      tint: '#f7ead6',
      shadowTint: '#b3959e',
      rimStrength: 0.25,
      hatchMult: 1.05,
    }),
    sandstone: createMoebiusMaterial(shared, {
      lightUniform: 'uSandLight',
      shadowUniform: 'uSandShadow',
      tint: '#f5dec2',
      shadowTint: '#9a7e95',
      rimStrength: 0.22,
      hatchMult: 1.15,
      gouacheStrength: 0.11,
    }),
    terracotta: createMoebiusMaterial(shared, {
      lightUniform: 'uTerracottaLight',
      shadowUniform: 'uTerracottaShadow',
      rimStrength: 0.30,
      hatchMult: 0.95,
    }),
    terracottaBanner: createMoebiusMaterial(shared, {
      lightUniform: 'uTerracottaLight',
      shadowUniform: 'uTerracottaShadow',
      rimStrength: 0.36,
      hatchMult: 0.65,
      windStrength: 0.72,
      windFreq: 3.0,
      doubleSided: true,
    }),
    tealBanner: createMoebiusMaterial(shared, {
      lightUniform: 'uTealAccent',
      shadowUniform: 'uFoliageShadow',
      rimStrength: 0.32,
      hatchMult: 0.6,
      windStrength: 0.64,
      windFreq: 2.6,
      doubleSided: true,
    }),
    brass: createMoebiusMaterial(shared, {
      lightUniform: 'uBrassColor',
      shadowUniform: 'uTerracottaShadow',
      tint: '#fff3d4',
      rimStrength: 0.52,
      hatchMult: 0.55,
      gouacheStrength: 0.04,
    }),
    teal: createMoebiusMaterial(shared, {
      lightUniform: 'uTealAccent',
      shadowUniform: 'uFoliageShadow',
      rimStrength: 0.32,
      hatchMult: 0.8,
    }),
    foliage: createMoebiusMaterial(shared, {
      lightUniform: 'uFoliageLight',
      shadowUniform: 'uFoliageShadow',
      rimStrength: 0.30,
      hatchMult: 0.85,
      doubleSided: true,
    }),
    bark: createMoebiusMaterial(shared, {
      lightUniform: 'uStoneLight',
      shadowUniform: 'uTerracottaShadow',
      tint: '#d9c0a8',
      shadowTint: '#8f7282',
      rimStrength: 0.20,
      hatchMult: 1.15,
    }),
    lantern: createMoebiusMaterial(shared, {
      lightUniform: 'uLanternGlow',
      shadowUniform: 'uBrassColor',
      emissive: 0.92,
      emissiveColor: null,
      hatchMult: 0.0,
      rimStrength: 0.4,
    }),
  };
  // Bind lantern emissive directly to shared.uLanternGlow so dusk/night lanterns shine warm amber!
  mats.lantern.uniforms.uEmissiveColor = shared.uLanternGlow;

  // =========================================================================
  // 0. PAINTED SKY DOME & LAYERED MOEBUIUS CUMULUS CLOUDS
  // =========================================================================
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(640, 48, 32),
    createSkyMaterial(shared)
  );
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  scene.add(skyDome);
  excludeFromOutlines.push(skyDome);

  const clouds = createVolumetricMoebiusClouds(scene, shared, excludeFromOutlines);
  const birds = createFlappingBirdFlock(scene, shared, excludeFromOutlines, 28);
  const duneStreamers = createDuneSandStreamers(scene, shared, excludeFromOutlines);
  let desertRocks;

  // =========================================================================
  // 1. WONDER 1: CENTRAL SANCTUARY · 螺旋风铃大圣塔 (0, 0)
  //    Cinema masonry module: chipped-brick terraces, sun-clock dial, gimbal rings,
  //    hanging chimes, 8-bay chipped colonnade & glowing apex crystal.
  // =========================================================================
  const sY = getTerrainHeight(0, 0);
  const sanctuaryObj = buildDetailedSanctuary(mats, shared, excludeFromOutlines);
  scene.add(sanctuaryObj.group);
  const { sanctuaryUpdraftRibbon } = sanctuaryObj;

  // Sanctuary central beacon updraft (activates when 5/5 towers awaken!)
  const sanctuaryUpdraft = {
    x: 0,
    z: 0,
    baseY: sY + 2,
    height: 62,
    radius: 16,
    active: false,
    strength: 26,
  };
  updrafts.push(sanctuaryUpdraft);
  const { x: sx, z: sz } = LANDMARKS.sundial;
  updrafts.push({ x: sx, z: sz, baseY: getTerrainHeight(sx, sz),
    height: 26, radius: 9.5, strength: 30, active: true, gliderOnly: true });

  // =========================================================================
  // 2. WONDER 2: LEVIATHAN RIBS / SUNKEN STARSHIP CORRIDOR (-95, -65)
  //    Cinema module: 9 armored ribs, rivets, glyph panels, ember braziers,
  //    prayer banners, mooring cables & canyon sunbeams.
  // =========================================================================
  const leviathanObj = buildDetailedLeviathanRibs(mats, shared, excludeFromOutlines);
  scene.add(leviathanObj.group);

  // =========================================================================
  // 3. WONDER 3: FLOATING SUNDIAL AQUEDUCT CORRIDOR (105, -80)
  //    Cinema module: 7-bay chipped-brick arched aqueduct, fractured central bay,
  //    orbiting stone shards, etched brass zodiac astrolabe & shards.
  // =========================================================================
  const sundialObj = buildMasonrySundialAqueduct(mats, shared, excludeFromOutlines);
  scene.add(sundialObj.group);

  // =========================================================================
  // 4. WONDER 4: EMERALD OASIS & UMBRELLA GIANT TREES (85, 70)
  // =========================================================================
  const oasisGroup = new THREE.Group();
  oasisGroup.name = 'EmeraldOasis';
  oasisGroup.position.set(LANDMARKS.oasis.x, 0, LANDMARKS.oasis.z);
  scene.add(oasisGroup);

  // Watercolor Lagoon Plane
  const waterGeo = new THREE.CircleGeometry(33.5, 48);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, createWaterMaterial(shared));
  waterMesh.position.y = OASIS_WATER_LEVEL;
  oasisGroup.add(waterMesh);
  const zeldaGrass = createZeldaGrassField(scene, shared, excludeFromOutlines);
  const oasisProps = createWeatheredOasisProps(scene, shared, excludeFromOutlines, null);
  const occludeOnlyOutlines = [waterMesh, ...zeldaGrass.group.children];
  for (const mesh of occludeOnlyOutlines) {
    mesh.userData.occludeOutlinesOnly = true;
    const i = excludeFromOutlines.indexOf(mesh);
    if (i >= 0) excludeFromOutlines.splice(i, 1);
  }
  const physicsData = {
    oasisBridge: { center: [LANDMARKS.oasis.x - 4, OASIS_WATER_LEVEL, LANDMARKS.oasis.z + 19], rotY: 0.28 },
    treeSpecs: [], staticColliders: [...oasisProps.staticColliders], dynamicProps: [...oasisProps.dynamicProps],
    v5Counts: { streamers: duneStreamers.group.children.length, treeDetailsAttached: false },
    grassStats: zeldaGrass.stats, occludeOnlyOutlines,
  };

  // Chipped-brick arched masonry footbridge across the south lagoon inlet.
  // (The module's group is authored in oasisGroup-local space at (-4, OASIS_WATER_LEVEL, 19), rotY 0.28.)
  const bridgeObj = buildMasonryOasisBridge(mats, shared, excludeFromOutlines);
  oasisGroup.add(bridgeObj.group);

  // Cinema-grade Oasis foliage (world-space group added to scene): fluted flaring umbrella
  // trunks, thousands of individual backlit leaves, hanging tendrils, falling leaves, lilies,
  // shoreline ferns & 28 dynamic canopy sunbeam shafts.
  const oasisFoliage = createOasisFoliage(scene, shared, excludeFromOutlines, mats);

  // =========================================================================
  // 4b) V3 CINEMA ASSET SWAP — sculpted Blender bridge + umbrella trees
  //     Optional & idempotent: called after loadV3Assets() resolves. When never
  //     called, the procedural bridge/trees above stay 100% intact.
  // =========================================================================
  function clearV3Oasis() {
    if (v3BridgeState.group) {
      const root = v3BridgeState.root;
      if (root && root.parent === v3BridgeState.group) v3BridgeState.group.remove(root);
      if (v3BridgeState.group.parent) v3BridgeState.group.parent.remove(v3BridgeState.group);
    }
    v3BridgeState.group = null;
    v3BridgeState.root = null;
    if (v3TreesState.group) {
      if (v3TreesState.group.parent) v3TreesState.group.parent.remove(v3TreesState.group);
    }
    v3TreesState.group = null;
    for (let i = 0; i < v3ExcludeAdded.length; i++) {
      const idx = excludeFromOutlines.indexOf(v3ExcludeAdded[i]);
      if (idx >= 0) excludeFromOutlines.splice(idx, 1);
    }
    v3ExcludeAdded.length = 0;
    v3Oasis.bridgeMounted = false;
    physicsData.treeSpecs.length = 0;
    if (physicsData.v5Counts.treeDetailsAttached) oasisFoliage.attachV3TreeDetails([]);
    physicsData.v5Counts.treeDetailsAttached = false;
    v3Oasis.treeCount = 0;
    v3Oasis.heroTrees = 0;
    v3Oasis.lod1Trees = 0;
    v3Oasis.bridgeYOffset = 0;
    v3Oasis.bridgeTriangles = 0;
    v3Oasis.treeTriangles = 0;
    bridgeCollider.active = false;
    bridgeCollider.baseY = OASIS_WATER_LEVEL;
    bridgeObj.group.visible = true;
    oasisFoliage.setProceduralTreesVisible(true);
  }

  function applyV3Assets(v3Assets) {
    npcSystem.loadBlenderNpcs(v3Assets?.textures);
    clearV3Oasis();
    const textures = v3Assets?.textures ?? {};
    if (!desertRocks) {
      desertRocks = createDesertRockFormations(scene, shared, excludeFromOutlines, textures);
      physicsData.staticColliders.push(...desertRocks.staticColliders);
      physicsData.dynamicProps.push(...desertRocks.dynamicRocks);
      physicsData.desertStats = desertRocks.stats;
      Object.assign(physicsData.v5Counts, {
        desertColliders: desertRocks.staticColliders.length,
        desertDynamicRocks: desertRocks.dynamicRocks.length,
        totalStaticColliders: physicsData.staticColliders.length,
        totalDynamicProps: physicsData.dynamicProps.length,
      });
    }
    if (!v3Assets) return v3Oasis;

    // Brass has only relief and roughness maps. Preserve its palette tint.
    function surface(mat, stem, strength, relief, roughness, metalness = 0) {
      const u = mat.uniforms;
      const color = textures[stem + 'Albedo'] ?? textures[stem];
      const normal = textures[stem + 'Normal'];
      const rough = textures[stem + 'Roughness'];
      if (color) {
        u.uMap.value = color;
        u.uMapStrength.value = strength;
      }
      if (normal) {
        u.uNormalMap.value = normal;
        u.uNormalScale.value = relief;
      }
      if (rough) u.uRoughnessMap.value = rough;
      u.uRoughness.value = roughness;
      u.uMetalness.value = metalness;
      u.uWeathering.value = metalness ? 0.22 : 0.56;
    }
    surface(mats.stone, 'travertine', .62, 1.25, .86);
    surface(mats.stoneWarm, 'travertine', .48, 1.1, .81);
    surface(mats.terracotta, 'sandstone', .42, .88, .84);
    surface(mats.sandstone, 'sandstone', .72, 1.3, .89);
    surface(mats.brass, 'brass', 0, .69, .41, .76);
    surface(mats.bark, 'bark', .38, 1.1, .86);
    const placedTreeDetails = [];

    const cR = Math.cos(BRIDGE_ROT_Y);
    const sR = Math.sin(BRIDGE_ROT_Y);

    // ---- A. Mount sculpted wrought-iron oasis bridge -----------------------
    const bridgeAsset = v3Assets.bridge && v3Assets.bridge.root ? v3Assets.bridge : null;
    if (bridgeAsset) {
      bridgeObj.group.visible = false;

      // Seat both abutments firmly into the banks (never lift feet out of bank/water).
      const spanEnd = 12.2;
      const hA = getTerrainHeight(
        LANDMARKS.oasis.x + BRIDGE_LOCAL_X + spanEnd * cR,
        LANDMARKS.oasis.z + BRIDGE_LOCAL_Z - spanEnd * sR
      );
      const hB = getTerrainHeight(
        LANDMARKS.oasis.x + BRIDGE_LOCAL_X - spanEnd * cR,
        LANDMARKS.oasis.z + BRIDGE_LOCAL_Z + spanEnd * sR
      );
      const abutmentBottom = OASIS_WATER_LEVEL - 1.6;
      const shallowBank = Math.min(hA, hB);
      let yNudge = 0;
      if (shallowBank < abutmentBottom) {
        // Bank is deeper than the abutment reach: sink the bridge at most 0.15 m to meet it.
        yNudge = Math.max(-0.15, shallowBank - abutmentBottom);
      }

      const wrapper = new THREE.Group();
      wrapper.name = 'V3WroughtIronOasisBridge';
      wrapper.position.set(BRIDGE_LOCAL_X, OASIS_WATER_LEVEL + yNudge, BRIDGE_LOCAL_Z);
      wrapper.rotation.y = BRIDGE_ROT_Y;
      const root = bridgeAsset.root;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      root.scale.setScalar(1);
      wrapper.add(root);
      oasisGroup.add(wrapper);
      v3BridgeState.group = wrapper;
      v3BridgeState.root = root;

      const bridgeRootSet = new Set();
      root.traverse((obj) => {
        bridgeRootSet.add(obj);
        if (!obj.isMesh) return;
        const slot = obj.userData ? obj.userData.moebiusSlot : null;
        const isGlow =
          slot === 'Mat_LanternGlow' ||
          (obj.material && obj.material.name === 'Mat_LanternGlow');
        if (isGlow) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          addV3ExcludeMesh(obj);
        } else {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
        if (!obj.userData || typeof obj.userData !== 'object') obj.userData = {};
        obj.userData._moduleManaged = true;
      });
      if (Array.isArray(v3Assets.excludeFromOutlines)) {
        for (const m of v3Assets.excludeFromOutlines) {
          if (bridgeRootSet.has(m)) addV3ExcludeMesh(m);
        }
      }

      v3Oasis.bridgeMounted = true;
      v3Oasis.bridgeYOffset = yNudge;
      v3Oasis.bridgeTriangles = bridgeAsset.triangles || 0;
      bridgeCollider.active = true;
      bridgeCollider.baseY = OASIS_WATER_LEVEL + yNudge;
    }

    // ---- B. Mount sculpted umbrella trees onto oasisFoliage.treePositions ---
    const treeA = v3Assets.treeA && v3Assets.treeA.root ? v3Assets.treeA : null;
    const treeB = v3Assets.treeB && v3Assets.treeB.root ? v3Assets.treeB : null;
    const treeLod = v3Assets.treeLod1 && v3Assets.treeLod1.root ? v3Assets.treeLod1 : treeA;
    if (treeA || treeB) {
      oasisFoliage.setProceduralTreesVisible(false);

      const group = new THREE.Group();
      group.name = 'V3SculptedOasisTrees';
      scene.add(group);
      v3TreesState.group = group;

      // treePositions are stored in world coordinates (x: oasis.x + lx, z: oasis.z + lz, y: terrain).
      const slots = oasisFoliage.treePositions || [];
      const viewX = LANDMARKS.oasis.x - 4;
      const viewZ = LANDMARKS.oasis.z + 19;
      const order = slots
        .map((slot, i) => ({ i, d: Math.hypot(slot.x - viewX, slot.z - viewZ) }))
        .sort((a, b) => a.d - b.d || a.i - b.i)
        .map((e) => e.i);
      const heroCount = Math.min(6, order.length);
      const heroRank = new Map();
      for (let r = 0; r < heroCount; r++) heroRank.set(order[r], r);

      const v3ExcludeSrc = new Set(Array.isArray(v3Assets.excludeFromOutlines) ? v3Assets.excludeFromOutlines : []);
      const anchors = [];
      let placed = 0;
      let heroPlaced = 0;
      let lodPlaced = 0;
      let treeTris = 0;

      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const rank = order.indexOf(i);
        const isHero = heroRank.has(i);
        // Deterministic organic uniform scale in [0.92, 1.18) and yaw.
        const s = 0.92 + ((i * 0.61803398875 + 0.37) % 1) * 0.26;
        const rotY = (i * 2.399963229728653 + 0.45) % (Math.PI * 2);
        const surfaceIdBase = 36 + (i % 12) * 2;

        let asset;
        let isTreeB = false;
        let castShadow;
        if (isHero) {
          const hr = heroRank.get(i) || 0;
          const useB = hr % 2 === 1 && treeB && treeA;
          if (useB) {
            asset = treeB;
            isTreeB = true;
          } else {
            asset = treeA || treeB;
            isTreeB = asset === treeB;
          }
          castShadow = true;
        } else {
          asset = treeLod || treeA || treeB;
          // Foreground + midground cast rich dappled shadows; the 4 farthest save shadow-map cost.
          castShadow = rank < 10;
        }

        const clone = cloneTreeInstance(asset, {
          castShadow,
          receiveShadow: true,
          surfaceIdBase,
        });
        if (!clone) continue;

        const groundY = Number.isFinite(slot.y) ? slot.y : getTerrainHeight(slot.x, slot.z);
        clone.position.set(slot.x, groundY + 0.08 * s, slot.z);
        clone.rotation.y = rotY;
        physicsData.treeSpecs.push([...clone.position.toArray(), s]);
        placedTreeDetails.push({ x: slot.x, y: clone.position.y, z: slot.z, scale: s, isTreeB, rotY });
        clone.scale.setScalar(s); // UNIFORM SCALE ONLY
        clone.name = `V3UmbrellaTree_${i}_${isHero ? (isTreeB ? 'heroB' : 'heroA') : 'lod1'}`;
        const srcMeshes = [];
        asset.root.traverse((obj) => { if (obj.isMesh) srcMeshes.push(obj); });
        const cloneMeshes = [];
        clone.traverse((obj) => {
          if (!obj.isMesh) return;
          cloneMeshes.push(obj);
          if (!obj.userData || typeof obj.userData !== 'object') obj.userData = {};
          obj.userData._moduleManaged = true;
        });
        for (let mi = 0; mi < cloneMeshes.length; mi++) {
          const cm = cloneMeshes[mi];
          const srcMesh = srcMeshes[mi];
          if (cm.userData.moebiusSlot === 'Mat_LanternGlow' || (srcMesh && v3ExcludeSrc.has(srcMesh))) {
            addV3ExcludeMesh(cm);
          }
        }
        group.add(clone);

        placed += 1;
        if (isHero) heroPlaced += 1;
        else lodPlaced += 1;
        treeTris += asset.triangles || 0;

        anchors[i] = {
          canopyY: clone.position.y + (isTreeB ? 8.6 : 7.3) * s,
          canopyRadius: (isTreeB ? 6.8 : 6.4) * s,
        };
      }
      physicsData.v5Counts.treeDetailsAttached = Boolean(oasisFoliage.attachV3TreeDetails(placedTreeDetails));
      if (anchors.length > 0) oasisFoliage.updateTreeCanopyAnchors(anchors);
      v3Oasis.treeCount = placed;
      v3Oasis.heroTrees = heroPlaced;
      v3Oasis.lod1Trees = lodPlaced;
      v3Oasis.treeTriangles = treeTris;
    }

    return v3Oasis;
  }

  const dummy = new THREE.Object3D();

  // =========================================================================
  // 5. WONDER 5: FIVE ANCIENT WIND-CHIME RESONANCE TOWERS
  // =========================================================================
  const towers = [];
  for (let ti = 0; ti < TOWER_SPECS.length; ti++) {
    const spec = TOWER_SPECS[ti];
    const ty = getTerrainHeight(spec.x, spec.z);
    const tGroup = new THREE.Group();
    tGroup.position.set(spec.x, ty, spec.z);
    scene.add(tGroup);

    // Circular stepped stone dais + inlaid brass resonance glyph circle
    const dais1 = tag(new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 0.8, 24), mats.stoneWarm));
    dais1.position.y = 0.2;
    const dais2 = tag(new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.3, 0.7, 20), mats.stone));
    dais2.position.y = 0.85;
    const glyphRing = tag(new THREE.Mesh(new THREE.TorusGeometry(4.7, 0.12, 8, 36), mats.brass));
    glyphRing.rotation.x = Math.PI / 2;
    glyphRing.position.y = 0.65;
    tGroup.add(dais1, dais2, glyphRing);

    // 4 sculpted curving buttress legs soaring into an open wind-chime belfry
    for (let leg = 0; leg < 4; leg++) {
      const la = (leg / 4) * Math.PI * 2 + Math.PI / 4;
      const cosL = Math.cos(la);
      const sinL = Math.sin(la);
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cosL * 3.3, 0.8, sinL * 3.3),
        new THREE.Vector3(cosL * 2.1, 5.2, sinL * 2.1),
        new THREE.Vector3(cosL * 1.45, 9.8, sinL * 1.45),
        new THREE.Vector3(cosL * 0.55, 13.8, sinL * 0.55),
      ]);
      const legMesh = tag(new THREE.Mesh(new THREE.TubeGeometry(legCurve, 16, 0.34, 7, false), mats.stone));
      tGroup.add(legMesh);
    }

    // Belfry stone & terracotta crown collar + spire finial
    const collar = tag(new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.30, 8, 24), mats.terracotta));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 9.8;
    const crownCap = tag(new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.0, 8), mats.stoneWarm));
    crownCap.position.y = 14.8;
    const mast = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 4.4, 8), mats.brass));
    mast.position.y = 17.5;
    tGroup.add(collar, crownCap, mast);

    // 6 hanging brass chime rods beneath the belfry collar
    const chimePipes = [];
    for (let c = 0; c < 6; c++) {
      const ca = (c / 6) * Math.PI * 2;
      const pLen = 1.9 + (c % 3) * 0.45;
      const pipe = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, pLen, 7), mats.brass));
      pipe.position.set(Math.cos(ca) * 1.65, 9.6 - pLen * 0.5, Math.sin(ca) * 1.65);
      tGroup.add(pipe);
      chimePipes.push(pipe);
    }

    // Spinning Moebius crescent wind-vane atop the mast
    const vaneGroup = new THREE.Group();
    vaneGroup.position.y = 18.8;
    const vRing = tag(new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.10, 8, 24), mats.brass));
    const vBar = tag(new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 0.14), mats.brass));
    for (const side of [-1, 1]) {
      const cup = tag(new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 6), mats.terracotta));
      cup.rotation.z = side * Math.PI * 0.5;
      cup.position.x = side * 1.9;
      vaneGroup.add(cup);
    }
    vaneGroup.add(vRing, vBar);
    tGroup.add(vaneGroup);

    // Fluttering wind pennant
    const tFlag = tag(new THREE.Mesh(createBannerGeo(4.4, 0.72), mats.terracottaBanner));
    tFlag.position.set(0.1, 16.5, 0);
    tGroup.add(tFlag);

    // Per-tower glowing Resonance Crystal Core (dormant jade -> radiant golden-cyan bloom!)
    const coreMat = createMoebiusMaterial(shared, {
      lightUniform: 'uTealAccent',
      shadowUniform: 'uStoneShadow',
      emissive: 0.16,
      rimStrength: 0.55,
      hatchMult: 0.2,
    });
    const coreCrystal = tag(new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), coreMat));
    coreCrystal.scale.set(0.75, 1.55, 0.75);
    coreCrystal.position.y = 6.2;
    tGroup.add(coreCrystal);

    // Orbiting resonance halo ring (becomes visible & glows when awakened)
    const haloRing = tag(new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.10, 8, 32), mats.lantern));
    haloRing.position.y = 6.2;
    haloRing.visible = false;
    tGroup.add(haloRing);

    // Visible Helical Updraft Wind Stream (unfurls high into the sky once awakened!)
    const updraftVisual = new THREE.Group();
    const uMat = createWindRibbonMaterial(shared, { colorUniform: 'uGlowColor', opacity: 0.56, speed: 1.45 });
    for (let u = 0; u < 2; u++) {
      const pts = [];
      for (let s = 0; s <= 24; s++) {
        const frac = s / 24;
        const a = u * Math.PI + frac * Math.PI * 4.0;
        const r = 4.6 + frac * 3.8;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 1.2 + frac * 42.0, Math.sin(a) * r));
      }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.26, 5, false), uMat);
      updraftVisual.add(tube);
    }
    updraftVisual.visible = false;
    tGroup.add(updraftVisual);
    excludeFromOutlines.push(updraftVisual);

    const updraftEntry = {
      x: spec.x,
      z: spec.z,
      baseY: ty,
      height: 46,
      radius: 12.5,
      active: false,
      strength: 22.5,
    };
    updrafts.push(updraftEntry);

    // Cinema micro-details: chipped dais border stones, foundation skirt, gear works, chime cages
    buildTowerMicroDetails(tGroup, ti, mats, shared);

    towers.push({
      index: ti,
      spec,
      group: tGroup,
      position: new THREE.Vector3(spec.x, ty, spec.z),
      awakened: false,
      awakenAnim: 0,
      coreCrystal,
      coreMat,
      haloRing,
      vaneGroup,
      chimePipes,
      updraftVisual,
      updraftEntry,
      awaken() {
        if (this.awakened) return false;
        this.awakened = true;
        this.haloRing.visible = true;
        this.updraftVisual.visible = true;
        this.updraftEntry.active = true;
        return true;
      },
    });
  }

  // =========================================================================
  // 6. HIGH-DENSITY GPU INSTANCED MICRO-DETAILS & 45 STARLIGHT MOTES
  // =========================================================================
  // 6c) 68 Pilgrim Wayfinder Cairns & Fluttering Pennant Flagpoles along trails
  const trailWaypoints = [
    // Spawn -> Morning Belvedere -> Sanctuary
    [14, 110], [22, 95], [11, 82], [20, 60], [6, 46], [12, 32],
    // Sanctuary -> Oasis -> Jade Pavilion
    [26, 20], [40, 32], [54, 44], [64, 52], [104, 88], [112, 95],
    // Sanctuary -> Leviathan -> Rib Gallery
    [-26, -18], [-42, -28], [-58, -38], [-122, -92], [-130, -100],
    // Sanctuary -> Sundial -> Sundial Spire
    [28, -20], [46, -34], [64, -48], [80, -60], [122, -92],
    // Sanctuary -> Cloud-Gate Ramp -> Cloud Altar
    [-28, 22], [-44, 36], [-62, 50], [-78, 63], [-90, 73],
  ];
  const CAIRN_COUNT = 68;
  const cairnInst = tag(new THREE.InstancedMesh(createCairnGeo(), mats.stone, CAIRN_COUNT));
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 5.2, 6);
  poleGeo.translate(0, 2.6, 0);
  const poleInst = tag(new THREE.InstancedMesh(poleGeo, mats.brass, CAIRN_COUNT));
  const flagGeo = createBannerGeo(2.3, 0.52);
  const flagInst = new THREE.InstancedMesh(flagGeo, mats.terracottaBanner, CAIRN_COUNT);
  excludeFromOutlines.push(flagInst);

  for (let i = 0; i < CAIRN_COUNT; i++) {
    let x;
    let z;
    if (i < trailWaypoints.length) {
      x = trailWaypoints[i][0] + (rng() - 0.5) * 4.5;
      z = trailWaypoints[i][1] + (rng() - 0.5) * 4.5;
    } else {
      const a = rng() * Math.PI * 2;
      const r = 38 + rng() * 195;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    }
    const y = getTerrainHeight(x, z);
    const yaw = rng() * Math.PI * 2;
    const sc = 0.8 + rng() * 0.45;

    dummy.position.set(x, y - 0.08, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    cairnInst.setMatrixAt(i, dummy.matrix);

    // Offset pole slightly beside cairn
    const px = x + Math.cos(yaw) * 0.9;
    const pz = z + Math.sin(yaw) * 0.9;
    const py = getTerrainHeight(px, pz);
    dummy.position.set(px, py - 0.1, pz);
    dummy.rotation.set((rng() - 0.5) * 0.12, 0.45, (rng() - 0.5) * 0.12);
    dummy.scale.setScalar(0.85 + rng() * 0.45);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px, py + (0.85 + (sc - 0.8) * 0.5) * 4.7, pz);
    dummy.rotation.set(0, 0.45 + (rng() - 0.5) * 0.25, 0);
    dummy.scale.setScalar(0.85 + rng() * 0.45);
    dummy.updateMatrix();
    flagInst.setMatrixAt(i, dummy.matrix);
  }
  cairnInst.instanceMatrix.needsUpdate = true;
  poleInst.instanceMatrix.needsUpdate = true;
  flagInst.instanceMatrix.needsUpdate = true;
  scene.add(cairnInst, poleInst, flagInst);

  // 6d) 48 Terracotta Urns, Half-Buried Stone Arches & Path Lanterns
  const URN_COUNT = 32;
  const urnInst = tag(new THREE.InstancedMesh(createUrnGeo(), mats.terracotta, URN_COUNT));
  for (let i = 0; i < URN_COUNT; i++) {
    let x;
    let z;
    if (i < 12) {
      const a = (i / 12) * Math.PI * 2 + 0.18;
      const r = 13.8 + (i % 2) * 7.2;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } else if (i < 22) {
      const tw = TOWER_SPECS[(i - 12) % TOWER_SPECS.length];
      const a = rng() * Math.PI * 2;
      x = tw.x + Math.cos(a) * (5.8 + rng() * 2.5);
      z = tw.z + Math.sin(a) * (5.8 + rng() * 2.5);
    } else {
      const a = rng() * Math.PI * 2;
      const r = 29 + rng() * 7;
      x = LANDMARKS.oasis.x + Math.cos(a) * r;
      z = LANDMARKS.oasis.z + Math.sin(a) * r;
    }
    const y = getTerrainHeight(x, z);
    const tilt = i % 4 === 0 ? 0.55 : 0.04;
    dummy.position.set(x, y + (i < 12 ? 0.85 : -0.08), z);
    dummy.rotation.set(tilt, rng() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.72 + rng() * 0.55);
    dummy.updateMatrix();
    urnInst.setMatrixAt(i, dummy.matrix);
  }
  urnInst.instanceMatrix.needsUpdate = true;
  scene.add(urnInst);

  // 16 Half-Buried Weathered Moebius Stone Arches peeking artistically out of the dunes (clear of Oasis water!)
  const buriedArchGeo = new THREE.TorusGeometry(4.2, 0.62, 8, 20, Math.PI * 1.15);
  const buriedArchInst = tag(new THREE.InstancedMesh(buriedArchGeo, mats.stone, 16));
  for (let i = 0; i < 16; i++) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 24; tries++) {
      const a = (i / 16) * Math.PI * 2 + 0.3 + tries * 0.14;
      const r = 52 + rng() * 145;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (Math.hypot(x - LANDMARKS.oasis.x, z - LANDMARKS.oasis.z) < 54) continue;
      if (Math.hypot(x - LANDMARKS.sundial.x, z - LANDMARKS.sundial.z) < 42) continue;
      if (Math.hypot(x - LANDMARKS.leviathan.x, z - LANDMARKS.leviathan.z) < 42) continue;
      if (Math.hypot(x - 18, z - 126) < 26) continue;
      break;
    }
    const y = getTerrainHeight(x, z);
    dummy.position.set(x, y - 0.9, z);
    dummy.rotation.set((rng() - 0.5) * 0.45, rng() * Math.PI * 2, (rng() - 0.5) * 0.38);
    dummy.scale.setScalar(0.85 + rng() * 1.25);
    dummy.updateMatrix();
    buriedArchInst.setMatrixAt(i, dummy.matrix);
  }
  buriedArchInst.instanceMatrix.needsUpdate = true;
  scene.add(buriedArchInst);

  // 6e) 45 Collectible Glowing Starlight Motes along scenic glide curves!
  const moteSpecs = [];
  function addMoteArc(x0, z0, x1, z1, count, heightOffsetFn) {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = THREE.MathUtils.lerp(x0, x1, t);
      const z = THREE.MathUtils.lerp(z0, z1, t);
      const y = getTerrainHeight(x, z) + heightOffsetFn(t);
      moteSpecs.push(new THREE.Vector3(x, y, z));
    }
  }
  // 1. Opening welcome trail from Spawn -> Morning Belvedere -> Central Sanctuary (7)
  addMoteArc(17, 112, 16, 80, 4, () => 2.2);
  addMoteArc(13, 62, 4, 24, 3, (t) => 2.4 + Math.sin(t * Math.PI) * 2.0);
  // 2. Gliding through all 9 Leviathan Ribs toward Rib Gallery (9)
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const along = THREE.MathUtils.lerp(-44, 52, t);
    const across = Math.sin(along * 0.025) * 9.5;
    const x = LANDMARKS.leviathan.x + along * -0.7071 + across * 0.7071;
    const z = LANDMARKS.leviathan.z + along * -0.7071 - across * 0.7071;
    const y = getTerrainHeight(x, z) + 3.6 + Math.sin(t * Math.PI) * 5.2;
    moteSpecs.push(new THREE.Vector3(x, y, z));
  }
  // 3. Swooping through & above the Floating Sundial Aqueduct (8)
  addMoteArc(68, -50, 105, -80, 4, (t) => 3.0 + Math.sin(t * Math.PI) * 3.5);
  addMoteArc(112, -85, 134, -101, 4, (t) => 4.2 + Math.sin(t * Math.PI) * 4.0);
  // 4. Skimming across Emerald Oasis & up to Jade Pavilion (8)
  addMoteArc(44, 36, 72, 58, 3, () => 2.5);
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + (i / 4) * 2.2;
    const x = LANDMARKS.oasis.x + Math.cos(a) * 18;
    const z = LANDMARKS.oasis.z + Math.sin(a) * 18;
    moteSpecs.push(new THREE.Vector3(x, OASIS_WATER_LEVEL + 2.6 + Math.sin(i * 0.8) * 1.1, z));
  }
  // 5. Climbing Cloud-Gate launch ramp & soaring leap off the mesa (8)
  addMoteArc(-52, 42, -96, 78, 5, () => 2.6);
  addMoteArc(-92, 74, -46, 36, 3, (t) => 11.5 + Math.sin(t * Math.PI) * 7.5);
  // 6. Encircling the Central Sanctuary grand plaza (5)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const r = 16.5;
    moteSpecs.push(new THREE.Vector3(Math.cos(a) * r, sY + 5.2, Math.sin(a) * r));
  }

  const motes = [];
  for (let i = 0; i < moteSpecs.length; i++) {
    const { group: g, halo, update } = createRadiantMoteMesh(mats, shared, excludeFromOutlines);
    g.position.copy(moteSpecs[i]);
    scene.add(g);
    motes.push({
      index: i,
      group: g,
      halo, update,
      basePos: moteSpecs[i].clone(),
      collected: false,
      collectAnim: 0,
      phase: i * 0.68,
    });
  }

  // 7b) Hero Cloud-Sea Sky-Manta (云海巨鳐)
  const skyManta = createSkyManta(shared);
  skyManta.group.scale.setScalar(1.38);
  scene.add(skyManta.group);
  for (const r of skyManta.ribbons) excludeFromOutlines.push(r);
  const mantaState = {
    angle: 0.65,
    altitude: 68,
    targetAltitude: 68,
    prevPos: new THREE.Vector3(0, 68, 0),
    pos: new THREE.Vector3(0, 68, 0),
  };

  // 7c) 18 Ambient Translucent Breeze Stream Ribbons sweeping gracefully across the dunes
  const windRibbons = [];
  const breezeMat = createWindRibbonMaterial(shared, { colorUniform: 'uSandRim', opacity: 0.34, speed: 0.85 });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rng() * 0.25;
    const dist = 30 + rng() * 175;
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    const pts = [];
    const len = 28 + rng() * 26;
    const dirA = 0.38 + (rng() - 0.5) * 0.35;
    for (let s = 0; s <= 12; s++) {
      const f = s / 12 - 0.5;
      const wx = cx + Math.cos(dirA) * f * len;
      const wz = cz + Math.sin(dirA) * f * len + Math.sin(f * Math.PI * 2) * 3.2;
      const wy = getTerrainHeight(wx, wz) + 3.2 + (i % 3) * 4.5 + Math.sin(f * Math.PI) * 2.4;
      pts.push(new THREE.Vector3(wx, wy, wz));
    }
    const rMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.12, 4, false),
      breezeMat
    );
    scene.add(rMesh);
    excludeFromOutlines.push(rMesh);
    windRibbons.push(rMesh);
  }

  // =========================================================================
  // 7d) CLOUD-GATE SKY-ARCHWAY LAUNCH SANCTUARY (-105, 85)
  //     Cinema module: weathered launch archway with sky-eye keystone, wind altar,
  //     gilded sun-disc finial & fluttering wish ribbons.
  // =========================================================================
  const cloudGateObj = buildCloudGateSanctuary(mats, shared, excludeFromOutlines);
  scene.add(cloudGateObj.group);

  // =========================================================================
  // 7e) 7 CURATED SCENE NPCs (Ferryman, Sketcher, Astronomer, Bell-Keeper Elder,
  //     Chronicle Scribe, Leviathan Wayfarer, Cloud-Gate Watcher)
  // =========================================================================
  const npcSystem = createSceneNpcs(scene, shared, excludeFromOutlines, mats);

  // Every mesh owned by the cinema modules manages its own shadow flags (transparent
  // sunbeams, tendrils, falling leaves & FX must NEVER cast shadows) — mark them so the
  // legacy shadow/ink traversal below leaves the modules' explicit settings untouched.
  const moduleGroups = [
    sanctuaryObj.group,
    leviathanObj.group,
    sundialObj.group,
    bridgeObj.group,
    cloudGateObj.group,
    oasisFoliage.group,
    npcSystem.group,
  ];
  for (let g = 0; g < moduleGroups.length; g++) {
    moduleGroups[g].traverse((o) => { o.userData._moduleManaged = true; });
  }

  const _tmpForward = new THREE.Vector3();

  let awakenedCount = 0;
  let collectedMotesCount = 0;
  let allAwakenedTriggered = false;

  function triggerResonanceAt(origin, { onTowerAwaken, onAllAwakened } = {}) {
    let newlyAwakened = null;
    for (const tower of towers) {
      if (tower.awakened) continue;
      const d = Math.hypot(origin.x - tower.position.x, origin.z - tower.position.z);
      if (d < 24.0) {
        if (tower.awaken()) {
          awakenedCount += 1;
          newlyAwakened = tower;
          if (onTowerAwaken) onTowerAwaken(tower, awakenedCount, towers.length);

          if (awakenedCount >= towers.length && !allAwakenedTriggered) {
            allAwakenedTriggered = true;
            sanctuaryUpdraft.active = true;
            sanctuaryUpdraftRibbon.visible = true;
            mantaState.targetAltitude = 36;
            if (onAllAwakened) onAllAwakened();
          }
        }
      }
    }
    return newlyAwakened;
  }

  function update(dt, elapsed, playerState, cameraPos, callbacks = {}) {
    // Keep Sky Dome seamlessly centered on the camera
    skyDome.position.copy(cameraPos);

    // Smoothly ramp Aurora strength based on awakened towers (0..5 -> 0..1)
    const targetAurora = awakenedCount >= towers.length ? 1.0 : awakenedCount * 0.16;
    shared.uAuroraStrength.value = THREE.MathUtils.lerp(shared.uAuroraStrength.value, targetAurora, Math.min(1, dt * 0.8));

    // Animate cinema landmark modules (each owns its rings, chimes, astrolabe, sunbeams, sparks…)
    const awakenedRatio = towers.length > 0 ? awakenedCount / towers.length : 0;
    sanctuaryObj.update(dt, elapsed, awakenedRatio);
    leviathanObj.update(dt, elapsed);
    sundialObj.update(dt, elapsed);
    if (!v3Oasis.bridgeMounted) bridgeObj.update(dt, elapsed);
    cloudGateObj.update(dt, elapsed);
    zeldaGrass.update(dt, elapsed, playerState);
    oasisProps.update(dt, elapsed);
    oasisFoliage.update(dt, elapsed, playerState);
    npcSystem.update(dt, elapsed, playerState);

    clouds.update(dt, elapsed);
    birds.update(dt, elapsed, playerState?.position);
    duneStreamers.update(dt, elapsed);
    desertRocks?.update(dt, elapsed);

    // Animate the 5 Ancient Wind-Chime Resonance Towers & detect nearest promptable tower
    let nearestDormantTower = null;
    let nearestDist = Infinity;
    for (const t of towers) {
      const targetAnim = t.awakened ? 1.0 : 0.0;
      t.awakenAnim = THREE.MathUtils.lerp(t.awakenAnim, targetAnim, Math.min(1, dt * 2.2));
      t.coreMat.uniforms.uEmissive.value = 0.16 + t.awakenAnim * 0.84;
      t.coreCrystal.rotation.y += dt * (0.45 + t.awakenAnim * 1.85);
      t.coreCrystal.position.y = 6.2 + Math.sin(elapsed * 1.8 + t.index) * (0.25 + t.awakenAnim * 0.35);
      t.vaneGroup.rotation.y += dt * (0.55 + t.awakenAnim * 3.1);

      if (t.awakened) {
        t.haloRing.rotation.x = Math.PI * 0.35 + Math.sin(elapsed * 1.3 + t.index) * 0.4;
        t.haloRing.rotation.y = elapsed * 1.4 + t.index;
        t.haloRing.scale.setScalar(0.5 + t.awakenAnim * 0.65);
        t.updraftVisual.rotation.y += dt * 0.85;
      } else if (playerState) {
        const d = Math.hypot(playerState.position.x - t.position.x, playerState.position.z - t.position.z);
        if (d < 22.0 && d < nearestDist) {
          nearestDist = d;
          nearestDormantTower = t;
        }
      }

      for (let c = 0; c < t.chimePipes.length; c++) {
        t.chimePipes[c].rotation.z = Math.sin(elapsed * (2.2 + t.awakenAnim * 1.6) + c + t.index) * (0.08 + t.awakenAnim * 0.10);
      }
    }

    // Animate & check collection of the 45 Starlight Motes
    for (const m of motes) {
      if (m.group.visible) m.update(dt, elapsed);
      if (!m.collected) {
        m.group.position.y = m.basePos.y + Math.sin(elapsed * 2.1 + m.phase) * 0.45;
        m.group.rotation.y = elapsed * 1.3 + m.phase;
        m.halo.rotation.x = elapsed * 1.8 + m.phase;

        if (playerState) {
          const distSq = m.group.position.distanceToSquared(playerState.position);
          if (distSq < 5.6 * 5.6) {
            m.collected = true;
            collectedMotesCount += 1;
            if (callbacks.onCollectMote) {
              callbacks.onCollectMote(m, collectedMotesCount, motes.length);
            }
          }
        }
      } else if (m.collectAnim < 1.0) {
        m.collectAnim = Math.min(1.0, m.collectAnim + dt * 2.6);
        const ease = 1.0 - m.collectAnim;
        m.group.scale.setScalar(Math.max(0.001, ease * (1.0 + m.collectAnim * 1.3)));
        m.group.position.y += dt * 6.5;
        m.group.rotation.y += dt * 9.0;
        if (m.collectAnim >= 1.0) m.group.visible = false;
      }
    }

    // Animate Hero Cloud-Sea Sky-Manta gliding in a sweeping majestic figure-8 over the sand sea!
    mantaState.angle += dt * 0.068;
    mantaState.altitude = THREE.MathUtils.lerp(mantaState.altitude, mantaState.targetAltitude, Math.min(1, dt * 0.35));
    const ma = mantaState.angle;
    mantaState.prevPos.copy(mantaState.pos);
    mantaState.pos.set(
      Math.sin(ma) * 112,
      mantaState.altitude + Math.sin(ma * 2.0) * 6.5,
      Math.sin(ma * 2.0) * 72 - 12
    );
    skyManta.group.position.copy(mantaState.pos);
    _tmpForward.subVectors(mantaState.pos, mantaState.prevPos);
    if (_tmpForward.lengthSq() > 0.00001) {
      _tmpForward.normalize();
      // Manta nose points toward -Z in local space
      const lookTarget = mantaState.pos.clone().add(_tmpForward);
      skyManta.group.lookAt(lookTarget);
      skyManta.group.rotateY(Math.PI);
      // Graceful banking tilt into turns
      skyManta.group.rotateZ(Math.cos(ma * 2.0) * 0.18);
    }

    return {
      nearestDormantTower,
      awakenedCount,
      totalTowers: towers.length,
      collectedMotesCount,
      totalMotes: motes.length,
      allAwakened: allAwakenedTriggered,
    };
  }

  // =========================================================================
  // STAGE 1 SHADOW CASTING / RECEIVING WIRING + DETAIL-AWARE INK GRADING
  // Every cel-shaded landmark, column, arch, bridge, tower, umbrella tree, rock,
  // skiff, Sky-Manta and instanced flora casts real shadows. Sky dome, water,
  // wind ribbons, updraft fx, god rays and emissive motes/lanterns never cast.
  // =========================================================================
  const inkScaleByMat = new Map([
    [mats.foliage, 0.84],
    [mats.tealBanner, 0.52],
    [mats.terracottaBanner, 0.62],
    [mats.brass, 0.78],
    [mats.lantern, 0.48],
  ]);
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.userData._moduleManaged) return; // cinema modules already set exact per-mesh shadow/ink flags
    const m = obj.material;
    if (!m || !m.uniforms || !m.uniforms.uMatLight) return;
    const emissive = m.uniforms.uEmissive ? m.uniforms.uEmissive.value : 0;
    const casts = emissive < 0.6;
    obj.castShadow = casts;
    obj.receiveShadow = true;
    if (obj.userData.inkScale === undefined) {
      const sc = inkScaleByMat.get(m);
      if (sc !== undefined) obj.userData.inkScale = sc;
    }
  });

  return {
    physicsData, occludeOnlyOutlines,
    skyDome,
    waterMesh,
    mats,
    npcs: npcSystem.npcs,
    npcSystem,
    getGrassPosition: () => zeldaGrass.group.children[0].material.uniforms.uSkiffPos.value.clone(),
    getNpcColliders: () => npcSystem.getNpcColliders(),
    oasisFoliage,
    excludeFromOutlines,
    v3Oasis,
    applyV3Assets,
    bridgeCollider,
    getBridgeDeckHeight,
    towers,
    motes,
    updrafts,
    landmarks: LANDMARKS,
    skyManta: skyManta.group,
    getAwakenedCount: () => awakenedCount,
    getCollectedMotesCount: () => collectedMotesCount,
    totalMotes: motes.length,
    totalTowers: towers.length,
    triggerResonanceAt,
    update,
  };
}
