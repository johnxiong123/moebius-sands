import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { createMoebiusMaterial } from './shaders.js';
import { V3_TEXTURE_URLS } from './assets.js';
import { meadowHeight } from './grass.js';
import { LANDMARKS, OASIS_WATER_LEVEL, getTerrainHeight, TERRAIN_EXTENT, TERRAIN_SEGMENTS } from './terrain.js';

const terrace = getTerrainHeight(0, 0) + 1.95;
const grid = TERRAIN_EXTENT / TERRAIN_SEGMENTS;
const pierYaw = 0.22;
const plankX = -1 + 17 * 0.48;
// WeatheredOasis seed 756, board 17. The merged planks have a slight individual pitch.
const pitch = (0.4989055807236582 - 0.5) * 0.018;
const plankY = OASIS_WATER_LEVEL + 0.45 + 0.11 + 0.023 * 0.24928749212995172 + 0.11 / Math.cos(pitch);

const cast = [
  {
    id: 'bell-keeper-elder', title: '守钟长老', subtitle: 'L’ANCIEN DU CARILLON',
    landmark: 'sanctuary', x: 10.5, y: terrace, z: 7.5, yaw: 0.88, tint: '#91bbb0',
    lines: [
      '把耳朵贴近石阶。很久以前，孩子们坐在这里，数远方的铃声。',
      '五座风铃塔，各留了一口气。你走近时，轻轻应一声就好。',
      '最后一响过后，别急着走。那一点余音，要走很远才到绿洲。',
      '五声都到了。来，坐在我身旁，听一会儿孩子们听过的风。',
    ],
  },
  {
    id: 'chronicle-scribe', title: '星历抄录者', subtitle: 'LE SCRIBE DES ÉTOILES',
    landmark: 'sanctuary', x: -11.2, y: terrace, z: 5.8, yaw: 2.049, tint: '#cf876e',
    lines: [
      '古城的历书里，每到雨季，便空出一页。',
      '我曾拿它去接雨。纸上慢慢浮起了五座塔的名字。',
      '今夜若有天鳐经过，替我记下它翅尖擦过的那颗星。',
      '五塔齐鸣，空白的那页也有了日期。今天，写你的名字吧。',
    ],
  },
  {
    id: 'oasis-ferryman', title: '提灯摆渡人', subtitle: 'LE PASSEUR D’ÉDENA',
    landmark: 'oasis', model: 'ferryman', tint: '#90bc9c', yaw: pierYaw,
    x: LANDMARKS.oasis.x - 22 + plankX * Math.cos(pierYaw), y: plankY,
    z: LANDMARKS.oasis.z - 4 - plankX * Math.sin(pierYaw),
    lines: [
      '上船前，先等一等。桥洞里的月亮还没漂出来。',
      '绿洲最深的地方，沉着一条老街。每逢起风，灯影就挨家敲门。',
      '天鳐从水面掠过时，收起桨吧。让它的影子渡我们一程。',
      '五座塔都亮了。今晚我把灯挂高些，替远行的人照一照归途。',
    ],
  },
  {
    id: 'botanical-sketcher', title: '伞树写生旅人', subtitle: 'LA DESSINATRICE DES OMBRES',
    landmark: 'oasis', model: 'sketcher', tint: '#f4d9aa', yaw: -1.82,
    x: 52 * grid, z: 50 * grid,
    lines: [
      '请站在这儿，刚好。你的影子替我补上了桥的另一端。',
      '伞树一天只挪半寸。翻快些，这本画册里就有一阵风。',
      '我给天鳐留了整整一页白。等它游来，只描一道细细的边。',
      '听，五座塔一起响了！你看，我笔下的树也在抖。',
    ],
  },
  {
    id: 'sundial-astronomer', title: '观星学者', subtitle: 'L’ASTRONOME DU CADRAN',
    landmark: 'sundial', x: LANDMARKS.sundial.x - 14.4, z: LANDMARKS.sundial.z + 18.2,
    yaw: 2.494, tint: '#859fcf',
    lines: [
      '日晷浮起来的那天，城里所有的钟都慢了一拍。',
      '正午，影子会缩回脚下。那一小段时光，古人留给午睡。',
      '看那道锋利的沙脊。黄昏沿着它，把白昼轻轻裁开。',
      '五道回声合上了那一拍。隔了这么多年，太阳终于准时了。',
    ],
  },
  {
    id: 'leviathan-wayfarer', title: '遗迹朝圣者', subtitle: 'LE PÈLERIN DU LÉVIATHAN',
    landmark: 'leviathan', x: LANDMARKS.leviathan.x + 27.65, z: LANDMARKS.leviathan.z + 29.3,
    yaw: -2.356, tint: '#dfb469',
    lines: [
      '沿着肋骨走吧。每一道拱门下，都藏着一点海的凉意。',
      '我祖母说，沙丘还没长出尖尖的背时，这里停满了船。',
      '有时天鳐会低低地绕上一圈。也许它还认得这副骨头。',
      '五座塔唤来了潮声。把手放在这里，你也能摸到海。',
    ],
  },
  {
    id: 'cloud-gate-watcher', title: '乘风守望者', subtitle: 'LA SENTINELLE DES NUAGES',
    landmark: 'cloudGate', x: LANDMARKS.cloudGate.x + 11, z: LANDMARKS.cloudGate.z - 8.5,
    yaw: 2.253, tint: '#61b7c9',
    lines: [
      '在云门，风先吹到脚底。松一松鞋带，你就知道了。',
      '从高处看，五座风铃塔恰好像一只张开的手。',
      '每当那只手托住晚霞，天鳐便从指缝间游回夜里。',
      '五指都接住了风。去吧，今天整片天空都在托着你。',
    ],
  },
];

