// Halcyon Tower as a space the shared systems can work in. Mission 1's combat, AI, effects and gore were written
// against the airliner and its cabin; this object answers the same questions for the Tower Frame (TF), so they run
// here unchanged: an "airliner" whose frame is the identity, and a "cabin" with seven walkable levels instead of one
// deck. Each level has a 0.25 m collision grid (168 x 168 cells, Mission 1's cell values plus 5 = glass), a pathfinder,
// cover points and axis-aligned boxes for rounds; stairs, the pad stairs and the mezzanine stairs are nav links.
import * as THREE from 'three';
import { G } from '../../state.js';
import { Grid, CELL, raycastBoxes, gridLOS } from '../../physics/collision.js';
import { Pathfinder } from '../../ai/pathfinding.js';
import { HW } from './config.js';
import { impactSurface } from './physics/ballistics.js';

export const GLASS = HW.grid.GLASS;
const T = HW.tower, GR = HW.grid;
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();

/** Inside the tower's chamfered square footprint (with a margin)? */
export function inFootprint(x, z, m = 0) {
  const h = T.HALF - m;
  return Math.abs(x) <= h && Math.abs(z) <= h && Math.abs(x) + Math.abs(z) <= 2 * T.HALF - T.CHAMFER - m * 1.414;
}
/** Inside the helipad's octagon (22 m across) at the roof's centre? */
export function inPad(x, z, m = 0) {
  const a = T.PAD.across / 2 - m;
  return Math.abs(x) <= a && Math.abs(z) <= a && Math.abs(x) + Math.abs(z) <= a * 1.414;
}
const inRect = (r, x, z) => x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];

/** One walkable level: its floor and ceiling heights, grid, pathfinder, cover and round colliders. */
export class Level {
  constructor(space, id, o) {
    this.space = space; this.id = id;
    this.y = o.y; this.ceil = o.ceil ?? null; this.name = o.name || id.toUpperCase();
    this.area = o.area || ((x, z) => inFootprint(x, z));          // where this level's floor exists
    this.holes = o.holes || [];                                     // [x0, x1, z0, z1] gaps in the floor
    this.ceilArea = o.ceilArea || this.area;
    this.ceilHoles = o.ceilHoles || [];
    this.raised = [];                                               // { r: [x0, x1, z0, z1], y } platforms (bars, stage)
    this.floorSurface = o.floorSurface || 'plastic';
    this.outdoor = !!o.outdoor;
    this.grid = new Grid(GR.X0, GR.Z0, GR.COLS, GR.ROWS, GR.CELL);
    this.grid.data.fill(CELL.WALL);
    this.boxes = [];
    this.top = (this.ceil ?? this.y + 12);
    this.pf = null; this.cover = [];
    this.group = o.group || null;                                    // the visuals drawn only near the player
    this.links = [];
  }
  /** Mark a rectangle (TF x, z) with a cell value. */
  cells(x0, x1, z0, z1, v) { this.grid.fill(x0, x1, z0, z1, v); return this; }
  /** Walkable floor. */
  free(x0, x1, z0, z1) { return this.cells(x0, x1, z0, z1, CELL.FREE); }
  /**
   * Something solid standing on this level: grid cells (WALL for full height, LOW for cover) and a box for rounds.
   * h: height above the floor (or absolute top with opts.top); surface: what a round hitting it sounds and looks like.
   */
  solid(x0, x1, z0, z1, h, surface = 'plastic', cell = CELL.WALL, opts = {}) {
    const ya = opts.bottom ?? this.y, yb = opts.top ?? this.y + h;
    if (cell !== null) this.cells(x0, x1, z0, z1, cell);
    const b = { min: new THREE.Vector3(Math.min(x0, x1), ya, Math.min(z0, z1)), max: new THREE.Vector3(Math.max(x0, x1), yb, Math.max(z0, z1)), surface, kind: opts.kind || null, ref: opts.ref || null, enabled: true };
    this.boxes.push(b);
    this.top = Math.max(this.top, yb);
    return b;
  }
  /** A box for rounds only (no grid change): railings, ceiling details, stair stringers. */
  box(x0, x1, ya, yb, z0, z1, surface = 'plastic', opts = {}) { return this.solid(x0, x1, z0, z1, 0, surface, null, Object.assign({ bottom: ya, top: yb }, opts)); }
  raise(x0, x1, z0, z1, y) { this.raised.push({ r: [x0, x1, z0, z1], y }); }
  hasFloor(x, z) {
    if (!this.area(x, z)) return false;
    for (const h of this.holes) if (inRect(h, x, z)) return false;
    return true;
  }
  hasCeil(x, z) {
    if (this.ceil === null || !this.ceilArea(x, z)) return false;
    for (const h of this.ceilHoles) if (inRect(h, x, z)) return false;
    return true;
  }
  floorHeight(x, z) {
    for (const r of this.raised) if (inRect(r.r, x, z)) return r.y;
    return this.y;
  }
  /** After the layout: pathfinder and cover points (cells next to low cover or a wall corner, facing open floor). */
  finish() {
    this.pf = new Pathfinder(this.grid);
    const g = this.grid, cover = [];
    for (let r = 2; r < g.rows - 2; r += 3) for (let c = 2; c < g.cols - 2; c += 3) {
      if (!g.walkable(c, r)) continue;
      let low = 0, wall = 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const v = g.get(c + dc * 2, r + dr * 2);
        if (v === CELL.LOW || v === CELL.SEAT) low++; else if (v === CELL.WALL) wall++;
      }
      if (low || wall === 1) cover.push({ x: g.centreX(c), z: g.centreZ(r), kind: low ? 'low' : 'wall', taken: null });
    }
    this.cover = cover;
  }
}

