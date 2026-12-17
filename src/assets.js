import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { createMoebiusMaterial } from './shaders.js';

const MODELS_BASE = './assets/models/';
const TEXTURES_BASE = './assets/textures/';

export const V3_TEXTURE_URLS = {
  travertine: `${TEXTURES_BASE}tex_travertine_masonry.png`,
  cloak: `${TEXTURES_BASE}tex_sage_linen_cloak.png`,
  bark: `${TEXTURES_BASE}tex_bark_fluted.png`,
  foliage: `${TEXTURES_BASE}tex_foliage_canopy.png`,
};

export const V3_MODEL_URLS = {
  hero: `${MODELS_BASE}hero_traveler.glb`,
  skiff: `${MODELS_BASE}simoon_skiff.glb`,
  bridge: `${MODELS_BASE}oasis_bridge.glb`,
  treeA: `${MODELS_BASE}umbrella_tree_a.glb`,
  treeB: `${MODELS_BASE}umbrella_tree_b.glb`,
  treeLod1: `${MODELS_BASE}umbrella_tree_lod1.glb`,
};

V3_TEXTURE_URLS.woodDeckAlbedo = TEXTURES_BASE + 'tex_wood_deck_albedo.png';
V3_TEXTURE_URLS.sandstoneAlbedo = TEXTURES_BASE + 'tex_sandstone_albedo.png';
for (const [key, stem] of Object.entries({
  travertine: 'travertine', bark: 'bark', cloak: 'cloak', foliage: 'foliage',
  woodDeck: 'wood_deck', brass: 'metal_brass', sandstone: 'sandstone',
})) {
  V3_TEXTURE_URLS[key + 'Normal'] = TEXTURES_BASE + 'tex_' + stem + '_normal.png';
  V3_TEXTURE_URLS[key + 'Roughness'] = TEXTURES_BASE + 'tex_' + stem + '_roughness.png';
}

const TEXTURE_DEFS = Object.entries(V3_TEXTURE_URLS).map(([key, url]) => ({
  key, url,
  colorSpace: /Normal$|Roughness$/.test(key) ? THREE.NoColorSpace : THREE.SRGBColorSpace,
  wrapS: THREE.RepeatWrapping,
  // Keep the embroidered hem aligned across all three cloak maps.
  wrapT: key.startsWith('cloak') ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping,
}));

const MODEL_DEFS = [
  { key: 'hero', url: V3_MODEL_URLS.hero, required: true },
  { key: 'skiff', url: V3_MODEL_URLS.skiff, required: true },
  { key: 'bridge', url: V3_MODEL_URLS.bridge, required: true },
  { key: 'treeA', url: V3_MODEL_URLS.treeA, required: true },
  { key: 'treeB', url: V3_MODEL_URLS.treeB, required: false },
  { key: 'treeLod1', url: V3_MODEL_URLS.treeLod1, required: false, optional: true },
];

const TREE_SURFACE_BASE = 36;

/**
 * Blender material slot name -> Moebius binding table.
 * Every entry maps one raw Blender PBR slot to a crisp, palette-synced
 * createMoebiusMaterial definition with a unique integer surfaceId so the
 * composer's normal/ID pass draws razor-crisp 0.15mm ink seams between
 * touching materials (cloak vs scarf vs leather vs porcelain vs brass ...).
 */
