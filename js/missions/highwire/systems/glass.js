// The tower's breakable glass (New physics: Breakable glass; Gore additions: blood on glass). It holds every pane on
// the real floors' curtain wall (laminated on the south face of floor 60 and every face of floors 61 to 63, fixed
// elsewhere), and the interior panes the floors registered while they were built: the Sky Lounge's tempered
// balustrades, bar rails and bar screens, and its glass floors.
//  - Ray tests for the TowerSpace: the curtain wall by its octagon (spandrels solid, open panes and ragged holes let
//    rounds through), then the interior panes one by one. Sight lines see through all glass.
//  - Rounds: a laminated pane takes a hole with spider-web cracks, and 6 hits within 0.3 m open a ragged hole; tempered
//    glass shatters into 60 to 120 cube shards; the glass floor cracks but never breaks. A round that goes on through
//    keeps x0.8 of its damage and gains 0.5 degrees of spread.
//  - A frame charge (blow) tears a laminated pane into 8 to 14 large pieces that sag, fall and break up.
//  - Blood on glass: a splat, and on Full three drips growing 0.6 m over 4 s; a ragdoll hitting tempered glass above
//    3 m/s breaks it and leaves smeared shards in the frame (slower, the glass holds it).
//  - Open exterior panes: rain sprays 3 m into the room, papers and napkins fly, the drapes beside them flap and the
//    wind roars.
// Events: glass:crack { pane, state: 'crack', point, by } and glass:open { pane, state: 'open', kind ('hole' |
// 'shatter' | 'blown'), point, by }. apply() replays one from another player.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { HW } from '../config.js';
import { clamp } from '../../../utils.js';
import { BAG } from '../models/kit.js';
import { CELL } from '../space.js';
import { FLOORS, outline, glassMaterial } from '../models/tower.js';
import { GlassPane, CrackAtlas, ShardPool, BigShards, Papers } from '../physics/glass.js';

const GL = HW.glass, T = HW.tower, PANE_H = T.FLOOR_H - T.SPANDREL_H;
const FACE_NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4(), _v4 = new THREE.Vector4(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Vector3();
const _uv = {}, _cl = {};
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (r) => r[0] + Math.floor(Math.random() * (r[1] - r[0] + 1));
const SMEAR = new THREE.Color('#7a1010');
/** The overlays' light level: the lit floors, and the power cut's red emergency light. */
const CRACK_LIGHT = { lit: 0.7, dark: 0.22 };

/** The crack overlay alone, for panes whose glass is drawn elsewhere (the glass floors, tempered panes with blood). */
function overlayMaterial(atlas, light) {
  return BAG.add(new THREE.ShaderMaterial({
    uniforms: { uCracks: { value: atlas }, uCrackLight: light },
    vertexShader: 'attribute vec4 aSlot;\nvarying vec2 vUv;\nvoid main() {\n  vUv = aSlot.xy + (position.xy + 0.5) * aSlot.zw;\n  vec4 p = vec4(position, 1.0);\n' +
      '  #ifdef USE_INSTANCING\n  p = instanceMatrix * p;\n  #endif\n  gl_Position = projectionMatrix * modelViewMatrix * p;\n}',
    fragmentShader: 'uniform sampler2D uCracks;\nuniform float uCrackLight;\nvarying vec2 vUv;\nvoid main() {\n  vec4 ov = texture2D(uCracks, vUv);\n' +
      '  if (ov.a < 0.02 || ov.b - max(ov.r, ov.g) > 0.5) discard;\n  gl_FragColor = vec4(ov.rgb * uCrackLight, ov.a);\n  #include <colorspace_fragment>\n}',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }));
}

/**
 * Floor-length drapes at the Sky Lounge's breakable windows (the mezzanine's and the south hall's), one at each pane's
 * left fin. Wind through a nearby open pane makes them billow into the room and flap (in the vertex shader).
 */
class Drapes {
  constructor(parent, space, panes) {
    const D = GL.DRAPES, list = [];
    for (const p of panes) {
      if (p.kind !== 'lam' || !(p.level === 'f61' || (p.level === 'f60' && FACE_NAMES[p.face] === 'S'))) continue;
      const top = p.centre.y + p.h / 2 - 0.05, bottom = p.centre.y - p.h / 2;
      p.world(-p.w / 2, 0, _p).addScaledVector(p.normal, -0.6);
      const fy = space.floorAt(_p.x, top, _p.z);
      if (Math.abs(fy - bottom) > 0.7) continue;            // over the hall's void: no floor for a drape to hang to
      const pos = p.world(-p.w / 2, 0).addScaledVector(p.normal, -D.INSET).setY(top);
      const len = top - fy - 0.03;
      list.push({ pane: p, pos, len, mid: pos.clone().setY(top - len / 2), wind: 0 });
    }
    this.list = list;
    this.time = { value: 0 };
    if (!list.length) { this.mesh = null; return; }
    const geo = BAG.add(new THREE.PlaneGeometry(1, 1, 8, 14));
    // pleats, hanging down from y = 0
    const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { P.setY(i, P.getY(i) - 0.5); P.setZ(i, Math.sin((P.getX(i) + 0.5) * Math.PI * 4) * D.PLEAT); }
    geo.computeVertexNormals();
    geo.setAttribute('aWind', new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from(list, () => Math.random() * 6.3), 1));
    const mat = BAG.add(new THREE.MeshStandardMaterial({ color: D.COLOUR, roughness: 0.86, metalness: 0, side: THREE.DoubleSide }));
    const time = this.time;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = 'attribute float aWind;\nattribute float aPhase;\nuniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'float dk = clamp(-position.y, 0.0, 1.0), dw = aWind * dk;',
        '// billowing into the room (local +z), flapping side to side, rippling',
        'transformed.z += dw * (0.4 + 0.25 * sin(uTime * 4.1 + aPhase + position.y * 3.0));',
        'transformed.x += dw * 0.35 * sin(uTime * 6.3 + aPhase * 1.7 + position.y * 5.0);',
        'transformed.z += aWind * dk * 0.05 * sin(uTime * 11.0 + position.x * 9.0 + aPhase);'
      ].join('\n'));
    };
    mat.customProgramCacheKey = () => 'hwDrape';
    this.mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), z = new THREE.Vector3();
    list.forEach((d, i) => {
      z.copy(d.pane.normal).negate();
      m.makeBasis(d.pane.ax, UP, z).scale(_v.set(D.W, d.len, 1)).setPosition(d.pos);
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.name = 'drapes'; this.mesh.frustumCulled = false; this.mesh.castShadow = false;
    parent.add(this.mesh);
  }
  /** Each drape's wind from the open panes near it (gust: the storm's gust 0..1); slow motion slows the flapping. */
  update(realDt, open, gust) {
    if (!this.mesh) return;
    realDt *= G.timeScale;
    this.time.value += realDt;
    const D = GL.DRAPES, A = this.mesh.geometry.attributes.aWind;
    let changed = false;
    for (let i = 0; i < this.list.length; i++) {
      const d = this.list[i];
      let target = 0;
      for (const p of open) {
        const dist = d.mid.distanceTo(p.centre);
        if (dist < D.RANGE) target = Math.max(target, 1 - dist / D.RANGE);
      }
      target *= 0.75 + 0.5 * gust;
      if (!target && !d.wind) continue;
      d.wind += (target - d.wind) * Math.min(1, realDt * 2.5);
      if (d.wind < 0.002 && !target) d.wind = 0;
      A.array[i] = d.wind; changed = true;
    }
    if (changed) A.needsUpdate = true;
  }
  reset() {
    if (!this.mesh) return;
    for (const d of this.list) d.wind = 0;
    this.mesh.geometry.attributes.aWind.array.fill(0);
    this.mesh.geometry.attributes.aWind.needsUpdate = true;
  }
}

