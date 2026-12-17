import { approachCourses } from './physics.js';
import * as T from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { createMoebiusMaterial } from './shaders.js';
import { LANDMARKS, OASIS_WATER_LEVEL as water } from './terrain.js';
import { meadowHeight as ground } from './grass.js';

const tau = Math.PI * 2,
  V = T.Vector3;
function surface(rows, cols, point) {
  const g = new T.PlaneGeometry(1, 1, cols, rows);
  const p = g.attributes.position;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      p.setXYZ(j * (cols + 1) + i, ...point(i / cols, j / rows, j, i));
    }
  g.computeVertexNormals();
  return g;
}
function lathe(profile, n = 24) {
  return new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    n,
  );
}
function pipe(points, r) {
  return new T.TubeGeometry(new T.CatmullRomCurve3(points.map((a) => new V(...a))), 16, r, 7, false);
}
// Rounded corners on a subdivided box. Preserve planar UVs across the bevel.
function block(w, h, d, r = 0.032) {
  const g = new T.BoxGeometry(w, h, d, 6, 4, 6),
    p = g.attributes.position;
  const a = new V(w / 2 - r, h / 2 - r, d / 2 - r),
    b = a.clone().negate(),
    q = new V(),
    s = new V();
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i);
    s.copy(q).clamp(b, a);
    q.sub(s).setLength(r).add(s);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

