import * as THREE from 'three';
import { NOISE_GLSL, SHADOW_GLSL } from './shaders.js';

export const WORLD_RADIUS = 340;
export const PLAYABLE_RADIUS = 290;
export const TERRAIN_EXTENT = 780; // -390 .. +390
export const TERRAIN_SEGMENTS = 420;
export const OASIS_WATER_LEVEL = 0.25;

export const LANDMARKS = {
  sanctuary: { x: 0, z: 0, name: '中央圣所 · 螺旋风铃大圣塔', subtitle: 'SANCTUAIRE DU VENT' },
  oasis: { x: 85, z: 70, name: '翡翠绿洲 · 伞树浅湖', subtitle: 'OASIS D\'ÉMERAUDE' },
  leviathan: { x: -95, z: -65, name: '巨兽遗骨 · 拱肋长廊', subtitle: 'CÔTES DU LÉVIATHAN' },
  sundial: { x: 105, z: -80, name: '浮空日晷 · 高架石廊', subtitle: 'CADRAN SUSPENDU' },
  cloudGate: { x: -105, z: 85, name: '云门高坛 · 乘风阶地', subtitle: 'TERRASSE DES NUAGES' },
};

export const TOWER_SPECS = [
  {
    id: 'morning-belvedere',
    name: '晨风观台',
    subtitle: 'Belvédère de l\'Aube',
    x: 16,
    z: 74,
    noteOffset: 0,
    poetic: '晨风初醒，第一声古铃沿沙脊散开',
  },
  {
    id: 'leviathan-gallery',
    name: '巨肋鸣廊',
    subtitle: 'Galerie des Côtes',
    x: -138,
    z: -108,
    noteOffset: 2,
    poetic: '巨骨回廊低吟，远古星舰的风帆在记忆中舒展',
  },
  {
    id: 'sundial-spire',
    name: '日晷悬塔',
    subtitle: 'Flèche du Cadran',
    x: 138,
    z: -104,
    noteOffset: 4,
    poetic: '浮空日晷轻转，砂金光影在石拱间重逢',
  },
  {
    id: 'oasis-pavilion',
    name: '翠洲铃亭',
    subtitle: 'Pavillon d\'Émeraude',
    x: 120,
    z: 100,
    noteOffset: 5,
    poetic: '碧水微澜，伞树垂须随清脆铃音轻轻摇曳',
  },
  {
    id: 'cloud-altar',
    name: '云门高坛',
    subtitle: 'Autel des Nuages',
    x: -105,
    z: 85,
    noteOffset: 7,
    poetic: '云门洞开，高空暖流托起风翼直上天穹',
  },
];

// Pilgrim trail segments (pairs of [x0, z0, x1, z1, width])
const TRAIL_SEGMENTS = [
  [18, 126, 16, 74, 5.2],
  [16, 74, 6, 36, 5.5],
  [6, 36, 0, 0, 6.2],
  [0, 0, 42, 34, 5.2],
  [42, 34, 66, 56, 5.0],
  [98, 84, 120, 100, 4.4],
  [0, 0, -48, -32, 5.5],
  [-48, -32, -95, -65, 6.5],
  [-95, -65, -138, -108, 5.2],
  [0, 0, 54, -40, 5.4],
  [54, -40, 105, -80, 6.0],
  [105, -80, 138, -104, 4.8],
  [0, 0, -56, 46, 5.2],
  [-56, 46, -105, 85, 5.8],
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// Fast deterministic 2D value noise for gentle dune warping
function hash2(ix, iz) {
  let n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return mix(mix(a, b, ux), mix(c, d, ux), uz);
}

function fbm2D(x, z) {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    v += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.48;
  }
  return v;
}

// Distance from point (x, z) to line segment (ax, az)-(bx, bz)
function distToSegment(x, z, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = x - ax;
  const wz = z - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 0.0001 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq)) : 0;
  const px = ax + vx * t;
  const pz = az + vz * t;
  return Math.hypot(x - px, z - pz);
}

