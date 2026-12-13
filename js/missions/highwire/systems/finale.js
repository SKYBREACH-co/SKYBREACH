// Operation Highwire's ending on the roof (FINALE and CRASH), from the vault's end to Rook dealt with:
//  - the vault's end (VAULT → ROOK_REVEAL): the drill stopped and the core secured, or the drill finished and no
//    hostile left standing on floor 59;
//  - the cast: F1 to F4 covering the roof and the helipad, the Corsair's door gunner on the sill of its open right
//    door, Rook with Elena Marsh (a civilian: a round into her is a civilian hit, her death fails the mission at once);
//  - the Corsair: down out of the storm (its arrival starts with the reveal) to its hover 3 m over the pad, turning
//    its door towards the squad (within 50 degrees of north) so the gunner can fire; 45 s into the finale, or once F1
//    to F4 are down, it settles to the deck, Marsh is pushed in at the door and Rook climbs in after her; it lifts off,
//    climbing at 3 m/s while accelerating north, and past 60 m it is gone (the mission fails). Its hull stops rounds
//    (the open door excepted); the exposed tail rotor (a 1.4 m sphere) takes 300 damage while it spins: an MR-12 round
//    150, an MK7 34, a P9 28 (anything else its own damage); Hawk, called after lift-off, takes it with one round;
//  - CRASH, in real seconds from the rotor's failure: time at 0.3x for 3 s and a wide third-person shot; the spin; at
//    0.6 s Marsh tumbles out of the door and rolls across the deck to (4, 6, 2); at 2.5 s the impact on the pad's east
//    edge: the main rotor shatters (three 2 m blade fragments at 40 m/s, lethal, severing on Full gore, never towards
//    Marsh), the fireball (a blast), and the wreck burns (20 damage a second within 4 m, flames on anyone in it); at
//    3 s back to full speed and first person; Rook drags himself out of the wreck on 1 health and crawls away at
//    0.35 m/s: hold F for 1.5 s within 1.5 m to arrest him (+2,000), or shoot him (+500). If the drill finished, the
//    data core's case lies on the deck by the wreck: hold F for 3 s to recover it (+250);
//  - Rook killed before he boards: Marsh is free (she cowers where she is) and the Corsair lifts off at once; it still
//    has to be brought down.
// Events: rotor:destroyed, corsair:crash, rook:arrest, rook:kill.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { clamp, dampAngle, wrapAngle } from '../../../utils.js';
import { buildCharacter } from '../../../models/characters.js';
import { Animator } from '../../../anim/animator.js';
import { Ragdoll } from '../../../anim/ragdoll.js';
import { cabinCollide } from '../../../entities/hijacker.js';
import { ops } from '../../../ai/perception.js';
import { owned } from '../models/people.js';
import { BAG } from '../models/kit.js';
import { Merc, FinaleMercBrain, Gunner, GunnerBrain, Rook, RookBrain } from '../ai/hostiles.js';
import { slotsFor } from '../spawns.js';
import { blast } from './grenades.js';

const FI = HW.finale, HE = HW.heli, SC = HW.scoring, PAD_Y = HW.tower.PAD.y;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const rnd = (a, b) => a + Math.random() * (b - a);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0);
const CHAR_COLOUR = new THREE.Color('#1A1410');
/** The finale's phases, and the ones in which the squad fights it in first person on the roof. */
export const FINALE_PHASES = new Set(['FINALE', 'CRASH']);

// ---------------------------------------------------------------- Rook's way to the Corsair
/** A polyline of TF points (heights included) walked by distance: at(s), dir(s) (flat, unit). */
export class Way {
  constructor(pts) {
    this.pts = pts; this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.total = this.cum[this.cum.length - 1];
  }
  seg(s) { let i = 1; while (i < this.cum.length - 1 && this.cum[i] < s) i++; return i; }
  at(s, out = new THREE.Vector3()) {
    s = clamp(s, 0, this.total);
    const i = this.seg(s), L = this.cum[i] - this.cum[i - 1] || 1;
    return out.lerpVectors(this.pts[i - 1], this.pts[i], (s - this.cum[i - 1]) / L);
  }
  dir(s, out = new THREE.Vector3()) {
    const i = this.seg(clamp(s, 0, this.total - 1e-3));
    out.subVectors(this.pts[i], this.pts[i - 1]).setY(0);
    const l = out.length();
    return l > 1e-6 ? out.multiplyScalar(1 / l) : out.set(0, 0, -1);
  }
}

// ---------------------------------------------------------------- Elena Marsh on the roof
/**
 * Marsh as a target (Mission 1's crew list: combat's rounds and knife reach her): 100 health, her rig and animator,
 * placed by the finale (dragged beside Rook, pushed into the Corsair, thrown clear in the crash, cowering). Killed, she
 * falls as a ragdoll and the mission fails ('civilian:dead' with victim.marsh).
 */
class MarshTarget {
  constructor(parent) {
    this.id = 'marsh'; this.kind = 'civilian'; this.marsh = true; this.civilian = true;
    this.c = owned(buildCharacter('marsh', { seed: 61 }));
    this.a = new Animator(this.c, { seed: 61 });
    this.c.animator = this.a;
    this.c.root.name = 'marsh';
    parent.add(this.c.root);
    this.pos = new THREE.Vector3(); this.yaw = 0; this.floorY = 0; this.speed = 0;
    this.roll = 0;
    this.reset();
  }
  reset() {
    this.hp = 100; this.alive = true; this.hittable = true; this.harmed = false; this.ragdoll = null;
    this.mode = 'dragged';
    this.roll = 0;
    this.c.root.visible = true;
    if (this.c.setBlanket) this.c.setBlanket(false);
    this.a.stopAll(0);
    this.a.setLocoClips('idle', 'marshDragged', 'marshDragged');
    this.a.setBase(null, { fade: 0 });
  }
  get low() { return this.mode === 'free'; }
  forward(out) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  chestAF(out) { const j = this.c.joints.chest; j.updateMatrixWorld(true); return out.set(0, 0.14, 0).applyMatrix4(j.matrixWorld); }
  takeHit(h) {
    if (!this.alive) return false;
    h.victim = this;
    this.harmed = true;
    this.hp -= h.damage;
    h.lethal = this.hp <= 0;
    if (G.gore) G.gore.onHit(h);
    if (h.lethal) { this.kill(h); return true; }
    this.a.hit(1, Math.random() - 0.5, 1);
    this.a.play('hitReactFront', { fade: 0.05 });
    return false;
  }
  kill(h) {
    this.alive = false; this.hp = 0;
    this.place();
    this.c.root.updateMatrixWorld(true);
    this.ragdoll = Ragdoll.fromPose(this.c, { dir: h.velocity ? null : (h.dir ? h.dir.clone() : null), velocity: h.velocity || null, damage: h.damage, part: h.part || 'chest',
      floorY: this.floorY, collide: cabinCollide });
    G.mission.highwire.marsh = 'dead';
    G.bus.emit('civilian:dead', { victim: this, by: h.by, part: h.part });
  }
  place() {
    const r = this.c.root;
    r.position.copy(this.pos);
    r.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
    if (this.roll) r.quaternion.multiply(_q.setFromAxisAngle(_x, this.roll));
  }
  step(dt) {
    if (this.ragdoll) return;
    this.place();
    this.a.setLocomotion(this.speed, false);
    this.a.update(dt);
  }
  dispose() {
    if (this.ragdoll) { const i = Ragdoll.active.indexOf(this.ragdoll); if (i >= 0) Ragdoll.active.splice(i, 1); }
    this.c.root.removeFromParent();
    this.c.dispose();
  }
}

