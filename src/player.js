import * as THREE from 'three';
import { createMoebiusMaterial } from './shaders.js';
import {
  OASIS_WATER_LEVEL,
  PLAYABLE_RADIUS,
  getBiomeInfo,
  getTerrainHeight,
  getTerrainNormal,
} from './terrain.js';

const OASIS_X = 85;
const OASIS_Z = 70;
const OASIS_R = 31;

function tag(mesh, id) {
  mesh.userData.surfaceId = id;
  return mesh;
}

const _Y_AXIS = new THREE.Vector3(0, 1, 0);
const _DOWN_VEC = new THREE.Vector3(0, -1, 0);

// ---------------------------------------------------------------------------
// Custom materials for cinema-grade micro-detail
// ---------------------------------------------------------------------------

// Unified fabric shader: palette-lit cloth with pleat folds, embroidered
// vermilion border (mode 1: cloak), woven scarf stripes (mode 2) and
// resonance glow response.
function createFabricMaterial(shared, {
  lightUniform = 'uStoneLight',
  shadowUniform = 'uStoneShadow',
  tint = '#ffffff',
  trimUniform = 'uTerracottaLight',
  trimStart = 1.2,
  foldAmp = 0.12,
  mode = 0,
  doubleSided = true,
  resonanceUniform = null,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uLight: shared[lightUniform] || shared.uStoneLight,
      uShadow: shared[shadowUniform] || shared.uStoneShadow,
      uTrim: shared[trimUniform] || shared.uTerracottaLight,
      uGlow: shared.uGlowColor,
      uRes: resonanceUniform || { value: 0 },
      uTint: { value: new THREE.Color(tint) },
      uFold: { value: foldAmp },
      uTrimStart: { value: trimStart },
      uMode: { value: mode },
    },
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform vec3 uShadow;
      uniform vec3 uTrim;
      uniform vec3 uGlow;
      uniform vec3 uTint;
      uniform float uRes;
      uniform float uFold;
      uniform float uTrimStart;
      uniform float uMode;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;

      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        float diff = clamp(dot(n, normalize(vec3(0.35, 0.82, 0.45))) * 0.5 + 0.5, 0.0, 1.0);
        vec3 base = mix(uShadow, uLight, smoothstep(0.12, 0.92, diff)) * uTint;
        float fold = sin(vUv.x * 6.2831853 * 14.0) * 0.5 + 0.5;
        base *= 1.0 + uFold * (fold - 0.5);
        vec3 col = base;

        if (uMode > 1.5) {
          // Scarf: woven texture, brass stripe bands, fringe & dark tip border
          col *= 0.93 + 0.07 * sin(vUv.y * 260.0 + vUv.x * 9.0);
          float b1 = smoothstep(0.024, 0.008, abs(vUv.y - 0.16));
          float b2 = smoothstep(0.034, 0.012, abs(vUv.y - 0.5));
          float b3 = smoothstep(0.024, 0.008, abs(vUv.y - 0.84));
          float zig = step(0.5, fract(vUv.x * 8.0 + vUv.y * 14.0));
          float bands = clamp(b1 + b2 + b3, 0.0, 1.0);
          vec3 stripeCol = mix(uTrim, uTrim * 0.7, zig * b2 * 0.6);
          col = mix(col, stripeCol, bands * 0.92);
          float edge = smoothstep(0.985, 1.0, vUv.y) + smoothstep(0.012, 0.0, vUv.y) * 0.5;
          col = mix(col, uShadow * 0.62, clamp(edge, 0.0, 0.8));
          float fringe = smoothstep(0.035, 0.0, vUv.y) * step(0.5, fract(vUv.x * 9.0));
          col = mix(col, uShadow * 0.75, fringe * 0.6);
        } else if (uMode > 0.5) {
          // Cloak: embroidered vermilion border stripe with zigzag stitching
          float zig = step(0.5, fract(vUv.x * 30.0 + step(0.5, fract(vUv.y * 34.0)) * 0.5));
          vec3 trimCol = mix(uTrim, uTrim * 0.58, zig * 0.6);
          float trim = smoothstep(uTrimStart - 0.014, uTrimStart + 0.014, vUv.y);
          float pin = smoothstep(0.012, 0.0, abs(vUv.y - (uTrimStart - 0.075)));
          float seam = smoothstep(0.016, 0.0, abs(vUv.x - 0.5));
          col *= 1.0 - seam * 0.16;
          // deep graceful vertical pleat folds radiating from collar to hem
          float pleat = sin(vUv.x * 6.2831853 * 9.0) * 0.5 + 0.5;
          float pleat2 = sin(vUv.x * 6.2831853 * 18.0 + 0.7) * 0.5 + 0.5;
          float foldMask = smoothstep(0.03, 0.55, vUv.y);
          col *= 1.0 - (1.0 - pleat) * 0.27 * foldMask - (1.0 - pleat2) * 0.09 * smoothstep(0.1, 0.8, vUv.y);
          col *= 0.93 + 0.07 * pleat;
          col = mix(col, trimCol, trim);
          col = mix(col, uTrim * 0.92, pin * 0.85);
        } else {
          // Generic cloth / leather: fine stitched seam accents
          float stitch = smoothstep(0.03, 0.0, abs(fract(vUv.y * 12.0) - 0.5));
          col *= 1.0 - stitch * 0.055;
          col *= 0.95 + 0.05 * sin(vUv.x * 6.2831853 * 10.0);
        }

        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        col += uGlow * uRes * (0.16 + rim * 0.85);
        col = mix(col, col * (0.84 + 0.16 * diff), 0.4);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// Tinted turquoise-amber aviator goggle lens with crisp specular glint
function createGlassMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uAmber: shared.uTerracottaLight,
      uTeal: shared.uTealAccent,
      uGlow: shared.uGlowColor,
      uRes: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uAmber;
      uniform vec3 uTeal;
      uniform vec3 uGlow;
      uniform float uRes;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;

      void main() {
        vec3 n = normalize(vN);
        float fres = pow(1.0 - abs(dot(n, normalize(vV))), 2.0);
        vec3 turquoise = mix(uTeal, vec3(0.30, 0.93, 0.90), 0.62);
        vec3 col = mix(uAmber * 0.88, turquoise, clamp(fres * 0.85 + 0.30, 0.0, 1.0));
        float diag = sin((vUv.x + vUv.y) * 9.0 + uTime * 0.55);
        float glint = smoothstep(0.84, 0.97, diag) * 0.9;
        float spark = smoothstep(0.36, 0.44, vUv.x) * smoothstep(0.58, 0.50, vUv.x)
                    * smoothstep(0.28, 0.38, vUv.y) * smoothstep(0.64, 0.54, vUv.y);
        col = mix(col, vec3(1.0, 0.98, 0.9), clamp(glint * 0.72 + spark * 0.9, 0.0, 1.0));
        col += uGlow * uRes * 0.45;
        gl_FragColor = vec4(col, 0.94);
      }
    `,
  });
}

// Luminous pleated Moebius glider sail with subtle airspeed flutter
function createSailGlowMaterial(shared, { colorUniform = 'uGlowColor', baseOpacity = 0.86 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: shared[colorUniform] || shared.uGlowColor,
      uTeal: shared.uTealAccent,
      uRimColor: shared.uSandRim,
      uTerracotta: shared.uTerracottaLight,
      uGlow: shared.uGlowColor,
      uFlex: { value: 0.4 },
      uRes: { value: 0 },
      uAlpha: { value: baseOpacity },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlex;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float wave = sin(uv.x * 10.0 - uTime * 5.2 + uv.y * 2.6) * uv.y;
        p.y += wave * (0.05 + uFlex * 0.11);
        p.z += sin(uv.x * 7.0 - uTime * 3.4 + uv.y * 4.0) * uv.y * 0.05 * uFlex;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uTeal;
      uniform vec3 uRimColor;
      uniform vec3 uTerracotta;
      uniform vec3 uGlow;
      uniform float uAlpha;
      uniform float uRes;
      varying vec2 vUv;

      void main() {
        float ribs = smoothstep(0.88, 0.97, abs(sin(vUv.x * 27.99)));
        float pleats = smoothstep(0.50, 0.95, abs(sin(vUv.y * 9.42)));
        float edgeTrim = smoothstep(0.12, 0.0, vUv.y) + smoothstep(0.86, 1.0, vUv.y);
        float tipAccent = smoothstep(0.66, 0.96, vUv.x);
        float shimmer = 0.94 + 0.06 * sin(uTime * 3.5 + vUv.x * 8.0);
        vec3 aqua = mix(uTeal, vec3(0.62, 0.97, 0.94), 0.46);
        vec3 body = mix(aqua, uColor, 0.26);
        body = mix(body, mix(uTerracotta, uColor, 0.35), tipAccent * 0.55);
        body = mix(body, body * (0.76 + 0.24 * pleats), 0.6);
        body += aqua * 0.16 + uGlow * 0.08;
        vec3 col = mix(body, mix(uRimColor, uGlow, 0.25) * 1.28, clamp(ribs * 0.64 + edgeTrim * 0.72, 0.0, 1.0)) * shimmer;
        col += uGlow * uRes * (0.30 + ribs * 0.3 + edgeTrim * 0.4);
        float alpha = uAlpha * (0.86 + 0.14 * (1.0 - vUv.y * 0.4) + ribs * 0.18 + pleats * 0.08);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
      }
    `,
  });
}

// Tapered trailing wind-ribbon shader (fades smoothly from wingtip u=0 to tail u=1)
function createTrailRibbonMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: shared.uSandRim,
      uGlow: shared.uGlowColor,
      uIntensity: { value: 0.4 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uGlow;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float along = pow(1.0 - vUv.x, 1.45) * smoothstep(0.0, 0.08, vUv.x);
        float across = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        vec3 col = mix(uGlow * 1.2, uColor, vUv.x);
        float a = along * across * uIntensity;
        if (a < 0.008) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.82));
      }
    `,
  });
}

// Ground-hugging wake ribbon: carved twin sand rails OR crisp hand-drawn
// white-turquoise V foam wake when skimming the Oasis lagoon.
function createWakeMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSandLight: shared.uSandLight,
      uSandRim: shared.uSandRim,
      uSandShadow: shared.uSandShadow,
      uOasisShallow: shared.uOasisShallow,
      uOasisDeep: shared.uOasisDeep,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      attribute float aFade;
      attribute float aWater;
      varying vec2 vUv;
      varying float vFade;
      varying float vWater;
      void main() {
        vUv = uv;
        vFade = aFade;
        vWater = aWater;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSandLight;
      uniform vec3 uSandRim;
      uniform vec3 uSandShadow;
      uniform vec3 uOasisShallow;
      uniform vec3 uOasisDeep;
      varying vec2 vUv;
      varying float vFade;
      varying float vWater;

      void main() {
        if (vFade < 0.004) discard;
        float ax = abs(vUv.x - 0.5) * 2.0;
        float softEdge = smoothstep(1.0, 0.5, ax);
        // Sand: twin carved hover-groove rails with soft raised rims
        float rail = smoothstep(0.085, 0.0, abs(ax - 0.50)) + smoothstep(0.06, 0.0, abs(ax - 0.78)) * 0.6;
        float grain = 0.75 + 0.25 * sin(vUv.x * 61.0 + vUv.y * 170.0 + uTime * 1.4);
        vec3 sandCol = mix(uSandShadow, uSandRim, 0.35 + 0.42 * rail);
        sandCol = mix(sandCol, uSandLight, 0.26 * grain);
        float sandA = (0.08 + rail * 0.34 + 0.07 * grain * softEdge) * softEdge * vFade;

        // Water: organic painterly V foam waves springing from the hull and curling outward
        float along = vUv.y;
        float wob = sin(along * 9.0 + uTime * 1.1) * 0.045 + sin(along * 21.0 - uTime * 0.8 + ax * 5.0) * 0.022;
        float axw = ax + wob;
        float armPos1 = 0.30 + 0.44 * pow(along, 0.85) + 0.035 * sin(along * 8.0 + uTime * 0.9);
        float arm1 = exp(-pow((axw - armPos1) / 0.20, 2.0));
        float armPos2 = 0.10 + 0.30 * pow(along, 0.9);
        float arm2 = exp(-pow((axw - armPos2) / 0.15, 2.0)) * 0.6 * smoothstep(0.03, 0.35, along);
        float crestPhase = fract(along * 3.4 - axw * 1.55 + sin(along * 12.0 + axw * 2.5) * 0.22);
        float crest = smoothstep(0.0, 0.22, crestPhase) * (1.0 - smoothstep(0.26, 0.66, crestPhase));
        crest *= smoothstep(0.03, 0.20, axw) * (1.0 - smoothstep(0.72, 0.98, axw));
        float daub = 0.78 + 0.22 * sin(vUv.x * 41.0 + vUv.y * 83.0 + uTime * 1.6) * sin(vUv.y * 37.0 - ax * 9.0);
        float softEdgeW = 1.0 - smoothstep(0.62, 1.02, axw);
        float foam = clamp((arm1 * 0.92 + arm2 * 0.55 + crest * 0.42) * daub, 0.0, 1.0) * softEdgeW;
        vec3 waterCol = mix(uOasisShallow * 1.08, vec3(0.965, 1.0, 0.985), clamp(foam * 1.15, 0.0, 1.0));
        waterCol = mix(waterCol, uOasisDeep, (1.0 - foam) * 0.24);
        float waterA = clamp((foam * 0.78 + 0.14 * softEdgeW * (0.4 + 0.6 * arm1)) * vFade, 0.0, 0.9);
        waterA *= 1.0 - smoothstep(0.72, 1.04, axw);

        vec3 col = mix(sandCol, waterCol, vWater);
        float a = mix(sandA, waterA, vWater);
        if (a < 0.006) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
      }
    `,
  });
}

