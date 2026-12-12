// Breakable glass (New physics: Breakable glass). GlassPane is one pane: its state, the marks drawn on it (bullet holes
// with spider-web cracks, ragged holes, blood) and its ray test. CrackAtlas is the canvas overlay every damaged pane is
// drawn into: one atlas texture of 64 slots, a pane's slot redrawn from its marks and copied in when it changes.
// ShardPool holds up to 600 small instanced shards (gravity, spin, bounce 0.3, friction 0.6, frozen once settled,
// exterior shards removed below y = -40). BigShards is a laminated pane a frame charge tore into 8 to 14 large pieces:
// they sag, fall and break up into small shards where they land. Papers are the papers and napkins the wind blows in
// through an open pane. The GlassSystem (systems/glass.js) owns all of them.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { clamp, mulberry32 } from '../../../utils.js';
import { BAG, canvas } from '../models/kit.js';
import { inFootprint } from '../space.js';

const GL = HW.glass, SH = GL.SHARD, GRAV = HW.frame.GRAVITY;
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _c = new THREE.Color();
const _p2 = new THREE.Vector2();
const rnd = (a, b) => a + Math.random() * (b - a);
const GLASS_TINT = new THREE.Color('#9fb7c9');
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------------------------------------------------------------- one pane
export class GlassPane {
  /**
   * o: { id, kind ('lam' laminated | 'fixed' stops rounds | 'temp' tempered | 'floor' glass floor), centre, normal (unit;
   * outward on the curtain wall), up (unit, in the pane's plane), w, h, level, exterior, floor, face, idx, instance (its
   * index in its intact mesh), cells ({ level, r: [x0, x1, z0, z1] }: grid cells that open with it) }
   */
  constructor(o) {
    this.id = o.id; this.kind = o.kind;
    this.centre = o.centre.clone(); this.normal = o.normal.clone().normalize(); this.up = o.up.clone().normalize();
    this.ax = new THREE.Vector3().crossVectors(this.up, this.normal);
    this.w = o.w; this.h = o.h;
    this.level = o.level || null; this.exterior = !!o.exterior;
    this.floor = o.floor ?? null; this.face = o.face ?? null; this.idx = o.idx ?? -1;
    this.instance = o.instance ?? -1;
    this.cells = o.cells || null;
    const ex = (Math.abs(this.ax.x) * this.w + Math.abs(this.up.x) * this.h) / 2;
    const ey = (Math.abs(this.ax.y) * this.w + Math.abs(this.up.y) * this.h) / 2;
    const ez = (Math.abs(this.ax.z) * this.w + Math.abs(this.up.z) * this.h) / 2;
    this.min = new THREE.Vector3(this.centre.x - ex, this.centre.y - ey, this.centre.z - ez);
    this.max = new THREE.Vector3(this.centre.x + ex, this.centre.y + ey, this.centre.z + ez);
    this.reset();
  }
  reset() {
    this.state = 'whole';                 // 'whole' | 'cracked' | 'holed' | 'open'
    this.hits = []; this.holes = []; this.marks = [];
    this.slot = -1; this.used = 0; this.dirty = false; this.dripping = false; this.side = 1;
  }
  /** p (TF) in the pane's own metres from its centre: u along ax, v along up, n along the normal. */
  local(p, out = {}) { _d.subVectors(p, this.centre); out.u = _d.dot(this.ax); out.v = _d.dot(this.up); out.n = _d.dot(this.normal); return out; }
  world(u, v, out = new THREE.Vector3()) { return out.copy(this.centre).addScaledVector(this.ax, u).addScaledVector(this.up, v); }
  inHole(u, v) {
    for (const h of this.holes) { const du = u - h.u, dv = v - h.v; if (du * du + dv * dv < h.r * h.r * 0.64) return true; }
    return false;
  }
  /** A ray (unit rd) against the rectangle, its holes open: the distance, or -1. */
  ray(ro, rd, maxT) {
    const n = this.normal, c = this.centre;
    const dn = rd.x * n.x + rd.y * n.y + rd.z * n.z;
    if (Math.abs(dn) < 1e-7) return -1;
    const t = ((c.x - ro.x) * n.x + (c.y - ro.y) * n.y + (c.z - ro.z) * n.z) / dn;
    if (t <= 1e-4 || t >= maxT) return -1;
    const px = ro.x + rd.x * t - c.x, py = ro.y + rd.y * t - c.y, pz = ro.z + rd.z * t - c.z;
    const u = px * this.ax.x + py * this.ax.y + pz * this.ax.z, v = px * this.up.x + py * this.up.y + pz * this.up.z;
    if (Math.abs(u) > this.w / 2 || Math.abs(v) > this.h / 2) return -1;
    if (this.holes.length && this.inHole(u, v)) return -1;
    return t;
  }
  /** The hits within r of (u, v) not yet spent on a hole: their number and centre. */
  cluster(u, v, r, out = {}) {
    let n = 0, su = 0, sv = 0;
    for (const h of this.hits) {
      if (h.spent) continue;
      const du = h.u - u, dv = h.v - v;
      if (du * du + dv * dv <= r * r) { n++; su += h.u; sv += h.v; }
    }
    out.n = n; out.u = n ? su / n : u; out.v = n ? sv / n : v;
    return out;
  }
  /** The transform of a unit plane on the pane (x along ax, y along up, z the normal), nudged along the normal. */
  matrix(out, nudge = 0) {
    out.makeBasis(this.ax, this.up, this.normal).scale(_s.set(this.w, this.h, 1));
    return out.setPosition(this.centre.x + this.normal.x * nudge, this.centre.y + this.normal.y * nudge, this.centre.z + this.normal.z * nudge);
  }
  /** The pane's frame as a rotation (for the pieces a charge tears off it). */
  quaternion(out) { _m.makeBasis(this.ax, this.up, this.normal); return out.setFromRotationMatrix(_m); }
}

