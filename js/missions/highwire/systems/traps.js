// The tripwires on stair A (Level layout data: Floor 62; Traps and blockers): T1 across the flight between floors 61
// and 62, T2 across the floor 62 stair door, each a thin wire 0.3 m above the step tied to a charge. A wire glints only
// under a hostile's weapon light, through NVGs, or within 3 m; otherwise it is all but invisible. Hold F for 2 s at a
// wire to defuse it (+200). A player walking through one sets it off: a 5 m blast, 150 damage at the centre falling
// off linearly, and an instant Alarm.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { BAG } from '../models/kit.js';
import { blast } from './grenades.js';
import { DEG } from '../../../utils.js';

const EX = HW.exec, PW = HW.hostiles.POWER, BL = HW.hostiles.BLAST;
const COS_LIGHT = Math.cos(PW.cone / 2 * DEG);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

/** The nearest point on a segment a-b to p (out), and its distance. */
function nearest(p, a, b, out) {
  _d.subVectors(b, a);
  const t = Math.max(0, Math.min(1, _c.subVectors(p, a).dot(_d) / (_d.lengthSq() || 1)));
  out.copy(a).addScaledVector(_d, t);
  return out.distanceTo(p);
}
/** Do the 2D segments p0-p1 and a-b (x, z) cross? */
function crosses(p0, p1, a, b) {
  const d1x = p1.x - p0.x, d1z = p1.z - p0.z, d2x = b.x - a.x, d2z = b.z - a.z;
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-9) return false;
  const ex = a.x - p0.x, ez = a.z - p0.z;
  const t = (ex * d2z - ez * d2x) / den, u = (ex * d1z - ez * d1x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export class TrapSystem {
  constructor(mission) {
    this.mission = mission;
    this.wires = [];
    this.last = new Map();               // each player's last position (TF)
    this.build();
    hwOn('mission:reset', () => this.reset());
  }
  /** Each wire: the line itself (a hair of steel that only shows when it glints) and its charge taped at one end. */
  build() {
    const root = this.mission.w && this.mission.w.root;
    if (!root) return;
    const wireMat = BAG.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.4), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    const chargeGeo = BAG.add(new THREE.BoxGeometry(0.16, 0.09, 0.07));
    const chargeMat = BAG.add(new THREE.MeshStandardMaterial({ color: '#4b4f3a', roughness: 0.8 }));
    for (const [id, W] of Object.entries(EX.WIRES)) {
      const a = new THREE.Vector3(...W.a), b = new THREE.Vector3(...W.b);
      const len = a.distanceTo(b);
      const geo = BAG.add(new THREE.CylinderGeometry(0.0018, 0.0018, len, 4, 1, true));
      const mat = wireMat.clone(); BAG.add(mat);
      const line = new THREE.Mesh(geo, mat);
      line.position.copy(a).add(b).multiplyScalar(0.5);
      line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _d.subVectors(b, a).normalize());
      line.renderOrder = 6; line.visible = false; line.frustumCulled = false;
      const charge = new THREE.Mesh(chargeGeo, chargeMat);
      charge.position.copy(b).add(_d.set(0, -0.2, 0));
      const g = new THREE.Group(); g.name = 'wire' + id;
      g.add(line, charge);
      root.add(g);
      this.wires.push({ id, a, b, mid: a.clone().add(b).multiplyScalar(0.5), line, mat, charge, group: g, k: 0, phase: Math.random() * 6.28,
        interaction: this.interaction(id) });
    }
    this.reset();
  }
  get interactions() { return this.wires.map((w) => w.interaction); }
  wire(id) { return this.wires.find((w) => w.id === id); }
  state(id) { return G.mission.highwire.wires[id]; }
  reset() {
    this.last.clear();
    for (const w of this.wires) { w.group.visible = true; w.line.visible = false; w.k = 0; }
  }
  /** After a checkpoint restart: each wire as the mission record has it (armed, or gone). */
  restore() {
    this.last.clear();
    for (const w of this.wires) w.group.visible = this.state(w.id) === 'armed';
  }

  /** Hold F for 2 s at a wire you can see: the defuse. */
  interaction(id) {
    return {
      id: 'hwWire' + id, hold: EX.WIRE_HOLD,
      at: (p) => {
        const w = this.wire(id), wk = p.hwWalk;
        if (!w || this.state(id) !== 'armed' || !wk || !wk.pos || w.k < 0.25) return null;
        const d = nearest(_a.set(wk.pos.x, wk.pos.y + 0.3, wk.pos.z), w.a, w.b, _b);
        return d < 1.3 ? ['Defuse the tripwire', d] : null;
      },
      onHold: (p) => { const w = this.wire(id); if (!w.working && p.a) { w.working = true; p.a.play('defuseWire', { fade: 0.1 }); } },
      onRelease: (p) => { this.wire(id).working = false; if (p.a) p.a.stop('upper', 0.15); },
      onDone: (p) => { this.wire(id).working = false; this.defuse(id, p.id); }
    };
  }
  defuse(id, by, remote = false) {
    const w = this.wire(id);
    if (!w || this.state(id) !== 'armed') return;
    G.mission.highwire.wires[id] = 'defused';
    w.group.visible = false;
    G.audio.sfx('hwWireSnip', { pos: w.mid.clone(), gain: 0.8 });
    if (!remote) {
      G.phases.addScore(HW.scoring.wire, 'TRIPWIRE DEFUSED');
      G.mission.stats.wires = (G.mission.stats.wires || 0) + 1;
    }
    G.bus.emit('wire:defused', { id, by, result: 'defused', remote });
    if (G.hud) G.hud.toast('TRIPWIRE ' + id + ' DEFUSED', '#56D8FF', 2);
  }
  trigger(id, by, remote = false) {
    const w = this.wire(id);
    if (!w || this.state(id) !== 'armed') return;
    G.mission.highwire.wires[id] = 'triggered';
    w.group.visible = false;
    blast({ point: w.mid.clone(), radius: EX.WIRE_BLAST, damage: EX.WIRE_DAMAGE, source: 'wire', by: null, close: BL.close });
    if (!remote) G.phases.raiseAlarm('wire', null);
    G.bus.emit('wire:triggered', { id, by, result: 'triggered', remote });
  }

  // ---------------------------------------------------------------- per step: anyone walking through a wire
  step() {
    const live = this.wires.some((w) => this.state(w.id) === 'armed');
    if (!live) return;
    for (const p of G.players.values()) {
      if (!p.local || p.state !== 'hwInside' || !p.hwWalk || !p.hwWalk.pos) { this.last.delete(p.id); continue; }
      const pos = p.hwWalk.pos;
      const prev = this.last.get(p.id);
      if (prev) {
        for (const w of this.wires) {
          if (this.state(w.id) !== 'armed') continue;
          // the body spans the wire's height (feet below it, hips above) and the step crossed its line
          const y = (w.a.y + w.b.y) / 2;
          if (pos.y > y || pos.y + 1.0 < y) continue;
          if (crosses(prev, pos, w.a, w.b)) { this.trigger(w.id, p.id); break; }
        }
        prev.copy(pos);
      } else this.last.set(p.id, pos.clone());
    }
  }

  // ---------------------------------------------------------------- per frame: the glint
  frame(realDt, cam) {
    const cb = G.combat, nvg = !!(cb && cb.nvg && cb.enabled);
    const t = G.time || 0;
    for (const w of this.wires) {
      if (!w.group.visible) continue;
      let want = nvg ? 1 : 0;
      if (!want && nearest(cam, w.a, w.b, _a) < EX.WIRE_GLINT) want = 1;
      if (!want && G.world.cabin.mode === 'dark' && this.underLight(w)) want = 1;
      w.k += (want - w.k) * Math.min(1, realDt * 8);
      const shimmer = 0.75 + 0.25 * Math.sin(t * 9 + w.phase) * Math.sin(t * 3.7 + w.phase * 2);
      w.mat.opacity = w.k * shimmer;
      w.line.visible = w.k > 0.01;
    }
  }
  /** Is the wire's middle in the cone of a hostile's lit weapon light (within its 25 m)? */
  underLight(w) {
    for (const h of G.hijackers) {
      const lt = h.brain && h.brain.light;
      if (!lt || !lt.group.visible || !h.alive) continue;
      lt.group.getWorldPosition(_a);
      _b.subVectors(w.mid, _a);
      const d = _b.length();
      if (d > PW.lit || d < 1e-3) continue;
      const m = lt.group.matrixWorld.elements;
      _c.set(-m[8], -m[9], -m[10]).normalize();
      if (_c.dot(_b) / d > COS_LIGHT && G.world.cabin.los(_a, w.mid)) return true;
    }
    return false;
  }
  dispose() { this.wires.length = 0; this.last.clear(); }
}
