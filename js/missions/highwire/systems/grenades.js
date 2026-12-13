// Frag grenades and every explosion inside Halcyon Tower (Gameplay: Frag grenades; Gore additions: Explosions, Frame
// charge victims, Blown out of the tower):
//  - a merc's frag leaves his hand and flies to where he aimed it, bounces off whatever it meets (restitution 0.35),
//    rolls, and goes off 1.5 s after release: a 6 m blast, 120 damage at the centre falling off linearly. A red icon
//    marks each live one on screen (hud.js). Guests within 4 m of where it lands scramble 3 m away and kneel again;
//  - blast(BlastInfo { point, radius, damage, source, by, close }) is the one explosion: the bang, the flash, the shake
//    and the noise; glass close by bursts; players, hostiles, guests and the bodies already down take their share
//    (behind a wall, nothing); a body is thrown 500 x (1 - d / r) N·s outward; gore.blast() draws the rest;
//  - a frame charge going off beside a merc (within 2 m, inside the pane) hits him for 60 with flying glass, and a merc
//    killed within 2 m of a blown exterior pane goes out through it half the time, screaming as he falls.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { BAG } from '../models/kit.js';
import { FP_STATES } from '../../../entities/player.js';
import { clamp } from '../../../utils.js';

const GR = HW.hostiles.GRENADE, BL = HW.hostiles.BLAST, CH = HW.hostiles.CHARGE;
const GRAV = 9.81;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _v = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3() };
const _uv = {};
const rnd = (a, b) => a + Math.random() * (b - a);

/** A frag's body: an olive egg with its fuse head and spoon (shared by every grenade). */
let KIT = null;
function fragKit() {
  if (KIT) return KIT;
  const body = new THREE.SphereGeometry(GR.r, 12, 8); body.scale(1, 1.3, 1);
  const head = new THREE.CylinderGeometry(GR.r * 0.35, GR.r * 0.4, GR.r * 0.6, 8); head.translate(0, GR.r * 1.55, 0);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(BAG.add(body), BAG.add(new THREE.MeshStandardMaterial({ color: '#3d4a2c', roughness: 0.75, metalness: 0.1 }))));
  g.add(new THREE.Mesh(BAG.add(head), BAG.add(new THREE.MeshStandardMaterial({ color: '#8b8d88', roughness: 0.35, metalness: 0.9 }))));
  KIT = g;
  return KIT;
}
export function resetFragKit() { KIT = null; }

// ================================================================ the one explosion
/**
 * An explosion: BlastInfo { point (TF), radius, damage, source, by, close }. Returns the bodies it caught.
 * Damage falls off linearly with distance and stops at walls (glass does not stop it: it bursts).
 */
