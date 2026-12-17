import * as T from 'three';
import {
  LANDMARKS,
  OASIS_WATER_LEVEL,
  getTerrainHeight,
  TERRAIN_EXTENT,
  TERRAIN_SEGMENTS,
} from './terrain.js';

// Match PlaneGeometry's diagonal, including on steep banks where the analytic
// height between grid samples can differ from the rendered surface.
export function meadowHeight(x, z) {
  const s = TERRAIN_EXTENT / TERRAIN_SEGMENTS;
  const a = Math.floor(x / s) * s,
    b = Math.floor(z / s) * s,
    u = (x - a) / s,
    v = (z - b) / s;
  const l = getTerrainHeight(a + s, b),
    r = getTerrainHeight(a, b + s);
  return u + v <= 1
    ? (1 - u - v) * getTerrainHeight(a, b) + u * l + v * r
    : (u + v - 1) * getTerrainHeight(a + s, b + s) + (1 - v) * l + (1 - u) * r;
}

function plant(flower) {
  const g = new T.BufferGeometry(),
    p = [],
    idx = [],
    part = [];
  function strip(n, cols, kind, point) {
    const base = p.length / 3;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i < cols; i++) {
        p.push(...point(j / n, i));
        part.push(kind);
        if (j && i) {
          const k = base + j * cols + i;
          idx.push(k - cols - 1, k - cols, k, k - cols - 1, k, k - 1);
        }
      }
  }
  if (!flower) {
    strip(5, 3, 0, (t, i) => {
      const w = (i - 1) * 0.0475 * (1 - t ** 1.65),
        a = t * 0.67;
      return [w * Math.cos(a), t, w * Math.sin(a) + Math.abs(w) * 0.43 + 0.105 * t * t];
    });
  } else {
    strip(7, 6, 0, (t, i) => [
      0.012 * Math.cos(i * 1.257),
      t,
      0.012 * Math.sin(i * 1.257) + 0.105 * t * t,
    ]);
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 0.4;
      strip(5, 3, 1, (t, i) => {
        const w = (i - 1) * 0.059 * Math.sin(Math.PI * t) ** 0.6,
          r = 0.154 * t;
        return [
          Math.cos(a) * r - w * Math.sin(a),
          0.99 + 0.077 * t * t + Math.abs(w) * 0.35,
          0.105 + Math.sin(a) * r + w * Math.cos(a),
        ];
      });
    }
    strip(4, 9, 2, (t, i) => [
      0.043 * Math.sin(Math.PI * t) * Math.cos((i * Math.PI) / 4),
      0.975 + 0.067 * t,
      0.105 + 0.043 * Math.sin(Math.PI * t) * Math.sin((i * Math.PI) / 4),
    ]);
  }
  g.setIndex(idx);
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('aPart', new T.Float32BufferAttribute(part, 1));
  g.computeVertexNormals();
  return g;
}

const vertexShader = `
attribute vec3 aOffset;
attribute vec4 aScaleRot,aSeedColor;
attribute float aPart;
uniform float uTime,uPulseRadius,uPulseStrength;
uniform vec2 uWindDir;
uniform vec3 uSkiffPos,uSkiffVel,uPulseOrigin;
uniform vec4 uTrampleTrail[12];
varying vec3 wp,N;
varying vec4 data;
varying vec3 detail;
float windWave(vec2 p,vec2 dir){
 vec2 q=p-dir*uTime*4.6;
 float a=dot(q,dir),b=dot(q,vec2(-dir.y,dir.x));
 return .5+.31*sin(.39*a+1.15*sin(.22*b))+.135*sin(.83*a-.38*b+uTime)+.055*sin(1.63*a+.74*b-uTime*2.);
}
void main(){
 float t=min(position.y,1.),bend=t*t,phase=aSeedColor.x;
 vec2 p=aOffset.xz,wind=normalize(uWindDir+vec2(.0001));
 float wave=windWave(p,wind);
 float flutter=.043*sin(uTime*6.+phase+3.*t);
 vec2 delta=p-uSkiffPos.xz;
 float pressure=(1.-smoothstep(.3,3.8,length(delta)))*(1.-smoothstep(1.4,4.,abs(uSkiffPos.y-aOffset.y)));
 vec2 away=delta+uSkiffVel.xz*.04;
 for(int i=0;i<12;i++){
 vec4 trail=uTrampleTrail[i];
 vec2 d=p-trail.xy;
 float force=trail.w*(1.-smoothstep(.0,2.5,trail.z))*(1.-smoothstep(.1,3.3,length(d)));
 if(force>pressure){pressure=force;away=d;}
 }
 float pulse=uPulseStrength*exp(-abs(length(p-uPulseOrigin.xz)-uPulseRadius)*.75);
 float yaw=aScaleRot.z;
 mat2 rot=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
 vec2 lean=rot*vec2(0.,aScaleRot.w)+wind*(.055+.52*wave*wave+flutter+.22*pulse);
 lean=mix(lean,away/max(.22,length(away))*.91,pressure);
 vec3 v=position;
 v.xz=rot*v.xz*aScaleRot.x+lean*bend*aScaleRot.y;
 v.y=aScaleRot.y*(position.y*(1.-.63*pressure)-bend*(.14*pressure+.19*wave*wave*(1.-pressure)));
 wp=aOffset+v;
 vec2 n=rot*normal.xz;
 N=vec3(n.x,normal.y-2.*t*dot(n,lean),n.y);
 data=vec4(t,smoothstep(.5,.97,wave),aSeedColor.z,aSeedColor.w);
 detail=vec3(aPart,aSeedColor.y,pulse);
 gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`;

