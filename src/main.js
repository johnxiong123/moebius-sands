import { createV5VfxSystem } from './vfx.js';
import * as THREE from 'three';
import {
  PALETTES,
  PALETTE_ORDER,
  clonePalette,
  lerpPalette,
} from './palettes.js';
import {
  MoebiusComposer,
  createCsmShadowRig, OasisReflector,
  createSharedUniforms,
  syncSharedUniforms,
} from './shaders.js';
import { LANDMARKS, OASIS_WATER_LEVEL, createTerrainMesh, getTerrainHeight } from './terrain.js';
import { createWorld } from './world.js';
import { createPlayer } from './player.js';
import { loadV3Assets } from './assets.js';
import { createPhysicsWorld } from './physics.js';
import { createCompassUI, createDialogueUI, createActionPromptUI } from './cover_art.js';
import { HealingAudio } from './audio.js';

const PLATE_NUMERALS = {
  morning: 'PLANCHE I',
  noon: 'PLANCHE II',
  dusk: 'PLANCHE III',
  night: 'PLANCHE IV',
};

// ============================================================================
// 1. RENDERER, SCENE, CAMERA & THREE-PASS MOEBIUS COMPOSER
// ============================================================================
const canvas = document.getElementById('scene-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false, // MoebiusComposer renders crisp custom ink passes at full DPR
  alpha: false,
  preserveDrawingBuffer: true, // Enables instant crisp PNG capture in Photo Mode
  powerPreference: 'high-performance',
});
let activeQualityTier = 'balanced';
const QUALITY_TIERS = {
  balanced: { maxDpr: 1.5, msaaSamples: 2 },
  ultra: { maxDpr: 2.0, msaaSamples: 4 },
};
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_TIERS[activeQualityTier].maxDpr));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
// Three cascaded PCF shadow maps, rendered explicitly once per frame
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.4, 1200);

// ============================================================================
// 1b. DIRECTIONAL SUN / MOON SHADOW LIGHT + PLANAR OASIS REFLECTOR
// ============================================================================
const csmRig = createCsmShadowRig(scene, renderer, { splits: [28, 86, 240] });
const oasisReflector = new OasisReflector(renderer, {
  size: 768,
  waterLevel: OASIS_WATER_LEVEL,
  center: new THREE.Vector3(LANDMARKS.oasis.x, OASIS_WATER_LEVEL, LANDMARKS.oasis.z),
  maxDistance: 240,
});

// Palette transition state
let currentPaletteId = 'morning';
let activePalette = clonePalette(PALETTES.morning);
let transitionFrom = clonePalette(PALETTES.morning);
let transitionTo = PALETTES.morning;
let transitionAlpha = 1.0;

const sharedUniforms = createSharedUniforms(activePalette);
const composer = new MoebiusComposer(renderer, sharedUniforms, window.innerWidth, window.innerHeight, QUALITY_TIERS[activeQualityTier]);

function setQualityTier(tier = 'balanced') {
  const cfg = QUALITY_TIERS[tier] || QUALITY_TIERS.balanced;
  activeQualityTier = QUALITY_TIERS[tier] ? tier : 'balanced';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setQuality(cfg);
  return { tier: activeQualityTier, maxDpr: composer.maxDpr, msaaSamples: composer.msaaSamples };
}

// ============================================================================
// 2. WORLD, TERRAIN, PLAYER & PROCEDURAL HEALING AUDIO
// ============================================================================
const terrain = createTerrainMesh(sharedUniforms);
scene.add(terrain.mesh);

const world = createWorld(scene, sharedUniforms);
const player = createPlayer(scene, sharedUniforms, world.excludeFromOutlines);
const audio = new HealingAudio();

const vfxSystem = createV5VfxSystem(scene, sharedUniforms, world.excludeFromOutlines);
player.attachVfx(vfxSystem);
const compassUI = createCompassUI();
const actionPromptUI = createActionPromptUI();
const dialogueUI = createDialogueUI({ onAdvance: advanceNpcDialogue, onClose: closeNpcDialogue });
let activeDialogueNpc = null;
let activeDialogueLine = null;
let prevPlayerMode = player.state.locomotionMode;
let bgmLoaded = false;
const camFwd = new THREE.Vector3();

