// Mission 2's voice script: every line of the cutscenes and the in-mission radio and PA calls, in the same
// [speaker, delivery note, text] form as Mission 1's LINES, and the new speakers' speechSynthesis settings and
// subtitle colours. Installed into the shared tables while Highwire is the active mission, removed after.
import { CONFIG } from '../../config.js';
import { LINES } from '../../audio.js';

export const HW_VOICES = {
  marsh: { pitch: 1.1, rate: 1.0, colour: '#7FE0B5', name: 'ELENA MARSH' },
  rook: { pitch: 0.75, rate: 0.88, colour: '#FF9A3D', name: 'ROOK' },
  rookPA: { pitch: 0.75, rate: 0.88, colour: '#FF9A3D', name: 'ROOK (PA)', pa: true },
  news: { pitch: 1.0, rate: 1.1, colour: '#E8E8E8', name: 'NEWS' },
  hawk: { pitch: 0.95, rate: 1.0, colour: '#9BE15D', name: 'HAWK', radio: true },
  crew: { pitch: 1.05, rate: 1.05, colour: '#C8E1FF', name: 'CREW CHIEF' }
};

export const HW_LINES = {
  // Cold open: "The Gala"
  hw_marsh_01: ['marsh', 'Warm, poised, glass raised to the room. A practised toast.', 'To the future, and to keeping it safe.'],
  hw_rook_01: ['rook', 'Into the microphone. Unhurried, courteous, utterly in control.', 'Ladies and gentlemen, please remain seated. Tonight, Halcyon is donating everything.'],
  hw_rook_02: ['rook', 'Turns to Marsh. Quiet, polite, a velvet threat.', 'Your vault, Ms Marsh. Floor fifty-nine. Shall we?'],
  hw_news_01: ['news', 'Broadcast anchor. Brisk, urgent, clear.', 'Breaking news from Port Calder, where armed men have seized the top floors of Halcyon Tower.'],
  // Briefing: "Wraith Inbound"
  hw_brief_01: ['mercer', 'Over the headsets. Low and level, cutting through the rotor noise.', 'Listen up. Ninety-six hostages on the sixtieth floor. Fourteen hostiles, maybe more.'],
  hw_brief_02: ['mercer', 'Flat facts, then the turn: a hint of grim relish on the last sentence.', "Lifts are dead and both stairwells are rigged. Nobody's coming up from below. So we're coming down from above."],
  hw_brief_03: ['mercer', 'Taps the hologram roof. Matter-of-fact.', 'Four sentries on the roof. We take them from the doors before we drop.'],
  hw_brief_04: ['mercer', 'Tracing the route with a finger. Brisk.', 'Fast-rope to the helipad, secure the roof, then over the south edge.'],
  hw_brief_05: ['mercer', 'Hard emphasis on the repeated word.', 'Charges on the glass, and you go through the Sky Lounge windows together. Together.'],
  hw_brief_06: ['mercer', 'A dry half-smile.', "Plant room's on sixty-three. Kill the power and they're blind. You're not."],
  hw_brief_07: ['mercer', 'Serious. The hologram shaft lights up.', "Rook's in the vault on fifty-nine. The only way down is the express shaft."],
  hw_brief_08: ['mercer', 'Each word a full stop.', 'His bird lands at zero-zero-thirty. He does not get on it.'],
  hw_brief_09: ['mercer', 'Slow and serious, looking at each of them.', "Hawk's got your backs. Make every shot count. There are civilians behind every wall."],
  hw_hawk_01: ['hawk', 'Radio. Calm marksman, unhurried, wind noise behind.', "Hawk in position. Wind's gusting thirty. I'll call your shots."],
  hw_mercer_doors: ['mercer', 'Shouted over the rotors as he hauls the door.', 'Doors!'],
  // Rook reveal
  hw_mercer_rev_01: ['mercer', 'Radio. Urgent, clipped, running.', "Viper, Rook's going for the roof with the CEO. Move!"],
  // Extraction: "Clear Skies"
  hw_end_01: ['mercer', 'Quiet pride, rain easing behind him.', 'Ninety-six hostages, and every one of them walking out.'],
  hw_end_02a: ['mercer', 'Satisfied, a nod towards the cuffed man.', "And Rook in cuffs. That's the end of the Kestrel Crew."],
  hw_end_02b: ['mercer', 'Grim, unsentimental.', "Rook made his choice. Kestrel Crew's finished."],
  hw_end_03: ['mercer', 'Warm, tired, final.', "Good work, Viper. Let's go home."],
  // In-mission radio and PA
  hw_hawk_spot_north: ['hawk', 'Radio. Quick and quiet.', 'Sentry, north side.'],
  hw_hawk_spot_south: ['hawk', 'Radio. Quick and quiet.', 'Sentry, south side.'],
  hw_hawk_spot_east: ['hawk', 'Radio. Quick and quiet.', 'Sentry, east side.'],
  hw_hawk_spot_west: ['hawk', 'Radio. Quick and quiet.', 'Sentry, west side.'],
  hw_hawk_good: ['hawk', 'Radio. Approving, understated.', 'Good kill.'],
  hw_mercer_rope: ['mercer', 'Shouted in the cabin, arm swinging out of the door.', 'Ropes out! Go, go!'],
  hw_mercer_charges: ['mercer', 'Radio. Low, steady, ready.', 'Charges set. On your call.'],
  hw_rook_pa_01: ['rookPA', 'Building PA, echoing through the hall. Amused, almost admiring.', 'You came down the glass. Bold. Foolish, but bold.'],
  hw_rook_pa_02: ['rookPA', 'Building PA in the dark. Bored theatrical contempt.', 'Lights out. How very theatrical.'],
  hw_rook_pa_03: ['rookPA', 'Building PA. Dry, a host greeting guests.', "My office. Don't touch the whisky."],
  hw_mercer_secure: ['mercer', 'Radio. Relief, then straight back to business.', 'Sky Lounge secure. Hostages are safe. Keep moving.'],
  hw_hawk_rotor: ['hawk', 'Radio. Breath held, then the trigger word.', 'Taking the tail rotor. Send it.'],
  hw_hawk_hit: ['hawk', 'Radio. Shouting over the wind.', "Rotor's gone! She's going down!"]
};

let saved = null;
/** Put the Highwire lines and speakers into the shared tables. */
export function installLines() {
  if (saved) return;
  const V = CONFIG.audio.VOICES;
  saved = { voices: {}, lines: {} };
  for (const k of Object.keys(HW_VOICES)) { saved.voices[k] = V[k]; V[k] = HW_VOICES[k]; }
  for (const k of Object.keys(HW_LINES)) { saved.lines[k] = LINES[k]; LINES[k] = HW_LINES[k]; }
}
/** Take them out again (Mission 1's tables exactly as they were). */
export function uninstallLines() {
  if (!saved) return;
  const V = CONFIG.audio.VOICES;
  for (const [k, v] of Object.entries(saved.voices)) { if (v === undefined) delete V[k]; else V[k] = v; }
  for (const [k, v] of Object.entries(saved.lines)) { if (v === undefined) delete LINES[k]; else LINES[k] = v; }
  saved = null;
}