const fragmentShader = `
varying vec3 wp,N,detail;
varying vec4 data;
uniform vec3 uFoliageLight,uFoliageShadow,uSandLight,uSunGlow,uFogColor,uSunDir;
uniform float uFogDensity,uCsmEnabled,uShadowEnabled,uShadowStrength;
uniform sampler2D uShadowMap,uShadowMap0,uShadowMap1,uShadowMap2;
uniform mat4 uShadowMatrix,uShadowMatrix0,uShadowMatrix1,uShadowMatrix2;
float shadowAt(mat4 m,sampler2D tex){
 vec4 q=m*vec4(wp,1.);
 vec3 s=q.xyz/q.w;
 if(any(lessThan(s,vec3(.002)))||any(greaterThan(s,vec3(.998))))return -1.;
 ivec2 pix=ivec2(s.xy*vec2(textureSize(tex,0)));
 float d=dot(texelFetch(tex,pix,0),vec4(255./256.,255./65536.,255./16777216.,1./16777216.));
 return smoothstep(.0003,.0019,s.z-d);
}
float shade(){
 if(uCsmEnabled>.5){
 float a=shadowAt(uShadowMatrix0,uShadowMap0);
 if(a<0.)a=shadowAt(uShadowMatrix1,uShadowMap1);
 if(a<0.)a=shadowAt(uShadowMatrix2,uShadowMap2);
 return max(a,0.);
 }
 if(uShadowEnabled>.5)return max(0.,shadowAt(uShadowMatrix,uShadowMap));
 return 0.;
}
void main(){
 vec3 V=normalize(cameraPosition-wp),L=normalize(uSunDir);
 float t=data.x,light=1.-.62*shade()*uShadowStrength;
 float diffuse=abs(dot(normalize(N+vec3(.0001)),L));
 vec3 leaf=mix(uFoliageShadow,uFoliageLight,.22+.48*t+.26*diffuse);
 leaf*=vec3(1.+data.z,.94+data.z*.42,.66-data.z*.44);
 vec3 earth=mix(uFoliageShadow,uSandLight,data.w)*1.46;
 vec3 c=mix(earth,leaf,smoothstep(.0,.32,t))*(.55+.45*smoothstep(.0,.66,t));
 float back=pow(max(dot(-V,L),0.),3.);
 c+=mix(uFoliageLight*vec3(1.7,1.2,.43),uSunGlow,.42)*smoothstep(.45,1.,t)*(.72*back+.78*data.y);
 if(detail.x>.5){
 vec3 petal=detail.y<.35?vec3(1.,.34,.23):detail.y<.73?vec3(1.,.91,.57):vec3(.59,.53,1.);
 c=(detail.x>1.5?vec3(1.,.54,.05):petal)*(.66+.4*diffuse)*(.42+uSunGlow*.68);
 }
 c=c*light+detail.z*uSunGlow*.45;
 float f=length(cameraPosition-wp)*uFogDensity;
 gl_FragColor=vec4(mix(c,uFogColor,1.-exp(-f*f)),1.);

}`;