function closeNpcDialogue() {
  activeDialogueNpc = activeDialogueLine = null;
  dialogueUI.hide();
}

function advanceNpcDialogue() {
  if (!activeDialogueNpc || activeDialogueLine?.finished) return closeNpcDialogue();
  activeDialogueLine = world.npcSystem.interactWithNpc(activeDialogueNpc.id, world.getAwakenedCount());
  if (!activeDialogueLine) return closeNpcDialogue();
  dialogueUI.show(activeDialogueLine);
  audio.playDialogueChime();
}

function openNpcDialogue(id) {
  activeDialogueNpc = world.npcs.find(n => n.id === id);
  activeDialogueLine = null;
  advanceNpcDialogue();
}

function getNearbyNpc(maxDist = 7.5) {
  return world.npcSystem.getNearbyNpc(player.state.position, maxDist);
}

function updateTravelUI() {
  compassUI.setVisible(appMode === 'play');
  if (appMode !== 'play') return actionPromptUI.clear();
  const { position, locomotionMode: mode, parkedSkiffPos, distToSkiff } = player.state;
  if (mode !== prevPlayerMode) {
    prevPlayerMode = mode;
    audio.playMountToggle(mode === 'skiff');
  }
  actionPromptUI.setModeChip(mode);
  camera.getWorldDirection(camFwd);
  compassUI.update(Math.atan2(camFwd.x, -camFwd.z), position, world.towers, LANDMARKS,
    mode === 'foot' ? parkedSkiffPos : null);
  if (activeDialogueNpc && position.distanceTo(activeDialogueNpc.position) > 13) closeNpcDialogue();
  const near = getNearbyNpc();
  if (dialogueUI.isOpen()) actionPromptUI.clear();
  else if (near) actionPromptUI.setPrompt('E', '与 ' + near.name + ' 交谈');
  else if (mode !== 'foot') actionPromptUI.clear();
  else if (distToSkiff <= 5.8) actionPromptUI.setPrompt('F', '登艇启航');
  else actionPromptUI.setPrompt('G', '召回风帆艇');
}

const events = { footstepCount: 0, collisions: 0, waterSplashes: 0, skiffSplashes: 0 };

// Async V3 Cinema Vertical Slice Asset Pipeline (gracefully keeps procedural fallback if any load fails)
let v3AssetsRef = null;
const v3LoadStatus = {
  ready: false,
  ok: false,
  heroAttached: false,
  worldAttached: false,
  error: null,
  stats: null,
};
const v3AssetsPromise = loadV3Assets(renderer, sharedUniforms)
  .then((assets) => {
    v3AssetsRef = assets;
    v3LoadStatus.stats = assets.stats || null;
    if (assets && world.applyV3Assets) {
      const oasisRes = world.applyV3Assets(assets);
      v3LoadStatus.worldAttached = Boolean(oasisRes && (oasisRes.bridgeMounted || oasisRes.treeCount > 0));
    }
    if (assets && player.attachV3Visuals) {
      v3LoadStatus.heroAttached = Boolean(player.attachV3Visuals(assets));
    }
    v3LoadStatus.ok = Boolean(assets && assets.ok && v3LoadStatus.heroAttached && v3LoadStatus.worldAttached);
    v3LoadStatus.ready = true;
    return v3LoadStatus;
  })
  .catch((err) => {
    if (!v3AssetsRef) world.applyV3Assets(null);
    v3LoadStatus.error = String(err && err.message ? err.message : err);
    v3LoadStatus.ready = true;
    console.warn('[V3 Assets] Falling back to procedural visuals:', err);
    return v3LoadStatus;
  });