// ---------------------------------------------------------------- the Corsair as something rounds strike
/** The hull: boxes in the Corsair's body frame (FI.HULL), turned with it; the open right door lets rounds in. */
class HullMover {
  constructor(heli) { this.heli = heli; this.inv = new THREE.Matrix4(); this.at = -1; this.boxes = FI.HULL; }
  get enabled() { return this.heli.visible; }
  frameOf() {
    const b = this.heli.m.body;
    if (this.at !== G.time) { this.heli.m.group.updateMatrixWorld(true); this.inv.copy(b.matrixWorld).invert(); this.at = G.time; }
    return b.matrixWorld;
  }
  raycast(ro, rd, maxT, out) {
    const mw = this.frameOf();
    const o = _a.copy(ro).applyMatrix4(this.inv), d = _b.copy(rd).transformDirection(this.inv);
    let best = maxT, axis = -1, sign = 0;
    for (const B of this.boxes) {
      let t0 = -Infinity, t1 = Infinity, ax = -1, sg = 0, inside = true;
      for (let k = 0; k < 3; k++) {
        const oo = o.getComponent(k), dd = d.getComponent(k), lo = B[k][0], hi = B[k][1];
        if (oo < lo || oo > hi) inside = false;
        if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) { t0 = Infinity; break; } continue; }
        let ta = (lo - oo) / dd, tb = (hi - oo) / dd, s = -1;
        if (ta > tb) { const t = ta; ta = tb; tb = t; s = 1; }
        if (ta > t0) { t0 = ta; ax = k; sg = s; }
        if (tb < t1) t1 = tb;
      }
      if (inside || t0 > t1 || t0 <= 1e-4 || t0 >= best) continue;
      best = t0; axis = ax; sign = sg;
    }
    if (axis < 0) return null;
    out.t = best;
    out.normal.set(0, 0, 0).setComponent(axis, sign).transformDirection(mw);
    out.surface = 'metal';
    return out;
  }
}
/** The tail rotor: a sphere about its hub while it is there to be hit. */
class RotorMover {
  constructor(fin) { this.fin = fin; }
  get heli() { return this.fin.corsair; }
  get enabled() { return this.heli.visible && !this.heli.tailGone; }
  centre(out) { return this.heli.toWorld(this.heli.m.tailHit.position, out); }
  raycast(ro, rd, maxT, out) {
    const c = this.centre(_c), R = HE.CORSAIR.hitR;
    const ox = ro.x - c.x, oy = ro.y - c.y, oz = ro.z - c.z;
    const b = ox * rd.x + oy * rd.y + oz * rd.z, cc = ox * ox + oy * oy + oz * oz - R * R, h = b * b - cc;
    if (h < 0) return null;
    const t = -b - Math.sqrt(h);
    if (t <= 1e-4 || t >= maxT) return null;
    out.t = t;
    out.normal.set(ro.x + rd.x * t - c.x, ro.y + rd.y * t - c.y, ro.z + rd.z * t - c.z).normalize();
    out.surface = 'metal';
    return out;
  }
  onHit(env, dir, o, p) { return this.fin.rotorHit(env, dir, o, p); }
}

// ---------------------------------------------------------------- the finale
export class FinaleSystem {
  constructor(mission) {
    this.mission = mission;
    this.marsh = null; this.rook = null; this.gunner = null; this.cover = [];
    this.hull = null; this.rotor = null; this.way = null;
    this.blades = []; this.caseMesh = null;
    this.state = 'idle';
    this.reset();
    hwOn('mission:reset', () => this.reset());
    hwOn('hijacker:down', (d) => { if (this.rook && d.id === this.rook.id) this.onRookDown(d); });
  }
  get w() { return this.mission.w; }
  get fleet() { return this.w.fleet; }
  get corsair() { return this.w.fleet.corsair; }
  get rec() { return G.mission.highwire.corsair; }
  /** The squad fights in first person on the roof (FINALE, CRASH). */
  get firstPerson() { return FINALE_PHASES.has(G.phase); }
  /** Was Marsh hit by anyone at all on the roof (Marsh unharmed: +1,000)? */
  get marshHarmed() { return !!(this.marsh && this.marsh.harmed); }

