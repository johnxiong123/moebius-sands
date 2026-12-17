import * as THREE from 'three';

function c(hex) {
  return new THREE.Color(hex);
}

/**
 * Four museum-grade Jean Giraud (Moebius) / Sable inspired color palettes.
 * Every tone is harmonically balanced: sunlit warm pastels paired with
 * color-shifted cool shadows and rich sepia/indigo ink (never harsh pure black).
 */
export const PALETTES = {
  morning: {
    id: 'morning',
    name: '晨曦砂金',
    subtitle: 'Édena · Aube',
    sunDir: new THREE.Vector3(0.62, 0.48, -0.62).normalize(),
    skyZenith: c('#5698bf'),
    skyMid: c('#8ec4d4'),
    skyHorizon: c('#f8dcc2'),
    skyGround: c('#e9b694'),
    sunColor: c('#fff4d8'),
    sunGlow: c('#ffca96'),
    moonColor: c('#f9f1e4'),
    moonRingColor: c('#e6c8b6'),
    starOpacity: 0.12,

    sandLight: c('#f5d5aa'),
    sandMid: c('#e6b389'),
    sandShadow: c('#b48697'),
    sandRim: c('#fff1d5'),

    stoneLight: c('#f2e6d4'),
    stoneShadow: c('#9b8698'),
    terracottaLight: c('#dc7859'),
    terracottaShadow: c('#8d4a5a'),
    brassColor: c('#e4b55c'),
    tealAccent: c('#5ba9a0'),

    oasisShallow: c('#72cbc0'),
    oasisDeep: c('#388590'),
    foliageLight: c('#76b88e'),
    foliageShadow: c('#3c7072'),

    cloudLight: c('#fff4e6'),
    cloudShadow: c('#d5b5b4'),

    inkColor: c('#2d2233'),
    hatchColor: c('#4b354e'),
    hatchStrength: 0.34,
    paperTint: c('#fff7ea'),
    fogColor: c('#f4d2b8'),
    fogDensity: 0.0024,
    glowColor: c('#ffdc85'),
    lanternGlow: c('#ffb866'),
  },

  noon: {
    id: 'noon',
    name: '晴昼碧穹',
    subtitle: 'Arzach · Zénith',
    sunDir: new THREE.Vector3(0.32, 0.84, -0.44).normalize(),
    skyZenith: c('#2d7ec2'),
    skyMid: c('#6ab9dc'),
    skyHorizon: c('#e8eed8'),
    skyGround: c('#e7c798'),
    sunColor: c('#fffbe8'),
    sunGlow: c('#ffe3a8'),
    moonColor: c('#f5f7f2'),
    moonRingColor: c('#b9d6e4'),
    starOpacity: 0.0,

    sandLight: c('#f6e1b5'),
    sandMid: c('#e4be86'),
    sandShadow: c('#a696ad'),
    sandRim: c('#fff8e2'),

    stoneLight: c('#f5efe3'),
    stoneShadow: c('#8e92ab'),
    terracottaLight: c('#e2694f'),
    terracottaShadow: c('#944354'),
    brassColor: c('#eab952'),
    tealAccent: c('#3fa49d'),

    oasisShallow: c('#5ad3c6'),
    oasisDeep: c('#247b8c'),
    foliageLight: c('#6ec086'),
    foliageShadow: c('#32726c'),

    cloudLight: c('#fffcf5'),
    cloudShadow: c('#bfd0db'),

    inkColor: c('#23273b'),
    hatchColor: c('#394163'),
    hatchStrength: 0.30,
    paperTint: c('#fffbf2'),
    fogColor: c('#e6e3cd'),
    fogDensity: 0.0021,
    glowColor: c('#ffe58c'),
    lanternGlow: c('#ffaa58'),
  },

  dusk: {
    id: 'dusk',
    name: '玫瑰暮色',
    subtitle: 'Sable · Crépuscule',
    sunDir: new THREE.Vector3(-0.78, 0.25, -0.57).normalize(),
    skyZenith: c('#3e467a'),
    skyMid: c('#9c688b'),
    skyHorizon: c('#f7a98a'),
    skyGround: c('#c97779'),
    sunColor: c('#ffd79e'),
    sunGlow: c('#ff8b70'),
    moonColor: c('#fce9df'),
    moonRingColor: c('#dba5b3'),
    starOpacity: 0.42,

    sandLight: c('#f2aa82'),
    sandMid: c('#d58074'),
    sandShadow: c('#6d5178'),
    sandRim: c('#ffdcb2'),

    stoneLight: c('#ebd0c2'),
    stoneShadow: c('#665078'),
    terracottaLight: c('#d96152'),
    terracottaShadow: c('#693452'),
    brassColor: c('#f0b254'),
    tealAccent: c('#599d9c'),

    oasisShallow: c('#6cb5b5'),
    oasisDeep: c('#395b7a'),
    foliageLight: c('#729f88'),
    foliageShadow: c('#354f63'),

    cloudLight: c('#ffcfb5'),
    cloudShadow: c('#8f6484'),

    inkColor: c('#28182e'),
    hatchColor: c('#48294d'),
    hatchStrength: 0.40,
    paperTint: c('#ffefe2'),
    fogColor: c('#e69d8c'),
    fogDensity: 0.0027,
    glowColor: c('#ffca72'),
    lanternGlow: c('#ff9848'),
  },

  night: {
    id: 'night',
    name: '星穹秘夜',
    subtitle: 'Nocturne · Étoiles',
    sunDir: new THREE.Vector3(-0.42, 0.62, 0.66).normalize(),
    skyZenith: c('#101936'),
    skyMid: c('#223663'),
    skyHorizon: c('#537299'),
    skyGround: c('#33476b'),
    sunColor: c('#d8ebff'),
    sunGlow: c('#7db3df'),
    moonColor: c('#f4f6ff'),
    moonRingColor: c('#8eb5db'),
    starOpacity: 1.0,

    sandLight: c('#8ea7c9'),
    sandMid: c('#6078a0'),
    sandShadow: c('#2d395e'),
    sandRim: c('#c8e4ff'),

    stoneLight: c('#a9bbd4'),
    stoneShadow: c('#374368'),
    terracottaLight: c('#b46a79'),
    terracottaShadow: c('#4c2e4d'),
    brassColor: c('#e8c374'),
    tealAccent: c('#57d4c2'),

    oasisShallow: c('#4dc8c4'),
    oasisDeep: c('#1e4a6d'),
    foliageLight: c('#56a89b'),
    foliageShadow: c('#244a5c'),

    cloudLight: c('#7a95ba'),
    cloudShadow: c('#32446a'),

    inkColor: c('#121629'),
    hatchColor: c('#252f54'),
    hatchStrength: 0.42,
    paperTint: c('#e4eeff'),
    fogColor: c('#425d85'),
    fogDensity: 0.0028,
    glowColor: c('#7df7e8'),
    lanternGlow: c('#ffc56b'),
  },
};