export class GlassSystem {
  /**
   * space: the TowerSpace (its paneSpecs are the interior panes); exterior: buildTowerExterior's result (panes and the
   * instanced glass); root: the mission's scene root; renderer: for the atlas uploads; quality: 'low' halves the atlas.
   */
  constructor(space, exterior, root, renderer, quality) {
    this.space = space;
    this.group = new THREE.Group(); this.group.name = 'glass';
    root.add(this.group);
    this.atlas = new CrackAtlas(renderer, quality === 'low');
    this.atlas.init();
    this.shards = new ShardPool(this.group, space);
    this.big = new BigShards(this.group, space, this.shards);
    this.papers = new Papers(this.group, space);
    this.panes = []; this.byId = new Map();
    this.time = 0; this.dripT = 0; this.paperT = 0; this.sprayAcc = 0; this.uploadAt = 0;
    this.sfxAt = {};
    this.open = [];                       // open exterior panes: the wind comes in
    // ---- the curtain wall
    this.extMesh = exterior.glassMesh;
    this.extRest = exterior.glassMesh.instanceMatrix.array.slice();
    this.buildFacade(exterior.panes);
    this.drapes = new Drapes(this.group, space, this.panes);
    // ---- the interior panes
    this.inner = []; this.temps = [];
    for (const spec of space.paneSpecs) this.addInner(spec);
    this.buildTempered();
    // ---- the overlays: damaged laminated panes (glass and overlay together), and the overlay alone
    this.light = { value: CRACK_LIGHT.lit };
    const dmat = glassMaterial({ atlas: this.atlas.tex });
    dmat.userData.crackLight = this.light;
    this.damaged = this.slotMesh(dmat, 'glassDamaged', 2);
    this.overlay = this.slotMesh(overlayMaterial(this.atlas.tex, this.light), 'glassOverlay', 4);
  }

