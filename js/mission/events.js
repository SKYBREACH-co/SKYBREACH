// Timed mission events from the seeded events stream: roof gusts, turbulence and (Night Storm) lightning gating.
// Gusts change the air speed that freefall, tow and roof physics read from G.mission.wind.
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { clamp, smoothstep } from '../utils.js';

const RF = CONFIG.roof, MS = CONFIG.mission, P = CONFIG.physics;

export class MissionEvents {
  constructor() { this.reset(); }
  reset() {
    this.rng = G.rng.events || Math.random;
    const storm = G.weather === 'storm';
    this.storm = storm;
    this.gust = { phase: 'idle', t: 0, next: this.range(storm ? RF.GUST_EVERY_STORM : RF.GUST_EVERY), active: 0, warn: 0, slide: 3, side: 1, dur: 0, peak: storm ? RF.GUST_SPEED_STORM : RF.GUST_SPEED };
    this.turb = { t: 0, next: this.range(storm ? MS.TURBULENCE_EVERY_STORM : MS.TURBULENCE_EVERY), active: false, len: 0, k: 0, intensity: 0, seed: 0 };
    this.gustsOn = false; this.turbOn = false;
    G.mission.wind = { speed: P.AIR_SPEED, gust: 0, warn: 0 };
  }
  range(r) { return r[0] + this.rng() * (r[1] - r[0]); }
  /** Make the next gust warn after `delay` seconds (the hatch override always gets hit by one). */
  forceGust(delay) { if (this.gust.phase === 'idle') this.gust.next = Math.min(this.gust.next, delay); }
  step(dt) {
    const gu = this.gust;
    const w = G.mission.wind;
    if (this.gustsOn || gu.phase !== 'idle') {
      gu.t += dt;
      if (gu.phase === 'idle') {
        gu.next -= dt;
        if (gu.next <= 0 && this.gustsOn) {
          gu.phase = 'warn'; gu.t = 0;
          gu.slide = RF.GUST_SLIDE[0] + this.rng() * (RF.GUST_SLIDE[1] - RF.GUST_SLIDE[0]);
          gu.side = this.rng() < 0.5 ? -1 : 1;
          gu.dur = RF.GUST_RAMP * 2 + RF.GUST_HOLD - RF.GUST_RAMP; // integral of the envelope (ramps count half)
          G.bus.emit('gust:warn', { slide: gu.slide });
          if (G.audio) G.audio.sfx('gust', { gain: 0.7 });
        }
      } else if (gu.phase === 'warn' && gu.t >= RF.GUST_WARN) { gu.phase = 'gust'; gu.t = 0; G.bus.emit('gust:start', { peak: gu.peak }); }
      else if (gu.phase === 'gust') {
        const t = gu.t, R = RF.GUST_RAMP, H = RF.GUST_HOLD;
        gu.active = t < R ? t / R : t < R + H ? 1 : clamp(1 - (t - R - H) / R, 0, 1);
        if (t > R * 2 + H) { gu.phase = 'idle'; gu.active = 0; gu.next = this.range(this.storm ? RF.GUST_EVERY_STORM : RF.GUST_EVERY); G.bus.emit('gust:end'); }
      }
      gu.warn = gu.phase === 'warn' ? smoothstep(0, RF.GUST_WARN, gu.t) : 0;
    }
    w.gust = gu.active; w.warn = gu.warn;
    w.speed = P.AIR_SPEED + (gu.peak - P.AIR_SPEED) * gu.active;

    // turbulence: jolts the airliner, shakes the camera; players stagger above 0.6
    const tb = this.turb;
    if (this.turbOn) {
      if (!tb.active) {
        tb.next -= dt;
        if (tb.next <= 0) {
          tb.active = true; tb.t = 0;
          tb.len = MS.TURBULENCE_LEN[0] + this.rng() * (MS.TURBULENCE_LEN[1] - MS.TURBULENCE_LEN[0]);
          tb.intensity = MS.TURBULENCE_INT[0] + this.rng() * (MS.TURBULENCE_INT[1] - MS.TURBULENCE_INT[0]);
          tb.seed = this.rng() * 100;
          G.bus.emit('turbulence', { intensity: tb.intensity, duration: tb.len });
          if (G.rig) G.rig.addTrauma(0.4 * tb.intensity);
        }
      } else {
        tb.t += dt;
        const env = Math.sin(Math.PI * clamp(tb.t / tb.len, 0, 1));
        tb.k = env * tb.intensity;
        if (tb.t >= tb.len) { tb.active = false; tb.k = 0; tb.next = this.range(this.storm ? MS.TURBULENCE_EVERY_STORM : MS.TURBULENCE_EVERY); }
      }
    } else tb.k = 0;
    const al = G.world.airliner;
    if (al) {
      const s = al.state, t = tb.t * 9 + tb.seed;
      s.turbPitch = tb.k * 0.02 * Math.sin(t * 1.3) * Math.cos(t * 0.7);
      s.turbRoll = tb.k * 0.035 * Math.sin(t * 1.1 + 1.7);
      s.turbHeave = tb.k * 0.35 * Math.sin(t * 1.9 + 0.4);
      if (tb.k > 0.05 && G.rig) G.rig.trauma = Math.max(G.rig.trauma, 0.4 * tb.k);
    }
  }
}
