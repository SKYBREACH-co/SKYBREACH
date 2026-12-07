// A* on the cabin collision grid (8-connected, octile heuristic, no corner cutting) with string-pull smoothing,
// path distances for hearing, the nearest walkable cell, and the cover points the hijackers use.
import { CELL, gridLOS } from '../physics/collision.js';
import { BREACH_POINTS } from '../config.js';
import { MONUMENTS, BULKHEADS, AISLE_X } from '../models/cabin.js';

const SQ2 = Math.SQRT2;
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQ2], [1, -1, SQ2], [-1, 1, SQ2], [-1, -1, SQ2]];

/** A binary min-heap of node indices keyed by an external score array (lazy deletion: stale entries are skipped). */
class Heap {
  constructor(n) { this.a = new Int32Array(n * 4); this.k = new Float32Array(n * 4); this.n = 0; }
  clear() { this.n = 0; }
  push(i, key) {
    if (this.n >= this.a.length) { const a = new Int32Array(this.a.length * 2), k = new Float32Array(this.k.length * 2); a.set(this.a); k.set(this.k); this.a = a; this.k = k; }
    let j = this.n++;
    const A = this.a, K = this.k;
    while (j > 0) { const p = (j - 1) >> 1; if (K[p] <= key) break; A[j] = A[p]; K[j] = K[p]; j = p; }
    A[j] = i; K[j] = key;
  }
  pop() {
    const A = this.a, K = this.k, top = A[0];
    const li = A[--this.n], lk = K[this.n];
    let j = 0;
    for (;;) {
      let c = j * 2 + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && K[c + 1] < K[c]) c++;
      if (K[c] >= lk) break;
      A[j] = A[c]; K[j] = K[c]; j = c;
    }
    A[j] = li; K[j] = lk;
    return top;
  }
}

export class Pathfinder {
  constructor(grid) {
    this.grid = grid;
    const N = grid.cols * grid.rows;
    this.g = new Float32Array(N);
    this.parent = new Int32Array(N);
    this.seen = new Uint32Array(N);
    this.closed = new Uint32Array(N);
    this.gen = 0;
    this.heap = new Heap(N);
    this.radius = 0.16;           // body clearance used by smoothing
  }
  ok(c, r) { return this.grid.walkable(c, r); }

  /** The walkable cell nearest (x, z) within `maxR` cells, as [c, r], or null. */
  nearest(x, z, maxR = 8) {
    const g = this.grid, c0 = g.col(x), r0 = g.row(z);
    if (this.ok(c0, r0)) return [c0, r0];
    let best = null, bd = 1e9;
    for (let R = 1; R <= maxR; R++) {
      for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== R) continue;
        const c = c0 + dc, r = r0 + dr;
        if (!this.ok(c, r)) continue;
        const d = (g.centreX(c) - x) ** 2 + (g.centreZ(r) - z) ** 2;
        if (d < bd) { bd = d; best = [c, r]; }
      }
      if (best) return best;
    }
    return null;
  }

  /** Raw A*: returns the goal cell index with parents filled, or -1. Cost is in metres. */
  search(sc, sr, gc, gr, maxCost = Infinity) {
    const g = this.grid, cols = g.cols, cell = g.cell;
    const gen = ++this.gen;
    if (gen === 0xFFFFFFFF) { this.seen.fill(0); this.closed.fill(0); this.gen = 1; }
    const G_ = this.g, P = this.parent, S = this.seen, C = this.closed, H = this.heap;
    const start = sr * cols + sc, goal = gr * cols + gc;
    H.clear();
    G_[start] = 0; P[start] = -1; S[start] = this.gen;
    const h = (c, r) => { const dx = Math.abs(c - gc), dz = Math.abs(r - gr); return (Math.max(dx, dz) + (SQ2 - 1) * Math.min(dx, dz)) * cell; };
    H.push(start, h(sc, sr));
    while (H.n) {
      const i = H.pop();
      if (C[i] === this.gen) continue;
      C[i] = this.gen;
      if (i === goal) return i;
      const c = i % cols, r = (i - c) / cols, gi = G_[i];
      if (gi > maxCost) return -1;
      for (const [dc, dr, w] of NB) {
        const nc = c + dc, nr = r + dr;
        if (!this.ok(nc, nr)) continue;
        // no corner cutting: both orthogonal neighbours must be walkable for a diagonal step
        if (dc && dr && (!this.ok(c + dc, r) || !this.ok(c, r + dr))) continue;
        const j = nr * cols + nc;
        if (C[j] === this.gen) continue;
        const ng = gi + w * cell;
        if (S[j] === this.gen && ng >= G_[j]) continue;
        S[j] = this.gen; G_[j] = ng; P[j] = i;
        H.push(j, ng + h(nc, nr));
      }
    }
    return -1;
  }

  /** Straight walk from a to b keeps `radius` clear of blocked cells? */
  clear(ax, az, bx, bz) {
    const g = this.grid, dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 1e-4) return true;
    const n = Math.ceil(L / 0.08), px = -dz / L * this.radius, pz = dx / L * this.radius;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = ax + dx * t, z = az + dz * t;
      if (!this.ok(g.col(x), g.row(z)) || !this.ok(g.col(x + px), g.row(z + pz)) || !this.ok(g.col(x - px), g.row(z - pz))) return false;
    }
    return true;
  }

  /**
   * A smoothed path from (ax, az) to (bx, bz): { points: [{ x, z }], length } (points exclude the start), or null.
   * opts.maxCost bails out early (metres).
   */
  find(ax, az, bx, bz, opts = {}) {
    const g = this.grid;
    const s = this.nearest(ax, az), e = this.nearest(bx, bz);
    if (!s || !e) return null;
    const goal = this.search(s[0], s[1], e[0], e[1], opts.maxCost ?? Infinity);
    if (goal < 0) return null;
    const cells = [];
    for (let i = goal; i >= 0; i = this.parent[i]) cells.push(i);
    cells.reverse();
    const raw = cells.map((i) => { const c = i % g.cols; return { x: g.centreX(c), z: g.centreZ((i - c) / g.cols) }; });
    // the exact goal if it is walkable, else the goal cell's centre
    const endWalk = this.ok(g.col(bx), g.row(bz));
    raw[raw.length - 1] = endWalk ? { x: bx, z: bz } : raw[raw.length - 1];
    // string pulling: from each anchor, jump to the farthest point still in a clear straight line
    const pts = [];
    let ax0 = ax, az0 = az, i = 0;
    if (!this.ok(g.col(ax), g.row(az))) { ax0 = raw[0].x; az0 = raw[0].z; pts.push(raw[0]); i = 0; }
    while (i < raw.length - 1) {
      let j = raw.length - 1;
      while (j > i + 1 && !this.clear(ax0, az0, raw[j].x, raw[j].z)) j--;
      pts.push(raw[j]);
      ax0 = raw[j].x; az0 = raw[j].z; i = j;
    }
    if (!pts.length) pts.push(raw[raw.length - 1]);
    let length = 0, px = ax, pz = az;
    for (const p of pts) { length += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; }
    return { points: pts, length };
  }

  /** Walking distance in metres (A* cost), or Infinity beyond maxCost or when unreachable. */
  distance(ax, az, bx, bz, maxCost = Infinity) {
    const s = this.nearest(ax, az, 4), e = this.nearest(bx, bz, 4);
    if (!s || !e) return Infinity;
    const goal = this.search(s[0], s[1], e[0], e[1], maxCost);
    return goal < 0 ? Infinity : this.g[goal];
  }
}

