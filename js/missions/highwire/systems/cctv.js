// Halcyon Tower's security cameras (Procedural models: floor 62's CCTV wall; Level layout: floor 59's security office).
//  - Four virtual cameras hang as domes under floor 59's ceiling (HW.cctv.CAMS: the vault, the hall's west and east
//    aisles, the lift lobby). Each renders the live scene at 160 x 120, round-robin, 5 times a second (2 on Low), into
//    its own render target, and only while someone is within 18 m of a bank of screens on a floor that is drawn.
//    For each render only floor 59 (and the express shaft through it) is shown, lit by floor 59's own rig, so the
//    cameras cost a handful of draw calls at a tiny size.
//  - The screens: Rook's CCTV wall on floor 62 (12 screens: the four feeds twice over, then four cameras that have
//    lost their signal) and the security office's 6 monitors on floor 59 (the four feeds, then stair B and the roof,
//    which show static until Rook reveals himself). One shader for all of them: the feed tone-mapped to grey with a
//    green tint, scanlines, a rolling bar, a line jitter, noise, and static where there is no signal; each screen's
//    label and a shared time stamp (redrawn once a second) on top.
//  - The screens run on battery (Gameplay: Power cut): the cut leaves them on.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { updateSoldiers } from '../../../models/soldier.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';

const C = HW.cctv;
const LABEL = [256, 144];                    // each screen's overlay canvas (16:9)
const _v = new THREE.Vector3();

const VERT = `
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
  uniform sampler2D map, label, stamp;
  uniform float uTime, uStatic, uSeed, uLive;
  varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec2 uv = vUv;
    float tick = floor(uTime * 5.0);
    // the odd line jumps sideways for a frame
    float row = floor(uv.y * 120.0);
    float jit = step(0.985, h(vec2(row, tick + uSeed))) * (h(vec2(tick, row)) - 0.5) * 0.04;
    vec3 c = texture2D(map, vec2(uv.x + jit, uv.y)).rgb * uLive;
    c = c / (1.0 + c);
    float l = pow(dot(c, vec3(0.299, 0.587, 0.114)), 0.7) * 1.35;
    float n = h(floor(uv * vec2(160.0, 120.0)) + vec2(fract(uTime * 7.3) * 91.0, uSeed));
    l = mix(l, n, clamp(uStatic, 0.1, 1.0));
    l *= 0.78 + 0.22 * sin(uv.y * 120.0 * 3.14159);
    l *= 0.9 + 0.1 * smoothstep(0.0, 0.08, abs(fract(uv.y * 0.6 - uTime * 0.12) - 0.5));
    vec2 q = uv - 0.5;
    l *= 1.0 - dot(q, q) * 1.1;
    vec3 col = vec3(0.5, 1.0, 0.62) * l;
    vec4 lb = texture2D(label, uv);
    vec4 st = texture2D(stamp, uv);
    col = mix(col, vec3(0.82, 1.0, 0.86), max(lb.a, st.a));
    gl_FragColor = vec4(col * 1.15, 1.0);
  }`;

