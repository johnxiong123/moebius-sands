import * as THREE from 'three';

/**
 * Shared global uniforms updated every frame so every Moebius shader stays
 * seamlessly synchronized across lighting, time-of-day transitions, wind,
 * and resonance chime ripples.
 */
export function createSharedUniforms(palette) {
  return {
    uTime: { value: 0 },
    uSunDir: { value: palette.sunDir.clone() },
    uSkyZenith: { value: palette.skyZenith.clone() },
    uSkyMid: { value: palette.skyMid.clone() },
    uSkyHorizon: { value: palette.skyHorizon.clone() },
    uSkyGround: { value: palette.skyGround.clone() },
    uSunColor: { value: palette.sunColor.clone() },
    uSunGlow: { value: palette.sunGlow.clone() },
    uMoonColor: { value: palette.moonColor.clone() },
    uMoonRingColor: { value: palette.moonRingColor.clone() },
    uStarOpacity: { value: palette.starOpacity },

    uSandLight: { value: palette.sandLight.clone() },
    uSandMid: { value: palette.sandMid.clone() },
    uSandShadow: { value: palette.sandShadow.clone() },
    uSandRim: { value: palette.sandRim.clone() },

    uStoneLight: { value: palette.stoneLight.clone() },
    uStoneShadow: { value: palette.stoneShadow.clone() },
    uTerracottaLight: { value: palette.terracottaLight.clone() },
    uTerracottaShadow: { value: palette.terracottaShadow.clone() },
    uBrassColor: { value: palette.brassColor.clone() },
    uTealAccent: { value: palette.tealAccent.clone() },
    uOasisShallow: { value: palette.oasisShallow.clone() },
    uOasisDeep: { value: palette.oasisDeep.clone() },
    uFoliageLight: { value: palette.foliageLight.clone() },
    uFoliageShadow: { value: palette.foliageShadow.clone() },
    uCloudLight: { value: palette.cloudLight.clone() },
    uCloudShadow: { value: palette.cloudShadow.clone() },

    uInkColor: { value: palette.inkColor.clone() },
    uHatchColor: { value: palette.hatchColor.clone() },
    uHatchStrength: { value: palette.hatchStrength },
    uPaperTint: { value: palette.paperTint.clone() },
    uFogColor: { value: palette.fogColor.clone() },
    uFogDensity: { value: palette.fogDensity },
    uGlowColor: { value: palette.glowColor.clone() },
    uLanternGlow: { value: palette.lanternGlow.clone() },

    uPulseOrigin: { value: new THREE.Vector3(0, -100, 0) },
    uPulseRadius: { value: -10 },
    uPulseStrength: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
    uAuroraStrength: { value: 0 },

    // Real-time stylized shadow map (driven by main.js from the sun/moon DirectionalLight)
    uCsmEnabled: { value: 0 },
    uShadowMap0: { value: null },
    uShadowMap1: { value: null },
    uShadowMap2: { value: null },
    uShadowMatrix0: { value: new THREE.Matrix4() },
    uShadowMatrix1: { value: new THREE.Matrix4() },
    uShadowMatrix2: { value: new THREE.Matrix4() },
    uCsmSplits: { value: new THREE.Vector3(28, 86, 240) },
    uCsmTexelSizes: { value: new THREE.Vector3(1/2048, 1/1024, 1/1024) },
    uPlayerVel: { value: new THREE.Vector3() },
    uPlayerForward: { value: new THREE.Vector3(0, 0, -1) },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
    uWindStrengthGlobal: { value: 1 },
    uTrailPoints: { value: Array.from({ length: 32 }, () => new THREE.Vector4(0,-100,0,0)) },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowTexelSize: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
    uShadowEnabled: { value: 0 },
    uShadowStrength: { value: 1.0 },

    // Real-time planar mirror reflection for the Emerald Oasis lagoon
    tReflection: { value: null },
    uReflectionMatrix: { value: new THREE.Matrix4() },
    uHasReflection: { value: 0 },
  };
}

export function syncSharedUniforms(u, palette, elapsed) {
  u.uTime.value = elapsed;
  u.uSunDir.value.copy(palette.sunDir);
  u.uSkyZenith.value.copy(palette.skyZenith);
  u.uSkyMid.value.copy(palette.skyMid);
  u.uSkyHorizon.value.copy(palette.skyHorizon);
  u.uSkyGround.value.copy(palette.skyGround);
  u.uSunColor.value.copy(palette.sunColor);
  u.uSunGlow.value.copy(palette.sunGlow);
  u.uMoonColor.value.copy(palette.moonColor);
  u.uMoonRingColor.value.copy(palette.moonRingColor);
  u.uStarOpacity.value = palette.starOpacity;

  u.uSandLight.value.copy(palette.sandLight);
  u.uSandMid.value.copy(palette.sandMid);
  u.uSandShadow.value.copy(palette.sandShadow);
  u.uSandRim.value.copy(palette.sandRim);

  u.uStoneLight.value.copy(palette.stoneLight);
  u.uStoneShadow.value.copy(palette.stoneShadow);
  u.uTerracottaLight.value.copy(palette.terracottaLight);
  u.uTerracottaShadow.value.copy(palette.terracottaShadow);
  u.uBrassColor.value.copy(palette.brassColor);
  u.uTealAccent.value.copy(palette.tealAccent);
  u.uOasisShallow.value.copy(palette.oasisShallow);
  u.uOasisDeep.value.copy(palette.oasisDeep);
  u.uFoliageLight.value.copy(palette.foliageLight);
  u.uFoliageShadow.value.copy(palette.foliageShadow);
  u.uCloudLight.value.copy(palette.cloudLight);
  u.uCloudShadow.value.copy(palette.cloudShadow);

  u.uInkColor.value.copy(palette.inkColor);
  u.uHatchColor.value.copy(palette.hatchColor);
  u.uHatchStrength.value = palette.hatchStrength;
  u.uPaperTint.value.copy(palette.paperTint);
  u.uFogColor.value.copy(palette.fogColor);
  u.uFogDensity.value = palette.fogDensity;
  u.uGlowColor.value.copy(palette.glowColor);
  u.uLanternGlow.value.copy(palette.lanternGlow);
}

export function createCsmShadowRig(scene, renderer, options = {}) {
  const sizes = options.sizes ?? [2048, 1024, 1024];
  const extents = [26, 78, 220];
  renderer.shadowMap.enabled = true;
  const lights = extents.map((r, i) => {
    const light = new THREE.DirectionalLight(0xffffff, 0);
    light.castShadow = true;
    const sh = light.shadow;
    sh.mapSize.setScalar(sizes[i]);
    sh.bias = -0.0003;
    sh.normalBias = 0;
    Object.assign(sh.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: 4*r + 100 });
    sh.camera.updateProjectionMatrix();
    scene.add(light, light.target);
    return light;
  });
  const forward = new THREE.Vector3(), eye = new THREE.Vector3(), sun = new THREE.Vector3();
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  let bound;
  return {
    lights,
    update(camera, focusPoint, sunDir, shared) {
      bound = shared;
      camera.getWorldDirection(forward);
      camera.getWorldPosition(eye);
      sun.copy(sunDir).normalize();
      // Match the shadow camera's lookAt basis, including at solar noon.
      const vertical = Math.abs(sun.y) > 0.9999;
      right.set(0, vertical ? 0 : 1, vertical ? 1 : 0).cross(sun).normalize();
      up.crossVectors(sun, right);
      const splits = shared.uCsmSplits.value;
      lights.forEach((light, i) => {
        const sh = light.shadow;
        const center = light.target.position;
        const step = 2 * extents[i] / sizes[i];
        center.copy(i ? eye : focusPoint ?? eye).addScaledVector(forward,
          i ? (splits.getComponent(i-1) + splits.getComponent(i)) / 2 : 6);
        for (const axis of [right, up]) {
          const d = center.dot(axis);
          center.addScaledVector(axis, Math.round(d / step) * step - d);
        }
        sh.camera.up.copy(up);
        light.position.copy(center).addScaledVector(sun, sh.camera.far / 2);
        light.updateMatrixWorld();
        light.target.updateMatrixWorld();
        sh.updateMatrices(light);
        shared['uShadowMatrix'+i].value.copy(sh.matrix);
        shared['uShadowMap'+i].value = sh.map?.texture ?? null;
        shared.uCsmTexelSizes.value.setComponent(i, 1 / sizes[i]);
      });
      renderer.shadowMap.needsUpdate = true;
      shared.uCsmEnabled.value = Number(lights.every(l => l.shadow.map));
      if (shared.uCsmEnabled.value) {
        shared.uShadowEnabled.value = 1;
        shared.uShadowMap.value = shared.uShadowMap1.value;
        shared.uShadowMatrix.value.copy(shared.uShadowMatrix1.value);
        shared.uShadowTexelSize.value.setScalar(1 / sizes[1]);
      }
    },
    getStats() {
      return { enabled: !!bound?.uCsmEnabled.value, cascades: lights.map(({shadow}, i) => ({
        size: shadow.map?.width ?? 0, halfExtent: extents[i], metersPerTexel: 2*extents[i]/sizes[i],
      })) };
    },
    dispose() {
      if (bound) {
        bound.uCsmEnabled.value = 0;
        if (bound.uShadowMap.value === bound.uShadowMap1.value) {
          bound.uShadowEnabled.value = 0;
          bound.uShadowMap.value = null;
        }
      }
      lights.forEach((light, i) => {
        scene.remove(light, light.target);
        light.dispose();
        if (bound) bound['uShadowMap'+i].value = null;
      });
    },
  };
}

export const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0,0,0));
  float n100 = hash31(i + vec3(1,0,0));
  float n010 = hash31(i + vec3(0,1,0));
  float n110 = hash31(i + vec3(1,1,0));
  float n001 = hash31(i + vec3(0,0,1));
  float n101 = hash31(i + vec3(1,0,1));
  float n011 = hash31(i + vec3(0,1,1));
  float n111 = hash31(i + vec3(1,1,1));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

