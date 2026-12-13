// Rotor wash: a downward column under each rotor (radius R) that spreads out along the ground. Induced velocity
// sqrt(T / (2 rho A)), about 11.6 m/s for a 7,000 kg Wraith. Within 1.5R of the axis and less than 15 m below the
// rotor, characters feel an outward push of 120 (1 - d / 1.5R) N, walking into it is 30% slower, aim sway doubles and
// hostiles shoot at 70% accuracy. Rain inside the column follows the flow (the storm's rain shader), and loose
// debris (papers, cups, leaves) is flung outwards.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';

const W = HW.wash;
const _d = new THREE.Vector3(), _h = new THREE.Vector3();

/** Induced velocity (m/s) for a mass (kg) and rotor radius (m): sqrt(T / (2 rho A)). */
export function inducedVelocity(mass = HW.heli.WRAITH.mass, R = HW.heli.WRAITH.rotorR) {
  const T = mass * HW.frame.GRAVITY, A = Math.PI * R * R;
  return Math.sqrt(T / (2 * HW.frame.AIR_DENSITY * A));
}

export class RotorWash {
  constructor(root) {
    this.sources = [];        // Heli controllers whose rotor is turning
    this.debris = [];
    // loose debris: small paper and leaf quads, one instanced draw
    const g = BAG.add(new THREE.PlaneGeometry(0.14, 0.1));
    this.mesh = new THREE.InstancedMesh(g, BAG.add(new THREE.MeshStandardMaterial({ color: '#d9d4c6', roughness: 0.9, side: THREE.DoubleSide, vertexColors: false })), 40);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(this.mesh);
    this.spawnT = 0;
  }
  add(heli) { if (!this.sources.includes(heli)) this.sources.push(heli); }
  remove(heli) { const i = this.sources.indexOf(heli); if (i >= 0) this.sources.splice(i, 1); }

  /**
   * The wash at a point (TF): { k (0..1), force (N, outward, horizontal), dir (unit outward) } summed over every rotor.
   * k is 1 on the axis and 0 at 1.5R; it is 0 more than 15 m below the rotor or above it.
   */
  at(p, out = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() }) {
    out.k = 0; out.force.set(0, 0, 0); out.dir.set(0, 0, 0);
    for (const h of this.sources) {
      if (h.rps < 1) continue;
      const R = h.m.rotorR;
      h.hub(_h);
      const depth = _h.y - p.y;
      if (depth < 0 || depth > W.DEPTH) continue;
      _d.set(p.x - _h.x, 0, p.z - _h.z);
      const d = _d.length();
      if (d > W.SPREAD * R) continue;
      const spin = Math.min(1, h.rps / h.fullRps);
      const k = (1 - d / (W.SPREAD * R)) * spin;
      if (d > 1e-3) _d.multiplyScalar(1 / d); else _d.set(1, 0, 0);
      out.force.addScaledVector(_d, W.FORCE * k);
      out.dir.add(_d);
      out.k = Math.max(out.k, k);
    }
    if (out.dir.lengthSq() > 0) out.dir.normalize();
    return out;
  }
  /** Walking speed multiplier for a move direction (unit, TF): 0.7 into the wash, 1 otherwise. */
  walkMult(p, moveDir) {
    const w = this.at(p, this._tmp || (this._tmp = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() }));
    if (w.k <= 0) return 1;
    const into = -(moveDir.x * w.dir.x + moveDir.z * w.dir.z);
    return into > 0.2 ? 1 - W.WALK_SLOW * Math.min(1, w.k * 2) : 1;
  }
  /** Aim sway multiplier (x2 in the wash) and hostile accuracy multiplier (x0.7). */
  swayMult(p) { return this.at(p, this._tmp2 || (this._tmp2 = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() })).k > 0.05 ? W.SWAY : 1; }
  accuracyMult(p) { return this.at(p, this._tmp3 || (this._tmp3 = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() })).k > 0.05 ? W.ACCURACY : 1; }

  /** Rain flow for the storm (the two strongest rotors) and the flung debris. */
  step(dt, storm, floorAt) {
    storm.washes.length = 0;
    for (const h of this.sources) if (h.rps > 1 && storm.washes.length < 2) storm.washes.push({ pos: h.hub(new THREE.Vector3()), k: Math.min(1, h.rps / h.fullRps) });
    // debris: while a rotor is low over a surface, papers and leaves lift off it and fly outwards
    this.spawnT -= dt;
    for (const h of this.sources) {
      if (h.rps < 2) continue;
      const hub = h.hub(_h);
      const fy = floorAt(hub.x, hub.y - 0.5, hub.z);
      if (hub.y - fy > W.DEPTH || this.spawnT > 0) continue;
      this.spawnT = 0.08;
      if (this.debris.length >= 40) this.debris.shift();
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * h.m.rotorR;
      this.debris.push({
        p: new THREE.Vector3(hub.x + Math.cos(a) * r, fy + 0.05, hub.z + Math.sin(a) * r),
        v: new THREE.Vector3(Math.cos(a) * (6 + Math.random() * 6), 1 + Math.random() * 3, Math.sin(a) * (6 + Math.random() * 6)),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), life: 2.5 + Math.random()
      });
    }
    const m4 = this._m || (this._m = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), one = this._one || (this._one = new THREE.Vector3(1, 1, 1));
    let n = 0;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) { this.debris.splice(i, 1); continue; }
      d.v.y -= 2.5 * dt;                      // paper falls slowly: heavy drag
      d.v.multiplyScalar(1 - 0.6 * dt);
      d.p.addScaledVector(d.v, dt);
      d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
      q.setFromEuler(d.rot);
      this.mesh.setMatrixAt(n++, m4.compose(d.p, q, one));
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.debris.length = 0; this.mesh.count = 0; }
}
