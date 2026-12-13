// DEBRIEF: the sunrise ending. Two escort fighters slide into formation off the wingtips, the sun comes up over golden
// cloud and the camera pulls back while OVERLORD, Captain Hale and Captain Mercer come on the radio. Then the score
// screen: rating, points, stats, medals and unlocks, with Play Again and Back to Lobby. Self-contained: its own clock
// and camera shots in the airliner's frame. Hold SKIP to go straight to the scores.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, MEDALS } from '../config.js';
import { buildFighter } from '../models/escorts.js';
import { clamp, lerp, smoothstep, easeInOut, easeOut, formatTime, el } from '../utils.js';
import { Recorder, Replay } from '../replay.js';

const F = CONFIG.mission.FINALE;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
// Camera shots in the airliner frame (nose −Z, wingtips at x ±31): [start, length, pos from/to, look from/to, fov from/to]
const SHOTS = [
  { at: 0, dur: 8, pos: [[-56, 2.5, 36], [-52, 4, 24]], look: [[-18, 1, -8], [-14, 1.5, -12]], fov: [44, 40] },
  { at: 8, dur: 6, pos: [[58, 2.8, -6], [54, 3.6, -12]], look: [[38, 0.8, 8], [34, 1.2, 4]], fov: [34, 30] },
  { at: 14, dur: 30, pos: [[24, 9, -52], [150, 80, -230]], look: [[0, 0.5, 0], [0, -6, 6]], fov: [40, 48] }
];
const VOICES = ['debrief_overlord_01', 'debrief_pilot_01', 'debrief_mercer_01'];

export class Finale {
  constructor(director) {
    this.director = director;
    this.active = false; this.screen = null; this.t = 0;
    this.escorts = null;
    this.root = el('div', 'debrief hidden');
    document.getElementById('app').appendChild(this.root);
  }

  /** Start the ending with the debrief summary from Scoring.tally(). */
  play(sum) {
    this.sum = sum;
    this.active = true; this.t = 0; this.setUp = false; this.voiced = false; this.skipHold = 0; this.shown = false;
    this.sel = 0;
    G.cinematic = true;
    if (G.combat) G.combat.setEnabled(false);
    const p = G.local;
    if (p) { p.locked = true; p.c.root.visible = false; }
    G.phases.fade(1, 0.6);
  }
  /** The exterior at dawn: cabin hidden, escorts placed, the camera on its first shot, the score playing. */
  setUpExterior() {
    this.setUp = true;
    const al = G.world.airliner, env = G.world.env, a = G.audio;
    G.world.cabin.setActive(false);
    if (G.fx) G.fx.clear();         // sparks, debris and decals belong to the cabin, not the sky
    if (!this.escorts) {
      this.escorts = [buildFighter(), buildFighter()];
      for (const e of this.escorts) al.group.add(e);
      G.world.escorts = this.escorts;
    }
    for (const e of this.escorts) e.visible = true;
    this.dawn0 = env.state.dawn || 0;
    G.render.setLetterbox(true);
    G.rig.setMode('cine', { space: al.group });
    G.rig.handheld = 0.15;
    this.evalShot();
    a.setSpace('outside');
    a.loop('cabin', { gain: 0 }); a.loop('horn', { gain: 0 }); a.loop('lance', { gain: 0 });
    a.loop('airliner', { gain: 0.45, pos: al.toWorld(al.engines[0].centre, new THREE.Vector3()) });
    a.loop('airliner2', { gain: 0.45, pos: al.toWorld(al.engines[1].centre, new THREE.Vector3()) });
    a.setWind(60, false);
    a.musicMode('sunrise');
    G.phases.fade(0, 1.4);
  }
  stop() {
    if (!this.active && !this.shown) return;
    this.active = false; this.shown = false;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    if (this.escorts) for (const e of this.escorts) e.visible = false;
    G.cinematic = false;
    if (G.render) G.render.setLetterbox(false);
    if (G.rig) G.rig.handheld = 0;
    const env = G.world.env;
    if (env) env.setTimeOfDay(G.weather === 'predawn' ? 0.15 : 0);
    if (G.audio) { G.audio.loop('airliner', { gain: 0 }); G.audio.loop('airliner2', { gain: 0 }); }
  }