const MATERIAL_SLOTS = {
  // ── Hero Traveler ───────────────────────────────────────────────────────
  Mat_Cloak: {
    surfaceMaps: 'cloak', normalScale: 0.85, roughness: 0.86,
    subsurface: 0.25,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#ffffff',
    shadowTint: '#edf2f8',
    mapKey: 'cloak',
    mapStrength: 0.88,
    aoStrength: 0.54,
    doubleSided: true,
    hatchMult: 0.85,
    rimStrength: 0.34,
    reliefStrength: 0.14,
    surfaceId: 2,
    inkScale: 0.88,
    castShadow: true,
    receiveShadow: true,
  },
  Mat_Tunic: {
    surfaceMaps: 'cloak', normalScale: 0.35, roughness: 0.88,
    subsurface: 0.22,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#fbf5e8',
    aoStrength: 0.78,
    surfaceId: 3,
    inkScale: 0.85,
  },
  Mat_Trousers: {
    surfaceMaps: 'cloak', normalScale: 0.35, roughness: 0.88,
    subsurface: 0.22,
    light: 'uSandLight',
    shadow: 'uStoneShadow',
    tint: '#e6d3b3',
    aoStrength: 0.75,
    surfaceId: 4,
    inkScale: 0.82,
  },
  Mat_Scarf: {
    surfaceMaps: 'cloak', normalScale: 0.35, roughness: 0.88,
    subsurface: 0.22,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#f48e6a',
    doubleSided: true,
    aoStrength: 0.72,
    rimStrength: 0.36,
    surfaceId: 5,
    inkScale: 0.72,
  },
  Mat_Hood: {
    surfaceMaps: 'cloak', normalScale: 0.35, roughness: 0.88,
    subsurface: 0.22,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#faf3e6',
    aoStrength: 0.80,
    rimStrength: 0.34,
    surfaceId: 6,
    inkScale: 0.86,
  },
  Mat_HatBand: {
    surfaceMaps: 'cloak', normalScale: 0.35, roughness: 0.88,
    subsurface: 0.22,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#7c533c',
    shadowTint: '#654442',
    aoStrength: 0.75,
    surfaceId: 7,
    inkScale: 0.82,
  },
  Mat_Porcelain: {
    surfaceMaps: 'brass', normalScale: 0.22, roughness: 0.38,
    metalness: 0.08,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#fffaf0',
    aoStrength: 0.85,
    rimStrength: 0.32,
    hatchMult: 0.65,
    surfaceId: 8,
    inkScale: 0.90,
  },
  Mat_Skin: {
    light: 'uSandLight',
    shadow: 'uTerracottaShadow',
    tint: '#ebc8a8',
    aoStrength: 0.70,
    hatchMult: 0.55,
    surfaceId: 9,
    inkScale: 0.78,
  },
  Mat_Hair: {
    light: 'uTerracottaShadow',
    shadow: 'uInkColor',
    tint: '#5b3c32',
    shadowTint: '#362228',
    aoStrength: 0.80,
    rimStrength: 0.28,
    surfaceId: 10,
    inkScale: 0.62,
  },
  Mat_Leather: {
    surfaceMaps: 'bark', normalScale: 0.42, roughness: 0.62,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#9c6848',
    shadowTint: '#7a5248',
    aoStrength: 0.84,
    surfaceId: 11,
    inkScale: 0.84,
  },
  Mat_LeatherBoot: {
    surfaceMaps: 'bark', normalScale: 0.42, roughness: 0.62,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#8e6248',
    shadowTint: '#7a5248',
    aoStrength: 0.84,
    surfaceId: 12,
    inkScale: 0.84,
  },
  Mat_LeatherGear: {
    surfaceMaps: 'bark', normalScale: 0.42, roughness: 0.62,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#82553a',
    shadowTint: '#7a5248',
    aoStrength: 0.84,
    surfaceId: 13,
    inkScale: 0.84,
  },
  Mat_LeatherDark: {
    surfaceMaps: 'bark', normalScale: 0.42, roughness: 0.62,
    light: 'uTerracottaShadow',
    shadow: 'uInkColor',
    tint: '#5c3c32',
    aoStrength: 0.82,
    surfaceId: 14,
    inkScale: 0.80,
  },
  Mat_Brass: {
    surfaceMaps: 'brass', normalScale: 0.65, roughness: 0.32,
    metalness: 0.78,
    light: 'uBrassColor',
    shadow: 'uTerracottaShadow',
    tint: '#f3cb6e',
    rimStrength: 0.52,
    aoStrength: 0.72,
    hatchMult: 0.6,
    surfaceId: 15,
    inkScale: 0.88,
  },
  Mat_BrassDark: {
    surfaceMaps: 'brass', normalScale: 0.65, roughness: 0.48,
    metalness: 0.78,
    light: 'uBrassColor',
    shadow: 'uInkColor',
    tint: '#8a6b3e',
    aoStrength: 0.78,
    surfaceId: 16,
    inkScale: 0.84,
  },
  Mat_Parchment: {
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#f5e7c8',
    aoStrength: 0.76,
    surfaceId: 17,
    inkScale: 0.82,
  },
  Mat_GoggleGlass: {
    light: 'uTealAccent',
    shadow: 'uOasisDeep',
    tint: '#7ee6dc',
    emissive: 0.35,
    emissiveColor: '#7be8df',
    rimStrength: 0.55,
    aoStrength: 0.35,
    hatchMult: 0.25,
    surfaceId: 18,
    inkScale: 0.68,
  },
  Mat_Eye: {
    light: 'uInkColor',
    shadow: 'uInkColor',
    tint: '#2b2030',
    emissive: 0.08,
    surfaceId: 19,
    inkScale: 0.45,
  },

  // ── Simoon Hover-Sail Skiff ─────────────────────────────────────────────
  Mat_Hull: {
    surfaceMaps: 'brass', normalScale: 0.22, roughness: 0.38,
    metalness: 0.08,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#fbf5e9',
    aoStrength: 0.82,
    rimStrength: 0.38,
    gouacheStrength: 0.06,
    reliefStrength: 0.12,
    surfaceId: 20,
    inkScale: 0.90,
  },
  Mat_HullTrim: {
    surfaceMaps: 'brass', normalScale: 0.65, roughness: 0.32,
    metalness: 0.78,
    light: 'uBrassColor',
    shadow: 'uTerracottaShadow',
    tint: '#f0c464',
    rimStrength: 0.48,
    aoStrength: 0.68,
    hatchMult: 0.60,
    surfaceId: 21,
    inkScale: 0.88,
  },
  Mat_Deck: {
    surfaceMaps: 'woodDeck', normalScale: 1.15, roughness: 0.76,
    mapKey: 'woodDeckAlbedo', mapStrength: 0.72,
    light: 'uSandLight',
    shadow: 'uStoneShadow',
    tint: '#dfc095',
    aoStrength: 0.84,
    surfaceId: 22,
    inkScale: 0.82,
  },
  Mat_DeckDark: {
    surfaceMaps: 'woodDeck', normalScale: 1.15, roughness: 0.76,
    mapKey: 'woodDeckAlbedo', mapStrength: 0.72,
    light: 'uTerracottaShadow',
    shadow: 'uInkColor',
    tint: '#7e5a44',
    aoStrength: 0.85,
    surfaceId: 23,
    inkScale: 0.80,
  },
  Mat_Seat: {
    surfaceMaps: 'bark', normalScale: 0.42, roughness: 0.62,
    light: 'uTerracottaLight',
    shadow: 'uTerracottaShadow',
    tint: '#c9634b',
    aoStrength: 0.82,
    surfaceId: 24,
    inkScale: 0.85,
  },
  Mat_TurbineDark: {
    surfaceMaps: 'brass', normalScale: 0.65, roughness: 0.48,
    metalness: 0.78,
    light: 'uStoneShadow',
    shadow: 'uInkColor',
    tint: '#4b4658',
    aoStrength: 0.80,
    surfaceId: 25,
    inkScale: 0.84,
  },
  Mat_HoverGlow: {
    light: 'uOasisShallow',
    shadow: 'uTealAccent',
    tint: '#7cf5e8',
    emissive: 0.95,
    emissiveColor: '#78f5e6',
    hatchMult: 0.0,
    aoStrength: 0.0,
    surfaceId: 26,
    inkScale: 0.25,
    excludeFromOutlines: true,
  },
  Mat_WingSail: {
    surfaceMaps: 'cloak', normalScale: 0.25, roughness: 0.5,
    subsurface: 0.65,
    light: 'uOasisShallow',
    shadow: 'uTealAccent',
    tint: '#7ce3d6',
    emissive: 0.22,
    emissiveColor: '#76e8dc',
    doubleSided: true,
    rimStrength: 0.45,
    aoStrength: 0.55,
    hatchMult: 0.45,
    surfaceId: 27,
    inkScale: 0.70,
  },
  Mat_WingSailAmber: {
    surfaceMaps: 'cloak', normalScale: 0.25, roughness: 0.5,
    subsurface: 0.65,
    light: 'uBrassColor',
    shadow: 'uTerracottaLight',
    tint: '#f8be68',
    emissive: 0.32,
    emissiveColor: '#ffcb74',
    doubleSided: true,
    rimStrength: 0.48,
    aoStrength: 0.48,
    hatchMult: 0.35,
    surfaceId: 28,
    inkScale: 0.70,
  },

  // ── Emerald Oasis Bridge ────────────────────────────────────────────────
  Mat_Travertine: {
    surfaceMaps: 'travertine', normalScale: 1.25, roughness: 0.84,
    wetShore: true, weathering: 0.42,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#fffaf0',
    mapKey: 'travertine',
    mapStrength: 0.62,
    aoStrength: 0.66,
    hatchMult: 1.05,
    rimStrength: 0.26,
    reliefStrength: 0.10,
    surfaceId: 30,
    inkScale: 0.90,
    castShadow: true,
    receiveShadow: true,
  },
  Mat_TravertineTrim: {
    surfaceMaps: 'travertine', normalScale: 0.95, roughness: 0.78,
    wetShore: true, weathering: 0.28,
    light: 'uStoneLight',
    shadow: 'uStoneShadow',
    tint: '#fffdf7',
    mapKey: 'travertine',
    mapStrength: 0.30,
    aoStrength: 0.64,
    hatchMult: 0.90,
    rimStrength: 0.32,
    surfaceId: 31,
    inkScale: 0.92,
    castShadow: true,
    receiveShadow: true,
  },
  Mat_DarkBronze: {
    surfaceMaps: 'brass', normalScale: 0.75, roughness: 0.42,
    metalness: 0.72,
    light: 'uTerracottaShadow',
    shadow: 'uInkColor',
    tint: '#4d413e',
    shadowTint: '#2b2430',
    aoStrength: 0.82,
    rimStrength: 0.34,
    surfaceId: 32,
    inkScale: 0.86,
    castShadow: true,
    receiveShadow: true,
  },
  Mat_LanternGlow: {
    light: 'uLanternGlow',
    shadow: 'uBrassColor',
    tint: '#ffdf9e',
    emissive: 1.15,
    emissiveColor: '#ffc870',
    hatchMult: 0.0,
    aoStrength: 0.0,
    surfaceId: 33,
    inkScale: 0.30,
    castShadow: false,
    receiveShadow: false,
    excludeFromOutlines: true,
  },

  // ── Sculpted Umbrella Trees ─────────────────────────────────────────────
  Mat_Bark: {
    surfaceMaps: 'bark', normalScale: 1.55, roughness: 0.9,
    weathering: 0.48,
    light: 'uSandMid',
    shadow: 'uTerracottaShadow',
    tint: '#d8b48e',
    shadowTint: '#9a7e86',
    mapKey: 'bark',
    mapStrength: 0.68,
    aoStrength: 0.54,
    hatchMult: 1.12,
    rimStrength: 0.28,
    reliefStrength: 0.14,
    surfaceId: 36,
    inkScale: 0.72,
    castShadow: true,
    receiveShadow: true,
  },
  Mat_Foliage: {
    windMode: 'canopy', windStrength: 0.24, windFreq: 2.2,
    surfaceMaps: 'foliage', normalScale: 0.95, roughness: 0.62,
    subsurface: 0.68,
    light: 'uFoliageLight',
    shadow: 'uFoliageShadow',
    tint: '#d0eaa8',
    shadowTint: '#7eb29e',
    mapKey: 'foliage',
    mapStrength: 0.52,
    aoStrength: 0.52,
    doubleSided: true,
    hatchMult: 0.85,
    rimStrength: 0.42,
    gouacheStrength: 0.08,
    reliefStrength: 0.0,
    surfaceId: 37,
    inkScale: 0.36,
    castShadow: true,
    receiveShadow: true,
  },
};