const hues = {
  Robe: '#69566b', Tunic: '#ffebc7', Scarf: '#db5836', Hat: '#484870',
  Porcelain: '#fff7dc', Hair: '#392f42', Leather: '#935334', Brass: '#ffdf99',
  BrassDark: '#995b33', Parchment: '#fff1ce', GoggleGlass: '#4ee4d6', LanternGlow: '#ffe785',
};

async function loadMaps(supplied) {
  const loader = new THREE.TextureLoader();
  const keys = ['cloak', 'cloakNormal', 'cloakRoughness', 'brassNormal', 'brassRoughness', 'barkNormal', 'barkRoughness'];
  const textures = {};
  await Promise.all(keys.map(async key => {
    if (supplied?.[key]?.isTexture) {
      textures[key] = supplied[key];
      return;
    }
    try {
      const tex = await loader.loadAsync(new URL('../' + V3_TEXTURE_URLS[key], import.meta.url).href);
      tex.flipY = false;
      tex.wrapS = THREE.RepeatWrapping;
      if (!key.startsWith('cloak')) tex.wrapT = THREE.RepeatWrapping;
      if (key === 'cloak') tex.colorSpace = THREE.SRGBColorSpace;
      textures[key] = tex;
    } catch (error) {
      console.warn('NPC texture unavailable', key, error);
    }
  }));
  return textures;
}