/**
 * A nav link between two levels: a polyline of TF points with heights (a flight of stairs, a landing, the next flight)
 * and a walking width. Players and scripted characters walk it with their height taken from the line.
 */
export class Link {
  constructor(id, pts, width, from, to, o = {}) {
    this.id = id; this.pts = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])); this.w = width; this.from = from; this.to = to;
    this.lens = []; this.len = 0;
    for (let i = 1; i < this.pts.length; i++) { const L = Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z); this.lens.push(L); this.len += L; }
    this.blocked = o.blocked || null;      // a reason the way is shut (the rigged stairs below floor 60)
    this.kind = o.kind || 'stairs';
    // the plan box (widened by half the walking width) and the lowest point: floorAt skips a link the point is
    // outside of before projecting onto it
    const h = width / 2;
    this.box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y0: Infinity };
    for (const p of this.pts) {
      const b = this.box;
      b.x0 = Math.min(b.x0, p.x - h); b.x1 = Math.max(b.x1, p.x + h); b.z0 = Math.min(b.z0, p.z - h); b.z1 = Math.max(b.z1, p.z + h);
      b.y0 = Math.min(b.y0, p.y);
    }
  }
  /** Closest point on the plan polyline: { s (distance along), lat (sideways), y, dir (plan, unit) }. */
  project(x, z, out = {}) {
    let best = 1e9, acc = 0;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i], L = this.lens[i - 1];
      const ux = (b.x - a.x) / (L || 1), uz = (b.z - a.z) / (L || 1);
      const t = Math.max(0, Math.min(L, (x - a.x) * ux + (z - a.z) * uz));
      const px = a.x + ux * t, pz = a.z + uz * t, d = Math.hypot(x - px, z - pz);
      if (d < best) {
        best = d; out.s = acc + t; out.lat = (x - px) * -uz + (z - pz) * ux; out.y = a.y + (b.y - a.y) * (L ? t / L : 0);
        out.dx = ux; out.dz = uz; out.px = px; out.pz = pz; out.seg = i - 1;
      }
      acc += L;
    }
    out.d = best;
    return out;
  }
  /** Point at distance s along (TF), with its height. */
  at(s, out = new THREE.Vector3()) {
    let acc = 0;
    for (let i = 1; i < this.pts.length; i++) {
      const L = this.lens[i - 1];
      if (s <= acc + L || i === this.pts.length - 1) {
        const k = L ? Math.max(0, Math.min(1, (s - acc) / L)) : 0;
        return out.lerpVectors(this.pts[i - 1], this.pts[i], k);
      }
      acc += L;
    }
    return out.copy(this.pts[this.pts.length - 1]);
  }
}

