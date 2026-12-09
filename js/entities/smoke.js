// Coloured smoke trails: the canisters on an operator's boots draw two ribbons through the sky while they are in the
// air (freefall, the grapple shot and the tow), like a display team. The smoke stays where it was let go in the air,
// and the air streams aft past the airliner at its speed, so the ribbons stretch out behind, widen and thin away.
// The colour is the operator's Smoke trail cosmetic (Locker); None draws nothing.
import * as THREE from 'three';
import { G } from '../state.js';
import { airSpeed } from '../physics/freefall.js';
import { cosmeticFor } from './remote.js';
import { clamp } from '../utils.js';

const N = 72;               // points per ribbon
const EMIT = 1 / 24;        // seconds between points
const LIFE = N * EMIT;      // 3 s from the boot to nothing
const W0 = 0.16, W1 = 3.2;  // width at the boot and at the end (m)
const ALPHA = 0.6;
const AIR_SUBS = new Set([2, 3, 4]);   // freefall, grapple, tow (the network's sub codes)

const VERT = `
attribute float alpha;
varying float vA; varying vec2 vUv;
void main() { vA = alpha; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform vec3 colour; uniform float light;
varying float vA; varying vec2 vUv;
void main() {
  float edge = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float a = vA * pow(edge, 1.4);
  if (a < 0.003) discard;
  gl_FragColor = vec4(colour * (0.55 + 0.45 * edge) * light, a);
}`;

const _f = new THREE.Vector3(), _t = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Vector3(), _w = new THREE.Vector3();