// ---------------------------------------------------------------- the crack overlays
/**
 * Every damaged pane draws into one slot of a single atlas texture. A slot's picture is redrawn from the pane's marks
 * on a scratch canvas and copied into the atlas on the GPU (only that slot is uploaded). Colours: cracks white with
 * alpha, blood dark red, a ragged hole pure blue (the shaders cut it out).
 */
export class CrackAtlas {
  constructor(renderer, low) {
    const A = GL.ATLAS, [sw, sh] = low ? A.SLOT_LOW : A.SLOT;
    this.sw = sw; this.sh = sh; this.cols = A.COLS; this.rows = A.ROWS;
    this.W = sw * this.cols; this.H = sh * this.rows;
    this.renderer = renderer;
    this.big = canvas(this.W, this.H);
    this.tex = BAG.add(new THREE.CanvasTexture(this.big));
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter; this.tex.magFilter = THREE.LinearFilter;
    this.scratch = canvas(sw, sh);
    this.g = this.scratch.getContext('2d');
    this.src = new THREE.Texture(this.scratch);
    this.owner = new Array(this.cols * this.rows).fill(null);
    this.ready = false;
  }
  get slots() { return this.owner.length; }
  /** Put the blank atlas on the GPU once; the canvas behind it is no longer needed after that. */
  init() {
    if (this.ready || !this.renderer) return;
    this.renderer.initTexture(this.tex);
    this.big.width = 1; this.big.height = 1;
    this.ready = true;
  }
  /** A slot's place in the atlas as [u0, v0, du, dv] (v up, as the texture is stored). */
  uv(slot, out) {
    const c = slot % this.cols, r = Math.floor(slot / this.cols);
    return out.set(c * this.sw / this.W, r * this.sh / this.H, this.sw / this.W, this.sh / this.H);
  }
  /** Draw a pane's marks into its slot. Returns true while its drips are still running. */
  draw(pane, now) {
    const live = drawPane(this.g, pane, this.sw, this.sh, now);
    if (this.ready && pane.slot >= 0) {
      const c = pane.slot % this.cols, r = Math.floor(pane.slot / this.cols);
      this.renderer.copyTextureToTexture(_p2.set(c * this.sw, r * this.sh), this.src, this.tex);
    }
    return live;
  }
}