let physicsWorld = null;
const v4ReadyPromise = Promise.all([v3AssetsPromise, createPhysicsWorld().catch(error => {
  console.warn('Using fallback skiff physics', error);
  return null;
})])
  .then(([, physics]) => {
    if (!physics) return false;
    const { oasisBridge, treeSpecs, staticColliders, dynamicProps } = world.physicsData;
    const [x, y, z] = oasisBridge.center;
    physics.registerStandardLandmarks();
    physics.registerOasisBridge({ x, y, z }, oasisBridge.rotY);
    physics.registerTrees(treeSpecs.map(([x, y, z, scale]) => ({ x, y, z, scale })));
    physics.registerStaticColliders(staticColliders);
    physics.registerStaticColliders(world.getNpcColliders());
    physics.registerDynamicProps(dynamicProps);
    player.attachPhysics(physics, {
      onFootstep(surfaceType, speed) {
        events.footstepCount++;
        audio.playFootstep(surfaceType, speed);
      },
      // Player already emits the corresponding impact and splash VFX.
      onCollision(hit) {
        events.collisions++;
        events.lastSurface = hit.surfaceType;
        audio.playCollisionImpact(hit.surfaceType, hit.strength / 6);
      },
      onWaterSplash(sp) {
        events.waterSplashes++;
        if (sp.source === 'skiff') events.skiffSplashes++;
        audio.playWaterSplash(sp.strength);
      },
    });
    physicsWorld = physics;
    return true;
  })
  .catch(error => {
    console.warn('Using fallback skiff physics', error);
    return false;
  });

function getDynamicProps() {
  return world.physicsData.dynamicProps.map(({ id, kind, mesh }) => ({ id, kind, pos: mesh.position.toArray() }));
}

// Player hover-skiff & traveler cast real shadows on sand and structures (translucent sail & glow stay excluded)
player.root.traverse((obj) => {
  if (!obj.isMesh) return;
  const m = obj.material;
  if (!m || !m.uniforms || !m.uniforms.uMatLight) return;
  const emissive = m.uniforms.uEmissive ? m.uniforms.uEmissive.value : 0;
  obj.castShadow = emissive < 0.6;
  obj.receiveShadow = true;
  if (obj.userData.inkScale === undefined) obj.userData.inkScale = 0.9;
});

// ============================================================================
// 3. UI BINDINGS & GAME MODES ('title' | 'play' | 'photo')
// ============================================================================
let appMode = 'title';
let photoPreset = 'free';
let bdFramed = false;
let toastTimer = null;
let lastDiscoveredZone = 'dunes';
const discoveredZones = new Set(['dunes']);

const elTowerEmblems = document.getElementById('tower-emblems');
const elMoteCount = document.getElementById('mote-count');
const elMoteTotal = document.getElementById('mote-total');
const elToast = document.getElementById('poetic-toast');
const elToastText = document.getElementById('toast-text');
const elTowerPrompt = document.getElementById('tower-prompt');
const elTowerPromptText = document.getElementById('tower-prompt-text');
const elHelpPanel = document.getElementById('help-panel');
const elBtnHelp = document.getElementById('btn-help');
const elBtnMute = document.getElementById('btn-mute');
const elIconSoundOn = document.getElementById('icon-sound-on');
const elIconSoundOff = document.getElementById('icon-sound-off');
const elSliderInk = document.getElementById('slider-ink');
const elSliderHatch = document.getElementById('slider-hatch');
const elBtnFrame = document.getElementById('btn-frame-toggle');
const elCaptionLeft = document.getElementById('bd-caption-left');
const elCaptionRight = document.getElementById('bd-caption-right');

// Populate 5 hand-drawn diamond wind-chime tower emblems
elMoteTotal.textContent = String(world.totalMotes);
const emblemEls = [];
for (let i = 0; i < world.totalTowers; i++) {
  const span = document.createElement('span');
  span.className = 'tower-emblem';
  span.title = world.towers[i].spec.name;
  span.innerHTML = `<svg viewBox="0 0 20 20" width="17" height="17">
    <path d="M10 1.8 L18.2 10 L10 18.2 L1.8 10 Z" fill="none" stroke="currentColor" stroke-width="1.45" />
    <path class="inner-fill" d="M10 5.6 L14.4 10 L10 14.4 L5.6 10 Z" fill="currentColor" opacity="0.22" />
  </svg>`;
  elTowerEmblems.appendChild(span);
  emblemEls.push(span);
}

function showToast(message, durationMs = 4200) {
  elToastText.textContent = message;
  elToast.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elToast.classList.remove('visible');
  }, durationMs);
}

