// Mission 2's HUD layer, drawn through the mission interface's hud.update hook (js/ui/hud.js calls it each frame in
// place of Mission 1's objective, interior and scoreboard layers). Same style, scaling and anchors as Mission 1:
// the objective top left, the squad's boarding state top right in the lobby, and the ten objectives on Tab. In
// OVERWATCH: the MR-12's scope (black ring vignette that slides with the sway, mil-dot reticle zeroed at 150 m, the
// range under the reticle, wind arrow and speed, the ballistic dot on Recruit and Operator, breath bar, rounds),
// the rifle's crosshair and rounds unscoped, Wraith 1's hull bar top centre, tag diamonds and spot warnings. On the
// fast-rope: slide speed (coloured by the touchdown grade it would earn), height to the deck and glove heat, right
// middle, and the landing grade popup. In the open (rope, net, downed): Mission 1's health and bleed-out panels; on
// the roof Mission 1's own fight HUD (crosshair, ammo, health), the crosshair kept up while aiming in third person.
// A fall over the BMU gap: black and YOU FELL. On the facade rappel, right middle: the height above the target window,
// one charge icon per player (empty, placed, armed), the charge's hold bar; BREACH goes in the context slot. Tagged
// hostiles keep their diamonds through the glass. Indoors, Mission 1's hold bar under the crosshair for the floors'
// interactions (the breaker, the card, the lift doors); in the shaft, the same panel as the facade's: the boots'
// height above the floor 59 sill, the door charges, their hold. On floor 59 the vault drill's timer, top centre (26 px
// mono, red under 1:00, green once stopped). From the window breach on, Hawk's cooldown ring bottom left (it fills
// over 25 s). A live frag is marked with a red grenade icon and its distance (held to the screen's edge when it is
// out of view or behind).
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG, DIFFICULTY, ROLES } from '../../config.js';
import { el, formatTime, clamp } from '../../utils.js';
import { HW, OBJECTIVES } from './config.js';
import { hwOn } from './hwbus.js';

const S = HW.sniper, FR = HW.fastrope;
const GRADE_COLOUR = { clean: '#56D8FF', hard: '#FFC24A', heavy: '#FF8A3A', downed: '#FF4A3A' };
// health in the open where Mission 1's fight is not running (on the roof its HUD shows health, crosshair and ammo)
const OUTSIDE = new Set(['hwFastrope', 'hwNet', 'hwDowned', 'hwRappel', 'hwBreach', 'hwShaft']);
// tagged hostiles stay marked from the rope, through the breach and inside (sentries' spot warnings show in the orbit)
const MARKED = new Set(['hwRappel', 'hwBreach', 'hwInside', 'hwShaft']);
// the states whose rope panel shows (the facade rappel; the shaft, with the sill in place of the window)
const ROPE_PANEL = new Set(['hwRappel', 'hwShaft']);
const _p = new THREE.Vector3(), _v = new THREE.Vector3();
const MIL = 0.18 / Math.PI;    // one milliradian in degrees (0.0573)

/** Which objective each phase is working on (PLANT is the optional power cut). */
const PHASE_OBJECTIVE = {
  OVERWATCH: 'sentries', FASTROPE: 'fastrope', ROOF: 'roof', PLANT: 'power', RAPPEL: 'rappel', SKYLOUNGE: 'hostages',
  EXEC: 'card', SHAFT: 'shaft', VAULT: 'vault', ROOK_REVEAL: 'rook', FINALE: 'rook', CRASH: 'rook'
};
const NO_HUD = new Set(['MENU', 'COLD_OPEN', 'BRIEFING', 'ROOK_REVEAL', 'EXTRACTION', 'DEBRIEF']);
// Hawk hovers off the south face from the window breach to the end
const HAWK_PHASES = new Set(['SKYLOUNGE', 'EXEC', 'SHAFT', 'VAULT', 'FINALE', 'CRASH']);
const HAWK_STATES = new Set(['hwInside', 'hwRoof', 'hwShaft']);
const RING = 2 * Math.PI * 20;
const GRENADE_SVG = '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="rgba(40,0,0,0.55)" stroke="#FF4A3A" stroke-width="2"/>' +
  '<ellipse cx="16" cy="18.5" rx="6.5" ry="7.5" fill="#FF4A3A"/><rect x="13" y="8" width="6" height="4" rx="1" fill="#FF4A3A"/>' +
  '<path d="M19 9 q5 -1 5 5" stroke="#FF4A3A" stroke-width="2" fill="none"/><path d="M11 17 h10 M11 21 h10" stroke="rgba(40,0,0,0.7)" stroke-width="1.2"/></svg><em></em>';
const WHERE = { hwLobby: 'APRON', hwSeated: 'ABOARD', hwBriefing: 'ABOARD' };