// World-anchored Moebius pen hatching (zero screen-swimming!)
float moebiusWorldHatch(vec3 wp, vec3 wn, float shade) {
  vec3 an = abs(wn);
  vec2 uv = an.y > 0.65 ? wp.xz : (an.x > an.z ? wp.zy : wp.xy);
  float wobble = (vnoise2(uv * 0.45) - 0.5) * 0.35;
  // Primary diagonal pen strokes
  float p1 = (uv.x * 0.82 + uv.y * 0.57) * 5.2 + wobble;
  float line1 = smoothstep(0.68, 0.90, abs(fract(p1) * 2.0 - 1.0));
  // Secondary cross-hatch in deeper shadow
  float p2 = (uv.x * -0.57 + uv.y * 0.82) * 5.2 - wobble;
  float line2 = smoothstep(0.72, 0.92, abs(fract(p2) * 2.0 - 1.0));
  // Subtle Moebius stipple dots along shadow terminator
  vec2 cell = floor(uv * 3.8);
  vec2 f = fract(uv * 3.8) - 0.5;
  float dotMask = smoothstep(0.24, 0.12, length(f)) * step(0.42, hash21(cell));

  // Ultra-restrained ink: strokes only whisper in deep shadow & cast shadow corners, never sunlit planes
  float h1 = line1 * smoothstep(0.34, 0.12, shade) * 0.55;
  float h2 = line2 * smoothstep(0.20, 0.04, shade) * 0.40;
  float stipple = dotMask * smoothstep(0.22, 0.08, shade) * smoothstep(0.0, 0.06, shade) * 0.20;
  return clamp(max(max(h1, h2), stipple), 0.0, 1.0);
}

vec3 applyMoebiusFog(vec3 color, vec3 worldPos, vec3 camPos, vec3 sun, vec3 skyHorizon, vec3 skyMid, vec3 fogColor, float fogDensity) {
  vec3 toFrag = worldPos - camPos;
  float dist = length(toFrag);
  vec3 dir = toFrag / max(dist, 0.001);
  // Aerial perspective: warm horizon haze blending smoothly with altitude
  float fogAmt = 1.0 - exp(-pow(dist * fogDensity, 1.42));
  fogAmt = clamp(fogAmt, 0.0, 0.90);
  float elev = clamp(dir.y * 2.4 + 0.15, 0.0, 1.0);
  float forward = max(dot(dir, normalize(sun)), 0.0);
  float mie = 0.64 * pow(forward, 5.0) + 0.36 * pow(forward, 32.0);
  vec3 cool = mix(fogColor * vec3(0.86,0.88,1.08), skyMid, 0.42 + elev*0.34);
  vec3 aerial = mix(cool, skyHorizon * vec3(1.12,1.02,0.94), 0.18 + mie*0.82);
  float mist = (1.0-smoothstep(0.0,4.5,worldPos.y)) * smoothstep(16.0,105.0,dist)
             * (1.0-smoothstep(35.0,75.0,length(worldPos.xz-vec2(85,70))));
  color = mix(color, skyHorizon, 0.16*mist);
  return mix(color, aerial, fogAmt);
}

vec3 applyResonancePulse(vec3 color, vec3 worldPos, vec3 origin, float radius, float strength, vec3 glowColor) {
  if (strength <= 0.001) return color;
  float d = distance(worldPos.xz, origin.xz);
  float ring = exp(-pow((d - radius) * 0.42, 2.0));
  float innerGlow = exp(-pow((d - radius + 2.2) * 0.22, 2.0)) * 0.35;
  float wave = (ring + innerGlow) * strength;
  return mix(color, glowColor * 1.35, clamp(wave * 0.75, 0.0, 0.85));
}
`;

/**
 * Stylized 12-tap Poisson-disk PCF shadow sampling for Three.js RGBA-packed directional
 * shadow maps. World-space normal-offset bias + slope-scaled depth bias + grazing-angle
 * gating guarantee spotless sunlit stone and dunes; the rotated disk PCF + soft band
 * transition turn cast shadows into silky Moebius watercolor/gouache washes.
 */
export const SHADOW_GLSL = /* glsl */ `
uniform float uCsmEnabled;
uniform sampler2D uShadowMap0, uShadowMap1, uShadowMap2;
uniform mat4 uShadowMatrix0, uShadowMatrix1, uShadowMatrix2;
uniform vec3 uCsmSplits, uCsmTexelSizes;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowTexelSize;
uniform float uShadowEnabled;
uniform float uShadowStrength;

// Three.js r172 packDepthToRGBA stores the 24-bit depth with the MOST significant byte in R,
// then G, then B (alpha carries only sub-LSB dust). Verified against packing.glsl in vendor/:
//   UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a )
const float SH_UNPACK_DOWNSCALE = 255.0 / 256.0;
const vec4 SH_UNPACK_FACTORS = vec4(
  SH_UNPACK_DOWNSCALE,
  SH_UNPACK_DOWNSCALE / 256.0,
  SH_UNPACK_DOWNSCALE / 65536.0,
  1.0 / 16777216.0
);

float unpackRGBAToDepth(vec4 v) {
  return dot(v, SH_UNPACK_FACTORS);
}

// Single Poisson-disk PCF tap: smooth depth compare for a soft, painterly penumbra
float shPcfTap(sampler2D tex, vec2 pixel, vec2 uv, vec2 diskOffset, float ref, float soft) {
  vec2 snapped = (floor((uv + diskOffset) / pixel) + 0.5) * pixel;
  return smoothstep(ref-soft, ref+soft, unpackRGBAToDepth(texture2D(tex, snapped)));
}
float shadowLayer(sampler2D tex, mat4 matrix, vec2 pixel, float extent, vec3 pos, vec3 N, float ndl, out float edge) {
  float slope = sqrt(max(0.0, 1.0-ndl*ndl));
  float pitch = extent * 2.0 * pixel.x;
  bool legacy = extent == 0.0;
  float offset = legacy ? 0.36+0.72*(1.0-ndl) : pitch*(0.28+1.65*slope);
  vec4 sc = matrix * vec4(pos+N*offset, 1.0);
  sc.xyz /= sc.w;
  vec2 margin = min(sc.xy, 1.0-sc.xy);
  edge = smoothstep(0.004,0.055,min(margin.x,margin.y))*step(0.0,sc.z)*step(sc.z,1.0);
  if (edge == 0.0) return 1.0;
  float unit = pitch/(4.0*extent+99.9);
  float ref = sc.z - (legacy ? 0.002+0.0048*(1.0-ndl) : unit*0.38);
  float soft = legacy ? 0.0011 : unit*0.22;
  float ca = 0.7648422; // cos(0.7)
  float sa = 0.6442177; // sin(0.7)
  mat2 rot = mat2(ca, -sa, sa, ca);
  vec2 rad = pixel * (legacy ? 2.1 : 1.38);

  float lit = 0.0;
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.326, -0.406) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.840, -0.074) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.696,  0.457) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.203,  0.621) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.962, -0.195) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.473, -0.480) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.519,  0.767) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.185, -0.893) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.507,  0.064) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2( 0.896,  0.412) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.322, -0.933) * rad, ref, soft);
  lit += shPcfTap(tex, pixel, sc.xy, rot * vec2(-0.792, -0.598) * rad, ref, soft);
  lit /= 12.0;

  // Soften the shadow band into a smooth gouache wash transition
  lit = smoothstep(0.18, 0.82, lit);

  return lit;
}

float sampleCastShadow(vec3 worldPos, vec3 N, vec3 L) {
  float ndl = clamp(dot(N,L),0.0,1.0);
  if (ndl <= 0.05) return 1.0;
  float edge, vis = 1.0;
  if (uCsmEnabled > 0.5) {
    float dist = -(viewMatrix * vec4(worldPos,1.0)).z;
    vec3 fade = smoothstep(uCsmSplits*0.85,uCsmSplits,vec3(dist));
    float remaining = 1.0;
    if (fade.x < 1.0) {
      float a = shadowLayer(uShadowMap0,uShadowMatrix0,vec2(uCsmTexelSizes.x),26.0,worldPos,N,ndl,edge);
      remaining = 1.0-edge*(1.0-fade.x);
      vis -= (1.0-remaining)*(1.0-a);
    }
    if (remaining > 0.0 && fade.y < 1.0) {
      float b = shadowLayer(uShadowMap1,uShadowMatrix1,vec2(uCsmTexelSizes.y),78.0,worldPos,N,ndl,edge);
      float weight = remaining*edge*(1.0-fade.y);
      vis -= weight*(1.0-b);
      remaining -= weight;
    }
    if (remaining > 0.0 && fade.z < 1.0) {
      float c = shadowLayer(uShadowMap2,uShadowMatrix2,vec2(uCsmTexelSizes.z),220.0,worldPos,N,ndl,edge);
      vis -= remaining*edge*(1.0-fade.z)*(1.0-c);
    }
  } else if (uShadowEnabled > 0.5) {
    float a = shadowLayer(uShadowMap,uShadowMatrix,uShadowTexelSize,0.0,worldPos,N,ndl,edge);
    vis = mix(1.0,a,edge);
  }
  return mix(1.0,vis,smoothstep(0.05,0.18,ndl)*clamp(uShadowStrength,0.0,1.0));
}
`;

/**
 * Palette-synced Moebius Cel + Hand-Drawn Hatching + Gouache Wash Material.
 * Supports palette-key references so switching Morning/Noon/Dusk/Night updates
 * EVERY landmark, prop, vehicle, and character smoothly in real-time!
 */
let _whiteTexture = null;
function getWhiteTexture() {
  if (!_whiteTexture) {
    const data = new Uint8Array([255, 255, 255, 255]);
    _whiteTexture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    _whiteTexture.colorSpace = THREE.NoColorSpace;
    _whiteTexture.needsUpdate = true;
  }
  return _whiteTexture;
}

// Both passes evaluate the same world-space field, independent of UV seams.
const CANOPY_GLSL = /* glsl */ `
  uniform float uWindMode;
  vec3 canopyOffset(vec3 wp) {
    #ifdef USE_INSTANCING
      vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
    #else
      vec3 root = modelMatrix[3].xyz;
    #endif
    vec3 local = wp-root;
    float crown = smoothstep(0.22,2.6,length(local.xz)+0.14*max(local.y,0.0));
    float gust = sin(dot(wp.xz,uWindDir)*0.11-uTime*1.45);
    float flutter = sin(uTime*5.2+dot(wp,vec3(2.3,1.7,2.9)));
    float amplitude = min(0.14,uWindStrength*uWindStrengthGlobal)*crown;
    vec2 lean = normalize(uWindDir+vec2(1e-6))*(0.74*gust+0.19*flutter*crown);
    return amplitude*vec3(lean.x,0.30*flutter*crown,lean.y);
  }
