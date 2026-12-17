import * as T from 'three';
import { OASIS_WATER_LEVEL as WATER } from './terrain.js';

const tau = 2 * Math.PI;
const rand = Math.random;
const power = x => T.MathUtils.clamp(x, 0.12, 2);
const output = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const noise = `
float hash(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float fbm(vec2 p){
  float n=0.,w=.54;
  for(int i=0;i<4;i++){
    vec2 b=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    n+=w*mix(mix(hash(b),hash(b+vec2(1,0)),f.x),
             mix(hash(b+vec2(0,1)),hash(b+1.),f.x),f.y);
    p=mat2(1.64,1.23,-1.23,1.64)*p+4.7;
    w*=.5;
  }
  return n;
}`;

// Only release resources owned by this group. Brass may belong to the world.
function layer(scene, excluded = [], borrowed) {
  const group = new T.Group();
  scene?.add(group);
  function add(mesh, skipInk = true) {
    group.add(mesh);
    if (skipInk) excluded.push(mesh);
    return mesh;
  }
  function dispose() {
    group.removeFromParent();
    const resources = new Set();
    group.traverse(o => {
      if (!o.isMesh) return;
      const i = excluded.indexOf(o);
      if (i >= 0) excluded.splice(i, 1);
      resources.add(o.geometry);
      if (o.material !== borrowed) resources.add(o.material);
      if (o.isInstancedMesh) o.dispose();
    });
    for (const r of resources) r.dispose();
    group.clear();
  }
  return { group, add, dispose };
}

function shader(fragmentShader, vertexShader, uniforms = {}) {
  return new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms,
    vertexShader, fragmentShader });
}

export function createVolumetricMoebiusClouds(scene, shared, excludeFromOutlines) {
  const { group, add, dispose } = layer(scene, excludeFromOutlines);
  const time = { value: 0 };
  const material = shader(`
    varying vec2 v;
    varying vec3 light;
    varying float seed;
    uniform vec3 uSunGlow,uCloudShadow,uCloudLight;
    uniform float t;
    ${noise}
    void main(){
      vec2 q=v;
      q.y*=1.+.6*smoothstep(.1,.8,-v.y);
      float n=fbm(q*3.7+seed+vec2(t*.015,0.));
      float d=length(q)+.43*(n-.5);
      float a=1.-smoothstep(.69,.86,d);
      float shade=v.y-.33*v.x*light.x+.52*(.5-n);
      float rim=smoothstep(.43,.79,d)*smoothstep(-.25,.55,shade);
      vec3 col=mix(uCloudShadow,uCloudLight,smoothstep(-.4,.38,shade));
      col+=uSunGlow*(.44*rim+.32*pow(max(light.z,0.),8.));
      gl_FragColor=vec4(col,.91*a);
      ${output}
    }`, `
    varying vec2 v;
    varying vec3 light;
    varying float seed;
    uniform vec3 uSunDir;
    uniform float t;
    void main(){
      v=uv*2.-1.;
      vec3 p=instanceMatrix[3].xyz;
      seed=p.y*1.7;
      float angle=t*.002;
      p.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
      vec3 sun=normalize(uSunDir);
      light=vec3(mat3(viewMatrix)*sun);
      light.z=dot(normalize(p),sun);
      vec3 view=mat3(viewMatrix)*p;
      view.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
      gl_Position=projectionMatrix*vec4(view,1.);
    }`, { t: time, uSunDir: shared.uSunDir, uSunGlow: shared.uSunGlow,
      uCloudShadow: shared.uCloudShadow, uCloudLight: shared.uCloudLight });
  const clouds = add(new T.InstancedMesh(new T.PlaneGeometry(), material, 18 * 9));
  clouds.frustumCulled = false;
  clouds.renderOrder = -8;
  const matrix = new T.Matrix4();
  for (let i = 0; i < 18; i++) {
    const a = i * tau / 18, radius = 390 + 68 * Math.sin(i * 3.7);
    const y = 61 + (i * 73 % 144);
    for (let j = 0; j < 9; j++) {
      const dx = (j - 4) * 16, h = (68 - Math.abs(dx) * .65) * (.7 + .46 * rand());
      const r = radius - j * 2;
      matrix.makeScale(62 + rand() * 46, h, 1).setPosition(
        r * Math.sin(a) + dx * Math.cos(a), y + h * .25 + rand() * 6,
        -r * Math.cos(a) + dx * Math.sin(a));
      clouds.setMatrixAt(i * 9 + j, matrix);
    }
  }
  return { group, update(dt, elapsed) { time.value = elapsed; }, dispose };
}