const FALLBACK_SLOT = {
  light: 'uStoneLight',
  shadow: 'uStoneShadow',
  tint: '#f2e6d4',
  aoStrength: 0.80,
  hatchMult: 0.95,
  rimStrength: 0.26,
  surfaceId: 45,
  inkScale: 0.82,
  castShadow: true,
  receiveShadow: true,
};

function errorMessage(err) {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err.message) return String(err.message);
  return String(err);
}

function buildMaterialOptions(def, textures, vertexColors) {
  const options = {
    lightUniform: def.light,
    shadowUniform: def.shadow,
    vertexColors,
  };
  if (def.tint !== undefined) options.tint = def.tint;
  if (def.shadowTint !== undefined) options.shadowTint = def.shadowTint;
  if (def.rimStrength !== undefined) options.rimStrength = def.rimStrength;
  if (def.hatchMult !== undefined) options.hatchMult = def.hatchMult;
  if (def.emissive !== undefined) options.emissive = def.emissive;
  if (def.emissiveColor !== undefined) options.emissiveColor = def.emissiveColor;
  if (def.doubleSided !== undefined) options.doubleSided = def.doubleSided;
  if (def.gouacheStrength !== undefined) options.gouacheStrength = def.gouacheStrength;
  if (def.reliefStrength !== undefined) options.reliefStrength = def.reliefStrength;
  if (def.aoStrength !== undefined) options.aoStrength = def.aoStrength;

  if (def.surfaceMaps) {
    options.normalMap = textures?.[def.surfaceMaps + 'Normal'] ?? null;
    options.roughnessMap = textures?.[def.surfaceMaps + 'Roughness'] ?? null;
  }
  for (const key of ['windMode', 'windStrength', 'windFreq', 'normalScale', 'roughness', 'metalness', 'subsurface', 'wetShore', 'weathering']) {
    if (def[key] !== undefined) options[key] = def[key];
  }
  if (def.mapKey) {
    const tex = textures ? textures[def.mapKey] : null;
    if (tex) {
      options.map = tex;
      options.mapStrength = def.mapStrength !== undefined ? def.mapStrength : 1.0;
    } else {
      options.mapStrength = 0.0;
    }
  }
  return options;
}