function setMode(nextMode) {
  appMode = nextMode;
  document.body.dataset.mode = nextMode;
  if (nextMode !== 'play') {
    closeNpcDialogue();
    player.clearKeys();
  }
  if (nextMode === 'photo') {
    updateFrameCaption();
  }
}

function updateFrameCaption() {
  const pal = PALETTES[currentPaletteId];
  const plate = PLATE_NUMERALS[currentPaletteId] || 'PLANCHE I';
  elCaptionLeft.textContent = `${plate} · LES DUNES D'EDENA`;
  elCaptionRight.textContent = `${pal.name} · ${pal.subtitle.toUpperCase()}`;
}

function selectPalette(id, silent = false) {
  if (!PALETTES[id]) return;
  if (id === currentPaletteId && transitionAlpha >= 1) return;
  currentPaletteId = id;
  transitionFrom = clonePalette(activePalette);
  transitionTo = PALETTES[id];
  transitionAlpha = 0.0;

  document.body.dataset.palette = id;
  document.querySelectorAll('[data-palette-btn]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.paletteBtn === id);
  });
  updateFrameCaption();

  if (!silent) {
    audio.playPaletteChime(PALETTE_ORDER.indexOf(id));
    if (appMode === 'play') {
      showToast(`${PALETTES[id].name} · ${PALETTES[id].subtitle}`, 2600);
    }
  }
}

function handleResonance() {
  audio.unlock();
  player.triggerPulse();
  audio.playResonancePulse();

  physicsWorld?.applyResonanceImpulse(player.state.position, 34, 18);
  world.triggerResonanceAt(player.state.position, {
    onTowerAwaken(tower, litCount, total) {
      const el = emblemEls[tower.index];
      if (el) {
        el.classList.add('lit');
        const inner = el.querySelector('.inner-fill');
        if (inner) inner.setAttribute('opacity', '0.92');
      }
      audio.playTowerAwaken(litCount);
      showToast(`已点亮「${tower.spec.name}」（${litCount}/${total}）· ${tower.spec.poetic}`, 5200);
    },
    onAllAwakened() {
      setTimeout(() => {
        audio.playFinaleChord();
        showToast('五塔齐鸣 · 螺旋大圣塔觉醒，极光绽放，云海巨鳐降临同行', 6800);
      }, 1500);
    },
  });
}

// Start Journey CTA
function startJourney() {
  if (appMode !== 'title') return;
  audio.unlock();
  audio.playResonancePulse();
  audio.musicReady?.then(ok => { bgmLoaded = ok; });
  setMode('play');
  showToast('风起沙海 · 顺古道前往晨风观台，或自由滑翔探索奇观', 4800);
}

document.getElementById('btn-start').addEventListener('click', startJourney);
elTowerPrompt.addEventListener('click', handleResonance);

// Palette switcher buttons (HUD + Photo Mode)
document.querySelectorAll('[data-palette-btn]').forEach((btn) => {
  btn.addEventListener('click', () => {
    audio.unlock();
    selectPalette(btn.dataset.paletteBtn);
  });
});

// Mute toggle
function toggleMute() {
  audio.unlock();
  const muted = audio.toggleMute();
  elIconSoundOn.classList.toggle('hidden', muted);
  elIconSoundOff.classList.toggle('hidden', !muted);
  elBtnMute.classList.toggle('active', muted);
}
elBtnMute.addEventListener('click', toggleMute);

// Controls Help toggle (starts neatly collapsed for an unobstructed gallery vista; toggle with H)
function toggleHelp() {
  const collapsed = elHelpPanel.classList.toggle('collapsed');
  elBtnHelp.classList.toggle('active', !collapsed);
}
elHelpPanel.classList.add('collapsed');
elBtnHelp.addEventListener('click', toggleHelp);

// Photo Mode Controls
function togglePhotoMode() {
  if (appMode === 'title') return;
  if (appMode === 'photo') {
    setMode('play');
  } else {
    setMode('photo');
  }
}
document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);
document.getElementById('btn-exit-photo').addEventListener('click', () => setMode('play'));

