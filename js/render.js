// Renderer, post-processing composer, quality presets, letterbox and dynamic resolution.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G } from './state.js';
import { CONFIG, QUALITY } from './config.js';
import { clamp } from './utils.js';
import { updateSoldiers } from './models/soldier.js';

const R = CONFIG.render;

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
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
};

export class Renderer {
  init(canvas) {
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = R.EXPOSURE_NIGHT;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = false;
    this.r = r;
    this.scene = new THREE.Scene();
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
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), R.BLOOM.strength, R.BLOOM.radius, R.BLOOM.threshold);
    this.bokehPass = new BokehPass(this.scene, this.camera, { focus: 10, aperture: 0.002, maxblur: 0.008 });
    this.bokehPass.enabled = false;
    this.nvgPass = new ShaderPass(NVGShader);
    this.nvgPass.enabled = false;
    this.lensPass = new ShaderPass(LensShader);
    this.fxaaPass = new ShaderPass(FXAAShader);
    this.outputPass = new OutputPass();
    for (const p of [this.worldPass, this.vmPass, this.bokehPass, this.bloomPass, this.nvgPass, this.lensPass, this.fxaaPass, this.outputPass]) this.composer.addPass(p);
    this.passes = { world: this.worldPass, viewModel: this.vmPass, bloom: this.bloomPass, nvg: this.nvgPass, lens: this.lensPass, fxaa: this.fxaaPass, output: this.outputPass, bokeh: this.bokehPass };
    this.lens = this.lensPass.uniforms;
    this.nvg = this.nvgPass.uniforms;

    this.pixelRatio = 1;
    this.prCap = 1.5;
    this.preRender = []; // (renderer, camera) => void, run before the composer each frame (offscreen passes)
    this.dyn = { acc: 0, frames: 0, highTime: 0 };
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
    this.pixelRatio = Math.min(q.pixelRatio, window.devicePixelRatio || 1);
    this.r.shadowMap.enabled = q.shadows > 0;
    this.bloomPass.enabled = q.bloom;
    this.dyn.highTime = 0;
    this.resize();
    if (G.bus) G.bus.emit('quality:change', name);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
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
    this.lens.aspect.value = w / h;
    this.nvg.aspect.value = w / h;
    this.applyLetterbox();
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

  // Dynamic resolution: average frame time every 2 s.
  updateDynamic(realDt) {
    const d = this.dyn;
    d.acc += realDt; d.frames++;
    if (d.acc < R.DYN_RES_CHECK) return;
    const fps = d.frames / d.acc;
    d.acc = 0; d.frames = 0;
    if (document.hidden) return;
    const maxPr = Math.min(this.prCap, window.devicePixelRatio || 1);
    if (fps < R.DYN_RES_LOW_FPS && this.pixelRatio > R.DYN_RES_MIN + 0.001) {
      this.pixelRatio = Math.max(R.DYN_RES_MIN, this.pixelRatio - R.DYN_RES_STEP);
      d.highTime = 0;
      this.resize();
    } else if (fps > R.DYN_RES_HIGH_FPS) {
      d.highTime += R.DYN_RES_CHECK;
      if (d.highTime >= R.DYN_RES_HIGH_TIME && this.pixelRatio < maxPr - 0.001) {
        this.pixelRatio = Math.min(maxPr, this.pixelRatio + R.DYN_RES_STEP);
        d.highTime = 0;
        this.resize();
      }
    } else d.highTime = 0;
  }

  render(realDt) {
    this.lens.time.value = G.realTime;
    this.nvg.time.value = G.realTime;
    this.r.info.reset();
    updateSoldiers();
    for (const f of this.preRender) f(this.r, this.camera);
    this.composer.render(realDt);
    G.debug.drawCalls = this.r.info.render.calls;
    G.debug.tris = this.r.info.render.triangles;
    this.updateDynamic(realDt);
  }
}

export function clampPixelRatio(v) { return clamp(v, R.DYN_RES_MIN, 2); }
