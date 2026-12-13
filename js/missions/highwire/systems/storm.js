// The night storm over Port Calder: the cloud sky, fog, the scene's base lighting, wind with gusts, lightning and
// rain. Lightning is never a real light: it lifts the ambient and hemisphere light and drives a "flash" uniform that
// the sky, the window shader and the rain all read. Wind blows from the west (towards +X).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';

const S = HW.storm;
/** The cleared sky's colours and the moonlight (Storm.setClear). */
const CLEAR = { zenith: new THREE.Color('#0b1424'), horizon: new THREE.Color('#2a3446'), moon: new THREE.Color('#c4d4ff') };
const _cm = new THREE.Vector3();
/** Uniform objects shared by every storm-lit shader (the window shader, light points, rain, the sky). */
export const STORM_U = { uTime: { value: 0 }, uFlash: { value: 0 } };

const SKY_VS = `
  varying vec3 vDir;
  void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FS = `
  uniform float uTime, uFlash; uniform vec3 uZenith, uHorizon, uGlow, uBolt; uniform float uBoltK, uClear; uniform vec3 uMoon;
  varying vec3 vDir;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
  void main(){
    vec3 d = normalize(vDir);
    float up = max(d.y, -0.2);
    vec3 col = mix(uHorizon, uZenith, smoothstep(-0.05, 0.6, up));
    // the cloud base: low, heavy, lit orange from below by the city and moving east with the wind
    vec2 uv = d.xz / max(0.08, d.y + 0.12) * 0.9 + vec2(uTime * 0.012, uTime * 0.003);
    float c = fbm(uv * 1.6);
    float c2 = fbm(uv * 4.0 + c * 2.0);
    // the storm clearing (the extraction): the cloud breaks up into ragged gaps
    float cloud = smoothstep(0.35 + 0.3 * uClear, 0.85 + 0.15 * uClear, c * 0.75 + c2 * 0.35);
    float below = smoothstep(0.45, -0.02, d.y);
    col = mix(col, uGlow * (0.6 + 0.6 * c2), cloud * (0.35 + 0.65 * below) * step(-0.02, d.y));
    col += uGlow * 0.35 * smoothstep(0.25, -0.05, d.y);
    // lightning: the whole sky lifts, brightest around the bolt
    float near = pow(max(0.0, dot(d, normalize(uBolt))), 6.0);
    col += vec3(0.55, 0.6, 0.78) * uFlash * (0.25 + cloud * 0.9 + near * 2.0 * uBoltK);
    // the moon through the gaps, and its halo
    float mc = dot(d, uMoon);
    col += uClear * (1.0 - cloud * 0.85) * (vec3(0.95, 0.96, 1.0) * smoothstep(0.99955, 0.9998, mc) + vec3(0.12, 0.15, 0.22) * pow(max(0.0, mc), 48.0));
    gl_FragColor = vec4(col, 1.0);
  }`;

const RAIN_VS = `
  attribute vec3 aOff; attribute float aEnd; attribute float aRand;
  uniform vec3 uCam, uVel; uniform float uTime, uBox, uLen, uR, uDensity; uniform vec4 uWash[2]; uniform vec4 uOpen[4];
  uniform mat4 uShInv[2]; uniform vec3 uShHalf[2];
  varying float vA;
  bool sheltered(vec3 p){
    // two extra boxes (the air station hangar, a helicopter cabin with a rider) given as inverse matrices
    for (int i = 0; i < 2; i++) {
      if (uShHalf[i].x > 0.0) { vec3 q = (uShInv[i] * vec4(p, 1.0)).xyz; if (all(lessThan(abs(q), uShHalf[i]))) return true; }
    }
    // inside the tower below the roof slab, inside the penthouse, under the pad deck
    if (p.y < 0.0 && abs(p.x) < 21.0 && abs(p.z) < 21.0 && abs(p.x) + abs(p.z) < 38.0) {
      for (int i = 0; i < 4; i++) {           // an open pane lets rain spray 3 m into the room
        vec4 o = uOpen[i];
        if (o.w > 0.0 && distance(p, o.xyz) < o.w) return false;
      }
      return true;
    }
    if (p.y < 5.5 && abs(p.x) < 8.0 && abs(p.z) < 8.0) return true;
    if (p.y < 5.7 && abs(p.x) < 11.0 && abs(p.z) < 11.0 && abs(p.x) + abs(p.z) < 15.5) return true;
    return false;
  }
  void main(){
    float k = 0.85 + 0.3 * aRand;
    vec3 v = uVel * k;
    vec3 p = aOff + v * uTime;
    p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
    // rotor wash: inside the column under a rotor the drops follow the flow (down at 10, then out and round at 12)
    for (int i = 0; i < 2; i++) {
      vec4 w = uWash[i];
      if (w.w <= 0.0) continue;
      vec3 d = p - w.xyz; float hd = length(d.xz); float below = -d.y;
      float inCol = w.w * (1.0 - smoothstep(uR, uR * 1.5, hd)) * step(0.0, below) * (1.0 - smoothstep(12.0, 15.0, below));
      if (inCol > 0.0) {
        vec2 o2 = hd > 0.01 ? d.xz / hd : vec2(1.0, 0.0);
        vec2 t2 = vec2(-o2.y, o2.x);
        float ground = smoothstep(5.0, 9.0, below);
        vec3 flow = mix(vec3(0.0, -10.0, 0.0), vec3(o2.x * 12.0 + t2.x * 7.0, -1.5, o2.y * 12.0 + t2.y * 7.0), ground);
        float a = inCol * (uTime * 2.3 + aRand * 6.2832) * ground;
        p.xz = w.xz + mat2(cos(a), -sin(a), sin(a), cos(a)) * d.xz;
        v = mix(v, flow, inCol);
      }
    }
    vA = sheltered(p) || aRand > uDensity ? 0.0 : (0.06 + 0.14 * aRand);
    vec3 pos = p - v * uLen * aEnd;
    vec4 mv = viewMatrix * vec4(pos, 1.0);
    // fade near the camera (no streak through the lens) and at the edge of the box
    float dist = length(p - uCam);
    vA *= smoothstep(0.4, 1.4, dist) * (1.0 - smoothstep(uBox * 0.36, uBox * 0.5, dist));
    gl_Position = projectionMatrix * mv;
  }`;
const RAIN_FS = `
  uniform float uFlash; uniform vec3 uCol; varying float vA;
  void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uCol * (1.0 + uFlash * 2.5), vA); }`;

export class Storm {
  constructor(root, quality) {
    this.root = root;
    this.group = new THREE.Group(); this.group.name = 'storm';
    root.add(this.group);
    this.t = 0;
    // ---------------------------------------------------------------- wind
    this.windDir = new THREE.Vector3(1, 0, 0);     // from the west: blows towards +X
    this.speed = S.WIND_BASE;
    this.gust = { phase: 'calm', t: 0, next: this.rand(S.GUST_EVERY), k: 0 };
    // ---------------------------------------------------------------- lightning
    this.flash = 0;
    this.bolt = { next: this.rand(S.LIGHTNING_EVERY), seq: [], dir: new THREE.Vector3(0.3, 0.2, -1).normalize(), k: 1 };
    this.thunder = [];
    // ---------------------------------------------------------------- sky and fog
    const skyU = {
      uTime: STORM_U.uTime, uFlash: STORM_U.uFlash,
      uZenith: { value: new THREE.Color('#06080c') }, uHorizon: { value: new THREE.Color('#1a1a1f') },
      uGlow: { value: new THREE.Color('#3a2a22') }, uBolt: { value: this.bolt.dir }, uBoltK: { value: 1 },
      uClear: { value: 0 }, uMoon: { value: new THREE.Vector3(-0.45, 0.42, -0.79).normalize() }
    };
    this.sky = new THREE.Mesh(BAG.add(new THREE.SphereGeometry(20000, 48, 24)),
      BAG.add(new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false })));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.group.add(this.sky);
    this.skyU = skyU;
    this.fogColour = new THREE.Color('#101216');
    this.fog = new THREE.FogExp2(this.fogColour.clone(), 0.0011);
    // ---------------------------------------------------------------- base lighting (no real light per flash)
    this.ambient = new THREE.AmbientLight('#8a96b0', 0.18);
    this.hemi = new THREE.HemisphereLight('#3a4458', '#5a3a26', 0.35);
    this.key = new THREE.DirectionalLight('#9fb0d0', 0.22);
    this.key.position.set(-120, 260, -80);
    this.key.target.position.set(0, 0, 0);
    this.group.add(this.ambient, this.hemi, this.key, this.key.target);
    this.base = { amb: 0.18, hemi: 0.35, key: 0.22 };
    this.clear = 0;               // 0 the storm .. 1 cleared (the extraction): setClear
    this.indoor = 0;              // 0 outdoors .. 1 deep inside (dims the outdoor flash)
    this.innerK = 1;              // how much of the storm's light reaches deep inside (the power cut lowers it)
    // ---------------------------------------------------------------- rain
    this.buildRain(quality);
    // ---------------------------------------------------------------- the visible bolt
    this.boltLine = this.buildBoltLine();
    // ---------------------------------------------------------------- wash sources and open panes for the rain
    this.washes = [];             // { pos: Vector3, k: 0..1 } from the helicopters each step
    this.openPanes = [];          // { pos, r } from the glass system
    this.shelters = [null, null]; // { object: Object3D (box centre), half: Vector3 } where no rain falls
  }
  rand([a, b]) { return a + Math.random() * (b - a); }

  buildRain(quality) {
    const n = Math.round(S.RAIN_STREAKS * (quality === 'low' ? 0.5 : 1));
    const g = new THREE.BufferGeometry();
    const off = new Float32Array(n * 6), end = new Float32Array(n * 2), rnd = new Float32Array(n * 2), pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * S.RAIN_BOX * 4, y = Math.random() * S.RAIN_BOX * 4, z = Math.random() * S.RAIN_BOX * 4, r = Math.random();
      off.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2); rnd.set([r, r], i * 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aOff', new THREE.BufferAttribute(off, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
    this.rainU = {
      uTime: STORM_U.uTime, uFlash: STORM_U.uFlash, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() },
      uBox: { value: S.RAIN_BOX }, uLen: { value: 0.03 }, uR: { value: HW.wash.R }, uDensity: { value: 1 },
      uWash: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uOpen: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uCol: { value: new THREE.Color('#6f7c8e') },
      uShInv: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
      uShHalf: { value: [new THREE.Vector3(), new THREE.Vector3()] }
    };
    this.rain = new THREE.LineSegments(BAG.add(g), BAG.add(new THREE.ShaderMaterial({
      uniforms: this.rainU, vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false
    })));
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
  }

  buildBoltLine() {
    const pts = new Float32Array(40 * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const line = new THREE.Line(BAG.add(g), BAG.add(new THREE.LineBasicMaterial({ color: new THREE.Color(3, 3.2, 4), transparent: true, opacity: 0, fog: false, toneMapped: false })));
    line.frustumCulled = false; line.visible = false;
    this.group.add(line);
    return line;
  }
  /**
   * A jagged bolt from the cloud base to the city, far out along the flash direction; or, with a target (TF), from
   * the cloud straight down onto it (the strike on the tower's spire).
   */
  shapeBolt(target = null) {
    const arr = this.boltLine.geometry.attributes.position.array;
    if (target) {
      // from 420 m up, wandering in, the last segment exactly on the target
      let x = target.x + (Math.random() - 0.5) * 120, z = target.z + (Math.random() - 0.5) * 120;
      for (let i = 0; i < 40; i++) {
        const k = i / 39, y = 420 + (target.y - 420) * k;
        const jx = (Math.random() - 0.5) * 30 * (1 - k), jz = (Math.random() - 0.5) * 30 * (1 - k);
        const px = x + (target.x - x) * k * k + jx, pz = z + (target.z - z) * k * k + jz;
        arr[i * 3] = i === 39 ? target.x : px; arr[i * 3 + 1] = y; arr[i * 3 + 2] = i === 39 ? target.z : pz;
      }
    } else {
      const d = this.bolt.dir, dist = 1800 + Math.random() * 2500;
      const top = new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(dist);
      let x = top.x, z = top.z, y = 420;
      for (let i = 0; i < 40; i++) {
        arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
        y -= (420 - HW.frame.STREET_Y) / 39;
        x += (Math.random() - 0.5) * 40; z += (Math.random() - 0.5) * 40;
      }
    }
    this.boltLine.geometry.attributes.position.needsUpdate = true;
    this.boltLine.geometry.computeBoundingSphere();
  }
  /** Lightning on a point (TF) right now: a full flash with a flicker and the crack of thunder at once. */
  strike(target) {
    const b = this.bolt;
    b.k = 1;
    b.seq = [{ at: 0, len: S.FLASH * 1.5, k: 1 }, { at: S.FLASH * 1.5 + S.FLICKER_GAP, len: S.FLICKER, k: 0.7 }, { at: S.FLASH * 1.5 + S.FLICKER_GAP * 2 + S.FLICKER, len: S.FLICKER, k: 0.5 }];
    b.seqT = 0;
    b.next = Math.max(b.next, 6);
    this.shapeBolt(target);
    G.bus.emit('storm:lightning', { k: 1, strike: true });
  }

  // ---------------------------------------------------------------- per fixed step
  step(dt) {
    this.t += dt;
    this.stepWind(dt);
    this.stepLightning(dt);
  }
  stepWind(dt) {
    const gs = this.gust;
    gs.t += dt;
    if (gs.phase === 'calm' && gs.t >= gs.next) { gs.phase = 'warn'; gs.t = 0; G.bus.emit('storm:gust', { phase: 'warn' }); if (G.audio) G.audio.sfx('hwGustWarn', { gain: 0.8 * (1 - this.indoor * 0.8) }); }
    else if (gs.phase === 'warn' && gs.t >= S.GUST_WARN) { gs.phase = 'peak'; gs.t = 0; G.bus.emit('storm:gust', { phase: 'peak' }); }
    else if (gs.phase === 'peak' && gs.t >= S.GUST_PEAK + 0.3) { gs.phase = 'fall'; gs.t = 0; }
    else if (gs.phase === 'fall' && gs.t >= 1.0) { gs.phase = 'calm'; gs.t = 0; gs.next = this.rand(S.GUST_EVERY); }
    const target = gs.phase === 'peak' ? Math.min(1, gs.t / 0.3) : gs.phase === 'fall' ? 1 - gs.t : 0;
    gs.k = target;
    this.speed = S.WIND_BASE + (S.WIND_GUST - S.WIND_BASE) * gs.k;
  }
  stepLightning(dt) {
    const b = this.bolt;
    b.next -= dt;
    // clearing: no more strikes (the last flicker and the thunder already on their way still come)
    if (b.next <= 0 && this.clear > 0.15) b.next = this.rand(S.LIGHTNING_EVERY);
    if (b.next <= 0) {
      b.next = this.rand(S.LIGHTNING_EVERY);
      const ang = Math.random() * Math.PI * 2;
      b.dir.set(Math.cos(ang), 0.15 + Math.random() * 0.25, Math.sin(ang)).normalize();
      b.k = Math.random() < 0.5 ? 1 : 0.4;
      // a main flash, then one or two flickers
      b.seq = [{ at: 0, len: S.FLASH, k: 1 }];
      const flick = 1 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < flick; i++) b.seq.push({ at: S.FLASH + S.FLICKER_GAP * (i + 1) + S.FLICKER * i, len: S.FLICKER, k: 0.55 });
      b.seqT = 0;
      if (b.k > 0.5) this.shapeBolt();
      const delay = this.rand(S.THUNDER_DELAY);
      this.thunder.push({ at: delay, gain: 0.5 + 0.5 * b.k, far: delay > 1.3 });
      G.bus.emit('storm:lightning', { k: b.k });
    }
    if (b.seq.length) {
      b.seqT += dt;
      let f = 0;
      for (const s of b.seq) if (b.seqT >= s.at && b.seqT < s.at + s.len) f = Math.max(f, s.k * (1 - (b.seqT - s.at) / s.len * 0.4));
      this.flash = f;
      if (b.seqT > 0.8) b.seq.length = 0;
    } else this.flash = 0;
    for (let i = this.thunder.length - 1; i >= 0; i--) {
      const th = this.thunder[i];
      th.at -= dt;
      if (th.at <= 0) { this.thunder.splice(i, 1); if (G.audio) G.audio.sfx('hwThunder', { gain: th.gain * (1 - this.indoor * 0.45), far: th.far }); }
    }
  }

  /** Is lightning lighting the scene right now (for the lightning spot rule)? */
  get lit() { return this.flash > 0.3; }
  /** Wind velocity (m/s, TF) at a point: full outdoors, none inside the tower unless a pane near it is open. */
  windAt(p, out = new THREE.Vector3()) {
    const inside = p.y < -0.05 && Math.abs(p.x) < 21 && Math.abs(p.z) < 21;
    return out.copy(this.windDir).multiplyScalar(inside ? 0 : this.speed);
  }
  /** Drag force on a standing operator (N): 0.5 rho v^2 CdA. */
  force(v = this.speed) { return 0.5 * HW.frame.AIR_DENSITY * v * v * S.CD_A; }

  // ---------------------------------------------------------------- per render frame
  frame(realDt, camera) {
    STORM_U.uTime.value = this.t;
    const outdoor = 1 - this.indoor;
    STORM_U.uFlash.value = this.flash * (0.35 + 0.65 * outdoor);
    this.skyU.uBoltK.value = this.bolt.k;
    // the light the flash throws: the ambient and hemisphere lift, the key light stays put
    const dim = 1 - this.indoor * (1 - this.innerK);
    this.ambient.intensity = this.base.amb * dim + this.flash * 1.6 * outdoor;
    this.hemi.intensity = this.base.hemi * dim + this.flash * 1.2 * outdoor;
    this.key.intensity = this.base.key * dim;
    this.fog.color.copy(this.fogColour).lerp(new THREE.Color(0.45, 0.5, 0.62), this.flash * 0.35);
    this.boltLine.visible = this.flash > 0.05 && this.bolt.k > 0.5;
    this.boltLine.material.opacity = this.flash;
    // rain follows the camera in a box around it, slanted by the wind
    const u = this.rainU;
    u.uCam.value.copy(camera.position);
    u.uVel.value.set(this.windDir.x * this.speed * 0.8, -S.RAIN_SPEED, this.windDir.z * this.speed * 0.8);
    for (let i = 0; i < 2; i++) { const w = this.washes[i]; if (w && w.k > 0) u.uWash.value[i].set(w.pos.x, w.pos.y, w.pos.z, w.k); else u.uWash.value[i].w = 0; }
    for (let i = 0; i < 4; i++) { const o = this.openPanes[i]; if (o) u.uOpen.value[i].set(o.pos.x, o.pos.y, o.pos.z, o.r); else u.uOpen.value[i].w = 0; }
    for (let i = 0; i < 2; i++) {
      const sh = this.shelters[i];
      if (sh && sh.object.visible !== false) { sh.object.updateMatrixWorld(); u.uShInv.value[i].copy(sh.object.matrixWorld).invert(); u.uShHalf.value[i].copy(sh.half); }
      else u.uShHalf.value[i].set(0, 0, 0);
    }
    this.sky.position.copy(camera.position);
    // sound: rain on the roof and the wind, both quieter indoors
    if (G.audio) {
      const cl = this.clear;
      G.audio.loop('hwRain', { gain: 0.55 * (1 - this.indoor * 0.75) * (1 - cl) });
      G.audio.loop('hwWind', { gain: (0.35 + 0.45 * this.gust.k) * (1 - this.indoor * 0.85) * (1 - cl * 0.7), speed: this.speed * (1 - cl * 0.6) });
    }
  }
  /**
   * The storm clearing for the extraction, k 0 (the storm) to 1 (clear): the rain thins to the last few drops and
   * stops, no more lightning, the cloud breaks up and the moon shows through, the fog thins, the key light turns to
   * cool moonlight, the rain and the wind fall away.
   */
  setClear(k) {
    const c = this.clear = Math.max(0, Math.min(1, k));
    this.rainU.uDensity.value = 1 - c;
    const U = this.skyU;
    U.uClear.value = c;
    U.uZenith.value.set('#06080c').lerp(CLEAR.zenith, c);
    U.uHorizon.value.set('#1a1a1f').lerp(CLEAR.horizon, c);
    this.fog.density = 0.0011 + (0.00045 - 0.0011) * c;
    this.base.key = 0.22 + (0.75 - 0.22) * c;
    this.base.amb = 0.18 + (0.24 - 0.18) * c;
    this.key.color.set('#9fb0d0').lerp(CLEAR.moon, c);
    // the moonlight comes from the moon's side of the sky
    _cm.copy(U.uMoon.value).multiplyScalar(300);
    this.key.position.set(-120, 260, -80).lerp(_cm, c);
  }

  /** The scene settings the storm owns (fog, the environment map from its sky). */
  apply(scene, renderer) {
    scene.fog = this.fog;
    scene.background = null;
    if (!this.envRT) {
      const pm = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const sky = this.sky.clone(); sky.position.set(0, 0, 0); envScene.add(sky);
      // a strip of warm city light low on the horizon, for reflections in glass and wet paint
      const band = new THREE.Mesh(new THREE.CylinderGeometry(900, 900, 120, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#5a3c24'), side: THREE.BackSide }));
      band.position.y = -150; envScene.add(band);
      this.envRT = BAG.add(pm.fromScene(envScene, 0.02, 1, 30000));
      band.geometry.dispose(); band.material.dispose(); pm.dispose();
    }
    scene.environment = this.envRT.texture;
  }
}
