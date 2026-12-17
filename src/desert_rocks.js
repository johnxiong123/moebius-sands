import * as T from 'three';
import { createMoebiusMaterial } from './shaders.js';
import { LANDMARKS, TOWER_SPECS, getBiomeInfo } from './terrain.js';
import { meadowHeight as ground } from './grass.js';
import { V3_TEXTURE_URLS } from './assets.js';

const tau = 2 * Math.PI;
const V = T.Vector3;
function randomStream(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Split vertices at each fracture. Project onto the dominant plane in metres,
// including the underside of each shelf, independently of the outline polygon.
function quarry(seed) {
  const rng = randomStream(seed),
    positions = [],
    colors = [],
    uv = [];
  const normal = new V(),
    edge = new V();
  function face(a, b, c) {
    normal.subVectors(b, a).cross(edge.subVectors(c, a));
    const x = Math.abs(normal.x),
      y = Math.abs(normal.y),
      z = Math.abs(normal.z);
    for (const v of [a, b, c]) {
      positions.push(v.x, v.y, v.z);
      colors.push(v.ao, v.ao, v.ao);
      uv.push((x > Math.max(y, z) ? v.z : v.x) / 3, (y > Math.max(x, z) ? v.z : v.y) / 3);
    }
  }
  function point(x, y, z, ao) {
    const p = new V(x, y, z);
    p.ao = ao;
    return p;
  }
  // Paired narrow cuts share an azimuth through consecutive beds.
  const phase = rng() * 0.4;
  function slab(x, z, lo, hi, rx, rz, taper = 1, lean = 0, light = 1) {
    const h = hi - lo,
      bevel = Math.min(0.21, h * 0.2, rx * 0.21, rz * 0.21);
    const outline = [];
    for (let i = 0; i < 10; i++) {
      const split = i === 2 || i === 7;
      for (const offset of split ? [-0.065, 0, 0.065] : [0]) {
        const a = phase + (tau * i) / 10 + offset;
        const cut = split && !offset;
        const r = (0.83 + 0.21 * rng()) * (cut ? 0.76 : 1);
        const square = (n) => Math.sign(n) * Math.pow(Math.abs(n), 0.66) * r;
        outline.push([
          square(Math.cos(a)),
          square(Math.sin(a)),
          cut ? 0.34 : 0.82 + 0.18 * rng(),
          rng() - 0.5,
        ]);
      }
    }
    const rings = [
      [0, 0.84, 0.38],
      [bevel, 1, 0.72],
      [h - bevel, taper, 1],
      [h, 0.91 * taper, 0.98],
    ].map(([dy, r, ao]) =>
      outline.map(([u, v, k, j]) =>
        point(
          x + u * rx * r + (lean * dy) / h,
          lo + dy + j * bevel * 0.8 + u * bevel * 0.55 + v * bevel * 0.38,
          z + v * rz * r,
          ao * k * light,
        ),
      ),
    );
    const bottom = point(x, lo, z, 0.32),
      top = point(x + lean, hi, z, 0.94 * light);
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      face(bottom, rings[0][i], rings[0][j]);
      face(top, rings[3][j], rings[3][i]);
      for (let k = 0; k < 3; k++) {
        const a = rings[k],
          b = rings[k + 1];
        face(a[i], b[i], a[j]);
        face(a[j], b[i], b[j]);
      }
    }
  }
  function finish() {
    const geo = new T.BufferGeometry();
    for (const [name, data, n] of [
      ['position', positions, 3],
      ['color', colors, 3],
      ['uv', uv, 2],
    ])
      geo.setAttribute(name, new T.Float32BufferAttribute(data, n));
    geo.computeVertexNormals();
    return geo;
  }
  function twig(a, b, r, t) {
    const axis = b.clone().sub(a).normalize();
    const u = axis
        .clone()
        .cross(new V(1, 0, 0))
        .normalize(),
      v = axis.clone().cross(u);
    const ring = (p, w, ao) =>
      Array.from({ length: 5 }, (_, i) => {
        const q = p
          .clone()
          .addScaledVector(u, w * Math.cos((i * tau) / 5))
          .addScaledVector(v, w * Math.sin((i * tau) / 5));
        return point(q.x, q.y, q.z, ao);
      });
    const start = ring(a, r, 0.55),
      end = ring(b, t, 0.98);
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      face(start[i], start[j], end[i]);
      face(end[i], start[j], end[j]);
    }
  }
  return { slab, finish, twig };
}

