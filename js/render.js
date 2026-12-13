// Renderer, post-processing composer, quality presets, letterbox and dynamic resolution.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G } from './state.js';
import { CONFIG, QUALITY } from './config.js';
import { clamp } from './utils.js';
import { updateSoldiers, SKIN_LOD } from './models/soldier.js';

const R = CONFIG.render;

// Hidden subtrees that opt in (lazyMatrices) skip the once-a-frame world-matrix pass while hidden, and catch up in full
// the first frame they are drawn again. Explicit updateMatrixWorld calls from game code are never skipped.
const SCENE_PASS = { on: false };
// prewarm's six views: yaw and pitch (a cube round the camera)
const WARM_VIEWS = [[0, 0], [Math.PI / 2, 0], [Math.PI, 0], [-Math.PI / 2, 0], [0, Math.PI / 2], [0, -Math.PI / 2]];
const _vpWarm = new THREE.Vector4(), _scWarm = new THREE.Vector4();
const LAZY = new WeakSet();
export function lazyMatrices(obj) {
  if (LAZY.has(obj)) return obj;
  LAZY.add(obj);
  const base = obj.updateMatrixWorld;
  let stale = false;
  obj.updateMatrixWorld = function (force) {
    if (SCENE_PASS.on && !this.visible) { stale = true; return; }
    if (stale) { stale = false; force = true; }
    base.call(this, force);
  };
  return obj;
}

const NVGShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, tint: { value: new THREE.Color('#7CFF7A') },
    gain: { value: 6.0 }, aspect: { value: 1.5 }
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform vec3 tint; uniform float gain; uniform float aspect;
    varying vec2 vUv;
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) * gain;
      l = l / (1.0 + l * 0.35);
      float g = hash(gl_FragCoord.xy + fract(time * 7.13) * 613.0) - 0.5;
      l += g * 0.09 + (hash(vec2(floor(time * 30.0), 1.7)) - 0.5) * 0.015;
      // panoramic four-tube vignette: two wide overlapping lobes
      vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
      float dl = length(p - vec2(-0.32, 0.0)) , dr = length(p - vec2(0.32, 0.0));
      float lobe = min(dl, dr);
      float vig = smoothstep(0.62, 0.42, lobe);
      vec3 col = tint * max(l, 0.0) * vig;
      gl_FragColor = vec4(col, 1.0);
    }`
};

const LensShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.35 }, grain: { value: 0.02 },
    chroma: { value: 0.0015 }, flash: { value: 0 }, damage: { value: 0 }, pulse: { value: 0 },
    rain: { value: 0 }, aspect: { value: 1.5 }, red: { value: 0 }, blur: { value: 0 }, streak: { value: 0 }, suppress: { value: 0 },
    blood: { value: 0 }, bloodRun: { value: 0 }, drops: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    #include <tonemapping_pars_fragment>
    uniform sampler2D tDiffuse; uniform float time, vignette, grain, chroma, flash, damage, pulse, rain, aspect, red, blur, streak, blood, bloodRun, suppress;
    uniform vec4 drops[12];
    varying vec2 vUv;
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    vec2 hash2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
    void main(){
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      // rain droplets on the goggles: a sparse cell grid of small lenses that slide down
      if (rain > 0.0) {
        vec2 g = vec2(uv.x * aspect, uv.y) * 9.0;
        vec2 id = floor(g);
        vec2 r = hash2(id);
        float life = fract(time * (0.15 + r.x * 0.3) + r.y);
        vec2 c = id + vec2(0.2 + r.x * 0.6, 1.0 - life);
        vec2 q = g - c;
        float m = smoothstep(0.16, 0.0, length(q * vec2(1.0, 0.8))) * step(0.55, r.y);
        uv += q * m * 0.04 * rain;
      }
      // lens blood: droplets (x, y, radius, run speed) that slide down leaving a thinning trail, refracting the view
      float bm = 0.0;
      if (blood > 0.0) {
        vec2 boff = vec2(0.0);
        for (int i = 0; i < 12; i++) {
          vec4 dp = drops[i];
          if (dp.z <= 0.0) continue;
          float run = bloodRun * dp.w;
          vec2 q = (vUv - vec2(dp.x, dp.y - run)) * vec2(aspect, 1.0);
          float r = dp.z * (1.0 - 0.25 * min(1.0, bloodRun));
          float drop = smoothstep(r, r * 0.55, length(q * vec2(1.0, 0.85)));
          float trail = smoothstep(r * 0.45, r * 0.1, abs(q.x)) * step(0.0, q.y) * step(q.y, run) * (1.0 - q.y / max(run, 0.001)) * 0.7;
          bm = max(bm, max(drop, trail));
          boff += q * drop;
        }
        uv -= boff * 0.25 * blood;
      }
      float ca = chroma * (1.0 + damage * 4.0) * length(d) * 2.0;
      vec3 col;
      // suppressed: the blur creeps in from the edges of the frame
      float sb = blur + suppress * smoothstep(0.05, 0.45, dot(d * vec2(aspect, 1.0), d * vec2(aspect, 1.0)));
      if (sb > 0.0) {
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float a = float(i) * 1.0472 + time;
          acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * 0.006 * sb).rgb;
        }
        col = acc / 6.0;
      } else {
        col.r = texture2D(tDiffuse, uv + d * ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - d * ca).b;
      }
      // speed streaks: thin radial lines rushing outward at the frame edges (freefall, tow, roof wind)
      if (streak > 0.0) {
        float ang = atan(d.y, d.x * aspect) * 0.15915 + 0.5;
        float rad = length(d * vec2(aspect, 1.0));
        float u = ang * 140.0;
        float h = hash(vec2(floor(u), 7.0));
        float thin = smoothstep(0.12, 0.0, abs(fract(u) - 0.5));
        float flow = fract(rad * 1.3 - time * (1.6 + h * 2.2) + h * 9.0);
        float line = thin * smoothstep(0.7, 1.0, flow) * step(0.72, h) * smoothstep(0.3, 0.8, rad);
        col += vec3(0.6, 0.66, 0.74) * line * streak * 0.22;
      }
      col = mix(col, col * vec3(0.55, 0.06, 0.05) + vec3(0.09, 0.0, 0.0), bm * blood);
      float r2 = dot(d * vec2(aspect, 1.0), d * vec2(aspect, 1.0));
      float vig = 1.0 - vignette * smoothstep(0.15, 0.9, r2);
      col *= vig;
      // damage: desaturate and redden the edges, heartbeat pulse
      float edge = smoothstep(0.08, 0.6, r2);
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(lum), damage * edge * 0.85 + suppress * 0.3);
      col = mix(col, vec3(0.35, 0.0, 0.0) * (0.6 + 0.4 * pulse), (damage * 0.55 + red) * edge * (0.5 + 0.5 * pulse));
      col += (hash(gl_FragCoord.xy + fract(time * 3.1) * 517.0) - 0.5) * grain;
      col = mix(col, vec3(6.0), clamp(flash, 0.0, 1.0));
      // the old output pass, folded in: ACES tone mapping and the sRGB transfer (one full-screen pass fewer)
      gl_FragColor = sRGBTransferOETF(vec4(ACESFilmicToneMapping(max(col, 0.0)), 1.0));
    }`
};
LensShader.uniforms.toneMappingExposure = { value: 1 };

/** The lens effects, tone mapping and sRGB in one pass; FXAA (when on) runs after it, on the display-ready image. */
class FinalPass extends ShaderPass {
  constructor() { super(LensShader); this.material.toneMapped = false; }
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

/** Bloom at a quarter of the frame's resolution instead of half: it is a blur, so the saving costs nothing visible. */
class LightBloomPass extends UnrealBloomPass {
  setSize(w, h) { super.setSize(Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2))); }
}

export class Renderer {
  init(canvas) {
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    // three's shader error check asks the driver for each program's logs on its first use, which waits for that
    // program's compile to finish: a stall wherever a shader is first drawn. Kept for testing (?dev) only.
    r.debug.checkShaderErrors = new URLSearchParams(location.search).has('dev');
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = R.EXPOSURE_NIGHT;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false; // render() asks for a redraw at the preset's rate
    this.frameNo = 0;
    this.shadowEvery = 1;
    r.info.autoReset = false;
    this.r = r;
    this.scene = new THREE.Scene();
    // the world's matrices are brought up to date once per frame in render(), not once per pass (bokeh draws it twice)
    this.scene.matrixWorldAutoUpdate = false;
    this.vmScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, R.NEAR, R.FAR);
    this.vmCamera = new THREE.PerspectiveCamera(CONFIG.camera.VM_FOV, 1, 0.01, 10);
    this.vmCamera.layers.enable(1); // view-model weapons live on layer 1
    this.cameras = { main: this.camera, viewModel: this.vmCamera };
    this.scene.add(this.camera);