export class TowerSpace {
  constructor(root) {
    this.group = root;
    this.levels = {}; this.order = [];
    this.links = [];
    this.glass = null;                    // the GlassSystem (panes, cracks, shards) once built
    this.paneSpecs = [];                  // interior panes registered while the floors are built (the glass system takes them)
    this.solids = [];                     // boxes outside any level (the lower tower, the mast)
    this.movers = [];                     // things that move and stop rounds (the Corsair's hull, its tail rotor): { enabled, raycast, onHit }
    this.active = true;
    this.mode = 'lit';                    // 'lit' | 'dark' (power cut: 10% red emergency light)
    this.curtains = []; this.lavs = {}; this.seats = [];
    this.strobeOn = false;
    this.localLevel = null;
    this._hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
  }

  // ---------------------------------------------------------------- the frame: TF is the scene's own frame
  toWorld(v, out = new THREE.Vector3()) { return out.copy(v); }
  toLocal(v, out = new THREE.Vector3()) { return out.copy(v); }
  dirToWorld(v, out = new THREE.Vector3()) { return out.copy(v); }
  dirToLocal(v, out = new THREE.Vector3()) { return out.copy(v); }
  setHatch() {}
  setActive(on) { this.active = on; }
  reset() {}
  section() { return { cy: 0, r: 1e6 }; }
  windowAt() { return false; }

  // ---------------------------------------------------------------- building the layout
  addLevel(id, o) { const L = new Level(this, id, o); this.levels[id] = L; this.order.push(L); this.order.sort((a, b) => b.y - a.y); return L; }
  level(id) { return this.levels[id]; }
  link(id, pts, width, from, to, o) {
    const l = new Link(id, pts, width, from, to, o);
    this.links.push(l);
    this.levels[from].links.push(l); this.levels[to].links.push(l);
    return l;
  }
  solid(min, max, surface = 'plastic') { const b = { min: new THREE.Vector3(...min), max: new THREE.Vector3(...max), surface, enabled: true }; this.solids.push(b); return b; }
  /**
   * An interior glass pane (the glass system builds it): { id, kind ('temp' tempered | 'floor' glass floor), centre,
   * normal, up (in the pane), w, h, level, cells ({ level, r: [x0, x1, z0, z1] }: grid cells that open when it breaks) }.
   */
  addPane(spec) { this.paneSpecs.push(spec); return spec; }
  finish() { for (const L of this.order) L.finish(); }

