// Combat effects that are not gore: surface impacts (sparks, dust, seat-fabric fluff, glass, bullet holes), muzzle
// flashes with a 50 ms light, ejected casings that bounce, flashbang flash and smoke, and thermal lance sparks.
// It also owns the shared particle layers (blood, glow, smoke) that gore.js draws into. Everything is in the
// Airliner Frame (AF): the layers hang off the airliner group, holes and lights off the cabin group.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';
import { ParticleLayer, DecalSet, pointScale } from './particles.js';
import { makeBulletHoles, makeStar } from './textures.js';

const CB = CONFIG.cabin, W = CONFIG.weapons;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler();
const LIGHT_OF_MODE = { silent: 0.38, alarm: 1.0, dive: 0.6, dark: 0.2 };
const rnd = (a, b) => a + Math.random() * (b - a);
const DEBRIS = ['#F2F0E8', '#E6E0CF', '#D6DCE3', '#C8382E', '#FFFFFF', '#8FB4D8'];

/** A random unit vector within `deg` of axis (unit), written to out. */
export function coneDir(axis, deg, out) {
  const a = Math.random() * Math.PI * 2, c = 1 - Math.random() * (1 - Math.cos(deg * Math.PI / 180));
  const s = Math.sqrt(1 - c * c);
  // basis around axis
  _t1.set(Math.abs(axis.y) < 0.9 ? 0 : 1, Math.abs(axis.y) < 0.9 ? 1 : 0, 0).cross(axis).normalize();
  _t2.crossVectors(axis, _t1);
  return out.copy(axis).multiplyScalar(c).addScaledVector(_t1, Math.cos(a) * s).addScaledVector(_t2, Math.sin(a) * s);
}