/**
 * Hand-placed cover (Level layout data): both sides of both aisles at every breach point, every galley cart, every
 * lavatory doorframe and every business pod shell. Each is { x, z, kind: 'full' | 'low' }.
 */
export function buildCoverPoints(grid, cabin) {
  const out = [];
  const add = (x, z, kind) => {
    const c = grid.col(x), r = grid.row(z);
    if (!grid.walkable(c, r)) return;
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.3)) return;
    out.push({ x, z, kind, taken: null });
  };
  for (const bp of BREACH_POINTS) {
    if (!bp.curtainZ) continue;
    const ax = bp.id === 'B6' || bp.id === 'B7' ? AISLE_X.business : AISLE_X.economy;
    for (const sx of [-1, 1]) for (const dz of [-0.4, 0.4]) add(sx * ax, bp.curtainZ + dz, 'full');
  }
  for (const m of MONUMENTS) {
    const cx = (m.x[0] + m.x[1]) / 2, cz = (m.z[0] + m.z[1]) / 2;
    if (m.kind === 'cart' || m.kind === 'galleyLow') {
      // the walkable faces of a low block
      add(cx, m.z[0] - 0.3, 'low'); add(cx, m.z[1] + 0.3, 'low');
      add(m.x[0] - 0.3, cz, 'low'); add(m.x[1] + 0.3, cz, 'low');
    } else if (m.kind === 'lav') {
      const fx = m.door > 0 ? m.x[1] + 0.3 : m.x[0] - 0.3;
      add(fx, m.z[0] + 0.15, 'full'); add(fx, m.z[1] - 0.15, 'full');
    }
  }
  for (const s of cabin.seats) if (s.cls === 'business') {
    const ax = Math.sign(s.x) * AISLE_X.business;
    if (Math.abs(s.x) > 1.5 || Math.abs(s.x) < 0.6) add(ax, s.z + 0.95, 'low');
  }
  for (const id in BULKHEADS) {
    const b = BULKHEADS[id];
    const ax = b.aisle === 'business' ? AISLE_X.business : AISLE_X.economy;
    for (const sx of [-1, 1]) for (const dz of [-0.35, 0.35]) add(sx * ax, b.z + dz, 'full');
  }
  return out;
}

/** Does standing at (x, z) and crouching hide you from a threat at (tx, tz)? Returns { hidden, canShoot }. */
export function coverFrom(grid, x, z, tx, tz) {
  const canShoot = gridLOS(grid, tx, tz, x, z, false);
  const hidden = !gridLOS(grid, tx, tz, x, z, true);
  return { hidden, canShoot };
}

export { CELL };
