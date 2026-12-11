// Cabin light fields: the night cabin's many small lights, computed analytically per pixel instead of as scene lights.
// Every cabin surface, passenger and character in the cabin is lit by the same fields:
//   the LED coves along the side bins and over the economy aisles (washing the ceiling), the main ceiling lights,
//   the galley work lights, a reading light over some seats (a cone from the passenger service unit), the floor path
//   lights, moonlight through the windows on the moon's side, the crew rest's bunk lights, and a height-based ambient
//   occlusion that darkens the floor, the seat bases and the bin undersides.
// The fields are lines along the cabin (only x and y matter), so each costs a handful of operations whatever the length.
// Positions are in the Airliner Frame (the cabin group's frame); the uniforms are shared by every patched material.
import * as THREE from 'three';

const U = {
  uCabInv: { value: new THREE.Matrix4() },
  uCabOn: { value: 0 },
  uAO: { value: 1 },
  uCove: { value: new THREE.Color(0, 0, 0) },
  uCentre: { value: new THREE.Color(0, 0, 0) },
  uMain: { value: new THREE.Color(0, 0, 0) },
  uGalley: { value: new THREE.Color(0, 0, 0) },
  uRead: { value: new THREE.Color(0, 0, 0) },
  uPath: { value: new THREE.Color(0, 0, 0) },
  uMoon: { value: new THREE.Color(0, 0, 0) },
  uMoonSide: { value: 1 },
  uCrew: { value: new THREE.Color(0, 0, 0) },
  uEmerg: { value: new THREE.Color(0, 0, 0) },
  uTime: { value: 0 },
  uReadTex: { value: null }
};

const VERT_HEAD = /* glsl */`
uniform mat4 uCabInv;
varying vec3 vCabP;
varying vec3 vCabN;
`;
const VERT_BODY = /* glsl */`
#ifdef USE_INSTANCING
  vec4 cabW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vec3 cabWN = mat3(modelMatrix) * (mat3(instanceMatrix) * objectNormal);
#else
  vec4 cabW = modelMatrix * vec4(transformed, 1.0);
  vec3 cabWN = mat3(modelMatrix) * objectNormal;
#endif
  vCabP = (uCabInv * cabW).xyz;
  vCabN = mat3(uCabInv) * cabWN;
`;