const setText = (n, t) => { if (n._t !== t) { n._t = t; n.textContent = t; } };
const setHTML = (n, h) => { if (n._h !== h) { n._h = h; n.innerHTML = h; } };
const show = (n, on) => { if (n._on !== on) { n._on = on; n.classList.toggle('on', on); } };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class HighwireHud {
  constructor() { this.els = null; this.boardT = 0; }

  build(hud) {
    const mk = (cls) => { const e = el('div', 'hx ' + cls); hud.root.appendChild(e); return e; };
    const obj = mk('hw-obj');
    obj.innerHTML = '<b>OBJECTIVE</b><span></span><span class="sub"></span>';
    this.els = { obj, objT: obj.children[1], objS: obj.children[2], squad: mk('hw-squad'), board: mk('h-board panel') };
    // the scope: one canvas for the vignette and reticle, text around it
    const scope = mk('hw-scope');
    scope.innerHTML = '<canvas></canvas><div class="sc-range"></div><div class="sc-zero">ZERO 150 M</div><div class="sc-wind"><i></i><span></span></div>' +
      '<div class="sc-breath"><span>BREATH</span><b><i></i></b></div><div class="sc-rounds"></div><div class="sc-state"></div>';
    const q = (c) => scope.querySelector(c);
    Object.assign(this.els, { scope, canvas: q('canvas'), range: q('.sc-range'), wind: q('.sc-wind'), windI: q('.sc-wind i'), windT: q('.sc-wind span'),
      breath: q('.sc-breath'), breathI: q('.sc-breath i'), rounds: q('.sc-rounds'), state: q('.sc-state') });
    // unscoped: the rifle's dot, its rounds, and a hit marker
    const rifle = mk('hw-rifle');
    rifle.innerHTML = '<i class="dot"></i><i class="hm"></i><div class="rd"><b></b><span></span><em></em></div>';
    Object.assign(this.els, { rifle, rDot: rifle.querySelector('.dot'), rHm: rifle.querySelector('.hm'), rN: rifle.querySelector('.rd b'), rS: rifle.querySelector('.rd span'), rE: rifle.querySelector('.rd em') });
    // Wraith 1's hull (OVERWATCH and FASTROPE), with the tower's alert beside it
    const hull = mk('hw-hull');
    hull.innerHTML = '<div class="lb"><span>WRAITH 1 HULL</span><b></b></div><div class="bar"><i></i></div>';
    Object.assign(this.els, { hull, hullI: hull.querySelector('.bar i'), hullA: hull.querySelector('.lb b') });
    // markers over sentries: tags (diamonds) and spot warnings
    this.marks = [];
    this.markRoot = mk('hw-marks');
    // the fast-rope: speed, height to the deck, glove heat
    const rope = mk('hw-rope');
    rope.innerHTML = '<div class="rp"><span>SLIDE</span><b class="sp"></b><em>M/S</em></div><div class="rp"><span>DECK</span><b class="ht"></b><em>M</em></div>' +
      '<div class="rh"><span>GLOVES</span><div class="bar"><i></i></div></div>';
    Object.assign(this.els, { rope, rSp: rope.querySelector('.sp'), rHt: rope.querySelector('.ht'), rHeat: rope.querySelector('.bar i'), rH: rope.querySelector('.rh') });
    // the facade rappel: height above the target window, the squad's charges, the hold
    const rap = mk('hw-rappel');
    rap.innerHTML = '<div class="rp"><span>WINDOW</span><b class="ht"></b><em>M</em></div><div class="rw"></div>' +
      '<div class="rc"><span>CHARGES</span><div class="ic"></div></div><div class="rhd"><span></span><div class="bar"><i></i></div></div>';
    Object.assign(this.els, { rap, rapL: rap.querySelector('.rp span'), rapH: rap.querySelector('.ht'), rapW: rap.querySelector('.rw'), rapIc: rap.querySelector('.ic'), rapHold: rap.querySelector('.rhd'),
      rapHoldL: rap.querySelector('.rhd span'), rapHoldI: rap.querySelector('.rhd .bar i') });
    // the vault drill's timer (floor 59), top centre
    const drill = mk('hw-drill');
    drill.innerHTML = '<span>VAULT DRILL</span><b></b>';
    Object.assign(this.els, { drill, drillT: drill.querySelector('b') });
    // the finale: the Corsair's height (0 to 60 m) on the right edge, the escape line at the top
    const alt = mk('hw-alt');
    alt.innerHTML = '<span>CORSAIR</span><div class="bar"><div class="fill"></div></div><b></b>';
    Object.assign(this.els, { alt, altFill: alt.querySelector('.fill'), altT: alt.querySelector('b') });
    // Hawk's cooldown ring, bottom left
    const hawk = mk('hw-hawk');
    hawk.innerHTML = `<svg viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="20"/><circle class="fg" cx="24" cy="24" r="20" stroke-dasharray="${RING.toFixed(2)}"/></svg><div><b>HAWK</b><span></span></div>`;
    Object.assign(this.els, { hawk, hawkRing: hawk.querySelector('.fg'), hawkS: hawk.querySelector('span') });
    // live frags
    this.frags = [];
    this.fragRoot = mk('hw-frags');
    // the way on (systems/guide.js): the objective's diamond, and the last hostiles of a floor
    this.guideRoot = mk('hw-guide');
    this.guideGoal = el('div', 'gd'); this.guideGoal.innerHTML = '<i></i><em></em>'; this.guideRoot.appendChild(this.guideGoal);
    this.guideFoes = [];
    // a fall: black, YOU FELL
    const fell = mk('hw-fell');
    fell.innerHTML = '<b>YOU FELL</b><span></span>';
    Object.assign(this.els, { fell, fellS: fell.querySelector('span') });
    // touchdown grades on the shared popup, held a little longer than a hit's
    hwOn('hw:popup', (d) => {
      if (!d || !G.local || d.id !== undefined && d.id !== G.local.id) return;
      hud.popup(d.text, GRADE_COLOUR[d.kind] || '#E6EDF3');
      hud.popT = FR.POPUP_T;
    });
  }

  /** The objective in play: the lobby's own, or the phase's, with what is left of it. */
  objective(p) {
    if (G.phase === 'LOBBY') {
      return p.state === 'hwSeated'
        ? ['Ready in ' + (p.hwSeat && p.hwSeat.heli === 'wraith2' ? 'Wraith 2' : 'Wraith 1'), G.mode === 'solo' ? 'Start the mission when your kit is right' : 'Waiting for the squad to board']
        : ['Gear up and board Wraith 1', 'Lockers in the hangar · mission setup at the table'];
    }
    let id = PHASE_OBJECTIVE[G.phase];
    // the roof secured: on to the anchors on the south edge
    const secured = G.phase === 'ROOF' && G.mission.done && G.mission.done.has('roof');
    if (secured) id = 'rappel';
    // the plant room (online, a player's own sub-state of the roof)
    if (p.hwPlant) id = 'power';
    const o = OBJECTIVES.find((x) => x.id === id);
    if (!o) return ['', ''];
    const hw = G.mission.highwire;
    let sub = '';
    if (id === 'power') sub = hw.power ? 'The main breaker in the switchgear, south-east: hold F for 3 s' : 'Power cut · back up the bulkhead to the roof';
    else if (G.phase === 'OVERWATCH') sub = 'Wraith 1 orbits the tower twice: take the sentries from the left door';
    else if (secured) sub = 'Rappel anchors on the south parapet · the stair bulkhead leads down to the plant room';
    else if (G.phase === 'ROOF') sub = 'The helipad, the stair bulkhead, the HVAC units and the BMU gantry';
    else if (G.phase === 'EXEC') sub = hw.card ? 'The express lift (L2) in the lift lobby · the whole squad within 3 m, then pry the doors' : 'Up stair A to floor 62 · his office is the south-east corner';
    else if (G.phase === 'SHAFT') sub = p.state === 'hwShaft' ? 'W lower · Shift brake · door charge on the floor 59 doors, then BREACH' : 'F at the open doors: clip on to the beam';
    else if (G.phase === 'VAULT') sub = 'Floor 59 · the vault room is north of the core';
    return [o.text, sub];
  }

  update(hud, p, info, st, realDt) {
    if (!this.els) this.build(hud);
    const E = this.els;
    // the shared HUD's MISSION FAILED panel (Mission 1's layer shows it; this layer stands in for that one)
    show(hud.fail, !!hud.failOn);
    const on = !G.cinematic && !NO_HUD.has(G.phase) && !(G.menus && G.menus.isOpen && G.menus.isOpen()) && !hud.failOn;
    const [t, sub] = on ? this.objective(p) : ['', ''];
    show(E.obj, on && !!t && !(p.state === 'hwSniping' && info.scope && info.scope.on));
    if (on && t) { setText(E.objT, t); setText(E.objS, sub); }
    // the lobby: who is on the apron and who has climbed aboard
    const lobby = on && G.phase === 'LOBBY';
    show(E.squad, lobby);
    if (lobby) {
      let html = '';
      const room = G.online && G.online.lobbyInfo && G.online.lobbyInfo();
      if (room) html += `<div class="row"><span>ROOM ${esc(room.code || '')}</span><span class="rd">${room.n} / 4</span></div>`;
      for (const q of G.players.values()) {
        const where = q.state === 'hwSeated' ? (q.hwSeat && q.hwSeat.heli === 'wraith2' ? 'WRAITH 2' : 'WRAITH 1') : WHERE[q.state] || '—';
        html += `<div class="row${q.ready ? ' ready' : ''}"><span style="color:${q.stripe}">■</span> ${esc(q.name)}<span class="rd">${q.ready ? 'READY · ' + where : where}</span></div>`;
      }
      setHTML(E.squad, html);
    }
    this.updateBoard(p, on);
    const ow = on && (G.phase === 'OVERWATCH' || G.phase === 'FASTROPE');
    this.updateHull(ow);
    const sniping = on && p.state === 'hwSniping' && !!info.scope;
    this.updateScope(sniping && info.scope.on ? info.scope : null);
    this.updateRifle(sniping && !info.scope.on ? info.scope : null);
    this.updateMarks(on && (G.phase === 'OVERWATCH' || MARKED.has(p.state)));
    this.updateRope(on && p.state === 'hwFastrope' ? info.rope : null);
    this.updateRappel(on && ROPE_PANEL.has(p.state) ? info.rappel : null);
    this.updateHold(hud, on && p.state === 'hwInside' ? info.hold : null);
    this.updateOutside(hud, p, info, on && OUTSIDE.has(p.state), realDt);
    this.updateAim(hud, p, info, on && p.state === 'hwRoof');
    this.updateFell(p, info);
    this.updateDrill(on);
    this.updateAltitude(on && G.phase === 'FINALE');
    this.updateHawk(on && HAWK_PHASES.has(G.phase) && HAWK_STATES.has(p.state));
    this.updateFrags(on && (p.state === 'hwInside' || p.state === 'hwRoof'));
    this.updateGuide(p, on && G.settings.guide !== false && (p.state === 'hwInside' || p.state === 'hwRoof'));
  }
  /** A TF point to the screen, mirrored and pushed to the edge when behind the camera: [x, y, onScreen]. */
  toScreen(pos, m) {
    const cam = G.rig.camera, W = window.innerWidth, H = window.innerHeight;
    _p.copy(pos).project(cam);
    let x = _p.x, y = _p.y;
    const behind = _p.z > 1;
    if (behind) { x = -x; y = -y; const k = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-3); x *= k; y *= k; }
    const inside = !behind && Math.abs(x) < 1 && Math.abs(y) < 1;
    return [clamp((x * 0.5 + 0.5) * W, m, W - m), clamp((-y * 0.5 + 0.5) * H, m, H - m), inside];
  }
  updateGuide(p, on) {
    const marks = on && G.phases && G.phases.guide ? G.phases.guide.marks(p) : null;
    const g = marks && marks.goal, e = this.guideGoal;
    if (g) {
      const [x, y, inside] = this.toScreen(g.pos, 48);
      e.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      setText(e.lastChild, g.label + ' · ' + Math.round(g.dist) + ' M');
      e.classList.toggle('edge', !inside);
      // the label kept on the screen beside the left and right edges
      const W = window.innerWidth;
      e.classList.toggle('l', x < 150); e.classList.toggle('r', x > W - 150);
    }
    show(e, !!g);
    let n = 0;
    if (marks) for (const h of marks.hostiles) {
      _v.set(h.pos.x, (h.floorY ?? h.pos.y) + 2.05, h.pos.z);
      const [x, y] = this.toScreen(_v, 30);
      let f = this.guideFoes[n];
      if (!f) { f = this.guideFoes[n] = el('div', 'gf'); f.innerHTML = '<i></i>'; this.guideRoot.appendChild(f); }
      n++;
      f.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      f.style.display = '';
    }
    for (let i = n; i < this.guideFoes.length; i++) this.guideFoes[i].style.display = 'none';
    show(this.guideRoot, !!g || n > 0);
  }

  // ---------------------------------------------------------------- floor 59's drill, Hawk, frags
  updateDrill(on) {
    const E = this.els, D = G.phases && G.phases.drill;
    const left = on && D && G.phase === 'VAULT' ? D.left : null;
    show(E.drill, left !== null);
    if (left === null) return;
    const rec = G.mission.highwire.drill;
    setText(E.drillT, formatTime(Math.ceil(Math.max(0, left))));
    E.drill.classList.toggle('low', !rec.done && left < 60);
    E.drill.classList.toggle('done', !!rec.done && !!rec.stopped);
  }
  /** The Corsair's height above the roof while it can still get away: red, pulsing, in its last ten metres. */
  updateAltitude(on) {
    const E = this.els, F = G.phases && G.phases.finale;
    const y = on && F ? F.altitude : null;
    show(E.alt, y !== null);
    if (y === null) return;
    const top = HW.finale.FAIL_ALT, k = Math.min(1, y / top);
    const h = (k * 100).toFixed(1) + '%';
    if (E.altFill._h !== h) { E.altFill._h = h; E.altFill.style.height = h; }
    setText(E.altT, Math.round(y) + ' M');
    E.alt.classList.toggle('high', F.state === 'climb' && y > top - 10);
  }
  updateHawk(on) {
    const E = this.els, H = G.phases && G.phases.hawk;
    show(E.hawk, on && !!H);
    if (!on || !H) return;
    const k = H.ready, busy = !!H.pending;
    const off = (RING * (1 - k)).toFixed(1);
    if (E.hawkRing._o !== off) { E.hawkRing._o = off; E.hawkRing.style.strokeDashoffset = off; }
    E.hawk.classList.toggle('ready', k >= 1 && !busy);
    setText(E.hawkS, busy ? 'ON IT' : k >= 1 ? 'READY' : Math.ceil((1 - k) * HW.hawk.COOLDOWN) + ' S');
  }
  updateFrags(on) {
    let n = 0;
    const list = on && G.phases && G.phases.grenades ? G.phases.grenades.live() : [];
    if (list.length) {
      const cam = G.rig.camera, W = window.innerWidth, H = window.innerHeight, m = 40;
      for (const f of list) {
        _p.copy(f.pos).project(cam);
        let x = _p.x, y = _p.y;
        // behind the camera: mirrored, and pushed to the edge
        if (_p.z > 1) { x = -x; y = -y; const k = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-3); x *= k; y *= k; }
        const sx = clamp((x * 0.5 + 0.5) * W, m, W - m), sy = clamp((-y * 0.5 + 0.5) * H, m, H - m);
        let e = this.frags[n];
        if (!e) { e = this.frags[n] = el('div', 'fg'); e.innerHTML = GRENADE_SVG; this.fragRoot.appendChild(e); }
        n++;
        e.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
        e.lastChild.textContent = Math.round(f.pos.distanceTo(cam.position)) + ' M';
        e.style.display = '';
      }
    }
    for (let i = n; i < this.frags.length; i++) this.frags[i].style.display = 'none';
    show(this.fragRoot, n > 0);
  }

  // ---------------------------------------------------------------- the fast-rope and the open
  updateRope(r) {
    const E = this.els;
    show(E.rope, !!r);
    if (!r) return;
    const g = r.speed <= FR.GRADE.clean ? 'clean' : r.speed <= FR.GRADE.hard ? 'hard' : r.speed <= FR.GRADE.heavy ? 'heavy' : 'downed';
    setText(E.rSp, r.speed.toFixed(1));
    if (E.rSp._g !== g) { E.rSp._g = g; E.rSp.style.color = GRADE_COLOUR[g]; }
    setText(E.rHt, r.height.toFixed(1));
    const k = clamp(r.heat / FR.HEAT_LIMIT, 0, 1), w = (k * 100).toFixed(1) + '%';
    if (E.rHeat._w !== w) { E.rHeat._w = w; E.rHeat.style.width = w; }
    E.rH.classList.toggle('hot', !!r.hot);
    E.rH.classList.toggle('smoke', !!r.smoking);
  }
  /**
   * The facade rappel: the height above the target window (the chest at the pane's middle; green within 0.4 m), a
   * charge icon per player (an empty frame, placed with a blinking LED, armed with it solid), the hold bar.
   */
  updateRappel(r) {
    const E = this.els;
    show(E.rap, !!r);
    if (!r) return;
    setText(E.rapL, r.label || 'WINDOW');
    setText(E.rapH, (r.height > 0 ? '+' : '') + r.height.toFixed(1));
    E.rapH.classList.toggle('at', !!r.atWindow);
    setText(E.rapW, r.where || (r.atWindow ? 'AT THE WINDOW' : r.height > 0 ? 'ABOVE THE WINDOW' : 'BELOW THE WINDOW'));
    let html = '';
    for (const c of r.icons) html += `<i class="${c.state}" style="--c:${c.stripe || '#56D8FF'}"></i>`;
    setHTML(E.rapIc, html);
    E.rap.classList.toggle('ready', !!r.ready);
    show(E.rapHold, r.hold !== null && r.hold !== undefined);
    if (r.hold !== null && r.hold !== undefined) {
      setText(E.rapHoldL, r.holdLabel);
      const w = (r.hold * 100).toFixed(1) + '%';
      if (E.rapHoldI._w !== w) { E.rapHoldI._w = w; E.rapHoldI.style.width = w; }
    }
  }
  /** Indoors: Mission 1's hold bar under the crosshair (the breaker, the card, the lift doors). */
  updateHold(hud, h) {
    show(hud.hold, !!h);
    if (!h) return;
    setText(hud.holdL, h.label.toUpperCase());
    const w = (h.k * 100).toFixed(1) + '%';
    if (hud.holdFill._w !== w) { hud.holdFill._w = w; hud.holdFill.style.width = w; }
    hud.hold.classList.toggle('idle', !h.active);
  }
  /** Health in the open (Mission 1's interior panel), the bleed-out panel, and the heartbeat under 40. */
  updateOutside(hud, p, info, on, realDt) {
    if (!on) return;
    const down = (p.state === 'hwDowned' || p.state === 'hwRappel' || p.state === 'hwShaft') && !!info.downed;
    show(hud.ihealth, !down);
    if (!down) {
      hud.ihFill.style.width = clamp(p.health, 0, 100) + '%';
      hud.ihFill.style.background = p.health < CONFIG.player.LOW_HEALTH ? '#FF4A3A' : '#56D8FF';
      setText(hud.ihNum, String(Math.ceil(p.health)));
    }
    show(hud.down, down && !hud.failOn);
    if (down) {
      const sec = Math.ceil(info.downed.left);
      setText(hud.downS, 'BLEEDING OUT  0:' + String(sec).padStart(2, '0') + (G.mode === 'solo' ? '' : '  ·  HOLD ON FOR A MEDIC'));
    }
    if (!down && p.health < CONFIG.player.LOW_HEALTH && p.health > 0) {
      this.heartT = (this.heartT || 0) - realDt;
      if (this.heartT <= 0) { this.heartT = 0.6 + p.health / CONFIG.player.LOW_HEALTH * 0.6; G.audio.sfx('heartbeat', { gain: 0.5 }); }
    }
  }

  /**
   * Third person on the roof: aiming down the sights hands Mission 1's crosshair to the weapon's sight, but there is
   * no sight to look through here, so the crosshair (its ring the spread) stays up.
   */
  updateAim(hud, p, info, on) {
    const cb = info.combat;
    if (!on || !cb || info.downed || cb.ads < 0.6 || (p.cc && p.cc.running)) return;
    show(hud.cross, true);
    const h = G.render.height || window.innerHeight;
    const g = (Math.max(6, cb.spread * h / G.render.camera.fov) * 2).toFixed(1) + 'px';
    if (hud.cross._g !== g) { hud.cross._g = g; hud.crossRing.style.width = g; hud.crossRing.style.height = g; }
    hud.cross.classList.toggle('dim', !!cb.reloading);
  }
  /** Over the BMU gap: after the 1.5 s you see of the fall, black and YOU FELL (Gore additions: Falls). */
  updateFell(p, info) {
    const E = this.els, on = p.state === 'hwFall' && !!info.fell;
    show(E.fell, on);
    if (on) setText(E.fellS, G.mode === 'solo' ? 'Restarting from the ' + ((HW.checkpoints[G.mission.checkpoint] || {}).name || 'ROOF') + ' checkpoint…' : 'Spectating until the next checkpoint');
  }

  // ---------------------------------------------------------------- OVERWATCH
  updateHull(on) {
    const E = this.els;
    show(E.hull, on);
    if (!on) return;
    const k = clamp(G.mission.highwire.wraith1Hull / HW.heli.HULL, 0, 1);
    const w = (k * 100).toFixed(1) + '%';
    if (E.hullI._w !== w) { E.hullI._w = w; E.hullI.style.width = w; }
    E.hull.classList.toggle('low', k <= 0.3);
    const a = G.mission.alert;
    setText(E.hullA, a.toUpperCase());
    if (E.hullA._a !== a) { E.hullA._a = a; E.hullA.className = a; }
  }
  /** The scope: canvas vignette and reticle (redrawn every frame it shows), and its numbers. */
  updateScope(sc) {
    const E = this.els;
    show(E.scope, !!sc);
    if (!sc) return;
    const cv = E.canvas, dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.47;
    const pxDeg = H / S.FOV;                                   // the camera's vertical FOV is the scope's 12 degrees
    // the eyepiece's black ring slides against the reticle with the sway (parallax)
    const ox = clamp(sc.sway.x * pxDeg * 0.5, -R * 0.12, R * 0.12), oy = clamp(-sc.sway.y * pxDeg * 0.5, -R * 0.12, R * 0.12);
    g.fillStyle = '#000';
    g.beginPath(); g.rect(0, 0, W, H); g.arc(cx + ox, cy + oy, R, 0, Math.PI * 2, true); g.fill();
    const rg = g.createRadialGradient(cx + ox, cy + oy, R * 0.72, cx + ox, cy + oy, R);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(0.8, 'rgba(0,0,0,0.45)'); rg.addColorStop(1, 'rgba(0,0,0,0.95)');
    g.fillStyle = rg; g.beginPath(); g.arc(cx + ox, cy + oy, R + 1, 0, Math.PI * 2); g.fill();
    // the mil-dot reticle (fixed on the optical axis, clipped to the eyepiece): heavy black posts from 12 mils out, a
    // thin crosshair with a dot every mil and a longer hash every 5 (the lead for a crossing shot from the orbit is
    // 8 to 11 mils, so the scale runs to 10), dimly lit so it reads against the night: a dark hairline, pale edge
    const mil = MIL * pxDeg, IN = 12;
    g.save();
    g.beginPath(); g.arc(cx + ox, cy + oy, R, 0, Math.PI * 2); g.clip();
    g.strokeStyle = 'rgba(6,8,8,0.95)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx - R - ox, cy); g.lineTo(cx - mil * IN, cy); g.moveTo(cx + mil * IN, cy); g.lineTo(cx + R + Math.abs(ox), cy);
    g.moveTo(cx, cy + mil * IN); g.lineTo(cx, cy + R + Math.abs(oy));
    g.stroke();
    const dr = Math.max(0.9, mil * 0.18);
    const hair = (style, w, grow) => {
      g.strokeStyle = style; g.fillStyle = style; g.lineWidth = w;
      g.beginPath(); g.moveTo(cx - mil * IN, cy); g.lineTo(cx + mil * IN, cy); g.moveTo(cx, cy - R - Math.abs(oy)); g.lineTo(cx, cy + mil * IN);
      for (const i of [5, 10]) {
        const hl = (i === 10 ? 2.2 : 1.6) * mil;
        g.moveTo(cx + i * mil, cy - hl); g.lineTo(cx + i * mil, cy + hl); g.moveTo(cx - i * mil, cy - hl); g.lineTo(cx - i * mil, cy + hl);
        g.moveTo(cx - hl, cy + i * mil); g.lineTo(cx + hl, cy + i * mil);
      }
      g.stroke();
      for (let i = 1; i <= 10; i++) {
        if (i === 5 || i === 10) continue;
        for (const [dx, dy] of [[i, 0], [-i, 0], [0, i]]) { g.beginPath(); g.arc(cx + dx * mil, cy + dy * mil, dr + grow, 0, Math.PI * 2); g.fill(); }
      }
    };
    hair('rgba(190,215,225,0.32)', 2.4, 0.7);
    hair('rgba(10,12,12,0.95)', 1, 0);
    g.restore();
    // the ballistic dot: where a round fired now lands at the range under the reticle
    if (sc.dot) {
      const x = cx + sc.dot.x * W, y = cy + sc.dot.y * H;
      g.fillStyle = 'rgba(255,60,40,0.95)'; g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,60,40,0.5)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, 5.5, 0, Math.PI * 2); g.stroke();
    }
    // a sentry inside the assist cone: four small brackets round the centre (the sight is holding him)
    if (sc.lock) {
      const a = 10, b = 5;
      g.strokeStyle = 'rgba(86,216,255,0.85)'; g.lineWidth = 1.5;
      g.beginPath();
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(cx + sx * a, cy + sy * (a - b)); g.lineTo(cx + sx * a, cy + sy * a); g.lineTo(cx + sx * (a - b), cy + sy * a); }
      g.stroke();
    }
    // hit marker
    if (sc.hit && G.realTime - sc.hit.t < 0.25) {
      g.strokeStyle = sc.hit.kill ? 'rgba(255,70,50,0.95)' : 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
      g.beginPath();
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(cx + sx * 7, cy + sy * 7); g.lineTo(cx + sx * 15, cy + sy * 15); }
      g.stroke();
    }
    // numbers: range top right of the reticle, wind, breath, rounds, the bolt and the reload
    setText(E.range, sc.range ? Math.round(sc.range) + ' m' : '— m');
    const rx = (cx + mil * 4).toFixed(0) + 'px', ry = (cy - mil * 4 - 16).toFixed(0) + 'px';
    if (E.range._x !== rx || E.range._y !== ry) { E.range._x = rx; E.range._y = ry; E.range.style.left = rx; E.range.style.top = ry; }
    const ang = (sc.wind.ang * 180 / Math.PI).toFixed(0);
    if (E.windI._a !== ang) { E.windI._a = ang; E.windI.style.transform = 'rotate(' + ang + 'deg)'; }
    setText(E.windT, sc.wind.speed.toFixed(0) + ' m/s');
    const b = (clamp(sc.breath, 0, 1) * 100).toFixed(0) + '%';
    if (E.breathI._w !== b) { E.breathI._w = b; E.breathI.style.width = b; }
    E.breath.classList.toggle('rec', !!sc.recovering);
    let pips = '';
    for (let i = 0; i < sc.magSize; i++) pips += '<i class="' + (i < sc.mag ? 'on' : '') + '"></i>';
    setHTML(E.rounds, pips + '<span>+' + sc.spares + '</span>');
    setText(E.state, sc.reload ? 'RELOADING' : sc.bolt > 0 ? 'BOLT' : sc.mag === 0 ? (sc.spares ? 'RELOAD — R' : 'EMPTY') : '');
  }
  /** Unscoped at the door: a small dot, the hit marker and the rounds left. */
  updateRifle(sc) {
    const E = this.els;
    show(E.rifle, !!sc);
    if (!sc) return;
    show(E.rHm, !!(sc.hit && G.realTime - sc.hit.t < 0.2));
    E.rHm.classList.toggle('kill', !!(sc.hit && sc.hit.kill));
    setText(E.rN, String(sc.mag));
    setText(E.rS, '/ ' + sc.spares * sc.magSize);
    setText(E.rE, sc.reload ? 'RELOADING' : 'MR-12');
  }
  /**
   * Diamonds over tagged hostiles (sentries, and anyone tagged through the glass); an arc over any sentry whose spot
   * meter is filling; a flash mark over anyone whose muzzle flash gave him away in the power cut.
   */
  updateMarks(on) {
    let n = 0;
    if (on) {
      const cam = G.rig.camera, W = window.innerWidth, H = window.innerHeight, tags = G.mission.tags;
      for (const h of G.hijackers) {
        if (!h.hostile) continue;
        const sentry = h.role === 'sentry', tagged = tags.has(h.id), flash = (h.revealUntil || 0) > G.time && h.alive;
        if (!sentry && !tagged && !flash) continue;
        const meter = sentry && h.brain ? h.brain.meter || 0 : 0, alarm = sentry && h.brain && h.brain.mode === 'alarm';
        if (!tagged && !flash && meter < 0.08 && !alarm) continue;
        h.headAF(_p); _p.y += 0.45;
        _p.project(cam);
        if (_p.z > 1 || Math.abs(_p.x) > 1.05 || Math.abs(_p.y) > 1.05) continue;
        let m = this.marks[n];
        if (!m) { m = this.marks[n] = el('div', 'mk'); m.innerHTML = '<i class="tg"></i><b class="sp"></b><u class="fl"></u>'; this.markRoot.appendChild(m); }
        n++;
        m.style.transform = 'translate(' + ((_p.x * 0.5 + 0.5) * W).toFixed(1) + 'px,' + ((-_p.y * 0.5 + 0.5) * H).toFixed(1) + 'px)';
        m.firstChild.style.display = tagged ? '' : 'none';
        const fl = m.children[2];
        fl.style.display = flash ? '' : 'none';
        if (flash) fl.style.opacity = clamp((h.revealUntil - G.time) / 0.5, 0, 1).toFixed(2);
        const sp = m.children[1], k = alarm ? 1 : clamp(meter, 0, 1);
        sp.style.display = k > 0.05 ? '' : 'none';
        sp.style.setProperty('--k', k.toFixed(2));
        sp.classList.toggle('hot', k > 0.6);
        m.style.display = '';
      }
    }
    for (let i = n; i < this.marks.length; i++) this.marks[i].style.display = 'none';
    show(this.markRoot, n > 0);
  }

  /** Tab: the mission, the clock and score, the ten objectives with the current one lit, and the squad. */
  updateBoard(p, on) {
    const E = this.els;
    const open = on && !!G.input && G.input.held('score');
    show(E.board, open);
    if (!open) { this.boardT = 0; return; }
    if (--this.boardT > 0) return;
    this.boardT = 10;
    const m = G.mission, diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
    const cur = G.phase === 'ROOF' && m.done && m.done.has('roof') ? 'rappel' : PHASE_OBJECTIVE[G.phase];
    const curIdx = OBJECTIVES.findIndex((o) => o.id === cur);
    let html = `<div class="hb-head"><b class="stencil">OPERATION HIGHWIRE</b><span>${diff.name.toUpperCase()} · ${formatTime(G.time - (m.startedAt || G.time))} · ${m.score.toLocaleString('en-GB')} PTS</span></div>`;
    html += '<div class="hb-cols"><div><div class="label">OBJECTIVES</div>';
    OBJECTIVES.forEach((o, i) => {
      const state = i === curIdx ? 'NOW' : curIdx >= 0 && i < curIdx && !o.optional ? 'DONE' : o.optional ? 'OPTIONAL' : '';
      html += `<div class="hb-row zone${state === 'DONE' ? ' done' : ''}"><span>${i === curIdx ? '<b>' + esc(o.text) + '</b>' : esc(o.text)}</span><em>${state}</em></div>`;
    });
    html += '</div><div><div class="label">SQUAD</div>';
    for (const q of G.players.values()) {
      const role = ROLES[q.role] || ROLES.breacher;
      html += `<div class="hb-row"><i style="background:${q.stripe}"></i><b>${esc(q.name)}</b><span>${role.icon} ${role.name}</span><em>${m.outPlayers.has(q.id) ? 'OUT' : Math.ceil(Math.max(0, q.health)) + ' HP'}</em></div>`;
    }
    html += `</div></div><div class="hb-foot"><span>ALERT <b class="${m.alert}">${m.alert.toUpperCase()}</b></span>` +
      `<span>CIVILIAN HITS <b>${m.civilianHits} / ${diff.civiliansFail}</b></span><span>CHECKPOINT <b>${(m.checkpoint || '—').toUpperCase()}</b></span></div>`;
    setHTML(E.board, html);
  }

  dispose() {
    if (this.els) for (const n of Object.values(this.els)) if (n.parentNode && n.classList && n.classList.contains('hx')) n.remove();
    if (this.markRoot) this.markRoot.remove();
    if (this.fragRoot) this.fragRoot.remove();
    if (this.guideRoot) this.guideRoot.remove();
    this.els = null; this.marks = []; this.markRoot = null; this.frags = []; this.fragRoot = null; this.guideRoot = null; this.guideFoes = [];
  }
}