export function createV5VfxSystem(scene, shared, excludeFromOutlines) {
  const { group, add, dispose } = layer(scene, excludeFromOutlines);
  const dummy = new T.Object3D(), color = new T.Color();
  // Compact live instances into the front of each fixed-size buffer.
  function pool(capacity, geometry, material) {
    const mesh = add(new T.InstancedMesh(geometry, material, capacity));
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.setColorAt(0, color); // Compile with instanceColor even before the first emission.
    mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    const slots = Array.from({ length: capacity }, () => ({
      age: 0, life: 0, pos: new T.Vector3(), vel: new T.Vector3(),
    }));
    let cursor = 0;
    function emit(x, y, z, life) {
      const p = slots[cursor++ % capacity];
      p.age = 0;
      p.life = life;
      p.pos.set(x, y, z);
      p.vel.set(0, 0, 0);
      p.seed = rand();
      return p;
    }
    function advance(dt, paint) {
      mesh.count = 0;
      for (const p of slots) {
        if (p.age >= p.life || (p.age += dt) >= p.life) continue;
        p.pos.addScaledVector(p.vel, dt);
        dummy.position.copy(p.pos);
        dummy.rotation.set(0, 0, 0);
        paint(p, p.age / p.life, mesh.count);
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count++, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    return { mesh, emit, advance };
  }
  const mist = pool(120, new T.PlaneGeometry(), shader(`
    varying vec2 v;
    varying vec3 data;
    varying float altitude;
    ${noise}
    void main(){
      float f=data.x;
      float angle=data.y*6.28+f*1.7;
      vec2 q=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*v;
      float n=fbm(q*2.8+data.y*17.+f*.6);
      float a=1.-smoothstep(.06,.91,length(v)+.83*(n-.45));
      vec3 base=mix(vec3(.69,.39,.38),vec3(.18,.75,.79),data.z);
      vec3 top=mix(vec3(1.45,.87,.39),vec3(.93,1.2,1.3),data.z);
      gl_FragColor=vec4(mix(base,top,smoothstep(-.52,.4,v.y+.35-n)),a*.66*(1.-f)*smoothstep(-.04,.42,altitude));
      ${output}
    }`, `
    varying vec2 v;
    varying vec3 data;
    varying float altitude;
    void main(){
      v=uv*2.-1.;
      data=instanceColor;
      vec4 p=modelViewMatrix*instanceMatrix[3];
      p.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
      altitude=instanceMatrix[2].z+position.y*instanceMatrix[1].y*viewMatrix[1].y;
      gl_Position=projectionMatrix*p;
    }`));
  const grains = pool(180, new T.OctahedronGeometry(1), new T.MeshBasicMaterial());
  const rings = pool(24, new T.PlaneGeometry(2, 2), shader(`
    varying vec2 v;
    varying float age;
    void main(){
      float d=length(v);
      float r=d+.007*sin(v.x*32.+age*9.)*cos(v.y*35.);
      float phase=(r-.88)*36.+age*2.2;
      float crest=pow(.5+.5*cos(phase),3.);
      float envelope=smoothstep(.37,.7,r)*(1.-smoothstep(.89,.99,r));
      float shine=.5+.5*sin(phase+.64*v.x);
      float alpha=envelope*crest*(1.-age)*(1.-age)*.86/(1.+8.*fwidth(d));
      gl_FragColor=vec4(mix(vec3(.11,.72,.78),vec3(1.32,1.24,.94),shine),alpha);
      ${output}
    }`, `
    varying vec2 v;
    varying float age;
    void main(){
      v=uv*2.-1.;
      age=instanceColor.r;
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`));
  // Transparent instance bounds can sort behind the lagoon at low camera angles.
  rings.mesh.renderOrder = 2;
  const waterMist = pool(60, mist.mesh.geometry, mist.mesh.material);
  waterMist.mesh.renderOrder = 3;
  const drops = pool(168, new T.SphereGeometry(1, 8, 6),
    new T.MeshBasicMaterial({ transparent: true, opacity: .83, depthWrite: false }));
  drops.mesh.renderOrder = 4;
  function plume(x, y, z, strength, wet, count, normal) {
    for (let i = 0; i < count; i++) {
      const p = (wet ? waterMist : mist).emit(x, y, z, (wet ? .65 : 1.35) + rand() * .55);
      p.baseY = y;
      p.wet = wet;
      p.size = (1.3 + rand()) * strength * (wet ? .57 : 1);
      p.vel.set((rand() - .28) * 3, .5 + rand() * (wet ? 1.55 : 1.6), rand() * 3 - 1.5);
      if (normal) p.vel.addScaledVector(normal, 1.4);
    }
  }
  function spray(x, y, z, strength, kind, count, normal) {
    const wet = kind === 'water', wood = kind.startsWith('wood'), clay = kind === 'urn';
    for (let i = 0; i < count; i++) {
      const p = (wet ? drops : grains).emit(x, y, z, wet ? 1.2 : .4 + rand() * .5);
      const a = rand() * tau, speed = (1 + rand() * 4) * Math.sqrt(strength);
      p.vel.set(Math.sin(a) * speed, (1 + rand() * (wet ? 5.4 : 5)) * Math.sqrt(strength), Math.cos(a) * speed);
      if (normal) p.vel.addScaledVector(normal, 3);
      p.wet = wet;
      p.leaf = wood && i % 3 === 0;
      p.width = (wet ? .032 : clay || p.leaf ? .072 : .023) * (.6 + rand());
      p.tint = wet ? (i % 2 ? 0x86fffa : 0xf8ffff) : wood ? (p.leaf ? 0xb9c75b : 0xbe753e)
        : clay ? 0xd16434 : i % 3 ? 0xffc55a : 0xfffbdc;
    }
  }
  function spawnSandDust(x, y, z, strength = 1) {
    const k = power(strength);
    plume(x, y, z, k, false, 3);
    spray(x, y, z, k, 'sand', 6);
  }
  function spawnWaterSplash(x, z, strength = 1) {
    const k = power(strength);
    rings.emit(x, WATER + .042, z, 2.2).radius = 3.8 * Math.sqrt(k);
    plume(x, WATER, z, k, true, 5);
    spray(x, WATER, z, k, 'water', Math.ceil(34 * k));
  }
  function spawnImpact(point, normal, surfaceType = 'rock', strength = 1) {
    const { x, y, z } = point, k = power(strength);
    if (!surfaceType.startsWith('wood')) plume(x, y, z, k, false, 5, normal);
    spray(x, y, z, k, surfaceType, 22, normal);
  }
  let airborne = false, lastTrail = -1;
  function update(dt, elapsed, state) {
    if (state?.position) {
      const { position: p, speed, isGrounded, overWater, onBridge, roll = 0 } = state;
      if (isGrounded && !overWater && !onBridge) {
        const y = state.surfaceY ?? p.y - .78;
        if (airborne) spawnSandDust(p.x, y, p.z, 1.7);
        if (speed > 4 && elapsed - lastTrail > .045) {
          lastTrail = elapsed;
          spawnSandDust(p.x, y + .12, p.z, Math.min(1.4, speed / 25 + Math.abs(roll)));
        }
      }
      airborne = isGrounded === false;
    }
    const paintMist = (p, f, i) => {
      const size = (.46 + f * 2.6) * p.size;
      dummy.scale.set(size * 1.3, size, p.pos.y - p.baseY);
      (p.wet ? waterMist : mist).mesh.setColorAt(i, color.setRGB(f, p.seed, +p.wet));
    };
    mist.advance(dt, paintMist);
    waterMist.advance(dt, paintMist);
    const paintSpray = (p, f, i) => {
      p.vel.y -= dt * (p.wet ? 10.6 : p.leaf ? 7 : 17);
      if (p.wet && p.pos.y < WATER) p.age = p.life;
      const w = p.width * (1 - f * f);
      dummy.scale.set(w, w * .8, w * (p.wet ? 1.2 + .28*Math.abs(p.vel.y) : p.leaf ? 2 : 3.6));
      dummy.rotation.set(-Math.atan2(p.vel.y, Math.hypot(p.vel.x, p.vel.z)),
        Math.atan2(p.vel.x, p.vel.z), p.age * 9, 'YXZ');
      (p.wet ? drops : grains).mesh.setColorAt(i, color.setHex(p.tint).multiplyScalar(p.wet ? 1.22 + .58*Math.sin(21*p.age+p.seed*19) : 1));
    };
    grains.advance(dt, paintSpray);
    drops.advance(dt, paintSpray);
    rings.advance(dt, (p, f, i) => {
      dummy.rotation.x = -Math.PI / 2;
      dummy.scale.setScalar(.24 + p.radius * (1 - (1-f)**1.65));
      rings.mesh.setColorAt(i, color.setRGB(f, 0, 0));
    });
  }
  return { group, spawnSandDust, spawnWaterSplash, spawnImpact, update, dispose };
}

export function createFlappingBirdFlock(scene, shared, excludeFromOutlines, count = 28) {
  const { group, add, dispose } = layer(scene, excludeFromOutlines);
  const vertices = [], indices = [];
  // Join elliptical body sections and tapered airfoils with eight-sided lofts.
  function loft(sections, wing) {
    const start = vertices.length / 3;
    sections.forEach(([x, y, z, width, depth], k) => {
      for (let j = 0; j < 8; j++) {
        const h = Math.sin(j * tau / 8) * depth, w = Math.cos(j * tau / 8) * width;
        vertices.push(x + (wing ? 0 : w), y + h, z + (wing ? w : 0));
        if (!k) continue;
        const a = start + (k - 1) * 8 + j, b = a + (j === 7 ? -7 : 1);
        indices.push(a, b, b + 8, a, b + 8, a + 8);
      }
    });
  }
  loft([[0,.05,-.94,0,0],[0,.1,-.63,.09,.1],[0,.04,-.41,.11,.12],
    [0,0,-.14,.16,.16],[0,0,.45,.06,.06],[0,.08,.82,.23,.012]], false);
  for (const side of [-1, 1]) {
    loft([[.07,0,0,.32,.07],[.5,.18,-.05,.31,.06],[.98,.25,-.15,.23,.04],
      [1.32,.2,.01,.18,.035],[1.75,.05,.32,.09,.018],[2,.04,.62,0,0]]
      .map(([x,...rest]) => [side * x,...rest]), true);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.setAttribute('aPhase', new T.InstancedBufferAttribute(
    Float32Array.from({ length: count }, (_, i) => i * 2.4), 1));
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { uTime: time, sun: shared.uSunDir, light: shared.uCloudLight },
    vertexShader: `
      uniform float uTime;
      attribute float aPhase;
      varying float span, shade;
      uniform vec3 sun;
      void main(){
        vec3 p=position;
        span=abs(p.x);
        float freq=5.6+.7*sin(aPhase);
        float phase=uTime*freq+aPhase;
        float flap=smoothstep(-.3,.6,sin(uTime*1.14+aPhase));
        float bend=max(span-.18,0.)*sin(phase)+.64*max(span-.98,0.)*sin(phase-1.2);
        p.y+=flap*bend*.54;
        p.x*=1.-flap*.09*abs(bend);
        shade=abs(dot(mat3(instanceMatrix)*normal,normalize(sun)));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying float span, shade;
      uniform vec3 light;
      void main(){
        vec3 col=mix(light*vec3(.96,.73,.51),vec3(.12,.06,.12),smoothstep(1.1,1.52,span));
        gl_FragColor=vec4(col*(.52+.54*shade),1.);
        ${output}
      }`,
  });
  const flock = add(new T.InstancedMesh(geo, mat, count));
  flock.frustumCulled = false;
  const bird = new T.Object3D(), center = new T.Vector3();
  let tracking = false;
  function update(dt, elapsed, playerPos) {
    time.value = elapsed;
    if (playerPos) {
      if (!tracking || center.distanceToSquared(playerPos) > 160 * 160) center.copy(playerPos);
      else center.lerp(playerPos, 1 - Math.exp(-dt * .65));
      tracking = true;
    }
    for (let i = 0; i < count; i++) {
      const a = elapsed * .096 + Math.floor(i / 7) * 1.57 + (i % 7 - 3) * .104;
      const r = 67 + 12 * Math.sin(i * 2.7);
      bird.position.set(center.x + Math.sin(a) * r,
        18 + 6 * Math.sin(i * 3.7 + elapsed * .46) + i * .58,
        center.z - Math.cos(a) * r);
      bird.rotation.set(.06 * Math.sin(a), -Math.PI / 2 - a, .18 * Math.sin(elapsed + i), 'YXZ');
      bird.updateMatrix();
      flock.setMatrixAt(i, bird.matrix);
    }
    flock.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);
  return { group, update, dispose };
}

export function createRadiantStarlightMoteGeo() {
  const coreGeo = new T.LatheGeometry([[0,-.78],[.37,-.06],[.36,.14],[.21,.46],[0,.65]]
    .map(([x,y]) => new T.Vector2(x,y)), 7).toNonIndexed();
  coreGeo.computeVertexNormals();
  return { coreGeo, ringGeo: new T.TorusGeometry(.89, .026, 6, 56), flareGeo: new T.PlaneGeometry(3.5, 3.5) };
}

export function createRadiantMoteMesh(mats, shared, excludeFromOutlines) {
  const { group, add, dispose } = layer(null, excludeFromOutlines, mats?.brass);
  const { coreGeo, ringGeo, flareGeo } = createRadiantStarlightMoteGeo();
  const crystal = add(new T.Mesh(coreGeo, new T.ShaderMaterial({
    vertexShader: `
      varying vec3 n;
      void main(){
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 n;
      void main(){
        float f=dot(normalize(n),normalize(vec3(-.7,.65,.4)))*.5+.5;
        gl_FragColor=vec4(mix(vec3(1.,.28,.025),vec3(2.,1.86,.9),f*f),1.);
        ${output}
      }`,
  })), false);
  const brass = mats?.brass ?? new T.MeshBasicMaterial({ color: 0xde9326 });
  const halo = add(new T.Mesh(ringGeo, brass), false);
  const inner = add(new T.Mesh(ringGeo, brass), false);
  inner.scale.setScalar(.81);
  const time = { value: 0 };
  const glint = shader(`
    varying vec2 v;
    uniform float t;
    void main(){
      float d=length(v);
      float rays=exp(-65.*min(abs(v.x),abs(v.y)))*pow(max(0.,1.-d),2.);
      float a=(.64*rays+.48*exp(-5.*d))*(.84+.16*sin(t*4.));
      gl_FragColor=vec4(1.,.87,.46,a);
      ${output}
    }`, `
    varying vec2 v;
    void main(){
      v=uv*2.-1.;
      vec4 p=modelViewMatrix[3];
      p.xy+=position.xy*length(modelMatrix[0].xyz);
      gl_Position=projectionMatrix*p;
    }`, { t: time });
  glint.blending = T.AdditiveBlending;
  add(new T.Mesh(flareGeo, glint));
  function update(dt, elapsed) {
    time.value = elapsed;
    crystal.rotation.y = elapsed * 1.7;
    halo.rotation.set(.48, elapsed * .85, .2);
    inner.rotation.set(-.64, -elapsed * 1.14, .5);
  }
  update(0, 0);
  return { group, crystal, halo, inner, update, dispose };
}

export const buildRadiantMote = createRadiantMoteMesh;