/**
 * Computes sculpted S-curve barchan desert dunes:
 * Asymmetric sinusoidal ridges create iconic Jean Giraud / Sable
 * sunlit windward faces paired with sweeping cool-shaded leeward slopes.
 */
function basinDunes(x, z) {
  const warp1 = (fbm2D(x * 0.0075 + 11.2, z * 0.0075 - 4.7) - 0.5) * 48;
  const warp2 = (fbm2D(x * 0.014 - 7.3, z * 0.014 + 19.1) - 0.5) * 20;

  // Primary sweeping crescent ridge waves (NW-SE rhythm)
  const p1 = (x * 0.023 + z * 0.017) + warp1 * 0.036;
  const s1 = Math.sin(p1);
  // Asymmetric slipface shaping (steeper leeward drop -> crisp cel band!)
  const ridge1 = (s1 + 0.28 * Math.sin(2 * p1 - 0.65)) * 5.2;

  // Secondary crossing gentle swells for flowing surfable valleys
  const p2 = (x * -0.014 + z * 0.026) + warp2 * 0.04;
  const ridge2 = (Math.sin(p2) + 0.18 * Math.sin(2 * p2 + 0.4)) * 2.9;

  // Broad macro desert undulation
  const macro = (fbm2D(x * 0.0042 + 3.1, z * 0.0042 + 8.4) - 0.5) * 11.0;

  return 3.2 + ridge1 + ridge2 + macro;
}

// Along-wind distance and crosswind position share the prevailing grass direction.
const WX = 0.82, WZ = 0.57;
function carvedDunes(x, z) {
  const along = WX*x + WZ*z;
  const cross = WX*z - WZ*x;
  const bend = Math.sin(cross*0.047 + along*0.012);
  const horn = Math.sin(cross*0.078 - along*0.031 + bend);
  const warp = valueNoise2D(x*0.013, z*0.013) - 0.5;
  const phase = (along + 14*bend + 4*horn + 21*warp)*0.102;
  // Offset the cusp from the phase origin so skew shortens only the lee face.
  const wave = Math.sin(0.5*(phase + 0.34*Math.sin(phase)) + 0.64);
  const ridge = 1 - Math.sqrt(wave*wave + 0.012);
  const amplitude = 12.6 + 2.8*Math.cos(cross*0.051 + along*0.027) + 2*horn;
  return 3.6 + amplitude*(ridge - 0.31) + 2.3*bend + 9*warp;
}

/**
 * Computes deterministic terrain height at world coordinates (x, z).
 * Carefully blends sculpted natural dunes with each of the landmark formations
 * so every architectural wonder sits seamlessly in the sand sea.
 */