const FRAG_HEAD = /* glsl */`
uniform float uCabOn, uAO, uMoonSide, uTime;
uniform vec3 uCove, uCentre, uMain, uGalley, uRead, uPath, uMoon, uCrew, uEmerg;
uniform sampler2D uReadTex;
varying vec3 vCabP;
varying vec3 vCabN;

// an infinite line light along z at lp (x, y): Lambert term, an emission lobe (emit: its main direction, spill: the
// fraction sent the other way) and a soft inverse-square fall-off of radius rad
float cabLine(vec3 p, vec3 n, vec2 lp, vec2 emit, float rad, float spill) {
  vec2 d = lp - p.xy;
  float dist = length(d) + 1e-3;
  vec2 L = d / dist;
  float ndl = max(dot(n.xy, L), 0.0);
  float e = mix(spill, 1.0, max(dot(-L, emit), 0.0));
  return ndl * e / (1.0 + dist * dist / (rad * rad));
}
float cabZone(float z, float a, float b) { return smoothstep(a - 0.25, a + 0.25, z) * (1.0 - smoothstep(b - 0.25, b + 0.25, z)); }
// a reading light at lp aimed at a seat's lap (aim), on if the seat map says so
float cabSpot(vec3 p, vec3 n, vec3 lp, vec3 aim) {
  vec3 d = lp - p;
  float d2 = dot(d, d);
  vec3 L = d * inversesqrt(d2);
  float ndl = max(dot(n, L), 0.0);
  float c = dot(-L, normalize(aim - lp));
  return ndl * smoothstep(0.87, 0.975, c) / (0.06 + d2);
}
float cabSeatOn(float col, float row) { return texelFetch(uReadTex, ivec2(int(col), int(row)), 0).r; }

vec3 cabinField(vec3 p, vec3 n, out float ao) {
  float z = p.z;
  // the crew rest over the aft galley: warm bunk lights along its ceiling, a red night light by the stair
  if (p.y > 1.7 && z > 12.1 && z < 17.3) {
    ao = mix(0.55, 1.0, smoothstep(1.75, 2.35, p.y));
    // the strip hangs a little below the crown and throws its light down; a soft bounce lifts the quilted lining
    vec3 c = uCrew * (cabLine(p, n, vec2(0.0, 2.64), vec2(0.0, -1.0), 1.0, 0.3) + 0.35 * cabLine(p, n, vec2(-1.1, 2.4), vec2(0.7, -0.7), 0.8, 0.3)
      + 0.2 * (0.75 + 0.25 * n.y));
    c += uEmerg * 0.6 * cabLine(p, n, vec2(0.9, 1.8), vec2(0.0, 1.0), 0.5, 0.4);
    return c;
  }
  float cabin = cabZone(z, -24.5, -14.9) + cabZone(z, -12.5, -2.8) + cabZone(z, -0.4, 12.6);
  float econ = cabZone(z, -12.5, -2.8) + cabZone(z, -0.4, 12.6);
  float galley = cabZone(z, -27.5, -24.5) + cabZone(z, -14.9, -12.5) + cabZone(z, -2.8, -0.4) + cabZone(z, 12.6, 16.6);
  vec3 acc = vec3(0.0);
  // LED coves: up and inboard on to the ceiling, a little spill down the bin faces
  acc += uCove * cabin * (cabLine(p, n, vec2(-2.05, 1.62), vec2(0.41, 0.91), 1.1, 0.22) + cabLine(p, n, vec2(2.05, 1.62), vec2(-0.41, 0.91), 1.1, 0.22));
  acc += uCentre * econ * (cabLine(p, n, vec2(-0.79, 1.64), vec2(-0.51, 0.86), 0.8, 0.22) + cabLine(p, n, vec2(0.79, 1.64), vec2(0.51, 0.86), 0.8, 0.22));
  // main ceiling lights (the Alarm) and the galleys' work lights
  acc += uMain * (cabin + galley) * (cabLine(p, n, vec2(-0.9, 1.6), vec2(0.0, -1.0), 2.4, 0.35) + cabLine(p, n, vec2(0.9, 1.6), vec2(0.0, -1.0), 2.4, 0.35));
  acc += uGalley * galley * (cabLine(p, n, vec2(-1.0, 1.63), vec2(0.0, -1.0), 1.3, 0.2) + cabLine(p, n, vec2(1.0, 1.63), vec2(0.0, -1.0), 1.3, 0.2));
  // floor path lights along the aisles
  float ax = z < -14.9 ? 1.3 : 0.99;
  acc += uPath * (cabin + 0.4 * galley) * (cabLine(p, n, vec2(-ax, -0.69), vec2(0.0, 1.0), 0.22, 0.6) + cabLine(p, n, vec2(ax, -0.69), vec2(0.0, 1.0), 0.22, 0.6));
  // moonlight through the windows: a bright band on the moon's side, a faint one on the other, striped by the frames
  float win = cabZone(z, -22.3, 12.9) * (0.45 + 0.55 * pow(0.5 + 0.5 * cos(6.2832 * (z + 22.0) / 0.53), 2.0));
  float moonSide = cabLine(p, n, vec2(2.5 * uMoonSide, 0.42), vec2(-0.8 * uMoonSide, -0.6), 1.5, 0.15);
  float skySide = cabLine(p, n, vec2(-2.5 * uMoonSide, 0.42), vec2(0.8 * uMoonSide, -0.6), 1.0, 0.15);
  acc += uMoon * win * (moonSide + 0.25 * skySide);
  // dive: red emergency lights by the exits, pulsing
  acc += uEmerg * (cabin + galley) * (0.75 + 0.25 * sin(uTime * 6.0)) * (cabLine(p, n, vec2(-1.6, 1.55), vec2(0.5, -0.86), 1.4, 0.3) + cabLine(p, n, vec2(1.6, 1.55), vec2(-0.5, -0.86), 1.4, 0.3));
  // reading lights: the nearest light row on either side of this point, over the nearest seat column
  if (cabin > 0.01 && dot(uRead, vec3(1.0)) > 0.0) {
    bool biz = z < -14.9;
    float pitch = biz ? 1.6 : 0.81;
    float z0 = biz ? -24.0 : (z < -2.8 ? -12.2 : -0.1);
    float r0 = biz ? 1.0 : (z < -2.8 ? 7.0 : 30.0);
    float rows = biz ? 6.0 : (z < -2.8 ? 12.0 : 16.0);
    float ax2 = abs(p.x), sx = p.x < 0.0 ? -1.0 : 1.0;
    // the seat column nearest this point, its lap (cx) and its lamp (lx, ly): under the side bins or the centre bins
    float col, cx, lx, ly;
    if (biz) { bool out_ = ax2 > 1.3; cx = sx * (out_ ? 2.08 : 0.52); col = sx < 0.0 ? (out_ ? 0.0 : 3.0) : (out_ ? 8.0 : 5.0); lx = out_ ? sx * 2.14 : cx; ly = out_ ? 1.04 : 1.64; }
    else if (ax2 > 0.99) { float j = clamp(floor((ax2 - 1.5) / 0.48 + 0.5), 0.0, 2.0); cx = sx * (1.5 + 0.48 * j); col = sx < 0.0 ? 2.0 - j : 6.0 + j; lx = sx * 2.14; ly = 1.04; }
    else { float m = clamp(floor(p.x / 0.48 + 0.5), -1.0, 1.0); cx = 0.48 * m; col = 4.0 + m; lx = cx; ly = 1.19; }
    float fk = (z - z0 - 0.38) / pitch;
    float k = floor(fk + 0.5);
    float k2 = k + (fk - k > 0.0 ? 1.0 : -1.0);
    float rd = 0.0;
    float za = z0 + k * pitch, zb = z0 + k2 * pitch;
    if (k >= 0.0 && k < rows) rd += cabSeatOn(col, r0 + k) * cabSpot(p, n, vec3(lx, ly, za + 0.38), vec3(cx, -0.1, za + 0.2));
    if (k2 >= 0.0 && k2 < rows) rd += cabSeatOn(col, r0 + k2) * cabSpot(p, n, vec3(lx, ly, zb + 0.38), vec3(cx, -0.1, zb + 0.2));
    acc += uRead * rd * cabin;
  }
  // ambient occlusion: darker towards the floor and under the bins
  ao = mix(0.42, 1.0, smoothstep(-0.7, 0.35, p.y));
  ao *= 1.0 - 0.35 * smoothstep(1.6, 2.2, abs(p.x)) * smoothstep(0.55, 0.95, p.y) * (1.0 - smoothstep(0.98, 1.06, p.y));
  return acc;
}
`;
const FRAG_BODY = /* glsl */`
if (uCabOn > 0.5 && vCabP.y < 2.8 && abs(vCabP.x) < 2.95) {
  float cabAO;
  vec3 cabN = normalize(vCabN) * faceDirection;
  vec3 cabF = cabinField(vCabP, cabN, cabAO);
  float aoK = mix(1.0, cabAO, uAO);
  reflectedLight.indirectDiffuse *= aoK;
  reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * cabF * mix(1.0, aoK, 0.5);
}
`;