class Ribbon {
  constructor(material) {
    this.pts = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), age: LIFE + 1, drift: new THREE.Vector3() }));
    this.head = 0; this.count = 0; this.acc = 0;
    this.boot = new THREE.Vector3(); this.live = false;
    const V = N + 1;  // the stored points plus the live one at the boot
    this.pos = new Float32Array(V * 2 * 3);
    this.alpha = new Float32Array(V * 2);
    const uv = new Float32Array(V * 2 * 2), idx = [];
    for (let k = 0; k < V; k++) { uv[k * 4] = k / N; uv[k * 4 + 1] = 0; uv[k * 4 + 2] = k / N; uv[k * 4 + 3] = 1; }
    for (let k = 0; k < V - 1; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }
  get alive() { return this.live || this.count > 0; }
  /** Age and blow the smoke aft; while emitting, let a new puff go every EMIT seconds. */
  step(dt, air, emitting, boot) {
    this.live = emitting;
    if (emitting) this.boot.copy(boot);
    for (let i = 0; i < N; i++) {
      const q = this.pts[i];
      if (q.age > LIFE) continue;
      q.age += dt;
      q.p.z += air * dt;
      q.p.addScaledVector(q.drift, dt);
    }
    while (this.count > 0 && this.pts[(this.head - this.count + N) % N].age > LIFE) this.count--;
    if (!emitting) { this.acc = 0; return; }
    this.acc += dt;
    while (this.acc >= EMIT) {
      this.acc -= EMIT;
      const q = this.pts[this.head];
      q.p.copy(boot); q.age = this.acc;
      q.drift.set((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2);
      this.head = (this.head + 1) % N;
      this.count = Math.min(N, this.count + 1);
    }
  }
  /** Rebuild the strip facing the camera: newest first, starting at the boot itself while it emits. */
  frame(cam) {
    const pos = this.pos, al = this.alpha;
    let k = 0;
    const put = (p, age, prev, next) => {
      _t.subVectors(prev, next);
      if (_t.lengthSq() < 1e-8) _t.set(0, 0, 1);
      _c.subVectors(cam, p);
      _s.crossVectors(_t, _c);
      const l = _s.length();
      if (l < 1e-6) _s.set(1, 0, 0); else _s.multiplyScalar(1 / l);
      const u = clamp(age / LIFE, 0, 1);
      const w = (W0 + (W1 - W0) * Math.sqrt(u)) * 0.5;
      const a = ALPHA * Math.pow(1 - u, 1.6) * clamp(age / 0.12 + 0.15, 0, 1);
      const o = k * 6;
      pos[o] = p.x - _s.x * w; pos[o + 1] = p.y - _s.y * w; pos[o + 2] = p.z - _s.z * w;
      pos[o + 3] = p.x + _s.x * w; pos[o + 4] = p.y + _s.y * w; pos[o + 5] = p.z + _s.z * w;
      al[k * 2] = al[k * 2 + 1] = a;
      k++;
    };
    const at = (j) => this.pts[(this.head - 1 - j + N * 2) % N];
    const n = this.count;
    if (this.live) put(this.boot, 0, this.boot, n ? at(0).p : this.boot);
    for (let j = 0; j < n; j++) {
      const q = at(j);
      const prev = j === 0 ? (this.live ? this.boot : q.p) : at(j - 1).p;
      const next = j + 1 < n ? at(j + 1).p : q.p;
      put(q.p, q.age, prev, next);
    }
    this.geo.setDrawRange(0, Math.max(0, k - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }
  clear() { for (const q of this.pts) q.age = LIFE + 1; this.count = 0; this.head = 0; this.acc = 0; this.live = false; this.geo.setDrawRange(0, 0); }
  dispose() { if (this.mesh.parent) this.mesh.parent.remove(this.mesh); this.geo.dispose(); }
}

export const SmokeTrails = {
  trails: new Map(),     // operator id -> { colour, L, R, material, seen }
  init() {
    G.bus.on('mission:reset', () => this.clearAll());
    G.bus.on('checkpoint:restart', () => this.clearAll());
  },
  /** Who is in the air with smoke, as { id, c, colour } (the live operators, or the replay's ghosts). */
  sources(out) {
    out.length = 0;
    const p = G.local;
    if (p && p.c && (p.state === 'freefall' || p.state === 'tow') && p.body && p.body.airspeed > 12) {
      const col = cosmeticFor('smoke', G.save.cosmetic && G.save.cosmetic.smoke, null);
      if (col) out.push({ id: p.id, c: p.c, colour: col });
    }
    if (G.online && G.online.active) for (const r of G.online.remotes.values()) {
      if (!r.c || !r.c.root.visible || !AIR_SUBS.has(r.sub)) continue;
      const col = cosmeticFor('smoke', r.cosmetic && r.cosmetic.smoke, null);
      if (col) out.push({ id: r.id, c: r.c, colour: col });
    }
    return out;
  },
  step(dt, list) {
    const src = list || this.sources(this._src || (this._src = []));
    const air = airSpeed();
    for (const t of this.trails.values()) t.seen = false;
    for (const s of src) {
      let t = this.trails.get(s.id);
      if (!t || t.colour !== s.colour) { if (t) this.drop(s.id); t = this.make(s.id, s.colour); }
      t.seen = true;
      for (const side of ['L', 'R']) {
        const foot = s.c.joints['foot' + side];
        foot.getWorldPosition(_w);
        t[side].step(dt, air, true, _w);
      }
    }
    for (const [id, t] of this.trails) {
      if (t.seen) continue;
      t.L.step(dt, air, false); t.R.step(dt, air, false);
      if (!t.L.alive && !t.R.alive) this.drop(id);
    }
  },
  frame() {
    if (!this.trails.size) return;
    const cam = G.render.camera.getWorldPosition(_f);
    const k = 0.35 + 0.65 * (G.world.env.state.dawn || 0);   // the night dims the smoke; the dawn lights it
    for (const t of this.trails.values()) { t.material.uniforms.light.value = k + 0.25; t.L.frame(cam); t.R.frame(cam); }
  },
  make(id, colour) {
    const material = new THREE.ShaderMaterial({
      uniforms: { colour: { value: new THREE.Color(colour) }, light: { value: 1 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide
    });
    const t = { colour, material, L: new Ribbon(material), R: new Ribbon(material), seen: true };
    G.world.scene.add(t.L.mesh, t.R.mesh);
    this.trails.set(id, t);
    return t;
  },
  drop(id) {
    const t = this.trails.get(id);
    if (!t) return;
    t.L.dispose(); t.R.dispose(); t.material.dispose();
    this.trails.delete(id);
  },
  clearAll() { for (const id of [...this.trails.keys()]) this.drop(id); }
};