export function getTerrainHeight(x, z) {
  const distance = Math.hypot(x - LANDMARKS.oasis.x, z - LANDMARKS.oasis.z);
  const blend = smoothstep(50, 68, distance);
  let h = blend === 0 ? basinDunes(x,z) : blend === 1 ? carvedDunes(x,z)
    : mix(basinDunes(x,z), carvedDunes(x,z), blend);

  // 1) Central Sanctuary (0, 0): regal circular raised terrace with broad smooth ramp
  const rCenter = Math.hypot(x, z);
  const centerBlend = 1.0 - smoothstep(24, 54, rCenter);
  if (centerBlend > 0.0001) {
    const terraceH = 6.2 - smoothstep(23, 30, rCenter) * 1.4;
    h = mix(h, terraceH, centerBlend);
  }

  // 2) Emerald Oasis (85, 70): serene sunken shallow lagoon basin
  const ox = x - LANDMARKS.oasis.x;
  const oz = z - LANDMARKS.oasis.z;
  // Slightly organic oval lagoon shape
  const oAngle = Math.atan2(oz, ox);
  const oWarp = 1.0 + 0.11 * Math.sin(oAngle * 3 + 0.8) + 0.06 * Math.cos(oAngle * 5 - 0.4);
  const rOasis = Math.hypot(ox * 0.94, oz * 1.08) / oWarp;
  const oasisInfluence = 1.0 - smoothstep(26, 62, rOasis);
  if (oasisInfluence > 0.0001) {
    // Lakebed down to -2.4, shoreline gently emerging past r=24..36
    const basinProfile = -2.45 + smoothstep(6, 30, rOasis) * 3.1 + smoothstep(28, 52, rOasis) * 2.8;
    h = mix(h, basinProfile, oasisInfluence);
  }

  // 3) Leviathan Ribs Canyon (-95, -65): curving glide-through canyon corridor
  // Corridor axis runs from (-56, -28) through (-95, -65) to (-134, -104)
  const lx = x - LANDMARKS.leviathan.x;
  const lz = z - LANDMARKS.leviathan.z;
  // Rotate into canyon frame (along = SW/NW diagonal (-0.71, -0.71))
  const alongL = (lx * -0.7071 + lz * -0.7071);
  const acrossL = (lx * 0.7071 - lz * 0.7071) - Math.sin(alongL * 0.025) * 9.5;
  const canyonSpanL = 1.0 - smoothstep(46, 72, Math.abs(alongL));
  if (canyonSpanL > 0.0001) {
    const floorBlend = (1.0 - smoothstep(14, 30, Math.abs(acrossL))) * canyonSpanL;
    // Sculpted flanking dune canyon walls on both sides of the rib corridor
    const wallRidge = Math.exp(-Math.pow((Math.abs(acrossL) - 34) / 14, 2)) * 11.5 * canyonSpanL;
    const floorH = 2.0 + Math.sin(alongL * 0.04) * 0.8;
    h = mix(h, floorH, floorBlend) + wallRidge * (1.0 - floorBlend);
  }

  // 4) Floating Sundial Aqueduct Canyon (105, -80): high sandstone abutments + central valley trough
  const sx = x - LANDMARKS.sundial.x;
  const sz = z - LANDMARKS.sundial.z;
  // Bridge runs along angle ~ 28 degrees (from WNW to ESE); valley runs perpendicular
  const cosS = Math.cos(0.42);
  const sinS = Math.sin(0.42);
  const bridgeAlong = sx * cosS + sz * sinS;
  const bridgeAcross = -sx * sinS + sz * cosS;
  const sundialZone = 1.0 - smoothstep(48, 84, Math.hypot(sx, sz));
  if (sundialZone > 0.0001) {
    // Central sweeping pass underneath the floating astrolabe & tall arches
    const passTrough = (1.0 - smoothstep(12, 34, Math.abs(bridgeAlong))) * (1.0 - smoothstep(22, 54, Math.abs(bridgeAcross)));
    // Raised sandstone bluffs anchoring both ends of the aqueduct
    const leftBluff = Math.exp(-Math.pow((bridgeAlong + 42) / 18, 2) - Math.pow(bridgeAcross / 24, 2)) * 11.0;
    const rightBluff = Math.exp(-Math.pow((bridgeAlong - 42) / 18, 2) - Math.pow(bridgeAcross / 24, 2)) * 12.0;
    h = mix(h, 2.2, passTrough * 0.88) + (leftBluff + rightBluff) * sundialZone;
  }

  // Level the inner foundations without changing the surrounding canyon walls.
  h = mix(2.0, h, smoothstep(6, 14, Math.hypot(lx,lz)));
  h = mix(2.2, h, smoothstep(7, 18, Math.hypot(sx,sz)));

  // 5) Cloud-Gate Terraced Plateau (-105, 85): high terraced mesa + soaring launch ramp
  const cx = x - LANDMARKS.cloudGate.x;
  const cz = z - LANDMARKS.cloudGate.z;
  const rCloud = Math.hypot(cx, cz);
  const mesaBlend = 1.0 - smoothstep(18, 48, rCloud);
  if (mesaBlend > 0.0001) {
    // Stepped double terrace rising to y=17.5
    const step1 = 10.5;
    const step2 = 17.5;
    const mesaH = mix(step2, step1, smoothstep(15, 21, rCloud));
    h = mix(h, mesaH, mesaBlend);
  }
  // Smooth curved launch sand ramp leading from (-55, 45) up to (-94, 76)
  const rampDist = distToSegment(x, z, -55, 45, -94, 76);
  const rampMask = 1.0 - smoothstep(9, 22, rampDist);
  if (rampMask > 0.0001) {
    const tRamp = Math.max(0, Math.min(1, ((x - -55) * (-39) + (z - 45) * 31) / (39 * 39 + 31 * 31)));
    const rampH = mix(4.2, 16.8, smoothstep(0.0, 1.0, tRamp));
    h = Math.max(h, mix(h, rampH, rampMask * 0.92));
  }

  // 6) Gentle flat pedestals for the 4 outer wind-chime towers (cloud-altar already on mesa)
  for (let i = 0; i < 4; i++) {
    const t = TOWER_SPECS[i];
    const rt = Math.hypot(x - t.x, z - t.z);
    if (rt < 26) {
      const targetH = i === 0 ? 7.6 : (i === 1 ? 10.2 : (i === 2 ? 12.8 : 9.4));
      const b = 1.0 - smoothstep(7.5, 25, rt);
      h = mix(h, targetH, b);
    }
  }

  // 7) Spawn overlook vista (18, 126): broad sunlit crest looking over Morning Belvedere & Central Sanctuary
  const rSpawn = Math.hypot(x - 18, z - 126);
  if (rSpawn < 32) {
    const sb = 1.0 - smoothstep(9, 32, rSpawn);
    h = mix(h, 11.2, sb * 0.72);
  }

  // 8) Outer soaring crescent dune rim encircling the world (no harsh edges or map cliffs!)
  const rWorld = Math.hypot(x, z);
  if (rWorld > 250) {
    const rimT = smoothstep(250, 365, rWorld);
    const rimAngle = Math.atan2(z, x);
    const rimPeaks = 1.0 + 0.35 * Math.sin(rimAngle * 5 + 0.6) + 0.22 * Math.cos(rimAngle * 9 - 1.1);
    h += rimT * rimT * 44.0 * rimPeaks;
  }

  return h;
}