export function createZeldaGrassField(scene, shared, excludeFromOutlines = [], options = {}) {
  const group = new T.Group(),
    o = LANDMARKS.oasis;
  group.name = 'EmeraldMeadow';
  let seed = options.seed ?? 84534;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const trail = Array.from({ length: 12 }, () => new T.Vector4(0, 0, 3, 0));
  const zero = new T.Vector3();
  const pos = new T.Vector3(0, -100, 0),
    vel = new T.Vector3();
  const uniforms = {
    uCsmEnabled: { value: 0 },
    ...shared,
    uWindDir: { value: new T.Vector2() },
    uSkiffPos: { value: pos },
    uSkiffVel: { value: vel },
    uTrampleTrail: { value: trail },
  };
  for (let i = 0; i < 3; i++) {
    uniforms['uShadowMap' + i] ??= { value: null };
    uniforms['uShadowMatrix' + i] ??= { value: new T.Matrix4() };
  }
  const mat = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: T.DoubleSide });
  const roots = [],
    flowers = [];
  function sow(count, approach) {
    let x, z, hue, patch, size;
    for (let i = 0, remaining = 0; i < count; ) {
      if (remaining-- <= 0) {
        const angle = rand() * 6.283,
          r = 28 + 40 * rand() ** 1.65;
        x = approach ? (i < 4750 ? 58 + 10 * rand() : 45 + 70 * rand()) : o.x + r * Math.cos(angle);
        z = approach ? (i < 4750 ? 104 + 10 * rand() : 99 + 30 * rand()) : o.z + r * Math.sin(angle);
        patch = rand();
        hue = rand() * 0.46 - 0.12;
        size = 1.1 + rand() * 3;
        remaining = 22 + Math.floor(rand() * 58);
      }
      const a = rand() * 6.283,
        d = size * Math.sqrt(rand()),
        X = x + Math.cos(a) * d,
        Z = z + Math.sin(a) * d;
      const dx = X - o.x,
        dz = Z - o.z,
        r = Math.hypot(dx, dz);
      if (r < 24 || r > 68 || (approach && (X < 45 || X > 115 || Z > 130))) continue;
      const u = (dx + 4) * Math.cos(0.28) - (dz - 19) * Math.sin(0.28),
        v = (dx + 4) * Math.sin(0.28) + (dz - 19) * Math.cos(0.28);
      if (
        (Math.abs(u) < 14 && Math.abs(v) < 2.6) ||
        (Math.abs(u) < 31 && Math.abs(v) < 1.24) ||
        (dx > -26 && dx < -10 && Math.abs(dz + 5) < 4)
      )
        continue;
      if (
        Math.abs(dx - 4 * Math.sin(0.18 * dz)) < 0.75 ||
        Math.sin(X * 0.38) + Math.cos(Z * 0.45) + Math.sin(0.67 * (X + Z)) > 2.38
      )
        continue;
      const y = meadowHeight(X, Z);
      if (Math.min(y, getTerrainHeight(X, Z)) < OASIS_WATER_LEVEL + 0.39) continue;
      const root = [
        X,
        y - 0.036,
        Z,
        0.76 + rand() * 0.63,
        0.42 + 0.63 * (0.6 * rand() + 0.4 * patch),
        rand() * 6.283,
        rand() * 0.28,
        rand() * 6.283,
        patch,
        hue + 0.1 * rand(),
        0.26 + 0.47 * T.MathUtils.smoothstep(r, 35, 50),
      ];
      roots.push(root);
      if (patch > 0.64 || patch < 0.17) flowers.push(root);
      i++;
    }
  }
  sow(32000, false);
  sow(10000, true);
  function add(n, flower) {
    const g = plant(flower),
      mesh = new T.InstancedMesh(g, mat, n);
    mesh.name = flower ? 'MeadowBlossoms' : 'MeadowBlades';
    const arr = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      const row = flower ? flowers[Math.floor(rand() * flowers.length)] : roots[i];
      arr.set(row, i * 11);
      if (flower) {
        arr[i * 11 + 4] = 0.78 + rand() * 0.39;
        arr[i * 11 + 5] += 1.2;
      }
    }
    const buf = new T.InstancedInterleavedBuffer(arr, 11);
    for (const [key, len, off] of [
      ['aOffset', 3, 0],
      ['aScaleRot', 4, 3],
      ['aSeedColor', 4, 7],
    ])
      g.setAttribute(key, new T.InterleavedBufferAttribute(buf, len, off));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    excludeFromOutlines.push(mesh);
  }
  add(42000, false);
  add(1400, true);
  scene.add(group);
  let clock = 0,
    cursor = 0;
  function update(dt, elapsed, state) {
    const dir = shared.uWindDir?.value;
    uniforms.uWindDir.value.set(dir?.x ?? 0.88, dir?.z ?? dir?.y ?? 0.46);
    pos.copy(state?.position ?? shared.uPlayerPos.value);
    vel.copy(state?.velocity ?? shared.uPlayerVel?.value ?? zero);
    for (const t of trail) t.z += dt;
    clock += dt;
    if (clock >= 0.21) {
      const strength = 1 - T.MathUtils.smoothstep(Math.abs(pos.y - meadowHeight(pos.x, pos.z)), 1.4, 4);
      trail[cursor].set(pos.x, pos.z, 0, strength);
      cursor = (cursor + 1) % 12;
      clock %= 0.21;
    }
  }
  update(0, 0);
  return {
    group,
    update,
    stats: { bladeCount: 42000, flowerCount: 1400, drawCalls: 2 },
    dispose() {
      scene.remove(group);
      for (const m of group.children) {
        const i = excludeFromOutlines.indexOf(m);
        if (i >= 0) excludeFromOutlines.splice(i, 1);
        m.geometry.dispose();
        m.dispose();
      }
      mat.dispose();
    },
  };
}