export function blast(b) {
  const sp = G.world.cabin, P = b.point, R = b.radius;
  if (b.close === undefined) b.close = BL.close;
  // the bang, the flash and the shake
  G.audio.sfx('hwFrag', { pos: P.clone(), gain: 1.4, ref: 10, rate: rnd(0.92, 1.05) });
  if (G.fx) G.fx.flashAt(P, 6);
  if (G.rig) { const dc = G.rig.camera.position.distanceTo(P); G.rig.addTrauma(clamp(1 - dc / BL.shake, 0, 1) * 0.9); }
  G.bus.emit('noise', { pos: P.clone(), radius: BL.hear, kind: 'blast', by: b.by });
  // glass close by bursts outward
  const gl = sp.glass;
  if (gl) for (const pane of gl.panes) {
    if (pane.state === 'open' || pane.kind === 'floor') continue;
    pane.local(P, _uv);
    if (Math.abs(_uv.n) > BL.paneR || Math.abs(_uv.u) > pane.w / 2 + BL.paneR * 0.5 || Math.abs(_uv.v) > pane.h / 2 + BL.paneR * 0.5) continue;
    gl.blow(pane, { push: _d.subVectors(pane.centre, P).normalize().clone(), by: b.by });
  }
  const from = _a.set(P.x, P.y + 0.15, P.z);
  const bodies = [];
  // hostiles (and the bodies already down)
  for (const h of G.hijackers) {
    if (!h.c || h.gone || h.static) continue;
    const centre = new THREE.Vector3(h.pos.x, (h.floorY ?? h.pos.y) + (h.alive ? 1.1 : 0.3), h.pos.z);
    if (h.ragdoll && !h.ragdoll.frozen) { const r = h.ragdoll.pos; centre.set(r[3], r[4], r[5]); }
    const d = centre.distanceTo(P);
    if (d >= R || !sp.los(from, centre)) continue;
    const k = 1 - d / R, dir = outward(P, centre, new THREE.Vector3());
    const x = { v: h, d, dir };
    if (h.alive) {
      x.hit = hitInfo(h, centre, dir, b.damage * k, d, b);
      // inside the inner ring a hostile is torn apart: always a kill
      if (d < R * b.close) x.hit.damage = Math.max(x.hit.damage, h.health + 1);
      x.hit.velocity = throwVel(dir, k, new THREE.Vector3());
    } else if (h.ragdoll && !h.ragdoll.frozen) push(h.ragdoll, throwVel(dir, k, _v));
    bodies.push(x);
  }
  // the guests (a flattened guest takes half)
  if (G.passengers && G.passengers.targets) for (const t of G.passengers.targets()) {
    if (!t.hittable || !t.pos) continue;
    const centre = t.pos.clone(); centre.y += t.low ? 0.3 : 0.7;
    const d = centre.distanceTo(P);
    if (d >= R || !sp.los(from, centre)) continue;
    const k = 1 - d / R, dir = outward(P, centre, new THREE.Vector3());
    if (t.prepare) t.prepare();
    const x = { v: t, d, dir, hit: hitInfo(t, centre, dir, b.damage * k * (t.low ? 0.5 : 1), d, b) };
    x.hit.velocity = throwVel(dir, k, new THREE.Vector3());
    bodies.push(x);
  }
  // the players
  for (const p of G.players.values()) {
    if (!p.local || !FP_STATES.has(p.state) || !p.cc || !G.combat) continue;
    const cc = p.cc, centre = _b.set(cc.pos.x, cc.pos.y + Math.max(0.3, cc.eye() - 0.42), cc.pos.z);
    const d = centre.distanceTo(P);
    if (d >= R || !sp.los(from, centre)) continue;
    G.combat.damagePlayer(p, b.damage * (1 - d / R), { part: 'blast', dir: outward(P, centre, new THREE.Vector3()), by: b.by, weapon: b.source });
  }
  // the gore first (the limbs go before the bodies fall), then the damage
  if (G.gore) G.gore.blast(b, bodies);
  for (const x of bodies) if (x.hit) { x.v.takeHit(x.hit); G.bus.emit('hit', x.hit); }
  G.bus.emit('blast', { point: P.clone(), radius: R, source: b.source, by: b.by });
  return bodies;
}
/** From the blast to a body, tipped up a little (bodies go up and out). */
function outward(P, c, out) {
  out.subVectors(c, P);
  if (out.lengthSq() < 1e-6) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
  out.y = Math.max(out.y, 0); out.normalize();
  return out;
}
/** The throw: 500 x (1 - d / r) N·s over the body's mass, outward and partly up (m/s). */
function throwVel(dir, k, out) {
  const v = BL.impulse * k / BL.mass;
  return out.copy(dir).multiplyScalar(v).setY(dir.y * v + v * BL.lift);
}
/** A body already down: its ragdoll's particles gain the throw. */
function push(r, vel) {
  const dt = CONFIG.DT;
  for (let i = 0; i < r.n; i++) { r.prev[i * 3] -= vel.x * dt; r.prev[i * 3 + 1] -= vel.y * dt; r.prev[i * 3 + 2] -= vel.z * dt; }
  r.t = Math.min(r.t, 0.5);
}
function hitInfo(v, point, dir, damage, d, b) {
  return { victim: v, part: 'chest', seg: 'chest', point: point.clone(), normal: dir.clone().negate(), dir: dir.clone(), damage, weapon: b.source,
    distance: d, lethal: false, throughAndThrough: false, by: b.by, blast: true, raw: damage };
}