    this.composer = new EffectComposer(r);
    this.worldPass = new RenderPass(this.scene, this.camera);
    this.vmPass = new RenderPass(this.vmScene, this.vmCamera);
    this.vmPass.clear = false;
    this.vmPass.clearDepth = true;
    this.bloomPass = new LightBloomPass(new THREE.Vector2(256, 256), R.BLOOM.strength, R.BLOOM.radius, R.BLOOM.threshold);
    this.bokehPass = new BokehPass(this.scene, this.camera, { focus: 10, aperture: 0.002, maxblur: 0.008 });
    this.bokehPass.enabled = false;
    this.nvgPass = new ShaderPass(NVGShader);
    this.nvgPass.enabled = false;
    this.lensPass = new FinalPass();
    this.fxaaPass = new ShaderPass(FXAAShader);
    for (const p of [this.worldPass, this.vmPass, this.bokehPass, this.bloomPass, this.nvgPass, this.lensPass, this.fxaaPass]) this.composer.addPass(p);
    this.passes = { world: this.worldPass, viewModel: this.vmPass, bloom: this.bloomPass, nvg: this.nvgPass, lens: this.lensPass, fxaa: this.fxaaPass, bokeh: this.bokehPass };
    this.lens = this.lensPass.uniforms;
    this.nvg = this.nvgPass.uniforms;

