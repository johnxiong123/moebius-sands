import RAPIER from '../vendor/rapier/rapier.es.js';
import { LANDMARKS, TOWER_SPECS, OASIS_WATER_LEVEL as WATER, getTerrainHeight } from './terrain.js';

// Shared top edges in landmark-local X and world Y. Endpoints meet the
// actual dunes (a constant 24% grade would end ~7 m above both banks).
export const bridgeLocalY = x => 3.55 - 0.95 * Math.pow(Math.min(1, Math.abs(x) / 12.5), 1.9);
export function approachCourses(center, angle, aqueduct = false) {
  const courses = [];
  const ground = (u, v = 0) => getTerrainHeight(
    center.x + u * Math.cos(angle) + v * Math.sin(angle),
    center.z - u * Math.sin(angle) + v * Math.cos(angle));
  for (const sign of [-1, 1]) {
    const points = !aqueduct
      ? [[12.5, (center.y ?? WATER) + bridgeLocalY(12.5)], [30.5, ground(sign * 30.5)]]
      : sign < 0
        ? [[47.25, 18.96], [52, 17.82], [58, 16.68], [62, 12.2], [68, ground(-68)]]
        : [[47.25, 18.96], [67, 14.22], [78, 6.4], [84, ground(84)]];
    for (let i = 1; i < points.length; i++) {
      const [a, y0] = points[i - 1], [b, y1] = points[i];
      const n = Math.ceil((b - a) / (aqueduct ? 1.6 : 1.2));
      const dx = (b - a) / n, dy = (y1 - y0) / n;
      for (let j = 0; j < n; j++) {
        const x = sign * (a + (j + 0.5) * dx), y = y0 + (j + 0.5) * dy;
        const width = aqueduct ? 2.35 : 1.8;
        let bottom = y - Math.abs(dy);
        for (const u of [x - dx / 2, x + dx / 2])
          for (const v of [-width, 0, width]) bottom = Math.min(bottom, ground(u, v));
        courses.push({ x, y, dx, slope: sign * dy / dx, bottom: bottom - (aqueduct ? 4 : 0.5) });
      }
    }
  }
  return courses;
}

const DT = 1 / 60;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const rotation = yaw => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
const lagoon = (x, z) => Math.hypot(x - LANDMARKS.oasis.x, z - LANDMARKS.oasis.z) < 32.5;
const zero = { x: 0, y: 0, z: 0 };
let init;