// ================================================================ the frags in the air and on the floor
export class GrenadeSystem {
  constructor(mission) {
    this.mission = mission;
    this.list = [];
    // frame charges at the windows: the men standing beside the glass
    hwOn('breach:blow', (d) => { if (d.panes) this.chargeVictims(d.panes); });
    // a merc dying beside a blown exterior pane may go out through it
    hwOn('kill', (d) => this.maybeOut(d.id));
    hwOn('mission:reset', () => this.clear());
    hwOn('checkpoint:restart', () => this.clear());
  }
  get root() { return this.mission.w ? this.mission.w.root : null; }

  /** A frag from a merc's hand (TF) aimed at a point (TF). */
  throwFrag(from, to, by) {
    const root = this.root;
    if (!root) return null;
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    const t = GR.flight[0] + (GR.flight[1] - GR.flight[0]) * clamp(d / GR.range, 0, 1);
    const vel = new THREE.Vector3((to.x - from.x) / t, (to.y + GR.r - from.y + 0.5 * GRAV * t * t) / t, (to.z - from.z) / t);
    const mesh = fragKit().clone();
    mesh.position.copy(from);
    root.add(mesh);
    const f = { pos: from.clone(), vel, spin: new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), t: 0, fuse: GR.fuse, by, mesh, rest: false, landed: false, id: 'frag' + (++this.n || (this.n = 1)) };
    this.list.push(f);
    G.bus.emit('frag:thrown', { id: f.id, by, from: from.clone(), to: to.clone() });
    return f;
  }
  /** Live frags for the HUD's icons: [{ pos, left }]. */
  live() { return this.list; }

  step(dt) {
    const sp = G.world.cabin;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      f.t += dt;
      if (!f.rest) this.move(f, sp, dt);
      f.mesh.position.copy(f.pos);
      if (!f.rest) { f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.y += f.spin.y * dt; f.mesh.rotation.z += f.spin.z * dt; }
      if (f.t >= f.fuse) { this.list.splice(i, 1); this.explode(f); }
    }
  }
  /** Gravity, then whatever it meets on the way: a bounce off walls and glass, a skid and a roll on floors. */
  move(f, sp, dt) {
    f.vel.y -= GRAV * dt;
    const L = f.vel.length() * dt;
    if (L < 1e-6) return;
    _d.copy(f.vel).normalize();
    const env = sp.raycast(f.pos, _d, L + GR.r, _hit);
    if (!env) { f.pos.addScaledVector(f.vel, dt); this.ground(f, sp); return; }
    f.pos.copy(env.point).addScaledVector(_d, -GR.r);
    const n = _n.copy(env.normal);
    const vn = f.vel.dot(n);
    if (vn < 0) {
      f.vel.addScaledVector(n, -(1 + GR.bounce) * vn);
      const floor = n.y > 0.7;
      // what is left along the surface: a floor's friction, a wall's scrape
      const tang = _v.copy(f.vel).addScaledVector(n, -f.vel.dot(n));
      f.vel.sub(tang).addScaledVector(tang, floor ? GR.roll : 0.8);
      f.spin.multiplyScalar(0.6);
      if (-vn > 1.2) G.audio.sfx('hwFragBounce', { pos: f.pos.clone(), gain: clamp(-vn / 6, 0.3, 1), rate: rnd(0.9, 1.1) });
      if (floor) this.touch(f);
      if (floor && f.vel.lengthSq() < 0.16) this.settle(f, sp);
    }
  }
  /** Never through a floor: the space's own floor under it as the last word. */
  ground(f, sp) {
    const fy = sp.floorAt(f.pos.x, f.pos.y + 0.3, f.pos.z);
    if (f.pos.y - GR.r >= fy) return;
    f.pos.y = fy + GR.r;
    if (f.vel.y < 0) {
      if (-f.vel.y > 1.2) G.audio.sfx('hwFragBounce', { pos: f.pos.clone(), gain: clamp(-f.vel.y / 6, 0.3, 1) });
      f.vel.y = -f.vel.y * GR.bounce; f.vel.x *= GR.roll; f.vel.z *= GR.roll;
    }
    this.touch(f);
    if (f.vel.lengthSq() < 0.16) this.settle(f, sp);
  }
  settle(f, sp) {
    f.rest = true; f.vel.set(0, 0, 0);
    f.pos.y = sp.floorAt(f.pos.x, f.pos.y + 0.3, f.pos.z) + GR.r;
  }
  /** First contact with a floor: the guests within 4 m see it and scramble. */
  touch(f) {
    if (f.landed) return;
    f.landed = true;
    if (G.passengers && G.passengers.scramble) G.passengers.scramble(f.pos, GR.scatter, GR.guestRun);
    G.bus.emit('frag:landed', { id: f.id, pos: f.pos.clone() });
  }
  explode(f) {
    f.mesh.removeFromParent();
    blast({ point: f.pos.clone(), radius: GR.radius, damage: GR.damage, source: 'frag', by: f.by, close: BL.close });
  }
  clear() {
    for (const f of this.list) f.mesh.removeFromParent();
    this.list.length = 0;
  }

  // ---------------------------------------------------------------- the window breach and the open glass
  /** The panes the frame charges blew (ids): anyone within 2 m inside one takes 60 and the cuts. */
  chargeVictims(ids) {
    const gl = G.world.cabin.glass;
    if (!gl) return;
    const panes = ids.map((id) => gl.byId.get(id)).filter(Boolean);
    for (const h of G.hijackers) {
      if (!h.alive || !h.c || h.state === 'cuffed') continue;
      const c = _a.set(h.pos.x, (h.floorY ?? h.pos.y) + 1.1, h.pos.z);
      let best = null, bd = CH.near;
      for (const pane of panes) {
        pane.local(c, _uv);
        // inside the tower (behind the pane's outward face) and beside it
        if (_uv.n > 0 || Math.abs(_uv.u) > pane.w / 2 + CH.near) continue;
        const d = c.distanceTo(pane.centre);
        if (d < bd) { bd = d; best = pane; }
      }
      if (!best) continue;
      const toward = _b.subVectors(best.centre, c).normalize().clone();
      const dir = toward.clone().negate();
      if (G.gore) G.gore.glassCuts(h, toward, CH.cuts);
      const hit = { victim: h, part: 'chest', seg: 'chest', point: c.clone(), normal: toward.clone(), dir, damage: CH.damage, weapon: 'charge',
        distance: bd, lethal: false, throughAndThrough: false, by: null, blast: true, raw: CH.damage };
      hit.velocity = dir.clone().multiplyScalar(BL.impulse * (1 - bd / CH.near) / BL.mass * 0.5);
      h.takeHit(hit);
      G.bus.emit('hit', hit);
    }
  }
  /** A merc killed within 2 m of a blown exterior pane: at even chance his body goes out through it. */
  maybeOut(id) {
    const h = G.hijackers.find((x) => x.id === id), gl = G.world.cabin.glass;
    if (!h || !h.ragdoll || !gl || !gl.open.length || h.role === 'sentry') return;
    const r = h.ragdoll, c = _a.set(r.pos[3], r.pos[4], r.pos[5]);
    let best = null, bd = CH.near;
    for (const pane of gl.open) { const d = c.distanceTo(pane.centre); if (d < bd) { bd = d; best = pane; } }
    if (!best || Math.random() >= CH.out) return;
    // out through the opening, past the face of the tower, and the long fall
    r.collide = null;
    r.floorY = HW.frame.STREET_Y;
    _v.copy(best.normal).multiplyScalar(CH.speed).setY(0.8);
    push(r, _v);
    h.fell = true; h.gone = true;
    G.audio.sfx('hwFallScream', { pos: c.clone(), gain: 1, ref: 10 });
    if (G.phases && G.phases.roof) G.phases.roof.falling.push({ h, t: 0 });
    G.bus.emit('hostile:fell', { id: h.id, pos: c.clone(), out: best.id });
  }
  dispose() { this.clear(); }
}