export class Effects {
  constructor(airliner, cabin) {
    this.al = airliner; this.cab = cabin;
    const P = CONFIG.gore.PARTICLES;
    this.blood = new ParticleLayer(airliner.group, Math.round(P * 0.58), 'blood');
    this.glow = new ParticleLayer(airliner.group, Math.round(P * 0.24), 'glow');
    this.smoke = new ParticleLayer(airliner.group, P - Math.round(P * 0.58) - Math.round(P * 0.24), 'smoke');
    this.layers = [this.blood, this.glow, this.smoke];
    this.holes = new DecalSet(cabin.group, makeBulletHoles(), 2, 2, W.MAX_BULLET_HOLES, { roughness: 0.8 });
    // lights: created now so the shader warm-up sees them (intensity 0 until a shot)
    this.muzzleLight = new THREE.PointLight('#FFC98A', 0, 7, 2);
    this.flashLight = new THREE.PointLight('#F4F8FF', 0, 16, 1.6);
    cabin.group.add(this.muzzleLight, this.flashLight);
    this.muzzleT = 0; this.flashT = 0; this.muzzleI = 0;
    // third-person muzzle flashes (hijackers, squadmates): pooled star sprites
    const star = makeStar(64);
    this.sprites = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, color: new THREE.Color(3.2, 2.4, 1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.visible = false; s.renderOrder = 8; s.userData.t = 0;
      cabin.group.add(s);
      this.sprites.push(s);
    }
    this.spriteI = 0;
    // casings: one instanced brass cylinder
    const cg = new THREE.CylinderGeometry(0.0045, 0.0045, 0.019, 6);
    this.casingMesh = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: '#B8862E', roughness: 0.35, metalness: 0.9 }), 48);
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.count = 0; this.casingMesh.frustumCulled = false;
    cabin.group.add(this.casingMesh);
    this.casings = [];
    this.casingI = 0;
    this.light = 0.38;
  }

  /** AF -> world (a shared temp: consume at once). */
  world(p, out = _w) { return this.al.toWorld(p, out); }
  sfx(name, pAF, opts = {}) { if (G.audio) G.audio.sfx(name, Object.assign({ pos: this.world(pAF, new THREE.Vector3()) }, opts)); }

  // ---------------------------------------------------------------- impacts
  /** A round hitting a cabin surface: point and normal (AF), dir the round's direction, surface from raycastCabin. */
  impact(point, normal, surface, dir, opts = {}) {
    const B = this.glow, S = this.smoke;
    const refl = _v.copy(dir).addScaledVector(normal, -2 * dir.dot(normal)).normalize();
    let cell = 0, size = 0.07, sound = 'plastic';
    const quiet = opts.quiet;
    switch (surface) {
      case 'steel': case 'door':
        cell = 1; sound = 'metal';
        for (let i = 0; i < 9; i++) { coneDir(refl, 35, _n).multiplyScalar(rnd(2.5, 7)); B.emit(point.x, point.y, point.z, _n.x, _n.y, _n.z, rnd(0.12, 0.38), 0.022, 0.01, '#FFE2A0', '#FF5A10', 1, 9.81, 0.6); }
        this.dust(point, normal, '#6E6C68', 2);
        if (!quiet && Math.random() < 0.3) this.sfx('ricochet', point, { gain: 0.6 });
        break;
      case 'window':
        cell = 3; size = 0.13; sound = 'glass';
        for (let i = 0; i < 6; i++) { coneDir(normal, 55, _n).multiplyScalar(rnd(0.8, 2.2)); B.emit(point.x, point.y, point.z, _n.x, _n.y, _n.z, rnd(0.3, 0.6), 0.012, 0.008, '#9AA8B8', '#3A4048', 0.8, 9.81, 0.5); }
        if (!quiet) this.sfx('windowCrack', point, { gain: 0.8 });
        break;
      case 'fabric':
        cell = 2; size = 0.08; sound = 'fabric';
        for (let i = 0; i < 8; i++) { coneDir(normal, 50, _n).multiplyScalar(rnd(0.4, 1.4)); S.emit(point.x, point.y, point.z, _n.x, _n.y, _n.z, rnd(0.9, 1.6), 0.018, 0.026, '#4A5064', '#3A3E4C', 0.95, 1.2, 1.8); }
        this.dust(point, normal, '#5A5A62', 2);
        break;
      case 'carpet':
        cell = 2; size = 0.06; sound = 'fabric';
        this.dust(point, normal, '#4A4640', 4);
        break;
      case 'body':
        // Gore Off: sparks and dust only
        for (let i = 0; i < 3; i++) { coneDir(refl, 40, _n).multiplyScalar(rnd(1.5, 4)); B.emit(point.x, point.y, point.z, _n.x, _n.y, _n.z, rnd(0.08, 0.2), 0.016, 0.008, '#FFE2A0', '#FF7A20', 0.8, 9.81, 0.6); }
        this.dust(point, normal, '#77736C', 4);
        if (!quiet) this.sfx('fabric', point, { gain: 0.7 });
        return;
      default: // plastic trim, hull sidewall, ceiling panels
        cell = 0; sound = 'plastic';
        this.dust(point, normal, '#8C887E', 5);
        for (let i = 0; i < 3; i++) { coneDir(normal, 60, _n).multiplyScalar(rnd(1, 3)); S.emit(point.x, point.y, point.z, _n.x, _n.y, _n.z, rnd(0.4, 0.8), 0.012, 0.012, '#B8B4AA', '#8A867E', 1, 9.81, 0.3); }
    }
    if (!opts.noHole) this.holes.add(point, normal, size * rnd(0.85, 1.15), cell, 0xffffff, 1);
    if (!quiet) this.sfx(sound, point, { gain: opts.gain ?? 0.7, rate: rnd(0.9, 1.15) });
  }

  dust(point, normal, colour, n) {
    for (let i = 0; i < n; i++) {
      coneDir(normal, 40, _n).multiplyScalar(rnd(0.3, 1.2));
      this.smoke.emit(point.x + normal.x * 0.02, point.y + normal.y * 0.02, point.z + normal.z * 0.02, _n.x, _n.y, _n.z, rnd(0.5, 0.9), 0.05, rnd(0.25, 0.4), colour, colour, 0.45, -0.15, 2.5);
    }
  }

  // ---------------------------------------------------------------- muzzle flashes and casings
  /** A shot from someone else's gun (third person) at muzzle (AF) along dir: star sprite, light and smoke wisp. */
  muzzle(pos, dir, scale = 1, suppressed = false) {
    const s = this.sprites[this.spriteI]; this.spriteI = (this.spriteI + 1) % this.sprites.length;
    s.position.copy(pos).addScaledVector(dir, 0.04);
    s.scale.setScalar((suppressed ? 0.12 : 0.32) * scale * rnd(0.8, 1.2));
    s.material.rotation = Math.random() * Math.PI;
    s.visible = true; s.userData.t = 0.05;
    this.flashAt(pos, suppressed ? 0.6 : 1.4);
    this.smoke.emit(pos.x, pos.y, pos.z, dir.x * 0.6, dir.y * 0.6 + 0.1, dir.z * 0.6, 0.6, 0.03, 0.18, '#8A8A8A', '#6A6A6A', 0.25, -0.2, 2);
  }
  /** The 50 ms muzzle light at a point (AF). */
  flashAt(pos, intensity = 1) {
    this.muzzleLight.position.copy(pos);
    this.muzzleI = Math.max(this.muzzleI * (this.muzzleT > 0 ? 1 : 0), 4 * intensity);
    this.muzzleT = 0.05;
  }
  /** An ejected casing at pos (AF) with velocity vel (AF). */
  casing(pos, vel) {
    let c = this.casings[this.casingI];
    if (!c) { c = { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), t: 0, rest: false, i: this.casingI, bounced: false }; this.casings[this.casingI] = c; }
    this.casingI = (this.casingI + 1) % 48;
    c.p.copy(pos); c.v.copy(vel); c.t = 0; c.rest = false; c.bounced = false;
    c.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.w.set(rnd(-25, 25), rnd(-25, 25), rnd(-25, 25));
    this.casingMesh.count = Math.max(this.casingMesh.count, this.casings.length);
  }

  // ---------------------------------------------------------------- flashbang and lance
  flashbang(pos) {
    this.flashLight.position.copy(pos);
    this.flashT = 0.12;
    for (let i = 0; i < 40; i++) {
      _n.set(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 9));
      this.glow.emit(pos.x, pos.y, pos.z, _n.x, _n.y, _n.z, rnd(0.1, 0.35), 0.03, 0.01, '#FFFFFF', '#FFD080', 1, 6, 1.5);
    }
    for (let i = 0; i < 14; i++) {
      _n.set(rnd(-1, 1), rnd(-0.2, 0.8), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.4, 1.6));
      this.smoke.emit(pos.x, pos.y, pos.z, _n.x, _n.y, _n.z, rnd(3, 5), 0.3, rnd(1.6, 2.4), '#B4B4B0', '#8A8A88', 0.4, -0.04, 1.6);
    }
  }
  /** Thermal lance sparks at the tip (AF) cutting along dir. */
  lance(pos, dir, k = 1) {
    for (let i = 0; i < 3 * k; i++) {
      coneDir(_v.copy(dir).negate(), 70, _n).multiplyScalar(rnd(2, 6));
      this.glow.emit(pos.x, pos.y, pos.z, _n.x, _n.y, _n.z, rnd(0.25, 0.7), 0.02, 0.008, '#FFF2C0', '#FF6A10', 1, 9.81, 0.4);
    }
    // a thin curl of smoke that rises away from the cutter's face
    if (Math.random() < 0.05 * k) this.smoke.emit(pos.x, pos.y, pos.z + 0.05, rnd(-0.1, 0.1), 0.5, 0.15, 1.2, 0.06, 0.35, '#6A6A66', '#4A4A48', 0.16, -0.2, 1);
    this.flashAt(pos, 0.5);
  }

  /** Loose cabin items in the dive: paper, napkins and cup lids tumbling past pos (AF), drifting along dir. */
  debris(pos, n = 1, dir = null) {
    for (let i = 0; i < n; i++) {
      const c = DEBRIS[Math.floor(Math.random() * DEBRIS.length)];
      const dx = dir ? dir.x : 0, dz = dir ? dir.z : 0;
      this.smoke.emit(pos.x + rnd(-1.2, 1.2), pos.y + rnd(-0.6, 0.5), pos.z + rnd(-2.2, 2.2),
        rnd(-1.2, 1.2) + dx * 2, rnd(-0.4, 1.6), rnd(-1.2, 1.2) + dz * 2, rnd(0.9, 1.7), 0.03, 0.026, c, c, 0.95, 2.2, 1.1);
    }
  }

  // ---------------------------------------------------------------- per step
  update(dt) {
    const floorY = this.cab.floorAt ? (this.floorFn || (this.floorFn = (x, y, z) => this.cab.floorAt(x, y, z))) : CB.FLOOR_Y;
    for (const L of this.layers) L.update(dt, floorY);
    this.holes.update(dt);
    // lights
    if (this.muzzleT > 0) { this.muzzleT -= dt; this.muzzleLight.intensity = this.muzzleT > 0 ? this.muzzleI : 0; }
    if (this.flashT > 0) { this.flashT -= dt; this.flashLight.intensity = this.flashT > 0 ? 160 * (this.flashT / 0.12) : 0; }
    for (const s of this.sprites) if (s.visible) { s.userData.t -= dt; if (s.userData.t <= 0) s.visible = false; }
    // casings: gravity, bounce on the floor, settle
    let dirty = false;
    for (const c of this.casings) {
      if (!c || c.rest) continue;
      c.t += dt;
      c.v.y -= 9.81 * dt;
      c.p.addScaledVector(c.v, dt);
      c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
      if (c.p.y < floorY + 0.005) {
        c.p.y = floorY + 0.005;
        if (Math.abs(c.v.y) > 0.6) {
          c.v.y = -c.v.y * 0.35; c.v.x *= 0.5; c.v.z *= 0.5; c.w.multiplyScalar(0.5);
          if (!c.bounced) { c.bounced = true; this.sfx('casing', c.p, { gain: 0.35, rate: rnd(0.9, 1.1) }); }
        } else { c.v.set(0, 0, 0); c.rest = true; c.r.x = Math.PI / 2; c.r.z = 0; }
      }
      _q.setFromEuler(c.r);
      _m.compose(c.p, _q, _s);
      this.casingMesh.setMatrixAt(c.i, _m);
      dirty = true;
    }
    if (dirty) this.casingMesh.instanceMatrix.needsUpdate = true;
  }

  /** Per render frame: point sizes follow the camera, colours follow the cabin's light. */
  frame() {
    const sc = pointScale();
    const cab = this.cab;
    const target = cab.active ? (LIGHT_OF_MODE[cab.mode] ?? 0.4) : 0.4;
    this.light += (target - this.light) * 0.1;
    for (const L of this.layers) { L.setScale(sc); if (L.kind !== 'glow') L.setLight(this.light); }
  }

  clear() {
    for (const L of this.layers) L.clear();
    this.holes.clear();
    this.casings.length = 0; this.casingI = 0; this.casingMesh.count = 0;
    for (const s of this.sprites) s.visible = false;
    this.muzzleLight.intensity = 0; this.flashLight.intensity = 0; this.muzzleT = this.flashT = 0;
  }
}
