// DEBRIEF for Operation Highwire: Mission 1's score screen (mission/finale.js: rating, points, stats, medals, Play
// Again and Back to Lobby) over a slow drift past Meridian Tower in the cleared moonlit sky the extraction ends on.
// The summary from scoring.js carries Mission 2's own title, stats rows and medal table; Mission 1's sunrise, escorts
// and airliner are not used.
import * as THREE from 'three';
import { G } from '../../state.js';
import { Finale } from '../../mission/finale.js';
import { lerp, easeInOut, clamp } from '../../utils.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
// The camera's drift (TF): far out to the south-east, the tower's crown lit by the moon, the wreck's glow on the pad.
const DRIFT = { dur: 60, pos: [[232, -46, 430], [196, -30, 372]], look: [[0, -70, 0], [0, -58, 0]], fov: [40, 36] };
const SCORE_AT = 1.2;      // s of the drift before the score screen comes up

export class HighwireDebrief extends Finale {
  constructor() {
    super(null);
    this.root.classList.add('hw-debrief');
  }
  /** Start with the summary from scoring.tally(): the camera out on its drift, the fade up, then the scores. */
  play(sum) {
    this.sum = sum;
    this.active = true; this.t = 0; this.setUp = true; this.shown = false; this.sel = 0; this.skipHold = 0;
    G.cinematic = true;
    if (G.combat) G.combat.setEnabled(false);
    const p = G.local;
    if (p) { p.locked = true; if (p.c) p.c.root.visible = false; }
    G.render.setLetterbox(false);
    G.rig.setMode('cine', { space: null });
    G.rig.handheld = 0.08;
    this.evalShot();
    G.phases.fade(1, 0);
    G.phases.fade(0, 1.6);
  }
  setUpExterior() {}
  evalShot() {
    const k = easeInOut(clamp(this.t / DRIFT.dur, 0, 1)), c = G.rig.cine;
    c.pos.lerpVectors(_a.fromArray(DRIFT.pos[0]), _b.fromArray(DRIFT.pos[1]), k);
    c.look.lerpVectors(_a.fromArray(DRIFT.look[0]), _b.fromArray(DRIFT.look[1]), k);
    c.fov = lerp(DRIFT.fov[0], DRIFT.fov[1], k);
    c.roll = 0;
  }
  step(dt) {
    if (!this.active) return;
    this.t += dt;
    if (!this.shown && this.t >= SCORE_AT) this.showScore();
    if (this.shown) this.menuInput(dt);
  }
  frame() {
    if (this.active) this.evalShot();
  }
  stop() {
    if (!this.active && !this.shown) return;
    this.active = false; this.shown = false;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    G.cinematic = false;
    if (G.render) G.render.setLetterbox(false);
    if (G.rig) G.rig.handheld = 0;
  }
  dispose() {
    this.stop();
    this.root.remove();
  }
}