`;

export function createMoebiusMaterial(shared, {
  lightUniform = 'uStoneLight',
  shadowUniform = 'uStoneShadow',
  tint = null,
  shadowTint = null,
  rimStrength = 0.26,
  hatchMult = 1.0,
  emissive = 0.0,
  emissiveColor = null,
  windStrength = 0.0,
  windFreq = 2.4,
  windMode = 'reed',
  doubleSided = false,
  gouacheStrength = 0.08,
  alphaCutout = false,
  reliefStrength = 0.32,
  reliefScale = 0.85,
  map = null,
  mapStrength = 1.0,
  normalMap = null, normalScale = 1.0,
  roughnessMap = null, roughness = 0.82, metalness = 0,
  weathering = 0, subsurface = 0, wetShore = false,
  aoStrength = 0.45,
  vertexColors = false,
} = {}) {
  const tintColor = tint ? new THREE.Color(tint) : new THREE.Color('#ffffff');
  const shadowTintColor = shadowTint ? new THREE.Color(shadowTint) : new THREE.Color('#ffffff');
  const emColor = emissiveColor ? new THREE.Color(emissiveColor) : null;

  const uniforms = {
    ...shared,
    uMatLight: shared[lightUniform] || { value: new THREE.Color('#f2e6d4') },
    uMatShadow: shared[shadowUniform] || { value: new THREE.Color('#9b8698') },
    uTint: { value: tintColor },
    uShadowTint: { value: shadowTintColor },
    uRimStrength: { value: rimStrength },
    uHatchMult: { value: hatchMult },
    uEmissive: { value: emissive },
    uEmissiveColor: emColor ? { value: emColor } : shared.uGlowColor,
    uWindStrength: { value: windStrength },
    uWindFreq: { value: windFreq },
    uWindMode: { value: windMode === 'canopy' ? 1 : 0 },
    uGouache: { value: gouacheStrength },
    uReliefStrength: { value: reliefStrength },
    uReliefScale: { value: reliefScale },
    uMap: { value: map || getWhiteTexture() },
    uMapStrength: { value: map ? mapStrength : 0.0 },
    uNormalMap: { value: normalMap || getWhiteTexture() },
    uNormalScale: { value: normalMap ? normalScale : 0 },
    uRoughnessMap: { value: roughnessMap || getWhiteTexture() },
    uRoughness: { value: roughness },
    uMetalness: { value: metalness },
    uWeathering: { value: weathering },
    uSubsurface: { value: subsurface },
    uWetShore: { value: Number(wetShore) },
    uAoStrength: { value: aoStrength },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexColors: !!vertexColors,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWindFreq;
      uniform float uWindStrengthGlobal;
      uniform vec2 uWindDir;
      ${CANOPY_GLSL}
      uniform vec3 uPlayerPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vVertSeed;

      #include <skinning_pars_vertex>
      #include <color_pars_vertex>

      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vVertSeed = fract(sin(dot(instOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453);
        #else
          vVertSeed = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
        #endif

        #include <color_vertex>

        // SkinnedMesh skeletal skinning (Three.js auto-defines USE_SKINNING on SkinnedMesh)
        vec3 transformed = position;
        vec3 objectNormal = normal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>

        if (uWindStrength > 0.001 && uWindMode < 0.5) {
          float bend = clamp(uv.y, 0.0, 1.0);
          #ifdef USE_INSTANCING
            vec3 wp0 = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
            vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif
          float gust = sin(uTime * uWindFreq + dot(wp0.xz,uWindDir) * 0.18 + vVertSeed * 6.28);
          float gust2 = cos(uTime * uWindFreq * 0.63 + wp0.z * 0.19 - wp0.x * 0.08);
          transformed.x += (gust * 0.7 + gust2 * 0.3) * uWindStrength * uWindStrengthGlobal * bend * bend;
          transformed.z += (gust2 * 0.55) * uWindStrength * uWindStrengthGlobal * bend * bend;

          // Gentle grass/banner parting when hover-skiff glides past
          vec2 toPlayer = wp0.xz - uPlayerPos.xz;
          float pDist = length(toPlayer);
          float push = smoothstep(5.5, 0.6, pDist) * bend;
          if (pDist > 0.01 && push > 0.001) {
            vec2 pushDir = toPlayer / pDist;
            transformed.x += pushDir.x * push * 0.85;
            transformed.z += pushDir.y * push * 0.85;
            transformed.y -= push * 0.25;
          }
        }

        #include <skinning_vertex>

        #ifdef USE_INSTANCING
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          mat3 instNormalMat = mat3(modelMatrix) * mat3(instanceMatrix);
          vWorldNormal = normalize(transpose(inverse(instNormalMat)) * objectNormal);
        #else
          vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
          vWorldNormal = normalize(transpose(inverse(mat3(modelMatrix))) * objectNormal);
        #endif

        if (uWindMode > 0.5 && uWindStrength > 0.001) worldPos.xyz += canopyOffset(worldPos.xyz);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyMid;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uHatchColor;
      uniform float uHatchStrength;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;

      uniform vec3 uMatLight;
      uniform vec3 uMatShadow;
      uniform vec3 uTint;
      uniform vec3 uShadowTint;
      uniform float uRimStrength;
      uniform float uHatchMult;
      uniform float uEmissive;
      uniform vec3 uEmissiveColor;
      uniform float uGouache;
      uniform float uReliefStrength;
      uniform float uReliefScale;
      uniform sampler2D uMap;
      uniform float uMapStrength;
      uniform float uAoStrength;
      uniform sampler2D uNormalMap, uRoughnessMap;
      uniform float uNormalScale, uRoughness, uMetalness, uWeathering, uSubsurface, uWetShore;
      uniform vec3 uSunColor;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying float vVertSeed;

      #include <color_pars_fragment>

      ${NOISE_GLSL}
      ${SHADOW_GLSL}
      vec3 perturbNormal2Arb(vec3 n) {
        vec3 px = dFdx(vWorldPos), py = dFdy(vWorldPos);
        vec2 dx = dFdx(vUv), dy = dFdy(vUv);
        vec3 a = cross(py,n), b = cross(n,px);
        vec3 t = a*dx.x + b*dy.x, bit = a*dx.y + b*dy.y;
        float len2 = max(dot(t,t),dot(bit,bit));
        vec3 m = texture2D(uNormalMap,vUv).xyz*2.0-1.0;
        if (len2 < 1e-20 || abs(dx.x*dy.y-dx.y*dy.x) < 1e-12 || uNormalScale == 0.0) return n;
        return normalize(n*max(0.08,m.z)+(t*m.x+bit*m.y)*inversesqrt(len2)*uNormalScale*(gl_FrontFacing ? 1.0 : -1.0));
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float dist = length(cameraPosition - vWorldPos);

        // Close-up procedural micro-surface relief (stone pitting, fabric weave, carved grain)
        vec3 Nr = perturbNormal2Arb(N);
        float wet = uWetShore*(1.0-smoothstep(0.15,1.10,vWorldPos.y));
        float rough = mix(clamp(uRoughness*texture2D(uRoughnessMap,vUv).r,0.09,1.0),0.18,wet);
        float reliefClose = 1.0 - smoothstep(11.0, 44.0, dist);
        // Sunlit upward-facing stone tops (plaza decks, bridge abutments) keep warm flat gouache clean:
        // micro-relief and ink-sketch cracks live on vertical / leaning carved surfaces instead.
        float upFacing = smoothstep(0.45, 0.86, N.y);
        float reliefAmt = uReliefStrength * reliefClose * (1.0 - upFacing);
        if (reliefAmt > 0.001) {
          vec3 rp = vWorldPos * uReliefScale;
          float r0 = vnoise3(rp);
          vec3 grad = vec3(
            vnoise3(rp + vec3(0.32, 0.0, 0.0)) - r0,
            vnoise3(rp + vec3(0.0, 0.32, 0.0)) - r0,
            vnoise3(rp + vec3(0.0, 0.0, 0.32)) - r0
          );
          grad -= Nr * dot(grad, Nr);
          Nr = normalize(Nr - grad * (2.9 * reliefAmt));
        }

        // Soft painterly cel-shading with crisp Moebius stepped bands
        float ndl = dot(Nr, L);
        float hemi = Nr.y * 0.5 + 0.5;
        float shade = clamp(ndl * 0.65 + 0.35 + (hemi - 0.5) * 0.14, 0.0, 1.0);

        // Real cast shadow: pushes the surface down into the cool Moebius shadow band
        float sunVis = sampleCastShadow(vWorldPos, N, L);
        float castDark = 1.0 - sunVis;
        float shadeS = clamp(shade - castDark * 0.58, 0.0, 1.0);

        // Serene three-plane watercolor wash: warm sunlit plane -> gentle mid wash -> cool lavender shadow
        float band1 = smoothstep(0.28, 0.44, shadeS);
        float band2 = smoothstep(0.60, 0.82, shadeS);
        float cel = band1 * 0.60 + band2 * 0.40;

        // Subtle watercolor/gouache pigment variation across stone & fabric
        float pigment = (vnoise3(vWorldPos * 0.22) - 0.5) * uGouache + (vVertSeed - 0.5) * 0.035;

        vec3 litCol = uMatLight * uTint * (1.0 + pigment);
        vec3 shdCol = uMatShadow * uShadowTint * (1.0 - pigment * 0.5);
        vec3 midCol = mix(shdCol, litCol, 0.60);

        vec3 col = mix(shdCol, midCol, band1);
        col = mix(col, litCol, band2);

        // Hand-inked UV albedo texture, harmoniously palette-synced (palette still drives live Morning/Noon/Dusk/Night shifts).
        // Maps are bound with THREE.SRGBColorSpace, so Three.js r172 uploads them as SRGB8_ALPHA8 and texture2D()
        // ALREADY returns linear RGB (hardware decode). Do NOT apply pow(..., 0.4545) here: that would encode
        // linear -> sRGB a second time and wash out travertine, linen, bark and foliage midtones.
        if (uMapStrength > 0.001) {
          vec3 texCol = texture2D(uMap, vUv).rgb;
          col *= mix(vec3(1.0), texCol * 1.06, clamp(uMapStrength, 0.0, 1.0));
        }

        // Baked vertex-color AO (glTF COLOR_0, #ifdef USE_COLOR): smoothly tuck crevices into the cool palette shadow hue
        #if defined(USE_COLOR_ALPHA)
          float bakedAO = clamp(dot(vColor.rgb, vec3(0.299, 0.587, 0.114)) * vColor.a, 0.0, 1.0);
          vec3 creviceCol = mix(col * 0.55, shdCol, 0.65);
          col = mix(col, creviceCol, clamp((1.0 - bakedAO) * uAoStrength * 1.9, 0.0, 0.85));
        #elif defined(USE_COLOR)
          float bakedAO = clamp(dot(vColor.rgb, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
          vec3 creviceCol = mix(col * 0.55, shdCol, 0.65);
          col = mix(col, creviceCol, clamp((1.0 - bakedAO) * uAoStrength * 1.9, 0.0, 0.85));
        #endif

        // Warm sunlit rim highlight along silhouettes (classic Moebius backlit contour, whisper-soft)
        float pits = smoothstep(0.56,0.84,vnoise3(vWorldPos*18.0));
        col *= 1.0 - uWeathering*reliefClose*(0.23*pits+0.3*(1.0-dot(N,Nr)));
        col *= (1.0-wet*0.34)*(0.94+0.18*(ndl-dot(N,L))*sunVis);
        col += col*mix(vec3(1.0,0.62,0.38),uSkyMid,hemi)*0.12;
        vec3 H = normalize(V+L);
        float gloss = pow(clamp(dot(H,Nr),0.0,1.0),min(900.0,2.0/pow(rough,4.0)));
        float fresnel = pow(1.0-clamp(dot(Nr,V),0.0,1.0),2.8);
        vec3 spec = mix(vec3(0.04), col, uMetalness);
        col *= 1.0-0.32*uMetalness;
        col += spec * (0.16+fresnel)*mix(uSkyHorizon,uSkyMid,hemi);
        col += uSunColor * spec * gloss * sunVis * max(ndl,0.0) * (1.0+8.0*(1.0-rough));
        col += wet*uSkyMid*0.24*fresnel;
        col += uSubsurface*litCol*uSunColor*max(-ndl,0.0)*(0.15+0.68*pow(max(dot(-L,V),0.0),3.0));
        float sunRim = fresnel * smoothstep(-0.15, 0.65, ndl) * uRimStrength * mix(0.22, 1.0, sunVis);
        col += litCol * sunRim * 0.68;

        // Ultra-restrained pen hatching: ONLY deep shadows & cast shadows, never sunlit surfaces
        float hatchFade = smoothstep(140.0, 28.0, dist);
        float baseHatch = moebiusWorldHatch(vWorldPos, N, cel) * (1.0 - band2);
        float castHatch = moebiusWorldHatch(vWorldPos * 1.12 + vec3(3.1, 0.0, 1.7), N, 0.12) * castDark;
        float hatch = max(baseHatch, castHatch * 0.9) * uHatchStrength * uHatchMult * hatchFade;
        col = mix(col, uHatchColor, clamp(hatch * (0.34 + 0.2 * castDark), 0.0, 0.62));

        // Close-up ink-sketch micro-cracks / weave contour lines (hairline & never muddy, fades out with distance)
        float crackRelief = uReliefStrength * reliefClose * (1.0 - 0.97 * upFacing);
        if (crackRelief > 0.004) {
          float crackN = vnoise3(vWorldPos * uReliefScale * 2.35);
          float crackLine = 1.0 - smoothstep(0.0, 0.032, abs(crackN - 0.5));
          float crackMask = crackLine * crackRelief * (0.55 + 0.45 * uHatchStrength) * 0.32;
          col = mix(col, uHatchColor, clamp(crackMask, 0.0, 0.26));
        }

        // Retain the palette hue in weathered pits after AO, hatching and cracks.
        float bounceWeight = uWeathering;
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          bounceWeight = max(bounceWeight, (1.0-bakedAO)*uAoStrength);
        #endif
        vec3 bounce = mix(uSkyHorizon,uSkyMid,hemi)*0.047 + litCol*0.035;
        col = mix(col, max(col,shdCol*0.62)+bounce*(1.0-band2), smoothstep(0.0,0.5,bounceWeight));

        // Emissive accents (lanterns, awakened crystals, chime cores)
        if (uEmissive > 0.001) {
          float pulse = 0.92 + 0.08 * sin(uTime * 2.6 + vWorldPos.x * 0.3);
          col = mix(col, uEmissiveColor * (1.25 * pulse), clamp(uEmissive, 0.0, 1.0));
        }

        // Resonance chime pulse ripple
        col = applyResonancePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);

        // Moebius atmospheric aerial perspective
        col = applyMoebiusFog(col, vWorldPos, cameraPosition, uSunDir, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export { createDuneMaterial } from './terrain.js';

/**
 * Stylized Moebius Watercolor Oasis Lagoon Shader with real-time planar mirror reflections,
 * Fresnel turquoise depth tint, hand-drawn animated watercolor ripple distortion, shimmering
 * caustic light webs in the shallows, and crisp comic foam rings along the shoreline.
 */
export function createWaterMaterial(shared) {
  // Evaluate the same trochoids per fragment: the lagoon mesh is a sparse radial fan.
  const wavesGLSL = /* glsl */ `
    uniform float uTime;
    uniform vec2 uWindDir;
    uniform float uWindStrengthGlobal;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    varying vec4 vReflCoord;
    void swell(vec2 p, vec2 dir, float k, float amp, inout vec3 offset, inout vec2 slope) {
      vec2 d = normalize(dir+.2*uWindDir);
      float phase = dot(p,d)*k - sqrt(9.81*k)*uTime*.63;
      offset.xz += .42*amp*d*cos(phase);
      offset.y += amp*sin(phase);
      slope += amp*k*d*cos(phase);
    }
    vec3 ocean(vec2 p, out vec2 slope) {
      vec3 offset = vec3(0.);
      slope = vec2(0.);
      swell(p,vec2(.8,.6),1.7,.015,offset,slope);
      swell(p,vec2(-.4,.9),3.1,.010,offset,slope);
      swell(p,vec2(.95,-.3),5.3,.006,offset,slope);
      swell(p,vec2(-.8,-.6),8.7,.004,offset,slope);
      return offset;
    }
  `;
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      ${wavesGLSL}
      uniform mat4 uReflectionMatrix;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 slope;
        wp.xyz += ocean(wp.xz,slope)*(1.-smoothstep(12.,24.,length(position.xz)));
        vWorldPos = wp.xyz;
        vReflCoord = uReflectionMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${wavesGLSL}
      uniform vec3 uPlayerPos;
      uniform vec3 uOasisShallow;
      uniform vec3 uOasisDeep;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uGlowColor;
      uniform vec3 uPulseOrigin;
      uniform float uPulseRadius;
      uniform float uPulseStrength;
      uniform vec3 uSunDir;
      uniform sampler2D tReflection;
      uniform float uHasReflection;

      ${NOISE_GLSL}

      ${SHADOW_GLSL}
      float caustics(vec2 uv) {
        vec2 cell = floor(uv), f = fract(uv);
        float first = 8.0, second = 8.0;
        for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++) {
          vec2 k = vec2(i,j);
          vec2 d = k+0.5+0.36*sin(vec2(6.28,13.7)*hash21(cell+k)+uTime*0.8)-f;
          float q = dot(d,d);
          second = min(second,max(q,first));
          first = min(first,q);
        }
        return 1.0-smoothstep(0.0,0.085,second-first);
      }
      float waterNoise(vec2 p) {
        return .67*vnoise2(p)+.33*vnoise2(mat2(1.6,1.3,-1.3,1.6)*p);
      }
      void main() {
        vec2 p = vWorldPos.xz;
        vec2 local = (vUv-.5)*vec2(67.,-67.);
        float a = atan(local.y,local.x+.00001);
        float radius = length(local*vec2(.94,1.08))/(1.+.11*sin(a*3.+.8)+.06*cos(a*5.-.4));
        float basin = 2.7-3.1*smoothstep(6.,30.,radius);
        vec2 b = mat2(.961,.276,-.276,.961)*(local-vec2(-4,19));
        float stone = length(max(abs(vec2(abs(b.x)-11.05,b.y))-vec2(.7,1.59),0.));
        vec2 dock = mat2(.976,.218,-.218,.976)*(local+vec2(22,4));
        float postX = -.97+3.65*clamp(floor((dock.x+.97)/3.65+.5),0.,3.);
        float post = length(vec2(dock.x-postX,abs(dock.y)-1.49))-.18;
        float margin = min(basin*6.,min(post,stone));
        float depth = max(0.,min(basin,.15+min(stone,post)*1.6));
        vec3 V = normalize(cameraPosition-vWorldPos);
        vec3 L = normalize(uSunDir);
        float dist = length(cameraPosition-vWorldPos);
        vec2 drift = uWindDir*uTime*.34;
        float n = waterNoise(p*1.45-drift);
        float n2 = waterNoise(p.yx*4.7+drift*.77);
        vec2 slope;
        vec3 offset = ocean(p,slope);
        vec2 waves = -slope + (vec2(n,n2)-.5)*.145*clamp(uWindStrengthGlobal,.45,1.4);
        vec2 dp = p-uPlayerPos.xz;
        float r = length(dp);
        float wake = (1.-smoothstep(.7,4.8,r))*(1.-smoothstep(1.4,3.6,abs(uPlayerPos.y-.25)));
        waves += wake*.085*dp/max(.12,r)*sin(r*12.-uTime*5.);
        waves *= 1.-smoothstep(32.,112.,dist);
        vec3 N = normalize(vec3(waves.x,1,waves.y));
        float sun = sampleCastShadow(vWorldPos,vec3(0,1,0),L);
        vec3 transmission = exp(-vec3(1.85,.81,1.13)*depth);
        vec3 col = mix(uOasisDeep*vec3(.68,1.13,.86),uOasisShallow*1.16,transmission)*(.76+.24*sun);
        float web = caustics(p*1.24+waves+n*.46-drift*.18);
        web *= .35+.95*caustics(p.yx*1.71-waves+n2*.32+drift*.26);
        col += web*exp(-depth*1.22)*sun*(1.-smoothstep(35.,85.,dist))*vec3(.32,.44,.31);
        float fres = pow(1.0-clamp(dot(N,V),0.0,1.0),3.0);
        if (uHasReflection > 0.5) {
          vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
          // Calm, legible watercolor ripple distortion (slow swells + fine wavelets; kept subtle so arches & trees mirror cleanly)
          vec2 ruv = clamp(reflUv+waves*0.036,vec2(0.002),vec2(0.998));
          vec3 refl = texture2D(tReflection,ruv).rgb;
          col = mix(col,refl,clamp(0.14+fres*0.95,0.0,0.91));
        } else {
          col = mix(col,uSkyMid,fres*0.65);
        }
        float tide = sin(uTime*1.5-depth*8.5);
        float fringe = margin+.38*(n-.5)-.11*tide;
        float cells = waterNoise(p*8.5+drift+n2);
        float lace = 1.-smoothstep(.015,.105+fwidth(cells),abs(cells-.49+.13*sin(fringe*20.)));
        float foam = (1.-smoothstep(.02,.61,fringe))*(.17+.76*lace)*smoothstep(.18,.63,n2);
        col = mix(col,mix(uOasisShallow,uSunColor,.78),foam);
        float nh = clamp(dot(N,normalize(L+V)),0.,1.);
        float lobe = .0024/(1.-nh*nh*.9976);
        col += sun*uSunGlow*(.23*pow(nh,96.)+lobe*lobe*(1.65+offset.y*24.));
        col = applyResonancePulse(col, vWorldPos, uPulseOrigin, uPulseRadius, uPulseStrength, uGlowColor);
        col = applyMoebiusFog(col, vWorldPos, cameraPosition, uSunDir, uSkyHorizon, uSkyMid, uFogColor, uFogDensity);

        // Opaque within the lagoon body (reflections read crisply), feathering only at the scalloped outer edge
        float alpha = (smoothstep(-.045,.015,basin))*0.95;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Reusable Volumetric God-Ray / Canopy Sunbeam Shader.
 * Renders soft, diagonal, painterly shafts of sunlight streaming through tree canopies
 * and ruined arches. Smooth view-normal cylinder edge fade guarantees hard cone edges
 * never appear; vertical attenuation + scrolling dust-mote shimmer keep beams alive.
 * Use on open-ended CylinderGeometry (uv.y = 0 base -> 1 top), additive blending.
 */
export function createGodRayMaterial(shared, {
  strength = 0.42,
  colorUniform = null,
  heightFade = 1.35,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uRayStrength: { value: strength },
      uRayHeightFade: { value: heightFade },
      uRayColorOverride: colorUniform && shared[colorUniform] ? shared[colorUniform] : shared.uSunGlow,
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunGlow;
      uniform vec3 uSunColor;
      uniform vec3 uMoonColor;
      uniform vec3 uSkyMid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uRayColorOverride;
      uniform float uRayStrength;
      uniform float uRayHeightFade;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${NOISE_GLSL}

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Steep radial cylinder feathering — view-angle silhouette falloff reaches zero well before the
        // geometric edge, so a hard straight flashlight border is NEVER visible (even against night skies)
        float facing = abs(dot(N, V));
        float radial = pow(smoothstep(0.14, 0.90, facing), 2.1);

        // Soft spindle vertical profile: dissolves gently at the base (melting into sand/water) and
        // tapers smoothly to nothing at the top (no flat cylinder rim, no hard cap)
        float y = clamp(vUv.y, 0.0, 1.0);
        float topTaper = 1.0 - smoothstep(0.56, 1.0, y);
        float botTaper = smoothstep(0.0, 0.30, y);
        float vert = pow(topTaper, uRayHeightFade * 0.65) * botTaper;

        // Animated dust-mote shimmer drifting lazily inside the beam
        vec3 drift = vec3(uTime * 0.06, -uTime * 0.16, uTime * 0.045);
        float moteField = vnoise3(vWorldPos * 0.55 + drift);
        float moteFine = vnoise3(vWorldPos * 1.45 - drift * 1.7);
        float dust = smoothstep(0.62, 0.94, moteField * 0.62 + moteFine * 0.38);
        float streak = 0.64 + 0.36 * sin(vUv.x * 6.2831 * 4.0 + uTime * 0.5 + vWorldPos.y * 0.2);
        streak = streak * 0.72 + 0.28 * (0.55 + 0.45 * sin(vUv.x * 6.2831 * 7.0 - uTime * 0.33 + 1.7));

        // Palette-synced color: golden sun shafts by day, rose-copper at dusk, pale lunar mist at night
        float skyLum = dot(uSkyMid, vec3(0.3, 0.5, 0.2));
        float nightMix = 1.0 - smoothstep(0.20, 0.34, skyLum);
        vec3 dayCol = mix(uSunGlow, uRayColorOverride, 0.55);
        vec3 col = mix(dayCol, uMoonColor, nightMix * 0.92);
        col = mix(col, uSunColor, 0.18);

        float camDist = length(cameraPosition - vWorldPos);
        float distFade = 1.0 - smoothstep(150.0, 290.0, camDist);
        float nearFade = smoothstep(1.5, 6.0, camDist);

        // Night moonbeams drop to ~40% opacity so they read as gossamer silver mist, never milky pillars
        float alpha = radial * vert * streak * (0.86 + 0.42 * dust) * uRayStrength * distFade * nearFade * mix(1.0, 0.40, nightMix);
        // Soft painterly alpha wash (NormalBlending): luminous shafts that never clip to white
        alpha = clamp(alpha * 0.86, 0.0, 0.56);

        gl_FragColor = vec4(col * 1.32, alpha);
      }
    `,
  });
}