const patched = new WeakSet();

// a small stand-in room for the cabin's reflections: dark trim, the cove strips, a few warm lamps and moonlit windows
const ENV_MODES = {
  silent: { cove: ['#6A55F0', 3], lamp: ['#FFD6A0', 4], win: ['#6F86B8', 1.2], room: '#15161E', floor: '#0A0A0E' },
  alarm: { cove: ['#F2F5FF', 5], lamp: ['#FFFFFF', 3], win: ['#6F86B8', 0.6], room: '#4A4D56', floor: '#202228' },
  dive: { cove: ['#FF2A20', 2], lamp: ['#FF3A20', 3], win: ['#6F86B8', 0.8], room: '#1A0A0A', floor: '#0A0404' },
  dark: { cove: ['#3A3270', 1], lamp: ['#FFD6A0', 2], win: ['#6F86B8', 1.4], room: '#0C0C12', floor: '#050508' }
};
const envCache = {};
function buildEnv(renderer, mode) {
  const d = ENV_MODES[mode] || ENV_MODES.silent;
  const sc = new THREE.Scene();
  const basic = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.BackSide });
  const room = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.6, 12), basic(d.room)); room.position.y = 0.45; sc.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 12), new THREE.MeshBasicMaterial({ color: d.floor })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.84; sc.add(floor);
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(d.cove[0]).multiplyScalar(d.cove[1]) });
  for (const x of [-2.0, -0.8, 0.8, 2.0]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 11), strip); m.position.set(x, 1.7, 0); sc.add(m); }
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(d.lamp[0]).multiplyScalar(d.lamp[1]) });
  for (const [x, z] of [[-2.1, -3], [1.2, 1], [2.1, 4], [-1.2, -1]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.1), lamp); m.position.set(x, 1.05, z); sc.add(m); }
  const win = new THREE.MeshBasicMaterial({ color: new THREE.Color(d.win[0]).multiplyScalar(d.win[1]) });
  for (const s of [-1, 1]) for (let z = -5.5; z < 5.6; z += 0.55) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.32), win); m.position.set(s * 2.65, 0.35, z); m.rotation.y = -s * Math.PI / 2; sc.add(m); }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.03);
  pm.dispose();
  sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt.texture;
}

export const CabinLight = {
  uniforms: U,
  /** Add the light fields to a lit material (MeshStandardMaterial and friends). */
  patch(mat) {
    if (!mat || patched.has(mat) || mat.isMeshBasicMaterial || mat.isShaderMaterial || mat.isSpriteMaterial) return mat;
    patched.add(mat);
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      if (prev) prev.call(mat, sh, r);
      for (const k in U) sh.uniforms[k] = U[k];
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_BODY);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FRAG_BODY);
    };
    const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
    mat.customProgramCacheKey = () => key() + '|cabinlight';
    mat.needsUpdate = true;
    return mat;
  },
  /** The cabin's reflection map for a lighting mode (built once per mode). */
  envFor(renderer, mode) {
    if (!renderer) return null;
    if (!envCache[mode]) envCache[mode] = buildEnv(renderer, mode);
    return envCache[mode];
  },
  /** The reading-light seat map: on[row][col] (rows 0..47, columns A..K as 0..8). */
  setReadingMap(on) {
    const W = 9, H = 48, data = new Uint8Array(W * H * 4);
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (on[r] && on[r][c]) data[(r * W + c) * 4] = 255;
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    if (U.uReadTex.value) U.uReadTex.value.dispose();
    U.uReadTex.value = t;
  }
};