  // ---------------------------------------------------------------- where things are
  /** The level a point stands on: the highest floor at or below it (0.6 m of slack for steps and raised platforms). */
  levelAt(x, y, z) {
    for (const L of this.order) if (L.y <= y + 0.6 && L.hasFloor(x, z)) return L;
    return null;
  }
  /** The height of the floor under a point (raised platforms and stair links included); far below the street outside. */
  floorAt(x, y, z) {
    let best = HW.frame.STREET_Y;
    for (const L of this.order) {
      if (L.y > y + 0.6 || !L.hasFloor(x, z)) continue;
      best = Math.max(best, L.floorHeight(x, z));
      break;
    }
    for (const l of this.links) {
      const b = l.box;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || b.y0 > y + 0.6) continue;
      const pr = l.project(x, z, _lp);
      if (pr.d < l.w / 2 && pr.y <= y + 0.6 && pr.y > best) best = pr.y;
    }
    return best;
  }
  ceilAt(x, y, z) {
    let best = 1e4;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const L = this.order[i];
      if (L.ceil === null || L.ceil < y || !L.hasCeil(x, z)) continue;
      best = Math.min(best, L.ceil);
      break;
    }
    // the next floor up is a ceiling too
    for (let i = this.order.length - 1; i >= 0; i--) { const L = this.order[i]; if (L.y > y + 0.05 && L.hasFloor(x, z)) { best = Math.min(best, L.y - 0.3); break; } }
    return best;
  }
  /** The collision grid of the level at height y (the local player's level when y is not given). */
  gridAt(y) {
    if (y === undefined) return (this.localLevel || this.order[0]).grid;
    let best = null, bd = 1e9;
    for (const L of this.order) { const d = y - L.y; if (d > -0.6 && d < bd) { bd = d; best = L; } }
    return (best || this.order[this.order.length - 1]).grid;
  }
  get grid() { return this.gridAt(); }
  get crewGrid() { return this.gridAt(); }
  zoneAt(p) { const L = this.levelAt(p.x, p.y, p.z); return L ? L.id : 'outside'; }

  // ---------------------------------------------------------------- rounds and sight
  /**
   * A round (or a sight line) from ro along unit rd (TF): level floors and ceilings (with their openings), every box,
   * the curtain wall's panes and spandrels, the lower tower, and the movers (a mover's raycast(ro, rd, maxT, out)
   * answers { t, normal, surface }). Returns out = { t, point, normal, surface, pane, box, mover } or null.
   * opts.skipGlass: glass does not stop it (sight lines); opts.only: limit to levels whose span the ray could reach.
   */
  raycast(ro, rd, maxT, out = {}, opts = {}) {
    let bestT = maxT, surface = null, pane = null, box = null, mover = null;
    out.normal = out.normal || new THREE.Vector3(); out.point = out.point || new THREE.Vector3(); out.curtains = out.curtains || []; out.curtains.length = 0;
    const y0 = ro.y, y1 = ro.y + rd.y * maxT, ylo = Math.min(y0, y1) - 0.5, yhi = Math.max(y0, y1) + 0.5;
    for (const L of this.order) {
      // floor seen from above, ceiling from below
      if (rd.y < -1e-6 && L.y >= ylo && L.y <= yhi) {
        const t = (L.y - ro.y) / rd.y;
        if (t > 1e-4 && t < bestT) { const x = ro.x + rd.x * t, z = ro.z + rd.z * t; if (L.hasFloor(x, z)) { bestT = t; surface = L.floorSurface; out.normal.set(0, 1, 0); pane = null; box = null; } }
      }
      if (rd.y > 1e-6 && L.ceil !== null && L.ceil >= ylo && L.ceil <= yhi) {
        const t = (L.ceil - ro.y) / rd.y;
        if (t > 1e-4 && t < bestT) { const x = ro.x + rd.x * t, z = ro.z + rd.z * t; if (L.hasCeil(x, z)) { bestT = t; surface = 'plastic'; out.normal.set(0, -1, 0); pane = null; box = null; } }
      }
      // the underside of a floor slab, seen from the level below (the plenum above a ceiling)
      if (rd.y > 1e-6 && L.y - 0.3 >= ylo && L.y - 0.3 <= yhi) {
        const t = (L.y - 0.3 - ro.y) / rd.y;
        if (t > 1e-4 && t < bestT) { const x = ro.x + rd.x * t, z = ro.z + rd.z * t; if (L.hasFloor(x, z)) { bestT = t; surface = 'plastic'; out.normal.set(0, -1, 0); pane = null; box = null; } }
      }
      if (L.top < ylo || L.y - 0.5 > yhi || !L.boxes.length) continue;
      const hb = raycastBoxes(L.boxes, ro, rd, bestT);
      if (hb && hb.t > 1e-4 && hb.t < bestT) { bestT = hb.t; surface = hb.box.surface; out.normal.copy(hb.normal); pane = null; box = hb.box; }
    }
    if (this.solids.length) {
      const hb = raycastBoxes(this.solids, ro, rd, bestT);
      if (hb && hb.t > 1e-4 && hb.t < bestT) { bestT = hb.t; surface = hb.box.surface; out.normal.copy(hb.normal); pane = null; box = hb.box; }
    }
    if (this.glass) {
      const gh = this.glass.raycast(ro, rd, bestT, opts.skipGlass);
      if (gh && gh.t < bestT) { bestT = gh.t; surface = gh.surface; out.normal.copy(gh.normal); pane = gh.pane; box = null; }
    }
    for (const m of this.movers) {
      if (!m.enabled) continue;
      const mh = m.raycast(ro, rd, bestT, _mh);
      if (mh && mh.t > 1e-4 && mh.t < bestT) { bestT = mh.t; surface = mh.surface; out.normal.copy(mh.normal); pane = null; box = null; mover = m; }
    }
    if (!surface) return null;
    out.t = bestT; out.surface = surface; out.pane = pane; out.box = box; out.mover = mover;
    out.point.copy(ro).addScaledVector(rd, bestT);
    return out;
  }
  /** Clear line between two points? Glass does not block sight; walls, floors and cover do. */
  los(a, b) {
    _d.subVectors(b, a);
    const L = _d.length();
    if (L < 1e-4) return true;
    _d.multiplyScalar(1 / L);
    return !this.raycast(a, _d, L - 0.02, this._hit, { skipGlass: true });
  }
  /** A round reaching a pane: crack it or open it (the glass system decides). Returns { damage, spread } to carry on, or null. */
  throughGlass(env, dir, o, p) {
    if (!this.glass || !env.pane) return null;
    return this.glass.hit(env.pane, env.point, dir, o, p);
  }
  /**
   * A round stopping on a surface (Mission 1's combat asks first): the tower's own surfaces (a fixed pane, a spandrel,
   * steel) get the effect they look like; true when done here.
   */
  onSurfaceHit(env, dir, o, p) {
    if (env.mover && env.mover.onHit && env.mover.onHit(env, dir, o, p)) return true;
    const s = impactSurface(env.surface);
    if (s === env.surface || !G.fx) return false;
    G.fx.impact(env.point.clone(), env.normal.clone(), s, dir.clone());
    return true;
  }

  // ---------------------------------------------------------------- ragdoll and gib collision
  /** Keep a point (with radius r) out of walls and above the floor under it; true when it moved. */
  collide(pos, r) {
    let moved = false;
    const fy = this.floorAt(pos.x, pos.y + r, pos.z);
    if (pos.y - r < fy && fy - (pos.y - r) < 0.6) { pos.y = fy + r; moved = true; }
    const cy = this.ceilAt(pos.x, pos.y, pos.z);
    if (pos.y + r > cy) { pos.y = cy - r; moved = true; }
    const L = this.levelAt(pos.x, pos.y, pos.z);
    if (!L) return moved;
    const g = L.grid, c = g.col(pos.x), w = g.row(pos.z);
    if (!g.inside(c, w)) return moved;
    const v = g.data[w * g.cols + c];
    if (v === CELL.FREE || v === CELL.CURTAIN) return moved;
    if (v === GLASS && this.glass && this.glass.openAt(pos.x, pos.y, pos.z)) return moved;   // a blown pane: out you go
    const top = v === CELL.WALL || v === GLASS ? 99 : L.y + (v === CELL.SEAT ? 0.55 : 0.95);
    if (pos.y - r >= top) return moved;
    if (top < 50 && top - (pos.y - r) < 0.22) { pos.y = top + r; return true; }
    let best = null, bd = 1e9;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cc = c + dc, rr = w + dr;
      if (!g.inside(cc, rr)) continue;
      const vv = g.data[rr * g.cols + cc];
      if (vv !== CELL.FREE && vv !== CELL.CURTAIN) continue;
      const fx = dc ? g.x0 + (dc > 0 ? (c + 1) * g.cell : c * g.cell) : pos.x;
      const fz = dr ? g.z0 + (dr > 0 ? (w + 1) * g.cell : w * g.cell) : pos.z;
      const d = Math.abs(fx - pos.x) + Math.abs(fz - pos.z);
      if (d < bd) { bd = d; best = [fx + dc * 0.01, fz + dr * 0.01]; }
    }
    if (best) { pos.x = best[0]; pos.z = best[1]; return true; }
    return moved;
  }

  /** Line of sight on the floor plan of one level (low cover blocks when asked). */
  planLOS(level, ax, az, bx, bz, low = false) { return gridLOS(level.grid, ax, az, bx, bz, low); }

  dispose() {
    if (this.glass) this.glass.dispose();
    this.levels = {}; this.order.length = 0; this.links.length = 0; this.solids.length = 0; this.paneSpecs.length = 0; this.movers.length = 0; this.glass = null;
  }
}
const _lp = {};
const _mh = { t: 0, normal: new THREE.Vector3(), surface: null };
export { CELL };