export async function createPhysicsWorld(options = {}) {
  try {
    await (init ??= RAPIER.init());
  } catch (error) {
    init = null;
    console.warn('Rapier unavailable', error);
    return null;
  }
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = DT;
  const C = RAPIER.ColliderDesc;
  const B = RAPIER.RigidBodyDesc;
  const props = [];
  let hull, body, disposed = false;
  let controlYaw = 0, yaw = 0, pitch = 0, roll = 0, accumulator = 0, ticks = 0;
  let jumping = false, held = false, pendingJump = false;
  let grounded = false, gliding = false, water = false, bridge = false, compression = 0;
  let inUpdraft = false, surfaceY = 0, surfaceType = 'sand';

  function attach(desc, surfaceType, support = false, parent) {
    // Groups 1 and 4 are the heightfield and built supports. Props still
    // contact both. The two controllers sample their own suspension floors.
    if (support) desc.setCollisionGroups(surfaceType === 'sand' ? 0x0001ffff : 0x0004ffff);
    const collider = world.createCollider(desc, parent);
    collider.userData = { surfaceType, support };
    return collider;
  }

  // Rapier rows advance along Z. One continuous field for contacts, analytic sand for hover probes.
  const n = options.terrainSegments ?? 768;
  const heights = new Float32Array((n + 1) ** 2);
  for (let col = 0; col <= n; col++) {
    for (let row = 0; row <= n; row++) {
      heights[col * (n + 1) + row] = getTerrainHeight(640 * col / n - 320, 640 * row / n - 320);
    }
  }
  attach(C.heightfield(n, n, heights, { x: 640, y: 1, z: 640 }), 'sand', true);
  world.step(); // Populate broad phase for queries before the first render.

  function registerOasisBridge(center = { x: 81, y: WATER, z: 89 }, angle = 0.28) {
    const parent = world.createRigidBody(B.fixed().setTranslation(center.x, center.y ?? WATER, center.z)
      .setRotation(rotation(angle)));
    const paving = bridgeLocalY;
    function slab(x, y, z, hx, hy, hz, slope = 0, deck = false) {
      const q = { x: 0, y: 0, z: Math.sin(slope / 2), w: Math.cos(slope / 2) };
      attach(C.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(q)
        .setFriction(0.1).setRestitution(0.28), 'stone_bridge', deck, parent);
    }
    const dx = 25 / 16;
    for (let i = 0; i < 16; i++) {
      const x = -12.5 + i * dx;
      const dy = paving(x + dx) - paving(x);
      const a = Math.atan2(dy, dx);
      const half = Math.hypot(dx, dy) / 2 + 0.016;
      const y = paving(x) + dy / 2;
      slab(x + dx / 2 + 0.16 * Math.sin(a), y - 0.16 * Math.cos(a), 0, half, 0.16, 1.95, a, true);
      for (const side of [-1, 1]) slab(x + dx / 2, y + 0.46, side * 2.05, half, 0.46, 0.14, a);
    }
    for (const side of [-1, 1]) slab(side * 12, 0.05, 0, 0.6, 2, 2.1);
    registerApproaches(center, angle, false);
  }

  function registerApproaches(center, rotY, aqueduct) {
    registerStaticColliders(approachCourses(center, rotY, aqueduct).map(({ x, y, dx, slope }) => {
      // Offset along the surface normal so the top corners meet at grade changes.
      const rotZ = Math.atan(slope), u = x + 0.16 * Math.sin(rotZ);
      return {
        x: center.x + u * Math.cos(rotY), z: center.z - u * Math.sin(rotY),
        y: y - 0.16 * Math.cos(rotZ), rotY, rotZ,
        hx: dx / Math.cos(rotZ) / 2 + 0.012, hy: 0.16, hz: aqueduct ? 2.35 : 1.85,
        surfaceType: 'stone_bridge', support: true,
      };
    }));
  }

  function registerStaticColliders(specs) {
    for (const s of specs) {
      const shape = s.type === 'sphere' ? C.ball(s.radius)
        : s.type === 'cylinder' ? C.cylinder(s.hy ?? s.halfHeight, s.radius)
        : C.cuboid(s.hx, s.hy, s.hz);
      const surface = s.surfaceType ?? 'stone';
      const q = rotation(s.rotY ?? s.yaw ?? 0);
      const sin = Math.sin((s.rotZ ?? 0) / 2), cos = Math.cos((s.rotZ ?? 0) / 2);
      attach(shape.setTranslation(s.x, s.y, s.z).setRotation({
        x: q.y * sin, y: q.y * cos, z: q.w * sin, w: q.w * cos,
      })
        .setRestitution(0.32), surface, s.support ?? /deck/.test(surface));
    }
  }

  // Local X/Z transforms and foundation dimensions mirror architecture.js.
  let landmarksRegistered = false;
  const ramps = [];
  function registerStandardLandmarks() {
    if (landmarksRegistered) return;
    const specs = [];
    function column({ x, z }, bottom, top, radius, support = false) {
      if (support) ramps.push({ x,z,top,radius });
      specs.push({ type: 'cylinder', x, z, y: (bottom + top) / 2,
        radius, hy: (top - bottom) / 2, support });
    }
    function local(c, a, u, v = 0) {
      return { x: c.x + u * Math.cos(a) + v * Math.sin(a),
        z: c.z - u * Math.sin(a) + v * Math.cos(a) };
    }
    for (const t of TOWER_SPECS) {
      const y = getTerrainHeight(t.x, t.z);
      column(t, y - 0.2, y + 0.6, 5.9, true);
      column(t, y + 0.5, y + 1.2, 4.05, true);
      for (let j = 0; j < 4; j++) {
        const a = (j + 0.5) * Math.PI / 2;
        for (const [r, lo, hi] of [[2.75, 0.8, 5.2], [1.8, 5.2, 9.8], [1, 9.8, 13.8]]) {
          column(local(t, a, r), y + lo, y + hi, 0.52);
        }
      }
    }
    const { sanctuary, sundial, leviathan, cloudGate } = LANDMARKS;
    const base = getTerrainHeight(sanctuary.x, sanctuary.z);
    for (const [r, bottom, top] of [[22, -3.9, 0.9], [15.8, -0.2, 1.95], [9.8, 1, 2.9]]) {
      column(sanctuary, base + bottom, base + top, r, true);
    }
    for (let i = 0; i < 8; i++) {
      column(local(sanctuary, i * Math.PI / 4, 18.8), base + 0.9, base + 8.7, 0.55);
      const pier = local(sundial, -0.42, (i - 3.5) * 13.5);
      const low = getTerrainHeight(pier.x, pier.z) - 10.5;
      specs.push({ ...pier, y: (13.275 + low) / 2, hx: 1.55, hy: (13.275 - low) / 2,
        hz: 2.4, rotY: -0.42 });
    }
    registerApproaches(sundial, -0.42, true);
    for (const p of [0, 1, 2, 4, 5, 6]) {
      const u = (p - 3) * 13.5;
      specs.push({ ...local(sundial, -0.42, u), rotY: -0.42, y: 18.51,
        hx: 6.98, hy: 0.45, hz: 2.35, surfaceType: 'stone_bridge', support: true });
      for (const v of [-2.25, 2.25]) specs.push({ ...local(sundial, -0.42, u, v),
        rotY: -0.42, y: 19.45, hx: 6.98, hy: 0.50, hz: 0.16, support: false });
    }
    for (let i = 0; i <= 8; i++) {
      const along = 13 * i - 52, swell = Math.sin(i * Math.PI / 8);
      const center = local(leviathan, Math.PI / 4, 9.5 * Math.sin(along * 0.025), -along);
      const angle = Math.PI / 4 - Math.atan(0.2375 * Math.cos(along * 0.025));
      const y = getTerrainHeight(center.x, center.z);
      for (const sign of [-1, 1]) {
        column(local(center, angle, sign * (14.6 + 4.5 * swell), 0.4), y - 5, y + 5, 1.2 + 0.5 * swell);
      }
    }
    const rotY = Math.atan2(85, 105);
    for (const side of [-1, 1]) {
      specs.push({ ...local(cloudGate, rotY, 11, side * 4.7), rotY,
        y: getTerrainHeight(cloudGate.x, cloudGate.z) + 2.725, hx: 1.15, hy: 7.325, hz: 1.05 });
    }
    registerStaticColliders(specs.map(s => ({ surfaceType: 'stone_ruin', ...s })));
    landmarksRegistered = true;
  }

  function registerTrees(specs) {
    registerStaticColliders(specs.map(({ x, y, z, scale = 1 }) => ({
      x, y: (y ?? getTerrainHeight(x, z)) + 3 * scale, z, type: 'cylinder',
      hy: 3 * scale, radius: 0.62 * scale, surfaceType: 'wood_bark',
    })));
  }

  function registerDynamicProps(specs) {
    for (const s of specs) {
      const { mesh } = s;
      const p = s.position ?? mesh.position;
      const kind = s.kind ?? s.type;
      const radius = s.radius ?? s.dims?.[0] ?? 0.36;
      const half = s.hy ?? s.halfHeight ?? s.dims?.[1] ?? (s.height ? s.height / 2 : radius * 1.35);
      const xyz = s.initialPos ?? [s.x ?? p.x, s.y ?? p.y, s.z ?? p.z];
      if (xyz.length !== 3 || !xyz.every(Number.isFinite)) {
        console.warn('Skipping invalid prop coordinates', s.id ?? kind);
        continue;
      }
      const rb = world.createRigidBody(B.dynamic().setTranslation(...xyz)
        .setRotation(mesh.quaternion ?? rotation(0)).setLinearDamping(s.linearDamping ?? 0.35)
        .setAngularDamping(s.angularDamping ?? 0.65).setCcdEnabled(true));
      const shape = s.shape === 'box' ? C.cuboid(...s.dims)
        : s.shape === 'sphere' || kind === 'stone' ? C.ball(radius) : C.cylinder(half, radius);
      attach(shape.setMass(s.mass ?? 1).setRestitution(s.restitution ?? 0.3)
        .setFriction(s.friction ?? 0.55), s.surfaceType ?? kind, false, rb);
      props.push({ prevY: xyz[1], rb, mesh, kind, radius: s.shape === 'box' ? half : radius });
    }
  }

  function applyResonanceImpulse(origin, radius = 34, strength = 18) {
    for (const { rb } of props) {
      const p = rb.translation();
      const dx = p.x - origin.x, dz = p.z - origin.z;
      const d = Math.hypot(dx, p.y - origin.y, dz);
      if (d >= radius) continue;
      const force = strength * (1 - d / radius);
      const a = Math.atan2(dz, dx);
      rb.applyImpulseAtPoint({ x: force * Math.cos(a), y: force * 0.38, z: force * Math.sin(a) },
        { x: p.x, y: p.y + 0.08, z: p.z }, true);
    }
  }

  function floatProps() {
    for (const { rb, radius, kind } of props) {
      const p = rb.translation();
      if (!lagoon(p.x, p.z) || p.y > WATER + radius + 0.15) continue;
      const v = rb.linvel();
      const depth = WATER - p.y + radius * (kind === 'float' ? 0.45 : 0.05)
        + 0.055 * Math.sin(ticks * DT * 2.7 + p.x);
      const m = rb.mass() * DT;
      rb.applyImpulse({ x: -v.x * m * 2, y: m * clamp(22 + 70 * depth - 11 * v.y, 0, 150),
        z: -v.z * m * 2 }, true);
    }
  }

  let prevY, nextSkim = 0, crestTicks = 0;
  function splash(events, before, p, source) {
    const fall = (before - p.y) / DT;
    if (before > WATER + 0.14 && p.y <= WATER + 0.14 && fall > 1.2 && lagoon(p.x, p.z)) {
      events.push({ x: p.x, y: WATER, z: p.z, strength: clamp(fall / 8, 0.2, 2), source });
    }
    return p.y;
  }

  function createSkiffBody(x, y, z, heading = 0) {
    if (body) world.removeRigidBody(body);
    body = world.createRigidBody(B.dynamic().setLinearDamping(0.65).lockRotations().setCcdEnabled(true));
    // Keep the contact core high and round even when the visual prow pitches.
    hull = attach(C.ball(0.78).setCollisionGroups(0x0008fffe).setTranslation(0, 0.25, 0).setMass(18)
      .setFriction(0.02).setRestitution(0.06), 'skiff', false, body);
    teleportSkiff(x, y, z, heading);
    return body;
  }

  function teleportSkiff(x, y, z, heading = 0, airborne = false) {
    if (!body) createSkiffBody(x, y, z, heading);
    prevY = y;
    nextSkim = crestTicks = 0;
    controlYaw = yaw = heading;
    pitch = roll = compression = accumulator = 0;
    held = pendingJump = gliding = water = bridge = inUpdraft = false;
    jumping = airborne;
    grounded = !airborne;
    surfaceY = getTerrainHeight(x, z);
    body.setTranslation({ x, y, z }, true);
    body.setRotation(rotation(yaw), true);
    body.setLinvel(zero, true);
    body.setAngvel(zero, true);
  }

  const ray = new RAPIER.Ray({ ...zero }, { x: 0, y: -1, z: 0 });
  const support = c => c.userData?.support && c.userData.surfaceType !== 'sand';
  function probe(x, y, z, reach = 1.15) {
    // Start above the nose for ramps, below the soffit when sailing underneath.
    ray.origin = { x, y: y + reach, z };
    const hit = world.castRay(ray, 500, false, undefined, undefined, hull, body, support);
    const sand = getTerrainHeight(x, z);
    let floor = hit ? Math.max(sand, ray.origin.y - hit.timeOfImpact) : sand;
    let type =
      hit && floor > sand
        ? hit.collider.userData.surfaceType
        : Math.hypot(x - LANDMARKS.oasis.x, z - LANDMARKS.oasis.z) < 45
          ? 'grass'
          : 'sand';
    for (const r of ramps) {
      const gap = Math.hypot(x - r.x, z - r.z) - r.radius;
      if (gap > 2) continue;
      const ramp = r.top - Math.max(0, gap) * 0.62;
      if (ramp > floor) {
        floor = ramp;
        type = 'stone_path';
      }
    }
    const wet = lagoon(x, z) && floor < WATER;
    return { height: wet ? WATER : floor, wet, floor, type: wet ? 'water' : type, deck: type === 'stone_bridge' };
  }

  function drive(input, updrafts) {
    const p = body.translation(), v = body.linvel();
    const f = input.moveF ?? (+!!input.forward - +!!input.backward);
    const r = input.moveR ?? (+!!input.right - +!!input.left);
    const view = input.cameraYaw ?? input.orbitYaw ?? controlYaw;
    const len = Math.max(1, Math.hypot(f, r));
    const dx = input.dirX ?? (r * Math.cos(view) - f * Math.sin(view)) / len;
    const dz = input.dirZ ?? (-f * Math.cos(view) - r * Math.sin(view)) / len;
    const moving = Math.hypot(dx, dz) > 0.001;
    if (moving) {
      const delta = Math.atan2(-dx, -dz) - yaw;
      yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * 0.16;
      body.setRotation(rotation(yaw), true);
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let onRamp = false;
    const corner = (a, b) => {
      const sample = probe(p.x + a * cos + b * sin, p.y, p.z - a * sin + b * cos);
      onRamp ||= sample.deck;
      return sample.height;
    };
    const fl = corner(-0.72, -1.85), fr = corner(0.72, -1.85);
    const bl = corner(-0.72, 1.85), br = corner(0.72, 1.85);
    const mid = probe(p.x, p.y, p.z);
    surfaceY = mid.height;
    surfaceType = mid.type;
    // Analytic floor contact never redirects horizontal thrust on sharp crests.
    if (p.y < surfaceY + 0.54) {
      p.y = surfaceY + 0.54;
      body.setTranslation(p, true);
      if (v.y < 0) {
        v.y = 0;
        body.setLinvel(v, true);
      }
    }
    const gap = p.y - surfaceY;
    bridge = !!mid.deck && gap < 1.9;
    water = mid.wet && gap <= 1.4;
    if (v.y <= 0) jumping = false;
    grounded = !jumping && gap < 1.42;
    const boost = input.boost ?? input.sprint;
    const drag = (moving ? 0.55 : grounded ? 2.6 : 0.25) + (water ? 0.28 : 0);
    const thrust = boost ? 43 : 26;
    const ax = dx * thrust - drag * v.x, az = dz * thrust - drag * v.z;
    const slope = (fl + fr - bl - br) / 7.4;
    const cross = (fr + br - fl - bl) / 2.88;
    const tilt = grounded ? Math.atan(slope) : v.y * 0.025;
    pitch += (clamp(tilt, -0.55, 0.55) - pitch) * 0.19;
    roll += (clamp((grounded ? Math.atan(cross) : 0) - (ax * cos - az * sin) * 0.012, -0.48, 0.48) - roll) * 0.16;

    let lift = 0;
    for (const u of updrafts) {
      if (u.gliderOnly && !input.jump) continue;
      const d = Math.hypot(p.x - u.x, p.z - u.z);
      if (u.active !== false && d < u.radius && p.y < u.baseY + u.height) {
        lift = Math.max(lift, u.strength * (1 - 0.55 * d / u.radius));
      }
    }
    inUpdraft = lift > 0;
    if (pendingJump && grounded) {
      v.y = 14.8;
      body.setLinvel(v, true);
      jumping = true;
      grounded = false;
    }
    pendingJump = false;
    gliding = !!input.jump && !grounded && (v.y < 3.5 || inUpdraft);
    // Damping relative to the moving support plane avoids ploughing into ramps.
    const rise = -slope * (v.x * sin + v.z * cos) + cross * (v.x * cos - v.z * sin);
    const mean = (fl + fr + bl + br + 2 * surfaceY) / 6;
    const target = Math.max(mean + 0.92, Math.max(fl, fr, bl, br) + 0.49);
    compression = clamp((target - p.y) / 0.55, 0, 1);
    let ay = gliding ? 18 + Math.max(0, -3 - v.y) * 6 : 0;
    // Remember the climb through the short rounded cap of a dune. Release
    // suspension before the nose probes start tracking the downhill face.
    const fastSand = !onRamp && !water && !mid.deck && !lagoon(p.x, p.z) && Math.hypot(v.x, v.z) > 11;
    if (fastSand && grounded && rise > 3) crestTicks = 12;
    else crestTicks = fastSand ? Math.max(0, crestTicks - 1) : 0;
    if (crestTicks && grounded && v.y > 2 && rise < v.y - 1.5 && gap >= 0.9) {
      jumping = true;
      grounded = false;
      crestTicks = 0;
    }
    if (!jumping && gap < 1.85) {
      ay = clamp(22 + (water ? 95 : 145) * (target - p.y) + 19 * (clamp(rise, -13, 13) - v.y), -75, 240);
    }
    if (inUpdraft) ay = Math.max(ay, Math.min(22 + lift, 22 + (17.5 - v.y) * 5));
    const m = body.mass() * DT;
    body.applyImpulse({ x: ax * m, y: ay * m, z: az * m }, true);
  }

  function impacts(collisions, hull, body) {
    world.contactPairsWith(hull, other => {
      if (other.userData?.support) return;
      world.contactPair(hull, other, (manifold, flipped) => {
        const n = manifold.normal();
        if (Math.abs(n.y) > 0.75) return;
        let impulse = 0;
        for (let i = 0; i < manifold.numContacts(); i++) impulse += manifold.contactImpulse(i);
        if (impulse < 1) return;
        const sign = flipped ? 1 : -1;
        collisions.push({
          point: manifold.numSolverContacts() ? manifold.solverContactPoint(0) : body.translation(),
          normal: { x: sign * n.x, y: sign * n.y, z: sign * n.z },
          strength: impulse / body.mass(), surfaceType: other.userData?.surfaceType ?? 'stone',
        });
      });
    });
  }

  // Foot positions exposed to rendering are at the soles. Rapier tracks the centre.
  const sole = 0.82,
    capsule = new RAPIER.Capsule(0.5, 0.32);
  let walker, boots, heading, coyote, recall, lastShore;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function footFloor(x, y, z) {
    const s = probe(x, y, z, 0.65);
    if (s.type === 'stone_ruin') s.type = 'stone_path';
    return { ...s, height: s.floor, deep: s.wet && WATER - s.floor > 0.55 };
  }

  function clearSide(p, angle, radius, parking) {
    const shape = parking ? hull.shape : capsule;
    for (const offset of [0, Math.PI, 0.7, -0.7, 2.44, -2.44, Math.PI / 2, -Math.PI / 2]) {
      const dx = Math.cos(angle + offset),
        dz = -Math.sin(angle + offset);
      const x = p.x + radius * dx,
        z = p.z + radius * dz;
      const floor = footFloor(x, p.y + (parking ? 0.65 : 0), z);
      if (!parking && (floor.deep || p.y - floor.height > 3.8)) continue;
      if (parking && floor.height < p.y - 1.8 && !floor.wet) continue;
      const y = parking ? (floor.wet ? WATER : floor.height) + 1.17 : floor.height + sole;
      const obstacle = (c) => !c.userData?.support && c !== hull && c !== boots;
      if (
        world.castRay(
          new RAPIER.Ray({ x: p.x, y, z: p.z }, { x: dx, y: 0, z: dz }),
          radius,
          true,
          undefined,
          undefined,
          hull,
          body,
          obstacle
        )
      )
        continue;
      if (
        !world.intersectionWithShape({ x, y, z }, rotation(0), shape, undefined, undefined, hull, body, obstacle)
      )
        return { x, y: floor.height, z };
    }
  }

  function teleportWalker(x, y, z, angle, airborne = false) {
    heading = angle;
    recall = null;
    const floor = footFloor(x, y, z);
    const feet = airborne ? Math.max(y, floor.height) : floor.height;
    walker.setTranslation({ x, y: feet + sole, z }, true);
    walker.setLinvel(zero, true);
    lastShore = { x, z };
    coyote = airborne ? 0 : 0.12;
    held = pendingJump = false;
    return { x, y: feet, z };
  }

  function enterFootMode(startPos = body.translation(), angle = yaw) {
    if (!ticks) {
      world.step(); // Populate newly registered colliders before the first dismount.
      ticks++;
    }
    const surface = probe(startPos.x, startPos.y, startPos.z);
    if (surface.wet || startPos.y - surface.height >= 2.8) return null;
    const p = clearSide(startPos, angle, 1.9, false);
    if (!p) return null;
    exitFootMode();
    body.setLinvel(zero, true);
    walker = world.createRigidBody(B.dynamic().lockRotations().setCcdEnabled(true));
    // Vertical support is resolved by the foot probe. Only solid obstacles
    // and movable bodies participate in the capsule's horizontal contacts.
    boots = attach(
      C.capsule(0.5, 0.32).setCollisionGroups(0x0002fffa).setMass(65).setFriction(0.02),
      'walker',
      false,
      walker
    );
    return teleportWalker(p.x, p.y, p.z, angle);
  }

  function exitFootMode() {
    if (walker) world.removeRigidBody(walker);
    walker = boots = recall = null;
    held = pendingJump = jumping = false;
    controlYaw = yaw;
    return { position: body.translation(), yaw };
  }

  function recallSkiff(targetPos, targetYaw) {
    if (!walker) return false;
    recall = clearSide(targetPos, targetYaw, 3, true);
    return !!recall;
  }

  function park() {
    const p = body.translation(),
      v = body.linvel();
    let vx = 0,
      vz = 0;
    let floor = probe(p.x, p.y, p.z).height;
    if (recall) {
      const d = distance(p, recall);
      const k = Math.min(3, 17 / Math.max(d, 0.01));
      vx = (recall.x - p.x) * k;
      vz = (recall.z - p.z) * k;
      const turn = Math.atan2(-vx, -vz) - yaw;
      yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.08;
      // Look ahead over dunes, rails and rocks. Climb before pushing into a wall.
      for (let i = 0; i <= 6; i++) {
        const t = Math.min(1 / k, i * 0.085);
        ray.origin = { x: p.x + vx * t, y: 120, z: p.z + vz * t };
        const hit = world.castRay(
          ray,
          240,
          true,
          undefined,
          undefined,
          hull,
          body,
          (c) => !c.parent()?.isDynamic()
        );
        if (hit) floor = Math.max(floor, 120 - hit.timeOfImpact);
      }
      if (floor > p.y + 0.4) vx = vz = 0;
      if (d < 0.22 && Math.abs(p.y - floor - 0.92) < 0.35) recall = null;
    }
    const target = floor + 0.92 + 0.055 * Math.sin(ticks * DT * 2.8);
    body.setLinvel(
      { x: v.x + (vx - v.x) * 0.24, z: v.z + (vz - v.z) * 0.24, y: clamp((target - p.y) * 6, -11, 14) + 22 * DT },
      true
    );
  }

  function walk(input) {
    const p = walker.translation(),
      v = walker.linvel();
    const f = input.moveF ?? +!!input.forward - +!!input.backward;
    const r = input.moveR ?? +!!input.right - +!!input.left;
    const a = input.cameraYaw ?? 0;
    const scale = (input.boost || input.sprint ? 7.4 : 4) / Math.max(1, Math.hypot(f, r));
    v.x = (r * Math.cos(a) - f * Math.sin(a)) * scale;
    v.z = (-f * Math.cos(a) - r * Math.sin(a)) * scale;
    if (v.x || v.z) {
      const turn = Math.atan2(-v.x, -v.z) - heading;
      heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.22;
    }
    const s = footFloor(p.x, p.y - sole, p.z);
    const next = footFloor(p.x + v.x * DT, p.y - sole, p.z + v.z * DT);
    if ((next.deep || s.deep) && p.y - sole < WATER + 0.25) {
      const k = 2 / Math.max(0.1, distance(p, lastShore));
      v.x = (lastShore.x - p.x) * k;
      v.z = (lastShore.z - p.z) * k;
    } else if (!s.deep && (!s.wet || WATER - s.height < 0.4)) lastShore = p;
    if (p.y - sole <= s.height + 0.07 && v.y <= 0.1) coyote = 0.12;
    else coyote = Math.max(0, coyote - DT);
    if (pendingJump && coyote) {
      v.y = 9.2;
      coyote = 0;
    }
    pendingJump = false;
    walker.setLinvel(v, true);
    park();
  }

  function settleWalker(events) {
    const p = walker.translation(),
      v = walker.linvel();
    const s = footFloor(p.x, p.y - sole, p.z);
    const y = s.deep ? WATER - 0.4 : s.height;
    if (s.wet && !s.deep && Math.hypot(v.x, v.z) > 1 && ticks % 22 === 0)
      events.push({ x: p.x, y: WATER, z: p.z, strength: 0.15, source: 'walker' });
    if (v.y <= 0 && p.y - sole <= y + 0.08) {
      if (s.wet && v.y < -2) events.push({ x: p.x, y: WATER, z: p.z, strength: 0.5, source: 'walker' });
      walker.setTranslation({ x: p.x, y: y + sole, z: p.z }, true);
      walker.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    }
  }

  function stepWalker(dt, elapsed, input = {}, cameraYaw = input.cameraYaw ?? 0) {
    if (!walker) return null;
    const result = stepSkiff(dt, elapsed, { ...input, cameraYaw });
    const position = walker.translation(),
      velocity = walker.linvel();
    position.y -= sole;
    const s = footFloor(position.x, position.y, position.z);
    return {
      ...result,
      parkedSkiffPos: result.position,
      parkedSkiffYaw: yaw,
      distToSkiff: distance(position, result.position),
      recallingSkiff: !!recall,
      position,
      velocity,
      yaw: heading,
      speed: Math.hypot(velocity.x, velocity.z),
      pitch: 0,
      roll: 0,
      isGliding: false,
      inUpdraft: false,
      surfaceY: s.height,
      surfaceType: s.type,
      isGrounded: position.y <= s.height + 0.08 && velocity.y <= 0.1,
      overWater: s.wet && position.y <= WATER,
      onBridge: s.deck,
    };
  }

  function getColliderSummary() {
    const counts = {};
    world.forEachCollider((c) => {
      const type = c.userData?.surfaceType;
      counts[type] = (counts[type] ?? 0) + 1;
    });
    return { total: world.colliders.len(), counts, dynamicProps: props.length };
  }

  // stepSkiff advances the entire world. Use step alone for scenes without input.
  function stepSkiff(dt, elapsed, input = {}, updrafts = []) {
    const collisions = [], waterSplashes = [];
    pendingJump ||= !!input.jumpPressed || (!!input.jump && !held);
    held = !!input.jump;
    accumulator = Math.min(4 * DT, accumulator + Math.max(0, dt));
    while (accumulator >= DT - 1e-10) {
      if (walker) walk(input);
      else if (body) drive(input, updrafts);
      floatProps();
      world.step();
      for (const prop of props) {
        prop.prevY = splash(waterSplashes, prop.prevY, prop.rb.translation(), prop.kind);
      }
      if (body) {
        if (walker) {
          settleWalker(waterSplashes);
          impacts(collisions, boots, walker);
        } else impacts(collisions, hull, body);
        const p = body.translation(), v = body.linvel();
        prevY = splash(waterSplashes, prevY, p, 'skiff');
        const speed = Math.hypot(v.x, v.z);
        if (!walker && water && speed > 7 && ticks >= nextSkim) {
          waterSplashes.push({ x: p.x, y: WATER, z: p.z, strength: Math.min(0.46, speed / 60), source: 'skiff' });
          nextSkim = ticks + 9;
        }
      }
      ticks++;
      accumulator -= DT;
    }
    for (const { rb, mesh } of props) {
      const p = rb.translation(), q = rb.rotation();
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }
    if (!body) return null;
    const position = body.translation(), velocity = body.linvel();
    const speed = Math.hypot(velocity.x, velocity.z);
    return { position, velocity, yaw, pitch, roll, speed, collisions, waterSplashes, surfaceY, surfaceType, inUpdraft,
      isGrounded: grounded, isGliding: gliding, overWater: water, onBridge: bridge,
      hoverCompression: compression, wakeIntensity: water ? Math.min(1, speed / 20) : 0 };
  }

  return {
    enterFootMode, exitFootMode, teleportWalker, stepWalker, recallSkiff, getColliderSummary,
    ready: true, world, RAPIER, registerOasisBridge, registerStandardLandmarks, registerTrees, registerStaticColliders,
    registerDynamicProps, applyResonanceImpulse, createSkiffBody, teleportSkiff, stepSkiff,
    step: (dt, elapsed) => stepSkiff(dt, elapsed),
    getStats: () => ({ ticks, bodies: world.bodies.len(), colliders: world.colliders.len(), dynamicProps: props.length }),
    dispose() {
      if (disposed) return;
      disposed = true;
      props.length = 0;
      world.free();
    },
  };
}