  // ---------------------------------------------------------------- setup and teardown
  /** Everything back to before the reveal: the cast gone, the Corsair away, its rotors whole. */
  reset() {
    this.state = 'idle';
    this.vaultEndAt = null;
    this.boardDue = false; this.boarded = false;
    this.crashT = -1; this.impactAt = null; this.dealtAt = null; this.endAt = null; this.wide = null;
    this.fireT = 0; this.fireTick = 0; this.burnT = 0; this.smokeT = 0;
    this.marshFly = null;
    this.working = null;
    if (this.rook) { this.removeHostile(this.rook); this.rook = null; }
    if (this.gunner) { this.removeHostile(this.gunner); this.gunner = null; }
    for (const h of this.cover) this.removeHostile(h);
    this.cover.length = 0;
    if (this.marsh) { const i = G.crew.indexOf(this.marsh); if (i >= 0) G.crew.splice(i, 1); this.marsh.dispose(); this.marsh = null; }
    for (const b of this.blades) b.mesh.visible = false;
    if (this.caseMesh) this.caseMesh.visible = false;
    const w = this.w;
    if (!w) return;
    const c = this.corsair;
    c.visible = false; c.mode = 'free'; c.tailGone = false; c.crash = null; c.spinRate = 0; c.spinYaw = 0; c.roll = 0; c.pitch = 0; c.tilt = 0; c.sway = 0.7;
    c.m.rotor.group.visible = true; c.m.tail.group.visible = true;
    c.m.landing.intensity = 0; c.m.search.intensity = 0; c.m.beam.visible = false;
    c.m.landing.color.set('#fff4e0'); c.m.landing.angle = 0.55; c.m.landing.position.set(0, 0.5, -4.8); c.m.landing.target.position.set(0, -10, -7);
    this.fleet.wash.remove(c);
    c.apply();
    const sp = w.space;
    for (const m of [this.hull, this.rotor]) { const i = m ? sp.movers.indexOf(m) : -1; if (i >= 0) sp.movers.splice(i, 1); }
    if (G.audio) G.audio.loop('hwFire', { gain: 0 });
  }
  /** One of the finale's cast out of the fight (already gone if a spawn or a restart disposed of the hostiles). */
  removeHostile(h) {
    const i = G.hijackers.indexOf(h);
    if (i < 0) return;
    G.hijackers.splice(i, 1);
    h.dispose();
  }
  /** The blade fragments and the core's case: built once, hidden until the crash (nothing new compiles then). */
  buildProps() {
    if (this.blades.length) return;
    const root = this.w.root;
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#121314', roughness: 0.45, metalness: 0.6 });
    const geo = BAG.add(new THREE.BoxGeometry(FI.DEBRIS.len, 0.05, 0.36));
    for (let i = 0; i < FI.DEBRIS.n; i++) {
      const mesh = new THREE.Mesh(geo, bladeMat);
      mesh.visible = false; mesh.castShadow = true;
      root.add(mesh);
      this.blades.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), t: 0, hit: new Set() });
    }
    BAG.add(bladeMat);
    const caseMat = new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.55, metalness: 0.5 });
    const lightMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#FFB020', emissiveIntensity: 2.2 });
    BAG.add(caseMat); BAG.add(lightMat);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(BAG.add(new THREE.BoxGeometry(0.46, 0.2, 0.32)), caseMat));
    const strip = new THREE.Mesh(BAG.add(new THREE.BoxGeometry(0.3, 0.02, 0.02)), lightMat);
    strip.position.set(0, 0.105, 0.1);
    g.add(strip);
    g.visible = false;
    root.add(g);
    this.caseMesh = g;
    this.caseLight = lightMat;
  }
  /** Rook's way: round the penthouse on the roof's grid to the foot of the south pad stairs, up them, out to the hover. */
  buildWay() {
    const sp = this.w.space, R = sp.level('roof'), P = FI.ROOK_PATH.map(V);
    const pts = [P[0].clone()];
    for (const [a, b] of [[P[0], P[1]], [P[1], P[2]]]) {
      const r = R.pf.find(a.x, a.z, b.x, b.z);
      if (r && r.points.length) for (const q of r.points) pts.push(new THREE.Vector3(q.x, R.y, q.z));
      else pts.push(b.clone());
    }
    pts.push(P[3].clone(), P[4].clone());
    return new Way(pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 0.05));
  }

  /**
   * The cast for the finale, at the start of the reveal (or a restart at stair B): F1 to F4 at their posts, the door
   * gunner on the Corsair's sill, Rook and Marsh at the foot of stair B (hidden until the finale begins), the
   * Corsair on its way in. restart: the Corsair already most of the way in.
   */
  prepare(restart = false) {
    this.reset();
    this.buildProps();
    const w = this.w, sp = w.space, c = this.corsair, hw = G.mission.highwire;
    this.state = 'arrive';
    hw.corsair.state = 'arrive'; hw.corsair.t0 = G.time; hw.corsair.tailRotorHp = FI.ROTOR_HP; hw.corsair.by = null;
    hw.rook = 'free'; hw.marsh = 'hostage';
    // the Corsair's hull and tail rotor stop rounds
    this.hull = this.hull || new HullMover(c);
    this.rotor = this.rotor || new RotorMover(this);
    sp.movers.push(this.hull, this.rotor);
    this.fleet.corsairArrive(restart ? FI.ARRIVE_RESTART : HW.cine.REVEAL + FI.ARRIVE_AFTER, restart ? FI.ARRIVE_FROM : 0)
      .then(() => this.onHover());
    // F1 to F4
    const rng = Math.random;
    const frags = G.difficulty === 'recruit' ? 0 : 1;
    for (const id of slotsFor('guard', G.difficulty).filter((x) => /^F\d$/.test(x))) {
      const def = HW.slots[id], pos = V(def.pos), level = sp.levelAt(pos.x, pos.y + 0.5, pos.z);
      const H = HW.hostiles.merc;
      const h = new Merc({ id, slot: id, kind: 'hijacker', role: 'merc', level, model: 'merc', weapon: H.weapon || 'ar9', pos, floorY: pos.y, yaw: def.face ?? 0,
        seed: Math.floor(rng() * 1e6), parent: w.root, grid: level.grid });
      h.maxHealth = h.health = H.hp;
      h.brain = new FinaleMercBrain(h, { slot: id, def, level, home: pos, yaw: def.face ?? 0, kind: 'guard', frags });
      h.place(); h.a.update(0);
      G.hijackers.push(h);
      this.cover.push(h);
    }
    // the door gunner
    const GN = HW.hostiles.gunner, roof = sp.level('roof');
    const gun = new Gunner({ id: 'DG', slot: 'DG', kind: 'hijacker', model: 'merc', weapon: GN.weapon, pos: c.pos.clone(), floorY: c.pos.y, yaw: 0,
      seed: 4711, parent: w.root, grid: roof.grid, heli: c, level: roof });
    gun.maxHealth = gun.health = GN.hp;
    gun.brain = new GunnerBrain(gun, { slot: 'DG', def: {}, level: roof, heli: c });
    gun.c.root.visible = c.visible;
    G.hijackers.push(gun);
    this.gunner = gun;
    // Rook and Marsh, at the head of his way (shown when the finale begins)
    this.way = this.buildWay();
    const RK = HW.hostiles.rook, p0 = this.way.at(0, new THREE.Vector3());
    const rook = new Rook({ id: 'rook', slot: 'rook', kind: 'hijacker', model: 'rook', weapon: RK.weapon, pos: p0, floorY: p0.y, yaw: 0, seed: 77, parent: w.root, grid: roof.grid, level: roof });
    rook.maxHealth = rook.health = RK.hp;
    rook.brain = new RookBrain(rook, { way: this.way, s: 0, onEnd: () => this.onRookAtEnd(), onAboard: () => this.onRookAboard() });
    rook.c.root.visible = false; rook.hittable = false; rook.gone = true;
    if (rook.c.coat) rook.c.coat.setVisible(false);
    G.hijackers.push(rook);
    this.rook = rook;
    const m = this.marsh = new MarshTarget(w.root);
    m.c.root.visible = false; m.hittable = false;
    G.crew.push(m);
    this.placeMarsh(0);
  }

  /** FINALE: the squad out of stair B on to the roof; Rook seven metres along his way, dragging Marsh. */
  begin() {
    const rook = this.rook, m = this.marsh;
    this.state = this.rec.state === 'hover' ? 'hover' : 'arrive';
    rook.brain.s = Math.min(FI.ROOK_LEAD, this.way.total);
    this.way.at(rook.brain.s, rook.pos);
    rook.yaw = Math.atan2(-this.way.dir(rook.brain.s, _a).x, -_a.z);
    rook.floorY = rook.pos.y;
    rook.c.root.visible = true; rook.hittable = true; rook.gone = false;
    if (rook.c.coat) { rook.c.coat.setVisible(true); rook.c.coat.reset(); }
    rook.place();
    m.c.root.visible = true; m.hittable = true;
    this.placeMarsh(0);
    for (const h of this.cover) if (h.brain) h.brain.holdUntil = G.time + FI.FIRST_HOLD;
    this.fleet.hawkOrbit();
  }

  // ---------------------------------------------------------------- the vault's end
  /** Watched during VAULT: the drill stopped (the core secured), or finished with floor 59 clear. */
  vaultOver() {
    const d = G.mission.highwire.drill, D = G.phases.drill;
    return !!d.done && (d.stopped || !D.standing());
  }

  // ---------------------------------------------------------------- the Corsair
  onHover() {
    if (this.state !== 'arrive') return;
    this.state = 'hover';
    this.rec.state = 'hover'; this.rec.t0 = G.time;
  }
  /** Turn the door towards the nearest of the squad (the gunner's field of fire), within 50 degrees of north. */
  steerHover(dt) {
    const c = this.corsair, H = c.hoverP;
    if (!H) return;
    let best = null, bd = Infinity;
    for (const o of ops) { if (o.down) continue; const d = Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z); if (d < bd) { bd = d; best = o; } }
    const lim = FI.HOVER_YAW * HW.DEG;
    const want = best ? clamp(wrapAngle(Math.atan2(-(best.pos.z - c.pos.z), best.pos.x - c.pos.x)), -lim, lim) : 0;
    H.yaw = dampAngle(H.yaw, want, 0.6, dt);
  }
  /** F1 to F4 all down: Rook goes for the door now. */
  get coverDown() { return !G.hijackers.some((h) => h.hostile && /^F\d$/.test(h.id)); }
  onRookAtEnd() {
    if (this.boardDue) this.goBoard();
  }
  goBoard() {
    const rook = this.rook;
    if (!rook || !rook.alive || this.boarded) return;
    if (rook.brain.stage !== 'wait' && rook.brain.stage !== 'drag') return;
    if (rook.brain.stage === 'drag') { rook.brain.hurry = true; return; }
    // the Corsair settles, skids just off the deck; he walks her to the step under the door
    const c = this.corsair;
    if (c.hoverP) c.hoverP.p.y = FI.BOARD_Y;
    this.state = 'board'; this.rec.state = 'board';
    rook.brain.toDoor();
  }
  onRookAboard() {
    this.boarded = true;
    this.lift();
  }
  /** Lift-off: climbing at 3 m/s and accelerating north; 60 m and it is gone. */
  lift() {
    if (this.state === 'climb' || this.state === 'crash' || this.state === 'down') return;
    this.state = 'climb'; this.rec.state = 'climb'; this.rec.t0 = G.time;
    this.fleet.corsairLift();
    const a = G.audio;
    a.sfx('hwRotorSurge', { pos: this.corsair.hub(new THREE.Vector3()), gain: 1 });
    if (G.hud) G.hud.toast('THE CORSAIR IS LIFTING OFF — SHOOT THE TAIL ROTOR · CALL HAWK (' + G.input.keyLabel('comms') + ')', '#FF4A3A', 4);
    G.bus.emit('corsair:lift', {});
  }
  /** The altitude for the HUD (m above the roof), while it matters. */
  get altitude() { return this.state === 'hover' || this.state === 'board' || this.state === 'climb' || this.state === 'arrive' ? Math.max(0, this.corsair.pos.y) : null; }

  // ---------------------------------------------------------------- the tail rotor
  /** A round into the tail rotor's sphere: damage while it spins (MR-12 150, MK7 34, P9 28), sparks either way. */
  rotorHit(env, dir, o) {
    const c = this.corsair, wid = o && o.weapon;
    G.fx.impact(env.point.clone(), env.normal.clone(), 'metal', dir.clone());
    if (c.tailGone || c.rps < 1 || this.state === 'crash' || this.state === 'down' || this.state === 'idle') return true;
    const dmg = FI.ROTOR_DMG[wid] ?? (o ? o.damage : 0);
    for (let i = 0; i < 8; i++) {
      _a.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 9));
      G.fx.glow.emit(env.point.x, env.point.y, env.point.z, _a.x, _a.y, _a.z, rnd(0.15, 0.4), 0.025, 0.01, '#FFF2C0', '#FF8A20', 1, 9.81, 0.4);
    }
    G.audio.sfx('metal', { pos: env.point.clone(), gain: 1, rate: 1.3 });
    const hw = G.mission.highwire;
    hw.corsair.tailRotorHp = Math.max(0, hw.corsair.tailRotorHp - dmg);
    if (G.combat && G.combat.hitMarker) G.combat.hitMarker(hw.corsair.tailRotorHp <= 0, false);
    if (hw.corsair.tailRotorHp <= 0) this.destroyRotor('squad', G.local ? G.local.id : null);
    return true;
  }
  /** Is the tail rotor Hawk's to take (the Corsair climbing away, its rotor still turning)? HawkCall fires it. */
  rotorShot() { return this.state === 'climb' && !this.corsair.tailGone; }
  /** The tail rotor fails: CRASH. */
  destroyRotor(who, by) {
    if (this.state === 'crash' || this.state === 'down') return;
    const c = this.corsair, hw = G.mission.highwire;
    hw.corsair.tailRotorHp = 0; hw.corsair.by = who; hw.corsair.state = 'crash'; hw.corsair.t0 = G.time;
    this.state = 'crash';
    const at = this.rotor.centre(new THREE.Vector3());
    // the burst: sparks and the tail rotor's bits
    G.fx.flashAt(at, 4);
    for (let i = 0; i < 40; i++) {
      _a.set(rnd(-1, 1), rnd(-0.5, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(4, 14));
      G.fx.glow.emit(at.x, at.y, at.z, _a.x, _a.y, _a.z, rnd(0.2, 0.7), 0.03, 0.01, '#FFF2C0', '#FF6A10', 1, 9.81, 0.4);
    }
    for (let i = 0; i < 10; i++) {
      _a.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.5, 2));
      G.fx.smoke.emit(at.x, at.y, at.z, _a.x, _a.y, _a.z, rnd(1.5, 3), 0.3, rnd(1.2, 2.2), '#2e2b28', '#5a5550', 0.6, -0.1, 1.2);
    }
    G.audio.sfx('hwTailFail', { pos: at.clone(), gain: 1.2, ref: 20 });
    this.fleet.corsairCrash(() => this.onImpact());
    this.crashT = 0;
    G.bus.emit('rotor:destroyed', { by, who });
    if (G.hud) G.hud.toast(who === 'hawk' ? 'HAWK: TAIL ROTOR DOWN' : 'TAIL ROTOR DESTROYED', '#56D8FF', 2.5);
    G.phases.beginCrash(who);
  }

  // ---------------------------------------------------------------- CRASH
  /** The wide shot: time at 0.3x, the camera off to the south-west watching it fall, the player held. */
  startWide() {
    const p = G.local, r = G.rig, K = FI.CRASH_CAM;
    G.phases.slowMo(FI.CRASH_SLOWMO, FI.CRASH_SLOWMO_T);
    this.wide = { t: 0, look: this.corsair.pos.clone() };
    if (p) { p.locked = true; p.c.root.visible = true; p.a.setLocomotion(0, false); }
    if (G.combat) G.combat.setEnabled(false);
    G.cinematic = true;
    G.render.setLetterbox(true);
    r.setMode('cine', { space: null });
    r.cine.pos.set(...K.pos); r.cine.look.copy(this.wide.look); r.cine.fov = K.fov; r.cine.roll = 0;
    r.handheld = 0.4;
  }
  endWide() {
    const p = G.local, r = G.rig;
    this.wide = null;
    G.cinematic = false;
    G.render.setLetterbox(false);
    r.handheld = 0;
    r.setMode('first', { space: null, blend: 0.6, fov: G.settings.fov || CONFIG.camera.FP_FOV });
    if (p) { p.locked = false; if (p.state === 'hwInside') p.c.root.visible = false; }
    if (G.combat && p && p.state === 'hwInside') G.combat.setEnabled(true);
  }
  /** At 0.6 s into the spin: Marsh out of the door, flung clear on to the deck (scripted: she always lands safe). */
  marshOut() {
    const m = this.marsh;
    if (!m || !m.alive || m.mode !== 'aboard') return;
    const c = this.corsair, from = c.toWorld(_a.set(1.2, 0.7, -0.6), new THREE.Vector3());
    m.mode = 'tumble'; m.c.root.visible = true; m.hittable = false;
    m.a.stopAll(0); m.a.setBase('guestCower', { fade: 0 });
    m.speed = 0;
    this.marshFly = { t: 0, from, to: V(FI.MARSH_LAND), spin: rnd(9, 12) };
    G.audio.sfx('hwScreams', { pos: from.clone(), gain: 0.35 });
  }
  stepMarshFly(rdt) {
    const F = this.marshFly, m = this.marsh;
    if (!F) return;
    F.t += rdt;
    const k = clamp(F.t / FI.MARSH_FLIGHT, 0, 1);
    m.pos.lerpVectors(F.from, F.to, k);
    // a short arc, then the roll across the deck
    m.pos.y = F.from.y + (F.to.y - F.from.y) * k + Math.sin(Math.PI * Math.min(1, k * 1.4)) * 1.2 * (1 - k);
    m.yaw = Math.atan2(-(F.to.x - F.from.x), -(F.to.z - F.from.z));
    m.roll = -F.spin * F.t * (1 - k * 0.6);
    m.floorY = PAD_Y;
    if (k < 1) return;
    this.marshFly = null;
    m.roll = 0; m.pos.copy(F.to);
    m.mode = 'free'; m.hittable = true;
    m.a.setBase('guestCower', { fade: 0.2 });
    G.mission.highwire.marsh = 'safe';
    G.audio.sfx('bodyFall', { pos: m.pos.clone(), gain: 0.8 });
    G.bus.emit('marsh:safe', {});
  }
  /** 2.5 s: the impact on the pad's east edge. The main rotor shatters, the fireball, the fire. */
  onImpact() {
    const c = this.corsair;
    this.state = 'down'; this.rec.state = 'down';
    this.impactAt = G.time;
    this.fleet.wash.remove(c);
    c.m.rotor.group.visible = false;
    const hub = c.hub(new THREE.Vector3());
    const P = V(HE.CRASH.rest).add(_a.set(0, 1.2, 0));
    // the gunner, if he was still in his door, goes down with it
    const g = this.gunner;
    if (g && g.hostile) { g.counted = true; g.alive = false; g.health = 0; g.state = 'dead'; g.hittable = false; g.gone = true; g.c.root.visible = false; }
    this.throwBlades(hub);
    blast({ point: P.clone(), radius: FI.FIREBALL.radius, damage: FI.FIREBALL.damage, source: 'crash', by: null, close: 0.25 });
    G.fx.flashAt(P, 14);
    for (let i = 0; i < 40; i++) {
      _a.set(rnd(-1, 1), rnd(0.3, 1.4), rnd(-1, 1)).normalize().multiplyScalar(rnd(1.5, 5));
      G.fx.glow.emit(P.x + rnd(-1.5, 1.5), P.y + rnd(-0.5, 1), P.z + rnd(-2, 2), _a.x, _a.y, _a.z, rnd(0.6, 1.4), rnd(0.4, 0.8), 0.1, '#FFE6A0', '#FF3A08', 1, -1.5, 1.2);
    }
    G.audio.sfx('hwCrash', { pos: P.clone(), gain: 1.4, ref: 25 });
    G.rig.addTrauma(0.8);
    // the fire's glow: the landing light, turned orange and aimed down over the wreck
    const L = c.m.landing;
    L.color.set('#FF7A2A'); L.angle = 1.25; L.penumbra = 0.8;
    L.position.set(0, 4, 0); L.target.position.set(0, -6, 0);
    L.intensity = 60;
    // the core's case, thrown clear on to the deck (the drill finished: it was aboard)
    const hw = G.mission.highwire;
    if (hw.core === 'taken' && this.caseMesh) { this.caseMesh.position.set(...FI.CORE_AT); this.caseMesh.rotation.set(0, 0.6, 0.08); this.caseMesh.visible = true; }
    G.bus.emit('corsair:crash', { pos: P.clone() });
  }
  /** Three blade fragments from the hub, radially outwards, never towards Marsh. */
  throwBlades(hub) {
    const m = this.marsh;
    const toMarsh = m ? Math.atan2(m.pos.z - hub.z, m.pos.x - hub.x) : Math.random() * Math.PI * 2;
    const D = FI.DEBRIS;
    this.blades.forEach((b, i) => {
      const a = toMarsh + Math.PI + (i - 1) * 1.1 + rnd(-0.2, 0.2);
      b.vel.set(Math.cos(a), rnd(-0.05, 0.12), Math.sin(a)).normalize().multiplyScalar(D.speed);
      b.spin.set(rnd(-4, 4), rnd(14, 22) * (Math.random() < 0.5 ? -1 : 1), rnd(-4, 4));
      b.mesh.position.copy(hub).addScaledVector(b.vel, 0.08);
      b.mesh.rotation.set(0, -a, 0);
      b.mesh.visible = true;
      b.t = 0; b.hit.clear();
    });
  }
  /** The fragments in flight: lethal to anyone they pass through (players and hostiles; Marsh is never in their way). */
  stepBlades(dt) {
    for (const b of this.blades) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      const p = b.mesh.position;
      _b.copy(p);
      b.vel.y -= 9.81 * dt;
      p.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += b.spin.x * dt; b.mesh.rotation.y += b.spin.y * dt; b.mesh.rotation.z += b.spin.z * dt;
      if (b.t > 2.5 || p.y < HW.frame.STREET_Y + 50 || Math.hypot(p.x, p.z) > 90) { b.mesh.visible = false; continue; }
      this.bladeContacts(b, _b, p);
    }
  }
  bladeContacts(b, a, p) {
    const reach = FI.DEBRIS.len / 2 + 0.25;
    // the players (each client looks after its own)
    for (const q of G.players.values()) {
      if (!q.local || !q.cc || b.hit.has(q.id) || !G.combat || G.combat.downed) continue;
      const f = q.cc.pos;
      if (segToBody(a, p, f, 1.7) > reach) continue;
      b.hit.add(q.id);
      G.combat.damagePlayer(q, 999, { part: 'chest', dir: b.vel.clone().normalize(), weapon: 'debris', by: null });
    }
    for (const h of G.hijackers) {
      if (!h.alive || h.gone || !h.c.root.visible || b.hit.has(h.id)) continue;
      if (this.rook === h && this.rook.brain.stage !== 'drag' && this.rook.brain.stage !== 'crawl') continue;
      const d = segToBody(a, p, h.pos, 1.8);
      if (d > reach) continue;
      b.hit.add(h.id);
      const y = clamp(closestY(a, p, h.pos) - h.floorY, 0, 2);
      const side = Math.random() < 0.5 ? 'L' : 'R';
      const part = y < 0.9 ? 'thigh' + side : y < 1.45 ? 'upperArm' + side : 'head';
      const dir = b.vel.clone().normalize();
      const point = h.pos.clone().setY(h.floorY + Math.max(0.3, y));
      const hit = { victim: h, part, seg: part, point, normal: dir.clone().negate(), dir, damage: h.health + 999, weapon: 'debris', distance: 3,
        lethal: false, throughAndThrough: false, by: null, headGib: part === 'head', raw: 999 };
      h.takeHit(hit);
      G.bus.emit('hit', hit);
    }
  }
  /** The wreck burns: flames and smoke, the glow flickering, 20 damage a second within 4 m, flames on anyone in it. */
  stepFire(dt) {
    if (this.impactAt === null) return;
    const c = this.corsair, F = _c.set(...HE.CRASH.rest).setY(PAD_Y);
    this.fireT += dt;
    // flames along the wreck
    this.burnT -= dt;
    while (this.burnT <= 0) {
      this.burnT += 0.035;
      c.toWorld(_a.set(rnd(-0.9, 0.9), rnd(0.4, 1.6), rnd(-4, 5)), _b);
      G.fx.glow.emit(_b.x, _b.y, _b.z, rnd(-0.4, 0.4), rnd(1.2, 2.8), rnd(-0.4, 0.4), rnd(0.35, 0.8), rnd(0.2, 0.45), 0.04, '#FFD27A', '#FF3A08', 1, -2.5, 0.6);
    }
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.14;
      c.toWorld(_a.set(rnd(-0.6, 0.6), 1.8, rnd(-3, 4)), _b);
      G.fx.smoke.emit(_b.x, _b.y, _b.z, rnd(-0.3, 0.3) + 0.8, rnd(1, 2), rnd(-0.3, 0.3), rnd(3, 5), 0.6, rnd(2.5, 4), '#221e1b', '#4a4540', 0.5, -0.25, 1.1);
    }
    const L = c.m.landing;
    L.intensity = 45 + 25 * Math.sin(this.fireT * 13.1) * Math.sin(this.fireT * 7.3 + 1) + rnd(-6, 6);
    // the damage, four times a second
    this.fireTick -= dt;
    const tick = this.fireTick <= 0;
    if (tick) this.fireTick = 0.25;
    const R = FI.FIRE_R, dmg = FI.FIRE_DPS * 0.25, live = G.phase === 'CRASH';
    for (const q of G.players.values()) {
      if (!live) break;
      if (!q.local || !q.cc || !G.combat || G.combat.downed) continue;
      const f = q.cc.pos;
      if (Math.hypot(f.x - F.x, f.z - F.z) > R || Math.abs(f.y - F.y) > 3) continue;
      if (Math.random() < dt * 12) G.fx.glow.emit(f.x + rnd(-0.3, 0.3), f.y + rnd(0.2, 1.4), f.z + rnd(-0.3, 0.3), 0, rnd(1, 2), 0, rnd(0.3, 0.6), 0.18, 0.03, '#FFD27A', '#FF3A08', 1, -2, 0.6);
      if (tick) G.combat.damagePlayer(q, dmg, { part: 'burn', weapon: 'fire', by: null });
    }
    for (const h of G.hijackers) {
      if (h.gone || h.static || !h.c.root.visible || h === this.rook) continue;
      const pos = h.ragdoll ? _d.set(h.ragdoll.pos[3], h.ragdoll.pos[4], h.ragdoll.pos[5]) : h.pos;
      if (Math.hypot(pos.x - F.x, pos.z - F.z) > R || Math.abs(pos.y - F.y) > 3) continue;
      if (Math.random() < dt * 10) G.fx.glow.emit(pos.x + rnd(-0.3, 0.3), pos.y + rnd(0.1, 1.2), pos.z + rnd(-0.3, 0.3), 0, rnd(1, 2), 0, rnd(0.3, 0.7), 0.2, 0.03, '#FFD27A', '#FF3A08', 1, -2, 0.6);
      if (!tick || !h.alive) continue;
      const hit = { victim: h, part: 'chest', seg: 'chest', point: pos.clone().setY(h.floorY + 1), normal: _a.set(0, 1, 0).clone(), dir: _b.set(0, -1, 0).clone(), damage: dmg,
        weapon: 'fire', distance: 0, lethal: false, throughAndThrough: false, by: null, blast: true, raw: dmg };
      h.takeHit(hit);
    }
    // Rook smoulders: his coat chars towards black
    const rk = this.rook;
    if (rk && rk.c.coat && rk.brain.stage === 'crawl') {
      rk.c.coat.mat.color.lerp(CHAR_COLOUR, Math.min(1, dt * 0.5));
      if (Math.random() < dt * 6) { rk.chestAF(_a); G.fx.smoke.emit(_a.x, _a.y + 0.1, _a.z, rnd(-0.2, 0.2), rnd(0.5, 1), rnd(-0.2, 0.2), rnd(1.5, 2.5), 0.15, 0.8, '#2a2522', '#55504a', 0.45, -0.2, 1); }
    }
  }
  /** 3 s into the crash: Rook drags himself out of the burning wreck. */
  rookOut() {
    const rk = this.rook;
    if (!rk || !rk.alive || rk.brain.stage !== 'aboard') return;
    const at = V(FI.ROOK_CRAWL), to = V(FI.CRAWL_TO);
    rk.gone = false;
    rk.brain.startCrawl(at, Math.atan2(-(to.x - at.x), -(to.z - at.z)));
    G.audio.sfx('hwRookGroan', { pos: at.clone(), gain: 0.9 });
    if (G.hud) G.hud.toast('ROOK IS CRAWLING OUT OF THE WRECK — ARREST HIM (HOLD F), OR SHOOT', '#FFC24A', 3.5);
  }

  // ---------------------------------------------------------------- Rook dealt with
  onRookDown(d) {
    const hw = G.mission.highwire;
    if (hw.rook !== 'free') return;
    hw.rook = 'dead';
    G.phases.addScore(SC.rookKill, 'ROOK KILLED');
    G.phases.objectiveDone('rook');
    G.bus.emit('rook:kill', { by: d.by });
    this.dealtAt = G.time;
    // killed before he boarded: Marsh is free, and the Corsair goes without him
    const m = this.marsh;
    if (m && m.alive && m.mode === 'dragged') { m.mode = 'free'; m.speed = 0; m.a.setBase('guestCower', { fade: 0.2 }); hw.marsh = 'safe'; G.bus.emit('marsh:safe', {}); }
    if (this.state === 'arrive' || this.state === 'hover' || this.state === 'board') {
      this.boarded = true;
      if (this.state === 'arrive') this.liftOnHover = true; else this.lift();
    }
  }
  arrest(by) {
    const rk = this.rook, hw = G.mission.highwire;
    if (!rk || !rk.alive || hw.rook !== 'free' || rk.brain.stage !== 'crawl') return;
    hw.rook = 'arrested';
    rk.brain.arrested();
    G.audio.sfx('zip', { pos: rk.pos.clone(), gain: 0.9 });
    G.phases.addScore(SC.rookArrest, 'ROOK ARRESTED');
    G.phases.objectiveDone('rook');
    G.bus.emit('rook:arrest', { by });
    this.dealtAt = G.time;
    if (G.hud) G.hud.banner('ROOK IN CUFFS', 'Silas Rook is under arrest', '#56D8FF');
  }
  recoverCore(by) {
    const hw = G.mission.highwire;
    if (hw.core !== 'taken') return;
    hw.core = 'recovered';
    if (this.caseMesh) this.caseMesh.visible = false;
    G.phases.addScore(SC.coreRecovered, 'DATA CORE RECOVERED');
    G.audio.sfx('score', { gain: 0.6 });
    G.bus.emit('core:recovered', { by });
  }
  /** The CRASH phase ends: Rook dealt with (and the core found, or its time up). */
  stepEnd() {
    if (G.phase !== 'CRASH' || this.impactAt === null || this.dealtAt === null || G.mission.result) return;
    const hw = G.mission.highwire, now = G.time;
    let at = Math.max(this.dealtAt, this.impactAt + FI.CRAWL_AFTER) + FI.END_AFTER;
    if (hw.core === 'taken') at = Math.max(at, this.impactAt + FI.CORE_GRACE);
    if (now >= at) G.phases.beginExtraction(hw.rook === 'arrested' ? 'arrest' : 'kill');
  }

  // ---------------------------------------------------------------- test shortcuts (phases.devJump)
  /** Rook and Marsh already aboard, the Corsair lifting off from its hover. */
  devAboard() {
    const c = this.corsair, rk = this.rook, m = this.marsh, P = V(HE.CORSAIR_HOVER);
    c.path = null; c.onEnd = null; c.visible = true;
    c.place(P, 0); c.hover(P, 0); c.hoverP.k = 1; c.apply();
    this.state = 'hover'; this.rec.state = 'hover';
    if (rk) { rk.brain.stage = 'aboard'; rk.hittable = false; rk.c.root.visible = false; if (rk.c.coat) rk.c.coat.setVisible(false); }
    if (m) { m.mode = 'aboard'; m.hittable = false; m.c.root.visible = false; G.mission.highwire.marsh = 'aboard'; }
    this.boarded = true;
    this.lift();
  }
  /** The crash already over: the wreck burning on the pad's edge, Marsh safe, Rook arrested or killed. */
  devDown(how) {
    const c = this.corsair, hw = G.mission.highwire;
    G.phases.go('CRASH');
    hw.corsair.state = 'down'; hw.corsair.by = 'squad'; hw.corsair.tailRotorHp = 0;
    c.crash = null; c.path = null; c.onEnd = null; c.mode = 'free'; c.tailGone = true;
    c.place(V(HE.CRASH.rest), 1.2); c.spinYaw = 0; c.spinRate = 0; c.sway = 0; c.tilt = 0.45; c.pitch = 0.18; c.rps = 0.4; c.rpsTarget = 0;
    c.m.search.intensity = 0; c.m.beam.visible = false;
    c.apply();
    this.state = 'crash';
    this.onImpact();
    for (const b of this.blades) b.mesh.visible = false;
    const m = this.marsh;
    if (m) { m.mode = 'free'; m.hittable = true; m.c.root.visible = true; m.pos.set(...FI.MARSH_LAND); m.floorY = PAD_Y; m.a.setBase('guestCower', { fade: 0 }); hw.marsh = 'safe'; }
    const rk = this.rook;
    const at = V(FI.ROOK_CRAWL), to = V(FI.CRAWL_TO);
    rk.gone = false;
    rk.brain.startCrawl(at, Math.atan2(-(to.x - at.x), -(to.z - at.z)));
    if (how === 'arrest') this.arrest(G.local ? G.local.id : null);
    else rk.takeHit({ victim: rk, part: 'head', seg: 'head', point: rk.pos.clone().setY(PAD_Y + 0.3), normal: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(0, -1, 0),
      damage: 100, weapon: 'mk7', distance: 5, lethal: false, throughAndThrough: false, by: G.local ? G.local.id : null, raw: 100 });
  }

  // ---------------------------------------------------------------- the interactions (hold F)
  get interactions() {
    if (this._inter) return this._inter;
    const near = (p, x, z) => { const wk = p.hwWalk; return wk ? Math.hypot(wk.pos.x - x, wk.pos.z - z) : 99; };
    this._inter = [
      {
        id: 'hwArrestRook', hold: FI.ARREST_HOLD,
        at: (p) => {
          const rk = this.rook;
          if (!rk || !rk.alive || !rk.brain || rk.brain.stage !== 'crawl' || G.mission.highwire.rook !== 'free') return null;
          const d = near(p, rk.pos.x, rk.pos.z);
          return d <= FI.ARREST_DIST ? ['ARREST, or shoot', d] : null;
        },
        onHold: (p) => { if (this.working !== p.id) { this.working = p.id; G.audio.sfx('cloth', { gain: 0.6 }); } },
        onRelease: () => { this.working = null; },
        onDone: (p) => { this.working = null; this.arrest(p.id); }
      },
      {
        id: 'hwRecoverCore', hold: FI.CORE_HOLD,
        at: (p) => {
          if (G.mission.highwire.core !== 'taken' || this.impactAt === null || !this.caseMesh || !this.caseMesh.visible) return null;
          const c = this.caseMesh.position, d = near(p, c.x, c.z);
          return d <= FI.CORE_R ? ['Recover the data core', d + 0.5] : null;
        },
        onHold: () => {},
        onDone: (p) => this.recoverCore(p.id)
      }
    ];
    return this._inter;
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    if (this.state === 'idle') return;
    const rdt = CONFIG.DT;
    const c = this.corsair, rook = this.rook;
    if (this.gunner && this.gunner.alive) this.gunner.c.root.visible = c.visible;
    if (FINALE_PHASES.has(G.phase)) {
      if (this.state === 'hover' && this.liftOnHover) { this.liftOnHover = false; this.lift(); }
      if (this.state === 'hover') this.steerHover(dt);
      // the board: 45 s in, or his cover down
      if (G.phase === 'FINALE' && !this.boardDue && rook && rook.alive && (G.phaseTime >= FI.HOVER_T || this.coverDown)) {
        this.boardDue = true;
        rook.brain.hurry = true;
      }
      if (this.boardDue && !this.boarded && rook && rook.alive && rook.brain.stage === 'wait' && (this.state === 'hover' || this.state === 'board')) this.goBoard();
      if (rook && rook.brain && (rook.brain.stage === 'door' || rook.brain.stage === 'board')) c.toWorld(_a.set(FI.DOOR_STEP[0], 0, FI.DOOR_STEP[1]), rook.brain.door).setY(PAD_Y);
      // too high: gone
      if (this.state === 'climb' && c.pos.y > FI.FAIL_ALT && !G.mission.result) G.phases.fail('escape');
    }
    this.placeMarsh(dt);
    if (this.marsh) this.marsh.step(dt);
    // the crash, in real seconds
    if (this.crashT >= 0) {
      const t0 = this.crashT;
      this.crashT += rdt;
      const t = this.crashT;
      if (t0 < FI.MARSH_OUT && t >= FI.MARSH_OUT) this.marshOut();
      if (t0 < FI.CRASH_SLOWMO_T && t >= FI.CRASH_SLOWMO_T && this.wide) this.endWide();
      if (t0 < FI.CRAWL_AFTER && t >= FI.CRAWL_AFTER) this.rookOut();
      this.stepMarshFly(rdt);
    }
    this.stepBlades(dt);
    this.stepFire(dt);
    this.stepEnd();
    if (this.caseMesh && this.caseMesh.visible) this.caseLight.emissiveIntensity = 1.2 + Math.sin(G.time * 6) * 1.0;
  }
  /** Marsh beside Rook while he drags her (half a step ahead and to his left), and in through the door at the board. */
  placeMarsh() {
    const m = this.marsh, rk = this.rook;
    if (!m || !m.alive || !rk) return;
    if (m.mode === 'dragged' && rk.alive) {
      const fw = _a.set(-Math.sin(rk.yaw), 0, -Math.cos(rk.yaw)), right = _b.set(Math.cos(rk.yaw), 0, -Math.sin(rk.yaw));
      m.pos.copy(rk.pos).addScaledVector(fw, FI.MARSH_AHEAD).addScaledVector(right, -FI.MARSH_SIDE);
      const st = rk.brain.stage;
      if (st === 'drag' && this.way) m.pos.y = this.way.at(rk.brain.s + FI.MARSH_AHEAD, _c).y;
      else m.pos.y = rk.pos.y;
      m.floorY = m.pos.y;
      m.yaw = rk.yaw;
      m.speed = rk.speed;
      // at the step: she goes up first
      if (st === 'board') this.marshBoard();
    }
  }
  marshBoard() {
    const m = this.marsh;
    m.mode = 'board'; m.speed = 0;
    m.a.play('rookBoard', { fade: 0.1 });
    const off = m.a.on((name) => {
      if (name !== 'aboard') return;
      off();
      if (!m.alive || m.mode !== 'board') return;
      m.mode = 'aboard'; m.hittable = false; m.c.root.visible = false;
      G.mission.highwire.marsh = 'aboard';
    });
  }

  frame() {
    if (this.state === 'idle') return;
    if (this.rook && this.rook.frame) this.rook.frame();
    // the wide shot follows the falling Corsair
    if (this.wide) {
      const r = G.rig, c = this.corsair;
      _a.copy(c.pos).lerp(_b.set(...HE.CRASH.rest), 0.35);
      this.wide.look.lerp(_a, 0.12);
      r.cine.pos.set(...FI.CRASH_CAM.pos); r.cine.look.copy(this.wide.look); r.cine.fov = FI.CRASH_CAM.fov;
    }
    const a = G.audio;
    if (a) a.loop('hwFire', this.impactAt !== null && !G.cinematicHide ? { gain: 1, pos: _c.set(...HE.CRASH.rest).setY(PAD_Y + 1) } : { gain: 0 });
  }
  dispose() { this.reset(); this._inter = null; }
}

/** The shortest distance from segment a-b to a standing body's axis (feet f, height hgt). */
function segToBody(a, b, f, hgt) {
  // sample the moving fragment's path (short each step) against the vertical segment
  let best = Infinity;
  for (let i = 0; i <= 4; i++) {
    const k = i / 4, x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k;
    const yy = clamp(y, f.y, f.y + hgt);
    const d = Math.hypot(x - f.x, y - yy, z - f.z);
    if (d < best) best = d;
  }
  return best;
}
function closestY(a, b, f) {
  let best = Infinity, by = a.y;
  for (let i = 0; i <= 4; i++) {
    const k = i / 4, x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k, d = Math.hypot(x - f.x, z - f.z);
    if (d < best) { best = d; by = a.y + (b.y - a.y) * k; }
  }
  return by;
}