export function createDesertRockFormations(scene, shared, excludeFromOutlines, textures = null) {
  const group = new T.Group(),
    staticColliders = [],
    dynamicRocks = [],
    owned = [],
    batches = new Map();
  group.name = 'DesertFormations';
  scene.add(group);
  const rng = randomStream(54861),
    loader = new T.TextureLoader(),
    maps = {};
  function texture(key) {
    if (textures?.[key]) return textures[key];
    if (!maps[key]) {
      const t = loader.load(V3_TEXTURE_URLS[key]);
      t.colorSpace = /Normal$|Roughness$/.test(key) ? T.NoColorSpace : T.SRGBColorSpace;
      t.wrapS = t.wrapT = T.RepeatWrapping;
      maps[key] = t;
      owned.push(t);
    }
    return maps[key];
  }
  const materials = ['sandstone', 'sandstone', 'sandstone', 'travertine', 'bark', 'bark', 'sandstone'].map(
    (stem, i) => {
      const mat = createMoebiusMaterial(shared, {
        lightUniform: i === 5 ? 'uFoliageLight' : 'uSandMid',
        shadowUniform: 'uTerracottaShadow',
        map: texture(stem === 'sandstone' ? 'sandstoneAlbedo' : stem),
        mapStrength: i === 5 ? 0.23 : 0.84,
        normalMap: texture(stem + 'Normal'),
        normalScale: 1.35,
        roughnessMap: texture(stem + 'Roughness'),
        roughness: 0.86,
        weathering: 0.5,
        vertexColors: true,
        aoStrength: 0.81,
        tint: ['#ffd6b2', '#ffc297', '#ffdbad', '#e7b18b', '#b58b68', '#bdc79b', '#ffd9ad'][i],
      });
      mat.userData.surfaceId = 48 + i;
      return mat;
    },
  );
  function tag(mesh, i, name) {
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.surfaceId = 48 + i;
    group.add(mesh);
  }
  function place(name, i, build, x, y, z, rot, s = 1) {
    if (!batches.has(name)) batches.set(name, { geo: build(), i, matrices: [] });
    const o = new T.Object3D();
    o.position.set(x, y, z);
    o.rotation.y = rot;
    o.scale.setScalar(s);
    o.updateMatrix();
    batches.get(name).matrices.push(o.matrix);
  }
  function solid(x, z, lo, hi, r, depth, rotY = 0) {
    staticColliders.push({
      x,
      y: (lo + hi) / 2,
      z,
      hy: (hi - lo) / 2,
      surfaceType: 'rock',
      rotY,
      ...(depth ? { type: 'box', hx: r * 0.8, hz: depth * 0.8 } : { type: 'cylinder', radius: 0.8 * r }),
    });
  }
  const sites = [],
    bases = [];
  function site(radius, near = false) {
    for (let n = 0; n < 5000; n++) {
      const angle = rng() * tau,
        d = near ? 65 + 18 * rng() : Math.sqrt(rng()) * 272;
      const x = Math.cos(angle) * d + (near ? 85 : 0),
        z = Math.sin(angle) * d + (near ? 70 : 0);
      if (z > 40 - radius && z < 175 + radius && Math.abs(x - 14) < 68 + radius) continue;
      if (
        Object.values(LANDMARKS).some(
          (p) => Math.hypot(p.x - x, p.z - z) < radius + (p === LANDMARKS.oasis ? 54 : 44),
        ) ||
        TOWER_SPECS.some((p) => Math.hypot(p.x - x, p.z - z) < 26 + radius) ||
        sites.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + radius + 3) ||
        getBiomeInfo(x, z).trail > 0.2
      )
        continue;
      const p = { x, z, y: ground(x, z), radius, rot: rng() * tau };
      sites.push(p);
      return p;
    }
    throw new Error('No clear desert formation site');
  }
  function base(x, z, r, outer = null) {
    bases.push({ x, z, r, outer });
  }
  for (let i = 0; i < 6; i++) {
    const { x, z, rot: heading } = site(15),
      half = 5.6 + 0.45 * i,
      h = 9 + 0.55 * i;
    // Run the span across the contour to keep the passage above the dune crest.
    const y = ground(x, z);
    let rot = heading,
      best = Infinity;
    for (let step = 0; step < 16; step++) {
      const a = heading + (step * Math.PI) / 16,
        u = half * Math.cos(a),
        v = -half * Math.sin(a);
      const cost = Math.max(...[-1, -0.5, 0.5, 1].map((k) => Math.abs(ground(x + k * u, z + k * v) - y)));
      if (cost < best) {
        best = cost;
        rot = a;
      }
    }
    const dx = Math.cos(rot),
      dz = -Math.sin(rot);
    const level = Math.max(y, ground(x + dx * half, z + dz * half), ground(x - dx * half, z - dz * half));
    const q = quarry(176 + i);
    for (const sign of [-1, 1]) {
      const u = half * sign,
        ax = x + dx * u,
        az = z + dz * u,
        bottom = ground(ax, az) - 2 - level;
      q.slab(u, 0, bottom, 2.6, 2.65, 2.8, 0.81);
      q.slab(u, 0, 2.32, h * 0.57, 2.15, 2.22, 0.9, -sign * 0.22);
      q.slab(u - sign * 0.24, 0, h * 0.55, h * 0.73, 2.27, 2.19, 1.04, -sign * 0.63);
      q.slab(u - sign * 1.06, 0, h * 0.71, h * 0.88, 2.72, 2.25, 1.05, -sign * 0.8);
      q.slab(u - sign * 1.55, 0, h * 0.85, h - 0.36, 3.14, 2.04, 0.92);
      // Keep the inner edge outside the 11 m passage, retaining the outer foot.
      const inset = Math.max(0, 5.5 + 1.6 - half) / 2;
      solid(ax + sign * dx * inset, az + sign * dz * inset,
        level + bottom, level + h - 0.4, 2 - inset / 0.8, 1.92, rot);
      base(ax, az, 2.45, Math.atan2(dz * sign, dx * sign));
    }
    q.slab(0, 0, h * 0.79, h - 0.18, half * 0.82, 1.91, 1.08);
    q.slab(-0.5, 0, h - 0.46, h, half * 0.94, 1.86, 0.9);
    place('Arch' + i, 2, () => q.finish(), x, level, z, rot);
  }
  for (let i = 0; i < 52; i++) {
    const { x, y, z, rot } = site(7, i < 5),
      variant = i % 5,
      s = 0.86 + 0.29 * rng(),
      h = 5.8 + variant * 0.64;
    place(
      'Hoodoo' + variant,
      0,
      () => {
        const q = quarry(42 + variant);
        q.slab(0, 0, -2, 1.46, 2.87, 2.49, 0.71);
        q.slab(1.84, 0.62, -1.35, 1.93, 0.94, 1.22, 0.49, -0.42);
        q.slab(-1.66, -0.51, -1.4, 2.3, 0.98, 1.13, 0.51, 0.38);
        q.slab(0, 0, 1.3, 1.83, 2.13, 1.92, 0.94);
        q.slab(0, 0, 1.68, h * 0.58, 1.83, 1.64, 0.73, 0.23);
        q.slab(0.18, 0, h * 0.56, h * 0.62, 1.55, 1.49, 1.09);
        q.slab(0.14, 0, h * 0.6, h * 0.73, 1.48, 1.4, 1.35, -0.22, 0.72);
        q.slab(0, 0, h * 0.71, h * 0.79, 2.55, 2.2, 1.12);
        q.slab(0, 0, h * 0.77, h - 0.41, 3.21, 2.67, 0.97, 0.15);
        q.slab(-0.84, 0, h - 0.56, h, 1.95, 2.54, 0.93, -0.13);
        q.slab(1.83, 0.15, h - 0.61, h - 0.13, 1.05, 2.23, 0.86, 0.1);
        return q.finish();
      },
      x,
      y,
      z,
      rot,
      s,
    );
    solid(x, z, y - 2 * s, y + 1.5 * s, 2.1 * s);
    solid(x, z, y + 1.5 * s, y + h * 0.72 * s, 1.42 * s);
    solid(x, z, y + h * 0.72 * s, y + h * s, 1.42 * s);
    base(x, z, 2.6 * s);
  }
  for (let i = 0; i < 48; i++) {
    const { x, y, z, rot } = site(8),
      v = i % 6,
      h = 9 + 2.2 * v,
      s = 0.91 + 0.18 * rng();
    place(
      'Butte' + v,
      1,
      () => {
        const q = quarry(343 + v);
        q.slab(0, 0, -2.8, h * 0.32, 4, 3.3, 0.79);
        q.slab(0, 0, h * 0.3, h * 0.36, 3.49, 2.97, 0.93);
        for (const sign of [-1, 1]) {
          const end = sign < 0 ? h : h * (0.62 + v * 0.048),
            u = sign * 1.44;
          q.slab(u, 0, h * 0.33, end * 0.79, 1.58, 2.53, 0.84, -sign * 0.17);
          q.slab(u, 0, end * 0.77, end * 0.83, 1.53, 2.24, 0.97);
          q.slab(u, 0, end * 0.81, end - 0.32, 1.38, 2.09, 0.89);
          q.slab(u, 0, end - 0.53, end, 1.4, 1.98, 0.92);
          q.slab(sign * 3.03, 0.28, -2, h * 0.51, 1.4, 1.51, 0.42, -sign * 0.83);
        }
        return q.finish();
      },
      x,
      y,
      z,
      rot,
      s,
    );
    solid(x, z, y - 2.8 * s, y + h * 0.32 * s, 3.47 * s, 2.68 * s, rot);
    for (const sign of [-1, 1]) {
      const offset = sign * 1.39 * s;
      solid(
        x + Math.cos(rot) * offset,
        z - Math.sin(rot) * offset,
        y + h * 0.32 * s,
        y + h * s * (sign < 0 ? 1 : 0.62 + v * 0.048),
        1.21 * s,
        1.97 * s,
        rot,
      );
    }
    base(x, z, 3.85 * s);
  }
  const wood = quarry(66),
    leaves = quarry(67);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4,
      d = 0.34 + 0.42 * rng(),
      dx = Math.cos(a),
      dz = Math.sin(a);
    const joint = new V(dx * d * 0.5, 0.2 + rng() * 0.25, dz * d * 0.5);
    wood.twig(new V(0, -0.16, 0), joint, 0.052, 0.028);
    for (const side of [-1, 1]) {
      const tip = new V(dx * d + 0.14 * side, joint.y + 0.14 + 0.36 * rng(), dz * d - 0.09 * side);
      wood.twig(joint, tip, 0.029, 0.006);
      for (let j = 0; j < 4; j++) {
        const p = tip.clone().lerp(joint, j * 0.17);
        leaves.twig(
          p,
          p.clone().add(new V(0.13 * Math.cos(j * 2 + a), 0.105, 0.13 * Math.sin(j * 2 + a))),
          0.045,
          0.008,
        );
      }
    }
  }
  let scree = 0,
    shrubs = 0;
  for (const { x, z, r, outer } of bases) {
    const start = outer ?? rng() * tau;
    for (let i = 0; i < 4; i++) {
      const a = start + (outer === null ? i * 1.62 : (i - 1.5) * 0.84),
        d = r + 0.1 + rng() * 1.34;
      const u = x + d * Math.cos(a),
        v = z + d * Math.sin(a),
        size = 0.4 + (i === 0 ? 0.63 : 0.48) * rng();
      const id = scree++ % 5,
        y = ground(u, v);
      place(
        'Talus' + id,
        id === 1 ? 3 : 0,
        () => {
          const q = quarry(189 + id);
          q.slab(0, 0, -0.62, 0.46 + id * 0.13, 1.16, 0.79, 0.76, 0.14);
          if (id % 2) q.slab(0.1, 0, 0.3 + id * 0.13, 0.57 + id * 0.13, 0.9, 0.65, 0.83);
          return q.finish();
        },
        u,
        y,
        v,
        rng() * tau,
        size,
      );
      if ((0.46 + id * 0.13 + (id % 2) * 0.11) * size >= 0.9) solid(u, v, y - 0.55 * size, y + (0.46 + id * 0.13) * size, 0.78 * size);
    }
    if (shrubs < 90) {
      const u = x + (r + 1.65) * Math.cos(start),
        v = z + (r + 1.65) * Math.sin(start);
      const transform = [u, ground(u, v), v, rng() * tau, 0.74 + 0.54 * rng()];
      place('Sagebrush', 4, () => wood.finish(), ...transform);
      place('Sage leaves', 5, () => leaves.finish(), ...transform);
      shrubs++;
    }
  }
  for (const [name, { geo, i, matrices }] of batches) {
    const mesh = new T.InstancedMesh(geo, materials[i], matrices.length);
    matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
    tag(mesh, i, name);
  }
  for (let i = 0; i < 14; i++) {
    const p = bases[12 + (i % 5)],
      a = Math.atan2(70 - p.z, 85 - p.x) + (Math.floor(i / 5) - 1) * 0.46;
    const x = p.x + 5.6 * Math.cos(a),
      z = p.z + 5.6 * Math.sin(a),
      radius = 0.35 + rng() * 0.27;
    const q = quarry(738 + i);
    q.slab(0, 0, -0.85, 0.69, 1.09, 0.94, 0.65, 0.23);
    const mesh = new T.Mesh(q.finish(), materials[6]);
    mesh.position.set(x, ground(x, z) + radius + 0.15, z);
    mesh.scale.setScalar(radius);
    const id = 'desert-stone-' + i;
    tag(mesh, 6, id);
    dynamicRocks.push({
      id,
      kind: 'stone',
      mesh,
      initialPos: mesh.position.toArray(),
      shape: 'sphere',
      dims: [radius],
      radius,
      mass: 42 * radius ** 3,
      restitution: 0.25,
      friction: 0.65,
      buoyant: false,
    });
  }
  const stats = {
    hoodoos: 52,
    monoliths: 48,
    arches: 6,
    scree,
    shrubs,
    dynamicRocks: dynamicRocks.length,
    staticColliders: staticColliders.length,
  };
  return {
    group,
    staticColliders,
    dynamicRocks,
    stats,
    update(dt, elapsed) {
      // Physics owns the moving meshes. Static strata need no per-frame work.
    },
    dispose() {
      group.removeFromParent();
      for (const m of group.children) {
        m.geometry.dispose();
        m.dispose?.();
      }
      for (const resource of [...materials, ...owned]) resource.dispose();
    },
  };
}

// The same fractured beds exposed under the meadow, with an olive crust.
export function createRootStoneGeometry() {
  const q = quarry(947);
  q.slab(0, 0, -0.52, 0.59, 1.09, 0.83, 0.68, 0.11);
  q.slab(0.09, 0, 0.43, 0.73, 0.74, 0.52, 0.69);
  const g = q.finish(),
    { color, position } = g.attributes;
  for (let i = 0; i < color.count; i++) {
    const k = color.getX(i),
      moss = T.MathUtils.smoothstep(position.getY(i), 0.15, 0.59);
    color.setXYZ(i, k * (0.92 - 0.41 * moss), k, k * (0.79 - 0.38 * moss));
  }
  return g;
}
