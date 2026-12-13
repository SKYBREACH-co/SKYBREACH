import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
export const easeIn = (t) => t * t;
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const TAU = Math.PI * 2;
export const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const angleDiff = (a, b) => wrapAngle(b - a);
export const dampAngle = (a, b, lambda, dt) => a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
export const sign = (v) => (v < 0 ? -1 : 1);
export const isFiniteVec = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

// Deterministic PRNG: one stream per system so changing one never reshuffles the others.
export function mulberry32(seed) {
  let a = seed >>> 0;
  const f = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length) % arr.length];
  f.chance = (p) => f() < p;
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function dailySeed(date = new Date()) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

// Simplex noise (2D and 3D), seeded.
export class Simplex {
  constructor(rng = Math.random) {
    this.p = new Uint8Array(512);
    this.perm12 = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) { this.p[i] = p[i & 255]; this.perm12[i] = this.p[i] % 12; }
  }
  noise2(xin, yin) {
    const grad = Simplex.GRAD;
    const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = this.perm12[ii + this.p[jj]] * 3; t0 *= t0; n0 = t0 * t0 * (grad[g] * x0 + grad[g + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = this.perm12[ii + i1 + this.p[jj + j1]] * 3; t1 *= t1; n1 = t1 * t1 * (grad[g] * x1 + grad[g + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = this.perm12[ii + 1 + this.p[jj + 1]] * 3; t2 *= t2; n2 = t2 * t2 * (grad[g] * x2 + grad[g + 1] * y2); }
    return 70 * (n0 + n1 + n2);
  }
  noise3(x, y, z) {
    const grad = Simplex.GRAD;
    const F3 = 1 / 3, G3 = 1 / 6;
    const s = (x + y + z) * F3;
    const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
    const t = (i + j + k) * G3;
    const x0 = x - (i - t), y0 = y - (j - t), z0 = z - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
      if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
      else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
      else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    const p = this.p, pm = this.perm12;
    let n = 0, tt, g;
    tt = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (tt > 0) { g = pm[ii + p[jj + p[kk]]] * 3; tt *= tt; n += tt * tt * (grad[g] * x0 + grad[g + 1] * y0 + grad[g + 2] * z0); }
    tt = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (tt > 0) { g = pm[ii + i1 + p[jj + j1 + p[kk + k1]]] * 3; tt *= tt; n += tt * tt * (grad[g] * x1 + grad[g + 1] * y1 + grad[g + 2] * z1); }
    tt = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (tt > 0) { g = pm[ii + i2 + p[jj + j2 + p[kk + k2]]] * 3; tt *= tt; n += tt * tt * (grad[g] * x2 + grad[g + 1] * y2 + grad[g + 2] * z2); }
    tt = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (tt > 0) { g = pm[ii + 1 + p[jj + 1 + p[kk + 1]]] * 3; tt *= tt; n += tt * tt * (grad[g] * x3 + grad[g + 1] * y3 + grad[g + 2] * z3); }
    return 32 * n;
  }
  fbm2(x, y, oct = 4) {
    let a = 0.5, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += a * this.noise2(x * f, y * f); n += a; a *= 0.5; f *= 2; }
    return s / n;
  }
}
Simplex.GRAD = new Float32Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);

export const noise = new Simplex(mulberry32(1234567));

// Fixed-size object pool: objects are created once and recycled.
export class Pool {
  constructor(create, size) {
    this.items = [];
    this.free = [];
    for (let i = 0; i < size; i++) { const o = create(i); o._poolIndex = i; o._alive = false; this.items.push(o); this.free.push(o); }
    this.cursor = 0;
  }
  get() {
    let o = this.free.pop();
    if (!o) { // recycle the oldest
      o = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.items.length;
    }
    o._alive = true;
    return o;
  }
  release(o) { if (o._alive) { o._alive = false; this.free.push(o); } }
  forEachAlive(fn) { for (let i = 0; i < this.items.length; i++) if (this.items[i]._alive) fn(this.items[i]); }
  releaseAll() { this.free.length = 0; for (const o of this.items) { o._alive = false; this.free.push(o); } }
}

/**
 * The event bus. A listener can belong to a mission: one registered while `scope` holds a mission id (see
 * withScope) only hears events while that mission is the active one (`active()`), so one mission's director,
 * scoring and online layer never react to another mission's play. Listeners registered with no scope always hear.
 */