/**
 * Painted Moebius Sky Dome with 4-stop gouache gradient, glowing sun disk,
 * iconic ringed desert planet + companion crescent moon, hand-drawn stars,
 * and celebratory pastel aurora ribbons when beacons awaken!
 */
export function createSkyMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyMid;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform vec3 uMoonColor;
      uniform vec3 uMoonRingColor;
      uniform float uStarOpacity;
      uniform vec3 uInkColor;
      uniform vec3 uGlowColor;
      uniform float uAuroraStrength;

      varying vec3 vDir;

      ${NOISE_GLSL}

      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;

        // 4-stop painterly Moebius sky wash
        vec3 sky = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.34, y));
        sky = mix(sky, uSkyZenith, smoothstep(0.28, 0.86, y));
        sky = mix(sky, uSkyGround, smoothstep(0.02, -0.18, y));

        // Gentle horizontal watercolor wash bands near horizon
        float hNoise = vnoise2(vec2(atan(d.z, d.x) * 2.5, y * 14.0));
        sky = mix(sky, uSkyHorizon * 1.05, smoothstep(0.22, 0.0, abs(y - 0.05)) * (hNoise - 0.35) * 0.25);

        // Luminous Sun Halo + crisp hand-inked solar disk
        vec3 L = normalize(uSunDir);
        float sunCos = max(dot(d, L), 0.0);
        float sunHalo = pow(sunCos, 7.0) * 0.45 + pow(sunCos, 42.0) * 0.45;
        float sunDisk = smoothstep(0.9965, 0.9980, sunCos);
        sky = mix(sky, uSunGlow, clamp(sunHalo, 0.0, 0.82));
        sky = mix(sky, uSunColor * 1.15, sunDisk);

        // Iconic Jean Giraud Ringed Giant Desert Moon hanging serenely in the sky!
        vec3 moonDir = normalize(vec3(-0.46, 0.42, -0.78));
        vec3 upRef = vec3(0.0, 1.0, 0.0);
        vec3 mRight = normalize(cross(upRef, moonDir));
        vec3 mUp = cross(moonDir, mRight);
        float mCos = dot(d, moonDir);
        if (mCos > 0.88) {
          vec2 mp = vec2(dot(d, mRight), dot(d, mUp)) / max(mCos, 0.001);
          float moonR = 0.095;
          float r = length(mp);

          // Tilted elliptical planetary ring
          float tilt = 0.34;
          vec2 rp = vec2(
            mp.x * cos(tilt) - mp.y * sin(tilt),
            (mp.x * sin(tilt) + mp.y * cos(tilt)) * 3.8
          );
          float ringR = length(rp);
          float ringBand = smoothstep(0.125, 0.132, ringR) * smoothstep(0.205, 0.195, ringR);
          float ringGap = 1.0 - smoothstep(0.158, 0.163, ringR) * smoothstep(0.174, 0.169, ringR);
          float ringAlpha = ringBand * ringGap * 0.62;

          // Back half of ring behind moon
          bool ringFront = rp.y < 0.0;
          if (!ringFront && r > moonR) {
            sky = mix(sky, uMoonRingColor, ringAlpha);
          }

          // Moon sphere with crisp crescent shadow & fine ink rim
          if (r < moonR) {
            float z = sqrt(max(0.0, moonR * moonR - r * r));
            vec3 mNorm = normalize(mRight * mp.x + mUp * mp.y + moonDir * z);
            float mLit = smoothstep(-0.18, 0.25, dot(mNorm, L));
            float crater = vnoise2(mp * 28.0) * 0.09;
            vec3 moonCol = mix(mix(sky, uSkyZenith, 0.35), uMoonColor * (1.0 - crater), mLit * 0.85 + 0.15);
            float rimLine = smoothstep(moonR - 0.0038, moonR - 0.0008, r);
            moonCol = mix(moonCol, uInkColor, rimLine * 0.28);
            sky = mix(sky, moonCol, 0.86);
          }

          // Front half of ring crossing in front of moon
          if (ringFront) {
            sky = mix(sky, uMoonRingColor, ringAlpha * 0.9);
          }
        }

        // Smaller companion pale moon on opposite sky quadrant
        vec3 moon2Dir = normalize(vec3(0.55, 0.56, 0.62));
        float m2Dist = length(d - moon2Dir);
        if (m2Dist < 0.036) {
          float m2Mask = smoothstep(0.036, 0.033, m2Dist);
          sky = mix(sky, uMoonColor, m2Mask * 0.62);
        }

        // Hand-drawn crisp stars & delicate constellation sparkle (dusk & starlit night)
        if (uStarOpacity > 0.01 && y > 0.02) {
          vec2 starUv = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * vec2(26.0, 26.0);
          vec2 sCell = floor(starUv);
          vec2 sF = fract(starUv) - 0.5;
          float rnd = hash21(sCell);
          if (rnd > 0.84) {
            vec2 off = (vec2(hash21(sCell + 7.1), hash21(sCell + 19.3)) - 0.5) * 0.55;
            float sd = length(sF - off);
            float twinkle = 0.7 + 0.3 * sin(uTime * (1.8 + rnd * 3.0) + rnd * 31.4);
            float starSize = mix(0.045, 0.11, (rnd - 0.84) / 0.16);
            float star = smoothstep(starSize, 0.0, sd) * twinkle;
            // Subtle 4-point comic star cross for brightest stars
            float crossStar = (rnd > 0.96)
              ? (smoothstep(0.022, 0.0, abs(sF.x - off.x)) * smoothstep(0.24, 0.0, abs(sF.y - off.y))
                + smoothstep(0.022, 0.0, abs(sF.y - off.y)) * smoothstep(0.24, 0.0, abs(sF.x - off.x))) * 0.55
              : 0.0;
            sky += uSunColor * (star + crossStar) * uStarOpacity * smoothstep(0.02, 0.28, y);
          }
        }

        // Ethereal Moebius Sky-Ribbon Aurora (brightens progressively as wind-chime towers awaken!)
        if (uAuroraStrength > 0.01 && y > 0.06) {
          float ang = atan(d.z, d.x);
          float wave1 = sin(ang * 3.0 + uTime * 0.18 + sin(ang * 5.0 - uTime * 0.11) * 0.6);
          float ribbonY = 0.34 + wave1 * 0.10;
          float band = exp(-pow((y - ribbonY) * 14.0, 2.0));
          float shimmer = 0.65 + 0.35 * sin(ang * 12.0 - uTime * 0.7);
          vec3 auroraCol = mix(uGlowColor, vec3(0.55, 0.94, 0.88), 0.5 + 0.5 * sin(ang * 2.0 + uTime * 0.25));
          sky = mix(sky, auroraCol * 1.15, clamp(band * shimmer * uAuroraStrength * 0.62, 0.0, 0.72));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

/**
 * Normal + Surface-ID + Linear-Depth Override Material used in Pass 2 of the Moebius
 * post-processing pipeline. Packs a G-buffer into RGBA16F:
 *   R,G : Octahedral-encoded view-space normal (unit length; quantized by FP16 storage, not bit-exact)
 *   B   : 64 discrete surface-ID buckets ([0..63], integer-exact in FP16) + per-mesh inkScale in the
 *         fraction (encoded as inkScale * 0.82). surfaceId <= 1 is treated as a normalized float
 *         (0..1 -> bucket 0..62); surfaceId > 1 is used directly as an integer bucket index 1..63.
 *         FP16 stores this field with ~10-bit mantissa precision, so at bucket 63 the step is ~0.03125
 *         and inkScale only has ~27 representable levels there — quantized, not continuous/lossless.
 *         The 0.82 cap keeps rounding from spilling into the next bucket.
 *   A   : Linear view-space depth (-mvPos.z), FP16-quantized (ample for the 60000 sky marker)
 * Supports InstancedMesh AND skeletal SkinnedMesh (USE_SKINNING) so animated characters
 * write matching normals, IDs and depth for razor-clean ligne-claire edges.
 * Note: unrelated meshes that share (or default to) bucket 0 produce no ID boundary between them;
 * assign stable distinct surfaceId values per material family during asset binding.
 */
export function createNormalIdOverrideMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uWindMode: { value: 0 },
      uWindStrength: { value: 0 },
      uWindStrengthGlobal: { value: 1 },
      uWindDir: { value: new THREE.Vector2() },
      uTime: { value: 0 },
      uSurfaceId: { value: 0.0 },
      uInkScale: { value: 1.0 },
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime, uWindStrength, uWindStrengthGlobal;
      uniform vec2 uWindDir;
      ${CANOPY_GLSL}
      uniform float uSurfaceId;
      uniform float uInkScale;
      varying vec3 vViewNormal;
      varying float vId;
      varying float vInkScale;
      varying float vViewDepth;

      #include <skinning_pars_vertex>

      void main() {
        vec3 transformed = position;
        vec3 objectNormal = normal;
        vInkScale = clamp(uInkScale, 0.0, 1.0);

        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>

        vec4 mvPos;
        #ifdef USE_INSTANCING
          mvPos = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0);
          vViewNormal = normalize(normalMatrix * mat3(instanceMatrix) * objectNormal);
          // Distinct subtle ID per instance for overlapping reeds/pillars/birds;
          // normalize direct bucket IDs (> 1) before offsetting so both conventions work cleanly
          float baseIdNorm = (uSurfaceId > 1.0) ? clamp(uSurfaceId / 63.0, 0.0, 0.999) : uSurfaceId;
          vId = fract(baseIdNorm + float(gl_InstanceID) * 0.1731);
        #else
          mvPos = modelViewMatrix * vec4(transformed, 1.0);
          vViewNormal = normalize(normalMatrix * objectNormal);
          vId = uSurfaceId;
        #endif

        if (uWindMode > 0.5 && uWindStrength > 0.001) {
          #ifdef USE_INSTANCING
            vec4 wp = modelMatrix * instanceMatrix * vec4(transformed,1.);
          #else
            vec4 wp = modelMatrix * vec4(transformed,1.);
          #endif
          wp.xyz += canopyOffset(wp.xyz);
          mvPos = viewMatrix * wp;
        }
        vViewDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vViewNormal;
      varying float vId;
      varying float vInkScale;
      varying float vViewDepth;

      vec2 octEncode(vec3 n) {
        n /= max(abs(n.x) + abs(n.y) + abs(n.z), 1e-5);
        vec2 o = n.xy;
        if (n.z < 0.0) {
          o = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
        }
        return o;
      }

      void main() {
        vec3 n = normalize(vViewNormal);
        if (!gl_FrontFacing) n = -n;
        vec2 oct = octEncode(n);
        // FP16 has a 10-bit mantissa: integer buckets [0..63] stay exact, while inkScale [0..0.82]
        // rides in the fractional part with coarse (quantized, ~27 levels at bucket 63) precision;
        // the 0.82 cap leaves headroom so rounding never spills into the next bucket.
        // surfaceId <= 1 is a normalized float (0..1 -> 64 buckets); surfaceId > 1 is a direct
        // integer bucket index (e.g. surfaceId = 2 or 15), clamped to [1..63].
        float idBucket = (vId <= 1.0)
          ? floor(clamp(vId, 0.0, 0.999) * 63.0)
          : floor(clamp(vId, 1.0, 63.0));
        float inkEnc = clamp(vInkScale, 0.0, 1.0) * 0.82;
        gl_FragColor = vec4(oct * 0.5 + 0.5, idBucket + inkEnc, vViewDepth);
      }
    `,
  });
}

/**
 * Full-Screen Moebius Post-Processing Composer:
 * - Pass 1: Lit scene into a quality-tiered MSAA HalfFloat colorRT (2x MSAA @ DPR<=1.5 by default
 *           to stay well clear of the Retina RGBA16F bandwidth trap; "ultra" = 4x MSAA @ DPR<=2)
 * - Pass 2: Octahedral view-normal + Surface-ID/inkScale + linear depth into RGBA16F normalIdRT
 * - Pass 3: Razor-clean 0.15mm Rotring technical-pen Ligne Claire (ZERO wobble!),
 *           oct-normal sharp-crease edges, grazing-compensated depth silhouettes, discrete ID edges,
 *           delicate 6-tap hemisphere SSAO, soft bloom on HDR beacons, cold-press paper grain!
 *
 * Quality tiers via 5th constructor argument `options` (all optional, 4-arg calls stay compatible):
 *   new MoebiusComposer(renderer, shared, width, height, { maxDpr: 1.5, msaaSamples: 2 })
 * Switch at runtime with composer.setQuality({ maxDpr, msaaSamples }).
 */
export class MoebiusComposer {
  constructor(renderer, shared, width, height, options = {}) {
    this.renderer = renderer;
    this.shared = shared;

    this._width = width;
    this._height = height;
    this.maxDpr = options.maxDpr ?? 1.5;
    const maxSamples = Math.max(0, renderer.capabilities.maxSamples || 4);
    const requestedSamples = options.msaaSamples ?? (renderer.capabilities.isWebGL2 ? 2 : 0);
    const msaa = Math.max(0, Math.min(Math.round(requestedSamples), maxSamples));
    this.msaaSamples = msaa;

    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));

    // Pass 1: quality-tiered MSAA HDR color target. No DepthTexture on the MSAA target (keeps the
    // WebGL2 multisample framebuffer 100% valid on Metal / ANGLE); depth lives in Pass 2.
    this.colorRT = this._createColorRT(rw, rh, msaa);

    // Pass 2: single-sample RGBA16F G-buffer (nearest-filtered for crisp edge sampling)
    this.normalIdRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });

    this.overrideMaterial = createNormalIdOverrideMaterial();

    // Background marker written by Pass 2 clear: RG = neutral oct-normal (0.5,0.5), B = 0,
    // A = huge linear depth (60000) so sky pixels are unambiguously identified in Pass 3.
    this._pass2ClearColor = new THREE.Color(0.5, 0.5, 0.0);
    this._prevClearColor = new THREE.Color();
    this._skyMarkerDepth = 60000.0;

    this.postUniforms = {
      tColor: { value: this.colorRT.texture },
      tDepth: { value: null },
      tNormalId: { value: this.normalIdRT.texture },
      uResolution: { value: new THREE.Vector2(rw, rh) },
      uCameraNear: { value: 0.4 },
      uCameraFar: { value: 1200.0 },
      uTanHalfFov: { value: 0.51 },
      uAspect: { value: 1.6 },
      uInkColor: shared.uInkColor,
      uFogColor: shared.uFogColor,
      uPaperTint: shared.uPaperTint,
      uHatchColor: shared.uHatchColor,
      uHatchStrength: shared.uHatchStrength,
      uInkWeight: { value: 1.0 },
      uHatchBoost: { value: 1.0 },
      uPaperGrain: { value: 0.025 },
      uAoStrength: { value: 0.24 },
      uTime: shared.uTime,
    };

    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: this.postUniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform sampler2D tNormalId;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uTanHalfFov;
        uniform float uAspect;
        uniform vec3 uInkColor;
        uniform vec3 uFogColor;
        uniform vec3 uPaperTint;
        uniform vec3 uHatchColor;
        uniform float uHatchStrength;
        uniform float uInkWeight;
        uniform float uHatchBoost;
        uniform float uPaperGrain;
        uniform float uAoStrength;
        uniform float uTime;

        varying vec2 vUv;

        const float INK_FRAC = 0.82;
        const float SKY_DEPTH = 60000.0;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        // Octahedral view-normal decode (FP16-quantized storage; direction stays unit-length after normalize)
        vec3 octDecode(vec2 o) {
          vec3 n = vec3(o, 1.0 - abs(o.x) - abs(o.y));
          if (n.z < 0.0) {
            n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
          }
          return normalize(n);
        }

        // Reconstruct view-space position from UV + linear view depth
        vec3 viewPosFromUv(vec2 uv, float d) {
          vec2 ndc = uv * 2.0 - 1.0;
          return vec3(ndc.x * d * uTanHalfFov * uAspect, ndc.y * d * uTanHalfFov, -d);
        }

        // Single hemisphere SSAO tap (range-checked against reconstructed view-space positions)
        float ssaoTap(vec2 uv, vec3 P, vec3 N, float rPx, float ang, float radScale, float rWorld, float centerDepth, vec2 texel) {
          vec2 suv = clamp(uv + vec2(cos(ang), sin(ang)) * rPx * radScale * texel, texel, 1.0 - texel);
          float sd = texture2D(tNormalId, suv).a;
          if (sd > uCameraFar * 1.15 || sd > 58000.0) return 0.0;
          vec3 Ps = viewPosFromUv(suv, sd);
          vec3 dv = Ps - P;
          float dist = length(dv);
          if (dist < 0.0001) return 0.0;
          float nd = dot(N, dv / dist);
          float range = 1.0 - smoothstep(0.45 * rWorld, 1.9 * rWorld, dist);
          float infront = step(sd, centerDepth + 0.015);
          return clamp(nd - 0.12, 0.0, 1.0) * range * infront;
        }

        void main() {
          vec2 texel = 1.0 / uResolution;
          vec3 baseCol = texture2D(tColor, vUv).rgb;

          // ---- Pass-2 G-buffer decode (ZERO screen wobble: steady Rotring technical pen) ----
          vec4 gc = texture2D(tNormalId, vUv);
          float depthC = gc.a;
          float isSky = step(uCameraFar * 1.25 + 10.0, depthC);
          vec3 normC = octDecode(gc.rg * 2.0 - 1.0);
          float inkC = clamp(fract(gc.b) / INK_FRAC, 0.0, 1.0);

          // Ultra-fine 0.72px hairline ink width (0.15mm Rotring nib on smooth Bristol).
          // Fixed screen-space width (no time jitter -> zero wobble); distant fine silhouettes are
          // damped by detailFade + ink opacity so orbiting doesn't flicker salt-and-pepper on far roofs/branches.
          float safeDepthC = min(depthC, 420.0);
          float distFactorC = clamp(1.0 - smoothstep(25.0, 290.0, safeDepthC), 0.25, 1.0);
          vec2 stepPx = texel * (0.58 + 0.28 * distFactorC) * clamp(uInkWeight, 0.0, 1.8);

          // 4 diagonal Roberts-Cross samples
          vec2 o0 = vec2(-stepPx.x, -stepPx.y);
          vec2 o1 = vec2( stepPx.x, -stepPx.y);
          vec2 o2 = vec2(-stepPx.x,  stepPx.y);
          vec2 o3 = vec2( stepPx.x,  stepPx.y);

          vec4 g0 = texture2D(tNormalId, vUv + o0);
          vec4 g1 = texture2D(tNormalId, vUv + o1);
          vec4 g2 = texture2D(tNormalId, vUv + o2);
          vec4 g3 = texture2D(tNormalId, vUv + o3);

          float d0 = g0.a, d1 = g1.a, d2 = g2.a, d3 = g3.a;
          vec3 n0 = octDecode(g0.rg * 2.0 - 1.0);
          vec3 n1 = octDecode(g1.rg * 2.0 - 1.0);
          vec3 n2 = octDecode(g2.rg * 2.0 - 1.0);
          vec3 n3 = octDecode(g3.rg * 2.0 - 1.0);

          float minNeighborDepth = min(min(d0, d1), min(d2, d3));
          bool allSky = minNeighborDepth > SKY_DEPTH * 0.98;
          // Grade by the nearest opaque surface so silhouettes against the sky stay crisp at any focal length
          float edgeDepth = (isSky > 0.5) ? min(minNeighborDepth, 420.0) : depthC;
          float distFactor = clamp(1.0 - smoothstep(25.0, 290.0, edgeDepth), 0.25, 1.0);
          float detailFade = mix(1.0, 0.34, smoothstep(26.0, 165.0, edgeDepth));

          // ---- Depth / silhouette discontinuity (grazing-angle compensated: flat dunes stay 100% spotless) ----
          float dDiagA = abs(d0 - d3);
          float dDiagB = abs(d1 - d2);
          float depthDiff = sqrt(dDiagA * dDiagA + dDiagB * dDiagB);
          float viewGrazing = 1.0 - abs(normC.z);
          float depthThreshold = (0.16 + edgeDepth * 0.05) * (1.0 + viewGrazing * 3.1);
          float depthEdge = smoothstep(depthThreshold * 0.72, depthThreshold * 1.45, depthDiff);
          if (isSky > 0.5 && allSky) depthEdge = 0.0;

          // ---- Sharp-crease normal edge only (smooth organic faces / cloaks / rounded hulls NEVER smudge) ----
          vec3 ndA = n0 - n3;
          vec3 ndB = n1 - n2;
          float normalDiff = sqrt(dot(ndA, ndA) + dot(ndB, ndB));
          float normalEdge = smoothstep(0.46, 0.78, normalDiff) * detailFade;

          // ---- Discrete surface-ID boundaries (64 buckets, exact in FP16) ----
          float i0 = floor(g0.b), i1 = floor(g1.b), i2 = floor(g2.b), i3 = floor(g3.b);
          float idDiff = max(abs(i0 - i3), abs(i1 - i2));
          float idEdge = smoothstep(0.5, 1.01, idDiff) * (1.0 - smoothstep(40.0, 260.0, edgeDepth)) * detailFade;

          // Per-mesh ink grade: hero architecture keeps a crisp hairline, fine foliage / tassels whisper-light
          float inkGrade = mix(0.45, 1.0, inkC);
          float edge = max(max(depthEdge * mix(0.78, 1.0, inkC), normalEdge * 0.90), idEdge * 0.78);
          edge *= step(0.02, inkC) * inkGrade * (1.0 - 0.26 * smoothstep(85.0, 260.0, edgeDepth));

          // Crisp outer contours against the sky
          float skySil = (isSky > 0.5) ? depthEdge * (1.0 - smoothstep(300.0, 420.0, minNeighborDepth)) : 0.0;
          edge = mix(edge, skySil, isSky);

          // ---- Delicate 6-tap hemisphere SSAO (grounds feet, stones in mortar, characters in the world) ----
          float ao = 0.0;
          if (isSky < 0.5 && depthC < 160.0) {
            vec3 P = viewPosFromUv(vUv, depthC);
            float rPx = clamp(5.5 * (26.0 / max(depthC, 1.0)), 2.0, 12.0) * clamp(uResolution.y / 900.0, 0.7, 1.6);
            float rWorld = rPx * 2.0 * depthC * uTanHalfFov / uResolution.y;
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            float a0 = ign * 6.2831853;
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 0.52, 1.00, rWorld, depthC, texel);
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 1.57, 0.62, rWorld, depthC, texel);
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 2.62, 0.92, rWorld, depthC, texel);
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 3.67, 0.58, rWorld, depthC, texel);
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 4.71, 0.84, rWorld, depthC, texel);
            ao += ssaoTap(vUv, P, normC, rPx, a0 + 5.76, 0.56, rWorld, depthC, texel);
            ao /= 6.0;
            ao *= 1.0 - smoothstep(110.0, 180.0, depthC);
          }

          // ---- Soft warm bloom around bright beacons, sun glare & resonance crystals (> ~0.96 HDR) ----
          vec3 bloom = vec3(0.0);
          float bR = 2.6;
          vec2 bStep = texel * bR;
          bloom += max(texture2D(tColor, vUv + vec2( bStep.x,  0.0)).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2(-bStep.x,  0.0)).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2( 0.0,  bStep.y)).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2( 0.0, -bStep.y)).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2( bStep.x,  bStep.y) * 1.4).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2(-bStep.x,  bStep.y) * 1.4).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2( bStep.x, -bStep.y) * 1.4).rgb - 0.96, 0.0);
          bloom += max(texture2D(tColor, vUv + vec2(-bStep.x, -bStep.y) * 1.4).rgb - 0.96, 0.0);
          bloom *= 0.11;

          vec3 col = baseCol + bloom;

          // Contact AO: cool palette shadow tint, applied before ink so pen lines stay crisp on top
          if (ao > 0.001) {
            vec3 aoCool = mix(col * vec3(0.52, 0.58, 0.80), uHatchColor, 0.22);
            col = mix(col, aoCool, clamp(ao * uAoStrength * 2.0, 0.0, 0.58));
          }

          // Ultra-restrained deep-shadow pen cross-hatch (photo-mode slider uHatchBoost)
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          if (isSky < 0.5 && uHatchBoost > 0.01) {
            vec2 px = vUv * uResolution;
            float hWave = sin((px.x * 0.76 + px.y * 0.65) * 0.72 + vnoise(px * 0.03) * 2.2);
            float hStroke = smoothstep(0.80, 0.97, hWave);
            float shadowZone = smoothstep(0.26, 0.07, lum) * smoothstep(220.0, 25.0, depthC);
            col = mix(col, uHatchColor, hStroke * shadowZone * uHatchStrength * uHatchBoost * 0.26);
          }

          // ---- Composite Ligne Claire sepia ink: hairline opacity, gentle atmospheric fade, max ~0.76 ----
          float inkOpacity = edge * clamp(uInkWeight, 0.0, 1.8) * mix(0.20, 0.72, distFactor);
          vec3 sepiaInk = mix(uInkColor, vec3(0.043, 0.026, 0.041), 0.55);
          vec3 atmosphericInk = mix(sepiaInk, mix(uFogColor, sepiaInk, 0.45), smoothstep(65.0, 290.0, edgeDepth));
          col = mix(col, atmosphericInk, clamp(inkOpacity, 0.0, 0.76));

          // Cold-press watercolor paper fiber texture (very gentle)
          vec2 paperUv = vUv * uResolution * 0.28;
          float paperFine = vnoise(paperUv) * 0.6 + vnoise(paperUv * 0.35 + 11.4) * 0.4;
          float paperDelta = (paperFine - 0.5) * uPaperGrain;
          col = col * (1.0 + paperDelta) + (uPaperTint - 0.5) * 0.014;

          // Soft editorial vignette framing
          vec2 centered = vUv * 2.0 - 1.0;
          float vig = 1.0 - dot(centered * vec2(0.55, 0.68), centered * vec2(0.55, 0.68)) * 0.22;
          col *= clamp(vig, 0.78, 1.02);

          // Soft filmic highlight roll-off keeping luminous pastels silky
          col = col / (1.0 + max(col - 0.85, 0.0) * 0.38);

          gl_FragColor = vec4(max(col, 0.0), 1.0);
          #include <colorspace_fragment>
        }
      `,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    quad.frustumCulled = false;
    this.postScene.add(quad);
  }

  _createColorRT(rw, rh, samples) {
    return new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });
  }

  _pixelSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    return [
      Math.max(1, Math.floor(this._width * dpr)),
      Math.max(1, Math.floor(this._height * dpr)),
    ];
  }

  resize(width, height) {
    this._width = width;
    this._height = height;
    const [rw, rh] = this._pixelSize();
    this.colorRT.setSize(rw, rh);
    this.normalIdRT.setSize(rw, rh);
    this.postUniforms.uResolution.value.set(rw, rh);
  }

  /**
   * Runtime quality tier switch, e.g. setQuality({ maxDpr: 2.0, msaaSamples: 4 }) for "ultra"
   * or setQuality({ maxDpr: 1.5, msaaSamples: 2 }) for the default "balanced" tier.
   * Recreates colorRT cleanly (and disposes the old one) when the sample count changes.
   */
  setQuality({ maxDpr, msaaSamples } = {}) {
    let changed = false;
    if (maxDpr !== undefined) {
      const nextDpr = Math.max(0.5, Number(maxDpr) || 1.5);
      if (nextDpr !== this.maxDpr) {
        this.maxDpr = nextDpr;
        changed = true;
      }
    }
    if (msaaSamples !== undefined) {
      const maxSamples = Math.max(0, this.renderer.capabilities.maxSamples || 4);
      const nextSamples = Math.max(0, Math.min(Math.round(Number(msaaSamples) || 0), maxSamples));
      if (nextSamples !== this.msaaSamples) {
        this.msaaSamples = nextSamples;
        changed = true;
      }
    }
    if (!changed) return;

    const [rw, rh] = this._pixelSize();
    const prevColorRT = this.colorRT;
    this.colorRT = this._createColorRT(rw, rh, this.msaaSamples);
    this.postUniforms.tColor.value = this.colorRT.texture;
    this.normalIdRT.setSize(rw, rh);
    this.postUniforms.uResolution.value.set(rw, rh);
    prevColorRT.dispose();
  }

  /**
   * Renders full Moebius multi-pass frame.
   * `excludeFromOutlines`: array of Object3Ds (sky dome, translucent wind ribbons, particles, water)
   * temporarily hidden during Pass 2 so they don't draw noisy ink boxes.
   */
  render(scene, camera, excludeFromOutlines = [], occludeOnlyOutlines = []) {
    this.postUniforms.uCameraNear.value = camera.near;
    this.postUniforms.uCameraFar.value = camera.far;
    this.postUniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    this.postUniforms.uAspect.value = camera.aspect;

    // Pass 1: MSAA lit color (resolved automatically by Three.js at the end of render)
    this.renderer.setRenderTarget(this.colorRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Pass 2: View-Space Oct-Normal + SurfaceID/InkScale + Linear Depth.
    // Everything mutated here is restored in `finally` so an exception can never leave the scene
    // with an override material, hidden objects, patched hooks or a stale clear color.
    const prevVis = excludeFromOutlines.map((o) => o.visible);

    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const mat = this.overrideMaterial;
    const origBeforeRender = [];

    this.renderer.getClearColor(this._prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();

    try {
      for (let i = 0; i < excludeFromOutlines.length; i++) {
        excludeFromOutlines[i].visible = false;
      }
      // Per-object override preserves the exact wind-deformed grass silhouette.
      scene.overrideMaterial = null;
      this.occluderMaterials ??= new WeakMap();
      scene.background = null;

      // Assign stable per-mesh surface IDs & ink weights on the fly via onBeforeRender hook.
      // Chain any pre-existing callback (and restore it afterwards) instead of overwriting it.
      scene.traverse((obj) => {
        if (obj.isMesh && obj.visible) {
          const prevFn = obj.onBeforeRender;
          const source = obj.material;
          origBeforeRender.push([obj, prevFn, source]);
          if (occludeOnlyOutlines.includes(obj)) {
            let depth = this.occluderMaterials.get(source);
            if (!depth) {
              depth = new THREE.ShaderMaterial({
                uniforms: source.uniforms, side: source.side, vertexShader: source.vertexShader,
                fragmentShader: `void main() {
                  gl_FragColor = vec4(0.5, 0.5, 0.0, 1.0 / gl_FragCoord.w);
                }`,
              });
              this.occluderMaterials.set(source, depth);
            }
            obj.material = depth;
            return;
          }
          obj.material = mat;
          const sid = obj.userData.surfaceId !== undefined ? obj.userData.surfaceId : 0.0;
          const inkScale = obj.userData.inkScale !== undefined ? obj.userData.inkScale : 1.0;
          obj.onBeforeRender = function (renderer, scn, cam, geometry, material, group) {
            if (typeof prevFn === 'function') {
              prevFn.call(this, renderer, scn, cam, geometry, material, group);
            }
            const wind = source?.uniforms;
            const mode = wind?.uWindMode?.value ?? 0;
            if (mode || mat.uniforms.uWindMode.value !== mode) {
              mat.uniforms.uWindMode.value = mode;
              if (mode) {
                mat.uniforms.uWindStrength.value = wind.uWindStrength.value;
                mat.uniforms.uWindStrengthGlobal.value = wind.uWindStrengthGlobal.value;
                mat.uniforms.uWindDir.value.copy(wind.uWindDir.value);
                mat.uniforms.uTime.value = wind.uTime.value;
              }
              mat.uniformsNeedUpdate = true;
            }
            if (mat.uniforms.uSurfaceId.value !== sid) {
              mat.uniforms.uSurfaceId.value = sid;
              // Three.js r172 skips re-uploading a shared material's uniforms unless flagged.
              mat.uniformsNeedUpdate = true;
            }
            if (mat.uniforms.uInkScale.value !== inkScale) {
              mat.uniforms.uInkScale.value = inkScale;
              mat.uniformsNeedUpdate = true;
            }
          };
        }
      });

      mat.uniforms.uSurfaceId.value = 0.0;
      mat.uniforms.uInkScale.value = 1.0;
      mat.uniformsNeedUpdate = true;
      this.renderer.setRenderTarget(this.normalIdRT);
      this.renderer.setClearColor(this._pass2ClearColor, this._skyMarkerDepth);
      this.renderer.clear();
      this.renderer.render(scene, camera);
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.setClearColor(this._prevClearColor, prevClearAlpha);
      for (let i = 0; i < origBeforeRender.length; i++) {
        origBeforeRender[i][0].onBeforeRender = origBeforeRender[i][1];
        origBeforeRender[i][0].material = origBeforeRender[i][2];
      }
      scene.overrideMaterial = prevOverride;
      scene.background = prevBg;
      for (let i = 0; i < excludeFromOutlines.length; i++) {
        excludeFromOutlines[i].visible = prevVis[i];
      }
    }

    // Pass 3: Rotring Ligne Claire + SSAO + Bloom + Paper composite to screen
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }
}

/**
 * OasisReflector — real-time planar mirror reflection for the Emerald Oasis lagoon.
 * Renders the scene from a virtual camera mirrored vertically across the water plane
 * (y = waterLevel) into a small offscreen WebGLRenderTarget using an oblique near-plane
 * clip so nothing below the water can leak into the reflection. Only renders while the
 * active camera is within `maxDistance` of the lagoon for a negligible frame cost.
 */
export class OasisReflector {
  constructor(renderer, {
    size = 768,
    waterLevel = 0.25,
    center = new THREE.Vector3(85, 0.25, 70),
    maxDistance = 240,
    clipBias = 0.003,
  } = {}) {
    this.renderer = renderer;
    this.waterLevel = waterLevel;
    this.center = center.clone();
    this.maxDistance = maxDistance;
    this.clipBias = clipBias;
    this.enabled = true;
    this.lastRendered = false;

    this.rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      generateMipmaps: false,
    });
    this.texture = this.rt.texture;
    this.textureMatrix = new THREE.Matrix4();
    this.virtualCamera = new THREE.PerspectiveCamera();

    this._normal = new THREE.Vector3(0, 1, 0);
    this._mirrorPos = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._rotMatrix = new THREE.Matrix4();
    this._lookAt = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._plane = new THREE.Plane();
    this._clipPlane = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._clearColor = new THREE.Color();
  }

  /**
   * Renders the mirrored view into `this.texture` and updates `this.textureMatrix`.
   * Returns true when a fresh reflection was rendered this frame.
   */
  render(scene, camera, hideObjects = []) {
    this.lastRendered = false;
    if (!this.enabled) return false;

    const dx = camera.position.x - this.center.x;
    const dz = camera.position.z - this.center.z;
    if (dx * dx + dz * dz > this.maxDistance * this.maxDistance) return false;
    if (camera.position.y <= this.waterLevel + 0.08) return false;

    const waterLevel = this.waterLevel;
    const normal = this._normal;
    const mirrorPos = this._mirrorPos.set(this.center.x, waterLevel, this.center.z);
    const vc = this.virtualCamera;

    camera.updateMatrixWorld();

    // Virtual camera position: mirror the real camera across the water plane
    this._camPos.copy(camera.position);
    this._view.copy(this._camPos).sub(mirrorPos);
    this._view.reflect(normal).add(mirrorPos);

    // Virtual camera orientation: mirror the look-at target and the up vector
    this._rotMatrix.extractRotation(camera.matrixWorld);
    this._lookAt.set(0, 0, -1).applyMatrix4(this._rotMatrix).add(this._camPos);
    this._target.copy(this._lookAt).sub(mirrorPos).reflect(normal).add(mirrorPos);
    this._up.set(0, 1, 0).applyMatrix4(this._rotMatrix).reflect(normal);

    vc.position.copy(this._view);
    vc.up.copy(this._up);
    vc.fov = camera.fov;
    vc.aspect = camera.aspect;
    vc.near = camera.near;
    vc.far = camera.far;
    vc.lookAt(this._target);
    vc.updateMatrixWorld();
    vc.updateProjectionMatrix();

    // Oblique near-plane clipping: discard everything below the water plane (y < waterLevel)
    this._plane.setFromNormalAndCoplanarPoint(normal, mirrorPos);
    this._plane.applyMatrix4(vc.matrixWorldInverse);
    const clipPlane = this._clipPlane.set(
      this._plane.normal.x,
      this._plane.normal.y,
      this._plane.normal.z,
      this._plane.constant
    );
    const pm = vc.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clipPlane.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clipPlane.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    pm.elements[2] = clipPlane.x;
    pm.elements[6] = clipPlane.y;
    pm.elements[10] = clipPlane.z + 1.0 - this.clipBias;
    pm.elements[14] = clipPlane.w;

    // World -> reflection texture UV projection matrix
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(pm);
    this.textureMatrix.multiply(vc.matrixWorldInverse);

    const renderer = this.renderer;
    const prevRT = renderer.getRenderTarget();
    const prevVis = hideObjects.map((o) => o.visible);
    for (let i = 0; i < hideObjects.length; i++) hideObjects[i].visible = false;

    renderer.getClearColor(this._clearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(this._clearColor, prevClearAlpha);

    for (let i = 0; i < hideObjects.length; i++) hideObjects[i].visible = prevVis[i];

    this.lastRendered = true;
    return true;
  }

  dispose() {
    this.rt.dispose();
  }
}
