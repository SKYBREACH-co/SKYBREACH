// First-person view model: gloved arms holding the current weapon, drawn in its own scene after the world with the
// depth cleared, so it never clips into seats or walls. Hip and ADS poses (ADS puts the sight's eye point on the
// camera), sway, bob, a recoil spring, reloads with the magazine coming out, mag checks, weapon switches, knife
// slashes, flashbang cook and throw, the med-kit, the NVG flip, zip-ties, takedowns and shield bashes.
// Coordinates are camera space: +X right, +Y up, -Z forward. The left hand does every off-weapon job.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG, UNLOCKS } from './config.js';
import { buildWeapon, buildKnife, buildFlashbang, buildMedkit, buildShield } from './models/weapons.js';
import { roundedBox, taperedCapsule, merge, tint, xform } from './models/geom.js';
import { makeCamo, makeStar } from './textures.js';
import { limb } from './models/people.js';
import { clamp, lerp, smoothstep, damp } from './utils.js';

const D = Math.PI / 180;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _pole = new THREE.Vector3(), _ax = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

// Per-weapon poses: hip position and rotation (camera space), ADS zoom (fraction of the base FOV), recoil kick
// adsZ: how far in front of the eye the sight's eye point sits when aiming (a pistol is held at arm's length).
export const POSE = {
  mk7: { hip: [0.115, -0.2, -0.28], hipRot: [0.03, 0.05, -0.04], adsZ: -0.08, zoom: 0.72, vmZoom: 0.9, kickZ: 0.024, kickX: 2.4, kickY: 0.8 },
  p9: { hip: [0.11, -0.16, -0.4], hipRot: [0.0, 0.03, -0.03], adsZ: -0.25, zoom: 0.86, vmZoom: 0.9, kickZ: 0.034, kickX: 6, kickY: 1.5 }
};
export const RUN = { pos: [0.06, -0.24, -0.26], rot: [-0.32, 0.62, 0.28] };
export const LOW = { pos: [0.16, -0.46, -0.2], rot: [-0.75, 0.25, 0.1] };
export const SHOULDER = { R: new THREE.Vector3(0.19, -0.34, 0.1), L: new THREE.Vector3(-0.21, -0.34, 0.08) };
const POLE = { R: new THREE.Vector3(0.7, -1, 0.3), L: new THREE.Vector3(-0.7, -1, 0.3) };
const UPPER = 0.3, FORE = 0.27;

const ease = (t) => t * t * (3 - 2 * t);
const seg = (t, a, b) => ease(clamp((t - a) / Math.max(1e-4, b - a), 0, 1));
const pulse = (t, a, b, c, d) => seg(t, a, b) * (1 - seg(t, c, d));
const quatE = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D));

// Left-hand targets in camera space for off-weapon jobs. Hand frame: fingers along -Y, thumb edge -Z, palm facing
// -X on the right hand and +X on the left (the back of each hand faces outwards when the arms hang).
const LH = {
  pouch: { pos: new THREE.Vector3(-0.26, -0.5, -0.12), quat: quatE(-60, 0, 20) },
  knifeA: { pos: new THREE.Vector3(-0.32, -0.06, -0.28), quat: quatE(-80, 40, 60) },
  knifeB: { pos: new THREE.Vector3(0.22, -0.2, -0.5), quat: quatE(-90, -30, -40) },
  cook: { pos: new THREE.Vector3(-0.2, -0.12, -0.33), quat: quatE(-30, 20, 10) },
  throwOut: { pos: new THREE.Vector3(-0.04, 0.04, -0.62), quat: quatE(-100, 0, 0) },
  medkit: { pos: new THREE.Vector3(-0.08, -0.2, -0.3), quat: quatE(-70, 30, 80) },
  nvg: { pos: new THREE.Vector3(-0.05, 0.16, -0.1), quat: quatE(150, 0, 20) },
  stab0: { pos: new THREE.Vector3(-0.1, -0.12, -0.32), quat: quatE(-60, 0, 90) },
  stab1: { pos: new THREE.Vector3(0.0, -0.18, -0.48), quat: quatE(-110, 0, 90) },
  choke: { pos: new THREE.Vector3(-0.02, -0.24, -0.38), quat: quatE(-90, 70, 0) },
  zip: { pos: new THREE.Vector3(0.02, -0.28, -0.36), quat: quatE(-80, 0, 60) }
};