document.querySelectorAll('#photo-presets .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    photoPreset = btn.dataset.preset;
    document.querySelectorAll('#photo-presets .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

elSliderInk.addEventListener('input', () => {
  composer.postUniforms.uInkWeight.value = parseFloat(elSliderInk.value);
});

elSliderHatch.addEventListener('input', () => {
  composer.postUniforms.uHatchBoost.value = parseFloat(elSliderHatch.value);
});

function toggleBdFrame(force) {
  bdFramed = typeof force === 'boolean' ? force : !bdFramed;
  document.body.classList.toggle('framed', bdFramed);
  elBtnFrame.classList.toggle('active', bdFramed);
}
elBtnFrame.addEventListener('click', () => toggleBdFrame());

// ============================================================================
// 3b. PER-FRAME SHADOW + PLANAR REFLECTION + COMPOSER ORCHESTRATION
// ============================================================================
const focusPoint = new THREE.Vector3();
const cameraForward = new THREE.Vector3();

function renderFrame() {
  focusPoint.copy(player.state.position);
  if (appMode === 'photo') {
    camera.getWorldDirection(cameraForward);
    focusPoint.copy(camera.position).addScaledVector(cameraForward, 14);
  }
  csmRig.update(camera, focusPoint, activePalette.sunDir, sharedUniforms);

  // Pass 0: planar mirror reflection for the Emerald Oasis (culled beyond 240 units)
  const reflOk = oasisReflector.render(scene, camera, [world.waterMesh]);
  sharedUniforms.uHasReflection.value = reflOk ? 1 : 0;
  if (reflOk) {
    sharedUniforms.tReflection.value = oasisReflector.texture;
    sharedUniforms.uReflectionMatrix.value.copy(oasisReflector.textureMatrix);
  }

  // Passes 1-3: Lit scene (+ shadow map) -> Normal/ID -> Ligne claire ink composite
  composer.render(scene, camera, world.excludeFromOutlines, world.occludeOnlyOutlines);
}

// High-Resolution PNG Export (composites live 3D render + optional Bande Dessinée Cream Paper Frame!)
function exportBandeDessineePng() {
  // Ensure fresh frame rendered cleanly into WebGL canvas
  renderFrame();

  const srcW = renderer.domElement.width;
  const srcH = renderer.domElement.height;
  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');

  if (!bdFramed) {
    out.width = srcW;
    out.height = srcH;
    ctx.drawImage(renderer.domElement, 0, 0);
  } else {
    // Museum hardcover cream cold-press paper mat with crisp double ligne-claire ink borders
    const scale = srcW / Math.max(window.innerWidth, 1);
    const padX = Math.round(36 * scale);
    const padTop = Math.round(34 * scale);
    const padBot = Math.round(84 * scale);

    out.width = srcW + padX * 2;
    out.height = srcH + padTop + padBot;

    // Warm cold-press cream mat paper
    ctx.fillStyle = '#f8f1e2';
    ctx.fillRect(0, 0, out.width, out.height);

    // Subtle organic cold-press grain speckles on paper mat
    ctx.fillStyle = 'rgba(72, 54, 70, 0.025)';
    for (let i = 0; i < 1200; i++) {
      const gx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const gy = (Math.sin(i * 78.233) * 43758.5453) % 1;
      ctx.fillRect(Math.abs(gx) * out.width, Math.abs(gy) * out.height, scale * 1.5, scale * 1.5);
    }

    // Draw live 3D Moebius illustration into frame aperture
    ctx.drawImage(renderer.domElement, padX, padTop, srcW, srcH);

    // Double crisp sepia-indigo ink frame lines
    ctx.strokeStyle = '#2d2233';
    ctx.lineWidth = Math.max(1.5, 1.6 * scale);
    ctx.strokeRect(padX, padTop, srcW, srcH);

    ctx.strokeStyle = 'rgba(45, 34, 51, 0.34)';
    ctx.lineWidth = Math.max(1, 1.0 * scale);
    const outerOff = Math.round(5.5 * scale);
    ctx.strokeRect(padX - outerOff, padTop - outerOff, srcW + outerOff * 2, srcH + outerOff * 2);

    // French Bande Dessinée monograph caption below plate
    const pal = PALETTES[currentPaletteId];
    const plate = PLATE_NUMERALS[currentPaletteId] || 'PLANCHE I';
    const fontSize = Math.round(13.5 * scale);
    ctx.font = `500 ${fontSize}px "Songti SC", "Noto Serif SC", Georgia, serif`;
    ctx.fillStyle = '#33273d';
    ctx.textBaseline = 'middle';

    const capY = padTop + srcH + padBot * 0.52;
    ctx.textAlign = 'left';
    ctx.fillText(`${plate}  ·  LES DUNES D'EDENA`, padX, capY);
    ctx.textAlign = 'right';
    ctx.fillText(`风铃沙海  ·  ${pal.name}`, padX + srcW, capY);
  }

  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  link.download = `moebius-sands-${currentPaletteId}-${stamp}.png`;
  link.href = out.toDataURL('image/png');
  link.click();
}

document.getElementById('btn-export-png').addEventListener('click', exportBandeDessineePng);

// ============================================================================
// 4. KEYBOARD & POINTER INPUT HANDLERS
// ============================================================================
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.target?.isContentEditable || e.target?.matches?.('input, textarea, select')) return;
  if (appMode === 'title') {
    if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      startJourney();
    }
    return;
  }

  if (e.code === 'Digit1') { selectPalette('morning'); return; }
  if (e.code === 'Digit2') { selectPalette('noon'); return; }
  if (e.code === 'Digit3') { selectPalette('dusk'); return; }
  if (e.code === 'Digit4') { selectPalette('night'); return; }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyP') { togglePhotoMode(); return; }
  if (e.code === 'KeyH' && appMode === 'play') { toggleHelp(); return; }
  if (e.code === 'Escape' && appMode === 'photo') { setMode('play'); return; }

  if (appMode === 'play') {
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyE' && !e.repeat) {
      const near = getNearbyNpc();
      if (near) return openNpcDialogue(near.id);
      handleResonance();
      return;
    }
    player.setKey(e.code, true);
  }
});