export class EventBus {
  constructor() { this.map = new Map(); this.scope = null; this.active = () => null; }
  on(name, fn) {
    if (!this.map.has(name)) this.map.set(name, new Set());
    if (this.scope) fn.__scope = this.scope;
    this.map.get(name).add(fn);
    return () => this.off(name, fn);
  }
  once(name, fn) { const off = this.on(name, (d) => { off(); fn(d); }); return off; }
  off(name, fn) { const s = this.map.get(name); if (s) s.delete(fn); }
  /** Run fn with every listener it registers scoped to mission id. */
  withScope(id, fn) { const prev = this.scope; this.scope = id; try { return fn(); } finally { this.scope = prev; } }
  emit(name, data) {
    const s = this.map.get(name);
    if (!s) return;
    const act = this.active();
    for (const fn of Array.from(s)) {
      if (fn.__scope && act && fn.__scope !== act) continue;
      try { fn(data); } catch (e) { console.error('[bus:' + name + ']', e); }
    }
  }
}

// Shared temporaries. Never hold these across calls to other modules.
export const V = Array.from({ length: 16 }, () => new THREE.Vector3());
export const Q = Array.from({ length: 6 }, () => new THREE.Quaternion());
export const M = Array.from({ length: 4 }, () => new THREE.Matrix4());
export const E = Array.from({ length: 3 }, () => new THREE.Euler());
export const UP = new THREE.Vector3(0, 1, 0);
export const FWD = new THREE.Vector3(0, 0, -1);
export const RIGHT = new THREE.Vector3(1, 0, 0);
export const ZERO = new THREE.Vector3();

export function yieldFrame() { return new Promise((r) => requestAnimationFrame(() => r())); }

export function formatTime(s) {
  s = Math.max(0, Math.floor(s));
  const m = Math.floor(s / 60), r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function colourHex(c) { return new THREE.Color(c); }

// Closest point on segment ab to p, written into out. Returns t.
export function closestOnSegment(p, a, b, out) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 1e-9 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2 : 0;
  t = clamp(t, 0, 1);
  out.set(a.x + abx * t, a.y + aby * t, a.z + abz * t);
  return t;
}

// Ray vs capsule (segment a-b, radius r). Returns distance or -1.
export function rayCapsule(ro, rd, a, b, r) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = ro.x - a.x, oay = ro.y - a.y, oaz = ro.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * rd.x + bay * rd.y + baz * rd.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = rd.x * oax + rd.y * oay + rd.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard;
  const B = baba * rdoa - baoa * bard;
  const C = baba * oaoa - baoa * baoa - r * r * baba;
  let h = B * B - A * C;
  if (h >= 0 && A > 1e-9) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba && t >= 0) return t;
    const ocx = y <= 0 ? oax : ro.x - b.x, ocy = y <= 0 ? oay : ro.y - b.y, ocz = y <= 0 ? oaz : ro.z - b.z;
    const bb = rd.x * ocx + rd.y * ocy + rd.z * ocz;
    const cc = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
    h = bb * bb - cc;
    if (h > 0) { const t2 = -bb - Math.sqrt(h); if (t2 >= 0) return t2; }
    return -1;
  }
  // degenerate: treat as sphere at a
  const bb = rd.x * oax + rd.y * oay + rd.z * oaz;
  const cc = oaoa - r * r;
  h = bb * bb - cc;
  if (h > 0) { const t2 = -bb - Math.sqrt(h); if (t2 >= 0) return t2; }
  return -1;
}

export function raySphere(ro, rd, c, r) {
  const ox = ro.x - c.x, oy = ro.y - c.y, oz = ro.z - c.z;
  const b = ox * rd.x + oy * rd.y + oz * rd.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - cc;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : -1;
}

// Ray vs axis-aligned box. Returns entry distance or -1.
export function rayAABB(ro, rd, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const o = [ro.x, ro.y, ro.z], d = [rd.x, rd.y, rd.z], mn = [minX, minY, minZ], mx = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return -1; continue; }
    let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
        m.dispose();
      }
    }
  });
}

export function nanGuard(label, v, fallback) {
  if (!isFiniteVec(v)) {
    console.warn('[NaN guard] ' + label, v.x, v.y, v.z);
    if (fallback) v.copy(fallback); else v.set(0, 0, 0);
    return true;
  }
  return false;
}