export function createWeatheredOasisProps(scene, shared, excludeFromOutlines = [], textures = null) {
  const group = new T.Group(),
    staticColliders = [],
    dynamicProps = [],
    owned = [],
    excluded = [];
  const { x: X, z: Z } = LANDMARKS.oasis;
  group.name = 'WeatheredOasis';
  scene.add(group);
  let seed = 756;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const cache = new Map(),
    loader = new T.TextureLoader();
  function tex(name) {
    const key = 'tex_' + name;
    const camel = name.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    const supplied = textures?.[camel] ?? textures?.[key] ?? textures?.[name] ?? textures?.get?.(key);
    if (supplied?.isTexture) return supplied;
    if (!cache.has(key)) {
      const t = loader.load(new URL('../assets/textures/' + key + '.png', import.meta.url).href);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = 4;
      if (/albedo|masonry/.test(name)) t.colorSpace = T.SRGBColorSpace;
      cache.set(key, t);
      owned.push(t);
    }
    return cache.get(key);
  }
  function finish(base, tint, extra = {}) {
    const metal = base === 'metal_brass';
    return createMoebiusMaterial(shared, {
      tint,
      map: metal ? null : tex(base + (base === 'travertine' ? '_masonry' : '_albedo')),
      mapStrength: 0.59,
      normalMap: tex(base + '_normal'),
      roughnessMap: tex(base + '_roughness'),
      weathering: 0.84,
      normalScale: 0.85,
      roughness: metal ? 0.39 : 0.85,
      metalness: metal ? 0.83 : 0,
      wetShore: true,
      doubleSided: true,
      ...extra,
    });
  }
  const rock = finish('sandstone', '#ffe7be'),
    moss = finish('sandstone', '#9cb771'),
    pave = finish('travertine', '#fff2dd');
  const timber = finish('wood_deck', '#edb17c'),
    tar = finish('wood_deck', '#785143'),
    rope = finish('wood_deck', '#ffe5ae');
  const gold = finish('metal_brass', '#ffc468'),
    iron = finish('metal_brass', '#52494b');
  const clay = finish('sandstone', '#ffad84', {
    lightUniform: 'uTerracottaLight',
    shadowUniform: 'uTerracottaShadow',
    mapStrength: 0.37,
    normalScale: 0.41,
  });
  const lamp = createMoebiusMaterial(shared, {
    emissive: 1.4,
    emissiveColor: '#ffad49',
    tint: '#ffda85',
  });
  const green = createMoebiusMaterial(shared, {
    lightUniform: 'uFoliageLight',
    shadowUniform: 'uFoliageShadow',
    vertexColors: true,
    doubleSided: true,
  });
  function put(parent, g, mat, x = 0, y = 0, z = 0) {
    const m = new T.Mesh(g, mat);
    m.position.set(x, y, z);
    m.castShadow = mat !== lamp;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function ring(parent, mat, x, y, z, r, t) {
    return put(parent, new T.TorusGeometry(r, t, 6, 24), mat, x, y, z).rotateX(Math.PI / 2);
  }
  function stone(w, h, d) {
    const a = random() * tau,
      b = random() * tau;
    const widths = [0, 0.76, 0.99, 1, 0.93, 0.98, 0.94, 0.79, 0.82, 0.65, 0];
    const ys = [-0.5, -0.49, -0.32, -0.06, -0.025, 0.02, 0.24, 0.31, 0.35, 0.45, 0.5];
    return surface(10, 12, (u, v, j) => {
      const t = u * tau,
        f =
          widths[j] *
          (1 + 0.12 * Math.sin(3 * t + a) + 0.078 * Math.cos(5 * t + b) + 0.045 * Math.sin(2 * t + j));
      return [
        w * (f * Math.sin(t) + v * 0.22),
        h * (ys[j] + f * 0.075 * Math.cos(t + b)),
        d * f * Math.cos(t),
      ];
    }).toNonIndexed();
  }
  function agave(x, z) {
    const y = ground(x, z) - 0.07;
    for (let j = 0; j < 16; j++) {
      const a = j * 2.4,
        s = 1 - j / 22,
        len = 0.84 + random() * 0.51;
      const g = surface(7, 4, (u, t) => {
        const w = (2 * u - 1) * 0.157 * (1 - t ** 3) * (0.6 + 0.4 * Math.sin(t * 3));
        return [w, len * (t * (1.72 - s) - 0.77 * s * t * t) + 0.38 * Math.abs(w), len * t * s];
      });
      const colors = [];
      for (let i = 0; i < g.attributes.position.count; i++) {
        const t = 1 - g.attributes.uv.getY(i);
        colors.push(0.28 + t * 0.86, 0.5 + t * 0.61, 0.57 + t * 0.22);
      }
      g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      put(group, g, green, x, y, z).rotation.y = a;
    }
  }
  function bridge(u, v) {
    return [
      X - 4 + Math.cos(0.28) * u + Math.sin(0.28) * v,
      Z + 19 - Math.sin(0.28) * u + Math.cos(0.28) * v,
    ];
  }
  for (let i = 0; i < 26; i++) {
    const a = ((i + 0.32) * tau) / 22;
    let r = 24;
    while (r < 40 && ground(X + r * Math.cos(a), Z + r * Math.sin(a)) < water) r += 0.5;
    if (i % 3 === 0) r += 5 + random() * 10;
    if (Math.abs(a - Math.PI - 0.18) < 0.21) r += 6;
    let [x, z] =
      i >= 22 ? bridge(i % 2 ? 13 : -13, i < 24 ? 4.5 : -4.5) : [X + r * Math.cos(a), Z + r * Math.sin(a)];
    // Keep randomly placed shoreline rocks outside the full approach width.
    const u = (x - X + 4) * Math.cos(0.28) - (z - Z - 19) * Math.sin(0.28);
    const v = (x - X + 4) * Math.sin(0.28) + (z - Z - 19) * Math.cos(0.28);
    if (Math.abs(u) >= 11 && Math.abs(u) < 36 && Math.abs(v) < 4)
      [x, z] = bridge(u, v < 0 ? -4.5 : 4.5);
    const h = 1.05 + random() * 2.35,
      y = Math.max(water - 0.32, ground(x, z)) + h * 0.21;
    const g = stone(h * 0.69, h, h * 0.55);
    g.computeVertexNormals();
    put(group, g, i % 4 ? rock : moss, x, y, z);
    if (h >= 0.85) staticColliders.push({
      type: 'cylinder', surfaceType: 'rock', x, y, z, radius: 0.78 * h * 0.55, hy: 0.4 * h,
    });
    if (i < 22) agave(x + Math.cos(a) * (h * 0.64 + 0.47), z + Math.sin(a) * (h * 0.64 + 0.47));
  }
  const approaches = new T.Group();
  approaches.position.set(X - 4, 0, Z + 19);
  approaches.rotation.y = 0.28;
  group.add(approaches);
  for (const { x, y, dx, slope, bottom } of approachCourses({ x: X - 4, z: Z + 19 }, 0.28)) {
    // Shear the blocks so the end faces stay vertical and meet course to course.
    const shear = new T.Matrix4().makeShear(slope, 0, 0, 0, 0, 0);
    put(approaches, block(dx, y - bottom, 3.6, 0.035).applyMatrix4(shear),
      pave, x, (y + bottom) / 2, 0);
    for (const side of [-1, 1])
      put(approaches, block(dx - 0.03, 0.22, 0.23).applyMatrix4(shear), rock, x, y + 0.06, side * 1.72);
  }
  const pier = new T.Group();
  group.add(pier);
  pier.position.set(X - 22, water + 0.45, Z - 4);
  pier.rotation.y = 0.22;
  for (let i = 0; i < 24; i++) {
    const plank = put(
      pier,
      block(i ? 0.457 : 0.23, 0.22, 3 + random() * 0.08),
      timber,
      i ? -1 + i * 0.48 : -0.885,
      0.11 + random() * 0.023,
      0,
    );
    plank.rotation.x = (random() - 0.5) * 0.018;
    for (const side of [-1, 1])
      put(
        pier,
        new T.CylinderGeometry(0.027, 0.026, 0.026, 6),
        iron,
        plank.position.x,
        0.244,
        side * 1.16,
      );
  }
  pier.updateMatrixWorld(true);
  const shore = pier.localToWorld(new V(-3.4, 0, 0));
  const startY = ground(shore.x, shore.z) - pier.position.y;
  const grade = (0.24 - startY) / 2.4, tilt = Math.atan(grade);
  for (let i = 0; i < 5; i++) {
    const d = (i + 0.5) * 0.48;
    put(pier, block(0.467 / Math.cos(tilt), 0.18, 3), timber,
      d - 3.4, startY + d * grade - 0.09 / Math.cos(tilt), 0).rotation.z = tilt;
  }
  const entry = pier.localToWorld(new V(-2.2, startY + 1.2 * grade - 0.09 / Math.cos(tilt), 0));
  staticColliders.push({ type: 'box', ...entry, rotY: 0.22, rotZ: tilt,
    hx: 1.22 / Math.cos(tilt), hy: 0.09, hz: 1.5, support: true, surfaceType: 'wood_pier' });
  const deck = pier.localToWorld(new V(4.635, 0.12, 0));
  staticColliders.push({
    type: 'box',
    x: deck.x,
    y: deck.y,
    z: deck.z,
    hx: 5.635,
    hy: 0.12,
    hz: 1.52,
    rotY: 0.22,
    surfaceType: 'wood_pier',
    support: true,
  });
  for (const side of [-1, 1]) {
    put(pier, block(11.45, 0.27, 0.27), tar, 4.5, -0.1, side * 1.16);
    for (const x of [-0.97, 2.68, 6.33, 9.98]) {
      const z = 1.49 * side;
      const post = put(pier, new T.CylinderGeometry(0.164, 0.23, 4.4, 12), tar, x, -1.53, z);
      const center = post.getWorldPosition(new V());
      staticColliders.push({ type: 'cylinder', surfaceType: 'wood_pier', ...center, radius: 0.164, hy: 2.2 });
      for (let k = 0; k < 5; k++) ring(pier, rope, x, 0.36 + k * 0.052, z, 0.176, 0.032);
      put(pier, new T.CylinderGeometry(0.182, 0.18, 0.075, 12), gold, x, 0.68, z);
    }
    put(pier, block(0.27, 0.23, 0.13), iron, 8.4, 0.33, 1.22 * side);
    put(pier, block(0.67, 0.1, 0.14), gold, 8.4, 0.47, 1.22 * side);
  }
  function lantern(parent, x, y, z) {
    const o = new T.Group();
    parent.add(o);
    o.position.set(x, y, z);
    put(
      o,
      lathe(
        [
          [0.02, -0.38],
          [0.21, -0.27],
          [0.24, 0.16],
          [0.16, 0.29],
        ],
        8,
      ),
      lamp,
    );
    for (const s of [-1, 1])
      put(
        o,
        lathe(
          [
            [0.28, 0],
            [0.29, 0.036],
            [0.105, 0.17],
            [0, 0.218],
          ],
          8,
        ),
        gold,
        0,
        0.25 * s,
        0,
      ).scale.y = s;
    for (let j = 0; j < 4; j++)
      put(
        o,
        new T.CylinderGeometry(0.019, 0.019, 0.56, 6),
        iron,
        0.221 * Math.cos(j * 1.571),
        0,
        0.221 * Math.sin(j * 1.571),
      );
  }
  put(
    pier,
    lathe([
      [0.28, 0],
      [0.28, 0.15],
      [0.19, 0.19],
      [0.16, 0.6],
      [0.23, 0.68],
      [0.08, 0.74],
    ]),
    pave,
    9.53,
    0.23,
    1.15,
  );
  put(
    pier,
    pipe(
      [
        [9.53, 0.8, 1.15],
        [9.53, 3.32, 1.15],
        [9.49, 3.72, 0.93],
        [9.45, 3.87, 0.39],
        [9.45, 3.64, 0.13],
        [9.45, 3.44, 0.13],
      ],
      0.063,
    ),
    iron,
  );
  lantern(pier, 9.45, 3, 0.13);
  const boat = new T.Group();
  pier.add(boat);
  for (const side of [-1, 1]) {
    const hull = (t, v) => [
      (t - 0.5) * 5.4,
      -0.32 + 0.77 * v + 0.46 * (2 * t - 1) ** 4,
      side * (0.15 + 0.71 * v) * Math.sin(Math.PI * t) ** 0.7,
    ];
    put(boat, surface(5, 22, hull), timber);
    for (const v of [0.29, 0.62, 1])
      put(
        boat,
        pipe(
          Array.from({ length: 13 }, (_, i) => hull(i / 12, v)),
          v === 1 ? 0.052 : 0.023,
        ),
        tar,
      );
  }
  for (const x of [-1.26, 0, 1.26])
    put(boat, block(0.43, 0.095, 1.42 - 0.27 * Math.abs(x)), timber, x, 0.31);
  put(boat, block(3.5, 0.11, 0.34), tar, 0, -0.28);
  put(
    pier,
    pipe(
      [
        [8.4, 0.47, -1.22],
        [8.9, 0.23, -2.25],
        [9.15, 0.43, -2.84],
      ],
      0.03,
    ),
    rope,
  );
  function update(dt, elapsed) {
    boat.position.set(6.45, -0.45 + 0.066 * Math.sin(elapsed * 1.53), -2.84);
    boat.rotation.z = 0.034 * Math.sin(elapsed * 1.21);
    boat.rotation.x = 0.048 * Math.sin(elapsed * 1.73);
  }
  update(0, 0);
  // Bake static transforms by material; interactive children retain body-local pivots.
  function batch(parent) {
    parent.updateMatrixWorld(true);
    const inverse = parent.matrixWorld.clone().invert(),
      sets = new Map();
    parent.traverse((m) => {
      if (!m.isMesh) return;
      if (!sets.has(m.material)) sets.set(m.material, []);
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
      sets.get(m.material).push(g);
    });
    parent.clear();
    for (const [mat, geos] of sets) {
      const m = put(parent, mergeGeometries(geos), mat);
      if (mat === lamp || mat === green) {
        excluded.push(m);
        excludeFromOutlines.push(m);
      }
      for (const g of geos) g.dispose();
    }
  }
  pier.remove(boat);
  batch(group);

  const mooring = new T.Group();
  mooring.position.copy(pier.position);
  mooring.rotation.y = 0.22;
  group.add(mooring);
  mooring.add(boat);
  update(0, 0);
  batch(boat);
  function body(kind, initialPos, shape, dims, mass, buoyant = false) {
    const mesh = new T.Group(),
      id = kind + '-' + dynamicProps.length;
    mesh.name = id;
    group.add(mesh);
    mesh.position.fromArray(initialPos);
    dynamicProps.push({
      id,
      kind,
      mesh,
      initialPos,
      shape,
      dims,
      radius: dims[0],
      hy: dims[1],
      mass,
      restitution: 0.23,
      friction: 0.59,
      buoyant,
    });
    return mesh;
  }
  for (let i = 0; i < 8; i++) {
    const slot = mooring.localToWorld(new V(-4.4 - i * 1.3, 0, -3.2));
    const [x, z] = i < 3 ? [slot.x, slot.z] : bridge(i % 2 ? 29 + i : -21 - i, i % 2 ? -4.4 : 4.4);
    const s = 0.84 + random() * 0.37;
    const urn = body(
      'urn',
      [x, Math.max(ground(x, z), water) + 0.62 * s, z],
      'cylinder',
      [0.424 * s, 0.61 * s],
      4.5,
    );
    const profile = [
      [0, -0.6],
      [0.24, -0.6],
      [0.255, -0.54],
      [0.21, -0.51],
      [0.34, -0.28],
      [0.405, -0.09],
      [0.411, 0.065],
      [0.37, 0.22],
      [0.22, 0.36],
      [0.162, 0.42],
      [0.16, 0.54],
      [0.21, 0.55],
      [0.214, 0.6],
      [0.13, 0.6],
      [0.13, 0.4],
      [0, 0.26],
    ];
    put(urn, lathe(profile), clay);
    for (const dir of [-1, 1])
      put(
        urn,
        pipe(
          [
            [0.15 * dir, 0.47, 0],
            [0.37 * dir, 0.46, 0],
            [0.478 * dir, 0.31, 0],
            [0.39 * dir, 0.1, 0],
          ],
          0.043,
        ),
        clay,
      );
    for (const y of [0.55, 0.415, 0.21, 0.16, -0.31])
      ring(
        urn,
        y > 0.3 ? gold : rope,
        0,
        y,
        0,
        y > 0.3 ? 0.176 : y < 0 ? 0.329 : y > 0.18 ? 0.376 : 0.391,
        0.014,
      );
    for (let j = 0; j < 20; j++)
      put(
        urn,
        block(0.053, 0.054, 0.02, 0.007),
        tar,
        0.41 * Math.sin((tau * j) / 20),
        0.035,
        0.41 * Math.cos((tau * j) / 20),
      ).rotation.set(0, (tau * j) / 20, 0.785, 'YXZ');
    batch(urn);
    urn.scale.setScalar(s);
  }
  let base = 0;
  for (let i = 0; i < 5; i++) {
    const x = X - 29 + (i >= 3 ? 1.35 : 0),
      z = Z - 2,
      r = [0.58, 0.41, 0.28, 0.49, 0.32][i];
    if (!i || i === 3) base = ground(x, z);
    const m = body('stone', [x, base + r, z], 'sphere', [r], r * 14);
    put(m, stone(r, r * 2, r), i % 2 ? rock : moss);
    base += 2 * r + 0.01;
  }
  for (let i = 0; i < 3; i++) {
    const m = body(
      'float',
      [X - 9 + i * 4, water + 0.035, Z - 2 + i * 2],
      'cylinder',
      [0.44, 0.14],
      1.7,
      true,
    );
    put(m, new T.CylinderGeometry(0.44, 0.39, 0.27, 12), timber);
    ring(m, gold, 0, 0.15, 0, 0.36, 0.036);
    lantern(m, 0, 0.58, 0);
    batch(m);
  }
  return {
    group,
    staticColliders,
    dynamicProps,
    update,
    dispose() {
      scene.remove(group);
      const mats = new Set();
      group.traverse((m) => {
        if (m.isMesh) {
          m.geometry.dispose();
          mats.add(m.material);
        }
      });
      for (const item of [...mats, ...owned]) item.dispose();
      for (const m of excluded) {
        const i = excludeFromOutlines.indexOf(m);
        if (i >= 0) excludeFromOutlines.splice(i, 1);
      }
    },
  };
}