window.addEventListener('keyup', (e) => {
  player.setKey(e.code, false);
});

window.addEventListener('blur', () => {
  player.clearKeys();
  player.endDrag();
});

canvas.addEventListener('pointerdown', (e) => {
  if (appMode === 'title') return;
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  if (appMode === 'photo' && photoPreset !== 'free') {
    // Dragging switches smoothly back into free photo orbit
    photoPreset = 'free';
    document.querySelectorAll('#photo-presets .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === 'free');
    });
  }
  player.startDrag(e.clientX, e.clientY);
});

canvas.addEventListener('pointermove', (e) => {
  player.moveDrag(e.clientX, e.clientY);
});

canvas.addEventListener('pointerup', (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
  player.endDrag();
});

canvas.addEventListener('wheel', (e) => {
  if (appMode === 'title') return;
  e.preventDefault();
  player.zoom(e.deltaY);
}, { passive: false });

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.resize(w, h);
});

// ============================================================================
// 5. MAIN ANIMATION LOOP
// ============================================================================
let lastTime = performance.now();
let elapsed = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  elapsed += dt;

  // Smoothly interpolate morning / noon / dusk / night color palettes
  if (transitionAlpha < 1.0) {
    transitionAlpha = Math.min(1.0, transitionAlpha + dt * 0.92);
    const eased = transitionAlpha * transitionAlpha * (3 - 2 * transitionAlpha);
    lerpPalette(activePalette, transitionFrom, transitionTo, eased);
  }
  syncSharedUniforms(sharedUniforms, activePalette, elapsed);

  // Update player hover/glide physics (pause physics neatly in Photo Mode to freeze heroic pose!)
  if (appMode !== 'photo') {
    player.updatePhysics(dt, elapsed, world.updrafts, appMode === 'play');
  } else if (player.updateV3Animation) {
    // Keep subtle V3 cloth/skeleton matrices synced before shadow/reflection/color/G-buffer passes
    player.updateV3Animation(0.0001, elapsed);
    vfxSystem.update(0.0001, elapsed, player.state);
  }
  player.updateCamera(camera, dt, elapsed, appMode, photoPreset);

  // Update landmarks, towers, motes, flapping birds & Sky-Manta
  const worldStatus = world.update(dt, elapsed, player.state, camera.position, {
    onCollectMote(_mote, count, total) {
      elMoteCount.textContent = String(count);
      audio.playMotePickup(count);
      if (count === 1) {
        showToast('拾起第一缕星尘 · 沿着沙脊风痕继续前行', 3600);
      } else if (count === total) {
        showToast('四十五缕星尘悉数归集 · 沙海铭记你的航迹', 5200);
      }
    },
  });

  // Landmark discovery poetic captions
  if (appMode === 'play') {
    const z = player.state.zone;
    if (z !== lastDiscoveredZone) {
      lastDiscoveredZone = z;
      if (!discoveredZones.has(z) && LANDMARKS[z]) {
        discoveredZones.add(z);
        showToast(`抵达「${LANDMARKS[z].name}」 · ${LANDMARKS[z].subtitle}`, 4200);
      }
    }

    // Proximity wind-chime tower prompt
    if (worldStatus.nearestDormantTower && !dialogueUI.isOpen() && !getNearbyNpc()) {
      elTowerPromptText.textContent = `敲响共鸣风铃 · 点亮「${worldStatus.nearestDormantTower.spec.name}」`;
      elTowerPrompt.classList.add('visible');
    } else {
      elTowerPrompt.classList.remove('visible');
    }
  }

  // Update procedural wind & ambient chime soundscape
  updateTravelUI();
  // HealingAudio reads the current palette from body.dataset.palette.
  audio.update(dt, player.state);

  // Render shadow map + oasis reflection + 3-Pass Moebius pipeline
  renderFrame();
}