function disposeMaterial(material) {
  if (!material) return;
  const list = Array.isArray(material) ? material : [material];
  const seen = new Set();
  for (const mat of list) {
    if (!mat || seen.has(mat)) continue;
    seen.add(mat);
    if (typeof mat.dispose === 'function') {
      try { mat.dispose(); } catch (_) { /* ignore */ }
    }
    // Release any textures embedded in the original PBR material.
    for (const key of Object.keys(mat)) {
      const value = mat[key];
      if (value && value.isTexture && typeof value.dispose === 'function') {
        try { value.dispose(); } catch (_) { /* ignore */ }
      }
    }
  }
}

/**
 * Replace every raw Blender PBR material on `root` with palette-synced
 * createMoebiusMaterial shaders. SkinnedMesh objects are never recreated —
 * only `mesh.material` is swapped, so skeletons and bone bindings stay intact.
 */
function bindMoebiusMaterials(root, shared, textures, {
  treeOffsets = false,
  warnedSlots = new Set(),
} = {}) {
  const cache = new Map();
  const createdMaterials = [];
  const oldMaterials = new Set();
  const excludeFromOutlines = [];
  const slots = [];
  const replacements = [];
  let meshCount = 0;

  root.traverse((obj) => {
    if (!obj || !obj.isMesh) return;
    meshCount += 1;

    const geometry = obj.geometry;
    const hasVertexColors = Boolean(
      geometry && geometry.attributes && geometry.attributes.color
    );
    const oldRef = obj.material;
    const oldList = Array.isArray(oldRef) ? oldRef : [oldRef];
    const newList = [];
    let primaryDef = null;

    for (const oldMat of oldList) {
      const slotName = oldMat && oldMat.name ? oldMat.name : '';
      let def = MATERIAL_SLOTS[slotName];
      if (!def) {
        def = FALLBACK_SLOT;
        const warnKey = slotName || '<unnamed>';
        if (!warnedSlots.has(warnKey)) {
          warnedSlots.add(warnKey);
          console.warn(
            `[assets] Unknown material slot "${warnKey}" — using neutral Moebius stone fallback.`
          );
        }
      }
      if (!primaryDef) primaryDef = def;

      const cacheKey = `${slotName || '<fallback>'}|${hasVertexColors ? 'vc' : 'novc'}`;
      let mat = cache.get(cacheKey);
      if (!mat) {
        mat = createMoebiusMaterial(
          shared,
          buildMaterialOptions(def, textures, hasVertexColors)
        );
        mat.name = slotName ? `${slotName}__Moebius` : 'Moebius_Fallback';
        mat.userData.isMoebiusAssetMaterial = true;
        mat.userData.slotName = slotName || null;
        mat.userData.surfaceId = def.surfaceId;
        mat.userData.inkScale = def.inkScale;
        cache.set(cacheKey, mat);
        createdMaterials.push(mat);
      }
      newList.push(mat);
      if (!slots.includes(slotName || '<fallback>')) slots.push(slotName || '<fallback>');
    }

    for (const oldMat of oldList) {
      if (oldMat) oldMaterials.add(oldMat);
    }

    replacements.push({
      mesh: obj,
      newMaterial: Array.isArray(oldRef) ? newList : newList[0],
      def: primaryDef,
    });
  });

  // Second pass: swap references, then release originals (never before all swaps).
  for (const { mesh, newMaterial, def } of replacements) {
    mesh.material = newMaterial;
    if (!mesh.userData || typeof mesh.userData !== 'object') mesh.userData = {};
    mesh.userData.surfaceId = def.surfaceId;
    if (def.windMode) {
      mesh.userData.windMode = def.windMode;
      mesh.userData.windStrength = def.windStrength;
    }
    mesh.userData.inkScale = def.inkScale;
    mesh.userData.moebiusSlot = def === FALLBACK_SLOT ? null : Object.keys(MATERIAL_SLOTS).find((k) => MATERIAL_SLOTS[k] === def) || null;
    if (treeOffsets && def.surfaceId >= TREE_SURFACE_BASE) {
      mesh.userData.surfaceOffset = def.surfaceId - TREE_SURFACE_BASE;
    }
    if (def.castShadow !== undefined) mesh.castShadow = !!def.castShadow;
    if (def.receiveShadow !== undefined) mesh.receiveShadow = !!def.receiveShadow;
    if (def.excludeFromOutlines && !excludeFromOutlines.includes(mesh)) {
      excludeFromOutlines.push(mesh);
    }
  }

  for (const oldMat of oldMaterials) disposeMaterial(oldMat);

  return {
    createdMaterials,
    excludeFromOutlines,
    meshCount,
    materialCount: createdMaterials.length,
    slots,
  };
}