function bindModel(model, npc, maps, shared, exclude) {
  const materials = new Map();
  const torso = model.getObjectByName('Torso');
  const head = model.getObjectByName('HeadGroup');
  const prop = model.getObjectByName('PropGroup');
  const boots = model.getObjectByName('Boots');
  if (!torso || !head || !prop || !boots) throw new Error('Incomplete NPC pivots');
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const slot = mesh.material.name.replace(/^Mat_/, '');
    const glow = slot === 'LanternGlow';
    const metal = slot.startsWith('Brass') || slot === 'GoggleGlass' || glow;
    const family = metal ? 'brass' : slot === 'Leather' ? 'bark' : 'cloak';
    const mantle = slot === 'Cloak';
    let tint = mantle ? npc.tint : hues[slot];
    if (slot === 'Hat' && npc.model === 'ferryman') tint = '#ebba6b';
    if (slot === 'Scarf' && npc.model === 'elder') tint = '#d57347';
    if (!materials.has(slot)) {
      const material = createMoebiusMaterial(shared, {
        tint, shadowTint: tint, vertexColors: true, doubleSided: true,
        lightUniform: glow ? 'uLanternGlow' : slot.startsWith('Brass') ? 'uBrassColor' : 'uStoneLight',
        map: mantle ? maps.cloak : null, mapStrength: 0.44,
        normalMap: maps[family + 'Normal'], roughnessMap: maps[family + 'Roughness'],
        normalScale: mantle ? 0.68 : metal ? 0.32 : 0.23,
        metalness: metal ? 0.65 : 0, roughness: metal ? 0.32 : 0.83,
        emissive: glow ? 0.6 : 0, hatchMult: metal ? 0.32 : 0.72,
      });
      material.name = 'Mat_' + slot;
      if (glow) material.uniforms.uEmissiveColor = shared.uLanternGlow;
      materials.set(slot, material);
    }
    mesh.material = materials.get(slot);
    mesh.castShadow = !glow;
    mesh.receiveShadow = true;
    Object.assign(mesh.userData, { surfaceId: npc.surfaceId, inkScale: metal ? 0.78 : 0.86, _moduleManaged: true });
    if (glow) exclude.push(mesh);
  });

  // Fit soles to the actual rendered terrain triangles. Keep shared elder geometry immutable.
  const point = new THREE.Vector3();
  function offset(x, z) {
    point.set(x, 0, z).applyQuaternion(npc.group.quaternion).add(npc.position);
    if (npc.model === 'ferryman') return -z * Math.tan(pitch);
    return npc.landmark === 'sanctuary' ? 0 : meadowHeight(point.x, point.z) - npc.position.y;
  }
  if (npc.model === 'sketcher') {
    boots.traverse(mesh => {
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y < 0.3) p.setY(i, y + offset(p.getX(i), p.getZ(i)) * (1 - y / 0.3));
      }
      p.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    });
  } else {
    boots.matrixAutoUpdate = false;
    boots.matrix.elements[1] = (offset(.15, 0) - offset(-.15, 0)) / .3;
    boots.matrix.elements[9] = (offset(0, .15) - offset(0, -.15)) / .3;
    boots.matrix.elements[13] = offset(0, 0);
  }
  npc.group.clear().add(model);
  npc.rig = { torso, head, prop, glow: materials.get('LanternGlow') };
  npc.upgraded = true;
}