/**
 * Computes unit surface normal via central finite differences.
 */
export function getTerrainNormal(x, z, target = new THREE.Vector3()) {
  const eps = 0.35;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

/**
 * Returns oasis mask [0..1], pilgrim trail mask [0..1], height, and nearest biome zone.
 */
export function getBiomeInfo(x, z) {
  const h = getTerrainHeight(x, z);

  // Oasis greenery / damp shoreline mask
  const ox = x - LANDMARKS.oasis.x;
  const oz = z - LANDMARKS.oasis.z;
  const oAngle = Math.atan2(oz, ox);
  const oWarp = 1.0 + 0.11 * Math.sin(oAngle * 3 + 0.8) + 0.06 * Math.cos(oAngle * 5 - 0.4);
  const rOasis = Math.hypot(ox * 0.94, oz * 1.08) / oWarp;
  const oasis = (1.0 - smoothstep(25, 48, rOasis)) * smoothstep(-1.8, 0.5, h);

  // Pilgrim pale sand trail mask
  let trail = 0;
  for (let i = 0; i < TRAIL_SEGMENTS.length; i++) {
    const s = TRAIL_SEGMENTS[i];
    const d = distToSegment(x, z, s[0], s[1], s[2], s[3]);
    if (d < s[4] * 1.9) {
      const m = 1.0 - smoothstep(s[4] * 0.45, s[4] * 1.75, d);
      if (m > trail) trail = m;
    }
  }
  // Fade trail smoothly at lake water
  trail *= smoothstep(0.5, 2.0, h);

  let zone = 'dunes';
  if (Math.hypot(x, z) < 38) zone = 'sanctuary';
  else if (rOasis < 45) zone = 'oasis';
  else if (Math.hypot(x - LANDMARKS.leviathan.x, z - LANDMARKS.leviathan.z) < 62) zone = 'leviathan';
  else if (Math.hypot(x - LANDMARKS.sundial.x, z - LANDMARKS.sundial.z) < 58) zone = 'sundial';
  else if (Math.hypot(x - LANDMARKS.cloudGate.x, z - LANDMARKS.cloudGate.z) < 48) zone = 'cloudGate';

  return { height: h, oasis, trail, zone };
}

/**
 * Builds the sculpted dune sea PlaneGeometry with analytical normals,
 * baked `aOasis` and `aTrail` vertex attributes, and the Moebius dune shader.
 */
export function createTerrainMesh(sharedUniforms, textures) {
  const geom = new THREE.PlaneGeometry(TERRAIN_EXTENT, TERRAIN_EXTENT, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.attributes.position;
  const count = posAttr.count;
  const oasisArr = new Float32Array(count);
  const trailArr = new Float32Array(count);
  const normArr = new Float32Array(count * 3);
  const tmpN = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const info = getBiomeInfo(x, z);
    posAttr.setY(i, info.height);
    oasisArr[i] = info.oasis;
    trailArr[i] = info.trail;

    getTerrainNormal(x, z, tmpN);
    normArr[i * 3] = tmpN.x;
    normArr[i * 3 + 1] = tmpN.y;
    normArr[i * 3 + 2] = tmpN.z;
  }

  geom.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  geom.setAttribute('aOasis', new THREE.BufferAttribute(oasisArr, 1));
  geom.setAttribute('aTrail', new THREE.BufferAttribute(trailArr, 1));
  geom.computeBoundingSphere();

  const material = createDuneMaterial(sharedUniforms, textures);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = 'DuneSeaTerrain';
  mesh.userData.surfaceId = 0.08;
  mesh.castShadow = false; // dunes RECEIVE real cast shadows; they never self-cast grazing shadow-map bars
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  return { mesh, waterLevel: OASIS_WATER_LEVEL };
}

/**
 * Sculpted Wind-Rippled Moebius Sand Dune Terrain Material.
 * Combines directional wind ripples, sharp cel-banded sunlit vs lavender-shaded slopes,
 * damp turquoise shoreline ring around the Emerald Oasis, and subtle ancient trail tinting.
 */
export function createDuneMaterial(shared, textures = {}) {
  const loader = new THREE.TextureLoader();
  const uniforms = { ...shared, uWaterLevel: { value: OASIS_WATER_LEVEL } };
  const owned = [];
  for (const biome of ['sand', 'meadow', 'sandstone']) {
    for (const kind of ['normal', 'roughness', 'albedo']) {
      if (biome === 'sand' && kind === 'albedo') continue;
      const name = biome + kind[0].toUpperCase() + kind.slice(1);
      let tex = textures[name];
      if (!tex) {
        tex = loader.load(new URL(`../assets/textures/tex_${biome}_${kind}.png`, import.meta.url).href);
        owned.push(tex);
      }
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = kind === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      uniforms['u'+name[0].toUpperCase()+name.slice(1)] = { value: tex };
    }
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aOasis;
      attribute float aTrail;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vOasis;
      varying float vTrail;

      void main() {
        vOasis = aOasis;
        vTrail = aTrail;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uWaterLevel;
      uniform vec3 uSunColor;
      uniform vec2 uWindDir;
      uniform vec4 uTrailPoints[32];
      uniform sampler2D uSandNormal, uSandRoughness;
      uniform sampler2D uMeadowAlbedo, uMeadowNormal, uMeadowRoughness;
      uniform sampler2D uSandstoneAlbedo, uSandstoneNormal, uSandstoneRoughness;
      uniform vec3 uSunDir;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSandLight;
      uniform vec3 uSandMid;
      uniform vec3 uSandShadow;
      uniform vec3 uSandRim;
      uniform vec3 uStoneLight;
      uniform vec3 uFoliageLight;
      uniform vec3 uFoliageShadow;
      uniform vec3 uHatchColor;
      uniform float uHatchStrength;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vOasis;
      varying float vTrail;

      ${NOISE_GLSL}
      ${SHADOW_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Procedural wind-carved micro-ripples oriented across the dunes
        vec2 p = vWorldPos.xz;
        float dist = length(cameraPosition-vWorldPos);
        vec2 wind = normalize(uWindDir+vec2(1e-6,0));
        vec2 across = vec2(-wind.y,wind.x);
        vec2 aligned = vec2(dot(p,wind),dot(p,across));
        float drift = vnoise2(p*0.15);
        vec2 fine = aligned*0.28+drift*0.19;
        vec2 broad = aligned*0.075+vnoise2(p*0.046)*0.46;
        float blend = mix(0.18+0.37*drift,1.0,smoothstep(12.0,60.0,dist));
        vec2 sand = mix(texture2D(uSandNormal,fine).xy,texture2D(uSandNormal,broad).xy,blend)*2.0-1.0;
        float wave = aligned.x*9.2+drift*5.0+vnoise2(p*0.52)*0.75;
        float ripple = sin(wave)*(1.0-smoothstep(0.9,3.1,fwidth(wave)));
        sand = wind*(sand.x*0.74+0.073*ripple)+across*sand.y*0.72;
        float rough = mix(texture2D(uSandRoughness,fine).r,texture2D(uSandRoughness,broad).r,blend);
        float lee = smoothstep(0.14,0.53,dot(N.xz,wind));
        float rock = 1.0-smoothstep(0.67,0.91,N.y+0.045*(drift-0.5));
        // Lee slopes are loose sand even near the angle of repose. Retain cliff
        // outcrops on steeper walls and preserve the original oasis transition.
        rock *= 1.0-lee*smoothstep(0.62,0.75,N.y)*smoothstep(50.,68.,distance(p,vec2(85.,70.)));
        float basin = distance(p, vec2(${LANDMARKS.oasis.x.toFixed(1)}, ${LANDMARKS.oasis.z.toFixed(1)}));
        float fringe = 9.0*(vnoise2(p*0.08)-0.5)+4.0*(drift-0.5)+2.0*(vnoise2(p*0.34)-0.5);
        float meadow = smoothstep(22.0,26.0,basin)*(1.0-smoothstep(50.0,65.0,basin+fringe))*(1.0-rock);
        float wet = smoothstep(0.05,0.45,vOasis)*(1.0-smoothstep(0.05,0.95,vWorldPos.y-uWaterLevel));
        vec2 soilUV = p/4.6;
        vec2 cliffUV = vec2(p.x*0.73+p.y*0.68,vWorldPos.y+p.y*0.26)/5.2;
        vec2 soil = texture2D(uMeadowNormal,soilUV).xy*2.0-1.0;
        vec2 stone = texture2D(uSandstoneNormal,cliffUV).xy*2.0-1.0;
        rough = mix(rough,texture2D(uMeadowRoughness,soilUV).r,meadow);
        rough = mix(rough,texture2D(uSandstoneRoughness,cliffUV).r,rock);
        rough = mix(rough,0.16,wet);
        float groove = 0.0;
        vec2 slope = vec2(0.0);
        if (dist < 85.0) {
          for (int i=0; i<32; ++i) {
            vec4 stamp = uTrailPoints[i];
            if (stamp.z <= 0.0) continue;
            vec2 d = (p-stamp.xy)/max(stamp.w,0.01);
            float q = dot(d,d);
            float cut = stamp.z*(1.0-smoothstep(0.0,1.0,q));
            if (cut > groove) {
              groove = cut;
              slope = -d*cut*0.22;
            }
          }
        }
        groove *= (1.0-rock)*(1.0-smoothstep(58.0,85.0,dist));
        vec2 relief = mix(sand*1.48*(1.0-0.87*lee),soil*0.66,meadow)+slope*groove;
        vec3 bump = mix(vec3(relief.x,0,relief.y),vec3(stone.x*0.73,stone.y,stone.x*0.68),rock);
        vec3 rippleN = normalize(N+(bump-N*dot(bump,N))*(1.0-smoothstep(40.0,145.0,dist)));
        float ndl = dot(rippleN,L);
        float sunVis = sampleCastShadow(vWorldPos, N, L);
        float castDark = 1.0 - sunVis;
        float ndlS = mix(dot(N,L),ndl,0.72) - castDark * 1.15;

        // Crisp 3-band Moebius desert lighting (iconic Sable sunlit crest -> pastel mid -> cool shadow)
        float bandShadow = smoothstep(0.10, 0.19, ndlS);
        float bandLight = smoothstep(0.38, 0.64, ndlS);

        // Gouache pigment wash across large dune expanses
        float wash = (vnoise2(p * 0.018) - 0.5) * 0.10;
        vec3 col = mix(uSandShadow, uSandMid, bandShadow);
        col = mix(col, uSandLight, bandLight);
        col = mix(col, uSandShadow, lee*0.85);
        col *= (1.0 + wash);

        // Subtle stylized pen-stroke contour lines tracing ripple troughs
        col = mix(col,mix(uStoneLight,uSandLight,0.45),vTrail*0.32);
        vec3 earth = texture2D(uMeadowAlbedo,soilUV).rgb;
        vec3 stoneColor = texture2D(uSandstoneAlbedo,cliffUV).rgb;
        float light = bandShadow*0.62+bandLight*0.38;
        col = mix(col,mix(earth,mix(uFoliageShadow,uFoliageLight,light),0.32)*(0.56+0.53*light),meadow);
        col = mix(col,stoneColor*mix(uSandShadow,uStoneLight,light)*1.22,rock);
        col = mix(col,uSandMid*0.74,wet*0.52*light);
        col *= (1.0+0.42*(ndl-dot(N,L))*sunVis)*(1.0-0.33*wet)*(1.0-groove*0.31);
        float fresnel = pow(1.0-clamp(dot(rippleN,V),0.0,1.0),3.2);
        col = mix(col,uSandRim,fresnel*bandLight*0.25*sunVis);
        col += wet*uSkyMid*(0.08+0.52*fresnel);
        float nh = clamp(dot(rippleN,normalize(L+V)),0.0,1.0);
        float sparkle = (1.0-smoothstep(0.42,0.76,rough))*pow(nh,48.0)*(1.0-meadow-rock)*(1.0-wet);
        col += uSunColor*sunVis*max(ndl,0.0)*(sparkle*1.35+pow(nh,mix(360.0,8.0,rough))*(0.06+wet*1.5));
        // Positive divergence of the surface normal isolates convex spines.
        vec2 dx = dFdx(p), dy = dFdy(p);
        vec2 nx = dFdx(N.xz), ny = dFdy(N.xz);
        float det = dx.x*dy.y-dx.y*dy.x;
        float curvature = (dot(nx,vec2(dy.y,-dy.x))+dot(ny,vec2(-dx.y,dx.x)))
                        * det / max(det*det,1e-14);
        float dry = (1.0-meadow)*(1.0-rock)*(1.0-wet)*(1.0-groove);
        float spine = smoothstep(0.08,0.32,curvature)*(1.0-smoothstep(0.15,0.43,length(N.xz)));
        col += uSandRim*spine*dry*sunVis*(0.11+0.40*fresnel);
        float quartz = hash21(floor(p*74.0));
        float flash = smoothstep(0.972,1.0,quartz)*pow(nh,12.0);
        col += uSunColor*dry*(1.0-lee)*sunVis*max(ndl,0.0)*flash*2.2*(1.0-smoothstep(5.0,38.0,dist));
        float hatchFade = smoothstep(135.0, 26.0, dist);
        float slopeHatch = moebiusWorldHatch(vWorldPos * 0.65, N, bandShadow * 0.6 + bandLight * 0.4);
        col = mix(col, uHatchColor, slopeHatch * uHatchStrength * 0.36 * hatchFade * (1.0 - bandShadow * 0.85));
        float castHatch = moebiusWorldHatch(vWorldPos * 1.25 + vec3(1.3, 0.0, 4.7), N, 0.14);
        col = mix(col, uHatchColor, castHatch * castDark * uHatchStrength * 0.50 * hatchFade * (1.0 - vOasis * 0.55));

        // Resonance chime ring sweeping across the dunes!
        col = applyResonancePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);

        // Atmospheric aerial perspective
        col = applyMoebiusFog(col, vWorldPos, cameraPosition, uSunDir, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  material.addEventListener('dispose', () => owned.forEach(tex => tex.dispose()));
  return material;
}

// Find local maxima along the wind, then follow each spine across the wind.
export function createDuneSandStreamers(scene, shared, excludeFromOutlines = []) {
  const group = new THREE.Group();
  group.name = 'CrestSandVeils';
  const height = (a,b) => getTerrainHeight(WX*a-WZ*b, WZ*a+WX*b);
  const candidates = [];
  for (let b=-246; b<=246; b+=18) {
    let left = height(-264,b), mid = height(-261,b);
    for (let a=-261; a<=261; a+=3) {
      const right = height(a+3,b);
      if (mid > 6 && mid > left && mid >= right && Math.hypot(a,b)<266) {
        const x = WX*a-WZ*b, z = WZ*a+WX*b;
        const near = Math.hypot(x-85,z-70);
        const drop = mid-height(a+6,b);
        if (near>84 && drop>2 && mid-height(a-6,b)>0.6 && getBiomeInfo(x,z).zone==='dunes') {
          candidates.push({a,b,score:drop+mid*0.18-near*0.017});
        }
      }
      left = mid;
      mid = right;
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  const selected = [];
  const time = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uVeilTime: time },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vPos;
      void main(){
        vUv=uv;
        vPos=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      ${NOISE_GLSL}
      varying vec2 vUv;
      varying vec3 vPos;
      uniform vec3 uSandRim,uSunGlow,uFogColor;
      uniform float uVeilTime;
      void main(){
        vec2 q=vec2(dot(vPos.xz,vec2(-0.57,0.82))*0.48,vUv.y*3.8-uVeilTime*1.7);
        float wisps=0.56*vnoise2(q)+0.29*vnoise2(q*2.13)+0.15*vnoise2(q*4.32);
        vec2 fade=smoothstep(vec2(0.),vec2(0.3,0.16),vUv)*(1.-smoothstep(vec2(0.7,0.25),vec2(1.),vUv));
        float fog=smoothstep(35.,180.,distance(cameraPosition,vPos));
        vec3 dust=mix(mix(uSandRim,uSunGlow,0.38),uFogColor,fog);
        gl_FragColor=vec4(dust,fade.x*fade.y*smoothstep(0.32,0.78,wisps)*0.66*(1.-fog));
      }`,
  });
  for (const c of candidates) {
    if (selected.some(s=>Math.hypot(s.a-c.a,s.b-c.b)<38)) continue;
    selected.push(c);
    const geom = new THREE.PlaneGeometry(1,1,24,8);
    const { position, uv } = geom.attributes;
    let crest = c.a;
    for (let i=0; i<=24; ++i) {
      const b = c.b+i-12;
      let best = -Infinity;
      const start = crest-(i===0 ? 13 : 2);
      for (let k=0; k<=(i===0 ? 104 : 16); ++k) {
        const a = start+k*0.25;
        const h = height(a,b);
        if (h>best) { crest=a; best=h; }
      }
      for (let j=0; j<=8; ++j) {
        const idx = j*25+i, t = uv.getY(idx);
        const a = crest-0.38+1.75*t*t;
        const y = height(a,b)+0.15+1.25*Math.sin(t*2.15);
        position.setXYZ(idx, WX*a-WZ*b, y, WZ*a+WX*b);
      }
    }
    group.add(new THREE.Mesh(geom,material));
    if (selected.length===32) break;
  }
  scene.add(group);
  excludeFromOutlines.push(group);
  return {
    group,
    update(dt,elapsed) { time.value = elapsed ?? time.value+dt; },
    dispose() {
      group.removeFromParent();
      const index = excludeFromOutlines.indexOf(group);
      if (index>=0) excludeFromOutlines.splice(index,1);
      group.children.forEach(mesh=>mesh.geometry.dispose());
      material.dispose();
    },
  };
}