function countTriangles(root) {
  let triangles = 0;
  root.traverse((obj) => {
    if (!obj || !obj.isMesh || !obj.geometry) return;
    const geometry = obj.geometry;
    if (geometry.index) {
      triangles += Math.floor(geometry.index.count / 3);
    } else if (geometry.attributes && geometry.attributes.position) {
      triangles += Math.floor(geometry.attributes.position.count / 3);
    }
  });
  return triangles;
}

function computeBounds(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0));
  return box;
}

function boundsToPlain(box) {
  if (!box) return null;
  return {
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
    size: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z],
    center: [(box.min.x + box.max.x) * 0.5, (box.min.y + box.max.y) * 0.5, (box.min.z + box.max.z) * 0.5],
  };
}

function logAssetSummary(name, triangles, sizeBytes, bounds, extra = '') {
  const b = boundsToPlain(bounds);
  const min = b.min.map((v) => v.toFixed(2)).join(', ');
  const max = b.max.map((v) => v.toFixed(2)).join(', ');
  const size = b.size.map((v) => v.toFixed(2)).join(' x ');
  const kb = sizeBytes ? `${(sizeBytes / 1024).toFixed(0)} KB` : 'size n/a';
  console.info(
    `[assets] ${name}: ${triangles} tris, ${kb}, bounds min(${min}) max(${max}) size(${size})${extra ? ' — ' + extra : ''}`
  );
}

/**
 * Index every Bone under `root` by name, plus sanitized aliases
 * (e.g. `Thigh.L` -> `ThighL`, `Thigh_L`, `thigh.l`) so animation/player code
 * never breaks on Blender dot-sanitization differences.
 */
export function inspectBoneMap(root) {
  const byName = {};
  const names = [];
  if (!root || typeof root.traverse !== 'function') {
    return { byName, names };
  }

  const bones = [];
  root.traverse((obj) => {
    if (obj && obj.isBone) bones.push(obj);
  });

  const canonical = new Set();
  for (const bone of bones) {
    const name = bone.name || '';
    if (name) {
      if (!(name in byName)) byName[name] = bone;
      if (!canonical.has(name)) {
        canonical.add(name);
        names.push(name);
      }
    }
  }

  const addAlias = (alias, bone) => {
    if (alias && !(alias in byName)) byName[alias] = bone;
  };
  for (const bone of bones) {
    const name = bone.name || '';
    if (!name) continue;
    // Dot-sanitized forms: `Thigh.L` -> `ThighL` / `Thigh_L` (and vice versa).
    addAlias(name.replace(/\./g, ''), bone);
    addAlias(name.replace(/\./g, '_'), bone);
    addAlias(name.replace(/[^A-Za-z0-9_]/g, ''), bone);
    // GLTFLoader sanitizes `Thigh.L` to `ThighL`; re-expose the Blender dotted
    // and snake_case spellings so lookups by either convention resolve.
    const lr = /^(.+?)([LR])$/.exec(name);
    if (lr) {
      addAlias(`${lr[1]}.${lr[2]}`, bone);
      addAlias(`${lr[1]}_${lr[2]}`, bone);
    }
    addAlias(name.toLowerCase(), bone);
  }

  return { byName, names };
}

function loadTexture(renderer, def) {
  return new Promise((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      def.url,
      (texture) => {
        try {
          texture.name = `tex_${def.key}`;
          texture.colorSpace = def.colorSpace;
          texture.flipY = false;
          texture.wrapS = def.wrapS;
          texture.wrapT = def.wrapT;
          let maxAniso = 8;
          try {
            if (renderer && renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function') {
              maxAniso = renderer.capabilities.getMaxAnisotropy() || 8;
            }
          } catch (_) { /* ignore */ }
          texture.anisotropy = Math.max(1, Math.min(maxAniso, 8));
          texture.generateMipmaps = true;
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.magFilter = THREE.LinearFilter;
          texture.needsUpdate = true;
          resolve(texture);
        } catch (err) {
          reject(err);
        }
      },
      undefined,
      (err) => reject(new Error(`Failed to load texture ${def.url}: ${errorMessage(err)}`))
    );
  });
}