// ---------------------------------------------------------------- drawing the marks (pane metres, v up)
const CL = GL.CRACK_LEN;
/** Draw every mark a pane carries onto a slot-sized canvas. Returns true while a blood drip is still growing. */
export function drawPane(g, pane, sw, sh, now) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, sw, sh);
  g.setTransform(sw / pane.w, 0, 0, -sh / pane.h, sw / 2, sh / 2);
  const px = Math.max(pane.w / sw, pane.h / sh);
  g.lineCap = 'round'; g.lineJoin = 'round';
  let live = false;
  for (const m of pane.marks) {
    const rng = mulberry32(m.seed);
    if (m.type === 'hit') spider(g, rng, m.u, m.v, 1, px, true);
    else if (m.type === 'scuff') spider(g, rng, m.u, m.v, 1.35, px, false);
    else if (m.type === 'hole') ragged(g, rng, m, px);
    else if (m.type === 'blood') live = blood(g, rng, m, now, px) || live;
  }
  return live;
}
function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
/** A bullet's mark: a crushed core (a dark pinhole on laminated glass), radial cracks and the rings between them. */
function spider(g, rng, u, v, k, px, core) {
  const n = 7 + Math.floor(rng() * 6), lines = [], r0 = 0.012 * k;
  g.strokeStyle = 'rgba(236,244,250,0.72)';
  for (let i = 0; i < n; i++) {
    let a = (i + rng() * 0.6) / n * Math.PI * 2;
    const L = (CL[0] + rng() * (CL[1] - CL[0])) * k;
    const pts = [[u + Math.cos(a) * r0, v + Math.sin(a) * r0]];
    for (let s = 1; s <= 4; s++) {
      a += (rng() - 0.5) * 0.5;
      const r = r0 + (L - r0) * s / 4;
      pts.push([u + Math.cos(a) * r, v + Math.sin(a) * r]);
    }
    g.lineWidth = Math.max(px, (0.0018 + rng() * 0.0014) * k);
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let s = 1; s < pts.length; s++) g.lineTo(pts[s][0], pts[s][1]);
    g.stroke();
    lines.push(pts);
  }
  const rings = 2 + Math.floor(rng() * 2) + (k > 1 ? 1 : 0);
  g.strokeStyle = 'rgba(236,244,250,0.42)';
  g.lineWidth = Math.max(px * 0.8, 0.0014 * k);
  for (let q = 1; q <= Math.min(3, rings); q++) {
    g.beginPath();
    for (let i = 0; i < n; i++) {
      if (rng() < 0.25) continue;
      const a = lines[i][q], b = lines[(i + 1) % n][q];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      g.moveTo(a[0], a[1]);
      g.quadraticCurveTo(mx + (u - mx) * 0.12, my + (v - my) * 0.12, b[0], b[1]);
    }
    g.stroke();
  }
  g.fillStyle = 'rgba(240,246,250,0.85)'; circle(g, u, v, r0);
  if (core) { g.fillStyle = 'rgba(16,20,24,0.92)'; circle(g, u, v, 0.0045); }
}
/** Six hits close together: a ragged hole (blue: cut out by the shader), a crushed white rim and long cracks off it. */
function ragged(g, rng, m, px) {
  const N = 16, pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i + (rng() - 0.5) * 0.6) / N * Math.PI * 2, r = m.r * (0.62 + rng() * 0.55);
    pts.push([m.u + Math.cos(a) * r, m.v + Math.sin(a) * r]);
  }
  const poly = (k) => { g.beginPath(); pts.forEach(([x, y], i) => { const X = m.u + (x - m.u) * k, Y = m.v + (y - m.v) * k; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); };
  g.fillStyle = 'rgb(0,0,255)'; poly(1); g.fill();
  g.strokeStyle = 'rgba(236,244,250,0.35)'; g.lineWidth = 0.03; poly(1.05); g.stroke();
  g.strokeStyle = 'rgba(245,250,252,0.88)'; g.lineWidth = Math.max(px, 0.005); poly(1.0); g.stroke();
  const n = 8 + Math.floor(rng() * 5);
  g.strokeStyle = 'rgba(236,244,250,0.6)';
  for (let i = 0; i < n; i++) {
    const [sx, sy] = pts[Math.floor(rng() * N)];
    let a = Math.atan2(sy - m.v, sx - m.u);
    const L = 0.2 + rng() * 0.4;
    let x = sx, y = sy;
    g.lineWidth = Math.max(px, 0.002 + rng() * 0.0015);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 5; s++) { a += (rng() - 0.5) * 0.45; x += Math.cos(a) * L / 5; y += Math.sin(a) * L / 5; g.lineTo(x, y); }
    g.stroke();
  }
}
/** Blood on the glass: a splat with droplets flung along the spray, and on Full three drips growing 0.6 m over 4 s. */
function blood(g, rng, m, now, px) {
  const s = m.size, col = rng() < 0.5 ? '90,6,6' : '112,10,10';
  // an uneven lobe: overlapping ones make the splat denser in the middle and ragged at its rim
  const lobe = (cx, cy, r, a) => {
    const p0 = rng() * 6.3, p1 = rng() * 6.3, p2 = rng() * 6.3, N = 28;
    g.fillStyle = `rgba(${col},${a})`;
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const t = i / N * Math.PI * 2, rr = r * (0.78 + 0.14 * Math.sin(3 * t + p0) + 0.08 * Math.sin(5 * t + p1) + 0.06 * Math.sin(9 * t + p2));
      const x = cx + Math.cos(t) * rr, y = cy + Math.sin(t) * rr;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath(); g.fill();
  };
  // a droplet: a teardrop stretched along the way it was flying
  const drop = (x, y, r, a, k) => {
    g.save(); g.translate(x, y); g.rotate(a); g.scale(k, 1);
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  const base = m.a ?? rng() * Math.PI * 2;
  lobe(m.u, m.v, s * 0.4, 0.5);
  lobe(m.u + Math.cos(base) * s * 0.06, m.v + Math.sin(base) * s * 0.06, s * 0.28, 0.6);
  for (let i = 0; i < 6; i++) {
    const a = base + (rng() - 0.5) * 1.5, d = s * (0.22 + rng() * 0.3);
    lobe(m.u + Math.cos(a) * d, m.v + Math.sin(a) * d, s * (0.05 + rng() * 0.09), 0.75);
  }
  g.fillStyle = `rgba(${col},0.9)`;
  const nd = 10 + Math.floor(rng() * 12);
  for (let i = 0; i < nd; i++) {
    const a = base + (rng() - 0.5) * 1.3, d = s * (0.45 + rng() * 1.3), r = Math.max(px, 0.003 + rng() * 0.012 * (1.6 - d / (s * 1.75)));
    drop(m.u + Math.cos(a) * d, m.v + Math.sin(a) * d, r, a, 1.3 + rng() * 1.4);
  }
  if (!m.drips) return false;
  // the drips run down from the splat's lower edge
  const D = GL.DRIP, k = clamp((now - m.t0) / D.T, 0, 1), e = k * k * (3 - 2 * k);
  g.strokeStyle = `rgba(${col},0.88)`; g.fillStyle = `rgba(${col},0.9)`;
  for (let i = 0; i < D.N; i++) {
    const x = m.u + (i - (D.N - 1) / 2) * s * 0.22 + (rng() - 0.5) * s * 0.12;
    const y0 = m.v - s * (0.22 + 0.1 * rng()), len = D.LEN * e * (0.6 + 0.4 * rng()), wob = (rng() - 0.5) * 0.03;
    g.lineWidth = 0.007 + rng() * 0.006;
    if (len < 0.004) continue;
    g.beginPath(); g.moveTo(x, y0 + 0.02); g.quadraticCurveTo(x + wob, y0 - len / 2, x + wob * 0.5, y0 - len); g.stroke();
    circle(g, x + wob * 0.5, y0 - len, 0.008);
  }
  return k < 1;
}

// ---------------------------------------------------------------- small shards
/** Up to SHARD.cap instanced shards. Spawning past the cap recycles the oldest, so the cap always holds. */
export class ShardPool {
  constructor(parent, space, cap = SH.cap) {
    this.space = space; this.cap = cap;
    const mat = BAG.add(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.55, envMapIntensity: 2, depthWrite: false }));
    this.mesh = new THREE.InstancedMesh(BAG.add(new THREE.BoxGeometry(1, 1, 1)), mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) { this.mesh.setMatrixAt(i, ZERO); this.mesh.setColorAt(i, GLASS_TINT); }
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'glassShards';
    parent.add(this.mesh);
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3);
    this.rot = new Float32Array(cap * 4); this.spin = new Float32Array(cap * 3); this.size = new Float32Array(cap * 3);
    this.state = new Uint8Array(cap);      // 0 free, 1 moving, 2 settled
    this.age = new Float32Array(cap);
    this.next = 0; this.live = 0;
  }
  /** One shard at p with velocity v and size (m); tint a Color (null: clear glass); settled: placed at rest. */
  spawn(p, v, sx, sy, sz, tint = null, settled = false) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    if (!this.state[i]) this.live++;
    const o = i * 3;
    this.pos[o] = p.x; this.pos[o + 1] = p.y; this.pos[o + 2] = p.z;
    this.vel[o] = v.x; this.vel[o + 1] = v.y; this.vel[o + 2] = v.z;
    this.size[o] = sx; this.size[o + 1] = sy; this.size[o + 2] = sz;
    _q.setFromEuler(new THREE.Euler(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3)).toArray(this.rot, i * 4);
    _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(settled ? 0 : rnd(2, 12));
    this.spin[o] = _v.x; this.spin[o + 1] = _v.y; this.spin[o + 2] = _v.z;
    this.state[i] = settled ? 2 : 1;
    this.age[i] = 0;
    this.mesh.setColorAt(i, tint || GLASS_TINT);
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.write(i);
    this.mesh.instanceMatrix.needsUpdate = true;
    return i;
  }
  write(i) {
    const o = i * 3;
    _q.fromArray(this.rot, i * 4);
    _m.compose(_p.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]), _q, _s.set(this.size[o], this.size[o + 1], this.size[o + 2]));
    this.mesh.setMatrixAt(i, _m);
  }
  kill(i) {
    if (!this.state[i]) return;
    this.state[i] = 0; this.live--;
    this.mesh.setMatrixAt(i, ZERO);
  }
  /** Shards in flight (not yet settled). */
  get moving() { let n = 0; for (let i = 0; i < this.mesh.count; i++) if (this.state[i] === 1) n++; return n; }
  step(dt) {
    let any = false;
    const sp = this.space;
    for (let i = 0; i < this.mesh.count; i++) {
      if (this.state[i] !== 1) continue;
      any = true;
      const o = i * 3;
      this.age[i] += dt;
      this.vel[o + 1] -= GRAV * dt;
      let x = this.pos[o] + this.vel[o] * dt, y = this.pos[o + 1] + this.vel[o + 1] * dt, z = this.pos[o + 2] + this.vel[o + 2] * dt;
      // spin about its own axis
      const wx = this.spin[o], wy = this.spin[o + 1], wz = this.spin[o + 2], w = Math.hypot(wx, wy, wz);
      if (w > 1e-3) {
        _q2.setFromAxisAngle(_v.set(wx / w, wy / w, wz / w), w * dt);
        _q.fromArray(this.rot, i * 4).premultiply(_q2).toArray(this.rot, i * 4);
      }
      // outside the tower they fall past the facade, and are gone below y = -40
      if (!inFootprint(x, z)) {
        this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
        if (y < SH.killY) this.kill(i); else this.write(i);
        continue;
      }
      const r = Math.min(this.size[o], this.size[o + 1], this.size[o + 2]) * 0.5;
      const fy = sp.floorAt(x, y + 0.3, z);
      if (y - r < fy && fy - (y - r) < 0.6) {
        y = fy + r;
        if (this.vel[o + 1] < 0) this.vel[o + 1] = -this.vel[o + 1] * SH.bounce;
        this.vel[o] *= 1 - SH.friction; this.vel[o + 2] *= 1 - SH.friction;
        this.spin[o] *= 0.5; this.spin[o + 1] *= 0.5; this.spin[o + 2] *= 0.5;
        if (Math.hypot(this.vel[o], this.vel[o + 1], this.vel[o + 2]) < GL.SETTLE_V) this.state[i] = 2;
      }
      if (this.age[i] > GL.SHARD_LIFE) this.state[i] = 2;
      this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
      this.write(i);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    for (let i = 0; i < this.mesh.count; i++) { this.state[i] = 0; this.mesh.setMatrixAt(i, ZERO); }
    this.mesh.count = 0; this.next = 0; this.live = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- a laminated pane torn by a frame charge
const MAXV = 10;
/** Clip a convex polygon [[u, v]...] to the half-plane (p - m) . d <= 0. */
function clipHalf(poly, mx, my, dx, dy) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = (a[0] - mx) * dx + (a[1] - my) * dy, db = (b[0] - mx) * dx + (b[1] - my) * dy;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const k = da / (da - db); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
  }
  return out;
}
/** The pane's rectangle cut into n convex pieces round jittered seeds (the cells nearest each seed). */
function tearCells(w, h, n) {
  const cols = Math.max(1, Math.round(Math.sqrt(n * w / h))), rows = Math.ceil(n / cols), seeds = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (seeds.length >= n) break;
    seeds.push([(-0.5 + (c + 0.2 + Math.random() * 0.6) / cols) * w, (-0.5 + (r + 0.2 + Math.random() * 0.6) / rows) * h]);
  }
  return seeds.map((s, i) => {
    let poly = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let j = 0; j < seeds.length && poly.length; j++) {
      if (j === i) continue;
      const t = seeds[j];
      poly = clipHalf(poly, (s[0] + t[0]) / 2, (s[1] + t[1]) / 2, t[0] - s[0], t[1] - s[1]);
    }
    return poly;
  }).filter((p) => p.length >= 3);
}
export class BigShards {
  constructor(parent, space, shards, cap = 64) {
    this.space = space; this.small = shards; this.cap = cap;
    const nv = cap * (MAXV - 2) * 3;
    this.geo = BAG.add(new THREE.BufferGeometry());
    this.posA = new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrmA = new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posA); this.geo.setAttribute('normal', this.nrmA);
    this.geo.setDrawRange(0, 0);
    const mat = BAG.add(new THREE.MeshStandardMaterial({ color: '#b4c8d4', transparent: true, opacity: 0.48, roughness: 0.04, metalness: 0.35, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.8 }));
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'glassPieces';
    parent.add(this.mesh);
    this.list = [];
    this.sfxT = 0;
  }
  /**
   * Tear a pane into n pieces: for BLOW.SAG_T the sheet sags (bowing along push at its middle), then the pieces fall
   * free, 70% thrown along push (into the room) and the rest dropping outside past the facade.
   */
  tear(pane, n, push) {
    const B = GL.BLOW, q0 = pane.quaternion(new THREE.Quaternion());
    const cells = tearCells(pane.w, pane.h, n), diag = Math.hypot(pane.w, pane.h) / 2;
    for (const poly of cells) {
      let cu = 0, cv = 0;
      for (const [u, v] of poly) { cu += u; cv += v; }
      cu /= poly.length; cv /= poly.length;
      const pts = poly.slice(0, MAXV).map(([u, v]) => [u - cu, v - cv]);
      const c = pane.world(cu, cv);
      const mid = 1 - Math.min(1, Math.hypot(cu, cv) / diag);
      const out = Math.random() < B.OUT_FRAC;
      const v = new THREE.Vector3();
      if (out) v.copy(push).multiplyScalar(-rnd(0.4, 1.2));
      else v.copy(push).multiplyScalar(rnd(B.IN_V[0], B.IN_V[1]) * (0.6 + 0.4 * mid));
      v.addScaledVector(pane.ax, rnd(-0.6, 0.6)).y += rnd(-0.2, 1.2);
      const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(rnd(0.5, B.SPIN));
      if (this.list.length >= this.cap) this.list.shift();
      this.list.push({ pts, c, q: q0.clone(), v, spin, t: 0, sag: mid, push: push.clone() });
    }
  }
  step(dt) {
    const B = GL.BLOW, sp = this.space;
    this.sfxT -= dt;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.t += dt;
      if (s.t < B.SAG_T) {
        // the sheet sags: bowing in at its middle and slumping in its frame
        s.c.addScaledVector(s.push, B.SAG / B.SAG_T * (0.3 + 0.7 * s.sag) * dt);
        s.c.y -= 0.25 * dt;
        continue;
      }
      s.v.y -= GRAV * dt;
      s.c.addScaledVector(s.v, dt);
      const w = s.spin.length();
      if (w > 1e-3) { _q2.setFromAxisAngle(_v.copy(s.spin).multiplyScalar(1 / w), w * dt); s.q.premultiply(_q2); }
      if (!inFootprint(s.c.x, s.c.z)) {
        if (s.c.y < SH.killY) this.list.splice(i, 1);
        continue;
      }
      const fy = sp.floorAt(s.c.x, s.c.y + 0.3, s.c.z);
      if (s.c.y - 0.04 < fy && fy - s.c.y < 0.6) { this.breakUp(s, fy); this.list.splice(i, 1); }
    }
    this.rebuild();
  }
  /** A piece hitting the floor bursts into small shards. */
  breakUp(s, fy) {
    const B = GL.BLOW, n = B.BREAK[0] + Math.floor(Math.random() * (B.BREAK[1] - B.BREAK[0] + 1));
    for (let k = 0; k < n; k++) {
      _p.set(s.c.x + rnd(-0.3, 0.3), fy + 0.03, s.c.z + rnd(-0.3, 0.3));
      _v.set(s.v.x * 0.25 + rnd(-1, 1), rnd(0.5, 2.2), s.v.z * 0.25 + rnd(-1, 1));
      const z = rnd(GL.LAM_SIZE[0], GL.LAM_SIZE[1]);
      this.small.spawn(_p, _v, z, z * rnd(0.5, 1), GL.SHARD_T);
    }
    if (this.sfxT <= 0 && G.audio) { G.audio.sfx('hwGlassShatter', { pos: s.c.clone(), gain: 0.55, ref: 4 }); this.sfxT = 0.08; }
  }
  rebuild() {
    const P = this.posA.array, N = this.nrmA.array;
    let k = 0;
    for (const s of this.list) {
      _d.set(0, 0, 1).applyQuaternion(s.q);
      const w = s.pts.map(([u, v]) => _v.set(u, v, 0).applyQuaternion(s.q).add(s.c).toArray());
      for (let i = 1; i < w.length - 1; i++) {
        for (const pt of [w[0], w[i], w[i + 1]]) {
          P[k * 3] = pt[0]; P[k * 3 + 1] = pt[1]; P[k * 3 + 2] = pt[2];
          N[k * 3] = _d.x; N[k * 3 + 1] = _d.y; N[k * 3 + 2] = _d.z;
          k++;
        }
      }
    }
    this.geo.setDrawRange(0, k);
    this.posA.needsUpdate = true; this.nrmA.needsUpdate = true;
  }
  clear() { this.list.length = 0; this.geo.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------- papers and napkins in the wind
const PAPER_COLOURS = ['#f4f2ec', '#ffffff', '#efe8d8', '#e8ecef'];
export class Papers {
  constructor(parent, space, cap = GL.WIND.PAPER_CAP) {
    this.space = space; this.cap = cap;
    const mat = BAG.add(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide }));
    this.mesh = new THREE.InstancedMesh(BAG.add(new THREE.PlaneGeometry(1, 1)), mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) { this.mesh.setMatrixAt(i, ZERO); this.mesh.setColorAt(i, _c.set(PAPER_COLOURS[i % 4])); }
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.name = 'windPapers';
    parent.add(this.mesh);
    this.list = new Array(cap).fill(null);
    this.next = 0;
  }
  /** One paper or napkin lifted off the floor inside an open pane and blown into the room. */
  spawn(pane) {
    const W = GL.WIND, inn = _d.copy(pane.normal).negate();
    const depth = rnd(0.8, 5), side = rnd(-pane.w / 2 - 1, pane.w / 2 + 1);
    const x = pane.centre.x + inn.x * depth + pane.ax.x * side, z = pane.centre.z + inn.z * depth + pane.ax.z * side;
    if (!inFootprint(x, z, 0.4)) return;
    const y = this.space.floorAt(x, pane.centre.y, z);
    if (y < pane.centre.y - pane.h) return;
    const i = this.next; this.next = (this.next + 1) % this.cap;
    const napkin = Math.random() < 0.5;
    const wind = inn.clone().multiplyScalar(rnd(W.PAPER_V[0], W.PAPER_V[1]));
    this.list[i] = {
      p: new THREE.Vector3(x, y + 0.02, z), v: new THREE.Vector3(wind.x * 0.4, rnd(1.5, 3), wind.z * 0.4), wind,
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, Math.random() * 6.3, 0)),
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(rnd(3, 9)),
      t: 0, fly: rnd(W.PAPER_FLIGHT[0], W.PAPER_FLIGHT[1]), rest: false,
      sx: napkin ? 0.3 : 0.21, sy: napkin ? 0.3 : 0.297
    };
    this.mesh.count = Math.max(this.mesh.count, i + 1);
  }
  step(dt) {
    let any = false;
    for (let i = 0; i < this.mesh.count; i++) {
      const s = this.list[i];
      if (!s || s.rest) continue;
      any = true;
      s.t += dt;
      // carried by the wind while it lasts, fluttering; then sinking back down
      const k = s.t < s.fly ? 1 : Math.max(0, 1 - (s.t - s.fly));
      s.v.x += (s.wind.x * k - s.v.x) * Math.min(1, 2 * dt);
      s.v.z += (s.wind.z * k - s.v.z) * Math.min(1, 2 * dt);
      s.v.y += (-0.8 + Math.sin(s.t * 7 + i) * 2.2 * k) * dt;
      s.v.y = Math.max(s.v.y, -1.6);
      s.p.addScaledVector(s.v, dt);
      const w = s.spin.length();
      _q2.setFromAxisAngle(_v.copy(s.spin).multiplyScalar(1 / w), w * dt * (0.3 + 0.7 * k));
      s.q.premultiply(_q2);
      const fy = this.space.floorAt(s.p.x, s.p.y + 0.3, s.p.z);
      if (s.p.y < fy + 0.01 && s.v.y < 0) {
        if (s.t > s.fly) { s.rest = true; s.p.y = fy + 0.004; s.q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.random() * 6.3)); }
        else { s.p.y = fy + 0.01; s.v.y = Math.abs(s.v.y) * 0.4; }
      }
      if (!inFootprint(s.p.x, s.p.z, 0.3)) { s.p.x -= s.v.x * dt; s.p.z -= s.v.z * dt; s.v.x *= -0.3; s.v.z *= -0.3; }
      this.mesh.setMatrixAt(i, _m.compose(s.p, s.q, _s.set(s.sx, s.sy, 1)));
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    for (let i = 0; i < this.cap; i++) { this.list[i] = null; this.mesh.setMatrixAt(i, ZERO); }
    this.mesh.count = 0; this.next = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
