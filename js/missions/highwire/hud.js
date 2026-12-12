// Mission 2's HUD layer, drawn through the mission interface's hud.update hook (js/ui/hud.js calls it each frame in
// place of Mission 1's objective, interior and scoreboard layers). Same style, scaling and anchors as Mission 1:
// the objective top left, the squad's boarding state top right in the lobby, and the ten objectives on Tab.
import { G } from '../../state.js';
import { DIFFICULTY, ROLES } from '../../config.js';
import { el, formatTime } from '../../utils.js';
import { OBJECTIVES } from './config.js';

/** Which objective each phase is working on (PLANT is the optional power cut). */
const PHASE_OBJECTIVE = {
  OVERWATCH: 'sentries', FASTROPE: 'fastrope', ROOF: 'roof', PLANT: 'power', RAPPEL: 'rappel', SKYLOUNGE: 'hostages',
  EXEC: 'card', SHAFT: 'shaft', VAULT: 'vault', ROOK_REVEAL: 'rook', FINALE: 'rook', CRASH: 'rook'
};
const NO_HUD = new Set(['MENU', 'COLD_OPEN', 'BRIEFING', 'ROOK_REVEAL', 'EXTRACTION', 'DEBRIEF']);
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
  }

  /** The objective in play: the lobby's own, or the phase's, with what is left of it. */
  objective(p) {
    if (G.phase === 'LOBBY') {
      return p.state === 'hwSeated'
        ? ['Ready in ' + (p.hwSeat && p.hwSeat.heli === 'wraith2' ? 'Wraith 2' : 'Wraith 1'), G.mode === 'solo' ? 'Start the mission when your kit is right' : 'Waiting for the squad to board']
        : ['Gear up and board Wraith 1', 'Lockers in the hangar · mission setup at the table'];
    }
    const id = PHASE_OBJECTIVE[G.phase];
    const o = OBJECTIVES.find((x) => x.id === id);
    if (!o) return ['', ''];
    return [o.text, G.phase === 'OVERWATCH' ? 'Wraith 1 orbits the tower twice: take the sentries from the left door' : ''];
  }

  update(hud, p, info, st, realDt) {
    if (!this.els) this.build(hud);
    const E = this.els;
    const on = !G.cinematic && !NO_HUD.has(G.phase) && !(G.menus && G.menus.isOpen && G.menus.isOpen());
    const [t, sub] = on ? this.objective(p) : ['', ''];
    show(E.obj, on && !!t);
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
  }

  /** Tab: the mission, the clock and score, the ten objectives with the current one lit, and the squad. */
  updateBoard(p, on) {
    const E = this.els;
    const open = on && !!G.input && G.input.held('score');
    show(E.board, open);
    if (!open) { this.boardT = 0; return; }
    if (--this.boardT > 0) return;
    this.boardT = 10;
    const m = G.mission, diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator, cur = PHASE_OBJECTIVE[G.phase];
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
    if (this.els) for (const n of Object.values(this.els)) if (n.parentNode && n.classList.contains('hx')) n.remove();
    this.els = null;
  }
}