requestAnimationFrame(animate);

// Subtle inspection handle for browser QA & automated composition checks
window.__MOEBIUS__ = {
  toggleDismount: () => player.toggleDismount(),
  recallSkiff: () => player.recallSkiff(),
  getPlayerState: () => ({
    ...player.state, mode: player.state.locomotionMode, skiffPosition: player.state.parkedSkiffPos,
    groundHeight: player.state.surfaceY ?? getTerrainHeight(player.state.position.x, player.state.position.z),
  }),
  getNearbyNpc, openNpcDialogue, advanceNpcDialogue, closeNpcDialogue,
  getDialogueState: () => ({ open: dialogueUI.isOpen(), npcId: activeDialogueNpc?.id || null, line: activeDialogueLine }),
  waitForBlenderNpcs: async () => (await world.npcSystem.waitForBlenderNpcs()).map(({id, upgraded}) => ({id, upgraded})),
  getAudioInfo: () => ({ unlocked: audio.ctx?.state === 'running', bgmLoaded, palette: audio.paletteId,
    oasis: audio.bgmOasisGain?.gain.value, dunes: audio.bgmDunesGain?.gain.value }),
  getGrassPosition: world.getGrassPosition,
  getPhysicsSummary: () => physicsWorld?.getColliderSummary(),

  selectPalette: (id) => {
    selectPalette(id, true);
    transitionAlpha = 1.0;
    activePalette = clonePalette(PALETTES[id]);
    syncSharedUniforms(sharedUniforms, activePalette, elapsed);
  },
  setMode,
  setPhotoPreset: (preset) => {
    photoPreset = preset;
    document.querySelectorAll('#photo-presets .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === preset);
    });
  },
  toggleBdFrame,
  startJourney,
  handleResonance,
  teleport(x, y, z, yaw = 0, airborne = false) {
    player.teleport(x, y, z, yaw, airborne);
  },
  setCameraView(px, py, pz, lx, ly, lz, fov = 54) {
    setMode('photo');
    photoPreset = 'custom';
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.position.set(px, py, pz);
    camera.lookAt(lx, ly, lz);
    player.camState.currentPos.set(px, py, pz);
    player.camState.currentLook.set(lx, ly, lz);
    if (player.updateV3Animation) player.updateV3Animation(0.0001, elapsed + 0.0001);
    renderFrame();
  },
  waitForV4Ready: () => v4ReadyPromise,
  getDynamicProps,
  vfxReady: Boolean(vfxSystem.group.parent),
  spawnWaterSplash: (x, z, strength) => vfxSystem.spawnWaterSplash(x, z, strength),
  getV5Sites: () => ({
    trees: world.physicsData.treeSpecs.map(t => [...t]),
    rocks: world.physicsData.staticColliders.slice(world.physicsData.staticColliders.length -
      (world.physicsData.v5Counts.desertColliders ?? 0)).map(r => ({ ...r })),
    surfaces: Object.fromEntries(['stone', 'stoneWarm', 'terracotta', 'sandstone', 'brass', 'bark'].map(key => {
      const u = world.mats[key].uniforms;
      return [key, [u.uNormalMap.value.image.width, u.uRoughnessMap.value.image.width, u.uNormalScale.value]];
    })),
  }),
  getV5Stats: () => ({
    ...window.__MOEBIUS__.getV4Stats(), ...world.physicsData.v5Counts, ...events,
    desertStats: world.physicsData.desertStats, staticColliders: world.physicsData.staticColliders.length,
    vfxReady: Boolean(vfxSystem.group.parent), isGrounded: player.state.isGrounded,
    speed: player.state.speed, altitude: player.state.altitude,
  }),
  getV4Stats: () => ({
    csm: csmRig.getStats(), csmEnabled: Boolean(sharedUniforms.uCsmEnabled.value),
    physicsReady: Boolean(physicsWorld), ...physicsWorld?.getStats(),
    grassBlades: world.physicsData.grassStats.bladeCount, dynamicPropPositions: getDynamicProps(),
    onBridge: Boolean(player.state.onBridge), overWater: player.state.overWater,
    playerV3Active: player.isV3Active(), worldV3Oasis: world.v3Oasis,
    bridgeMounted: world.v3Oasis.bridgeMounted, treeCount: world.v3Oasis.treeCount,
    orbitYaw: player.camState.orbitYaw,
    qualityTier: activeQualityTier, maxDpr: composer.maxDpr, msaaSamples: composer.msaaSamples,
    trailCount: sharedUniforms.uTrailPoints.value.filter(p => p.z > 0).length,
  }),
  waitForV3Assets: () => v3AssetsPromise,
  getV3Stats: () => ({
    ...v3LoadStatus,
    playerV3Active: player.isV3Active ? player.isV3Active() : false,
    worldV3Oasis: world.v3Oasis || null,
    qualityTier: activeQualityTier,
    maxDpr: composer.maxDpr,
    msaaSamples: composer.msaaSamples,
    assetStats: v3AssetsRef ? v3AssetsRef.stats : null,
  }),
  setQualityTier,
  awakenAll() {
    for (const t of world.towers) {
      player.state.position.copy(t.position);
      const near = getNearbyNpc();
      if (near) return openNpcDialogue(near.id);
      handleResonance();
    }
  },
  getState: () => ({
    mode: appMode,
    palette: currentPaletteId,
    playerPos: player.state.position.toArray(),
    mantaPos: world.skyManta.position.toArray(),
    awakened: world.getAwakenedCount(),
    motes: world.getCollectedMotesCount(),
    totalMotes: world.totalMotes,
  }),
  getNpcs: () => world.npcs.map((n) => ({ id: n.id, name: n.name, landmark: n.landmark, pos: n.position.toArray() })),
  terrainHeight: (x, z) => getTerrainHeight(x, z),
  // Measures one full frame (shadow pass + reflection pass + 3 composer passes) into renderer.info
  measureFrame: () => {
    const prevAuto = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderFrame();
    const out = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: renderer.info.render.points,
      lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs ? renderer.info.programs.length : 0,
    };
    renderer.info.autoReset = prevAuto;
    return out;
  },
  getRenderStats: () => ({
    shadowMapLive: Boolean(sharedUniforms.uCsmEnabled.value),
    shadowMapSize: csmRig.lights[0].shadow.map?.texture.image ? csmRig.lights[0].shadow.mapSize.toArray() : null,
    shadowEnabled: sharedUniforms.uShadowEnabled.value > 0.5,
    reflectionActive: sharedUniforms.uHasReflection.value > 0.5,
    reflectionRT: [oasisReflector.rt.width, oasisReflector.rt.height],
    npcCount: world.npcs.length,
    oasisFoliageTrees: world.oasisFoliage.treePositions.length,
    focus: focusPoint.toArray(),
    sunDir: activePalette.sunDir.toArray(),
  }),
};