export class CctvSystem {
  constructor(w, renderer, quality) {
    this.w = w;
    this.renderer = renderer;
    const [rw, rh] = C.RES;
    this.fps = quality === 'low' ? C.LOW_FPS : C.FPS;
    this.cams = C.CAMS.map((def, i) => {
      const cam = new THREE.PerspectiveCamera(def.fov, rw / rh, 0.1, C.RANGE * 2.5);
      cam.position.fromArray(def.pos);
      cam.lookAt(_v.fromArray(def.look));
      cam.updateMatrixWorld(true);
      const rt = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
      return { def, i, cam, rt, label: 'CAM ' + String(i + 1).padStart(2, '0') + ' · ' + def.id };
    });
    this.black = BAG.add(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
    this.black.needsUpdate = true;
    this.time = { value: 0 };
    // the time stamp all the screens share, bottom right
    this.stampCanvas = document.createElement('canvas');
    this.stampCanvas.width = LABEL[0]; this.stampCanvas.height = LABEL[1];
    this.stampTex = BAG.add(new THREE.CanvasTexture(this.stampCanvas));
    this.stampSec = -1;
    this.drawStamp();
    // the screens and what each shows
    this.screens = [];
    const ex = w.exec.cctv, vm = w.vault.monitors;
    ex.forEach((mesh, i) => this.addScreen(mesh, i < 8 ? this.cams[i % 4] : null, i < 8 ? null : 'CAM ' + String(i + 1).padStart(2, '0') + ' · NO SIGNAL', 'f62'));
    vm.forEach((mesh, i) => this.addScreen(mesh, i < 4 ? this.cams[i] : null, i < 4 ? null : (i === 4 ? 'CAM 09 · STAIR B' : 'CAM 10 · ROOF'), 'f59'));
    this.banks = [
      { level: 'f62', at: new THREE.Vector3(HW.exec.OFFICE.cctvX, HW.levels.f62.floor + 1.6, (HW.exec.OFFICE_WALL.solid[0] + HW.exec.OFFICE_WALL.solid[1]) / 2) },
      { level: 'f59', at: new THREE.Vector3(0, HW.levels.f59.floor + 1.5, HW.vault.OFFICE.z[1] - 0.2) }
    ];
    this.acc = 0; this.idx = 0; this.active = false;
    this.hidden = [];
  }

  /** A screen: its own overlay (label, REC) and the feed it shows (a camera, or static with no signal). */
  addScreen(mesh, cam, text, level) {
    const cv = document.createElement('canvas');
    cv.width = LABEL[0]; cv.height = LABEL[1];
    const x = cv.getContext('2d');
    x.font = 'bold 13px monospace'; x.textBaseline = 'top';
    x.fillStyle = 'rgba(220,255,225,0.95)';
    x.fillText(cam ? cam.label : text, 10, 8);
    if (cam) { x.beginPath(); x.arc(LABEL[0] - 38, 15, 4, 0, Math.PI * 2); x.fill(); x.fillText('REC', LABEL[0] - 30, 8); }
    const tex = BAG.add(new THREE.CanvasTexture(cv));
    const m = BAG.add(new THREE.ShaderMaterial({
      uniforms: { map: { value: cam ? cam.rt.texture : this.black }, label: { value: tex }, stamp: { value: this.stampTex }, uTime: this.time,
        uStatic: { value: cam ? 0.12 : 1 }, uSeed: { value: Math.random() * 100 }, uLive: { value: cam ? 1 : 0 } },
      vertexShader: VERT, fragmentShader: FRAG
    }));
    mesh.material = m;
    this.screens.push({ mesh, cam, m, level });
  }
  /** The date and time in the corner, once a second. */
  drawStamp() {
    const x = this.stampCanvas.getContext('2d'), W = LABEL[0], H = LABEL[1];
    x.clearRect(0, 0, W, H);
    // the gala's night: 23:40 when the mission starts, running with the mission's clock
    const t = 23 * 3600 + 40 * 60 + Math.floor(G.time || 0), hh = Math.floor(t / 3600) % 24, mm = Math.floor(t / 60) % 60, ss = t % 60;
    const s = '14-11-2026  ' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
    x.font = 'bold 12px monospace'; x.textBaseline = 'bottom'; x.textAlign = 'right';
    x.fillStyle = 'rgba(220,255,225,0.9)';
    x.fillText(s, W - 10, H - 8);
    this.stampTex.needsUpdate = true;
  }
  /** The feed from a static screen (the Rook reveal's stair B and roof cameras take over these in its milestone). */
  setStatic(i, k) { const s = this.screens[i]; if (s) s.m.uniforms.uStatic.value = k; }

  /** Is anyone close enough to a bank of screens, on a floor that is drawn? */
  watched(camPos) {
    const fl = this.w.floors;
    for (const b of this.banks) if (fl[b.level] && fl[b.level].visible && b.at.distanceTo(camPos) < C.RANGE) return true;
    return false;
  }

  frame(realDt, camPos) {
    this.time.value += realDt;
    const sec = Math.floor(G.time || 0);
    this.active = this.watched(camPos);
    if (!this.active) return;
    if (sec !== this.stampSec) { this.stampSec = sec; this.drawStamp(); }
    // one camera at a time, each at its own 5 fps
    this.acc += realDt;
    const every = 1 / (this.fps * this.cams.length);
    if (this.acc < every) return;
    this.acc = Math.min(this.acc - every, every);
    const c = this.cams[this.idx];
    this.idx = (this.idx + 1) % this.cams.length;
    this.render(c, camPos);
  }

  /** One camera's frame: only its floor (and the shaft) drawn, its floor's light, into its target. */
  render(c, camPos) {
    const w = this.w, r = this.renderer, sc = G.world.scene, level = c.def.level;
    const keep = new Set([w.floors[level], w.shaft.group]);
    const hide = this.hidden;
    hide.length = 0;
    const off = (o) => { if (o && o.visible && !keep.has(o)) { o.visible = false; hide.push(o); } };
    // the pass keeps the main view's lights (the storm's, the helicopters'): a different set of lights would need
    // shaders of its own and re-select every material's on each pass; the helicopters outside are culled by view
    off(w.city.group); off(w.exterior.group); off(w.station.group);
    for (const o of w.storm.group.children) if (!o.isLight && o !== w.storm.key.target) off(o);
    if (w.roof && w.roof.group) off(w.roof.group);
    for (const id in w.floors) off(w.floors[id]);
    // the Sky Lounge's ambient light (hung from the tower) lights only its own floor's feed
    const lh = w.lounge.hemi, lhI = lh.intensity;
    if (level !== 'f60') lh.intensity = 0;
    const showFloor = !w.floors[level].visible;
    if (showFloor) { w.floors[level].visible = true; w.floors[level].updateMatrixWorld(); }
    w.power.rigFor(level, c.cam.position);
    // a screen showing this camera can't sample the target being drawn: it goes black for the pass
    for (const s of this.screens) if (s.cam === c) { s.m.uniforms.map.value = this.black; s.m.uniforms.uLive.value = 0; }
    const prev = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = true;
    r.setRenderTarget(c.rt);
    updateSoldiers(c.cam);                  // the bodies this camera sees, posed and shown (the main view culls its own)
    r.render(sc, c.cam);
    r.setRenderTarget(prev);
    r.autoClear = auto;
    for (const s of this.screens) if (s.cam === c) { s.m.uniforms.map.value = c.rt.texture; s.m.uniforms.uLive.value = 1; }
    if (showFloor) w.floors[level].visible = false;
    for (const o of hide) o.visible = true;
    hide.length = 0;
    lh.intensity = lhI;
    w.power.rigFor(w.power.zone, camPos);
  }

  dispose() { for (const c of this.cams) c.rt.dispose(); this.screens.length = 0; }
}