  // ---------------------------------------------------------------- building
  add(pane) { this.panes.push(pane); this.byId.set(pane.id, pane); return pane; }
  /** The curtain wall's faces (their corners, directions and the cuts between panes) and its panes by floor, face, index. */
  buildFacade(list) {
    const corners = outline();
    this.faces = [];
    for (let f = 0; f < 8; f++) {
      const a = corners[f], b = corners[(f + 1) % 8], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
      this.faces.push({ ax: a[0], az: a[1], tx, tz, nx: tz, nz: -tx, len, cuts: [] });
    }
    this.floorY = FLOORS.map((F) => F[2]);
    this.grid = FLOORS.map(() => FACE_NAMES.map(() => []));
    for (const p of list) {
      const f = FACE_NAMES.indexOf(p.face), fi = FLOORS.findIndex((F) => F[1] === p.floor);
      const pane = this.add(new GlassPane({ id: p.id, kind: p.type, centre: p.centre, normal: p.normal, up: UP, w: p.w, h: p.h, level: p.level, exterior: true, floor: p.floor, face: f, idx: p.idx, instance: p.instance }));
      this.grid[fi][f][p.idx] = pane;
      if (fi === 0) {
        const F = this.faces[f];
        F.cuts[p.idx] = (p.centre.x - F.ax) * F.tx + (p.centre.z - F.az) * F.tz - p.w / 2;
      }
    }
    this.yTop = this.floorY[0] + T.FLOOR_H;
    this.yBottom = this.floorY[this.floorY.length - 1] - 0.3;
  }
  /** An interior pane registered with TowerSpace.addPane while the floors were built. */
  addInner(s) {
    const v3 = (a) => (a.isVector3 ? a : new THREE.Vector3(a[0], a[1], a[2]));
    const pane = this.add(new GlassPane({ id: s.id, kind: s.kind, centre: v3(s.centre), normal: v3(s.normal), up: v3(s.up), w: s.w, h: s.h, level: s.level, cells: s.cells || null }));
    if (pane.cells) {
      const L = this.space.level(pane.cells.level), g = L.grid, [x0, x1, z0, z1] = pane.cells.r;
      // what the cells hold while the pane is whole, to put back on a reset
      pane.cells.was = [];
      for (let r = g.row(z0); r <= g.row(z1); r++) for (let c = g.col(x0); c <= g.col(x1); c++) if (g.inside(c, r)) pane.cells.was.push(r * g.cols + c, g.data[r * g.cols + c]);
    }
    this.inner.push(pane);
    if (pane.kind === 'temp') this.temps.push(pane);
    return pane;
  }
  /** Every tempered pane in one instanced draw. */
  buildTempered() {
    const n = this.temps.length;
    this.tempMesh = null;
    if (!n) return;
    this.tempMesh = new THREE.InstancedMesh(BAG.add(new THREE.PlaneGeometry(1, 1)), glassMaterial({ outside: 0.28, inside: 0.28 }), n);
    this.temps.forEach((p, i) => { p.instance = i; this.tempMesh.setMatrixAt(i, p.matrix(_m)); });
    this.tempMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tempMesh.frustumCulled = false; this.tempMesh.renderOrder = 2; this.tempMesh.name = 'glassTempered';
    this.group.add(this.tempMesh);
    this.tempRest = this.tempMesh.instanceMatrix.array.slice();
  }
  /** One instance per atlas slot, each with its slot's place in the atlas. */
  slotMesh(material, name, order) {
    const n = this.atlas.slots, geo = BAG.add(new THREE.PlaneGeometry(1, 1));
    geo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.InstancedMesh(geo, material, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, ZERO);
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- what shows where
  setIntact(pane, on) {
    if (pane.exterior) {
      const m = this.extMesh, i = pane.instance;
      if (on) m.instanceMatrix.array.set(this.extRest.subarray(i * 16, i * 16 + 16), i * 16);
      else m.setMatrixAt(i, ZERO);
      m.instanceMatrix.needsUpdate = true;
    } else if (pane.kind === 'temp' && this.tempMesh) {
      const m = this.tempMesh, i = pane.instance;
      if (on) m.instanceMatrix.array.set(this.tempRest.subarray(i * 16, i * 16 + 16), i * 16);
      else m.setMatrixAt(i, ZERO);
      m.instanceMatrix.needsUpdate = true;
    }
  }
  /** A pane's slot drawn on the right mesh: laminated with its glass, the others as an overlay on their own glass. */
  showSlot(pane) {
    const s = pane.slot;
    if (s < 0) return;
    const lam = pane.kind === 'lam', mesh = lam ? this.damaged : this.overlay, other = lam ? this.overlay : this.damaged;
    mesh.setMatrixAt(s, pane.matrix(_m, lam ? 0 : 0.006 * pane.side));
    this.atlas.uv(s, _v4);
    mesh.geometry.attributes.aSlot.setXYZW(s, _v4.x, _v4.y, _v4.z, _v4.w);
    mesh.geometry.attributes.aSlot.needsUpdate = true;
    other.setMatrixAt(s, ZERO);
    mesh.instanceMatrix.needsUpdate = true; other.instanceMatrix.needsUpdate = true;
  }
  /**
   * A slot for a pane's overlay. With none free, the least recently marked pane without a hole or a running drip gives
   * up its slot (its cracks fade from view; its hits still count). False when nothing can be freed.
   */
  claim(pane) {
    pane.used = this.time;
    if (pane.slot >= 0) return true;
    const A = this.atlas;
    let s = A.owner.indexOf(null);
    if (s < 0) {
      let best = null;
      for (const o of A.owner) if (o && !o.holes.length && !o.dripping && (!best || o.used < best.used)) best = o;
      if (!best) return false;
      s = best.slot;
      this.release(best);
    }
    A.owner[s] = pane; pane.slot = s; pane.dirty = true;
    if (pane.kind === 'lam') this.setIntact(pane, false);
    this.showSlot(pane);
    return true;
  }
  release(pane) {
    const s = pane.slot;
    if (s < 0) return;
    this.atlas.owner[s] = null; pane.slot = -1; pane.dirty = false;
    this.damaged.setMatrixAt(s, ZERO); this.overlay.setMatrixAt(s, ZERO);
    this.damaged.instanceMatrix.needsUpdate = true; this.overlay.instanceMatrix.needsUpdate = true;
    if (pane.kind === 'lam' && pane.state !== 'open') this.setIntact(pane, true);
  }
  setCells(pane, open) {
    const c = pane.cells;
    if (!c) return;
    const g = this.space.level(c.level).grid;
    for (let k = 0; k < c.was.length; k += 2) g.data[c.was[k]] = open ? CELL.FREE : c.was[k + 1];
  }

  // ---------------------------------------------------------------- rays
  /**
   * The nearest glass, spandrel or fixed pane along a ray within maxT: { t, normal (facing the ray), pane, surface
   * ('glass' breakable, 'fixedGlass' stops rounds, 'metal' a spandrel), solid } or null. skip: sight lines (all glass
   * is see-through; spandrels still block).
   */
  raycast(ro, rd, maxT, skip = false) {
    const out = this._out || (this._out = { t: 0, normal: new THREE.Vector3(), pane: null, surface: null, solid: false });
    let best = maxT, hit = false;
    // the curtain wall: a ray crosses each face's plane at most once
    for (let f = 0; f < 8; f++) {
      const F = this.faces[f], dn = rd.x * F.nx + rd.z * F.nz;
      if (Math.abs(dn) < 1e-7) continue;
      const t = ((F.ax - ro.x) * F.nx + (F.az - ro.z) * F.nz) / dn;
      if (t <= 1e-4 || t >= best) continue;
      const y = ro.y + rd.y * t;
      if (y < this.yBottom || y > this.yTop) continue;
      const x = ro.x + rd.x * t, z = ro.z + rd.z * t, s = (x - F.ax) * F.tx + (z - F.az) * F.tz;
      if (s < 0 || s > F.len) continue;
      const fi = this.floorOf(y);
      let pane = null, surface = 'metal';
      if (fi >= 0 && y - this.floorY[fi] <= PANE_H) {
        pane = this.grid[fi][f][cutIndex(F.cuts, s)];
        if (!pane) continue;
        if (pane.kind === 'fixed') { if (skip) continue; surface = 'fixedGlass'; }
        else {
          if (pane.state === 'open') continue;
          if (pane.holes.length && pane.inHole(...uvOf(pane, x, y, z))) continue;
          if (skip) continue;
          surface = 'glass';
        }
      }
      best = t; hit = true;
      out.t = t; out.pane = surface === 'metal' ? null : pane; out.surface = surface; out.solid = surface !== 'glass';
      out.normal.set(F.nx, 0, F.nz);
      if (dn > 0) out.normal.negate();
    }
    // the interior panes (all see-through)
    if (!skip) {
      const y0 = ro.y, y1 = ro.y + rd.y * best, ylo = Math.min(y0, y1), yhi = Math.max(y0, y1);
      for (const p of this.inner) {
        if (p.state === 'open' || p.max.y < ylo || p.min.y > yhi) continue;
        const t = p.ray(ro, rd, best);
        if (t < 0) continue;
        best = t; hit = true;
        out.t = t; out.pane = p; out.surface = 'glass'; out.solid = false;
        out.normal.copy(p.normal);
        if (rd.dot(p.normal) > 0) out.normal.negate();
      }
    }
    return hit ? out : null;
  }
  floorOf(y) {
    for (let i = 0; i < this.floorY.length; i++) if (y >= this.floorY[i] && y < this.floorY[i] + T.FLOOR_H) return i;
    return -1;
  }
  /** Is (x, y, z) in the opening of a blown exterior pane (bodies and players pass through)? */
  openAt(x, y, z) {
    for (const p of this.open) {
      if (y < p.min.y - 0.3 || y > p.max.y + 0.3) continue;
      p.local(_p.set(x, y, z), _uv);
      if (Math.abs(_uv.u) <= p.w / 2 && Math.abs(_uv.n) < 0.6) return true;
    }
    return false;
  }
  /** The exterior pane at a point on the glass line (for charges and the rappel). */
  paneAt(x, y, z) {
    let best = null, bd = 0.8;
    for (let f = 0; f < 8; f++) {
      const F = this.faces[f], d = Math.abs((x - F.ax) * F.nx + (z - F.az) * F.nz), s = (x - F.ax) * F.tx + (z - F.az) * F.tz;
      if (d >= bd || s < 0 || s > F.len) continue;
      const fi = this.floorOf(y);
      if (fi < 0) continue;
      const p = this.grid[fi][f][cutIndex(F.cuts, s)];
      if (p) { best = p; bd = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- rounds
  /**
   * A round reaching a pane (from the space's throughGlass): o { weapon, damage }, p the shooter ({ id }). Returns
   * { damage, spread } (the multiplier and extra degrees) when the round goes on, or null when the glass stops it.
   */
  hit(pane, point, dir, o, p) {
    const by = p && p.id ? p.id : null;
    if (pane.kind === 'lam') { this.crack(pane, point, dir, by); return { damage: GL.THROUGH_DAMAGE, spread: GL.THROUGH_SPREAD }; }
    if (pane.kind === 'temp') { this.shatter(pane, point, dir, by); return { damage: GL.THROUGH_DAMAGE, spread: GL.THROUGH_SPREAD }; }
    if (pane.kind === 'floor') { this.scuff(pane, point, dir, by); return null; }
    return null;
  }
  /** A laminated pane takes a round: a hole and its spider web; six within 0.3 m open a ragged hole. */
  crack(pane, point, dir, by, remote = false) {
    if (pane.state === 'open') return;
    pane.local(point, _uv);
    pane.hits.push({ u: _uv.u, v: _uv.v, spent: false });
    pane.marks.push({ type: 'hit', u: _uv.u, v: _uv.v, seed: (Math.random() * 4294967296) >>> 0 });
    if (pane.state === 'whole') pane.state = 'cracked';
    this.impact(pane, point, dir);
    this.sfx('hwGlassCrack', point, 0.8, 0.02);
    pane.cluster(_uv.u, _uv.v, GL.LAM.cluster, _cl);
    if (_cl.n >= GL.LAM.hitsToOpen && !pane.inHole(_cl.u, _cl.v)) this.holeAt(pane, _cl.u, _cl.v, by, remote);
    this.claim(pane);
    pane.dirty = true;
    if (!remote) G.bus.emit('glass:crack', { pane: pane.id, state: 'crack', point: point.clone(), by });
  }
  /** Open a ragged hole in a laminated pane at (u, v): the hits round it are spent, and a few shards drop from it. */
  holeAt(pane, u, v, by, remote = false) {
    const r = Math.min(rnd(GL.HOLE_R[0], GL.HOLE_R[1]), pane.w / 2 - 0.05);
    u = clamp(u, -pane.w / 2 + r, pane.w / 2 - r); v = clamp(v, -pane.h / 2 + r, pane.h / 2 - r);
    for (const h of pane.hits) if (!h.spent && Math.hypot(h.u - u, h.v - v) <= GL.LAM.cluster + r) h.spent = true;
    pane.holes.push({ u, v, r });
    pane.marks.push({ type: 'hole', u, v, r, seed: (Math.random() * 4294967296) >>> 0 });
    pane.state = 'holed';
    const c = pane.world(u, v), n = rndInt(GL.HOLE_DEBRIS);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
      pane.world(u + Math.cos(a) * d, v + Math.sin(a) * d, _p);
      _v.copy(pane.normal).multiplyScalar((Math.random() < 0.5 ? -1 : 1) * rnd(0.4, 1.4)).addScaledVector(pane.ax, rnd(-0.4, 0.4));
      _v.y -= rnd(0, 0.6);
      const z = rnd(GL.LAM_SIZE[0], GL.LAM_SIZE[1]) * 0.6;
      this.shards.spawn(_p, _v, z, z * rnd(0.5, 1), GL.SHARD_T);
    }
    this.sfx('hwGlassShatter', c, 0.6, 0.05);
    if (!remote) G.bus.emit('glass:open', { pane: pane.id, state: 'open', kind: 'hole', point: c, by });
  }
  /** Tempered glass: the whole pane bursts into 60 to 120 small cubes, carried along the round (or the body). */
  shatter(pane, point, dir, by, opts = {}) {
    if (pane.state === 'open') return;
    pane.state = 'open';
    this.setIntact(pane, false);
    this.release(pane);
    this.setCells(pane, true);
    const n = rndInt(GL.TEMP.shards), hitL = point ? pane.local(point, {}) : { u: 0, v: 0 };
    const diag = Math.hypot(pane.w, pane.h);
    const d = dir ? _n.copy(dir).normalize() : _n.copy(pane.normal);
    for (let i = 0; i < n; i++) {
      let u = rnd(-pane.w / 2, pane.w / 2), v = rnd(-pane.h / 2, pane.h / 2);
      const stuck = opts.smear && Math.random() < GL.STUCK;
      if (stuck) {
        // left standing in the frame, along an edge
        if (Math.random() < 0.5) u = Math.sign(u || 1) * (pane.w / 2 - rnd(0, 0.04)); else v = Math.sign(v || 1) * (pane.h / 2 - rnd(0, 0.04));
      }
      pane.world(u, v, _p);
      const s = rnd(GL.TEMP_SIZE[0], GL.TEMP_SIZE[1]);
      if (stuck) {
        _v.set(0, 0, 0);
        this.shards.spawn(_p, _v, s, s * rnd(0.6, 1), s * rnd(0.4, 0.7), Math.random() < 0.6 ? SMEAR : null, true);
        continue;
      }
      const near = 1 - Math.min(1, Math.hypot(u - hitL.u, v - hitL.v) / diag);
      _v.copy(d).multiplyScalar(rnd(GL.TEMP_V[0], GL.TEMP_V[1]) * (0.4 + 0.6 * near));
      _v.x += rnd(-0.6, 0.6); _v.y += rnd(-0.2, 0.8); _v.z += rnd(-0.6, 0.6);
      this.shards.spawn(_p, _v, s, s * rnd(0.6, 1), s * rnd(0.5, 1), opts.smear && Math.random() < 0.25 ? SMEAR : null);
    }
    if (pane.marks.some((m) => m.type === 'blood')) this.countBlood();
    const c = point || pane.centre;
    if (point && !opts.smear) this.impact(pane, point, dir);
    this.sfx('hwGlassShatter', c, 1, 0.04);
    G.bus.emit('noise', { pos: c.clone(), radius: 15, kind: 'glass', by });
    if (!opts.remote) G.bus.emit('glass:open', { pane: pane.id, state: 'open', kind: 'shatter', point: c.clone(), by });
  }
  /** The glass floor: cracks, never breaks; the round stops in it. */
  scuff(pane, point, dir, by, remote = false) {
    pane.local(point, _uv);
    pane.marks.push({ type: 'scuff', u: _uv.u, v: _uv.v, seed: (Math.random() * 4294967296) >>> 0 });
    if (pane.state === 'whole') pane.state = 'cracked';
    pane.side = 1;
    this.impact(pane, point, dir);
    this.sfx('hwGlassCrack', point, 0.9, 0.02);
    if (this.claim(pane)) { pane.dirty = true; this.showSlot(pane); }
    if (!remote) G.bus.emit('glass:crack', { pane: pane.id, state: 'crack', point: point.clone(), by });
  }
  /**
   * A frame charge on a laminated pane: it sags, tears and falls as 8 to 14 large shards, most of them blown into the
   * room (opts.push: the push direction, default into the tower). Tempered glass just shatters. True if it opened.
   */
  blow(pane, opts = {}) {
    if (pane.state === 'open') return false;
    if (pane.kind === 'temp') { this.shatter(pane, pane.centre, opts.push || pane.normal, opts.by || null, { remote: opts.remote }); return true; }
    if (pane.kind !== 'lam') return false;
    pane.state = 'open';
    this.release(pane);
    this.setIntact(pane, false);
    const push = opts.push ? opts.push.clone().normalize() : pane.normal.clone().negate();
    this.big.tear(pane, rndInt(GL.LAM.shards), push);
    this.open.push(pane);
    if (pane.marks.some((m) => m.type === 'blood')) this.countBlood();
    this.sfx('hwGlassCollapse', pane.centre, 1.1, 0, 12);
    const cam = G.rig && G.rig.camera.position;
    if (cam && cam.distanceTo(pane.centre) < GL.WIND.RANGE) for (let i = 0; i < GL.WIND.PAPERS; i++) this.papers.spawn(pane);
    if (!opts.remote) G.bus.emit('glass:open', { pane: pane.id, state: 'open', kind: 'blown', point: pane.centre.clone(), by: opts.by || null });
    return true;
  }
  /** Glass dust on the shooter's side of the pane (the crack itself is in the overlay). */
  impact(pane, point, dir) {
    if (!G.fx) return;
    const nrm = _n.copy(pane.normal);
    if (dir && dir.dot(nrm) > 0) nrm.negate();
    G.fx.impact(point.clone(), nrm.clone(), 'window', dir ? dir.clone() : nrm.clone().negate(), { noHole: true, quiet: true });
  }
  sfx(name, pos, gain, gap = 0.03, ref = 4) {
    if (!G.audio) return;
    if (gap && this.time - (this.sfxAt[name] ?? -9) < gap) return;
    this.sfxAt[name] = this.time;
    G.audio.sfx(name, { pos: pos.clone(), gain, ref, rate: rnd(0.92, 1.08) });
  }

  // ---------------------------------------------------------------- blood on glass
  /**
   * Gore's spatter reached a pane: a splat (counted towards the decal cap), with drips on Full. Returns true when the
   * glass took it (no decal elsewhere), false to let the caller put a decal down as usual.
   */
  bleed(pane, point, size, dir) {
    const mode = G.settings.gore || 'full';
    if (mode === 'off') return true;
    if (pane.state === 'open' || pane.kind === 'fixed') return false;
    if (!G.gore || !G.gore.takeGlassDecal()) return true;
    if (!this.claim(pane)) return true;
    pane.local(point, _uv);
    pane.side = dir && dir.dot(pane.normal) > 0 ? -1 : 1;
    const a = dir ? Math.atan2(dir.dot(pane.up), dir.dot(pane.ax)) : null;
    const m = { type: 'blood', u: _uv.u, v: _uv.v, size, a, seed: (Math.random() * 4294967296) >>> 0, t0: this.time, drips: mode === 'full' && pane.kind !== 'floor' };
    pane.marks.push(m);
    pane.dirty = true;
    if (m.drips) pane.dripping = true;
    this.showSlot(pane);
    return true;
  }

  /** Tell gore how many splats the glass holds (those on panes that have since broken no longer count). */
  countBlood() {
    let n = 0;
    for (const p of this.panes) if (p.state !== 'open') for (const m of p.marks) if (m.type === 'blood') n++;
    if (G.gore && G.gore.setGlassDecals) G.gore.setGlassDecals(n);
  }

  // ---------------------------------------------------------------- per step and frame
  step(dt) {
    this.time += dt;
    this.shards.step(dt);
    this.big.step(dt);
    this.papers.step(dt);
    this.stepBodies();
    // the drips grow: their panes are redrawn a few times a second
    this.dripT -= dt;
    if (this.dripT <= 0) {
      this.dripT = GL.DRIP.EVERY;
      for (const o of this.atlas.owner) if (o && o.dripping) o.dirty = true;
    }
  }
  /**
   * Ragdolls against tempered glass: a particle crossing a whole pane faster than 3 m/s (into the glass) breaks it
   * (smears on the shards left in the frame); slower, the glass holds it on its own side.
   */
  stepBodies() {
    if (!this.temps.length) return;
    for (const h of G.hijackers || []) this.bodyCheck(h.ragdoll);
    const guests = G.passengers && G.passengers.list;
    if (guests) for (const g of guests) this.bodyCheck(g.ragdoll);
  }
  bodyCheck(r) {
    if (!r || r.frozen) return;
    const P = r.pos, Q = r.prev, dt = CONFIG.DT, cx = P[3], cy = P[4], cz = P[5];
    for (const pane of this.temps) {
      if (pane.state === 'open') continue;
      if (cx < pane.min.x - 1.5 || cx > pane.max.x + 1.5 || cz < pane.min.z - 1.5 || cz > pane.max.z + 1.5 || cy < pane.min.y - 1.5 || cy > pane.max.y + 1.5) continue;
      const n = pane.normal, c = pane.centre;
      for (let i = 0; i < r.n; i++) {
        const o = i * 3;
        const dq = (Q[o] - c.x) * n.x + (Q[o + 1] - c.y) * n.y + (Q[o + 2] - c.z) * n.z;
        const dp = (P[o] - c.x) * n.x + (P[o + 1] - c.y) * n.y + (P[o + 2] - c.z) * n.z;
        if ((dq > 0) === (dp > 0) || dq === dp) continue;
        const k = dq / (dq - dp);
        _p.set(Q[o] + (P[o] - Q[o]) * k, Q[o + 1] + (P[o + 1] - Q[o + 1]) * k, Q[o + 2] + (P[o + 2] - Q[o + 2]) * k);
        pane.local(_p, _uv);
        if (Math.abs(_uv.u) > pane.w / 2 || Math.abs(_uv.v) > pane.h / 2) continue;
        // the speed into the glass (along its normal), not a limb swinging along it
        const speed = Math.abs(dq - dp) / dt;
        if (speed > GL.RAGDOLL_BREAK) {
          _v.set(P[o] - Q[o], P[o + 1] - Q[o + 1], P[o + 2] - Q[o + 2]).normalize();
          this.shatter(pane, _p.clone(), _v.clone(), null, { smear: G.settings.gore !== 'off' });
          break;
        }
        // held: back on its own side of the glass, its speed through it gone
        const sd = dq > 0 ? 0.02 : -0.02;
        P[o] = _p.x + n.x * sd; P[o + 1] = _p.y + n.y * sd; P[o + 2] = _p.z + n.z * sd;
        Q[o] = P[o]; Q[o + 1] = P[o + 1]; Q[o + 2] = P[o + 2];
      }
    }
  }
  frame(realDt) {
    this.light.value = this.space.mode === 'dark' ? CRACK_LIGHT.dark : CRACK_LIGHT.lit;
    // redraw and upload the changed overlays, a few a frame
    const A = this.atlas, n = A.slots;
    let budget = GL.ATLAS.UPLOADS;
    for (let k = 0; k < n && budget > 0; k++) {
      const i = (this.uploadAt + k) % n, o = A.owner[i];
      if (!o || !o.dirty) continue;
      o.dirty = false;
      o.dripping = A.draw(o, this.time);
      budget--;
      this.uploadAt = (i + 1) % n;
    }
    this.frameWind(realDt);
  }
  /** Open panes near the camera: rain sprays 3 m in, papers lift off the floor, and the wind roars. */
  frameWind(realDt) {
    const a = G.audio, storm = G.world.tower && G.world.tower.storm;
    this.drapes.update(realDt, this.open, storm ? storm.gust.k : 0);
    if (!this.open.length || !G.rig) { if (a && this.roaring) { a.stopLoop('hwPaneRoar'); this.roaring = false; } return; }
    const cam = G.rig.camera.position, W = GL.WIND;
    let near = 1e9, nearPane = null;
    for (const p of this.open) { const d = cam.distanceTo(p.centre); if (d < near) { near = d; nearPane = p; } }
    if (a) {
      const g = clamp(1 - near / W.ROAR_R, 0, 1);
      if (g > 0.01) { a.loop('hwPaneRoar', { gain: g, gust: storm ? storm.gust.k : 0 }); this.roaring = true; }
      else if (this.roaring) { a.stopLoop('hwPaneRoar'); this.roaring = false; }
    }
    if (near > W.RANGE || !G.fx) return;
    // the spray: the windward faces take the most (the wind is from the west)
    this.sprayAcc += W.SPRAY * realDt;
    const n = Math.floor(this.sprayAcc);
    this.sprayAcc -= n;
    for (let i = 0; i < n; i++) {
      const p = this.open[Math.floor(Math.random() * this.open.length)];
      if (cam.distanceTo(p.centre) > W.RANGE) continue;
      const windward = 0.6 + 0.4 * Math.max(0, -p.normal.x);
      p.world(rnd(-p.w / 2, p.w / 2), rnd(-p.h / 2, p.h / 2), _p).addScaledVector(p.normal, -0.05);
      const sp = rnd(W.SPRAY_V[0], W.SPRAY_V[1]) * windward;
      _v.copy(p.normal).multiplyScalar(-sp).addScaledVector(p.ax, rnd(-0.6, 0.6));
      G.fx.smoke.emit(_p.x, _p.y, _p.z, _v.x, rnd(-1.2, 0), _v.z, GL.WIND_SPRAY / sp, 0.02, 0.035, '#a8b8c8', '#8090a0', 0.32, 4, 0.15);
    }
    this.paperT -= realDt;
    if (this.paperT <= 0) { this.paperT = rnd(W.PAPER_EVERY[0], W.PAPER_EVERY[1]); this.papers.spawn(nearPane); }
  }

  // ---------------------------------------------------------------- restarts and other players
  /** Every pane whole again, every shard and paper gone. */
  reset() {
    for (const p of this.panes) {
      if (p.slot >= 0) this.release(p);
      if (p.state === 'open' || p.kind === 'lam' || p.kind === 'temp') this.setIntact(p, true);
      if (p.state === 'open') this.setCells(p, false);
      p.reset();
    }
    this.atlas.owner.fill(null);
    this.open.length = 0;
    this.shards.clear(); this.big.clear(); this.papers.clear(); this.drapes.reset();
    if (this.roaring && G.audio) { G.audio.stopLoop('hwPaneRoar'); this.roaring = false; }
  }
  /** What a checkpoint keeps: every pane that is not whole, with its marks (drips finished). */
  snapshot() {
    return this.panes.filter((p) => p.state !== 'whole' || p.marks.length).map((p) => ({
      id: p.id, state: p.state, side: p.side,
      hits: p.hits.map((h) => Object.assign({}, h)), holes: p.holes.map((h) => Object.assign({}, h)),
      marks: p.marks.map((m) => Object.assign({}, m, { t0: -99 }))
    }));
  }
  restore(snap) {
    this.reset();
    for (const s of snap || []) {
      const p = this.byId.get(s.id);
      if (!p) continue;
      p.state = s.state; p.side = s.side; p.hits = s.hits.map((h) => Object.assign({}, h)); p.holes = s.holes.map((h) => Object.assign({}, h));
      p.marks = s.marks.map((m) => Object.assign({}, m));
      if (p.state === 'open') {
        this.setIntact(p, false); this.setCells(p, true);
        if (p.exterior) this.open.push(p);
      } else if (p.marks.length) this.claim(p);
    }
    this.countBlood();
  }
  /** Another player's glass event, replayed here (the same pane, the same state; the shards are our own). */
  apply(e) {
    const p = this.byId.get(e.pane);
    if (!p) return;
    const pt = new THREE.Vector3(e.point.x, e.point.y, e.point.z);
    if (e.state === 'crack') {
      if (p.kind === 'lam') this.crack(p, pt, null, e.by, true);
      else if (p.kind === 'floor') this.scuff(p, pt, null, e.by, true);
    } else if (e.state === 'open') {
      if (e.kind === 'shatter') this.shatter(p, pt, null, e.by, { remote: true });
      else if (e.kind === 'blown') this.blow(p, { by: e.by, remote: true });
      else if (e.kind === 'hole') { p.local(pt, _uv); if (!p.inHole(_uv.u, _uv.v)) { this.holeAt(p, _uv.u, _uv.v, e.by, true); this.claim(p); p.dirty = true; } }
    }
  }
  dispose() {
    if (this.roaring && G.audio) G.audio.stopLoop('hwPaneRoar');
    this.roaring = false;
    this.open.length = 0;
    this.group.removeFromParent();
  }
}

/** The pane index along a face for distance s from its first corner (cuts: each pane's start). */
function cutIndex(cuts, s) {
  let lo = 0, hi = cuts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cuts[mid] <= s) lo = mid; else hi = mid - 1; }
  return lo;
}
/** A point's (u, v) on a pane, as an argument list. */
function uvOf(pane, x, y, z) { pane.local(_p.set(x, y, z), _uv); return [_uv.u, _uv.v]; }