export function createSceneNpcs(scene, shared, excludeFromOutlines, mats) {
  const group = new THREE.Group();
  group.name = 'SceneNpcsCinema';
  const exclude = excludeFromOutlines ?? [];
  const coat = new THREE.CylinderGeometry(.16, .24, 1.34, 10);
  const hood = new THREE.SphereGeometry(.14, 10, 8);
  const fallback = mats?.stoneWarm ?? createMoebiusMaterial(shared);
  const npcs = cast.map((entry, i) => {
    const root = new THREE.Group();
    root.name = root.userData.npcId = entry.id;
    root.position.set(entry.x, entry.y ?? getTerrainHeight(entry.x, entry.z), entry.z);
    root.rotation.y = entry.yaw;
    const body = new THREE.Mesh(coat, fallback);
    const head = new THREE.Mesh(hood, fallback);
    body.position.y = .67;
    head.position.y = 1.47;
    root.add(body, head);
    group.add(root);
    return {
      model: 'elder', ...entry, name: entry.title, group: root, root, position: root.position,
      surfaceId: 56 + i, cursor: 0, gesture: 0, pulse: false, upgraded: false,
    };
  });
  group.userData.npcRecords = npcs;
  scene?.add(group);

  let pending;
  function loadBlenderNpcs(v3Textures = null) {
    if (pending) return pending;
    const loader = new GLTFLoader();
    const textures = loadMaps(v3Textures);
    const jobs = ['ferryman', 'sketcher', 'elder'].map(async kind => {
      try {
        const url = new URL('../assets/models/npc_' + kind + '.glb', import.meta.url);
        const [asset, maps] = await Promise.all([loader.loadAsync(url.href), textures]);
        for (const npc of npcs) {
          if (npc.model === kind) bindModel(asset.scene.clone(true), npc, maps, shared, exclude);
        }
      } catch (error) {
        console.warn('Keeping procedural NPC', kind, error);
      }
    });
    pending = Promise.all(jobs).then(() => {
      if (npcs.every(n => n.upgraded)) {
        coat.dispose();
        hood.dispose();
        if (!mats?.stoneWarm) fallback.dispose();
      }
      return npcs;
    });
    return pending;
  }
  queueMicrotask(() => loadBlenderNpcs());

  function getNearbyNpc(playerPos, maxDist = 7.5) {
    let nearest = null;
    for (const npc of npcs) {
      const { id, name, subtitle, position } = npc;
      const dist = position.distanceTo(playerPos);
      if (dist <= maxDist && (!nearest || dist < nearest.dist)) nearest = { id, name, subtitle, position, dist, npc };
    }
    return nearest;
  }

  function interactWithNpc(npcId, awakenedCount = 0) {
    const npc = npcs.find(n => n.id === npcId);
    if (!npc) return null;
    const { id, name, subtitle, lines } = npc;
    const total = awakenedCount >= 5 ? 4 : 3;
    const index = npc.cursor % total;
    npc.cursor = (index + 1) % total;
    npc.gesture = 1;
    return { id, name, subtitle, text: lines[index], index, total, finished: index === total - 1 };
  }

  function getNpcColliders() {
    return npcs.map(({ position: { x, y, z } }) => ({
      type: 'cylinder', x, y: y + .95, z, radius: .55, hy: .95, surfaceType: 'npc',
    }));
  }

  let time = 0;
  function update(dt, elapsed, playerState = {}) {
    const step = Math.min(.1, Math.max(0, dt || 0));
    time = Number.isFinite(elapsed) ? elapsed : time + step;
    const player = playerState?.position;
    const origin = playerState?.pulseOrigin ?? (playerState?.pulseActive ? player : shared.uPulseOrigin?.value);
    const radius = shared.uPulseRadius?.value;
    const reach = radius >= 0 ? radius + 2 : 24;
    const pulse = playerState?.pulseActive || shared.uPulseStrength?.value > .25;
    for (const npc of npcs) {
      const { position, rig } = npc;
      if (!pulse) npc.pulse = false;
      else if (!npc.pulse && origin && position.distanceTo(origin) <= reach) {
        npc.gesture = 1;
        npc.pulse = true;
      }
      if (!rig) continue;
      const { torso, head, prop, glow } = rig;
      const phase = time + npc.surfaceId * 1.73;
      const dist = player ? position.distanceTo(player) : Infinity;
      const attention = 1 - THREE.MathUtils.smoothstep(dist, 15, 24);
      const bearing = player ? Math.atan2(player.x - position.x, player.z - position.z) - npc.yaw : 0;
      const yaw = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      const turn = THREE.MathUtils.clamp(yaw, -1.05, 1.05) * attention;
      const damp = (v, target) => THREE.MathUtils.damp(v, target, 4, step);
      npc.gesture = Math.max(0, npc.gesture - step / 2.2);
      const greet = Math.sin(Math.PI * npc.gesture) ** 2;
      torso.scale.y = 1 + .003 * Math.sin(phase * 1.54);
      torso.rotation.y = damp(torso.rotation.y, turn * .17);
      head.rotation.y = damp(head.rotation.y, turn * .83 + .08 * Math.sin(phase * .48) * (1 - attention));
      head.rotation.x = .14 * greet + .025 * Math.sin(phase) + (npc.model === 'sketcher' ? .23 * (1 - attention) : 0);
      prop.rotation.x = -.21 * greet + .013 * Math.sin(phase * 1.21);
      prop.rotation.z = .017 * Math.sin(phase * .79);
      if (glow) glow.uniforms.uEmissive.value = .53 + .08 * Math.sin(phase * 2) + .47 * greet;
    }
  }
  return { group, npcs, update, getNearbyNpc, interactWithNpc, getNpcColliders,
    loadBlenderNpcs, waitForBlenderNpcs: () => loadBlenderNpcs() };
}