// Spray grains & glistening water droplets pool shader
function createSprayMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uSandLight: shared.uSandLight,
      uSandShadow: shared.uSandShadow,
      uOasisShallow: shared.uOasisShallow,
      uGlow: shared.uGlowColor,
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aLife;
      attribute float aWater;
      varying float vLife;
      varying float vWater;
      varying float vSoft;
      void main() {
        vLife = aLife;
        vWater = aWater;
        vec3 n = normalize(normalMatrix * normal);
        vSoft = clamp(n.z, 0.0, 1.0);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSandLight;
      uniform vec3 uSandShadow;
      uniform vec3 uOasisShallow;
      uniform vec3 uGlow;
      varying float vLife;
      varying float vWater;
      varying float vSoft;

      void main() {
        float life = clamp(vLife, 0.0, 1.0);
        if (life < 0.02) discard;
        float soft = smoothstep(0.06, 0.62, vSoft);
        float fade = smoothstep(0.0, 0.25, life) * mix(0.35, 1.0, life) * soft;
        vec3 sandCol = mix(uSandShadow, uSandLight, 0.45 + 0.4 * vSoft);
        float sparkle = 0.72 + 0.28 * sin(uTime * 24.0 + life * 36.0);
        vec3 waterCol = mix(uOasisShallow * 1.12, vec3(1.0, 1.0, 0.985), clamp(0.45 + 0.45 * vSoft + 0.12 * sparkle, 0.0, 1.0));
        waterCol += uGlow * 0.16 * sparkle * vSoft;
        vec3 col = mix(sandCol, waterCol, vWater);
        float a = fade * mix(0.78, 0.88, vWater);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
      }
    `,
  });
}

/**
 * Builds the Traveler's Hover-Sail Skiff, cloaked traveler with physics-driven
 * vermilion scarf, unfurling Moebius dual wings, hover-dust & wingtip trails,
 * and smooth spring-damped gliding/hovering physics.
 */
export function createPlayer(scene, shared, excludeFromOutlines) {
  const root = new THREE.Group();
  root.name = 'TravelerHoverSkiff';
  scene.add(root);

  // Inner tilted hull group (handles roll bank, slope pitch, hover bob)
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  // --- Palette-Synced Materials for Skiff & Traveler ---
  const resonanceU = { value: 0 };
  const spawnYaw = -0.24;

  const ceramicMat = createMoebiusMaterial(shared, {
    lightUniform: 'uStoneLight',
    shadowUniform: 'uStoneShadow',
    tint: '#fffaf0',
    rimStrength: 0.45,
    hatchMult: 0.65,
    gouacheStrength: 0.03,
  });
  const terracottaMat = createMoebiusMaterial(shared, {
    lightUniform: 'uTerracottaLight',
    shadowUniform: 'uTerracottaShadow',
    tint: '#f57658',
    rimStrength: 0.38,
    hatchMult: 0.65,
    doubleSided: true,
  });
  const crimsonMat = createMoebiusMaterial(shared, {
    lightUniform: 'uTerracottaLight',
    shadowUniform: 'uTerracottaShadow',
    tint: '#d13f2c',
    rimStrength: 0.4,
    hatchMult: 0.6,
    doubleSided: true,
  });
  const brassMat = createMoebiusMaterial(shared, {
    lightUniform: 'uBrassColor',
    shadowUniform: 'uTerracottaShadow',
    tint: '#ffefc7',
    rimStrength: 0.55,
    hatchMult: 0.45,
  });
  const hairMat = createMoebiusMaterial(shared, {
    lightUniform: 'uStoneShadow',
    shadowUniform: 'uInkColor',
    tint: '#b9a6c7',
    rimStrength: 0.3,
    hatchMult: 0.15,
    gouacheStrength: 0.04,
  });
  const parchmentMat = createMoebiusMaterial(shared, {
    lightUniform: 'uSandLight',
    shadowUniform: 'uSandShadow',
    tint: '#f4e6c8',
    rimStrength: 0.3,
    hatchMult: 0.5,
    gouacheStrength: 0.04,
  });
  const hoverGlowMat = createMoebiusMaterial(shared, {
    lightUniform: 'uGlowColor',
    shadowUniform: 'uTealAccent',
    emissive: 0.94,
    hatchMult: 0.0,
    rimStrength: 0.5,
  });

  // Fabric family (palette-lit, supports border trim, scarf stripes, resonance glow)
  const fabricTunic = createFabricMaterial(shared, {
    lightUniform: 'uStoneLight', shadowUniform: 'uStoneShadow', tint: '#fff6e6',
    trimUniform: 'uTerracottaLight', trimStart: 2.0, foldAmp: 0.06, mode: 0, resonanceUniform: resonanceU,
  });
  const fabricCloak = createFabricMaterial(shared, {
    lightUniform: 'uTealAccent', shadowUniform: 'uFoliageShadow', tint: '#ffffff',
    trimUniform: 'uTerracottaLight', trimStart: 0.88, foldAmp: 0.28, mode: 1, resonanceUniform: resonanceU,
  });
  const fabricCloakPlain = createFabricMaterial(shared, {
    lightUniform: 'uTealAccent', shadowUniform: 'uFoliageShadow', tint: '#eaf6f2',
    trimUniform: 'uTerracottaLight', trimStart: 2.0, foldAmp: 0.16, mode: 0, resonanceUniform: resonanceU,
  });
  const fabricScarf = createFabricMaterial(shared, {
    lightUniform: 'uTerracottaLight', shadowUniform: 'uTerracottaShadow', tint: '#ffffff',
    trimUniform: 'uBrassColor', trimStart: 0.0, foldAmp: 0.08, mode: 2, resonanceUniform: resonanceU,
  });
  const fabricLeather = createFabricMaterial(shared, {
    lightUniform: 'uTerracottaLight', shadowUniform: 'uTerracottaShadow', tint: '#a26a48',
    trimUniform: 'uBrassColor', trimStart: 2.0, foldAmp: 0.05, mode: 0, resonanceUniform: resonanceU,
  });
  const fabricCrimson = createFabricMaterial(shared, {
    lightUniform: 'uTerracottaLight', shadowUniform: 'uTerracottaShadow', tint: '#d8422d',
    trimUniform: 'uBrassColor', trimStart: 2.0, foldAmp: 0.05, mode: 0, resonanceUniform: resonanceU,
  });
  const fabricCanvas = createFabricMaterial(shared, {
    lightUniform: 'uStoneLight', shadowUniform: 'uStoneShadow', tint: '#f3e2bd',
    trimUniform: 'uTerracottaLight', trimStart: 2.0, foldAmp: 0.08, mode: 0, resonanceUniform: resonanceU,
  });

  const glassMat = createGlassMaterial(shared);
  glassMat.uniforms.uRes = resonanceU;
  const wingSailMat = createSailGlowMaterial(shared, { colorUniform: 'uGlowColor', baseOpacity: 0.94 });
  wingSailMat.uniforms.uRes = resonanceU;

  // --- Mesh / geometry helpers ---
  function part(parent, geo, mat, sid, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], opts = {}) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.userData.surfaceId = sid;
    if (opts.ink !== undefined) mesh.userData.inkScale = opts.ink;
    mesh.castShadow = opts.cast !== undefined ? opts.cast : true;
    mesh.receiveShadow = opts.receive !== undefined ? opts.receive : true;
    parent.add(mesh);
    return mesh;
  }

  function makeTube(parent, pts, radius, mat, sid, opts = {}) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const geo = new THREE.TubeGeometry(curve, opts.segs || 14, radius, opts.radial || 6, false);
    return part(parent, geo, mat, sid, [0, 0, 0], [0, 0, 0], [1, 1, 1], opts);
  }

  function makeStrut(parent, p0, p1, r0, r1, mat, sid, opts = {}) {
    const a = new THREE.Vector3(p0[0], p0[1], p0[2]);
    const b = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const mesh = part(parent, new THREE.CylinderGeometry(r1, r0, len, opts.radial || 8), mat, sid, [0, 0, 0], [0, 0, 0], [1, 1, 1], opts);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(_Y_AXIS, dir.normalize());
    return mesh;
  }

  // --- 1. Streamlined Ceramic Hover-Skiff Hull (nose points along -Z) ---
  const hullPts = [
    new THREE.Vector2(0.01, -2.55),
    new THREE.Vector2(0.32, -2.05),
    new THREE.Vector2(0.68, -1.25),
    new THREE.Vector2(0.84, -0.35),
    new THREE.Vector2(0.82, 0.65),
    new THREE.Vector2(0.64, 1.55),
    new THREE.Vector2(0.38, 2.05),
    new THREE.Vector2(0.01, 2.15),
  ];
  const hullGeo = new THREE.LatheGeometry(hullPts, 18);
  hullGeo.rotateX(Math.PI / 2);
  const hp = hullGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i);
    let y = hp.getY(i);
    const z = hp.getZ(i);
    y *= y > 0 ? 0.34 : 0.48;
    const prowLift = Math.pow(Math.max(0, -z / 2.55), 2.1) * 0.58;
    hp.setXYZ(i, x * 1.05, y + prowLift, z);
  }
  hullGeo.computeVertexNormals();
  part(hullGroup, hullGeo, ceramicMat, 0.21, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });

  // Vermilion side trim rails, brass carved panel seams & sculpted stabilizer fins
  for (const side of [-1, 1]) {
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.16, 0.42, -2.18),
      new THREE.Vector3(side * 0.80, 0.20, -0.75),
      new THREE.Vector3(side * 0.80, 0.16, 0.75),
      new THREE.Vector3(side * 0.44, 0.22, 1.85),
    ]);
    part(hullGroup, new THREE.TubeGeometry(railCurve, 20, 0.085, 6, false), terracottaMat, 0.34);

    makeTube(hullGroup, [
      [side * 0.20, 0.46, -2.02],
      [side * 0.66, 0.27, -1.20],
      [side * 0.84, 0.23, -0.30],
      [side * 0.82, 0.21, 0.75],
      [side * 0.55, 0.27, 1.75],
    ], 0.027, brassMat, 0.36, { segs: 20 });

    // Engraved ceramic panel inlay grooves along flank
    makeTube(hullGroup, [
      [side * 0.30, 0.14, -1.85],
      [side * 0.74, -0.02, -1.05],
      [side * 0.86, -0.04, -0.10],
      [side * 0.80, -0.02, 0.95],
    ], 0.02, terracottaMat, 0.35, { segs: 16 });

    part(hullGroup, new THREE.ConeGeometry(0.24, 1.15, 4), brassMat, 0.46, [side * 0.94, 0.08, 1.25], [0, side * -0.32, side * Math.PI * 0.46], [0.32, 1.0, 0.9]);

    // Ceramic heat-vent louvers
    for (let i = 0; i < 3; i++) {
      part(hullGroup, new THREE.BoxGeometry(0.035, 0.13, 0.20), i % 2 === 0 ? brassMat : terracottaMat, 0.56,
        [side * 0.79, 0.055, -0.28 + i * 0.24], [0, side * 0.12, side * 0.62]);
    }
  }

  // Brass keel strip
  makeTube(hullGroup, [
    [0, 0.16, -2.36],
    [0, -0.12, -1.92],
    [0, -0.34, -1.10],
    [0, -0.41, -0.20],
    [0, -0.40, 0.80],
    [0, -0.30, 1.70],
    [0, -0.14, 2.14],
  ], 0.052, brassMat, 0.37, { segs: 24 });

  // Recessed cockpit footwells with brass lips
  for (const side of [-1, 1]) {
    part(hullGroup, new THREE.BoxGeometry(0.30, 0.035, 0.56), brassMat, 0.39, [side * 0.28, 0.275, -0.43], [0.05, side * -0.05, 0]);
    part(hullGroup, new THREE.BoxGeometry(0.25, 0.045, 0.50), fabricLeather, 0.39, [side * 0.28, 0.292, -0.43], [0.05, side * -0.05, 0], [1, 1, 1], { cast: true });
    for (let i = 0; i < 4; i++) {
      part(hullGroup, new THREE.BoxGeometry(0.20, 0.012, 0.022), terracottaMat, 0.40, [side * 0.28, 0.318, -0.62 + i * 0.12], [0.05, side * -0.05, 0], [1, 1, 1], { cast: false, ink: 0.4 });
    }
  }

  // Ribbed saddle seat cushion + crimson woven runner
  part(hullGroup, new THREE.BoxGeometry(0.50, 0.10, 0.68), brassMat, 0.42, [0, 0.295, 0.34]);
  part(hullGroup, new THREE.BoxGeometry(0.46, 0.09, 0.64), fabricLeather, 0.42, [0, 0.345, 0.34], [0, 0, 0], [1, 1, 1], { cast: true });
  for (let i = 0; i < 5; i++) {
    const rib = part(hullGroup, new THREE.CylinderGeometry(0.078, 0.078, 0.42, 10), fabricLeather, 0.42,
      [0, 0.405 - (i === 0 || i === 4 ? 0.012 : 0), 0.07 + i * 0.135], [0, 0, Math.PI / 2], [1, 1, 1], { cast: true });
    for (const ex of [-0.205, 0.205]) {
      part(rib, new THREE.TorusGeometry(0.079, 0.012, 5, 12), terracottaMat, 0.43, [ex, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], { cast: false, ink: 0.38 });
    }
  }
  part(hullGroup, new THREE.BoxGeometry(0.16, 0.022, 0.62), fabricCrimson, 0.43, [0, 0.482, 0.34], [0, 0, 0], [1, 1, 1], { cast: true });

  // --- Sculpted brass bowsprit & gimbaled wind-chime lantern at prow ---
  part(hullGroup, new THREE.CylinderGeometry(0.035, 0.075, 1.05, 8), brassMat, 0.52, [0, 0.62, -2.55], [Math.PI * 0.38, 0, 0]);
  part(hullGroup, new THREE.TorusGeometry(0.16, 0.03, 7, 16), brassMat, 0.58, [0, 0.86, -3.00], [0.3, 0, 0]);

  const bowLanternPivot = new THREE.Group();
  bowLanternPivot.position.set(0, 0.90, -3.02);
  hullGroup.add(bowLanternPivot);
  part(bowLanternPivot, new THREE.TorusGeometry(0.05, 0.014, 6, 12), brassMat, 0.59, [0, -0.02, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
  part(bowLanternPivot, new THREE.CylinderGeometry(0.018, 0.022, 0.34, 6), brassMat, 0.59, [0, -0.19, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
  part(bowLanternPivot, new THREE.SphereGeometry(0.07, 10, 8), brassMat, 0.59, [0, -0.37, 0], [0, 0, 0], [1, 0.75, 1], [1, 1, 1], { cast: false, ink: 0.45 });
  const bowChimeLen = [0.24, 0.19, 0.21, 0.16];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    part(bowLanternPivot, new THREE.CylinderGeometry(0.012, 0.016, bowChimeLen[i], 6), brassMat, 0.6,
      [Math.cos(a) * 0.055, -0.44 - bowChimeLen[i] * 0.5, Math.sin(a) * 0.055], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.38 });
  }
  const bowLanternGem = part(bowLanternPivot, new THREE.OctahedronGeometry(0.095, 0), hoverGlowMat, 0.62, [0, -0.42, 0], [0, 0.4, 0], [1, 1.3, 1], { cast: false, ink: 0.5 });

  // --- Twin curved rear thruster bells & glowing rings ---
  const thrusterGlows = [];
  const rudderFlaps = [];
  for (const side of [-1, 1]) {
    part(hullGroup, new THREE.CylinderGeometry(0.18, 0.26, 0.52, 12), brassMat, 0.67, [side * 0.44, 0.04, 1.98], [Math.PI / 2, 0, 0]);
    const glowRing = part(hullGroup, new THREE.TorusGeometry(0.21, 0.06, 7, 18), hoverGlowMat, 0.71, [side * 0.44, 0.04, 2.24], [0, 0, 0], [1, 1, 1], { cast: false });
    thrusterGlows.push(glowRing);

    // Articulated twin tail rudder flaps (hinged at stern)
    const flapPivot = new THREE.Group();
    flapPivot.position.set(side * 0.52, 0.40, 1.58);
    hullGroup.add(flapPivot);
    part(flapPivot, new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), brassMat, 0.73, [0, 0.02, 0], [0, 0, Math.PI / 2], [1, 1, 1], { cast: false, ink: 0.5 });
    part(flapPivot, new THREE.BoxGeometry(0.055, 0.56, 0.62), terracottaMat, 0.74, [0, 0.20, 0.30], [0.08, 0, 0], [1, 1, 1], { cast: true });
    part(flapPivot, new THREE.BoxGeometry(0.065, 0.055, 0.64), brassMat, 0.74, [0, 0.47, 0.30], [0.08, 0, 0], [1, 1, 1], { cast: false, ink: 0.55 });
    part(flapPivot, new THREE.BoxGeometry(0.062, 0.07, 0.64), fabricCrimson, 0.74, [0, 0.05, 0.30], [0.08, 0, 0], [1, 1, 1], { cast: false, ink: 0.45 });
    rudderFlaps.push({ pivot: flapPivot, side });
  }

  // --- Rear saddlebags, canvas bedroll with brass buckles ---
  for (const side of [-1, 1]) {
    const bag = new THREE.Group();
    bag.position.set(side * 0.44, 0.40, 1.42);
    bag.rotation.y = side * 0.22;
    hullGroup.add(bag);
    part(bag, new THREE.BoxGeometry(0.24, 0.34, 0.44), fabricCanvas, 0.76, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
    part(bag, new THREE.BoxGeometry(0.26, 0.13, 0.46), fabricLeather, 0.76, [0, 0.13, 0], [0.06, 0, 0], [1, 1, 1], { cast: true });
    part(bag, new THREE.BoxGeometry(0.09, 0.20, 0.03), fabricLeather, 0.77, [0, 0.02, -0.235], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
    part(bag, new THREE.BoxGeometry(0.07, 0.06, 0.045), brassMat, 0.77, [0, 0.05, -0.25], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  }
  const bedroll = new THREE.Group();
  bedroll.position.set(0, 0.55, 1.76);
  hullGroup.add(bedroll);
  part(bedroll, new THREE.CylinderGeometry(0.135, 0.135, 0.88, 14), fabricCanvas, 0.78, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], { cast: true });
  for (const sx of [-0.26, 0.26]) {
    part(bedroll, new THREE.TorusGeometry(0.137, 0.02, 6, 16), fabricLeather, 0.78, [sx, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], { cast: false, ink: 0.45 });
    part(bedroll, new THREE.BoxGeometry(0.06, 0.07, 0.03), brassMat, 0.78, [sx, -0.03, -0.135], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  }
  for (const sx of [-0.445, 0.445]) {
    part(bedroll, new THREE.TorusGeometry(0.1, 0.026, 6, 14), fabricCrimson, 0.78, [sx, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], { cast: false, ink: 0.45 });
    part(bedroll, new THREE.CircleGeometry(0.098, 12), fabricCanvas, 0.78, [sx * 1.004, 0, 0], [0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0], [1, 1, 1], { cast: false });
  }

  // --- Hover ring emitters + 4 flexing suspension struts / pistons ---
  const hoverRingFront = part(hullGroup, new THREE.TorusGeometry(0.55, 0.06, 8, 26), hoverGlowMat, 0.79, [0, -0.52, -0.78], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false });
  const hoverRingRear = part(hullGroup, new THREE.TorusGeometry(0.64, 0.065, 8, 26), hoverGlowMat, 0.81, [0, -0.52, 0.85], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false });
  const strutMoving = [];
  const strutDefs = [
    [-0.5, -0.72], [0.5, -0.72],
    [-0.58, 0.86], [0.58, 0.86],
  ];
  for (const [sx, sz] of strutDefs) {
    part(hullGroup, new THREE.CylinderGeometry(0.095, 0.075, 0.22, 10), brassMat, 0.82, [sx, -0.28, sz], [0, 0, 0], [1, 1, 1], { cast: true });
    part(hullGroup, new THREE.TorusGeometry(0.098, 0.018, 6, 14), terracottaMat, 0.82, [sx, -0.185, sz], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
    const moving = new THREE.Group();
    moving.position.set(sx, -0.24, sz);
    hullGroup.add(moving);
    part(moving, new THREE.CylinderGeometry(0.042, 0.036, 0.34, 8), ceramicMat, 0.83, [0, -0.16, 0], [0, 0, 0], [1, 1, 1], { cast: true });
    // Glowing cerulean coil emitter rings wrapped around piston rod
    for (let c = 0; c < 3; c++) {
      part(moving, new THREE.TorusGeometry(0.115 - c * 0.012, 0.028, 6, 16), hoverGlowMat, 0.83, [0, -0.10 - c * 0.065, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false });
    }
    // Brass piston collar
    part(moving, new THREE.TorusGeometry(0.06, 0.02, 6, 14), brassMat, 0.83, [0, -0.325, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
    strutMoving.push(moving);
  }

  // --- Articulated brass steering tiller & compass instrument pod ---
  part(hullGroup, new THREE.CylinderGeometry(0.05, 0.085, 0.46, 10), brassMat, 0.86, [0, 0.86, -0.57], [0.12, 0, 0], [1, 1, 1], { cast: true });
  part(hullGroup, new THREE.TorusGeometry(0.095, 0.025, 6, 16), terracottaMat, 0.86, [0, 0.63, -0.54], [Math.PI / 2 + 0.1, 0, 0], [1, 1, 1], { cast: false, ink: 0.55 });

  const tillerPivot = new THREE.Group();
  tillerPivot.position.set(0, 1.07, -0.54);
  hullGroup.add(tillerPivot);
  part(tillerPivot, new THREE.SphereGeometry(0.06, 10, 8), brassMat, 0.87, [0, 0.0, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.55 });
  part(tillerPivot, new THREE.CylinderGeometry(0.028, 0.034, 0.25, 8), brassMat, 0.87, [0, 0.01, 0.12], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: true });
  part(tillerPivot, new THREE.CylinderGeometry(0.028, 0.028, 0.42, 8), brassMat, 0.87, [0, 0.02, 0.235], [0, 0, Math.PI / 2], [1, 1, 1], { cast: true });
  for (const side of [-1, 1]) {
    part(tillerPivot, new THREE.CylinderGeometry(0.038, 0.038, 0.115, 10), fabricLeather, 0.87, [side * 0.165, 0.02, 0.235], [0, 0, Math.PI / 2], [1, 1, 1], { cast: true, ink: 0.55 });
    part(tillerPivot, new THREE.SphereGeometry(0.046, 10, 8), brassMat, 0.87, [side * 0.24, 0.02, 0.235], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
  }
  part(tillerPivot, new THREE.OctahedronGeometry(0.048, 0), hoverGlowMat, 0.88, [0, 0.06, 0.235], [0, 0.3, 0], [1, 1.25, 1], { cast: false, ink: 0.45 });

  // Compass pod (tilted face toward the traveler; needle tracks world North)
  const compassGroup = new THREE.Group();
  compassGroup.position.set(0, 1.16, -0.66);
  compassGroup.rotation.x = 0.72;
  hullGroup.add(compassGroup);
  part(compassGroup, new THREE.CylinderGeometry(0.065, 0.05, 0.10, 10), brassMat, 0.89, [0, -0.075, 0], [0, 0, 0], [1, 1, 1], { cast: true });
  part(compassGroup, new THREE.CylinderGeometry(0.118, 0.108, 0.055, 18), brassMat, 0.89, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
  part(compassGroup, new THREE.TorusGeometry(0.122, 0.018, 6, 20), terracottaMat, 0.89, [0, 0.004, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
  part(compassGroup, new THREE.CircleGeometry(0.094, 22), ceramicMat, 0.89, [0, 0.031, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.38 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    part(compassGroup, new THREE.BoxGeometry(i % 2 === 0 ? 0.022 : 0.012, 0.006, 0.02), brassMat, 0.89,
      [Math.sin(a) * 0.072, 0.036, Math.cos(a) * 0.072], [0, a, 0], [1, 1, 1], { cast: false, ink: 0.36 });
  }
  const compassNeedle = new THREE.Group();
  compassNeedle.position.set(0, 0.043, 0);
  compassGroup.add(compassNeedle);
  part(compassNeedle, new THREE.SphereGeometry(0.018, 8, 6), brassMat, 0.9, [0, 0, 0], [0, 0, 0], [1, 0.7, 1], { cast: false, ink: 0.36 });
  part(compassNeedle, new THREE.ConeGeometry(0.022, 0.10, 4), crimsonMat, 0.9, [0, 0, -0.05], [-Math.PI / 2, 0, 0], [1, 1, 0.35], { cast: false, ink: 0.36 });
  part(compassNeedle, new THREE.ConeGeometry(0.018, 0.075, 4), brassMat, 0.9, [0, 0, 0.04], [Math.PI / 2, 0, 0], [1, 1, 0.35], { cast: false, ink: 0.36 });
  part(compassGroup, new THREE.SphereGeometry(0.094, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), glassMat, 0.9, [0, 0.04, 0], [0, 0, 0], [1, 0.52, 1], { cast: false, ink: 0.34 });

  // --- Swinging stern brass lantern on a curved aft hook ---
  makeTube(hullGroup, [
    [0, 0.44, 1.92],
    [0, 0.70, 2.02],
    [0, 0.90, 2.02],
    [0, 1.00, 1.86],
  ], 0.032, brassMat, 0.91, { segs: 14 });
  const sternLanternPivot = new THREE.Group();
  sternLanternPivot.position.set(0, 0.98, 1.86);
  hullGroup.add(sternLanternPivot);
  part(sternLanternPivot, new THREE.TorusGeometry(0.045, 0.013, 6, 12), brassMat, 0.91, [0, -0.02, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  part(sternLanternPivot, new THREE.CylinderGeometry(0.014, 0.018, 0.30, 6), brassMat, 0.91, [0, -0.18, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  part(sternLanternPivot, new THREE.ConeGeometry(0.12, 0.09, 8), brassMat, 0.92, [0, -0.35, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
  part(sternLanternPivot, new THREE.CylinderGeometry(0.085, 0.085, 0.22, 8), brassMat, 0.92, [0, -0.50, 0], [0, 0, 0], [0.55, 1, 0.55], { cast: false, ink: 0.5 });
  const sternLanternCore = part(sternLanternPivot, new THREE.OctahedronGeometry(0.105, 0), hoverGlowMat, 0.93, [0, -0.50, 0], [0, 0.5, 0], [1, 1.35, 1], { cast: false, ink: 0.55 });
  part(sternLanternPivot, new THREE.CylinderGeometry(0.10, 0.075, 0.05, 8), brassMat, 0.92, [0, -0.64, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
  part(sternLanternPivot, new THREE.SphereGeometry(0.028, 8, 6), brassMat, 0.92, [0, -0.69, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.36 });

  // --- 2. Articulated Segmented Moebius Dual Glider Wings ---
  const wingPivots = [];
  const wingTipAnchors = [];
  for (const side of [-1, 1]) {
    // Brass mechanical hinge knuckles at wing root
    for (let k = 0; k < 3; k++) {
      part(hullGroup, new THREE.CylinderGeometry(0.068, 0.068, 0.15, 10), brassMat, 0.84,
        [side * 0.64, 0.34, 0.03 + k * 0.14], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: true, ink: 0.75 });
      part(hullGroup, new THREE.TorusGeometry(0.07, 0.016, 6, 14), terracottaMat, 0.84,
        [side * 0.64, 0.34, 0.03 + k * 0.14], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
    }

    const pivot = new THREE.Group();
    pivot.position.set(side * 0.62, 0.34, 0.15);
    hullGroup.add(pivot);

    const sparPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 1.15, 0.18, 0.18),
      new THREE.Vector3(side * 2.25, 0.34, 0.52),
      new THREE.Vector3(side * 2.85, 0.44, 0.86),
    ];
    const sparCurve = new THREE.CatmullRomCurve3(sparPts);
    part(pivot, new THREE.TubeGeometry(sparCurve, 18, 0.06, 7, false), brassMat, 0.85 + side * 0.02);
    // Glowing leading-edge filament
    part(pivot, new THREE.TubeGeometry(sparCurve, 18, 0.026, 5, false), hoverGlowMat, 0.86, [0, 0.045, -0.022], [0, 0, 0], [1, 1, 1], { cast: false });

    // Exact trailing-edge point for a given span fraction (shared by spars & sail)
    const chordAt = (t) => 1.25 * (1.0 - t * 0.55) * (0.45 + Math.sin(t * Math.PI * 0.85) * 0.72);
    const ribEndAt = (t) => {
      const p = sparCurve.getPoint(t);
      return new THREE.Vector3(p.x * 0.94, p.y - 0.08, p.z + chordAt(t));
    };

    // 5 radiating jointed feather spars — every tip lands exactly on the sail edge
    const featherFracs = [0.14, 0.3, 0.48, 0.66, 0.84];
    for (let fi = 0; fi < featherFracs.length; fi++) {
      const frac = featherFracs[fi];
      const p0 = sparCurve.getPoint(frac);
      const ribEnd = ribEndAt(frac);
      const mid = new THREE.Vector3((p0.x + ribEnd.x) * 0.5, (p0.y + ribEnd.y) * 0.5 + 0.022, (p0.z + ribEnd.z) * 0.5);
      const ribCurve = new THREE.QuadraticBezierCurve3(p0, mid, ribEnd);
      part(pivot, new THREE.TubeGeometry(ribCurve, 7, fi === 0 ? 0.030 : 0.024, 5, false), brassMat, 0.88);
      part(pivot, new THREE.SphereGeometry(0.044, 8, 6), brassMat, 0.88, [p0.x, p0.y, p0.z], [0, 0, 0], [1, 0.8, 1], { cast: false, ink: 0.7 });
      part(pivot, new THREE.SphereGeometry(0.022, 6, 5), hoverGlowMat, 0.88, [ribEnd.x, ribEnd.y, ribEnd.z], [0, 0, 0], [1, 1, 1], { cast: false });
    }

    // Scalloped bat/bird-wing sail membrane: trailing edge threads through every spar tip,
    // bowing gracefully inward between them for classic Arzach aerodynamic bays.
    const bayFracs = [0.0, ...featherFracs, 1.0];
    const subSegs = 4;
    const sailRows = [];
    for (let b = 0; b < bayFracs.length - 1; b++) {
      const eA = ribEndAt(bayFracs[b]);
      const eB = ribEndAt(bayFracs[b + 1]);
      for (let sp = b === 0 ? 0 : 1; sp <= subSegs; sp++) {
        const u = sp / subSegs;
        const t = THREE.MathUtils.lerp(bayFracs[b], bayFracs[b + 1], u);
        const lead = sparCurve.getPoint(t);
        const edge = eA.clone().lerp(eB, u);
        const scallop = 1 - 0.30 * Math.sin(Math.PI * u);
        const trail = lead.clone().lerp(edge, scallop);
        sailRows.push({ t, lead, trail });
      }
    }
    const sPos = [];
    const sUv = [];
    const sIdx = [];
    for (let r = 0; r < sailRows.length; r++) {
      const { t, lead, trail } = sailRows[r];
      const mid = lead.clone().lerp(trail, 0.5);
      mid.y += 0.055;
      sPos.push(lead.x, lead.y, lead.z);
      sPos.push(mid.x, mid.y, mid.z);
      sPos.push(trail.x, trail.y, trail.z);
      sUv.push(t, 0, t, 0.5, t, 1);
    }
    for (let r = 0; r < sailRows.length - 1; r++) {
      const k = r * 3;
      sIdx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
      sIdx.push(k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
    }
    const sailGeo = new THREE.BufferGeometry();
    sailGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    sailGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
    sailGeo.setIndex(sIdx);
    sailGeo.computeVertexNormals();
    const sailMesh = new THREE.Mesh(sailGeo, wingSailMat);
    sailMesh.frustumCulled = false;
    pivot.add(sailMesh);
    excludeFromOutlines.push(sailMesh);

    // Scalloped vermilion trailing-edge piping tracing the membrane rim
    {
      const edgePts = sailRows.map((r) => new THREE.Vector3(r.trail.x, r.trail.y + 0.004, r.trail.z + 0.008));
      const edgeCurve = new THREE.CatmullRomCurve3(edgePts);
      part(pivot, new THREE.TubeGeometry(edgeCurve, 36, 0.021, 5, false), terracottaMat, 0.87, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
    }

    // Translucent trailing feathered edge ribbons
    const tipObj = new THREE.Object3D();
    tipObj.position.copy(sparPts[3]);
    pivot.add(tipObj);
    wingTipAnchors.push(tipObj);
    wingPivots.push({ pivot, side, sailMesh });
  }

  // ==========================================================================
  // 3. Cloaked Desert Traveler — fully articulated close-up protagonist
  // ==========================================================================
  const rider = new THREE.Group();
  rider.position.set(0, 0.36, 0.12);
  hullGroup.add(rider);

  // Legs (bent riding pose, knees tucked & boots seated smoothly inside the cockpit footwells)
  for (const side of [-1, 1]) {
    makeStrut(rider, [side * 0.14, 0.46, 0.02], [side * 0.24, 0.225, -0.30], 0.084, 0.072, fabricLeather, 0.415, { radial: 8, cast: true });
    part(rider, new THREE.SphereGeometry(0.080, 10, 8), brassMat, 0.415, [side * 0.24, 0.215, -0.305], [0, 0, 0], [1, 0.9, 1], { cast: true, ink: 0.7 });
    makeStrut(rider, [side * 0.245, 0.20, -0.31], [side * 0.25, -0.015, -0.42], 0.07, 0.058, fabricLeather, 0.415, { radial: 8, cast: true });
    part(rider, new THREE.BoxGeometry(0.128, 0.095, 0.28), fabricLeather, 0.415, [side * 0.25, -0.048, -0.50], [0.05, 0, 0], [1, 1, 1], { cast: true });
    part(rider, new THREE.SphereGeometry(0.06, 8, 6), brassMat, 0.415, [side * 0.25, -0.05, -0.63], [0, 0, 0], [1, 0.8, 1], { cast: false, ink: 0.6 });
  }

  // Slim draped under-skirt (tucked beneath the poncho; covers hips & saddle)
  {
    const skirtPts = [
      new THREE.Vector2(0.235, 0.46),
      new THREE.Vector2(0.30, 0.34),
      new THREE.Vector2(0.335, 0.18),
      new THREE.Vector2(0.30, 0.02),
    ];
    part(rider, new THREE.LatheGeometry(skirtPts, 28), fabricCloakPlain, 0.41, [0, 0, 0], [0, 0, 0], [1, 1, 1.02], { cast: true, ink: 0.8 });
  }

  // --- Articulated torso hierarchy ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.50, 0);
  rider.add(torsoGroup);
  const TORSO_BASE_Y = 0.50;

  // Pelvis wrap
  part(torsoGroup, new THREE.SphereGeometry(0.222, 14, 10), fabricLeather, 0.44, [0, -0.025, 0], [0, 0, 0], [1, 0.72, 0.9], { cast: true });

  // Sculpted inner tunic (linen) — elongated +12% for a sleek nomadic silhouette,
  // bottom tucked up inside the poncho so it never pokes out beneath the hem.
  {
    const tunicPts = [
      new THREE.Vector2(0.178, -0.02),
      new THREE.Vector2(0.194, 0.08),
      new THREE.Vector2(0.182, 0.24),
      new THREE.Vector2(0.216, 0.42),
      new THREE.Vector2(0.242, 0.56),
      new THREE.Vector2(0.216, 0.65),
      new THREE.Vector2(0.132, 0.72),
    ];
    part(torsoGroup, new THREE.LatheGeometry(tunicPts, 20), fabricTunic, 0.42, [0, 0, 0], [0, 0, 0], [1, 1, 0.84], { cast: true });
  }

  // Buckled leather chest harness — crossing straps + brass buckle
  makeTube(torsoGroup, [
    [-0.205, 0.635, -0.01], [-0.122, 0.52, -0.185], [0.0, 0.40, -0.212],
    [0.10, 0.25, -0.17], [0.20, 0.095, -0.06],
  ], 0.024, fabricLeather, 0.45, { segs: 18, cast: true, ink: 0.6 });
  makeTube(torsoGroup, [
    [0.205, 0.635, -0.01], [0.122, 0.52, -0.185], [0.0, 0.40, -0.212],
    [-0.10, 0.25, -0.17], [-0.20, 0.095, -0.06],
  ], 0.024, fabricLeather, 0.45, { segs: 18, cast: true, ink: 0.6 });
  part(torsoGroup, new THREE.BoxGeometry(0.09, 0.09, 0.032), brassMat, 0.46, [0, 0.40, -0.222], [0, 0, 0.78], [1, 1, 1], { cast: false, ink: 0.5 });
  part(torsoGroup, new THREE.BoxGeometry(0.046, 0.046, 0.04), fabricCrimson, 0.46, [0, 0.40, -0.226], [0, 0, 0.78], [1, 1, 1], { cast: false, ink: 0.4 });

  // Diagonal satchel strap + hip satchel
  makeTube(torsoGroup, [
    [0.20, 0.655, -0.02], [0.112, 0.52, -0.198], [-0.05, 0.335, -0.214],
    [-0.195, 0.15, -0.112], [-0.228, 0.08, 0.06],
  ], 0.03, fabricLeather, 0.45, { segs: 22, cast: true, ink: 0.6 });
  const satchel = new THREE.Group();
  satchel.position.set(-0.248, 0.035, 0.09);
  satchel.rotation.set(0.08, 0.35, 0.12);
  torsoGroup.add(satchel);
  part(satchel, new THREE.BoxGeometry(0.11, 0.27, 0.29), fabricCanvas, 0.47, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
  part(satchel, new THREE.BoxGeometry(0.125, 0.105, 0.30), fabricLeather, 0.47, [-0.015, 0.105, 0], [0, 0, 0], [1, 1, 1], { cast: true });
  part(satchel, new THREE.BoxGeometry(0.03, 0.06, 0.07), brassMat, 0.47, [-0.08, 0.06, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });

  // Waist utility belt, brass buckle, pouches
  part(torsoGroup, new THREE.TorusGeometry(0.212, 0.04, 8, 22), fabricLeather, 0.48, [0, 0.085, 0], [Math.PI / 2, 0, 0], [1, 1, 0.84], { cast: true });
  part(torsoGroup, new THREE.BoxGeometry(0.108, 0.08, 0.034), brassMat, 0.48, [0, 0.085, -0.203], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
  part(torsoGroup, new THREE.BoxGeometry(0.056, 0.048, 0.042), fabricCrimson, 0.48, [0, 0.085, -0.206], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  for (const side of [-1, 1]) {
    const pouch = part(torsoGroup, new THREE.BoxGeometry(0.11, 0.13, 0.088), fabricLeather, 0.48,
      [side * 0.168, 0.03, -0.138], [0, side * 0.55, 0], [1, 1, 1], { cast: true });
    part(pouch, new THREE.SphereGeometry(0.022, 8, 6), brassMat, 0.48, [0, 0.025, -0.048], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.36 });
  }

  // Rolled parchment map scroll tube on belt (with brass end caps)
  const scroll = new THREE.Group();
  scroll.position.set(0.19, 0.10, 0.155);
  scroll.rotation.set(0.38, 0.25, 1.12);
  torsoGroup.add(scroll);
  part(scroll, new THREE.CylinderGeometry(0.052, 0.052, 0.42, 12), parchmentMat, 0.49, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true, ink: 0.6 });
  for (const yy of [-0.215, 0.215]) {
    part(scroll, new THREE.CylinderGeometry(0.058, 0.058, 0.05, 12), brassMat, 0.49, [0, yy, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.45 });
    part(scroll, new THREE.TorusGeometry(0.058, 0.012, 6, 14), brassMat, 0.49, [0, yy * 0.9, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  }
  part(scroll, new THREE.TorusGeometry(0.056, 0.015, 6, 14), fabricLeather, 0.49, [0, 0.06, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
  part(scroll, new THREE.TorusGeometry(0.056, 0.015, 6, 14), fabricLeather, 0.49, [0, -0.08, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });

  // --- Articulated arms with pauldrons, bracers & gloved hands ---
  const arms = {};
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.29, 0.585, 0.01);
    torsoGroup.add(shoulder);

    part(shoulder, new THREE.SphereGeometry(0.086, 12, 9), fabricTunic, 0.47, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
    part(shoulder, new THREE.CapsuleGeometry(0.068, 0.214, 4, 9), fabricTunic, 0.47, [0, -0.175, 0], [0, 0, 0], [1, 1, 1], { cast: true });

    // Layered brass shoulder pauldron plates with engraved trim & rivets
    const pauldron = new THREE.Group();
    pauldron.position.set(side * 0.015, 0.055, 0.0);
    shoulder.add(pauldron);
    const plateGeo = new THREE.SphereGeometry(0.185, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
    part(pauldron, plateGeo, brassMat, 0.48, [0, 0, 0], [0, 0, side * -0.18], [1.06, 0.64, 1.06], { cast: true });
    part(pauldron, new THREE.SphereGeometry(0.152, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), brassMat, 0.48,
      [side * 0.055, -0.04, 0.01], [0.1, 0, side * -0.34], [1.0, 0.5, 1.0], { cast: true, ink: 0.6 });
    part(pauldron, new THREE.TorusGeometry(0.19, 0.017, 6, 20), terracottaMat, 0.48, [0, -0.012, 0], [Math.PI / 2, 0, side * -0.18], [1.06, 1, 1.06], { cast: false, ink: 0.5 });
    part(pauldron, new THREE.TorusGeometry(0.125, 0.013, 6, 16), terracottaMat, 0.48, [side * 0.03, 0.045, 0], [Math.PI / 2, 0, 0], [1.06, 1, 1.06], { cast: false, ink: 0.42 });
    for (let r = 0; r < 3; r++) {
      const a = -0.6 + r * 0.6;
      part(pauldron, new THREE.SphereGeometry(0.02, 6, 5), crimsonMat, 0.48, [Math.sin(a) * 0.14, 0.085, Math.cos(a) * 0.14], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.32 });
    }

    // Forearm with leather bracer & brass rings
    const forearm = new THREE.Group();
    forearm.position.set(0, -0.35, 0);
    shoulder.add(forearm);
    part(forearm, new THREE.SphereGeometry(0.066, 10, 8), fabricLeather, 0.47, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
    part(forearm, new THREE.CapsuleGeometry(0.056, 0.204, 4, 9), fabricLeather, 0.47, [0, -0.158, 0], [0, 0, 0], [1, 1, 1], { cast: true });
    for (const yy of [-0.06, -0.155, -0.25]) {
      part(forearm, new THREE.TorusGeometry(0.062, 0.014, 6, 14), brassMat, 0.47, [0, yy, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
    }
    // Sleeve cuff
    part(forearm, new THREE.TorusGeometry(0.07, 0.024, 6, 14), fabricTunic, 0.47, [0, -0.015, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.6 });

    // Gloved hand with curled fingers
    const hand = new THREE.Group();
    hand.position.set(0, -0.32, 0);
    forearm.add(hand);
    part(hand, new THREE.SphereGeometry(0.06, 10, 8), fabricLeather, 0.47, [0, -0.025, 0], [0, 0, 0], [1.0, 0.9, 1.18], { cast: true });
    for (let f = 0; f < 4; f++) {
      const fx = -0.04 + f * 0.027;
      part(hand, new THREE.CapsuleGeometry(0.0155, 0.045, 3, 6), fabricLeather, 0.47,
        [fx, -0.062, -0.036], [1.15, 0, 0], [1, 1, 1], { cast: false, ink: 0.36 });
      part(hand, new THREE.SphereGeometry(0.018, 6, 5), brassMat, 0.47, [fx, -0.072, -0.072], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.32 });
    }
    part(hand, new THREE.CapsuleGeometry(0.018, 0.04, 3, 6), fabricLeather, 0.47,
      [side * -0.055, -0.035, -0.028], [0.5, 0, side * 0.85], [1, 1, 1], { cast: false, ink: 0.36 });
    part(hand, new THREE.TorusGeometry(0.048, 0.013, 6, 12), brassMat, 0.47, [0, -0.012, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.36 });

    arms[side] = { shoulder, forearm, hand, pauldron };
  }

  // --- Neck cowl & scarf anchor ---
  part(torsoGroup, new THREE.TorusGeometry(0.182, 0.07, 8, 18), fabricCrimson, 0.46, [0, 0.668, 0.01], [Math.PI / 2 - 0.08, 0, 0], [1, 1, 0.92], { cast: true });
  part(torsoGroup, new THREE.TorusGeometry(0.142, 0.048, 7, 16), fabricCrimson, 0.46, [0, 0.722, 0.015], [Math.PI / 2 + 0.1, 0, 0], [1, 1, 0.9], { cast: true });

  // Scarf shoulder anchor point (child of torso back, right behind the red collar)
  const scarfAnchor = new THREE.Object3D();
  scarfAnchor.position.set(0, 0.64, 0.175);
  torsoGroup.add(scarfAnchor);

  // --- Articulated head hierarchy ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.715, -0.01);
  torsoGroup.add(headGroup);
  const HEAD_BASE_Y = 0.715;

  part(headGroup, new THREE.CylinderGeometry(0.082, 0.098, 0.15, 10), fabricLeather, 0.5, [0, 0.03, 0], [0, 0, 0], [1, 1, 1], { cast: true });

  // Dark hair cap / head form
  part(headGroup, new THREE.SphereGeometry(0.20, 16, 12), hairMat, 0.5, [0, 0.20, 0.012], [0, 0, 0], [1, 1.02, 1], { cast: true, ink: 0.6 });

  // Ceramic-ivory Moebius explorer half-mask
  part(headGroup, new THREE.SphereGeometry(0.195, 18, 14), ceramicMat, 0.51, [0, 0.175, -0.035], [0, 0, 0], [0.96, 0.86, 0.95], { cast: true });
  // Mask center ridge, brow circlet, forehead rune & cheek vents
  part(headGroup, new THREE.BoxGeometry(0.02, 0.135, 0.024), brassMat, 0.51, [0, 0.125, -0.213], [0.1, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });
  part(headGroup, new THREE.TorusGeometry(0.186, 0.015, 6, 22), brassMat, 0.51, [0, 0.305, 0.008], [Math.PI / 2 + 0.05, 0, 0], [1, 1, 1], { cast: false, ink: 0.5 });
  part(headGroup, new THREE.OctahedronGeometry(0.032, 0), brassMat, 0.51, [0, 0.272, -0.188], [0.2, 0, 0], [1, 1.45, 0.45], { cast: false, ink: 0.36 });
  for (const side of [-1, 1]) {
    for (let v = 0; v < 3; v++) {
      part(headGroup, new THREE.BoxGeometry(0.062, 0.012, 0.022), terracottaMat, 0.51,
        [side * 0.098, 0.075 + v * 0.024, -0.176 + v * 0.008], [0.1, side * -0.5, side * 0.18], [1, 1, 1], { cast: false, ink: 0.34 });
    }
  }

  // Recessed brass-rimmed aviator goggles with turquoise-amber lenses
  for (const side of [-1, 1]) {
    part(headGroup, new THREE.TorusGeometry(0.067, 0.017, 8, 20), brassMat, 0.52, [side * 0.088, 0.225, -0.178], [0, 0, 0], [1, 1, 1], { cast: true, ink: 0.55 });
    part(headGroup, new THREE.SphereGeometry(0.06, 16, 12), glassMat, 0.52, [side * 0.088, 0.225, -0.186], [0, 0, 0], [1, 1, 0.42], { cast: false, ink: 0.34 });
    part(headGroup, new THREE.CylinderGeometry(0.022, 0.026, 0.05, 8), brassMat, 0.52, [side * 0.162, 0.226, -0.155], [0, 0, Math.PI / 2], [1, 1, 1], { cast: false, ink: 0.4 });
    // Goggle strap running around the head
    part(headGroup, new THREE.BoxGeometry(0.11, 0.032, 0.02), fabricLeather, 0.52, [side * 0.186, 0.228, -0.06], [0, side * -0.82, 0], [1, 1, 1], { cast: false, ink: 0.38 });
  }
  part(headGroup, new THREE.BoxGeometry(0.06, 0.022, 0.028), brassMat, 0.52, [0, 0.228, -0.192], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.4 });
  part(headGroup, new THREE.TorusGeometry(0.2, 0.018, 6, 22), fabricLeather, 0.52, [0, 0.228, 0.008], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.42 });

  // --- Iconic curved tall pointed Moebius explorer hat ---
  part(headGroup, new THREE.TorusGeometry(0.30, 0.056, 8, 22), terracottaMat, 0.53, [0, 0.365, 0.02], [Math.PI / 2 - 0.13, 0, 0], [1, 1, 1], { cast: true });
  const hatCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.40, 0.02),
    new THREE.Vector3(0, 0.72, 0.08),
    new THREE.Vector3(0, 0.94, 0.30),
    new THREE.Vector3(0, 1.00, 0.60),
  ]);
  {
    const hatGeo = new THREE.TubeGeometry(hatCurve, 18, 0.23, 12, false);
    const hatPos = hatGeo.attributes.position;
    for (let i = 0; i < hatPos.count; i++) {
      const y = hatPos.getY(i);
      const t = Math.max(0, Math.min(1, (y - 0.40) / 0.60));
      const cp = hatCurve.getPoint(t);
      const shrink = Math.max(0.06, 1.0 - t * 0.94);
      hatPos.setXYZ(i, cp.x + (hatPos.getX(i) - cp.x) * shrink, cp.y + (hatPos.getY(i) - cp.y) * shrink, cp.z + (hatPos.getZ(i) - cp.z) * shrink);
    }
    hatGeo.computeVertexNormals();
    part(headGroup, hatGeo, terracottaMat, 0.53, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true });
  }
  // Stitched hatband, brass crescent pin
  part(headGroup, new THREE.TorusGeometry(0.222, 0.036, 8, 20), fabricLeather, 0.54, [0, 0.445, 0.02], [Math.PI / 2 - 0.1, 0, 0], [1, 1, 1], { cast: true, ink: 0.6 });
  for (let i = 0; i < 5; i++) {
    const a = -0.6 + i * 0.3;
    part(headGroup, new THREE.SphereGeometry(0.016, 6, 5), brassMat, 0.54, [Math.sin(a) * 0.224, 0.45, 0.02 - Math.cos(a) * 0.224], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.3 });
  }
  part(headGroup, new THREE.TorusGeometry(0.046, 0.014, 6, 14, Math.PI * 1.32), brassMat, 0.54, [0.13, 0.47, -0.168], [0.1, -0.55, 0.75], [1, 1, 1], { cast: false, ink: 0.34 });
  part(headGroup, new THREE.SphereGeometry(0.018, 6, 5), crimsonMat, 0.54, [0.14, 0.47, -0.18], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.3 });

  // --- Animated Multi-Layer Pleated Poncho / Cloak (custom cloth ripple) ---
  const CLOAK_ROWS = 11;
  const CLOAK_COLS = 32;
  const cloakVertsCount = (CLOAK_ROWS + 1) * (CLOAK_COLS + 1);
  const cloakRestPos = new Float32Array(cloakVertsCount * 3);
  const cloakThetaArr = new Float32Array(cloakVertsCount);
  const cloakTArr = new Float32Array(cloakVertsCount);
  const cloakPosArr = new Float32Array(cloakVertsCount * 3);
  const cloakUvArr = new Float32Array(cloakVertsCount * 2);
  const cloakIdx = [];
  {
    let vi = 0;
    for (let j = 0; j <= CLOAK_ROWS; j++) {
      const t = j / CLOAK_ROWS;
      for (let i = 0; i <= CLOAK_COLS; i++) {
        const theta = (i / CLOAK_COLS) * Math.PI * 2;
        // Sleek sculpted A-line: close at the collar/shoulders, flaring gently to a slim hem
        const rx = THREE.MathUtils.lerp(0.205, 0.46, Math.pow(t, 1.02));
        const rz = THREE.MathUtils.lerp(0.175, 0.375, Math.pow(t, 1.02));
        const pleat = 1 + (0.095 * Math.sin(theta * 9) + 0.028 * Math.sin(theta * 18 + 0.7)) * Math.pow(t, 1.25);
        const x = Math.sin(theta) * rx * pleat;
        const z = Math.cos(theta) * rz * pleat;
        let y = THREE.MathUtils.lerp(0.655, -0.30, Math.pow(t, 1.06));
        y += t * t * (0.15 * Math.max(0, Math.cos(theta)) - 0.055 * Math.max(0, -Math.cos(theta)));
        cloakRestPos[vi * 3 + 0] = x;
        cloakRestPos[vi * 3 + 1] = y;
        cloakRestPos[vi * 3 + 2] = z;
        cloakPosArr[vi * 3 + 0] = x;
        cloakPosArr[vi * 3 + 1] = y;
        cloakPosArr[vi * 3 + 2] = z;
        cloakThetaArr[vi] = theta;
        cloakTArr[vi] = t;
        cloakUvArr[vi * 2 + 0] = i / CLOAK_COLS;
        cloakUvArr[vi * 2 + 1] = t;
        vi++;
      }
    }
    for (let j = 0; j < CLOAK_ROWS; j++) {
      for (let i = 0; i < CLOAK_COLS; i++) {
        const a = j * (CLOAK_COLS + 1) + i;
        const b = a + 1;
        const c = a + CLOAK_COLS + 1;
        const d = c + 1;
        cloakIdx.push(a, c, b, b, c, d);
      }
    }
  }
  const cloakGeo = new THREE.BufferGeometry();
  cloakGeo.setAttribute('position', new THREE.BufferAttribute(cloakPosArr, 3));
  cloakGeo.setAttribute('uv', new THREE.BufferAttribute(cloakUvArr, 2));
  cloakGeo.setIndex(cloakIdx);
  cloakGeo.computeVertexNormals();
  const ponchoMesh = part(torsoGroup, cloakGeo, fabricCloak, 0.41, [0, 0, 0], [0, 0, 0], [1, 1, 1], { cast: true, ink: 0.75 });
  ponchoMesh.frustumCulled = false;

  // --- 4. Physics Chains: scarf, hair, hat tassels, chimes, lanterns ---
  const chains = [];
  const pendulums = [];

  const _chA = new THREE.Vector3();
  const _chB = new THREE.Vector3();
  const _chC = new THREE.Vector3();
  const _chWind = new THREE.Vector3();
  const _chPerp = new THREE.Vector3();
  const _chDir = new THREE.Vector3();
  const _tipPos = new THREE.Vector3();

  function addChain(opts) {
    const {
      anchor, nodeCount, segLen, segLenEnd = null, widthStart, widthEnd,
      mat, surfaceId = 0.9, inkScale = 0.9, gravity = 7.0, damping = 0.988,
      windScale = 0.8, flutter = 1.0, flutterFreq = 5.0, flutterPhase = 0,
      beads = [], beadMat = brassMat, beadRadius = 0.028, tip = null, initDir = null,
      kind = 'ribbon', tailAnchors = null, seedStyle = 'drape',
    } = opts;

    const nodes = [];
    const prev = [];
    const segs = [];
    anchor.getWorldPosition(_chA);
    if (initDir) _chDir.set(initDir[0], initDir[1], initDir[2]);
    else _chDir.set(Math.sin(spawnYaw) * 0.6, -0.5, Math.cos(spawnYaw) * 0.6);
    _chDir.normalize();
    for (let i = 0; i < nodeCount; i++) {
      const sl = segLenEnd !== null ? THREE.MathUtils.lerp(segLen, segLenEnd, i / Math.max(1, nodeCount - 1)) : segLen;
      segs.push(sl);
      const dist = i === 0 ? 0 : segs.slice(0, i).reduce((a, b) => a + b, 0);
      const p = new THREE.Vector3(_chA.x + _chDir.x * dist, _chA.y + _chDir.y * dist, _chA.z + _chDir.z * dist);
      nodes.push(p);
      prev.push(p.clone());
    }

    const verts = new Float32Array(nodeCount * 2 * 3);
    const uvs = new Float32Array(nodeCount * 2 * 2);
    const idx = [];
    for (let i = 0; i < nodeCount; i++) {
      const t = i / (nodeCount - 1);
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = t;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = t;
      if (i < nodeCount - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.userData.surfaceId = surfaceId;
    mesh.userData.inkScale = inkScale;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    scene.add(mesh);

    const beadMeshes = beads.map((bi) => {
      const bm = new THREE.Mesh(new THREE.SphereGeometry(beadRadius, 8, 6), beadMat);
      tag(bm, surfaceId);
      bm.userData.inkScale = 0.34;
      bm.castShadow = false;
      scene.add(bm);
      return { mesh: bm, index: bi };
    });

    if (tip) { tip.userData.inkScale = 0.34; scene.add(tip); }

    const chain = {
      anchor, nodes, prev, segs, nodeCount, widthStart, widthEnd, mat,
      gravity, damping, windScale, flutter, flutterFreq, flutterPhase,
      mesh, geo, verts, beads: beadMeshes, tip, kind, tailAnchors, seedStyle,
    };
    chains.push(chain);
    return chain;
  }

  // Re-seed one chain gracefully behind its anchor with exact per-segment spacing.
  // Used at startup and whenever a teleport / huge jump is detected (no stretched wires!).
  function seedChain(c, aftX, aftZ, rightX, rightZ) {
    c.anchor.getWorldPosition(_chA);
    const n = c.nodeCount;
    const style = c.seedStyle;
    // Anchor offset for winding charms / tassels is their own anchor point;
    // scarf locks dead onto the collar behind the red cowl.
    let x = _chA.x, y = _chA.y, z = _chA.z;
    c.nodes[0].set(x, y, z);
    c.prev[0].set(x, y, z);
    for (let i = 1; i < n; i++) {
      const sl = c.segs[i];
      const t = i / (n - 1);
      let dx, dy, dz;
      if (style === 'drape') {
        dx = aftX * 0.14; dy = -1.0; dz = aftZ * 0.14;
      } else if (style === 'hair') {
        const droop = 0.92 - 0.40 * t;
        const aftW = 0.26 + 0.42 * t;
        dx = aftX * aftW; dy = -droop; dz = aftZ * aftW;
      } else if (style === 'tail') {
        dx = aftX * 0.95; dy = -0.42 + 0.16 * t; dz = aftZ * 0.95;
      } else {
        // scarf: supple calligraphic S-wave streaming aft and gently down
        const wave = Math.sin(t * Math.PI * 2.4 + c.flutterPhase) * 0.30;
        const droop = 0.42 * (1 - t) + 0.05;
        dx = aftX + rightX * wave; dy = -droop; dz = aftZ + rightZ * wave;
      }
      const len = Math.hypot(dx, dy, dz) || 1;
      x += (dx / len) * sl;
      y += (dy / len) * sl;
      z += (dz / len) * sl;
      c.nodes[i].set(x, y, z);
      c.prev[i].set(x, y, z);
    }
    // Pin node 0 exactly on the anchor for this frame
    c.nodes[0].copy(_chA);
    c.prev[0].copy(_chA);
  }

  // Public + internal full reset: re-seeds every Verlet chain and wing trail.
  function resetChains() {
    root.updateMatrixWorld(true);
    const yaw = state.yaw;
    const aftX = Math.sin(yaw), aftZ = Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    for (let i = 0; i < chains.length; i++) {
      const c = chains[i];
      if (c.kind === 'tail') continue;
      seedChain(c, aftX, aftZ, rightX, rightZ);
    }
    // Split swallowtail ends ride on the freshly seeded scarf tip
    const sEnd = scarfChain.nodes[SCARF_NODES - 1];
    const sPrev = scarfChain.nodes[SCARF_NODES - 2];
    _chB.subVectors(sEnd, sPrev);
    if (_chB.lengthSq() < 1e-9) _chB.set(aftX, 0, aftZ);
    _chB.normalize();
    _chC.crossVectors(_chB, _Y_AXIS);
    if (_chC.lengthSq() < 1e-5) _chC.set(rightX, 0, rightZ);
    else _chC.normalize();
    for (let t = 0; t < 2; t++) {
      const sgn = t === 0 ? -1 : 1;
      scarfTailAnchors[t].position.copy(sEnd).addScaledVector(_chC, 0.068 * sgn);
      seedChain(scarfTailChains[t], aftX, aftZ, rightX, rightZ);
    }
    // Wingtip wind ribbons snap cleanly to the tips
    for (let t = 0; t < 2; t++) {
      wingTipAnchors[t].getWorldPosition(_tipPos);
      for (let i = 0; i < TRAIL_POINTS; i++) wingTrails[t].pts[i].copy(_tipPos);
    }
  }

  root.updateMatrixWorld(true);

  const scarfSegLen = 0.205;
  const SCARF_NODES = 18;
  const scarfChain = addChain({
    anchor: scarfAnchor, nodeCount: SCARF_NODES, segLen: scarfSegLen, segLenEnd: 0.185,
    widthStart: 0.23, widthEnd: 0.085, mat: fabricScarf, surfaceId: 0.92, inkScale: 0.6,
    gravity: 3.0, damping: 0.982, windScale: 1.0, flutter: 1.9, flutterFreq: 5.2,
    kind: 'scarf', seedStyle: 'scarf',
  });

  // Virtual anchors for the split swallowtail scarf ends
  const scarfTailAnchors = [new THREE.Object3D(), new THREE.Object3D()];
  for (let t = 0; t < 2; t++) {
    scarfTailAnchors[t].position.set(0, -100, 0);
    scene.add(scarfTailAnchors[t]);
  }
  scarfChain.tailAnchors = scarfTailAnchors;
  const scarfTailChains = [0, 1].map((t) => addChain({
    anchor: scarfTailAnchors[t], nodeCount: 4, segLen: 0.115, segLenEnd: 0.10,
    widthStart: 0.07, widthEnd: 0.022, mat: fabricScarf, surfaceId: 0.92, inkScale: 0.55,
    gravity: 3.0, damping: 0.982, windScale: 1.0, flutter: 1.7, flutterFreq: 5.8, flutterPhase: t * 1.7,
    kind: 'tail', seedStyle: 'tail',
  }));
  // 7 slender wind-blown hair locks emerging beneath the hat rim (total ~0.51-0.65 m):
  // gravity-led so they drape down over the collar and trail softly aft — never stiff needles.
  const hairAngles = [-2.15, -1.45, -0.75, 0.0, 0.75, 1.45, 2.15];
  const hairChains = hairAngles.map((a, i) => {
    const anchor = new THREE.Object3D();
    const ax = Math.sin(a) * 0.19;
    const az = Math.cos(a) * 0.19 + 0.02;
    anchor.position.set(ax, 0.295 + 0.015 * Math.cos(a), az);
    headGroup.add(anchor);
    return addChain({
      anchor, nodeCount: 6, segLen: 0.118 + (i % 4) * 0.016, segLenEnd: 0.085 + (i % 2) * 0.01,
      widthStart: 0.05 + (i % 3) * 0.006, widthEnd: 0.011, mat: hairMat, surfaceId: 0.55, inkScale: 0.38,
      gravity: 7.4, damping: 0.984, windScale: 0.34 + (i % 3) * 0.04, flutter: 0.55 + (i % 2) * 0.2,
      flutterFreq: 4.6 + (i % 4) * 0.5, flutterPhase: i * 0.9, seedStyle: 'hair',
    });
  });

  // Braided crimson cord tassels with golden beads dangling from the hat tip
  const tasselChains = [];
  for (const side of [-1, 1]) {
    const anchor = new THREE.Object3D();
    const cp = hatCurve.getPoint(side < 0 ? 0.84 : 0.93);
    anchor.position.set(cp.x + side * 0.028, cp.y - 0.015, cp.z);
    headGroup.add(anchor);
    tasselChains.push(addChain({
      anchor, nodeCount: 6, segLen: 0.078, segLenEnd: 0.070,
      widthStart: 0.058, widthEnd: 0.04, mat: fabricCrimson, surfaceId: 0.56, inkScale: 0.38,
      gravity: 10.5, damping: 0.98, windScale: 0.42, flutter: 0.6, flutterFreq: 5.8,
      flutterPhase: side * 1.1, beads: [1, 3, 5], beadMat: brassMat, beadRadius: 0.027, seedStyle: 'drape',
    }));
  }

  // Tiny swinging bell charm at the curled hat tip
  const hatBellAnchor = new THREE.Object3D();
  {
    const tipP = hatCurve.getPoint(1.0);
    hatBellAnchor.position.set(tipP.x, tipP.y + 0.015, tipP.z + 0.01);
    headGroup.add(hatBellAnchor);
  }
  const hatBellTip = new THREE.Group();
  const hatChimeGlow = part(hatBellTip, new THREE.OctahedronGeometry(0.045, 0), hoverGlowMat, 0.6, [0, -0.085, 0], [0, 0.5, 0], [1, 1.2, 1], { cast: false, ink: 0.34 });
  part(hatBellTip, new THREE.TorusGeometry(0.032, 0.01, 6, 12), brassMat, 0.6, [0, -0.008, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.34 });
  part(hatBellTip, new THREE.SphereGeometry(0.055, 10, 8), brassMat, 0.6, [0, -0.085, 0], [0, 0, 0], [1, 1.18, 1], { cast: false, ink: 0.34 });
  part(hatBellTip, new THREE.TorusGeometry(0.052, 0.012, 6, 14), crimsonMat, 0.6, [0, -0.132, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.3 });
  part(hatBellTip, new THREE.SphereGeometry(0.018, 6, 5), terracottaMat, 0.6, [0, -0.155, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.3 });
  addChain({
    anchor: hatBellAnchor, nodeCount: 3, segLen: 0.066, widthStart: 0.024, widthEnd: 0.016,
    mat: fabricCrimson, surfaceId: 0.6, inkScale: 0.38, gravity: 10.0, damping: 0.98, windScale: 0.45,
    flutter: 0.6, flutterFreq: 6.6, tip: hatBellTip, seedStyle: 'drape',
  });

  // Belt-hung brass wind-chime charm (right hip, swinging with acceleration & banking)
  const beltChimeAnchor = new THREE.Object3D();
  beltChimeAnchor.position.set(0.228, 0.07, 0.05);
  torsoGroup.add(beltChimeAnchor);
  const beltChimeTip = new THREE.Group();
  const beltChimeGlow = part(beltChimeTip, new THREE.OctahedronGeometry(0.036, 0), hoverGlowMat, 0.61, [0, -0.085, 0], [0, 0.3, 0], [1, 1.25, 1], { cast: false, ink: 0.32 });
  part(beltChimeTip, new THREE.CylinderGeometry(0.052, 0.046, 0.02, 12), brassMat, 0.61, [0, -0.014, 0], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.36 });
  part(beltChimeTip, new THREE.TorusGeometry(0.052, 0.01, 6, 14), terracottaMat, 0.61, [0, -0.006, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { cast: false, ink: 0.32 });
  const chimeTubes = [
    [0.0, 0.17, 0.0, 0.0], [-0.03, 0.12, 0.012, -0.2], [0.03, 0.14, -0.008, 0.18],
  ];
  for (const [cx, clen, cz, tilt] of chimeTubes) {
    part(beltChimeTip, new THREE.CylinderGeometry(0.012, 0.014, clen, 6), brassMat, 0.61,
      [cx, -0.03 - clen * 0.5, cz], [0, 0, tilt], [1, 1, 1], { cast: false, ink: 0.32 });
  }
  part(beltChimeTip, new THREE.SphereGeometry(0.026, 8, 6), brassMat, 0.61, [0, -0.215, 0.012], [0, 0, 0], [1, 1, 1], { cast: false, ink: 0.32 });
  addChain({
    anchor: beltChimeAnchor, nodeCount: 5, segLen: 0.06, widthStart: 0.022, widthEnd: 0.014,
    mat: fabricCrimson, surfaceId: 0.61, inkScale: 0.38, gravity: 10.0, damping: 0.98, windScale: 0.5,
    flutter: 0.6, flutterFreq: 6.2, tip: beltChimeTip, seedStyle: 'drape',
  });

  // --- 5. Twin Wingtip Translucent Wind-Stream Ribbon Trails ---
  const TRAIL_POINTS = 26;
  const trailMat = createTrailRibbonMaterial(shared);
  const wingTrails = [0, 1].map(() => {
    const pts = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3(18, 12, 126));
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array(TRAIL_POINTS * 2 * 3);
    const uvs = new Float32Array(TRAIL_POINTS * 2 * 2);
    const idx = [];
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const t = i / (TRAIL_POINTS - 1);
      uvs[i * 4 + 0] = t;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = t;
      uvs[i * 4 + 3] = 1;
      if (i < TRAIL_POINTS - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, trailMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    excludeFromOutlines.push(mesh);
    return { pts, geo, verts, mesh };
  });

  // --- 6. Hover Sand-Dust / Foam Puff Pool (wake + landing ring burst) ---
  const DUST_COUNT = 72;
  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uSandLight: shared.uSandRim,
      uOasisCol: shared.uOasisShallow,
      uOpacity: { value: 0.45 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aLife;
      attribute float aWater;
      varying float vLife;
      varying float vWater;
      varying float vSoft;
      void main() {
        vLife = aLife;
        vWater = aWater;
        vec3 n = normalize(normalMatrix * normal);
        vSoft = clamp(n.z, 0.0, 1.0);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSandLight;
      uniform vec3 uOasisCol;
      varying float vLife;
      varying float vWater;
      varying float vSoft;
      void main() {
        float soft = smoothstep(0.04, 0.62, vSoft);
        float alpha = sin(clamp(vLife, 0.0, 1.0) * 3.14159) * mix(0.46, 0.32, vWater) * soft;
        if (alpha < 0.01) discard;
        vec3 waterCol = mix(uOasisCol * 1.1, vec3(0.97, 1.0, 0.99), 0.45 + 0.3 * vSoft);
        vec3 col = mix(uSandLight, waterCol, vWater);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const dustGeo = new THREE.SphereGeometry(0.42, 12, 9);
  const dustLifeArr = new Float32Array(DUST_COUNT);
  const dustWaterArr = new Float32Array(DUST_COUNT);
  dustGeo.setAttribute('aLife', new THREE.InstancedBufferAttribute(dustLifeArr, 1));
  dustGeo.setAttribute('aWater', new THREE.InstancedBufferAttribute(dustWaterArr, 1));
  const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, DUST_COUNT);
  dustInst.frustumCulled = false;
  scene.add(dustInst);
  excludeFromOutlines.push(dustInst);

  const dustPool = Array.from({ length: DUST_COUNT }, () => ({
    pos: new THREE.Vector3(0, -100, 0),
    vel: new THREE.Vector3(),
    age: 99,
    maxAge: 0.9,
    isWater: 0,
    size: 1.0,
  }));
  let dustCursor = 0;

  function spawnDust(x, y, z, vx, vy, vz, isWater, maxAge, size) {
    if (vfxSystem) return;
    const p = dustPool[dustCursor];
    dustCursor = (dustCursor + 1) % DUST_COUNT;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.isWater = isWater ? 1 : 0;
    p.size = size;
  }

  // --- 6b. Directional Sand Spray Grains & Sparkling Water Droplets ---
  const SPRAY_COUNT = 64;
  const sprayMat = createSprayMaterial(shared);
  const sprayGeo = new THREE.SphereGeometry(0.068, 9, 7);
  const sprayLifeArr = new Float32Array(SPRAY_COUNT);
  const sprayWaterArr = new Float32Array(SPRAY_COUNT);
  sprayGeo.setAttribute('aLife', new THREE.InstancedBufferAttribute(sprayLifeArr, 1));
  sprayGeo.setAttribute('aWater', new THREE.InstancedBufferAttribute(sprayWaterArr, 1));
  const sprayInst = new THREE.InstancedMesh(sprayGeo, sprayMat, SPRAY_COUNT);
  sprayInst.frustumCulled = false;
  scene.add(sprayInst);
  excludeFromOutlines.push(sprayInst);

  const sprayPool = Array.from({ length: SPRAY_COUNT }, () => ({
    pos: new THREE.Vector3(0, -100, 0),
    vel: new THREE.Vector3(),
    age: 99,
    maxAge: 0.8,
    isWater: 0,
    size: 1.0,
    groundY: -100,
  }));
  let sprayCursor = 0;

  function spawnSpray(x, y, z, vx, vy, vz, isWater, maxAge, size, groundY) {
    const p = sprayPool[sprayCursor];
    sprayCursor = (sprayCursor + 1) % SPRAY_COUNT;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.isWater = isWater ? 1 : 0;
    p.size = size;
    p.groundY = groundY;
  }

  // --- 6c. Ground-Hugging Sand-Rail / V-Foam Wake Ribbon (32 segments) ---
  const WAKE_SEGS = 32;
  const wakeSamples = [];
  const wakeMat = createWakeMaterial(shared);
  const wakeGeo = new THREE.BufferGeometry();
  const wakeVerts = new Float32Array(WAKE_SEGS * 2 * 3);
  const wakeUvs = new Float32Array(WAKE_SEGS * 2 * 2);
  const wakeFadeArr = new Float32Array(WAKE_SEGS * 2);
  const wakeWaterArr = new Float32Array(WAKE_SEGS * 2);
  const wakeIdx = [];
  for (let i = 0; i < WAKE_SEGS; i++) {
    const v = i / (WAKE_SEGS - 1);
    wakeUvs[i * 4 + 0] = 0;
    wakeUvs[i * 4 + 1] = v;
    wakeUvs[i * 4 + 2] = 1;
    wakeUvs[i * 4 + 3] = v;
    if (i < WAKE_SEGS - 1) {
      const k = i * 2;
      wakeIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakeVerts, 3));
  wakeGeo.setAttribute('uv', new THREE.BufferAttribute(wakeUvs, 2));
  wakeGeo.setAttribute('aFade', new THREE.BufferAttribute(wakeFadeArr, 1));
  wakeGeo.setAttribute('aWater', new THREE.BufferAttribute(wakeWaterArr, 1));
  wakeGeo.setIndex(wakeIdx);
  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.frustumCulled = false;
  wakeMesh.renderOrder = 2;
  scene.add(wakeMesh);
  excludeFromOutlines.push(wakeMesh);
  let wakeAccum = 0;

  // Capture every procedural hull + rider child so the V3 rigged assets can
  // cleanly replace them while leaving this procedural build as the fallback.
  const proceduralHullChildren = [...hullGroup.children];

  // --- 7. Player Kinetic State & Controls ---
  // Curated Emerald Oasis Overlook: frames V3 Hero + Skiff + Arched Bridge + Umbrella Trees + Sanctuary
  const spawnX = 65.5;
  const spawnZ = 103.5;
  const spawnY = getTerrainHeight(spawnX, spawnZ) + 1.45;

  const state = {
    locomotionMode: 'skiff', surfaceType: 'grass',
    parkedSkiffPos: new THREE.Vector3(), parkedSkiffYaw: 0, distToSkiff: 0, recallingSkiff: false,
    position: new THREE.Vector3(spawnX, spawnY, spawnZ),
    velocity: new THREE.Vector3(0, 0, 0),
    yaw: spawnYaw,
    onBridge: false,
    roll: 0,
    pitch: 0,
    speed: 0,
    altitude: 1.5,
    isGrounded: true,
    isGliding: false,
    isBoosting: false,
    inUpdraft: false,
    wingDeploy: 0,
    pulseTimer: 0,
    pulseActive: false,
    pulseOrigin: new THREE.Vector3(0, -100, 0),
    zone: 'dunes',
    // Exposed aerodynamic gust data for foliage.js / npcs.js
    justLanded: false,
    impactStrength: 0,
    justPulsed: false,
    overWater: false,
    turnRate: 0,
    forwardDir: new THREE.Vector3(-Math.sin(spawnYaw), 0, -Math.cos(spawnYaw)),
  };

  // Internal animation / feedback state
  let landedHold = 0;
  let pulsedHold = 0;
  let gestureT = 0;
  let landingComp = 0;
  let landingCompVel = 0;
  let airborneExt = 0;
  let steerVis = 0;
  let turnRateSmooth = 0;
  let dustSpawnTimer = 0;
  let sprayAccum = 0;
  let prevYaw = state.yaw;
  const prevVel = new THREE.Vector3();
  const accelSmooth = new THREE.Vector3();

  // V3 rigged hero + Simoon skiff attachment state (null = procedural fallback active)
  let v3State = null;
  let lastV3AnimElapsed = -Infinity;
  const _v3Euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const _v3Quat = new THREE.Quaternion();
  const _v3Vec = new THREE.Vector3();

  root.position.copy(state.position);
  root.rotation.y = state.yaw;
  root.updateMatrixWorld(true);

  // Pre-seed all chains & wing trails neatly behind the traveler
  resetChains();

  // Input state
  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
    boost: false,
  };
  let jumpJustPressed = false;

  // Camera orbit state
  const camState = {
    orbitYaw: state.yaw,
    orbitPitch: 0.24,
    distance: 15.5,
    isDragging: false,
    lastMouseX: 0,
    lastMouseY: 0,
    idleSinceDrag: 5.0,
    currentPos: new THREE.Vector3(56.5, spawnY + 5.2, 117.5),
    currentLook: new THREE.Vector3(81.5, 4.4, 86.0),
    currentFov: 52,
  };

  const pressed = new Set();
  function setKey(code, down) {
    if (code === 'KeyF' || code === 'KeyG') {
      if (!down) pressed.delete(code);
      else if (!pressed.has(code)) {
        pressed.add(code);
        return code === 'KeyF' ? toggleDismount() : recallSkiff();
      }
    }
    if (code === 'KeyW' || code === 'ArrowUp') keys.forward = down;
    if (code === 'KeyS' || code === 'ArrowDown') keys.backward = down;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = down;
    if (code === 'KeyD' || code === 'ArrowRight') keys.right = down;
    if (code === 'Space') {
      if (down && !keys.jump) jumpJustPressed = true;
      keys.jump = down;
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') keys.boost = down;
  }

  function clearKeys() {
    pressed.clear();
    keys.forward = keys.backward = keys.left = keys.right = keys.jump = keys.boost = false;
    jumpJustPressed = false;
  }

  function triggerPulse() {
    state.pulseActive = true;
    state.pulseTimer = 0.001;
    state.pulseOrigin.copy(state.position);
    state.justPulsed = true;
    pulsedHold = 0.95;
    gestureT = 0.0001;
    shared.uPulseOrigin.value.copy(state.position);
    shared.uPulseRadius.value = 0.5;
    shared.uPulseStrength.value = 1.0;
  }

  // --- Physics chain stepping ---
  function stepChain(c, dt, elapsed) {
    c.anchor.getWorldPosition(_chA);
    const n = c.nodeCount;
    const nodes = c.nodes;
    const prev = c.prev;

    // Teleport / huge-jump guard: if the anchor jumped more than 1.8 m in one frame,
    // re-seed the entire chain neatly behind it instead of stretching into a wire.
    const jdx = _chA.x - nodes[0].x;
    const jdy = _chA.y - nodes[0].y;
    const jdz = _chA.z - nodes[0].z;
    if (jdx * jdx + jdy * jdy + jdz * jdz > 3.24) {
      const yaw = state.yaw;
      seedChain(c, Math.sin(yaw), Math.cos(yaw), Math.cos(yaw), -Math.sin(yaw));
    }

    nodes[0].copy(_chA);
    prev[0].copy(_chA);

    const d = Math.min(dt, 1 / 30);
    const d2 = d * d;

    for (let i = 1; i < n; i++) {
      const cur = nodes[i];
      const pv = prev[i];
      const t = i / (n - 1);
      const fl = Math.sin(elapsed * (c.flutterFreq + c.flutterFreq * 0.12 * state.speed) - i * 0.78 + c.flutterPhase) * c.flutter * (0.3 + t);
      const fl2 = Math.cos(elapsed * c.flutterFreq * 0.71 - i * 0.52 + c.flutterPhase) * c.flutter * 0.35 * (0.3 + t);
      const ax = _chWind.x * c.windScale + _chPerp.x * fl + _chPerp.z * fl2 * 0.5;
      const ay = _chWind.y * c.windScale - c.gravity + fl * 0.3 * t;
      const az = _chWind.z * c.windScale + _chPerp.z * fl - _chPerp.x * fl2 * 0.5;
      _chB.copy(cur);
      cur.x += (cur.x - pv.x) * c.damping + ax * d2;
      cur.y += (cur.y - pv.y) * c.damping + ay * d2;
      cur.z += (cur.z - pv.z) * c.damping + az * d2;
      pv.copy(_chB);
    }

    // 4 Gauss-Seidel relaxation passes: every consecutive pair is pulled to exact segLen
    for (let iter = 0; iter < 4; iter++) {
      nodes[0].copy(_chA);
      for (let i = 1; i < n; i++) {
        const cur = nodes[i];
        const pr = nodes[i - 1];
        _chB.subVectors(cur, pr);
        const len = _chB.length();
        if (len > 1e-5) {
          _chB.multiplyScalar(c.segs[i] / len);
          cur.copy(pr).add(_chB);
        } else {
          cur.copy(pr);
          cur.y -= c.segs[i];
        }
      }
      nodes[0].copy(_chA);
    }
    // Hard clamp pass — guarantees no segment can EVER exceed segLen (zero stretched wires)
    for (let i = 1; i < n; i++) {
      const cur = nodes[i];
      const pr = nodes[i - 1];
      _chB.subVectors(cur, pr);
      const len = _chB.length();
      const sl = c.segs[i];
      if (len > sl) {
        _chB.multiplyScalar(sl / len);
        cur.copy(pr).add(_chB);
      } else if (len < 1e-5) {
        cur.copy(pr);
        cur.y -= sl;
      }
    }
    nodes[0].copy(_chA);

    // Rebuild ribbon geometry
    const verts = c.verts;
    for (let i = 0; i < n; i++) {
      const cur = nodes[i];
      const next = nodes[Math.min(n - 1, i + 1)];
      const pv = nodes[Math.max(0, i - 1)];
      _chB.subVectors(next, pv);
      if (_chB.lengthSq() < 1e-9) _chB.set(0, 0, 1);
      _chB.normalize();
      _chC.crossVectors(_chB, _Y_AXIS);
      if (_chC.lengthSq() < 1e-5) _chC.set(1, 0, 0);
      else _chC.normalize();
      const t = i / (n - 1);
      const halfW = THREE.MathUtils.lerp(c.widthStart, c.widthEnd, Math.pow(t, 0.85)) * 0.5;
      const idx = i * 6;
      verts[idx + 0] = cur.x - _chC.x * halfW;
      verts[idx + 1] = cur.y - _chC.y * halfW;
      verts[idx + 2] = cur.z - _chC.z * halfW;
      verts[idx + 3] = cur.x + _chC.x * halfW;
      verts[idx + 4] = cur.y + _chC.y * halfW;
      verts[idx + 5] = cur.z + _chC.z * halfW;
    }
    c.geo.attributes.position.needsUpdate = true;
    c.geo.computeVertexNormals();

    // Beads riding the chain nodes
    for (const bead of c.beads) {
      bead.mesh.position.copy(nodes[bead.index]);
    }
    // Hanging tip object (align local -Y with chain direction)
    if (c.tip) {
      const last = nodes[n - 1];
      const pv = nodes[n - 2];
      _chB.subVectors(last, pv);
      if (_chB.lengthSq() < 1e-9) _chB.set(0, -1, 0);
      _chB.normalize();
      c.tip.position.copy(last);
      c.tip.quaternion.setFromUnitVectors(_DOWN_VEC, _chB);
    }

    // Scarf tail split anchors follow the last scarf node
    if (c.kind === 'scarf' && c.tailAnchors) {
      const last = nodes[n - 1];
      const pv = nodes[n - 2];
      _chB.subVectors(last, pv);
      if (_chB.lengthSq() < 1e-9) _chB.set(0, 0, 1);
      _chB.normalize();
      _chC.crossVectors(_chB, _Y_AXIS);
      if (_chC.lengthSq() < 1e-5) _chC.set(1, 0, 0);
      else _chC.normalize();
      c.tailAnchors[0].position.copy(last).addScaledVector(_chC, -0.068);
      c.tailAnchors[1].position.copy(last).addScaledVector(_chC, 0.068);
    }
  }

  // --- Poncho hem cloth ripple ---
  const _cloakPos = new THREE.Vector3();
  function updatePoncho(dt, elapsed, windLX, windLZ, jumpBillow) {
    const spd = state.speed;
    const boostAmt = state.isBoosting ? 1 : 0;
    const arr = cloakPosArr;
    for (let vi = 0; vi < cloakVertsCount; vi++) {
      const t = cloakTArr[vi];
      if (t < 0.001) {
        arr[vi * 3 + 0] = cloakRestPos[vi * 3 + 0];
        arr[vi * 3 + 1] = cloakRestPos[vi * 3 + 1];
        arr[vi * 3 + 2] = cloakRestPos[vi * 3 + 2];
        continue;
      }
      const theta = cloakThetaArr[vi];
      const rX = Math.sin(theta);
      const rZ = Math.cos(theta);
      const w = Math.pow(t, 1.5);
      const gust = Math.sin(elapsed * 3.3 + theta * 2.0 + t * 3.5) * 0.6 + Math.sin(elapsed * 5.2 - theta * 3.0 + t * 5.0) * 0.4;
      const sideWave = Math.sin(elapsed * 4.4 + theta * 2.0 + t * 4.0) * (0.035 + spd * 0.004) * w;
      const billow = (0.06 + spd * 0.008 + boostAmt * 0.20 + jumpBillow * 0.62) * w;
      const stream = (0.08 + spd * 0.016 + boostAmt * 0.28) * w;
      arr[vi * 3 + 0] = cloakRestPos[vi * 3 + 0] + rX * (billow + gust * 0.07 * w) + windLX * 0.07 * w + sideWave * rZ;
      arr[vi * 3 + 1] = cloakRestPos[vi * 3 + 1] + Math.abs(gust) * 0.05 * w + jumpBillow * 0.15 * w * (0.5 + 0.5 * rZ) - (1 - w) * 0.0;
      arr[vi * 3 + 2] = cloakRestPos[vi * 3 + 2] + rZ * (billow + gust * 0.07 * w) + stream * 0.58 * w + windLZ * 0.07 * w - sideWave * rX;
    }
    cloakGeo.attributes.position.needsUpdate = true;
    cloakGeo.computeVertexNormals();
  }

  // --- Landing event: suspension slam + radial ring burst of 14 puffs ---
  function triggerLanding(impact, water, groundY) {
    landingCompVel += 2.0 + impact * 9.5;
    landingComp = Math.min(1.25, landingComp + 0.08 + impact * 0.12);
    state.impactStrength = impact;
    if (water && !onSplash) onImpact?.({ surfaceType: 'water', strength: impact * 6 });
    state.justLanded = true;
    landedHold = 0.24;

    const baseX = state.position.x;
    const baseZ = state.position.z;
    const ringN = 14;
    for (let k = 0; k < ringN; k++) {
      const ang = (k / ringN) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
      const sp = 2.9 + Math.random() * 2.3 + impact * 2.6;
      spawnDust(
        baseX + Math.cos(ang) * 0.55,
        groundY + 0.18 + Math.random() * 0.08,
        baseZ + Math.sin(ang) * 0.55,
        Math.cos(ang) * sp,
        0.9 + Math.random() * 1.4 + impact * 0.9,
        Math.sin(ang) * sp,
        water, 0.75 + Math.random() * 0.5, 1.25 + impact * 0.4
      );
    }
    const dropN = water ? 12 : 5;
    for (let k = 0; k < dropN; k++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.2 + impact * 1.6;
      spawnSpray(
        baseX + Math.cos(ang) * 0.5, groundY + 0.2, baseZ + Math.sin(ang) * 0.5,
        Math.cos(ang) * sp, 2.0 + Math.random() * 2.6 + impact * 1.5, Math.sin(ang) * sp,
        water, 0.55 + Math.random() * 0.4, 0.8 + Math.random() * 0.7, groundY
      );
    }
  }

  // Reusable vectors
  const _groundN = new THREE.Vector3();
  const _inputDir = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _segDir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _dummy = new THREE.Object3D();
  const _accelRaw = new THREE.Vector3();

  let physics, onImpact, cameraKick = 0, trailIndex = 0;
  const lastStamp = new THREE.Vector2(spawnX, spawnZ);
  let vfxSystem, onSplash;
  function attachVfx(system) {
    vfxSystem = system;
    dustInst.visible = !system;
  }

  const onFootGroup = new THREE.Group();
  scene.add(onFootGroup);
  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24),
    new THREE.MeshBasicMaterial({ color: 0xffc66a })
  );
  beacon.visible = false;
  root.add(beacon);
  let onStep,
    phase = 0,
    stride = 0,
    tuck = 0;
  const fallbackTarget = new THREE.Vector3();

  function recallSkiff() {
    if (state.locomotionMode !== 'foot') return false;
    fallbackTarget.copy(state.position);
    fallbackTarget.x += 3 * Math.cos(state.yaw);
    fallbackTarget.z -= 3 * Math.sin(state.yaw);
    state.recallingSkiff = physics ? physics.recallSkiff(state.position, state.yaw) : true;
    return state.recallingSkiff;
  }

  function toggleDismount() {
    const mount = state.locomotionMode === 'foot';
    const blocked = { mode: state.locomotionMode, action: 'blocked' };
    if (!v3State) return blocked;
    const { heroRoot, group, idleAction, rideAction } = v3State;
    if (mount) {
      if (state.distToSkiff > 5.8) return recallSkiff() ? { mode: 'foot', action: 'recalling' } : blocked;
      physics?.exitFootMode();
      group.add(heroRoot);
      heroRoot.position.set(0, 0.28, 0.52);
      state.position.copy(state.parkedSkiffPos);
      state.overWater = false;
      state.yaw = state.parkedSkiffYaw;
      state.distToSkiff = 0;
      beacon.visible = false;
      camState.distance = 15.5;
      lastStamp.set(state.position.x, state.position.z);
    } else {
      if ((!state.isGrounded && state.altitude >= 2.8) || (!physics && state.overWater && !state.onBridge))
        return blocked;
      const p = state.position.clone();
      if (physics) {
        const spot = physics.enterFootMode(p, state.yaw);
        if (!spot) return blocked;
        p.copy(spot);
      } else {
        p.x += 1.9 * Math.cos(state.yaw);
        p.z -= 1.9 * Math.sin(state.yaw);
        p.y = getTerrainHeight(p.x, p.z);
      }
      state.parkedSkiffPos.copy(state.position);
      state.parkedSkiffYaw = state.yaw;
      state.position.copy(p);
      state.distToSkiff = p.distanceTo(state.parkedSkiffPos);
      onFootGroup.add(heroRoot);
      heroRoot.position.set(0, 0, 0);
      onFootGroup.position.copy(p);
      onFootGroup.rotation.y = state.yaw;
      phase = stride = tuck = 0;
      camState.distance = 6.5;
      hullGroup.rotation.set(0, 0, 0);
      hullGroup.position.y = 0;
      trailMat.uniforms.uIntensity.value = 0;
    }
    wakeMesh.visible = sprayInst.visible = mount;
    dustInst.visible = mount && !vfxSystem;
    const [from, to] = mount ? [idleAction, rideAction] : [rideAction, idleAction];
    from?.fadeOut(0.26);
    to?.reset().setEffectiveWeight(1).fadeIn(0.26).play();
    state.locomotionMode = mount ? 'skiff' : 'foot';
    state.velocity.set(0, 0, 0);
    state.speed = state.roll = state.pitch = state.wingDeploy = 0;
    state.isGrounded = true;
    state.isGliding = state.inUpdraft = state.recallingSkiff = state.isBoosting = false;
    jumpJustPressed = false;
    return { mode: state.locomotionMode, action: mount ? 'mounted' : 'dismounted' };
  }

  function fallbackWalk(dt, input) {
    const v = state.velocity,
      p = state.position,
      boat = state.parkedSkiffPos;
    const speed = input.boost ? 7.4 : 4;
    v.x = _inputDir.x * speed;
    v.z = _inputDir.z * speed;
    v.y = input.jumpPressed && state.isGrounded ? 9.2 : v.y - 22 * dt;
    p.addScaledVector(v, dt);
    const sand = getTerrainHeight(p.x, p.z);
    const wet = Math.hypot(p.x - OASIS_X, p.z - OASIS_Z) < OASIS_R && sand < OASIS_WATER_LEVEL;
    const floor = wet ? OASIS_WATER_LEVEL : sand;
    if (p.y <= floor) {
      p.y = floor;
      v.y = 0;
    }
    if (v.x || v.z) state.yaw = Math.atan2(-v.x, -v.z);
    if (state.recallingSkiff) {
      boat.lerp(fallbackTarget, 1 - Math.exp(-3 * dt));
      boat.y = Math.max(getTerrainHeight(boat.x, boat.z), OASIS_WATER_LEVEL) + 0.92;
      state.recallingSkiff = Math.hypot(boat.x - fallbackTarget.x, boat.z - fallbackTarget.z) > 0.2;
    }
    return {
      ...state,
      surfaceY: floor,
      overWater: wet,
      surfaceType: wet ? 'water' : getBiomeInfo(p.x, p.z).zone === 'oasis' ? 'grass' : 'sand',
      speed: Math.hypot(v.x, v.z),
      isGrounded: p.y <= floor,
      distToSkiff: p.distanceTo(boat),
      collisions: [],
      waterSplashes: [],
    };
  }

  function attachPhysics(world, { onCollision, onWaterSplash, onFootstep } = {}) {
    onStep = onFootstep;
    onSplash = onWaterSplash;
    if (state.locomotionMode === 'foot') {
      world.createSkiffBody(...state.parkedSkiffPos.toArray(), state.parkedSkiffYaw);
      if (world.enterFootMode(state.parkedSkiffPos, state.parkedSkiffYaw)) {
        world.teleportWalker(...state.position.toArray(), state.yaw, !state.isGrounded);
      } else {
        state.distToSkiff = 0;
        toggleDismount();
      }
    } else world.createSkiffBody(...state.position.toArray(), state.yaw);
    physics = world;
    onImpact = onCollision;
  }

  function teleport(x, y, z, yaw = 0, airborne = false) {
    const foot = state.locomotionMode === 'foot';
    if (foot) {
      y = physics?.teleportWalker(x, y, z, yaw, airborne).y ?? y;
      state.distToSkiff = state.parkedSkiffPos.distanceTo(new THREE.Vector3(x, y, z));
    } else physics?.teleportSkiff(x, y, z, yaw, airborne);
    state.position.set(x, y, z);
    state.velocity.set(0, airborne && !physics ? 1 : 0, 0);
    prevVel.copy(state.velocity);
    state.yaw = camState.orbitYaw = yaw;
    state.speed = state.pitch = state.roll = cameraKick = 0;
    state.altitude = Math.max(0, y - getTerrainHeight(x, z));
    state.onBridge = false;
    state.overWater = Math.hypot(x - OASIS_X, z - OASIS_Z) < OASIS_R && getTerrainHeight(x, z) < OASIS_WATER_LEVEL;
    state.recallingSkiff = false;
    state.isGrounded = !airborne;
    state.isGliding = !foot && airborne;
    state.wingDeploy = state.isGliding ? 1 : 0;
    state.forwardDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    shared.uPlayerPos.value.copy(state.position);
    shared.uPlayerVel.value.copy(state.velocity);
    shared.uPlayerForward.value.copy(state.forwardDir);
    const actor = foot ? onFootGroup : root;
    actor.position.copy(state.position);
    actor.rotation.y = yaw;
    hullGroup.rotation.set(0, 0, 0);
    camState.idleSinceDrag = 0;
    lastStamp.set(x, z);
    resetChains();
  }

  function stampTrail(dt) {
    const points = shared.uTrailPoints.value;
    for (const p of points) p.z = Math.max(0, p.z - dt / 14);
    const { x, z } = state.position;
    if (state.locomotionMode === 'foot' || state.altitude >= 2.2 || state.overWater || state.onBridge) {
      lastStamp.set(x, z);
      return;
    }
    const dx = x - lastStamp.x, dz = z - lastStamp.y;
    const distance = Math.hypot(dx, dz);
    for (let d = 0.65; d <= distance; d += 0.65) {
      lastStamp.x += dx * 0.65 / distance;
      lastStamp.y += dz * 0.65 / distance;
      points[trailIndex].set(lastStamp.x, lastStamp.y, 1, 1.15);
      trailIndex = (trailIndex + 1) % points.length;
    }
  }

  function updateUniforms(dt) {
    // 4. Update Global Shader Uniforms (player pos + expanding resonance chime ripple)
    shared.uPlayerPos.value.copy(state.position);
    shared.uPlayerVel.value.copy(state.velocity);
    shared.uPlayerForward.value.copy(state.forwardDir);

    if (state.pulseActive) {
      state.pulseTimer += dt;
      const duration = 3.2;
      const frac = state.pulseTimer / duration;
      if (frac >= 1.0) {
        state.pulseActive = false;
        shared.uPulseStrength.value = 0;
        shared.uPulseRadius.value = -10;
      } else {
        shared.uPulseRadius.value = frac * 115.0;
        shared.uPulseStrength.value = Math.sin(frac * Math.PI) * (1.0 - frac * 0.35);
      }
    }

  }

  function updatePhysics(dt, elapsed, updrafts, allowControl) {
    const HOVER_HEIGHT = 1.45;
    const terrainY = getTerrainHeight(state.position.x, state.position.z);
    const distOasis = Math.hypot(state.position.x - OASIS_X, state.position.z - OASIS_Z);
    let overWater = distOasis < OASIS_R && terrainY < OASIS_WATER_LEVEL;
    let surfaceY = overWater ? OASIS_WATER_LEVEL : terrainY;
    let desiredGroundY = surfaceY + HOVER_HEIGHT;
    state.overWater = overWater;

    if (overWater) {
      _groundN.set(0, 1, 0);
    } else {
      getTerrainNormal(state.position.x, state.position.z, _groundN);
    }

    // Hold timers decay early so this frame's events can re-arm them
    landedHold = Math.max(0, landedHold - dt);
    state.justLanded = landedHold > 0;
    pulsedHold = Math.max(0, pulsedHold - dt);
    state.justPulsed = pulsedHold > 0;
    state.impactStrength = THREE.MathUtils.lerp(state.impactStrength, 0, Math.min(1, dt * 3.2));

    // 1. Directional input relative to camera yaw
    let moveF = 0;
    let moveR = 0;
    if (allowControl) {
      if (keys.forward) moveF += 1;
      if (keys.backward) moveF -= 1;
      if (keys.right) moveR += 1;
      if (keys.left) moveR -= 1;
    }

    _forward.set(-Math.sin(camState.orbitYaw), 0, -Math.cos(camState.orbitYaw));
    _right.set(Math.cos(camState.orbitYaw), 0, -Math.sin(camState.orbitYaw));
    _inputDir.set(0, 0, 0).addScaledVector(_forward, moveF).addScaledVector(_right, moveR);
    const hasInput = _inputDir.lengthSq() > 0.001;
    if (hasInput) _inputDir.normalize();

    state.isBoosting = allowControl && keys.boost && (hasInput || state.speed > 5);
    prevYaw = state.yaw;
    cameraKick *= Math.exp(-13 * dt);
    const foot = state.locomotionMode === 'foot';
    if (physics || foot) {
      const wasGrounded = state.isGrounded, vy = state.velocity.y;
      const input = {
        ...(allowControl ? keys : {}), moveF, moveR, cameraYaw: camState.orbitYaw,
        boost: state.isBoosting, jumpPressed: allowControl && jumpJustPressed, allowControl,
      };
      const res = foot ? (physics ? physics.stepWalker(dt,elapsed,input) : fallbackWalk(dt,input))
        : physics.stepSkiff(dt, elapsed, input, updrafts);
      jumpJustPressed = false;
      state.position.copy(res.position);
      state.velocity.copy(res.velocity);
      for (const key of ['yaw', 'pitch', 'roll', 'speed', 'isGrounded', 'isGliding', 'inUpdraft']) state[key] = res[key];
      state.onBridge = Boolean(res.onBridge);
      overWater = state.overWater = Boolean(res.overWater);
      surfaceY = res.surfaceY;
      state.surfaceType = res.surfaceType;
      desiredGroundY = surfaceY + 1.0;
      state.altitude = Math.max(0, state.position.y - surfaceY);
      if (!foot && !wasGrounded && state.isGrounded && vy < -1) triggerLanding(Math.min(1.5, -vy / 10.5), overWater, surfaceY);
      for (const hit of res.collisions) {
        if (hit.strength <= 0.35) continue;
        const { point: p, normal: n } = hit;
        const force = Math.min(1, hit.strength / 6);
        cameraKick = Math.max(cameraKick, 0.025 + force * 0.1);
        state.impactStrength = Math.max(state.impactStrength, force);
        for (let i = 0; i < 6; i++) {
          spawnDust(p.x, p.y, p.z, n.x + Math.random() - 0.5, 1 + Math.random() * 2,
            n.z + Math.random() - 0.5, overWater, 0.32, 0.28 + force * 0.3);
        }
        vfxSystem?.spawnImpact(p, n, hit.surfaceType, hit.strength);
        onImpact?.(hit);
      }
      if (foot) {
        state.parkedSkiffPos.copy(res.parkedSkiffPos);
        for (const k of ['parkedSkiffYaw','distToSkiff','recallingSkiff']) state[k]=res[k];
      }
      for (const sp of res.waterSplashes) {
        vfxSystem?.spawnWaterSplash(sp.x, sp.z, sp.strength);
        onSplash?.(sp);
      }
    } else {
      const maxSpeed = state.isBoosting ? 35.0 : 21.5;
      const accel = state.isGrounded ? (state.isBoosting ? 46 : 32) : (state.isBoosting ? 24 : 16);

      if (hasInput) {
        state.velocity.x += _inputDir.x * accel * dt;
        state.velocity.z += _inputDir.z * accel * dt;

        const targetYaw = Math.atan2(-_inputDir.x, -_inputDir.z);
        let diff = targetYaw - state.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turnSpeed = state.isGrounded ? 6.2 : 3.6;
        state.yaw += diff * Math.min(1, dt * turnSpeed);

        const targetRoll = THREE.MathUtils.clamp(-diff * 0.55, -0.46, 0.46);
        state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, Math.min(1, dt * 7.5));
      } else {
        const drag = state.isGrounded ? 2.4 : 0.72;
        state.velocity.x *= Math.exp(-drag * dt);
        state.velocity.z *= Math.exp(-drag * dt);
        state.roll = THREE.MathUtils.lerp(state.roll, 0, Math.min(1, dt * 5.0));
      }

      // Clamp horizontal speed gracefully
      const horizSpeed = Math.hypot(state.velocity.x, state.velocity.z);
      if (horizSpeed > maxSpeed) {
        const s = THREE.MathUtils.lerp(horizSpeed, maxSpeed, Math.min(1, dt * 4.5)) / horizSpeed;
        state.velocity.x *= s;
        state.velocity.z *= s;
      }

      // Gentle wind pushback near outer crescent dune rim
      const distFromCenter = Math.hypot(state.position.x, state.position.z);
      if (distFromCenter > PLAYABLE_RADIUS) {
        const excess = (distFromCenter - PLAYABLE_RADIUS) / 38.0;
        const push = Math.min(excess * excess * 42.0, 48.0);
        state.velocity.x -= (state.position.x / distFromCenter) * push * dt;
        state.velocity.z -= (state.position.z / distFromCenter) * push * dt;
      }

      // 2. Vertical Hover Suspension, Leap, Moebius Gliding & Awakened Updrafts
      const heightAboveSurface = state.position.y - surfaceY;
      state.altitude = Math.max(0, heightAboveSurface);

      state.inUpdraft = false;
      let updraftLift = 0;
      for (let i = 0; i < updrafts.length; i++) {
        const u = updrafts[i];
        if (!u.active) continue;
        const d = Math.hypot(state.position.x - u.x, state.position.z - u.z);
        if (d < u.radius && state.position.y < u.baseY + u.height) {
          const radialFade = 1.0 - d / u.radius;
          const heightFade = 1.0 - Math.max(0, (state.position.y - (u.baseY + u.height * 0.65)) / (u.height * 0.45));
          updraftLift = Math.max(updraftLift, u.strength * (0.45 + 0.55 * radialFade) * Math.max(0.15, heightFade));
          state.inUpdraft = true;
        }
      }

      const wasGrounded = state.isGrounded;
      const vyBefore = state.velocity.y;

      if (jumpJustPressed && allowControl && heightAboveSurface < 3.4) {
        state.velocity.y = 14.8;
        state.isGrounded = false;
      }
      jumpJustPressed = false;

      const wantsGlide = allowControl && keys.jump && !state.isGrounded && (state.velocity.y < 3.5 || state.inUpdraft);
      state.isGliding = wantsGlide || (state.inUpdraft && heightAboveSurface > 3.2);

      if (state.inUpdraft && (keys.jump || !state.isGrounded || heightAboveSurface > 2.0)) {
        state.velocity.y += updraftLift * dt;
        state.velocity.y = Math.min(state.velocity.y, 17.5);
        state.isGrounded = false;
      } else if (state.isGliding) {
        const gravity = 4.6;
        state.velocity.y -= gravity * dt;
        const minGlideVy = -2.45;
        if (state.velocity.y < minGlideVy) {
          state.velocity.y = THREE.MathUtils.lerp(state.velocity.y, minGlideVy, Math.min(1, dt * 6.0));
        }
        if (horizSpeed < 13.5) {
          state.velocity.x += -Math.sin(state.yaw) * 14.0 * dt;
          state.velocity.z += -Math.cos(state.yaw) * 14.0 * dt;
        }
      } else if (heightAboveSurface <= HOVER_HEIGHT + 1.35 && state.velocity.y <= 4.0) {
        const err = desiredGroundY - state.position.y;
        state.velocity.y += (err * 38.0 - state.velocity.y * 8.5) * dt;
        state.isGrounded = true;
      } else {
        state.velocity.y -= 23.5 * dt;
        state.isGrounded = false;
      }

      // Integrate position
      state.position.addScaledVector(state.velocity, dt);

      // Prevent ever dipping below terrain/water floor
      const newTerrainY = getTerrainHeight(state.position.x, state.position.z);
      const newDistOasis = Math.hypot(state.position.x - OASIS_X, state.position.z - OASIS_Z);
      const newOverWater = newDistOasis < OASIS_R && newTerrainY < OASIS_WATER_LEVEL;
      const newFloor = newOverWater ? OASIS_WATER_LEVEL : newTerrainY;
      if (state.position.y < newFloor + 0.72) {
        state.position.y = newFloor + 0.72;
        if (state.velocity.y < 0) state.velocity.y *= -0.15;
        state.isGrounded = true;
      }

      // Landing detection & burst
      if (!wasGrounded && state.isGrounded) {
        const impact = THREE.MathUtils.clamp(-vyBefore / 10.5, 0, 1.5);
        if (impact > 0.1) {
          const landGroundY = Math.hypot(state.position.x - OASIS_X, state.position.z - OASIS_Z) < OASIS_R && newTerrainY < OASIS_WATER_LEVEL
            ? OASIS_WATER_LEVEL : newTerrainY;
          triggerLanding(impact, newOverWater, landGroundY);
        }
      }

    }

    // Turn rate (rad/s) for rudder flaps, rider weight shift, lanterns & exterior NPCs
    let yawDelta = state.yaw - prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const yawRate = dt > 1e-5 ? THREE.MathUtils.clamp(yawDelta / dt, -4.5, 4.5) : 0;
    turnRateSmooth = THREE.MathUtils.lerp(turnRateSmooth, yawRate, Math.min(1, dt * 6.0));
    state.turnRate = turnRateSmooth;
    const steerTarget = THREE.MathUtils.clamp(
      (allowControl ? moveR : 0) * 0.72 + turnRateSmooth * 0.22,
      -1, 1
    );
    steerVis = THREE.MathUtils.lerp(steerVis, steerTarget, Math.min(1, dt * 8.0));

    // Acceleration (smoothed) for pendulums & charms
    _accelRaw.set(
      dt > 1e-5 ? (state.velocity.x - prevVel.x) / dt : 0,
      dt > 1e-5 ? (state.velocity.y - prevVel.y) / dt : 0,
      dt > 1e-5 ? (state.velocity.z - prevVel.z) / dt : 0
    );
    if (_accelRaw.lengthSq() > 40000) _accelRaw.set(0, 0, 0);
    accelSmooth.lerp(_accelRaw, Math.min(1, dt * 6.0));
    prevVel.copy(state.velocity);

    state.speed = Math.hypot(state.velocity.x, state.velocity.z);
    state.zone = getBiomeInfo(state.position.x, state.position.z).zone;
    state.forwardDir.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));

    if (foot) {
      root.position.copy(state.parkedSkiffPos);
      root.rotation.y = state.parkedSkiffYaw;
      beacon.visible = state.distToSkiff > 10;
      beacon.position.y = 3.8 + 0.14*Math.sin(elapsed*3);
      beacon.rotation.y = elapsed;
      onFootGroup.position.copy(state.position);
      onFootGroup.rotation.y = state.yaw;
      updateUniforms(dt);
      stampTrail(dt);
      updateV3Animation(dt,elapsed);
      return;
    }

    const skiffFwdX = state.forwardDir.x;
    const skiffFwdZ = state.forwardDir.z;
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);
    const aftX = -skiffFwdX;
    const aftZ = -skiffFwdZ;

    // 3. Expressive Skiff Pose, Wing Deployment & Mechanical Feedback
    root.position.copy(state.position);
    root.rotation.y = state.yaw;

    const slopePitch = state.isGrounded
      ? -(skiffFwdX * _groundN.x + skiffFwdZ * _groundN.z) * 0.85
      : THREE.MathUtils.clamp(state.velocity.y * 0.032, -0.28, 0.34);
    if (!physics) state.pitch = THREE.MathUtils.lerp(state.pitch, slopePitch, Math.min(1, dt * 7.0));

    // Suspension spring: landing slam, dune-crest compression, airborne extension
    const groundErr = state.isGrounded ? THREE.MathUtils.clamp(desiredGroundY - state.position.y, -0.6, 0.6) : 0;
    if (state.isGrounded) {
      landingCompVel += groundErr * 18 * dt;
      landingCompVel += -landingComp * 96 * dt;
    } else {
      landingCompVel += -landingComp * 70 * dt;
    }
    landingCompVel *= Math.exp(-11.5 * dt);
    landingComp += landingCompVel * dt;
    landingComp = THREE.MathUtils.clamp(landingComp, -0.35, 1.45);

    airborneExt = THREE.MathUtils.lerp(airborneExt, state.isGrounded ? 0 : THREE.MathUtils.clamp(0.4 + state.altitude * 0.10, 0, 1), Math.min(1, dt * 6.0));

    const bob = Math.sin(elapsed * 3.1) * (state.isGrounded ? 0.11 : 0.04);
    hullGroup.position.y = bob - landingComp * 0.20;
    hullGroup.rotation.set(state.pitch, 0, state.roll);

    // Suspension struts & hover rings flex physically
    const strutScale = THREE.MathUtils.clamp(0.85 - landingComp * 0.30 + airborneExt * 0.34, 0.46, 1.26);
    for (const m of strutMoving) m.scale.y = strutScale;
    const ringY = -0.24 - 0.33 * strutScale;
    hoverRingFront.position.y = ringY;
    hoverRingRear.position.y = ringY;

    // Tail rudder flaps: yaw with steering/turn rate, pitch with jumps & glides
    const flapYawTarget = steerVis * 0.52 + THREE.MathUtils.clamp(turnRateSmooth * 0.13, -0.34, 0.34);
    const flapPitchTarget = THREE.MathUtils.clamp(
      -state.velocity.y * 0.045 - state.pitch * 0.45 - (state.isGliding ? 0.22 : 0) + (state.isBoosting ? 0.08 : 0),
      -0.6, 0.6
    );
    for (const f of rudderFlaps) {
      f.pivot.rotation.y = THREE.MathUtils.lerp(f.pivot.rotation.y, flapYawTarget - f.side * 0.04, Math.min(1, dt * 8));
      f.pivot.rotation.x = THREE.MathUtils.lerp(f.pivot.rotation.x, flapPitchTarget, Math.min(1, dt * 7));
    }

    // Mechanical tiller & compass
    tillerPivot.rotation.y = steerVis * 0.42;
    tillerPivot.rotation.z = -steerVis * 0.14;
    compassNeedle.rotation.y = -state.yaw;

    // Pendulum springs (bow lantern, stern lantern)
    const aFwd = accelSmooth.x * skiffFwdX + accelSmooth.z * skiffFwdZ;
    const aLat = accelSmooth.x * rightX + accelSmooth.z * rightZ;
    updatePendulum(bowLanternPivot, 0, aFwd, aLat, elapsed, dt, 0.052, 0.040, 0.95, 0.55);
    updatePendulum(sternLanternPivot, 1.7, aFwd, aLat, elapsed, dt, 0.040, 0.058, 1.0, 0.85);

    // Pulse hover & thruster glow rings
    const glowScale = 0.92 + (state.isBoosting ? 0.32 : 0.0) + Math.sin(elapsed * 8.0) * 0.05 + landingComp * 0.1;
    for (const tg of thrusterGlows) tg.scale.setScalar(glowScale);
    const ringGlowScale = (state.isGrounded ? 1.0 : 0.72) + (state.isBoosting ? 0.12 : 0) - landingComp * 0.06;
    hoverRingFront.scale.setScalar(ringGlowScale);
    hoverRingRear.scale.setScalar(ringGlowScale);
    bowLanternGem.rotation.y = elapsed * 0.8;
    sternLanternCore.rotation.y = elapsed * 0.6;

    // Smoothly unfold Moebius translucent wings
    const targetDeploy = state.isGliding ? 1.0 : (!state.isGrounded ? 0.65 : (state.isBoosting ? 0.22 : 0.0));
    state.wingDeploy = THREE.MathUtils.lerp(state.wingDeploy, targetDeploy, Math.min(1, dt * 7.5));
    wingSailMat.uniforms.uAlpha.value = 0.16 + state.wingDeploy * 0.80;
    const speedNorm = Math.min(1, state.speed / 35);
    wingSailMat.uniforms.uFlex.value = 0.2 + state.wingDeploy * 0.55 + speedNorm * 0.7;
    const tipFlex = (0.4 + speedNorm) * Math.min(1, state.speed / 12);
    for (const w of wingPivots) {
      w.pivot.rotation.y = w.side * THREE.MathUtils.lerp(-1.26, 0.08, state.wingDeploy);
      w.pivot.rotation.z = w.side * (
        THREE.MathUtils.lerp(-0.18, 0.14 + Math.sin(elapsed * 4.5) * 0.03, state.wingDeploy)
        + Math.sin(elapsed * 3.1 + w.side * 1.2) * 0.018 * tipFlex
      );
      const s = 0.32 + state.wingDeploy * 0.72;
      w.pivot.scale.set(s, s, s);
      w.sailMesh.visible = state.wingDeploy > 0.05;
    }

    // --- 3b. Expressive Resonant Gesture & Rider Pose ---
    if (gestureT > 0) {
      gestureT += dt;
      if (gestureT >= 1.15) gestureT = 0;
    }
    let gestureG = 0;
    if (gestureT > 0) {
      const p = gestureT / 1.15;
      const rise = THREE.MathUtils.smoothstep(p, 0.0, 0.28);
      const fall = 1 - THREE.MathUtils.smoothstep(p, 0.70, 1.0);
      gestureG = rise * fall;
    }
    const pulseGlow = state.pulseActive ? Math.sin(Math.min(1, state.pulseTimer / 3.2) * Math.PI) * 0.5 : 0;
    resonanceU.value = THREE.MathUtils.lerp(resonanceU.value, Math.max(gestureG, pulseGlow * 0.6), Math.min(1, dt * 10));
    glassMat.uniforms.uRes = resonanceU;

    // Breathing, crouch & landing bounce on rider root
    const breath = Math.sin(elapsed * 1.55) * (1 - Math.min(0.85, state.speed / 24));
    rider.rotation.x = THREE.MathUtils.lerp(
      rider.rotation.x,
      (state.isBoosting ? -0.24 : (state.isGliding ? -0.15 : -0.035)) - landingComp * 0.10 + (state.inUpdraft ? 0.04 : 0),
      Math.min(1, dt * 6)
    );
    rider.rotation.z = THREE.MathUtils.lerp(rider.rotation.z, state.roll * 0.44, Math.min(1, dt * 7));
    rider.position.y = 0.36 + breath * 0.012 - landingComp * 0.135 - (state.isBoosting ? 0.05 : 0);
    rider.position.z = 0.12 + landingComp * 0.035;

    torsoGroup.position.y = TORSO_BASE_Y + breath * 0.016 - landingComp * 0.055;
    const torsoPitchTarget = (state.isBoosting ? 0.25 : (state.isGliding ? 0.10 : 0.035)) + landingComp * 0.16 - (state.inUpdraft ? 0.06 : 0);
    torsoGroup.rotation.x = THREE.MathUtils.lerp(torsoGroup.rotation.x, torsoPitchTarget, Math.min(1, dt * 6));
    torsoGroup.rotation.z = THREE.MathUtils.lerp(torsoGroup.rotation.z, state.roll * 0.36 - steerVis * 0.10, Math.min(1, dt * 7));
    torsoGroup.rotation.y = THREE.MathUtils.lerp(torsoGroup.rotation.y, steerVis * 0.17, Math.min(1, dt * 6));
    torsoGroup.scale.set(1 + breath * 0.016, 1 + breath * 0.008, 1 + breath * 0.022);

    // Head glances into turns & tilts skyward when gliding/updraft
    headGroup.position.y = HEAD_BASE_Y + breath * 0.006;
    headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, steerVis * 0.38 + THREE.MathUtils.clamp(turnRateSmooth * 0.10, -0.28, 0.28), Math.min(1, dt * 5));
    headGroup.rotation.x = THREE.MathUtils.lerp(
      headGroup.rotation.x,
      (state.isGliding || state.inUpdraft ? -0.24 : 0.035) + (state.isBoosting ? 0.09 : 0) - gestureG * 0.14,
      Math.min(1, dt * 5)
    );
    headGroup.rotation.z = THREE.MathUtils.lerp(headGroup.rotation.z, -state.roll * 0.24, Math.min(1, dt * 5));

    // Arms: hands grip & turn the brass tiller; right arm raises skyward in resonance
    const torsoPitch = torsoGroup.rotation.x;
    for (const side of [-1, 1]) {
      const arm = arms[side];
      const isRight = side > 0;
      const g = isRight ? gestureG : 0;
      let sx = 0.45 - torsoPitch * 0.55 + (state.isBoosting ? 0.10 : 0) - landingComp * 0.16 - breath * 0.01;
      let sz = -side * 0.25 + steerVis * 0.13;
      let sy = 0;
      let ex = 1.00 - torsoPitch * 0.35 + (state.isBoosting ? 0.05 : 0) - landingComp * 0.13;
      let ez = steerVis * 0.03;
      if (isRight && g > 0) {
        sx = THREE.MathUtils.lerp(sx, -0.28, g);
        sz = THREE.MathUtils.lerp(sz, 2.28, g);
        sy = THREE.MathUtils.lerp(0, 0.22, g);
        ex = THREE.MathUtils.lerp(ex, 0.10, g);
        ez = THREE.MathUtils.lerp(ez, -0.18, g);
      }
      arm.shoulder.rotation.x = THREE.MathUtils.lerp(arm.shoulder.rotation.x, sx, Math.min(1, dt * 10));
      arm.shoulder.rotation.y = THREE.MathUtils.lerp(arm.shoulder.rotation.y, sy, Math.min(1, dt * 10));
      arm.shoulder.rotation.z = THREE.MathUtils.lerp(arm.shoulder.rotation.z, sz, Math.min(1, dt * 10));
      arm.forearm.rotation.x = THREE.MathUtils.lerp(arm.forearm.rotation.x, ex, Math.min(1, dt * 10));
      arm.forearm.rotation.z = THREE.MathUtils.lerp(arm.forearm.rotation.z, ez, Math.min(1, dt * 10));
      arm.hand.rotation.x = THREE.MathUtils.lerp(arm.hand.rotation.x, isRight ? THREE.MathUtils.lerp(0.22, -0.25, g) : 0.22, Math.min(1, dt * 10));
      arm.hand.rotation.z = THREE.MathUtils.lerp(arm.hand.rotation.z, steerVis * 0.16, Math.min(1, dt * 8));
      arm.pauldron.rotation.x = THREE.MathUtils.lerp(arm.pauldron.rotation.x, -arm.shoulder.rotation.x * 0.42 - torsoPitch * 0.18, Math.min(1, dt * 8));
      arm.pauldron.rotation.z = THREE.MathUtils.lerp(arm.pauldron.rotation.z, -arm.shoulder.rotation.z * 0.32 + side * 0.14, Math.min(1, dt * 8));
    }

    // Resonance glow on hat bell & belt chime
    const chimeGlow = 0.38 + resonanceU.value * 2.2 + Math.sin(elapsed * 9.0 + state.speed) * 0.07;
    hatChimeGlow.scale.setScalar(Math.max(0.3, chimeGlow));
    beltChimeGlow.scale.setScalar(Math.max(0.3, 0.36 + resonanceU.value * 1.8 + Math.sin(elapsed * 8.0 + 1.2) * 0.06));

    // Poncho hem ripple (local wind vector from world breeze, rotated by yaw)
    const windWorldX = Math.sin(elapsed * 0.9) * 2.4 + 1.3;
    const windWorldZ = Math.cos(elapsed * 0.7) * 1.9 + 0.9;
    const cosY = Math.cos(state.yaw);
    const sinY = Math.sin(state.yaw);
    const windLX = windWorldX * cosY - windWorldZ * sinY;
    const windLZ = windWorldX * sinY + windWorldZ * cosY;
    const jumpBillow = Math.min(1.1, Math.abs(state.velocity.y) * 0.055 + state.wingDeploy * 0.45 + (state.isGliding ? 0.22 : 0) + Math.max(0, -state.velocity.y) * 0.02);
    updatePoncho(dt, elapsed, windLX, windLZ, jumpBillow);

    updateUniforms(dt);
    stampTrail(dt);
    // 5. Physics Chains: only step legacy procedural Verlet chains when procedural fallback is visible
    root.updateMatrixWorld(true);
    if (!v3State) {
      _chWind.set(
        Math.sin(elapsed * 1.4) * 1.8 + 2.0 + aftX * (2.0 + state.speed * 0.22),
        0.6 + Math.sin(elapsed * 2.1) * 0.5 + Math.max(0, state.velocity.y) * 0.10 + state.wingDeploy * 0.75,
        Math.cos(elapsed * 1.1) * 1.6 + 1.2 + aftZ * (2.0 + state.speed * 0.22)
      );
      _chPerp.set(-_chWind.z, 0, _chWind.x);
      if (_chPerp.lengthSq() < 1e-6) _chPerp.set(1, 0, 0);
      else _chPerp.normalize();

      for (let i = 0; i < chains.length; i++) stepChain(chains[i], dt, elapsed);
    }

    // 6. Update Twin Wingtip Wind Ribbons
    const trailTargetAlpha = state.isGliding ? 0.68 : (state.isBoosting ? 0.50 : (state.speed > 10 ? 0.24 : 0.0));
    trailMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(
      trailMat.uniforms.uIntensity.value,
      trailTargetAlpha,
      Math.min(1, dt * 5.0)
    );
    for (let w = 0; w < 2; w++) {
      wingTipAnchors[w].getWorldPosition(_tipPos);
      const trail = wingTrails[w];
      const tjx = _tipPos.x - trail.pts[0].x;
      const tjy = _tipPos.y - trail.pts[0].y;
      const tjz = _tipPos.z - trail.pts[0].z;
      if (tjx * tjx + tjy * tjy + tjz * tjz > 3.24) {
        // Teleport: snap the whole ribbon to the new wingtip
        for (let i = 0; i < TRAIL_POINTS; i++) trail.pts[i].copy(_tipPos);
      } else {
        for (let i = TRAIL_POINTS - 1; i > 0; i--) {
          trail.pts[i].lerp(trail.pts[i - 1], Math.min(1, dt * 28.0));
        }
      }
      trail.pts[0].copy(_tipPos);

      for (let i = 0; i < TRAIL_POINTS; i++) {
        const cur = trail.pts[i];
        const t = i / (TRAIL_POINTS - 1);
        const halfH = THREE.MathUtils.lerp(0.13, 0.015, t);
        const k = i * 6;
        trail.verts[k + 0] = cur.x;
        trail.verts[k + 1] = cur.y - halfH;
        trail.verts[k + 2] = cur.z;
        trail.verts[k + 3] = cur.x;
        trail.verts[k + 4] = cur.y + halfH;
        trail.verts[k + 5] = cur.z;
      }
      trail.geo.attributes.position.needsUpdate = true;
    }

    // 7. Spawn & Update Stylized Wake Puffs (dust / foam)
    if (!vfxSystem) {
      dustSpawnTimer += dt;
      const puffInterval = overWater ? 0.05 : (state.isBoosting ? 0.032 : 0.055);
      if (state.isGrounded && state.speed > 4.0 && dustSpawnTimer > puffInterval) {
        dustSpawnTimer = 0;
        const back = 0.9 + Math.random() * 1.0;
        spawnDust(
          state.position.x + aftX * back + (Math.random() - 0.5) * 1.5,
          surfaceY + 0.22,
          state.position.z + aftZ * back + (Math.random() - 0.5) * 1.5,
          -state.velocity.x * 0.14 + (Math.random() - 0.5) * 1.8,
          (overWater ? 0.7 : 0.9) + Math.random() * 1.0,
          -state.velocity.z * 0.14 + (Math.random() - 0.5) * 1.8,
          overWater, 0.65 + Math.random() * 0.45, overWater ? 0.62 : 1.0
        );
      }

      for (let i = 0; i < DUST_COUNT; i++) {
        const p = dustPool[i];
        p.age += dt;
        const life = p.age / p.maxAge;
        if (life >= 1.0) {
          dustLifeArr[i] = 0;
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
        } else {
          p.pos.addScaledVector(p.vel, dt);
          p.vel.multiplyScalar(Math.exp(-2.2 * dt));
          dustLifeArr[i] = life;
          dustWaterArr[i] = p.isWater;
          _dummy.position.copy(p.pos);
          const s = (0.55 + life * 1.85) * p.size;
          _dummy.scale.set(s, s * 0.48, s);
        }
        _dummy.updateMatrix();
        dustInst.setMatrixAt(i, _dummy.matrix);
      }
      dustInst.instanceMatrix.needsUpdate = true;
      dustGeo.attributes.aLife.needsUpdate = true;
      dustGeo.attributes.aWater.needsUpdate = true;
    }

    // 8. Directional Carving Spray Grains & Oasis Water Droplets
    if (state.isGrounded && state.speed > 6.0) {
      const rollAbs = Math.abs(state.roll);
      let rate = 0;
      if (rollAbs > 0.16) rate += (rollAbs - 0.14) * state.speed * 3.4;
      if (overWater) rate += state.speed * 0.85;
      sprayAccum += rate * dt;
      let guard = 0;
      while (sprayAccum >= 1 && guard < 5) {
        sprayAccum -= 1;
        guard++;
        const carve = rollAbs > 0.16;
        const side = carve ? (Math.sign(state.roll) || 1) : (Math.random() < 0.5 ? -1 : 1);
        const back = 0.5 + Math.random() * 1.1;
        const lat = (0.48 + Math.random() * 0.3) * side;
        if (overWater) {
          spawnSpray(
            state.position.x + aftX * back + rightX * lat,
            surfaceY + 0.12,
            state.position.z + aftZ * back + rightZ * lat,
            state.velocity.x * 0.38 + rightX * side * (1.6 + Math.random() * 2.8),
            2.0 + Math.random() * 2.8,
            state.velocity.z * 0.38 + rightZ * side * (1.6 + Math.random() * 2.8),
            true, 0.5 + Math.random() * 0.35, 0.75 + Math.random() * 0.65, surfaceY
          );
        } else {
          spawnSpray(
            state.position.x + aftX * back + rightX * lat,
            surfaceY + 0.16,
            state.position.z + aftZ * back + rightZ * lat,
            state.velocity.x * 0.32 + rightX * side * (2.6 + Math.random() * 3.6),
            1.1 + Math.random() * 2.2,
            state.velocity.z * 0.32 + rightZ * side * (2.6 + Math.random() * 3.6),
            false, 0.45 + Math.random() * 0.4, 0.7 + Math.random() * 0.8, surfaceY
          );
        }
      }
    } else {
      sprayAccum = Math.min(sprayAccum, 1.5);
    }

    for (let i = 0; i < SPRAY_COUNT; i++) {
      const p = sprayPool[i];
      p.age += dt;
      const life = 1 - p.age / p.maxAge;
      if (life <= 0) {
        sprayLifeArr[i] = 0;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const grav = p.isWater ? 11.5 : 8.5;
        p.vel.y -= grav * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < p.groundY + 0.05 && p.vel.y < 0) {
          p.pos.y = p.groundY + 0.05;
          p.vel.y *= -0.28;
          p.vel.x *= 0.45;
          p.vel.z *= 0.45;
        }
        sprayLifeArr[i] = life;
        sprayWaterArr[i] = p.isWater;
        _dummy.position.copy(p.pos);
        const sz = p.size * (0.65 + (1 - life) * 0.55);
        if (p.isWater) {
          _dummy.scale.set(sz, sz, sz);
        } else {
          _dummy.scale.set(sz * 0.75, sz * 1.95, sz * 0.75);
        }
      }
      _dummy.updateMatrix();
      sprayInst.setMatrixAt(i, _dummy.matrix);
    }
    sprayInst.instanceMatrix.needsUpdate = true;
    sprayGeo.attributes.aLife.needsUpdate = true;
    sprayGeo.attributes.aWater.needsUpdate = true;

    // 9. Ground-Hugging Twin Sand Rail / V-Shaped Foam Wake Ribbon
    const wakeLen = 32;
    // Teleport guard: drop trail if skiff jumped far from the newest sample
    if (wakeSamples.length > 0) {
      const s0 = wakeSamples[0];
      if (Math.hypot(state.position.x - s0.x, state.position.z - s0.z) > 9) wakeSamples.length = 0;
    }
    for (let i = wakeSamples.length - 1; i >= 0; i--) {
      const s = wakeSamples[i];
      s.age += dt;
      if (s.age >= s.life) wakeSamples.splice(i, 1);
    }
    const canWake = state.speed > 2.2 && state.altitude < 3.4 && state.velocity.y < 4.5 && state.position.y - surfaceY < 3.6;
    if (canWake) {
      wakeAccum += state.speed * dt * (state.isGrounded ? 1.0 : 0.55);
      const stepDist = 0.30;
      if (wakeAccum >= stepDist) {
        wakeAccum -= stepDist;
        const sx = state.position.x + aftX * 1.55;
        const sz = state.position.z + aftZ * 1.55;
        const tY = getTerrainHeight(sx, sz);
        const wOasis = Math.hypot(sx - OASIS_X, sz - OASIS_Z) < OASIS_R && tY < OASIS_WATER_LEVEL;
        const sy = (wOasis ? OASIS_WATER_LEVEL : tY) + 0.055;
        wakeSamples.unshift({
          x: sx, z: sz, y: sy, rx: rightX, rz: rightZ,
          water: wOasis ? 1 : 0, age: 0,
          life: THREE.MathUtils.clamp(1.25 + state.speed * 0.035, 1.3, 2.7),
          strength: state.isGrounded ? 1.0 : 0.5,
          hw: 0.58 + (wOasis ? 0.30 : 0) + state.speed * 0.008,
        });
        if (wakeSamples.length > wakeLen) wakeSamples.length = wakeLen;
      }
    } else {
      wakeAccum = Math.min(wakeAccum, 0.3);
    }
    {
      let lastLX = 0, lastLY = 0, lastLZ = 0, lastRX = 0, lastRY = 0, lastRZ = 0;
      let lastWater = 0;
      const count = wakeSamples.length;
      for (let i = 0; i < wakeLen; i++) {
        const k = i * 6;
        const kf = i * 2;
        if (i < count) {
          const s = wakeSamples[i];
          const fade = THREE.MathUtils.clamp(1 - s.age / s.life, 0, 1) * s.strength;
          const spread = s.hw * (0.55 + (1 - fade) * 1.18);
          lastLX = s.x - s.rx * spread;
          lastLY = s.y;
          lastLZ = s.z - s.rz * spread;
          lastRX = s.x + s.rx * spread;
          lastRY = s.y;
          lastRZ = s.z + s.rz * spread;
          lastWater = s.water;
          wakeFadeArr[kf] = fade;
          wakeFadeArr[kf + 1] = fade;
          wakeWaterArr[kf] = s.water;
          wakeWaterArr[kf + 1] = s.water;
        } else {
          wakeFadeArr[kf] = 0;
          wakeFadeArr[kf + 1] = 0;
          wakeWaterArr[kf] = lastWater;
          wakeWaterArr[kf + 1] = lastWater;
        }
        wakeVerts[k + 0] = lastLX;
        wakeVerts[k + 1] = lastLY;
        wakeVerts[k + 2] = lastLZ;
        wakeVerts[k + 3] = lastRX;
        wakeVerts[k + 4] = lastRY;
        wakeVerts[k + 5] = lastRZ;
      }
      wakeGeo.attributes.position.needsUpdate = true;
      wakeGeo.attributes.aFade.needsUpdate = true;
      wakeGeo.attributes.aWater.needsUpdate = true;
    }

    state.surfaceY = surfaceY;
    vfxSystem?.update(dt, elapsed, state);
    // 10. Step V3 skeletal hero + Simoon skiff animation for this physics frame
    updateV3Animation(dt, elapsed);
  }

  // Damped driven pendulum for hanging hull lanterns
  function updatePendulum(pivot, phase, aFwd, aLat, elapsed, dt, kFwd, kLat, stiff, damping) {
    const targetX = THREE.MathUtils.clamp(
      aFwd * kFwd * 0.75 + Math.sin(elapsed * 1.7 + phase) * 0.07 + state.pitch * 0.35 - state.velocity.y * 0.012,
      -0.95, 0.95
    );
    const targetZ = THREE.MathUtils.clamp(
      -aLat * kLat * 0.75 + Math.cos(elapsed * 1.35 + phase) * 0.06 + state.roll * 0.45,
      -0.95, 0.95
    );
    // pivot.userData holds spring state
    const st = pivot.userData;
    if (st.ax === undefined) { st.ax = 0; st.vx = 0; st.az = 0; st.vz = 0; }
    st.vx += ((targetX - st.ax) * stiff - st.vx * damping * 6.0) * dt;
    st.vz += ((targetZ - st.az) * stiff - st.vz * damping * 6.0) * dt;
    st.ax += st.vx * dt;
    st.az += st.vz * dt;
    pivot.rotation.x = st.ax;
    pivot.rotation.z = st.az;
  }

  // ==========================================================================
  // V3 Rigged Hero Traveler + Simoon Hover-Sail Skiff Integration
  // ==========================================================================
  const V3_WIND_BONE_NAMES = [
    'Scarf_1', 'Scarf_2', 'Scarf_3', 'Scarf_4',
    'Cloak_Back_1', 'Cloak_Back_2', 'Cloak_Back_3',
    'Cloak_L_1', 'Cloak_L_2', 'Cloak_R_1', 'Cloak_R_2',
  ];

  function isDescendantOf(obj, ancestor) {
    let p = obj;
    while (p) {
      if (p === ancestor) return true;
      p = p.parent;
    }
    return false;
  }

  /**
   * Swap the procedural hull + rider for the V3 Blender-authored rigged hero
   * (hero_traveler.glb) and Simoon Hover-Sail Skiff (simoon_skiff.glb).
   * Returns false (leaving procedural visuals visible) if assets are unusable.
   */
  function attachV3Visuals(v3Assets) {
    if (!v3Assets || !v3Assets.hero || !v3Assets.skiff) return false;
    const hero = v3Assets.hero;
    const skiff = v3Assets.skiff;
    const heroRoot = hero.root;
    const skiffRoot = skiff.root;
    if (!heroRoot || !skiffRoot) return false;

    // Idempotent re-attach: detach any previous V3 group and stop its mixer
    if (v3State) {
      if (v3State.mixer) {
        try { v3State.mixer.stopAllAction(); } catch (_) { /* ignore */ }
      }
      if (v3State.group && v3State.group.parent) {
        v3State.group.parent.remove(v3State.group);
      }
      v3State = null;
    }

    // Hide legacy procedural hull + rider meshes AND world-space Verlet hair/scarf/tassel chains
    for (const ch of proceduralHullChildren) ch.visible = false;
    for (const c of chains) {
      if (c.mesh) c.mesh.visible = false;
      if (c.beads) {
        for (const b of c.beads) {
          if (b && b.mesh) b.mesh.visible = false;
        }
      }
      if (c.tip) c.tip.visible = false;
    }

    const v3Group = new THREE.Group();
    v3Group.name = 'V3TravelerAndSkiff';
    hullGroup.add(v3Group);

    // --- Mount Simoon skiff: prow points -Z, matching root forwardDir ---
    skiffRoot.position.set(0, 0.08, 0);
    skiffRoot.rotation.set(0, 0, 0);
    skiffRoot.scale.setScalar(1.0);
    v3Group.add(skiffRoot);

    // --- Mount Hero Traveler at the documented IK-solved riding origin ---
    // report.json: ride_hero_origin_gltf_yup = [0.0, 0.20, 0.52]
    // skiffRoot.y (0.08) + 0.20 = 0.28; wheel_center = [0.0, 1.10, 0.20]
    heroRoot.position.set(0.0, 0.28, 0.52);
    heroRoot.rotation.set(0, 0, 0);
    v3Group.add(heroRoot);

    // --- Glider wings on their flush brass knuckle pivots ---
    const wingL = skiff.wingL || skiffRoot.getObjectByName('Wing_L') || null;
    const wingR = skiff.wingR || skiffRoot.getObjectByName('Wing_R') || null;
    const wings = [];
    const registerWing = (obj, side, name) => {
      if (!obj) return;
      // Preserve the true GLB rest pose on the object so re-attaching the same
      // asset roots never compounds the previous fold rotation.
      let rest = obj.userData && obj.userData.__v3WingRest;
      if (!rest) {
        rest = { quat: obj.quaternion.clone(), rot: obj.rotation.clone(), pos: obj.position.clone() };
        if (obj.userData) obj.userData.__v3WingRest = rest;
      }
      obj.quaternion.copy(rest.quat);
      obj.position.copy(rest.pos);
      wings.push({
        obj,
        side,
        name,
        restQ: rest.quat.clone(),
        restRot: rest.rot.clone(),
        restPos: rest.pos.clone(),
      });
    };
    registerWing(wingL, -1, 'Wing_L');
    registerWing(wingR, 1, 'Wing_R');

    // --- Skeletal AnimationMixer: Ride_Skiff primary loop ---
    const mixer = new THREE.AnimationMixer(heroRoot);
    const clipMap = hero.clipMap || {};
    const heroClips = Array.isArray(hero.clips) ? hero.clips : [];
    const findClip = (name) => clipMap[name] || heroClips.find((c) => c && c.name === name) || null;
    const rideClip = findClip('Ride_Skiff');
    const idleClip = findClip('Idle_Stand');
    let rideAction = null;
    let idleAction = null;
    if (rideClip) {
      rideAction = mixer.clipAction(rideClip);
      rideAction.setLoop(THREE.LoopRepeat, Infinity);
      rideAction.clampWhenFinished = false;
      rideAction.setEffectiveWeight(1.0);
      rideAction.setEffectiveTimeScale(1.0);
      rideAction.play();
      // Pose frame 0 immediately so the hero is seated before the first render
      mixer.update(0.01);
    }
    if (idleClip) {
      idleAction = mixer.clipAction(idleClip);
      idleAction.setEffectiveWeight(0);
      idleAction.stop();
    }

    // Cache ONLY secondary wind-driven bones (never pose-owned arm/hand/spine bones)
    const windBones = {};
    for (const name of V3_WIND_BONE_NAMES) {
      const bone = (hero.bones && hero.bones[name]) || heroRoot.getObjectByName(name) || null;
      if (bone) windBones[name] = { bone, restQ: bone.quaternion.clone() };
    }

    // Outline exclusions owned by hero/skiff (e.g. emissive Mat_HoverGlow mesh)
    if (Array.isArray(excludeFromOutlines)) {
      const assetExcludes = Array.isArray(v3Assets.excludeFromOutlines) ? v3Assets.excludeFromOutlines : [];
      for (const obj of assetExcludes) {
        if (!obj) continue;
        if (!isDescendantOf(obj, heroRoot) && !isDescendantOf(obj, skiffRoot)) continue;
        if (!excludeFromOutlines.includes(obj)) excludeFromOutlines.push(obj);
      }
    }

    // Shadow + culling flags: opaque meshes cast/receive; skinned never frustum-cull
    const configureRoot = (root) => {
      root.traverse((obj) => {
        if (!obj || !obj.isMesh) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isGlow = mats.some((m) => m && (
          (m.userData && m.userData.moebiusSlot === 'Mat_HoverGlow') ||
          m.name === 'Mat_HoverGlow__Moebius'
        ));
        if (isGlow) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        } else {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
      });
    };
    configureRoot(skiffRoot);
    configureRoot(heroRoot);

    const joints = {};
    const poses = [];
    heroRoot.traverse(b => {
      if (!b.isBone) return;
      joints[b.name.replace(/[._]?([LR])$/, '.$1')] = b;
      poses.push({ b, q:b.quaternion.clone() });
    });
    v3State = {
      joints, poses,
      group: v3Group,
      skiffRoot,
      heroRoot,
      mixer,
      rideAction,
      idleAction,
      windBones,
      wings,
      wingDeployVis: THREE.MathUtils.clamp(state.wingDeploy || 0, 0, 1),
      wingFoldSweep: 0.56, // rad swept aft about parent Y outside the gunwales when folded
      wingFoldDroop: 0.08, // gentle tuck against outer gunwale when folded
    };

    // Apply the initial wing fold + pose immediately
    lastV3AnimElapsed = -Infinity;
    updateV3Animation(0.0001, -1);
    return true;
  }

  // The exported bones have different roll angles. Transform the traveler's
  // lateral axis into each parent space before flexing the joint.
  const axis = new THREE.Vector3(),
    parentQ = new THREE.Quaternion();
  function animateStride(st, dt, speed) {
    const jog = THREE.MathUtils.clamp((speed - 4) / 3.4, 0, 1);
    const blend = 1 - Math.exp(-13 * dt);
    stride += ((speed < 0.2 ? 0 : Math.min(1, speed / 2)) - stride) * blend;
    tuck += ((state.isGrounded ? 0 : 1) - tuck) * blend;
    const old = phase;
    phase += dt * (8.8 + 3.7 * jog) * stride * (1 - tuck);
    if (state.isGrounded && speed >= 0.2 && Math.floor(old / Math.PI) !== Math.floor(phase / Math.PI))
      onStep?.(state.surfaceType, Math.min(1, speed / 7.4));
    const swing = Math.cos(phase) * stride * (1 - tuck);
    onFootGroup.position.y = state.position.y + stride * (0.035 + jog * 0.02) * (-Math.cos(2 * phase) - 0.7);
    function flex(name, angle, twist = false) {
      const b = st.joints[name];
      if (!b) return;
      b.parent.getWorldQuaternion(parentQ);
      axis
        .set(twist ? 0 : 1, twist ? 1 : 0, 0)
        .applyQuaternion(onFootGroup.quaternion)
        .applyQuaternion(parentQ.invert());
      b.quaternion.premultiply(_v3Quat.setFromAxisAngle(axis, angle));
    }
    flex('Hips', -0.06 * swing, true);
    flex('Spine', -(0.06 + 0.1 * jog) * stride);
    flex('Chest', 0.16 * swing, true);
    flex('Cloak_Back_1', -0.09 * stride);
    flex('Cloak_Back_2', -0.13 * stride);
    flex('Cloak_Back_3', -0.08 * stride);
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? 1 : -1;
      const reach = sign * swing;
      const lift = Math.max(0, -sign * Math.sin(phase)) * stride * (1 - tuck);
      const knee = lift * (0.86 + 0.48 * jog) + 0.74 * tuck;
      const thigh = reach * (0.48 + 0.21 * jog) + 0.52 * knee + tuck * (sign > 0 ? 0.54 : -0.14);
      flex('Thigh.' + side, thigh);
      flex('Shin.' + side, -knee);
      flex('Foot.' + side, 0.78 * (knee - thigh) - 0.32 * lift);
      flex('UpperArm.' + side, -reach * (0.36 + 0.2 * jog) - 0.14 * stride);
      flex('Forearm.' + side, (0.28 + 0.63 * jog) * stride + 0.15 * tuck);
    }
  }

  /**
   * Steps the V3 skeletal hero (Ride_Skiff), additive wind sway on secondary
   * cloth bones, and Simoon glider wing deployment. Called automatically at the
   * end of updatePhysics; safe to call again with the same elapsed (no-op).
   */
  function updateV3Animation(dt, elapsed) {
    if (!v3State) return false;
    if (typeof elapsed !== 'number' || !Number.isFinite(elapsed)) elapsed = 0;
    if (elapsed === lastV3AnimElapsed) return false;
    lastV3AnimElapsed = elapsed;
    const stepDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0));
    if (stepDt <= 0) return true;

    const st = v3State;
    const speed = Math.max(0, state.speed || 0);
    const foot = state.locomotionMode === 'foot';
    const speedN = Math.min(1, speed / (foot ? 7.4 : 24));

    // 1. Skeletal Ride_Skiff loop, speed-coupled timeScale
    st.mixer.timeScale = 0.85 + Math.min(0.7, speed / 28);
    for (const { b,q } of st.poses) b.quaternion.copy(q);
    st.mixer.update(stepDt);
    for (const { b,q } of st.poses) q.copy(b.quaternion);
    if (foot) animateStride(st,stepDt,speed);

    // 2. Additive wind sway on scarf + cape (post-mixer so the rig stays intact)
    const windAmp = 0.028 + speedN * 0.062 + st.wingDeployVis * 0.028;
    const glideBoost = state.isGliding ? 1.35 : 1.0;
    for (let i = 0; i < 4; i++) {
      const wb = st.windBones['Scarf_' + (i + 1)];
      if (!wb) continue;
      const ph = elapsed * (4.4 + speedN * 3.2) - i * 0.72;
      const seg = windAmp * (0.55 + i * 0.26) * glideBoost;
      _v3Euler.set(
        Math.cos(ph * 0.83 + 0.5) * seg * 0.55 - state.roll * 0.03 * (i + 1),
        Math.sin(ph) * seg + state.roll * (0.08 + i * 0.035),
        Math.sin(ph * 1.27 + 0.9) * seg * 0.7 - state.roll * 0.05 * (i + 1)
      );
      _v3Quat.setFromEuler(_v3Euler);
      wb.bone.quaternion.multiply(_v3Quat);
    }
    for (let i = 0; i < 3; i++) {
      const wb = st.windBones['Cloak_Back_' + (i + 1)];
      if (!wb) continue;
      const ph = elapsed * (3.1 + speedN * 2.4) - i * 0.85;
      // Keep upper back (i === 0, beneath parchment scroll) taut; let lower cape billow cleanly
      const seg = windAmp * (i === 0 ? 0.16 : (0.38 + i * 0.22)) * glideBoost;
      _v3Euler.set(
        Math.sin(ph) * seg * 0.7 + state.roll * 0.03,
        Math.cos(ph * 0.77 + 0.3) * seg * 0.4,
        Math.sin(ph * 1.13 + 1.4) * seg * 0.5 - state.roll * (0.08 + i * 0.04)
      );
      _v3Quat.setFromEuler(_v3Euler);
      wb.bone.quaternion.multiply(_v3Quat);
    }
    for (const key of ['Cloak_L_1', 'Cloak_L_2', 'Cloak_R_1', 'Cloak_R_2']) {
      const wb = st.windBones[key];
      if (!wb) continue;
      const side = key.indexOf('_L_') !== -1 ? -1 : 1;
      const tier = key.endsWith('_2') ? 1 : 0;
      const ph = elapsed * (3.4 + speedN * 2.2) + side * 0.6 - tier * 0.5;
      const seg = windAmp * (0.38 + tier * 0.25);
      _v3Euler.set(
        Math.sin(ph) * seg * 0.5,
        Math.cos(ph * 0.9) * seg * 0.35,
        side * (Math.sin(ph * 1.2 + 0.7) * seg * 0.5 + state.roll * 0.06)
      );
      _v3Quat.setFromEuler(_v3Euler);
      wb.bone.quaternion.multiply(_v3Quat);
    }

    // 3. Simoon glider wings: 0 = swept aft / folded, 1 = wide deployed
    const deployTarget = THREE.MathUtils.clamp(state.wingDeploy || 0, 0, 1);
    st.wingDeployVis = THREE.MathUtils.lerp(st.wingDeployVis, deployTarget, 1 - Math.exp(-9.0 * stepDt));
    const deploy = st.wingDeployVis;
    const fold = 1 - deploy;
    const tipFlex = deploy * (
      Math.sin(elapsed * 4.5) * 0.03 +
      state.roll * 0.55 +
      Math.sin(elapsed * 3.1) * 0.012 * speedN
    );
    for (const wing of st.wings) {
      const s = wing.side; // -1 = left (Wing_L), +1 = right (Wing_R)
      // Sweep aft toward +Z about parent Y through the brass knuckle pivot
      _v3Euler.set(0, -s * st.wingFoldSweep * fold, 0);
      _v3Quat.setFromEuler(_v3Euler);
      wing.obj.quaternion.copy(wing.restQ).premultiply(_v3Quat);
      // Wingtip sail flex + bank coupling, plus tuck while folded
      _v3Euler.set(0, 0, s * (tipFlex + fold * st.wingFoldDroop));
      _v3Quat.setFromEuler(_v3Euler);
      wing.obj.quaternion.premultiply(_v3Quat);
    }

    // Keep every render pass (lit, normal/ID, shadow, reflection) on the same pose
    st.group.updateMatrixWorld(true);
    return true;
  }

  /**
   * Updates camera smoothly across:
   * - 'title': sweeping scenic Moebius vista across the dunes & Central Sanctuary
   * - 'play': graceful auto-recentering 3rd-person follow + mouse-drag orbit & zoom
   * - 'photo': free orbit/zoom or curated framing presets
   */
  function updateCamera(camera, dt, elapsed, mode, photoPreset = 'free') {
    if (mode === 'title') {
      const sway = Math.sin(elapsed * 0.16) * 2.6;
      const desiredPos = new THREE.Vector3(56.5 + sway, spawnY + 5.0 + Math.sin(elapsed * 0.24) * 0.45, 117.5);
      const desiredLook = new THREE.Vector3(81.5 + sway * 0.25, 4.4, 86.0);
      camState.currentPos.lerp(desiredPos, Math.min(1, dt * 3.0));
      camState.currentLook.lerp(desiredLook, Math.min(1, dt * 3.0));
      camera.position.copy(camState.currentPos);
      camera.lookAt(camState.currentLook);
      return;
    }

    if (mode === 'photo' && photoPreset === 'custom') {
      return;
    }

    if (mode === 'photo' && photoPreset !== 'free') {
      const fwdX = -Math.sin(state.yaw);
      const fwdZ = -Math.cos(state.yaw);
      const rightX = Math.cos(state.yaw);
      const rightZ = -Math.sin(state.yaw);
      const p = state.position;

      let targetPos;
      let targetLook;
      let targetFov = 50;

      if (photoPreset === 'low-wide') {
        targetPos = new THREE.Vector3(p.x - fwdX * 12 + rightX * 5.5, p.y + 1.2, p.z - fwdZ * 12 + rightZ * 5.5);
        targetLook = new THREE.Vector3(p.x + fwdX * 14, p.y + 4.8, p.z + fwdZ * 14);
        targetFov = 60;
      } else if (photoPreset === 'portrait') {
        // Front-3/4 portrait of the V3 hero: face, brass goggles, upturned hood, coral scarf & helm wheel
        targetPos = new THREE.Vector3(p.x + fwdX * 2.2 + rightX * 0.98, p.y + 1.76, p.z + fwdZ * 2.2 + rightZ * 0.98);
        targetLook = new THREE.Vector3(p.x + fwdX * 0.08, p.y + 1.42, p.z + fwdZ * 0.08);
        targetFov = 38;
      } else if (photoPreset === 'closeup') {
        // Intimate portrait of the cloaked traveler, goggled mask, scarf & brass tiller
        targetPos = new THREE.Vector3(p.x + fwdX * 4.6 + rightX * 2.7, p.y + 2.15, p.z + fwdZ * 4.6 + rightZ * 2.7);
        targetLook = new THREE.Vector3(p.x + fwdX * 0.1, p.y + 1.5, p.z + fwdZ * 0.1);
        targetFov = 40;
      } else {
        targetPos = new THREE.Vector3(p.x - fwdX * 34 + rightX * 18, p.y + 34, p.z - fwdZ * 34 + rightZ * 18);
        targetLook = new THREE.Vector3(p.x + fwdX * 10, p.y + 1.5, p.z + fwdZ * 10);
        targetFov = 48;
      }

      const floorY = getTerrainHeight(targetPos.x, targetPos.z) + 1.4;
      if (targetPos.y < floorY) targetPos.y = floorY;

      camState.currentPos.lerp(targetPos, Math.min(1, dt * 4.5));
      camState.currentLook.lerp(targetLook, Math.min(1, dt * 4.5));
      camState.currentFov = THREE.MathUtils.lerp(camState.currentFov, targetFov, Math.min(1, dt * 4.5));
      camera.fov = camState.currentFov;
      camera.updateProjectionMatrix();
      camera.position.copy(camState.currentPos);
      camera.lookAt(camState.currentLook);
      return;
    }

    const foot = state.locomotionMode === 'foot';
    // Play mode or Photo 'free' orbit
    if (!camState.isDragging) {
      camState.idleSinceDrag += dt;
      if (!foot && mode === 'play' && camState.idleSinceDrag > 2.2 && state.speed > 3.5) {
        let diff = state.yaw - camState.orbitYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camState.orbitYaw += diff * Math.min(1, dt * 1.45);
        camState.orbitPitch = THREE.MathUtils.lerp(camState.orbitPitch, state.isGliding ? 0.18 : 0.24, Math.min(1, dt * 1.2));
      }
    }

    const dist = foot ? camState.distance : camState.distance + (mode === 'play' && state.isGliding ? 3.5 : 0) + (mode === 'play' && state.isBoosting ? 1.8 : 0);
    const cosP = Math.cos(camState.orbitPitch);
    const sinP = Math.sin(camState.orbitPitch);
    const desiredPos = new THREE.Vector3(
      state.position.x + Math.sin(camState.orbitYaw) * cosP * dist,
      state.position.y + (foot ? 1.45 : 2.4) + sinP * dist,
      state.position.z + Math.cos(camState.orbitYaw) * cosP * dist
    );

    const camFloor = getTerrainHeight(desiredPos.x, desiredPos.z) + 1.8;
    if (desiredPos.y < camFloor) desiredPos.y = camFloor;

    const desiredLook = new THREE.Vector3(
      state.position.x - Math.sin(camState.orbitYaw) * (foot ? 0 : 6.0),
      state.position.y + (foot ? 1.45 : 2.3),
      state.position.z - Math.cos(camState.orbitYaw) * (foot ? 0 : 6.0)
    );

    const smooth = mode === 'photo' ? 8.5 : 6.2;
    camState.currentPos.lerp(desiredPos, Math.min(1, dt * smooth));
    camState.currentLook.lerp(desiredLook, Math.min(1, dt * (smooth + 1.5)));

    const targetFov = foot && mode === 'play' ? 48 : mode === 'play' ? (state.isBoosting ? 61 : (state.isGliding ? 58 : 54)) : 52;
    if (Math.abs(camState.currentFov - targetFov) > 0.05) {
      camState.currentFov = THREE.MathUtils.lerp(camState.currentFov, targetFov, Math.min(1, dt * 4.5));
      camera.fov = camState.currentFov;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(camState.currentPos);
    camera.position.y += cameraKick * Math.cos(elapsed * 65);
    camera.lookAt(camState.currentLook);
  }

  function startDrag(x, y) {
    camState.isDragging = true;
    camState.lastMouseX = x;
    camState.lastMouseY = y;
    camState.idleSinceDrag = 0;
  }

  function moveDrag(x, y) {
    if (!camState.isDragging) return;
    const dx = x - camState.lastMouseX;
    const dy = y - camState.lastMouseY;
    camState.lastMouseX = x;
    camState.lastMouseY = y;
    camState.orbitYaw -= dx * 0.0055;
    camState.orbitPitch = THREE.MathUtils.clamp(camState.orbitPitch + dy * 0.0042, -0.06, 1.15);
    camState.idleSinceDrag = 0;
  }

  function endDrag() {
    camState.isDragging = false;
  }

  function zoom(deltaY) {
    const foot = state.locomotionMode === 'foot';
    camState.distance = THREE.MathUtils.clamp(camState.distance + deltaY * 0.012, foot ? 3.5 : 8.5, foot ? 14 : 32);
  }

  return {
    root,
    state,
    camState,
    setKey,
    clearKeys,
    triggerPulse,
    resetChains,
    attachVfx, attachPhysics, teleport, toggleDismount, recallSkiff,
    attachV3Visuals,
    updateV3Animation,
    isV3Active: () => Boolean(v3State),
    updatePhysics,
    updateCamera,
    startDrag,
    moveDrag,
    endDrag,
    zoom,
  };
}