async function loadGlb(url) {
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}${response.statusText ? ' ' + response.statusText : ''} for ${url}`);
  }
  const buffer = await response.arrayBuffer();
  if (!buffer || buffer.byteLength < 12) {
    throw new Error(`Invalid or empty GLB payload for ${url}`);
  }
  const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : undefined;
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, base);
  if (!gltf || !gltf.scene) {
    throw new Error(`GLB parsed without a scene: ${url}`);
  }
  return { gltf, sizeBytes: buffer.byteLength };
}

function buildAssetRecord(gltf, shared, textures, { treeOffsets = false, warnedSlots } = {}) {
  const root = gltf.scene;
  const binding = bindMoebiusMaterials(root, shared, textures, { treeOffsets, warnedSlots });
  const bounds = computeBounds(root);
  const triangles = countTriangles(root);
  return { root, binding, bounds, triangles };
}

/**
 * Load all V3 Blender GLB assets and seamless PNG textures in parallel.
 * A failure on one asset never hides or cancels the others.
 */
export async function loadV3Assets(renderer, shared, onProgress = null) {
  const tasks = [
    ...TEXTURE_DEFS.map((def) => ({
      kind: 'texture',
      key: def.key,
      run: () => loadTexture(renderer, def),
    })),
    ...MODEL_DEFS.map((def) => ({
      kind: 'model',
      key: def.key,
      run: () => loadGlb(def.url),
    })),
  ];
  const total = tasks.length;
  let loaded = 0;

  const report = (payload) => {
    if (typeof onProgress !== 'function') return;
    try {
      onProgress(payload);
    } catch (_) { /* progress listeners must never break loading */ }
  };

  report({ loaded: 0, total, name: null, key: null, kind: null, ok: null, error: null });

  const settled = await Promise.allSettled(
    tasks.map(async (task) => {
      try {
        const value = await task.run();
        loaded += 1;
        report({ loaded, total, name: task.key, key: task.key, kind: task.kind, ok: true, error: null });
        return { task, ok: true, value, error: null };
      } catch (err) {
        loaded += 1;
        const message = errorMessage(err);
        report({ loaded, total, name: task.key, key: task.key, kind: task.kind, ok: false, error: message });
        return { task, ok: false, value: null, error: message };
      }
    })
  );

  const textures = {};
  const stats = { textures: {} };
  for (const { key } of TEXTURE_DEFS) {
    textures[key] = null;
    // Oasis prop materials look up PNG stems. Keep aliases out of stats and disposal.
    const stem = V3_TEXTURE_URLS[key].split('/').pop().slice(0, -4);
    Object.defineProperty(textures, stem, { get: () => textures[key] });
    stats.textures[key] = { ok: false, error: null, width: 0, height: 0 };
  }
  const rawModels = {};
  const warnedSlots = new Set();
  const createdMaterials = new Set();
  const loadedRoots = new Set();
  const excludeFromOutlines = [];

  for (const entry of settled) {
    if (entry.status !== 'fulfilled') {
      // Should be unreachable (each task catches), but stay defensive.
      const task = tasks[settled.indexOf(entry)];
      if (task && task.kind === 'texture') {
        stats.textures[task.key].error = errorMessage(entry.reason);
      }
      continue;
    }
    const { task, ok, value, error } = entry.value;
    if (task.kind === 'texture') {
      const texStat = stats.textures[task.key];
      if (ok && value) {
        textures[task.key] = value;
        texStat.ok = true;
        texStat.error = null;
        texStat.width = value.image ? (value.image.width || 0) : 0;
        texStat.height = value.image ? (value.image.height || 0) : 0;
        texStat.wrapS = value.wrapS === THREE.RepeatWrapping ? 'RepeatWrapping' : 'ClampToEdgeWrapping';
        texStat.wrapT = value.wrapT === THREE.RepeatWrapping ? 'RepeatWrapping' : 'ClampToEdgeWrapping';
        texStat.flipY = value.flipY;
        texStat.colorSpace = value.colorSpace === THREE.SRGBColorSpace ? 'SRGBColorSpace' : String(value.colorSpace);
        console.info(
          `[assets] texture ${task.key}: ${texStat.width}x${texStat.height}, wrapT=${texStat.wrapT}, flipY=${value.flipY}`
        );
      } else {
        texStat.ok = false;
        texStat.error = error;
        console.warn(`[assets] texture ${task.key} failed: ${error}`);
      }
    } else {
      rawModels[task.key] = { ok, value, error, url: V3_MODEL_URLS[task.key] };
    }
  }

  const result = {
    ok: false,
    hero: null,
    skiff: null,
    bridge: null,
    treeA: null,
    treeB: null,
    treeLod1: null,
    textures,
    excludeFromOutlines,
    stats,
    dispose: null,
  };

  const registerAsset = (key, built, sizeBytes) => {
    for (const mat of built.binding.createdMaterials) createdMaterials.add(mat);
    loadedRoots.add(built.root);
    for (const mesh of built.binding.excludeFromOutlines) {
      if (!excludeFromOutlines.includes(mesh)) excludeFromOutlines.push(mesh);
    }
    return {
      root: built.root,
      bounds: built.bounds,
      triangles: built.triangles,
      binding: built.binding,
      sizeBytes,
    };
  };

  const statBase = (key) => ({
    ok: false,
    error: null,
    triangles: 0,
    sizeBytes: 0,
    bounds: null,
    boundingBox: null,
    url: V3_MODEL_URLS[key],
    meshes: 0,
    materials: 0,
    slots: [],
    excludeFromOutlines: 0,
  });

  // ── Hero Traveler ───────────────────────────────────────────────────────
  stats.hero = statBase('hero');
  const heroRaw = rawModels.hero;
  if (heroRaw && heroRaw.ok) {
    try {
      const built = buildAssetRecord(heroRaw.value.gltf, shared, textures, { warnedSlots });
      const rec = registerAsset('hero', built, heroRaw.value.sizeBytes);
      const clips = Array.isArray(heroRaw.value.gltf.animations) ? heroRaw.value.gltf.animations : [];
      const clipMap = {};
      for (const clip of clips) {
        if (clip && clip.name) clipMap[clip.name] = clip;
      }
      const boneInfo = inspectBoneMap(rec.root);
      const skinnedMeshes = [];
      rec.root.traverse((obj) => {
        if (obj && obj.isSkinnedMesh) skinnedMeshes.push(obj);
      });
      result.hero = {
        root: rec.root,
        clips,
        clipMap,
        bones: boneInfo.byName,
        boneNames: boneInfo.names,
        skinnedMeshes,
        bounds: rec.bounds,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
      };
      Object.assign(stats.hero, {
        ok: true,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
        bounds: boundsToPlain(rec.bounds),
        boundingBox: rec.bounds,
        meshes: built.binding.meshCount,
        materials: built.binding.materialCount,
        slots: built.binding.slots,
        excludeFromOutlines: built.binding.excludeFromOutlines.length,
        clips: clips.map((c) => c.name),
        bones: boneInfo.names.length,
        boneNames: boneInfo.names,
        skinnedMeshes: skinnedMeshes.length,
      });
      logAssetSummary(
        'hero',
        rec.triangles,
        rec.sizeBytes,
        rec.bounds,
        `${boneInfo.names.length} bones, ${skinnedMeshes.length} skinned meshes, ${built.binding.materialCount} materials, clips [${clips.map((c) => c.name).join(', ')}]`
      );
    } catch (err) {
      stats.hero.error = errorMessage(err);
      console.error(`[assets] hero binding failed: ${stats.hero.error}`);
    }
  } else {
    stats.hero.error = heroRaw ? heroRaw.error : 'not loaded';
  }

  // ── Simoon Hover-Sail Skiff ─────────────────────────────────────────────
  stats.skiff = statBase('skiff');
  const skiffRaw = rawModels.skiff;
  if (skiffRaw && skiffRaw.ok) {
    try {
      const built = buildAssetRecord(skiffRaw.value.gltf, shared, textures, { warnedSlots });
      const rec = registerAsset('skiff', built, skiffRaw.value.sizeBytes);
      const wingL = rec.root.getObjectByName('Wing_L') || null;
      const wingR = rec.root.getObjectByName('Wing_R') || null;
      const hoverPods = rec.root.getObjectByName('Skiff_Hover_Pods') || null;
      result.skiff = {
        root: rec.root,
        wingL,
        wingR,
        hoverPods,
        bounds: rec.bounds,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
      };
      Object.assign(stats.skiff, {
        ok: true,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
        bounds: boundsToPlain(rec.bounds),
        boundingBox: rec.bounds,
        meshes: built.binding.meshCount,
        materials: built.binding.materialCount,
        slots: built.binding.slots,
        excludeFromOutlines: built.binding.excludeFromOutlines.length,
        wingL: Boolean(wingL),
        wingR: Boolean(wingR),
        hoverPods: Boolean(hoverPods),
      });
      logAssetSummary(
        'skiff',
        rec.triangles,
        rec.sizeBytes,
        rec.bounds,
        `${built.binding.materialCount} materials, wingL=${Boolean(wingL)}, wingR=${Boolean(wingR)}, hoverPods=${Boolean(hoverPods)}`
      );
    } catch (err) {
      stats.skiff.error = errorMessage(err);
      console.error(`[assets] skiff binding failed: ${stats.skiff.error}`);
    }
  } else {
    stats.skiff.error = skiffRaw ? skiffRaw.error : 'not loaded';
  }

  // ── Emerald Oasis Bridge ────────────────────────────────────────────────
  stats.bridge = statBase('bridge');
  const bridgeRaw = rawModels.bridge;
  if (bridgeRaw && bridgeRaw.ok) {
    try {
      const built = buildAssetRecord(bridgeRaw.value.gltf, shared, textures, { warnedSlots });
      const rec = registerAsset('bridge', built, bridgeRaw.value.sizeBytes);
      result.bridge = {
        root: rec.root,
        bounds: rec.bounds,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
      };
      Object.assign(stats.bridge, {
        ok: true,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
        bounds: boundsToPlain(rec.bounds),
        boundingBox: rec.bounds,
        meshes: built.binding.meshCount,
        materials: built.binding.materialCount,
        slots: built.binding.slots,
        excludeFromOutlines: built.binding.excludeFromOutlines.length,
      });
      logAssetSummary(
        'bridge',
        rec.triangles,
        rec.sizeBytes,
        rec.bounds,
        `${built.binding.materialCount} materials`
      );
    } catch (err) {
      stats.bridge.error = errorMessage(err);
      console.error(`[assets] bridge binding failed: ${stats.bridge.error}`);
    }
  } else {
    stats.bridge.error = bridgeRaw ? bridgeRaw.error : 'not loaded';
  }

  // ── Sculpted Umbrella Trees ─────────────────────────────────────────────
  for (const treeKey of ['treeA', 'treeB']) {
    stats[treeKey] = statBase(treeKey);
    const raw = rawModels[treeKey];
    if (raw && raw.ok) {
      try {
        const built = buildAssetRecord(raw.value.gltf, shared, textures, {
          treeOffsets: true,
          warnedSlots,
        });
        const rec = registerAsset(treeKey, built, raw.value.sizeBytes);
        result[treeKey] = {
          root: rec.root,
          bounds: rec.bounds,
          triangles: rec.triangles,
          sizeBytes: rec.sizeBytes,
        };
        Object.assign(stats[treeKey], {
          ok: true,
          triangles: rec.triangles,
          sizeBytes: rec.sizeBytes,
          bounds: boundsToPlain(rec.bounds),
          boundingBox: rec.bounds,
          meshes: built.binding.meshCount,
          materials: built.binding.materialCount,
          slots: built.binding.slots,
          excludeFromOutlines: built.binding.excludeFromOutlines.length,
        });
        logAssetSummary(
          treeKey,
          rec.triangles,
          rec.sizeBytes,
          rec.bounds,
          `${built.binding.materialCount} materials`
        );
      } catch (err) {
        stats[treeKey].error = errorMessage(err);
        console.error(`[assets] ${treeKey} binding failed: ${stats[treeKey].error}`);
      }
    } else {
      stats[treeKey].error = raw ? raw.error : 'not loaded';
      if (treeKey === 'treeA') {
        console.warn(`[assets] treeA failed to load: ${stats.treeA.error}`);
      } else {
        console.info(`[assets] treeB (optional) unavailable: ${stats.treeB.error}`);
      }
    }
  }

  // ── Tree LOD1 (optional: gracefully fall back to treeA) ─────────────────
  stats.treeLod1 = statBase('treeLod1');
  stats.treeLod1.optional = true;
  const lodRaw = rawModels.treeLod1;
  if (lodRaw && lodRaw.ok) {
    try {
      const built = buildAssetRecord(lodRaw.value.gltf, shared, textures, {
        treeOffsets: true,
        warnedSlots,
      });
      const rec = registerAsset('treeLod1', built, lodRaw.value.sizeBytes);
      result.treeLod1 = {
        root: rec.root,
        bounds: rec.bounds,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
      };
      Object.assign(stats.treeLod1, {
        ok: true,
        triangles: rec.triangles,
        sizeBytes: rec.sizeBytes,
        bounds: boundsToPlain(rec.bounds),
        boundingBox: rec.bounds,
        meshes: built.binding.meshCount,
        materials: built.binding.materialCount,
        slots: built.binding.slots,
      });
      logAssetSummary(
        'treeLod1',
        rec.triangles,
        rec.sizeBytes,
        rec.bounds,
        `${built.binding.materialCount} materials`
      );
    } catch (err) {
      stats.treeLod1.error = errorMessage(err);
      console.error(`[assets] treeLod1 binding failed: ${stats.treeLod1.error}`);
    }
  } else {
    stats.treeLod1.error = lodRaw ? lodRaw.error : 'not loaded';
    stats.treeLod1.fallback = result.treeA ? 'treeA' : null;
    if (result.treeA) {
      result.treeLod1 = result.treeA;
      stats.treeLod1.triangles = result.treeA.triangles;
      stats.treeLod1.bounds = stats.treeA.bounds;
      stats.treeLod1.boundingBox = result.treeA.bounds;
      stats.treeLod1.sizeBytes = result.treeA.sizeBytes || 0;
      stats.treeLod1.usedFallback = true;
      console.info('[assets] treeLod1 unavailable (optional) — falling back to treeA.');
    } else {
      console.info('[assets] treeLod1 unavailable (optional) — no fallback available.');
    }
  }

  result.stats.totalTriangles =
    (result.hero ? result.hero.triangles : 0) +
    (result.skiff ? result.skiff.triangles : 0) +
    (result.bridge ? result.bridge.triangles : 0) +
    (result.treeA ? result.treeA.triangles : 0) +
    (result.treeB ? result.treeB.triangles : 0) +
    (stats.treeLod1.ok && result.treeLod1 ? result.treeLod1.triangles : 0);
  result.stats.excludeFromOutlines = excludeFromOutlines.length;
  result.stats.materials = createdMaterials.size;

  result.ok = Boolean(result.hero && result.skiff && result.bridge && result.treeA);

  // ── Disposal ────────────────────────────────────────────────────────────
  let disposed = false;
  result.dispose = () => {
    if (disposed) return;
    disposed = true;

    const disposedGeometries = new Set();
    for (const root of loadedRoots) {
      if (!root || typeof root.traverse !== 'function') continue;
      root.traverse((obj) => {
        if (!obj || !obj.isMesh) return;
        const geometry = obj.geometry;
        if (geometry && !disposedGeometries.has(geometry)) {
          disposedGeometries.add(geometry);
          if (typeof geometry.dispose === 'function') {
            try { geometry.dispose(); } catch (_) { /* ignore */ }
          }
        }
        // Only our own generated ShaderMaterials (Blender originals were already disposed).
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat && mat.userData && mat.userData.isMoebiusAssetMaterial && !mat.userData.__disposedByAssets) {
            mat.userData.__disposedByAssets = true;
            try { mat.dispose(); } catch (_) { /* ignore */ }
          }
        }
      });
    }

    for (const mat of createdMaterials) {
      if (mat && !mat.userData.__disposedByAssets) {
        mat.userData.__disposedByAssets = true;
        try { mat.dispose(); } catch (_) { /* ignore */ }
      }
    }

    const disposedTextures = new Set();
    for (const key of Object.keys(textures)) {
      const tex = textures[key];
      if (tex && !disposedTextures.has(tex)) {
        disposedTextures.add(tex);
        try { tex.dispose(); } catch (_) { /* ignore */ }
      }
    }
  };

  console.info(
    `[assets] V3 load complete: ok=${result.ok}, total triangles=${result.stats.totalTriangles}, materials=${createdMaterials.size}, excludeFromOutlines=${excludeFromOutlines.length}`
  );

  return result;
}

/**
 * Lightweight clone of a sculpted umbrella tree sharing the exact
 * BufferGeometry & ShaderMaterial instances (zero GPU duplication).
 * Callers may override shadow flags and shift the surfaceId base so each
 * placed tree keeps razor-crisp ink seams against neighbouring materials.
 */
export function cloneTreeInstance(
  treeAsset,
  { castShadow = true, receiveShadow = true, surfaceIdBase = TREE_SURFACE_BASE } = {}
) {
  const src = treeAsset && treeAsset.root ? treeAsset.root : treeAsset;
  if (!src || typeof src.clone !== 'function') return null;

  const copy = src.clone(true);
  copy.traverse((obj) => {
    if (!obj || !obj.isMesh) return;
    obj.castShadow = !!castShadow;
    obj.receiveShadow = !!receiveShadow;
    if (!obj.userData || typeof obj.userData !== 'object') obj.userData = {};
    let offset = 0;
    if (typeof obj.userData.surfaceOffset === 'number') {
      offset = obj.userData.surfaceOffset;
    } else if (typeof obj.userData.surfaceId === 'number') {
      offset = obj.userData.surfaceId - TREE_SURFACE_BASE;
    }
    obj.userData.surfaceId = surfaceIdBase + offset;
  });
  return copy;
}

export const cloneTreeAsset = cloneTreeInstance;