export class ViewModel {
  constructor(render) {
    this.render = render;
    this.scene = render.vmScene;
    this.cam = render.vmCamera;
    this.root = new THREE.Group(); this.root.name = 'viewModel';
    this.scene.add(this.root);
    this.scene.add(this.cam);
    // lights follow the cabin's mood
    this.hemi = new THREE.HemisphereLight('#8890B8', '#2A2630', 1.2);
    this.key = new THREE.DirectionalLight('#FFFFFF', 1.4); this.key.position.set(0.4, 1, 0.3);
    this.envMode = null; this.envRTs = {}; this.pmrem = null; this.envScene = null;
    this.flash = new THREE.PointLight('#FFC98A', 0, 1.2, 2);
    this.scene.add(this.hemi, this.key, this.flash);
    // bloody gear: specks injected into the glove and weapon materials
    this.speckU = { uSpeck: { value: 0 }, uDry: { value: 0 } };
    this.gloveMat = this.speckMat(new THREE.MeshStandardMaterial({ color: '#45464A', roughness: 0.78, metalness: 0 }));
    this.sleeveMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9, metalness: 0 });
    this.setCamo((G.save.cosmetic && G.save.cosmetic.camo) || 'night');
    this.handR = this.makeHand(1); this.handL = this.makeHand(-1);
    this.armR = this.makeArm(); this.armL = this.makeArm();
    this.root.add(this.handR, this.handL, this.armR.upper, this.armR.fore, this.armL.upper, this.armL.fore);
    // weapon holder and props
    this.gunRoot = new THREE.Group(); this.root.add(this.gunRoot);
    this.models = {};
    this.props = { knife: buildKnife(), flashbang: buildFlashbang(), medkit: buildMedkit(), zip: this.makeZip() };
    for (const k in this.props) { const p = this.props[k]; this.prepare(p); p.visible = false; this.handL.add(p); }
    this.props.knife.position.set(0, -0.09, -0.02); this.props.knife.rotation.set(-Math.PI / 2, 0, 0);
    this.props.flashbang.position.set(0.035, -0.09, 0); this.props.flashbang.rotation.set(0, 0, 0.3);
    this.props.medkit.position.set(0.05, -0.1, 0);
    this.props.zip.position.set(0.02, -0.12, 0);
    this.shield = null;
    // muzzle flash sprite (moved to the current weapon's muzzle)
    this.muzzle = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeStar(64), color: new THREE.Color(3, 2.3, 1.4), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.muzzle.layers.set(1); this.muzzle.visible = false; this.muzzle.renderOrder = 20;
    this.muzzleT = 0;
    // state
    this.current = null; this.weapon = null;
    this.ads = 0; this.runK = 0; this.lowK = 0;
    this.sway = new THREE.Vector2(); this.swayV = new THREE.Vector2();
    this.swayMult = 1;              // sway and breathing scale (a mission's suppression makes them bigger)
    this.kick = { z: 0, zv: 0, x: 0, xv: 0, y: 0, yv: 0, r: 0, rv: 0 };
    this.inert = new THREE.Vector3(); this.inertV = new THREE.Vector3(); this.lastVel = new THREE.Vector2(); this.lean = 0; this.fwdK = 0;
    this.act = null;
    this.bobT = 0; this.bobAmp = 0;
    this.lastYaw = 0; this.lastPitch = 0;
    this.visible = false;
    this.root.visible = false;
    this.magRest = new THREE.Vector3();
    this.onEvent = null;
  }

  // ---------------------------------------------------------------- building
  prepare(obj) {
    obj.traverse((o) => {
      o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; o.layers.set(1);
      if (o.isMesh && o.material && !o.material.userData.vm) {
        o.material = this.speckMat(o.material.clone());
      }
    });
    return obj;
  }
  speckMat(mat) {
    mat.userData.vm = true;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSpeck = this.speckU.uSpeck; sh.uniforms.uDry = this.speckU.uDry;
      sh.vertexShader = 'varying vec3 vSpeckPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSpeckPos = position;');
      sh.fragmentShader = 'uniform float uSpeck; uniform float uDry; varying vec3 vSpeckPos;\nfloat speckHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\n' +
        sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  if (uSpeck > 0.0) {
    float h = speckHash(floor(vSpeckPos * 160.0)) * 0.7 + speckHash(floor(vSpeckPos * 40.0)) * 0.3;
    float m = smoothstep(1.0 - uSpeck * 0.32, 1.0 - uSpeck * 0.3, h);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.32, 0.012, 0.01), vec3(0.09, 0.018, 0.012), uDry), m);
  }`);
    };
    mat.customProgramCacheKey = () => 'vmspeck' + mat.type;
    return mat;
  }
  setCamo(id) {
    const def = UNLOCKS.camo.find((c) => c.id === id) || UNLOCKS.camo[0];
    const t = makeCamo(def.colours, 128, id.length * 7 + 3);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1);
    this.sleeveMat.map = t; this.sleeveMat.needsUpdate = true;
  }
  makeHand(sx) {
    // a tactical glove: synthetic leather palm, padded back, hard knuckle guard, curled fingers and thumb, a cuff with
    // a hook-and-loop strap. Hand frame: fingers along -Y, thumb edge -Z, palm towards -sx X.
    const P = (g, c) => { tint(g, c); return g; };
    const RB = (w, h, d, r, pos, rot) => xform(roundedBox(w, h, d, r, 2), { pos, rot });
    const GL = '#4A4C50', BACK = '#33353A', KNK = '#1E1F22', PALM = '#8C806C', CUFF = '#2A2B2F';
    const parts = [
      P(RB(0.034, 0.09, 0.084, 0.014, [0, -0.045, 0]), GL),
      P(RB(0.007, 0.062, 0.07, 0.003, [sx * 0.0165, -0.046, 0.002]), BACK),
      P(RB(0.011, 0.018, 0.08, 0.005, [sx * 0.0155, -0.088, 0]), KNK),
      P(RB(0.004, 0.07, 0.076, 0.002, [-sx * 0.0163, -0.05, 0]), PALM),
      P(RB(0.05, 0.032, 0.078, 0.013, [0, 0.009, 0]), CUFF),
      P(RB(0.054, 0.013, 0.08, 0.005, [0, 0.0, 0.003]), '#3C3E43')
    ];
    const curl = [[45, 0.042], [100, 0.027], [150, 0.021]];
    [[-0.03, 0.96], [-0.0095, 1.0], [0.011, 0.95], [0.03, 0.8]].forEach(([z, len], fi) => {
      let p = [sx * 0.004, -0.088, z];
      curl.forEach(([deg, L], si) => {
        const a = deg * D, l = L * len;
        const q = [p[0] - sx * Math.sin(a) * l, p[1] - Math.cos(a) * l, p[2] + (fi - 1.5) * 0.0015];
        parts.push(P(limb(p, q, 0.0098 - si * 0.0008, 0.009 - si * 0.0008), si === 2 ? PALM : GL));
        p = q;
      });
    });
    parts.push(P(limb([-sx * 0.006, -0.028, -0.04], [-sx * 0.02, -0.062, -0.056], 0.012, 0.0105), GL));
    parts.push(P(limb([-sx * 0.02, -0.062, -0.056], [-sx * 0.031, -0.088, -0.048], 0.0105, 0.0092), PALM));
    const g = merge(parts);
    g.computeVertexNormals();
    const mat = this.gloveMat.clone(); mat.vertexColors = true; mat.color.set('#FFFFFF');
    this.speckMat(mat);
    const m = new THREE.Mesh(g, mat);
    const o = new THREE.Group(); o.add(m);
    o.traverse((x) => { x.frustumCulled = false; });
    return o;
  }
  makeArm() {
    // the lathe's v runs along the profile, mostly round the end caps: re-map it by length so the camo isn't smeared
    const byLength = (g) => { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, -p.getY(i) / 0.16); return g; };
    const upper = new THREE.Mesh(byLength(taperedCapsule(UPPER, 0.054, 0.047, 14, 3)), this.sleeveMat);
    const fore = new THREE.Mesh(byLength(taperedCapsule(FORE, 0.047, 0.036, 14, 3)), this.sleeveMat);
    upper.frustumCulled = false; fore.frustumCulled = false;
    return { upper, fore, elbow: new THREE.Vector3() };
  }
  makeZip() {
    const g = new THREE.Group();
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 4, 20), new THREE.MeshStandardMaterial({ color: '#E8E8E0', roughness: 0.6 }));
    loop.scale.set(1, 0.6, 1);
    g.add(loop);
    return g;
  }

  /** The weapons this operator carries: primary 'mk7' or 'shield' (Pointman: shield + P9), sidearm 'p9'. */
  setLoadout(primary, sidearm) {
    // the old weapons go for good (a restart builds a fresh set): their geometry and cloned materials are their own
    if (this.muzzle.parent) this.muzzle.parent.remove(this.muzzle);
    for (const k in this.models) this.discard(this.models[k]);
    this.models = {};
    for (const id of new Set([primary === 'shield' ? 'p9' : primary, sidearm])) {
      const w = this.prepare(buildWeapon(id, { viewModel: true }));
      w.visible = false;
      this.models[id] = w;
    }
    if (this.shield) this.discard(this.shield);
    this.shield = primary === 'shield' ? this.prepare(buildShield()) : null;
    if (this.shield) { this.root.add(this.shield); this.shield.visible = false; }
    this.current = null;
    // compile their shaders now (the loadout is set before play), not on the first frame each is drawn
    if (this.render && this.render.compileTarget) {
      if (this.envMode === null) this.buildEnv('silent');
      const ms = Object.values(this.models);
      for (const w of ms) this.gunRoot.add(w);
      this.render.compileTarget(this.render.vmScene, this.render.vmCamera);
      for (const w of ms) this.gunRoot.remove(w);
    }
  }
  discard(obj) {
    if (obj.parent) obj.parent.remove(obj);
    // sprites share one geometry across the whole scene, so only meshes are freed
    obj.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material && o.material.userData.vm) o.material.dispose(); } });
  }
  /** Show a weapon at once (no animation). shieldUp: the Pointman's shield on the left arm. */
  equip(id, shieldUp = false) {
    const w = this.models[id];
    if (!w) return;
    if (this.weapon && this.weapon !== w) { this.weapon.visible = false; this.gunRoot.remove(this.weapon); }
    this.weapon = w; this.current = id;
    this.gunRoot.add(w); w.visible = true;
    const mag = w.userData.magazine;
    if (mag) { this.magRest.copy(mag.position); mag.visible = true; }
    w.add(this.muzzle);
    this.muzzle.position.copy(w.userData.sockets.muzzle.pos);
    this.shieldUp = !!(shieldUp && this.shield);
    if (this.shield) this.shield.visible = this.shieldUp;
  }
  show(on) { this.visible = on; this.root.visible = on; this.render.setViewModel(on); }
  setNVG(on) { for (const k in this.models) this.models[k].traverse((o) => { if (o.userData.ir) o.visible = on; }); }

  // ---------------------------------------------------------------- actions
  /** Start an action: reloadTac, reloadEmpty, magCheck, switch, knife, cook, throw, medkit, nvg, takedown, choke, zip, bash. */
  play(name, dur, data = {}) {
    this.act = { name, t: 0, dur, data, fired: new Set() };
    if (name === 'switch' || name === 'reloadTac' || name === 'reloadEmpty') this.ads = Math.min(this.ads, 0.3);
  }
  stop(name) { if (!name || (this.act && this.act.name === name)) this.act = null; }
  busy() { return !!this.act; }

  fire() {
    const p = POSE[this.current] || POSE.mk7, k = this.kick;
    const adsF = 1 - this.ads * 0.55;
    k.zv += p.kickZ * 40 * adsF; k.xv += p.kickX * 18 * adsF * (0.85 + Math.random() * 0.3); k.yv += (Math.random() - 0.5) * p.kickY * 30;
    k.rv += (Math.random() - 0.35) * p.kickY * 70 * adsF;
    this.muzzleT = 0.04;
    this.muzzle.visible = true;
    this.muzzle.scale.setScalar((this.current === 'p9' ? 0.07 : 0.1) * (0.8 + Math.random() * 0.4));
    this.muzzle.material.rotation = Math.random() * Math.PI;
    this.flash.intensity = 3;
  }

  /** Event times (fractions) per action; each fires once through onEvent and plays its sound. */
  events(a) {
    const T = a.t / a.dur;
    const ev = (name, at, sound, gain = 0.8) => { if (T >= at && !a.fired.has(name)) { a.fired.add(name); if (sound && G.audio) G.audio.sfx(sound, { gain }); if (this.onEvent) this.onEvent(name, a); } };
    switch (a.name) {
      case 'reloadTac': ev('magOut', 0.16, 'magOut'); ev('magGrab', 0.41, 'gear', 0.5); ev('magIn', 0.61, 'magIn'); break;
      case 'reloadEmpty': ev('magOut', 0.12, 'magOut'); ev('magGrab', 0.31, 'gear', 0.5); ev('magIn', 0.47, 'magIn'); ev('charge', 0.79, 'charge'); break;
      case 'magCheck': ev('magShow', 0.3, 'magOut', 0.4); ev('magSeat', 0.78, 'magIn', 0.5); break;
      case 'switch': ev('swap', 0.5, 'gear', 0.6); break;
      case 'knife': ev('swish', 0.05, 'knifeSwish'); ev('slash', 0.45); break;
      case 'throw': ev('release', 0.33, null); break;
      case 'nvg': ev('flip', 0.5, null); break;
      case 'takedown': ev('stab', 0.25, null); break;
      case 'zip': ev('zip', 0.33, 'zip'); break;
      default: break;
    }
  }

  /** Pose contributions of the running action: lower, tilt, left-hand blend target, prop, magazine offset. */
  actionPose(a, out) {
    const t = a.t, T = a.t / a.dur;
    out.low = 0; out.tilt[0] = out.tilt[1] = out.tilt[2] = 0; out.lhW = 0; out.lh = null; out.prop = null; out.magY = 0; out.magVis = true; out.lift = 0;
    out.shieldPush = 0;
    const tiltIn = seg(T, 0, 0.12) * (1 - seg(T, 0.85, 1));
    switch (a.name) {
      case 'reloadTac': case 'reloadEmpty': {
        const e = a.name === 'reloadTac' ? [0.16, 0.41, 0.61, 0.82] : [0.12, 0.31, 0.47, 0.93];
        out.tilt[0] = 0.12 * tiltIn; out.tilt[1] = -0.15 * tiltIn; out.tilt[2] = 0.5 * tiltIn;
        out.lift = 0.03 * tiltIn;
        // magazine: drops out, the fresh one comes up and seats
        if (T < e[0]) out.magY = 0;
        else if (T < e[1]) { out.magY = -0.35 * seg(T, e[0], e[0] + 0.12); out.magVis = T < e[0] + 0.12; }
        else if (T < e[2]) { out.magY = -0.22 * (1 - seg(T, e[1], e[2])); }
        // left hand: socket -> magwell -> pouch -> magwell -> (charging handle) -> socket
        const mw = 'magwell';
        if (T < e[0]) { out.lh = mw; out.lhW = seg(T, 0.02, e[0]); }
        else if (T < e[1]) { out.lh = 'pouch'; out.lhW = 1; out.lhFrom = mw; out.lhK = seg(T, e[0], e[1] - 0.04); }
        else if (T < e[2]) { out.lh = mw; out.lhW = 1; out.lhFrom = 'pouch'; out.lhK = seg(T, e[1], e[2]); out.magOnHand = true; }
        else if (a.name === 'reloadEmpty' && T < e[3]) { out.lh = 'charging'; out.lhW = 1; out.lhFrom = mw; out.lhK = seg(T, e[2], 0.72); out.chargePull = pulse(T, 0.72, 0.77, 0.8, 0.86); }
        else { out.lh = a.name === 'reloadEmpty' ? 'charging' : mw; out.lhW = 1 - seg(T, a.name === 'reloadEmpty' ? 0.86 : e[2], 0.98); }
        break;
      }
      case 'magCheck': {
        out.tilt[0] = 0.2 * tiltIn; out.tilt[1] = -0.35 * tiltIn; out.tilt[2] = 0.75 * tiltIn; out.lift = 0.04 * tiltIn;
        out.magY = -0.05 * pulse(T, 0.25, 0.35, 0.7, 0.8);
        out.lh = 'magwell'; out.lhW = pulse(T, 0.05, 0.22, 0.85, 1);
        break;
      }
      case 'switch': out.low = T < 0.5 ? seg(T, 0, 0.5) : 1 - seg(T, 0.5, 1); break;
      case 'knife': {
        out.low = 0.55 * pulse(T, 0, 0.15, 0.8, 1);
        out.lh = 'knife'; out.lhW = pulse(T, 0, 0.12, 0.85, 1); out.knifeK = seg(T, 0.12, 0.6); out.prop = 'knife';
        break;
      }
      case 'cook': out.low = 0.25; out.lh = 'cook'; out.lhW = seg(Math.min(1, t / 0.25), 0, 1); out.prop = 'flashbang'; break;
      case 'throw': out.low = 0.25 * (1 - seg(T, 0.6, 1)); out.lh = 'throw'; out.lhW = 1 - seg(T, 0.55, 1); out.throwK = seg(T, 0, 0.33); out.prop = T < 0.33 ? 'flashbang' : null; break;
      case 'medkit': out.low = 0.85 * pulse(T, 0, 0.1, 0.9, 1); out.lh = 'medkit'; out.lhW = pulse(T, 0, 0.12, 0.88, 1); out.prop = 'medkit'; break;
      case 'nvg': out.low = 0.2 * pulse(T, 0, 0.2, 0.7, 1); out.lh = 'nvg'; out.lhW = pulse(T, 0, 0.4, 0.6, 1); break;
      case 'takedown': out.low = pulse(T, 0, 0.08, 0.9, 1); out.lh = 'stab'; out.lhW = pulse(T, 0, 0.1, 0.88, 1); out.stabK = seg(T, 0.15, 0.27); out.prop = 'knife'; break;
      case 'choke': out.low = pulse(T, 0, 0.08, 0.9, 1); out.lh = 'choke'; out.lhW = pulse(T, 0, 0.12, 0.88, 1); break;
      case 'zip': out.low = pulse(T, 0, 0.1, 0.9, 1); out.lh = 'zip'; out.lhW = pulse(T, 0, 0.15, 0.85, 1); out.prop = 'zip'; break;
      case 'bash': out.shieldPush = pulse(T, 0, 0.25, 0.4, 1); break;
      case 'downed': out.low = 1; break;
      default: break;
    }
    return out;
  }

  // ---------------------------------------------------------------- per frame
  /**
   * s: { ads (0..1 wanted), adsTime, speed, running, crouch, stepPhase, yaw, pitch, dt, unseen }
   * unseen: the fight is in third person (no view model drawn), but its clock still runs: aiming down the sights,
   * weapon swaps and the magazine check's events.
   * Returns the FOV multiplier for the main camera (ADS zoom).
   */
  frame(dt, s) {
    if (!this.weapon || (!this.visible && !s.unseen)) return 1;
    dt = Math.min(dt, 0.05);
    const P = POSE[this.current] || POSE.mk7;
    const a = this.act;
    if (a) { a.t += dt; this.events(a); if (a.t >= a.dur && a.name !== 'cook') { if (a.data.done) a.data.done(); this.act = null; } }
    const ap = this._ap || (this._ap = { tilt: [0, 0, 0] });
    if (this.act) this.actionPose(this.act, ap); else { ap.low = 0; ap.tilt[0] = ap.tilt[1] = ap.tilt[2] = 0; ap.lh = null; ap.lhW = 0; ap.prop = null; ap.magY = 0; ap.magVis = true; ap.lift = 0; ap.shieldPush = 0; }
    // ADS, run and lower blends
    const adsRate = 1 / Math.max(0.05, s.adsTime || 0.2);
    const adsWant = s.ads && !ap.low && !(this.act && /reload|magCheck|switch/.test(this.act.name)) ? 1 : 0;
    this.ads = clamp(this.ads + Math.sign(adsWant - this.ads) * adsRate * dt, 0, 1);
    this.runK = damp(this.runK, s.running && !this.act ? 1 : 0, 9, dt);
    this.lowK = damp(this.lowK, ap.low, 14, dt);
    const adsE = ease(this.ads);
    // sway from turning (lags behind the view), springs back
    const dYaw = Math.atan2(Math.sin(s.yaw - this.lastYaw), Math.cos(s.yaw - this.lastYaw)), dPitch = s.pitch - this.lastPitch;
    this.lastYaw = s.yaw; this.lastPitch = s.pitch;
    const swayF = (1 - adsE * 0.8) * this.swayMult;
    this.swayV.x += clamp(dYaw, -0.1, 0.1) * 2.2 * swayF;
    this.swayV.y -= clamp(dPitch, -0.1, 0.1) * 2.2 * swayF;
    // bob from footsteps: a figure of eight that dips on each footfall, rolls and yaws with the stride, bigger at a run
    this.bobAmp = damp(this.bobAmp, s.speed > 0.2 ? (s.running ? 1.6 : s.crouch ? 0.55 : 1) : 0, 8, dt);
    const ph = (s.stepPhase || 0) * Math.PI;
    const bk = this.bobAmp * (1 - adsE * 0.85);
    const bobX = Math.cos(ph) * 0.0065 * bk;
    const bobY = (-Math.abs(Math.sin(ph)) * 0.0105 + 0.004) * bk;
    const bobRoll = Math.cos(ph) * (0.022 + this.runK * 0.05) * bk, bobYaw = Math.cos(ph) * (0.01 + this.runK * 0.035) * bk;
    const bobPitch = (Math.abs(Math.sin(ph)) - 0.5) * 0.012 * bk;
    // breathing: a slow figure of eight that fades while moving and mostly stills when aiming
    this.bobT += dt;
    const still = (1 - adsE * 0.75) * (1 - clamp(this.bobAmp, 0, 1) * 0.6) * this.swayMult;
    const breathe = Math.sin(this.bobT * 1.55) * 0.0017 * still, breatheX = Math.sin(this.bobT * 0.775) * 0.0012 * still;
    const breathePitch = Math.sin(this.bobT * 1.55 - 0.6) * 0.005 * still;
    // movement inertia: the gun lags the body's acceleration on a spring and leans into strafes
    const cyw = Math.cos(s.yaw), syw = Math.sin(s.yaw), vxw = s.vx || 0, vzw = s.vz || 0;
    const vR = vxw * cyw - vzw * syw, vF = -vxw * syw - vzw * cyw;
    const aR = clamp((vR - this.lastVel.x) / Math.max(dt, 1e-3), -40, 40), aF = clamp((vF - this.lastVel.y) / Math.max(dt, 1e-3), -40, 40);
    this.lastVel.set(vR, vF);
    const inK = 1 - adsE * 0.7;
    this.inertV.x -= aR * 0.0011 * inK * dt * 60; this.inertV.z += aF * 0.0009 * inK * dt * 60;
    this.lean = damp(this.lean, clamp(-vR * 0.03, -0.09, 0.09) * inK, 6, dt);
    this.fwdK = damp(this.fwdK, clamp(vF / 4, -1, 1), 5, dt);
    // recoil spring
    // springs in fixed sub-steps so a slow frame can't blow them up
    const k = this.kick, sw = this.sway, sv = this.swayV;
    const n = Math.min(12, Math.ceil(dt * 240)), h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) {
      sv.x += (-sw.x * 90 - sv.x * 14) * h; sv.y += (-sw.y * 90 - sv.y * 14) * h;
      sw.x += sv.x * h; sw.y += sv.y * h;
      k.zv += (-k.z * 420 - k.zv * 30) * h; k.z += k.zv * h;
      k.xv += (-k.x * 420 - k.xv * 30) * h; k.x += k.xv * h;
      k.yv += (-k.y * 420 - k.yv * 30) * h; k.y += k.yv * h;
      k.rv += (-k.r * 300 - k.rv * 22) * h; k.r += k.rv * h;
      const iv = this.inertV, io = this.inert;
      iv.x += (-io.x * 70 - iv.x * 11) * h; iv.y += (-io.y * 70 - iv.y * 11) * h; iv.z += (-io.z * 70 - iv.z * 11) * h;
      io.x += iv.x * h; io.y += iv.y * h; io.z += iv.z * h;
    }
    // gun pose
    const ads = this.weapon.userData.sockets.eye.pos;
    const hp = P.hip, hr = P.hipRot;
    let px = lerp(hp[0], -ads.x, adsE), py = lerp(hp[1], -ads.y, adsE), pz = lerp(hp[2], -ads.z + P.adsZ, adsE);
    let rx = lerp(hr[0], 0, adsE), ry = lerp(hr[1], 0, adsE), rz = lerp(hr[2], 0, adsE);
    if (this.shieldUp) { px = lerp(px, px + 0.03, 1 - adsE); }
    const rk = this.runK;
    px = lerp(px, RUN.pos[0], rk); py = lerp(py, RUN.pos[1], rk); pz = lerp(pz, RUN.pos[2], rk);
    rx = lerp(rx, RUN.rot[0], rk); ry = lerp(ry, RUN.rot[1], rk); rz = lerp(rz, RUN.rot[2], rk);
    const lk = this.lowK;
    px = lerp(px, LOW.pos[0], lk); py = lerp(py, LOW.pos[1], lk); pz = lerp(pz, LOW.pos[2], lk);
    rx = lerp(rx, LOW.rot[0], lk); ry = lerp(ry, LOW.rot[1], lk); rz = lerp(rz, LOW.rot[2], lk);
    rx += ap.tilt[0]; ry += ap.tilt[1]; rz += ap.tilt[2]; py += ap.lift;
    // coming up to the eye the gun travels an arc (a dip and a cant half-way), not a straight line
    const arc = Math.sin(Math.PI * this.ads);
    py -= arc * 0.009; rz += arc * 0.075; px -= arc * 0.006;
    const io = this.inert;
    this.gunRoot.position.set(px + this.sway.x * 0.6 + bobX + breatheX + io.x, py + this.sway.y * 0.6 + bobY + breathe + io.y - this.fwdK * 0.004 * (1 - adsE), pz + k.z + io.z);
    this.gunRoot.rotation.set(rx + k.x * D + this.sway.y * 0.8 + bobPitch + breathePitch - io.z * 0.6, ry + k.y * D + this.sway.x * 0.8 + bobYaw + io.x * 1.2,
      rz + this.sway.x * 0.5 + k.r * D + bobRoll + this.lean, 'YXZ');
    this.gunRoot.updateMatrixWorld(true);
    // magazine
    const mag = this.weapon.userData.magazine;
    if (mag) { mag.position.set(this.magRest.x, this.magRest.y + ap.magY, this.magRest.z); mag.visible = ap.magVis; }
    // shield (Pointman): on the left arm, pushed forward for a bash, dropped low while aiming the pistol over it
    if (this.shield && this.shieldUp) {
      const sp = ap.shieldPush;
      this.shield.position.set(-0.3 + adsE * 0.04 + this.sway.x * 0.4, -0.3 - adsE * 0.1 + this.sway.y * 0.4 + bobY, -0.58 - sp * 0.2);
      this.shield.rotation.set(0.05, 0.28 - sp * 0.15, 0);
      this.shield.updateMatrixWorld(true);
    }
    // hands
    const ws = this.weapon.userData.sockets;
    this.placeOnSocket(this.handR, this.weapon, ws.handR);
    if (this.shield && this.shieldUp) this.placeOnSocket(this.handL, this.shield, this.shield.userData.sockets.handL);
    else if (ws.handL) this.placeOnSocket(this.handL, this.weapon, ws.handL);
    if (ap.lh && ap.lhW > 0 && !(this.shield && this.shieldUp && /reload|magCheck/.test(this.act ? this.act.name : ''))) this.blendLeft(ap);
    // props in the left hand
    for (const k2 in this.props) this.props[k2].visible = ap.prop === k2;
    if (ap.magOnHand && mag) { /* the fresh mag rides up with the hand: drawn by the weapon's own magazine */ }
    // arms from the hands back to the shoulders (two-bone IK)
    this.solveArm(this.armR, this.handR, SHOULDER.R, POLE.R);
    this.solveArm(this.armL, this.handL, SHOULDER.L, POLE.L);
    // muzzle flash
    if (this.muzzleT > 0) { this.muzzleT -= dt; if (this.muzzleT <= 0) this.muzzle.visible = false; }
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 60);
    if (this.flash.intensity > 0) { this.muzzle.getWorldPosition(this.flash.position); }
    // lights follow the cabin
    this.updateLights(dt);
    // bloody gear
    if (G.gore) { const b = G.gore.gearBlood(); this.speckU.uSpeck.value = b.amount; this.speckU.uDry.value = b.dry; }
    // FOV: the main camera zooms with ADS; the view-model camera narrows a little
    const vmFov = CONFIG.camera.VM_FOV * lerp(1, P.vmZoom, adsE);
    if (Math.abs(this.cam.fov - vmFov) > 0.01) { this.cam.fov = vmFov; this.cam.updateProjectionMatrix(); }
    return lerp(1, P.zoom, adsE);
  }

  placeOnSocket(hand, obj, sock) {
    _m.compose(sock.pos, sock.quat, _v.set(1, 1, 1)).premultiply(obj.matrixWorld);
    _m.decompose(hand.position, hand.quaternion, _v);
    hand.updateMatrixWorld(true);
  }

  /** Blend the left hand from its grip towards the action's target. */
  blendLeft(ap) {
    const target = (name, outP, outQ) => {
      const ws = this.weapon.userData.sockets;
      if (name === 'magwell' || name === 'charging') {
        const s = name === 'magwell' ? ws.magwell : (ws.charging || ws.magwell);
        outP.copy(s.pos).add(_v3.set(-0.02, name === 'magwell' ? -0.05 : 0.02, name === 'charging' ? 0.02 + (ap.chargePull || 0) * 0.07 : 0.02)).applyMatrix4(this.gunRoot.matrixWorld);
        this.gunRoot.getWorldQuaternion(outQ).multiply(_q2.setFromEuler(_e.set(name === 'magwell' ? -0.4 : 0.9, 0, name === 'magwell' ? 1.4 : 1.2)));
        return;
      }
      if (name === 'knife') { outP.lerpVectors(LH.knifeA.pos, LH.knifeB.pos, ap.knifeK || 0); outQ.slerpQuaternions(LH.knifeA.quat, LH.knifeB.quat, ap.knifeK || 0); return; }
      if (name === 'throw') { outP.lerpVectors(LH.cook.pos, LH.throwOut.pos, ap.throwK || 0); outQ.slerpQuaternions(LH.cook.quat, LH.throwOut.quat, ap.throwK || 0); return; }
      if (name === 'stab') { outP.lerpVectors(LH.stab0.pos, LH.stab1.pos, ap.stabK || 0); outQ.slerpQuaternions(LH.stab0.quat, LH.stab1.quat, ap.stabK || 0); return; }
      const d = LH[name]; outP.copy(d.pos); outQ.copy(d.quat);
    };
    const tp = new THREE.Vector3(), tq = new THREE.Quaternion();
    target(ap.lh, tp, tq);
    if (ap.lhFrom) {
      const fp = new THREE.Vector3(), fq = new THREE.Quaternion();
      target(ap.lhFrom, fp, fq);
      tp.lerpVectors(fp, tp, ap.lhK); fq.slerp(tq, ap.lhK); tq.copy(fq);
    }
    const w = ease(clamp(ap.lhW, 0, 1));
    this.handL.position.lerp(tp, w);
    this.handL.quaternion.slerp(tq, w);
    this.handL.updateMatrixWorld(true);
  }

  solveArm(arm, hand, S, pole) {
    const W = _v.setFromMatrixPosition(hand.matrixWorld);
    // the forearm leaves the wrist along the hand's +Y, bent towards the shoulder
    const dir = _v2.subVectors(W, S);
    let d = dir.length();
    const maxD = UPPER + FORE - 0.002;
    if (d > maxD) d = maxD;
    dir.normalize();
    const cosA = clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    _pole.copy(pole).normalize().addScaledVector(dir, -pole.clone().normalize().dot(dir)).normalize();
    const E = arm.elbow.copy(S).addScaledVector(dir, UPPER * cosA).addScaledVector(_pole, UPPER * sinA);
    // upper: at the shoulder, -Y towards the elbow; fore: at the elbow, -Y towards the wrist
    arm.upper.position.copy(S);
    arm.upper.quaternion.setFromUnitVectors(DOWN, _ax.subVectors(E, S).normalize());
    arm.fore.position.copy(E);
    arm.fore.quaternion.setFromUnitVectors(DOWN, _ax.subVectors(W, E).normalize());
    arm.fore.scale.set(1, Math.max(0.6, W.distanceTo(E) / FORE), 1);
  }

  updateLights(dt) {
    const cab = G.world.cabin;
    const mode = cab && cab.active ? cab.mode : 'silent';
    const L = VM_LIGHT[mode] || VM_LIGHT.silent;
    const k = 1 - Math.exp(-4 * dt);
    this.hemi.color.lerp(_c.set(L.sky), k);
    this.hemi.groundColor.lerp(_c.set(L.ground), k);
    this.hemi.intensity = damp(this.hemi.intensity, L.hemi, 4, dt);
    this.key.intensity = damp(this.key.intensity, L.key, 4, dt);
    this.key.color.copy(this.hemi.color);
    if (mode !== this.envMode) this.buildEnv(mode);
  }

  /** Reflections for the metal parts: a tiny cabin-coloured room (ceiling light strips over a dark floor), prefiltered
   * once per lighting mode. Without it the metallic finishes have nothing to reflect and read as flat black. */
  buildEnv(mode) {
    this.envMode = mode;
    const key = VM_LIGHT[mode] ? mode : 'silent';      // a mode without its own light (Mission 2's 'lit') shares silent's
    if (this.envRTs[key]) { this.scene.environment = this.envRTs[key].texture; return; }
    const L = VM_LIGHT[key];
    if (!this.envScene) {
      const sc = new THREE.Scene();
      const geo = new THREE.SphereGeometry(5, 24, 12);
      const col = new Float32Array(geo.attributes.position.count * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const room = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
      const stripMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
      const strips = new THREE.Group();
      for (const x of [-1.3, 1.3]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 8), stripMat); m.position.set(x, 2.2, 0); m.rotation.x = Math.PI / 2; strips.add(m); }
      sc.add(room, strips);
      this.envScene = { sc, geo, stripMat };
    }
    const { sc, geo, stripMat } = this.envScene;
    const top = new THREE.Color(L.sky).multiplyScalar(L.env), bot = new THREE.Color(L.ground).multiplyScalar(L.env), c = new THREE.Color();
    const pos = geo.attributes.position, colA = geo.attributes.color;
    for (let i = 0; i < pos.count; i++) { c.lerpColors(bot, top, smoothstep(-2.5, 3, pos.getY(i))); colA.setXYZ(i, c.r, c.g, c.b); }
    colA.needsUpdate = true;
    stripMat.color.set(L.strip).multiplyScalar(L.stripI);
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(this.render.r);
    const rt = this.pmrem.fromScene(sc, 0.03, 0.1, 20);
    this.envRTs[key] = rt;
    this.scene.environment = rt.texture;
  }
  /** Every lighting mode's reflections, built while loading: each is a prefilter pass, a stall of its own in play. */
  warmEnvs() {
    const cur = this.envMode;
    for (const m of Object.keys(VM_LIGHT)) this.buildEnv(m);
    this.buildEnv(cur === null ? 'silent' : cur);
  }

  clear() {
    this.act = null; this.ads = 0; this.runK = 0; this.lowK = 0; this.lean = 0; this.fwdK = 0;
    const k = this.kick; k.z = k.x = k.y = k.r = 0; k.zv = k.xv = k.yv = k.rv = 0;
    this.inert.set(0, 0, 0); this.inertV.set(0, 0, 0); this.lastVel.set(0, 0);
  }
}
const _c = new THREE.Color();
// View-model lighting per cabin mode: a little brighter than the cabin itself so the hands and weapon stay readable.
const VM_LIGHT = {
  silent: { sky: '#8A86C8', ground: '#24202E', hemi: 1.1, key: 1.0, env: 0.5, strip: '#8478F0', stripI: 2.2 },
  alarm: { sky: '#F4F6FF', ground: '#4A4A52', hemi: 1.6, key: 2.0, env: 0.9, strip: '#F2F5FF', stripI: 4.0 },
  dive: { sky: '#FF5A48', ground: '#3A0A08', hemi: 1.1, key: 1.2, env: 0.5, strip: '#FF3A28', stripI: 2.5 },
  dark: { sky: '#4A4E6A', ground: '#141218', hemi: 0.35, key: 0.25, env: 0.2, strip: '#5A4E90', stripI: 0.6 }
};
