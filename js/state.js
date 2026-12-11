// The single source of truth. Every system reads and writes through G and talks via G.bus.
export const G = {
  time: 0, timeScale: 1, paused: false, realTime: 0,
  phase: 'MENU', phaseTime: 0,
  missionId: 'nightjar', activeMission: null,   // the mission in play (js/missions/index.js)
  mode: 'solo',                 // 'solo' | 'host' | 'client'
  room: null, difficulty: 'operator', weather: 'clear', seed: 0, daily: false,
  rng: { layout: null, passengers: null, events: null, fx: null },
  settings: {}, save: {},
  quality: 'medium', qualityCfg: null,
  world: { scene: null, airliner: null, transport: null, cabin: null, cockpit: null, env: null,
    vmScene: null, fx: null, cine: null, escorts: null },
  render: null, audio: null, input: null, net: null, hud: null, menus: null, gore: null, replay: null,
  players: new Map(), localId: 'local', local: null,
  hijackers: [], passengers: null, crew: [], drones: [],
  mission: {
    alert: 'silent', alarmEndsAt: null, hull: 100, civilianHits: 0, score: 0,
    checkpoint: null, zone: 'crewRest', breach: null, startedAt: 0, endedAt: 0,
    stats: null, medals: [], result: null, reason: '', diveStartedAt: 0, slowmo: null,
    tags: new Map(), outPlayers: new Set(), lanceProgress: 0, doorCut: false, vossDown: false,
    zonesAlarmed: new Set(), zonesCleared: new Set(), overrideProgress: 0, hatchOpen: false,
    anchorLine: null, cockpitBreachAt: 0
  },
  cam: { mode: 'orbit', yaw: 0, pitch: 0, fov: 75, trauma: 0, shakeT: 0, fp: 0 },
  debug: { fps: 0, frameMs: 0, simMs: 0, drawCalls: 0, tris: 0 },
  bus: null
};
