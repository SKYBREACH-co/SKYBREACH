// Pooled CPU particles drawn as Points (one draw call per layer) and instanced surface decals (one draw call per
// atlas). Everything lives in the Airliner Frame (parented to the cabin interior group), moves with the global
// timeScale (blood hangs in the air during slow motion) and stays inside fixed caps: the oldest item is recycled.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';

const _c = new THREE.Color(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _p = new THREE.Vector3();

const POINT_VS = `
  attribute float size; attribute float alpha; attribute vec3 tint;
  uniform float scale;
  varying float vAlpha; varying vec3 vTint;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(size * scale / max(0.05, -mv.z), 1.0, 96.0);
    vAlpha = alpha; vTint = tint;
  }`;
const POINT_FS = `
  uniform float light; uniform float soft;
  varying float vAlpha; varying vec3 vTint;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    float a = (1.0 - smoothstep(1.0 - soft, 1.0, r)) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vTint * light, a);
  }`;

/**
 * One particle layer. kind: 'blood' (normal blending, lit by the cabin), 'glow' (additive, self-lit: sparks, muzzle
 * flecks, lance), 'smoke' (normal, soft, grows). Particles that reach the floor die (blood can leave a drop decal).
 */
export class ParticleLayer {
  constructor(parent, max, kind) {
    this.max = max; this.kind = kind;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max); this.size1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3); this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.flags = new Uint8Array(max);       // 1 = leaves a floor drop
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aTint = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos); geo.setAttribute('size', this.aSize);
    geo.setAttribute('alpha', this.aAlpha); geo.setAttribute('tint', this.aTint);
    geo.setDrawRange(0, 0);
    this.uniforms = { scale: { value: 600 }, light: { value: 1 }, soft: { value: kind === 'smoke' ? 0.9 : kind === 'glow' ? 0.6 : 0.35 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: POINT_VS, fragmentShader: POINT_FS, transparent: true, depthWrite: false,
      blending: kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = kind === 'glow' ? 7 : 4;
    parent.add(this.points);
    this.onFloor = null;                    // (x, y, z) => void, for blood drops
  }

  /** Emit one particle. c0/c1: start/end colours (THREE.Color or hex); sizes in metres. */
  emit(x, y, z, vx, vy, vz, life, size0, size1, c0, c1, alpha = 1, grav = 9.81, drag = 0.4, flag = 0) {
    let i;
    if (this.count < this.max) i = this.count++;
    else { i = this.cursor; this.cursor = (this.cursor + 1) % this.max; }
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.size0[i] = size0; this.size1[i] = size1;
    _c.set(c0); this.c0[i3] = _c.r; this.c0[i3 + 1] = _c.g; this.c0[i3 + 2] = _c.b;
    _c.set(c1 ?? c0); this.c1[i3] = _c.r; this.c1[i3 + 1] = _c.g; this.c1[i3 + 2] = _c.b;
    this.a0[i] = alpha; this.grav[i] = grav; this.drag[i] = drag; this.flags[i] = flag;
  }

  /** floorY: a height, or (x, y, z) => the floor under that point (a building with several floors). */
  update(dt, floorY) {
    const floorFn = typeof floorY === 'function' ? floorY : null;
    let n = this.count;
    const P = this.pos, V = this.vel;
    for (let i = 0; i < n; i++) {
      this.life[i] -= dt;
      const i3 = i * 3;
      let dead = this.life[i] <= 0;
      if (!dead) {
        const k = Math.max(0, 1 - this.drag[i] * dt);
        V[i3] *= k; V[i3 + 1] = V[i3 + 1] * k - this.grav[i] * dt; V[i3 + 2] *= k;
        P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
        const fy = floorFn ? floorFn(P[i3], P[i3 + 1], P[i3 + 2]) : floorY;
        if (fy !== undefined && P[i3 + 1] < fy && this.grav[i] > 0) {
          if (this.kind === 'glow') { P[i3 + 1] = fy; V[i3 + 1] *= -0.3; V[i3] *= 0.5; V[i3 + 2] *= 0.5; }
          else { if (this.flags[i] && this.onFloor) this.onFloor(P[i3], fy, P[i3 + 2]); dead = true; }
        }
      }
      if (dead) {
        // swap with the last live particle
        n--;
        if (i !== n) this._copy(n, i);
        i--;
      }
    }
    this.count = n;
    if (this.cursor >= n) this.cursor = 0;
    // write GPU attributes
    const ap = this.aPos.array, as = this.aSize.array, aa = this.aAlpha.array, at = this.aTint.array;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3, k = 1 - this.life[i] / this.maxLife[i];
      ap[i3] = P[i3]; ap[i3 + 1] = P[i3 + 1]; ap[i3 + 2] = P[i3 + 2];
      as[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * k;
      aa[i] = this.a0[i] * (this.kind === 'smoke' ? Math.sin(Math.PI * Math.min(1, k * 1.3 + 0.05)) : (1 - k * k));
      at[i3] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * k;
      at[i3 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * k;
      at[i3 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * k;
    }
    this.points.geometry.setDrawRange(0, n);
    if (n > 0) { this.aPos.needsUpdate = true; this.aSize.needsUpdate = true; this.aAlpha.needsUpdate = true; this.aTint.needsUpdate = true; }
  }
  _copy(from, to) {
    const f3 = from * 3, t3 = to * 3;
    for (let k = 0; k < 3; k++) { this.pos[t3 + k] = this.pos[f3 + k]; this.vel[t3 + k] = this.vel[f3 + k]; this.c0[t3 + k] = this.c0[f3 + k]; this.c1[t3 + k] = this.c1[f3 + k]; }
    this.life[to] = this.life[from]; this.maxLife[to] = this.maxLife[from]; this.size0[to] = this.size0[from]; this.size1[to] = this.size1[from];
    this.a0[to] = this.a0[from]; this.grav[to] = this.grav[from]; this.drag[to] = this.drag[from]; this.flags[to] = this.flags[from];
  }
  clear() { this.count = 0; this.cursor = 0; this.points.geometry.setDrawRange(0, 0); }
  /** Pixel scale for point sizes: viewport height / (2 tan(fov / 2)). */
  setScale(s) { this.uniforms.scale.value = s; }
  setLight(v) { this.uniforms.light.value = v; }
}

/**
 * Instanced decals from a texture atlas (cols x rows cells). Each decal: a quad on a surface (point + normal), random
 * spin, size, colour and an alpha that fades the oldest out when the cap is reached. cap may change at run time.
 */
export class DecalSet {
  constructor(parent, atlas, cols, rows, capacity, opts = {}) {
    this.capacity = capacity; this.cap = capacity;
    this.cols = cols; this.rows = rows;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aCell = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCell', this.aCell); geo.setAttribute('aAlpha', this.aAlpha);
    const mat = new THREE.MeshStandardMaterial({
      map: atlas, transparent: true, depthWrite: false, roughness: opts.roughness ?? 0.35, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, alphaTest: 0.02
    });
    const cw = 1 / cols, ch = 1 / rows;
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 aCell;\nattribute float aAlpha;\nvarying float vDecalAlpha;\n' + sh.vertexShader.replace('#include <uv_vertex>',
        `#include <uv_vertex>\n  vMapUv = vMapUv * vec2(${cw.toFixed(6)}, ${ch.toFixed(6)}) + aCell;\n  vDecalAlpha = aAlpha;`);
      sh.fragmentShader = 'varying float vDecalAlpha;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.a *= vDecalAlpha;');
    };
    mat.customProgramCacheKey = () => 'decal' + cols + 'x' + rows;
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
    for (let i = 0; i < capacity; i++) this.mesh.setColorAt(i, _c.set(1, 1, 1));
    parent.add(this.mesh);
    // bookkeeping: slots in birth order
    this.slots = [];            // { i, alpha, target, fade, age, colour }
    this.free = [];
    for (let i = capacity - 1; i >= 0; i--) this.free.push(i);
    this.order = [];
    this.dirty = false;
  }

  /** Place a decal. cell: atlas index; size in metres; colour: hex or Color; spin in radians (random if undefined). */
  add(point, normal, size, cell, colour, alpha = 1, spin) {
    if (this.cap <= 0) return -1;
    // over the cap: the oldest live decal starts fading
    const live = this.order.filter((s) => !s.fade).length;
    if (live >= this.cap) { const old = this.order.find((s) => !s.fade); if (old) old.fade = true; }
    if (!this.free.length) {
      const old = this.order.shift();
      this._kill(old, false);
    }
    const i = this.free.pop();
    const s = { i, alpha, base: alpha, fade: false, age: 0 };
    this.order.push(s);
    // orientation: the quad's +Z along the normal, spun about it
    _q.setFromUnitVectors(_z, normal);
    _q2.setFromAxisAngle(_z, spin ?? Math.random() * Math.PI * 2);
    _q.multiply(_q2);
    _p.copy(point).addScaledVector(normal, 0.004);
    _m.compose(_p, _q, _s.set(size, size, 1));
    this.mesh.setMatrixAt(i, _m);
    this.mesh.setColorAt(i, _c.set(colour));
    const cx = cell % this.cols, cy = Math.floor(cell / this.cols);
    this.aCell.setXY(i, cx / this.cols, 1 - (cy + 1) / this.rows);
    this.aAlpha.setX(i, alpha);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.dirty = true;
    return i;
  }
  _kill(s, fromOrder = true) {
    this.aAlpha.setX(s.i, 0);
    _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(s.i, _m);
    this.free.push(s.i);
    if (fromOrder) { const k = this.order.indexOf(s); if (k >= 0) this.order.splice(k, 1); }
    this.dirty = true;
  }
  setCap(n) {
    this.cap = Math.min(n, this.capacity);
    let live = this.order.filter((s) => !s.fade).length;
    for (const s of this.order) { if (live <= this.cap) break; if (!s.fade) { s.fade = true; live--; } }
  }
  /** Recolour a decal (blood pools and fresh splats darken as they dry). */
  setColour(i, colour) { this.mesh.setColorAt(i, _c.set(colour)); this.mesh.instanceColor.needsUpdate = true; }
  update(dt) {
    for (let k = this.order.length - 1; k >= 0; k--) {
      const s = this.order[k];
      if (!s.fade) continue;
      s.alpha -= dt;
      if (s.alpha <= 0) { this._kill(s); continue; }
      this.aAlpha.setX(s.i, Math.min(s.base, s.alpha));
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.aAlpha.needsUpdate = true; this.aCell.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
  get live() { return this.order.filter((s) => !s.fade).length; }
  get total() { return this.order.length; }
  clear() {
    for (const s of this.order) { this.aAlpha.setX(s.i, 0); _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(s.i, _m); this.free.push(s.i); }
    this.order.length = 0; this.mesh.count = 0; this.dirty = true;
  }
}

/** Pixel scale for Points from the main camera and the drawing buffer. */
export function pointScale() {
  const cam = G.render ? G.render.camera : null;
  if (!cam) return 600;
  const h = G.render.r.domElement.height;
  return h / (2 * Math.tan(cam.fov * Math.PI / 360));
}

export const FLOOR_Y = CONFIG.cabin.FLOOR_Y;