  // ---------------------------------------------------------------- per step and frame
  step(dt) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;
    if (!this.setUp && t >= 0.7) this.setUpExterior();
    if (!this.setUp) return;
    const tt = t - 0.7;
    G.world.env.setTimeOfDay(lerp(this.dawn0, 1, smoothstep(0, F.DAWN_TIME, tt)));
    // the escorts slide up from behind into formation just outside the wingtips
    const [L, R] = this.escorts;
    const kl = easeOut(clamp((tt - 0.6) / 7, 0, 1)), kr = easeOut(clamp((tt - 1.8) / 7.5, 0, 1));
    L.position.set(-40, 0.6 + Math.sin(tt * 0.7) * 0.25, lerp(110, 9, kl));
    R.position.set(41, 1.3 + Math.sin(tt * 0.6 + 1) * 0.25, lerp(130, 11, kr));
    L.rotation.set(0, 0, Math.sin(tt * 0.5) * 0.03 + (1 - kl) * 0.12);
    R.rotation.set(0, 0, Math.sin(tt * 0.45 + 2) * 0.03 - (1 - kr) * 0.12);
    for (const e of this.escorts) { const u = e.userData; u.strobe.visible = (tt % 1.1) < 0.07; u.glow.material.opacity = 0.35 + 0.2 * Math.sin(tt * 30 + e.position.x); }
    if (!this.voiced && tt >= 2.2) {
      this.voiced = true;
      for (const id of VOICES) G.audio.say(id, { priority: true });
    }
    if (!this.shown && tt >= F.LENGTH) this.showScore();
    if (this.shown) this.menuInput(dt);
  }
  frame(realDt) {
    if (!this.active && !this.shown) return;
    if (this.setUp) this.evalShot();
    if (this.shown) return;
    // hold SKIP for 1 s to go straight to the scores
    const held = G.input.held('skip');
    this.skipHold = held ? this.skipHold + realDt : Math.max(0, this.skipHold - realDt * 3);
    if (this.skipHold >= 1 && this.t > 1) { this.skipHold = 0; if (!this.setUp) this.setUpExterior(); this.showScore(); }
  }
  evalShot() {
    const tt = Math.max(0, this.t - 0.7);
    let s = SHOTS[0];
    for (const x of SHOTS) if (tt >= x.at) s = x;
    const k = easeInOut(clamp((tt - s.at) / s.dur, 0, 1));
    const c = G.rig.cine;
    c.pos.lerpVectors(_a.fromArray(s.pos[0]), _b.fromArray(s.pos[1]), k);
    c.look.lerpVectors(_a.fromArray(s.look[0]), _b.fromArray(s.look[1]), k);
    c.fov = lerp(s.fov[0], s.fov[1], k);
    c.roll = 0;
  }

  // ---------------------------------------------------------------- the score screen
  showScore() {
    if (this.shown) return;
    this.shown = true;
    G.audio.sfx('score', { gain: 0.7 });
    const s = this.sum, r = this.root;
    r.innerHTML = '';
    r.classList.remove('hidden');
    const wrap = el('div', 'db-wrap');
    const head = el('div', 'db-head');
    head.append(el('div', 'db-title stencil', 'MISSION COMPLETE'),
      el('div', 'db-sub', (s.title || 'OPERATION NIGHTJAR') + '  ·  ' + String(s.difficulty).toUpperCase() + '  ·  ' + formatTime(s.seconds) + (G.daily ? '  ·  DAILY' : '')));
    const main = el('div', 'db-main');
    // rating and total
    const rate = el('div', 'db-rating panel');
    rate.append(el('div', 'label', 'RATING'), el('div', 'db-r r' + s.rating, s.rating));
    this.totalEl = el('div', 'db-total', '0');
    rate.append(this.totalEl, el('div', 'db-mult', 'DIFFICULTY ×' + s.mult));
    if (s.newBest) rate.append(el('div', 'db-best', 'NEW BEST'));
    if (s.dailyBest !== undefined) rate.append(el('div', 'db-daily', 'DAILY BEST ' + s.dailyBest.toLocaleString('en-GB')));
    // points, grouped by what earned them
    const pts = el('div', 'db-points panel');
    pts.append(el('div', 'label', 'POINTS'));
    const groups = new Map();
    for (const q of s.points) { const g = groups.get(q.label) || { n: 0, sum: 0 }; g.n++; g.sum += q.points; groups.set(q.label, g); }
    const list = el('div', 'db-list');
    for (const [label, g] of groups) {
      const row = el('div', 'db-row' + (g.sum < 0 ? ' neg' : ''));
      row.append(el('span', '', label + (g.n > 1 ? '  ×' + g.n : '')), el('b', '', (g.sum >= 0 ? '+' : '−') + Math.abs(g.sum).toLocaleString('en-GB')));
      list.appendChild(row);
    }
    pts.appendChild(list);
    // stats
    const st = s.stats, stats = el('div', 'db-stats panel');
    stats.append(el('div', 'label', 'STATS'));
    // a mission's own rows and medal table (Mission 2's summary carries them; Mission 1's are these)
    const rows = s.rows || [['Time', formatTime(s.seconds)], ['Accuracy', s.accuracy + '%'], ['Shots fired', st.shots], ['Headshots', st.headshots],
      ['Neutralised', st.neutralised], ['Zip-tied', st.zipTies], ['Knife and takedowns', st.knifeKills], ['Flashbangs', st.flashbangs],
      ['Civilians hit', s.civilians], ['Hull integrity', Math.round(s.hull) + '%'], ['Captain', s.captain ? 'Unharmed' : 'Injured']];
    for (const [k, v] of rows) { const row = el('div', 'db-row'); row.append(el('span', '', k), el('b', '', String(v))); stats.appendChild(row); }
    main.append(rate, pts, stats);
    // medals: earned ones lit
    const medals = el('div', 'db-medals'), table = s.medalTable || MEDALS;
    for (const id in table) {
      const m = el('div', 'db-medal' + (s.medals.includes(id) ? ' on' : ''));
      m.append(el('b', '', table[id].name), el('span', '', table[id].desc));
      medals.appendChild(m);
    }
    wrap.append(head, main, medals);
    if (s.unlocks && s.unlocks.length) wrap.append(el('div', 'db-unlocks', 'UNLOCKED: ' + s.unlocks.join(', ')));
    const btns = el('div', 'db-buttons');
    // online the host takes the whole room back to the cargo bay; the others wait for them (or leave)
    const on = G.online && G.online.active ? G.online : null;
    const acts = !on ? [['again', 'PLAY AGAIN'], ['lobby', 'BACK TO LOBBY']]
      : on.host ? [['lobby', 'BACK TO LOBBY (ROOM)'], ['leave', 'LEAVE THE ROOM']] : [['wait', 'WAITING FOR THE HOST…'], ['leave', 'LEAVE THE ROOM']];
    if (Recorder.ready) acts.splice(1, 0, ['replay', 'WATCH REPLAY']);
    this.buttons = acts.map(([act, text], i) => {
      const b = el('button', 'db-btn', text);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.sel = i; this.choose(act); });
      btns.appendChild(b);
      return { b, act };
    });
    wrap.append(btns);
    r.appendChild(wrap);
    this.count = { t: 0, total: s.score };
    this.highlight();
  }
  highlight() { this.buttons.forEach((x, i) => x.b.classList.toggle('sel', i === this.sel)); }
  /** Per step (key edges last one step): the total counts up, the buttons follow the menu keys. */
  menuInput(dt) {
    const inp = G.input, c = this.count;
    if (c && c.t < 1.6) {
      c.t = Math.min(1.6, c.t + dt);
      this.totalEl.textContent = Math.round(c.total * easeOut(c.t / 1.6)).toLocaleString('en-GB');
    }
    if (!this.buttons) return;
    if (inp.pressed('menuLeft') || inp.pressed('menuUp')) { this.sel = (this.sel + this.buttons.length - 1) % this.buttons.length; this.highlight(); G.audio.sfx('uiMove'); }
    if (inp.pressed('menuRight') || inp.pressed('menuDown')) { this.sel = (this.sel + 1) % this.buttons.length; this.highlight(); G.audio.sfx('uiMove'); }
    if (inp.pressed('menuSelect')) this.choose(this.buttons[this.sel].act);
  }
  choose(act) {
    G.audio.sfx('uiSelect');
    if (act === 'replay') { Replay.openReplay(); return; }
    const on = G.online && G.online.active ? G.online : null;
    if (on) {
      if (act === 'wait') { if (G.hud) G.hud.toast('THE HOST TAKES THE ROOM BACK TO THE LOBBY', CONFIG.hud.CYAN, 2); return; }
      if (act === 'leave') { this.stop(); if (G.menus) G.menus.leaveRoom(); return; }
      if (on.host) on.backToLobbyAll();
      return;
    }
    const opts = { difficulty: G.difficulty, weather: G.weather, daily: G.daily };
    this.stop();
    G.phases.startSolo(opts);
    if (act === 'again') G.phases.startBriefing();
  }
}