export const PALETTE_ORDER = ['morning', 'noon', 'dusk', 'night'];

const COLOR_KEYS = [
  'skyZenith', 'skyMid', 'skyHorizon', 'skyGround',
  'sunColor', 'sunGlow', 'moonColor', 'moonRingColor',
  'sandLight', 'sandMid', 'sandShadow', 'sandRim',
  'stoneLight', 'stoneShadow', 'terracottaLight', 'terracottaShadow',
  'brassColor', 'tealAccent', 'oasisShallow', 'oasisDeep',
  'foliageLight', 'foliageShadow', 'cloudLight', 'cloudShadow',
  'inkColor', 'hatchColor', 'paperTint', 'fogColor',
  'glowColor', 'lanternGlow',
];

export function clonePalette(src) {
  const out = {
    id: src.id,
    name: src.name,
    subtitle: src.subtitle,
    sunDir: src.sunDir.clone(),
    starOpacity: src.starOpacity,
    hatchStrength: src.hatchStrength,
    fogDensity: src.fogDensity,
  };
  for (const k of COLOR_KEYS) {
    out[k] = src[k].clone();
  }
  return out;
}

export function lerpPalette(target, from, to, alpha) {
  const t = THREE.MathUtils.clamp(alpha, 0, 1);
  target.sunDir.lerpVectors(from.sunDir, to.sunDir, t).normalize();
  target.starOpacity = THREE.MathUtils.lerp(from.starOpacity, to.starOpacity, t);
  target.hatchStrength = THREE.MathUtils.lerp(from.hatchStrength, to.hatchStrength, t);
  target.fogDensity = THREE.MathUtils.lerp(from.fogDensity, to.fogDensity, t);
  for (const k of COLOR_KEYS) {
    target[k].lerpColors(from[k], to[k], t);
  }
}