    this.pixelRatio = 1;
    this.prCap = 1.5;
    this.preRender = []; // (renderer, camera) => void, run before the composer each frame (offscreen passes)
    this.dyn = { acc: 0, frames: 0, highTime: 0, js: 0 };
    this.letterbox = false;
    this.vmEnabled = false;
    this.vmPass.enabled = false;
    this.dofWanted = false;
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      document.getElementById('contextlost').classList.remove('hidden');
    });
    document.getElementById('reload-btn').addEventListener('click', () => location.reload());
    return this;
  }

  setQuality(name) {
    if (!QUALITY[name]) name = 'medium';
    const q = QUALITY[name];
    G.quality = name;
    G.qualityCfg = q;
    this.prCap = q.pixelRatio;
    this.pixelRatio = this.maxRatio();
    this.r.shadowMap.enabled = q.shadows > 0;
    // soft shadow filtering on High and Ultra; plain PCF (a quarter of the taps) below
    const st = q.shadows >= 2048 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.r.shadowMap.type !== st) {
      this.r.shadowMap.type = st;
      // compiled shaders keep their old filter until rebuilt (only on a settings change)
      this.scene.traverse((o) => { const m = o.material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
    }
    // shadow maps are redrawn every frame on High and Ultra, every other frame below
    this.shadowEvery = q.shadows >= 2048 ? 1 : 2;
    this.bloomPass.enabled = q.bloom;
    // soldiers keep their full meshes half as far again on High and Ultra
    SKIN_LOD.scale = q.rigLod >= 2 ? 1.5 : 1;
    this.dyn.highTime = 0;
    this.resize();
    if (G.bus) G.bus.emit('quality:change', name);
  }

  /** The highest pixel ratio the preset allows here: its cap, the display's, and its pixel budget for this window. */
  maxRatio() {
    const q = G.qualityCfg || {}, w = window.innerWidth || 1, h = window.innerHeight || 1;
    const budget = q.maxPixels ? Math.sqrt(q.maxPixels / (w * h)) : Infinity;
    return Math.max(R.DYN_RES_MIN, Math.min(this.prCap, window.devicePixelRatio || 1, budget));
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (this.width && (w !== this.width || h !== this.height)) this.pixelRatio = Math.min(this.pixelRatio, this.maxRatio());
    this.width = w; this.height = h;
    this.r.setPixelRatio(this.pixelRatio);
    this.r.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    const bloomScale = 0.5;
    this.bloomPass.resolution.set(w * bloomScale, h * bloomScale);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h;
    this.vmCamera.updateProjectionMatrix();
    this.fxaaPass.material.uniforms.resolution.value.set(1 / (w * this.pixelRatio), 1 / (h * this.pixelRatio));
    // at Retina density the edges are already fine: FXAA would only cost a full-screen pass
    this.fxaaPass.enabled = this.pixelRatio < 1.6;
    this.lens.aspect.value = w / h;
    this.nvg.aspect.value = w / h;
    this.applyLetterbox();
  }

  /** Compile a scene's shaders as they will be drawn: into the composer's linear target (not for the screen). */
  compileTarget(scene, camera) {
    const prev = this.r.getRenderTarget();
    this.r.setRenderTarget(this.composer.renderTarget1);
    this.r.compile(scene, camera);
    this.r.setRenderTarget(prev);
  }

  /**
   * Draw a scene once with its present lights, through a 1-pixel viewport into the composer's target, looking six ways
   * from the camera (everything in reach, on screen or not, every body shown, the shadow maps redrawn). compileTarget
   * builds the shader programs, but Metal and Vulkan drivers build each material's pipeline only at its first draw, a
   * stall of its own: this pays for those while loading instead of in play.
   */
  prewarm(scene, camera) {
    const r = this.r, rt = this.composer.renderTarget1;
    const cam = this.warmCam || (this.warmCam = new THREE.PerspectiveCamera(90, 1, 0.1, 100));
    cam.near = camera.near; cam.far = camera.far; cam.updateProjectionMatrix();
    camera.updateMatrixWorld();
    cam.position.setFromMatrixPosition(camera.matrixWorld);
    updateSoldiers(null);                  // every skin shown (the next frame culls them again)
    scene.updateMatrixWorld();
    const prev = r.getRenderTarget();
    _vpWarm.copy(rt.viewport); _scWarm.copy(rt.scissor);
    const scT = rt.scissorTest;
    rt.viewport.set(0, 0, 1, 1); rt.scissor.set(0, 0, 1, 1); rt.scissorTest = true;
    r.setRenderTarget(rt);
    r.shadowMap.needsUpdate = true;
    for (const [yaw, pitch] of WARM_VIEWS) {
      cam.rotation.set(pitch, yaw, 0, 'YXZ');
      cam.updateMatrixWorld();
      r.render(scene, cam);
    }
    rt.viewport.copy(_vpWarm); rt.scissor.copy(_scWarm); rt.scissorTest = scT;
    r.setRenderTarget(prev);
  }
  /** Compile and then draw once (prewarm): nothing in the scene, lit as it is now, builds a shader or pipeline in play. */
  warmScene(scene, camera) { this.compileTarget(scene, camera); this.prewarm(scene, camera); }
  /**
   * warmScene with every hidden object under root shown for the moment, except the subtrees in skip, so what a mission
   * shows later (a floor, a helicopter's crew, a body) is warmed too. Lights keep their state: a light under a hidden
   * group stays out, so the scene is warmed for the light set it has now.
   */
  warmHidden(scene, camera, root, skip = null) {
    const lit = new Set();
    scene.traverseVisible((o) => { if (o.isLight) lit.add(o); });
    const shown = [], dark = [];
    const walk = (o) => {
      if (skip && skip.has(o)) return;
      if (!o.visible && !o.isLight) { o.visible = true; shown.push(o); }
      for (const c of o.children) walk(c);
    };
    walk(root);
    scene.traverseVisible((o) => { if (o.isLight && !lit.has(o)) { o.visible = false; dark.push(o); } });
    this.warmScene(scene, camera);
    for (const o of shown) o.visible = false;
    for (const o of dark) o.visible = true;
  }

  setLetterbox(on) { this.letterbox = on; this.applyLetterbox(); }
  applyLetterbox() {
    const w = this.width || window.innerWidth, h = this.height || window.innerHeight;
    const bar = this.letterbox ? Math.max(0, (h - w / 2.39) / 2) : 0;
    const lb = document.getElementById('letterbox');
    lb.children[0].style.height = bar + 'px';
    lb.children[1].style.height = bar + 'px';
  }

  setViewModel(on) { this.vmEnabled = on; this.vmPass.enabled = on; }
  setNVG(on, phosphor) {
    this.nvgPass.enabled = on;
    this.nvg.tint.value.set(phosphor === 'white' ? '#D8E8FF' : '#7CFF7A');
  }
  setDOF(on, focus) {
    this.dofWanted = on;
    const allowed = G.qualityCfg && G.qualityCfg.fx >= 1;
    this.bokehPass.enabled = on && allowed;
    if (focus !== undefined) this.bokehPass.uniforms.focus.value = focus;
  }
  setExposure(v) { this.r.toneMappingExposure = v; }

  // Dynamic resolution: every second, compare the frame rate with the display's. When frames are late and the time is
  // going to the GPU (the game's own JavaScript is well under the frame), scale the resolution down in proportion to the
  // shortfall; after a few seconds of full-rate frames, step it back up. A CPU-bound frame keeps its resolution.
  updateDynamic(realDt) {
    const d = this.dyn;
    // the game's own CPU time last frame: everything but the draw submission (which can stall on a busy GPU)
    d.acc += realDt; d.frames++; d.js += Math.max(0, (G.debug.frameMs || 0) - (this.prevRenderMs || 0));
    this.prevRenderMs = this.renderMs;
    if (d.acc < R.DYN_RES_CHECK) return;
    const fps = d.frames / d.acc, jsMs = d.js / d.frames, frameMs = 1000 * d.acc / d.frames;
    d.acc = 0; d.frames = 0; d.js = 0;
    if (document.hidden) return;
    // the display's rate: 60 Hz, or 120 Hz on ProMotion screens (frames as fast as 9 ms seen recently)
    d.hz = fps > 75 ? 120 : Math.max(d.hz || 60, fps > 62 ? 120 : 60);
    // keep at least a steady 60 (52 measured); on a 120 Hz screen, only climb back once frames come well above 60
    const target = R.DYN_RES_LOW_FPS, up = d.hz === 120 ? 100 : R.DYN_RES_HIGH_FPS;
    const gpuBound = jsMs < frameMs * 0.6;
    const maxPr = this.maxRatio();
    if (fps < target && gpuBound && this.pixelRatio > R.DYN_RES_MIN + 0.001) {
      // pixels scale with the square of the ratio: aim just above 60
      const k = clamp(Math.sqrt(fps / 62), 0.7, 0.95);
      this.pixelRatio = Math.max(R.DYN_RES_MIN, this.pixelRatio * k);
      d.highTime = 0;
      this.resize();
    } else if (fps > up && this.pixelRatio < maxPr - 0.001) {
      d.highTime += R.DYN_RES_CHECK;
      if (d.highTime >= R.DYN_RES_HIGH_TIME) {
        this.pixelRatio = Math.min(maxPr, this.pixelRatio + R.DYN_RES_STEP);
        d.highTime = 0;
        this.resize();
      }
    } else d.highTime = 0;
  }

  render(realDt) {
    const t0 = performance.now();
    this.lens.time.value = G.realTime;
    this.nvg.time.value = G.realTime;
    this.r.info.reset();
    updateSoldiers(this.camera);           // skins out of view are neither posed nor drawn
    this.r.shadowMap.needsUpdate = (++this.frameNo % this.shadowEvery) === 0;
    SCENE_PASS.on = true;
    this.scene.updateMatrixWorld();
    SCENE_PASS.on = false;
    for (const f of this.preRender) f(this.r, this.camera);
    this.composer.render(realDt);
    G.debug.drawCalls = this.r.info.render.calls;
    G.debug.tris = this.r.info.render.triangles;
    this.renderMs = performance.now() - t0;
    this.updateDynamic(realDt);
  }
}

/**
 * The Auto quality preset: by the graphics chip the browser reports. Software renderers get Low; iPad, Intel and other
 * integrated or mobile chips, and Macs that only say "Apple GPU" (Safari), get Medium; discrete cards and the larger
 * Apple chips get High. Dynamic resolution then fine-tunes the frame rate either way.
 */
export function autoQuality(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch (e) { name = ''; }
  if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name)) return 'low';
  if (G.isIPad || G.isTouch) return 'medium';
  if (/NVIDIA|GeForce|RTX|Quadro|Radeon|AMD|Apple M\d+ (Pro|Max|Ultra)/i.test(name)) return 'high';
  return 'medium';
}

export function clampPixelRatio(v) { return clamp(v, R.DYN_RES_MIN, 2); }
