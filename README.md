# SKYBREACH

A cinematic co-op tactical shooter for the browser, in two operations.

- **Mission 1, Operation Nightjar.** A hijacked airliner, *Aurora 917*, is flying at ten thousand feet over the sea at
  night. Your squad jumps from a transport aircraft, falls into her flight path, fires a grapple into her spine as she
  passes underneath, crawls along the roof against a 300 km/h wind, breaches the crew rest and clears the cabin aisle by
  aisle up to the cockpit, where the hijackers' leader, Voss, has put her into a dive.
- **Mission 2, Operation Highwire.** Six months later, the Kestrel Crew's new leader, Silas Rook, has taken 96 guests
  hostage at a charity gala on the 60th floor of Halcyon Tower, a 270 m glass skyscraper in the storm-lashed city of Port
  Calder. Your squad snipes the rooftop sentries from a helicopter, fast-ropes onto the helipad, rappels down the glass,
  crashes through the Sky Lounge windows in slow motion and clears the top floors before Rook escapes by helicopter.

Solo, or online co-op for up to four players. Made for an iPad with a hardware keyboard, and plays in any desktop browser.

- Static site: plain ES modules, no npm, no bundler, no build step.
- Three.js r160 from the unpkg CDN through an import map. Firebase 10.7.1 (online only) loads from the gstatic CDN, and only
  once a real config has been pasted in.
- Every model, texture, animation, sound and piece of music is made in code, except the optional files below.

## Play

Open the game's address, tap or press Enter on the splash screen, and pick **SOLO**, **HOST** or **JOIN** from the title
menu. **Mission Select** lists both operations from the start, and each keeps its own best score, rating and medals.

### Mission 1: Operation Nightjar

The mission runs in this order:

1. **Briefing.** Captain Mercer briefs the squad in the transport's cargo bay (full or short; skip by holding Space).
2. **Ramp.** At the green light, run off the ramp.
3. **Freefall.** Fly into the airliner's path and fire the grapple at her crown as she passes underneath. You have three
   grapple heads. The head steers itself onto the nearest anchor ahead of it, a strike anywhere on the hull near the
   roof slides up and holds, and the aim bends onto the anchors (wide on Recruit, narrow on Tier One).
4. **Tow.** Ride the line in the slipstream and reel yourself in. With the tow assist on (Recruit and Operator) the
   winch reels in by itself and the line streamlines you when it strains; only Tier One's grip slips under a hard pull.
5. **Roof.** Crawl forward against the wind on vacuum pads to the service hatch and override it.
6. **Cabin.** Rope down into the crew rest, then clear the cabin zone by zone (Aft Economy, Mid Economy, Forward Economy,
   Business, the forward galley). Every round you fire has a passenger behind it.
7. **Cockpit.** Cut the reinforced door with the thermal lance, breach, and take Voss down.
8. **Dive.** Hold the aircraft level until the captain has her back.
9. **Debrief.** A sunrise with fighter escorts, then your rating, medals, stats and unlocks. From here you can
   **WATCH REPLAY**, **PLAY AGAIN** or go **BACK TO LOBBY**.

Checkpoints are the ramp, the roof, the crew rest and Business. In solo, a fall or a death restarts you from the last one.
Online, a downed operator can be revived by a teammate. Anyone killed watches a living teammate and rejoins at the next
checkpoint. If the whole squad is out, the mission fails.

**Difficulty:** Recruit (6 hijackers, assists on), Operator (8), Tier One (10, sharper aim, fake surrenders).

**Weather:**
- **Clear Moon.**
- **Night Storm:** lightning, rain, double turbulence and stronger gusts.
- **Pre-Dawn:** the sky lightens towards sunrise during the mission.

There is also a **daily seed** that gives everyone the same layout that day.

### Mission 2: Operation Highwire

A 20 to 30 minute night mission, always in the storm: heavy rain, 40 km/h wind with gusts, and lightning. It runs in this
order:

1. **Cold open.** The Halcyon charity gala in the Sky Lounge is taken over by Rook's mercenaries (about 75 s; skip by
   holding Space).
2. **Lobby.** Port Calder Air Station: a wet apron at night with Wraith 1 and Wraith 2 spinning up and a lit hangar. Walk
   around in third person. The gear lockers open the Locker, and the mission table opens the setup (difficulty and daily
   seed). Ready up by climbing into a helicopter's open door: Wraith 1 for the squad, Wraith 2 for the Overwatch role. The
   host (or the solo player) then starts the mission from the cabin.
3. **Briefing.** Take-off, a low run between the towers, and Captain Mercer's briefing over a hologram of Halcyon Tower.
   It ends with the side door hauled open and the tower filling the frame (about 110 s; hold Space once to jump to the
   doors, and again to finish).
4. **Overwatch.** Wraith 1 orbits the tower twice. Lean out of the door with a marksman rifle and take the rooftop
   sentries (Recruit 3, Operator 4, Tier One 5) before they see the helicopter.
5. **Fast-rope** onto the helipad, then **secure the roof** against the gusts.
6. **Plant room** (optional). Cut the power on floor 63: the top floors drop to red emergency light and night vision gives
   you the edge.
7. **Rappel** face-first down the glass to the Sky Lounge, set a frame charge on each window, and **breach** together in
   slow motion.
8. **Sky Lounge.** Clear the double-height ballroom and its mezzanine around 96 kneeling hostages, including a Heavy with a
   machine gun.
9. **Executive floor.** Up the stairs past tripwires to floor 62, and take Rook's access card from his office.
10. **Lift shaft.** Pry the doors and rope down 12.6 m to floor 59, then breach.
11. **Vault.** Stop the drill on the data vault before the timer runs out.
12. **Finale.** Rook drags Elena Marsh to his helicopter on the roof. Shoot out its tail rotor (or call Hawk) before it
    climbs past 60 m, then arrest Rook (hold F) or kill him in the wreck.
13. **Extraction and debrief.**

Checkpoints are the roof after the fast-rope, the Sky Lounge mezzanine after the breach, floor 59 after the shaft, and the
top of stair B before the finale. Too many civilian hits (3 on Operator and Tier One, 5 on Recruit), losing Marsh, losing
Wraith 1 to hostile fire, or letting Rook's helicopter escape fails the mission.

**Lobby keys:** W A S D walk, Shift run, I J K L turn the camera, F use a locker, the mission table or an open helicopter
door, F again in the cabin to start the mission, C to climb out, and Tab for the objectives and squad board.

**Overwatch (the door of Wraith 1, MR-12 marksman rifle):**

| Key | Action |
| --- | --- |
| I J K L | Aim (an eighth to a sixth of the speed while scoped, slower still over a sentry) |
| U | Scope (6x; hold, or toggle in Settings) |
| Space | Fire (bolt action: 1.2 s between shots, 5 rounds, 4 spare magazines) |
| Shift | Hold your breath while scoped: sway drops to a fifth for up to 4 s, then the shakes for 2 s |
| R | Reload (3 s) |
| M | Tag the sentry under the reticle for the squad (Hawk calls its side of the roof) |

The sight is stabilised: whatever is under the reticle stays there while Wraith 1 circles, turns and heaves, so you aim
at the roof, not against the helicopter. The scope also gathers light (the roof reads brighter through it).

The rounds are real projectiles, and the wind drifts them a little. How much help the door gives depends on the
difficulty:

| | Recruit | Operator | Tier One |
| --- | --- | --- | --- |
| Sway from the helicopter and your breathing | very little | half | full |
| Round carries Wraith 1's 8.5 m/s (lead about 10 mils at 130 m) | no | no | yes |
| Red dot where a round fired now would land | yes | yes | no |
| Reticle slows over a sentry (blue brackets) | yes | yes | a little |
| Reticle follows a walking sentry and drifts to his chest | yes | partly | no |
| A round within this of his head or chest goes to it | 0.6° | 0.3° | none |
| Sentries' spotting speed | 0.4× | 0.6× | 1× |
| Damage to Wraith 1 per hit | 0.35× | 0.6× | 1× |

A sentry who keeps Wraith 1 in view long enough (about 6 s at 120 m on Tier One, much quicker in a lightning flash), or a
miss landing within 2 m of one, sends the tower to Alarm; a miss within 4 m makes him suspicious. After an Alarm the
sentries fire on Wraith 1: its hull (top centre) losing all 100 points fails the mission and restarts the orbit. The
phase ends when every sentry is down or the second lap is flown.

**Fast-rope (from Wraith 1's side doors to the helipad):**

| Key | Action |
| --- | --- |
| F | Grab the rope at the door once the crew chief has thrown it out |
| W | Slide: eases the brake right off |
| Left Shift | Brake (hold): up to 14 m/s² of grip |
| A / D | Turn round the rope |
| I J K L | Look round (the camera sits 4 m behind and above you) |

Wraith 1 runs in and holds a hover 9 m over the helipad with both doors open; the squad goes down two at a time, one per
rope, and a rider cannot close to within 3 m of the one below. With neither key held you keep a working grip and pick up
speed slowly; W lets you drop almost freely. Braking heats the gloves: past 100 they smoke and only grip half as hard
(the bar on the right turns red above 80), and they cool while you ease off. The speed on the right is coloured by the
landing it would earn: **Clean** at 4 m/s or less (+150), **Hard** up to 6 m/s (10 damage), **Heavy** up to 9 m/s (30
damage and a 1.5 s stagger), and faster than that you are down. In the last 6 m the hint line says when you are too fast
for a Clean landing and not braking. On Recruit the gloves bring you to 3 m/s over the last 3 m by themselves. The rope swings with the helicopter and the rotor wash, and if the roof is not clear, surviving sentries
fire at the riders (at half their usual accuracy). The first touchdown sets the roof checkpoint; once everyone is down the
crew chief lets the ropes fall and Wraith 1 pulls off to its holding orbit.

**On the roof:** Mission 1's fight, played in third person with the camera 3.5 m over your right shoulder. W A S D walk,
Shift run, C crouch, I J K L aim, Space fire, U aim down the sights (the camera closes in over the right shoulder), R
reload, G flashbang, X knife, N night vision, 1 / 2 / 3 weapons, and F for takedowns and zip-ties. Aiming, firing and
reloading turn your body to the crosshair. The rotor wash pushes you outwards and slows you walking into it.

- **Wind at the parapet.** Within 3 m of the edge the storm pushes you downwind (to the east) at up to 0.6 m/s at a
  gust's peak. A whoosh warns of each gust 1 s ahead; crouching cuts the push by 60%.
- **The BMU gap.** The 1.1 m parapet stops you everywhere except the 6 m gap in the middle of the west edge, where the
  BMU cradle docks. Walking through it is a fatal fall: a few seconds of first-person fall, then black. Solo, you restart
  at the roof checkpoint; online, you spectate.
- **The helipad net.** Stepping off the helipad deck drops you into its safety net, and you climb out in 2 s.
- **The sentries.** They spot operators on foot as Mission 1's hijackers do, sooner in their weapon lights, in a
  lightning flash or while you fire. They hear loud shots within 40 m, the suppressed MK7 and P9 within 8 m, and
  flashbangs within 30 m.
- **Securing the roof.** The roof is secure once every sentry is down. A sentry shot at the BMU gap can go over it.

**Rappel (face-first down the south face to the Sky Lounge):**

| Key | Action |
| --- | --- |
| F | At one of the four anchors on the south parapet: clip on. On the glass: hold to stick and arm your frame charge, tap to peek through the glass. With every charge armed: **BREACH** |
| W | Lower (1.5 m/s) |
| S | Climb (0.3 m/s on the powered ascender) |
| A / D | Walk sideways along the glass, up to 1.5 m either side of your anchor (the rope pulls you back) |
| Left Shift | Brake to a stop |
| Space | Push off: 4 m/s straight out from the glass |
| M | While peeking: tag the hostile in the middle of your view |
| I J K L | Look round (the camera hangs 3 m out from the glass) |

Walk up to an anchor on the south parapet and press F: you clip on, go over the parapet head first and walk face-down
the glass (Australian style). Solo, the phase starts as soon as you are on the rope; online, once the whole squad is on
the four ropes. The number on the right is your height above your window, about 11.5 m below the roof; it turns green at
the window. A push-off swings you out on the rope as a free pendulum, about 4 m out at the top of the swing, and back
onto the glass with a thud.

- **The frame charge.** At your window, hold F: the charge sticks to the pane at 40% of the hold (its red LED blinks)
  and arms at 80% (the LED goes solid). It takes 2 s; the Breacher takes 1.2 s. Let go before the charge sticks and you
  start again; let go after and holding F again finishes the arming. The charge icons on the right show each player's
  charge: empty, placed or armed.
- **Peeking.** A quick tap of F puts your eye to the glass in first person. You can look up to 70° either side of
  straight in, and M tags the hostile nearest the middle of your view if you can see them through the glass. Tagged
  hostiles stay marked with a diamond on the rope, through the breach and inside.
- **Under fire.** Anyone who can see you through the glass can shoot at you, at half their usual accuracy while you are
  on the rope. Shot down to nothing, you hang limp on the descender and bleed out as on the roof.
- **The Sync Breach.** When every charge is armed, Mercer says so and F becomes **BREACH** for anyone. Everyone pushes
  off together: 1.8 m out and 0.4 m down at 0.5 s, when the charges blow the panes out, then back in through the
  openings. Time drops to 0.3× from the blast until your boots touch the balcony at 1.6 s (about 3.7 s of real time),
  with the descender letting out 1.5 m more rope on the way. Crossing the glass line lets the rope go, and you land in a
  forward roll as time eases back to full speed over 0.3 s, then stand up in first person.
- **The Sky Lounge reacts.** Every hostile there goes on alert 0.8 s late; any within 6 m of a blown pane is flashed for
  1.5 s. The blast is not an Alarm. The breach scores +500 and sets the balcony checkpoint: restarts put the squad back
  on the balcony behind the blown panes, with the ropes still hanging in them.

**Glass.** Halcyon Tower's glass breaks under rounds, bodies and frame charges:

- **The curtain wall** (every pane on floors 61 to 63, and the south face of floor 60) is laminated. Each round leaves a
  hole with a spider-web crack and carries on through with 80% of its damage and up to 0.5° more spread. Six hits within
  30 cm open a ragged hole you can shoot and see through. A frame charge tears the whole pane out: it sags, then falls as
  8 to 14 large pieces that break up where they land. The other panes on floors 59 and 60 are fixed and stop rounds, as
  do the dark spandrels between the floors.
- **Tempered glass** (the Sky Lounge's balustrades, the bar platforms' rails and the screens behind the bars) bursts into
  60 to 120 small cubes on the first round. A body thrown into it faster than 3 m/s breaks it and leaves blood-smeared
  shards in the frame; slower, the glass holds it.
- **The glass floor** of the bar platforms cracks under fire but never breaks, and stops the round.
- **A blown window lets the storm in.** Rain sprays 3 m into the room, papers and napkins lift off the floor and fly, the
  drapes beside the opening billow and flap, and the wind roars.
- **Blood on glass** sticks to the pane, and on Full three drips run 0.6 m down it over 4 s (Reduced: splats only; Off:
  none). Splats on glass count towards Mission 1's decal cap (300 on Full, 100 on Reduced; glass may take half), and at
  most 600 shards are out at once (the oldest go first). Settled shards stay where they fell.
- Sight lines pass through all glass, cracked or whole: a hostile can see you through a pane.

Down in the open, you have 45 s to bleed out (20 s if you go down again within a minute); solo, F restarts from the
checkpoint.

**Plant room (optional, floor 63).** The stair bulkhead on the roof leads down to the plant room: walk down either
stairwell and the camera goes to first person; walk back up on to the roof and it is third person again. Solo, going
down starts the PLANT phase and coming back up returns to ROOF; online, it is your own sub-state while the squad stays
on the roof. The room is loud and steamy: two banks of chillers, pumps along the north side, green pipe runs and cable
trays under the soffit, two steam vents, and the switchgear along the south-east wall. The flights below the plant room
are chained shut. Walk up to the striped breaker handle in the middle of the switchgear and hold F for 3 s: you take the
handle down, and the breaker trips with a heavy clunk and a spin-down whine.

- **The power cut.** The lights flicker, then floors 59 to 63 drop to dim red emergency lighting over 1.2 s. Ceiling
  panels, LED strips, desk screens and the Sky Lounge's chandeliers go dark, red emergency lamps come on, and the
  storm's light through the windows is dimmed deep inside. Rook's CCTV wall and the security office's monitors run on
  battery and stay on; the vault drill's generator and floodlight keep going, as do the server racks' status LEDs (on
  their own UPS). The plant room falls almost silent. Rook comments on the building PA 2.5 s later. The cut scores
  +300 and completes the optional objective. Night vision (N) is the way to see in the dark.

**Executive floor (floor 62).** Once the whole squad is up on the mezzanine and no hostile is left on floors 60 and 61,
Mercer calls the Sky Lounge secure and the EXEC phase begins (the stealth layer if the power is cut, the combat layer if
not). Up stair A to floor 62: four glass meeting rooms along the north side, open-plan desks east and west, reception,
and Rook's corner office in the south-east. Rook greets the squad on the PA when it reaches the floor.

**The furnishings.** Every room in the tower is fitted out, and no two alike (all procedural, merged per material so a
floor's furniture costs about a dozen draw calls; it dims with the lights in the power cut):

- **Floor 62.** The four meeting rooms: the boardroom (a walnut table for eight, leather chairs, a screen at its head,
  a drinks credenza), the video-conference room (round table, the screen with its camera bar), the huddle room (two
  sofas face to face, a whiteboard, a standing table) and the model room (the tower's model in a glass case, a plan
  chest, an easel with the elevation). Between them a coffee point (counter, coffee machine, island with stools,
  fridge, bins); north of the core a breakout lounge with art on the core wall and the print corner; a task chair and
  clutter on every desk; low credenzas and plants along the windows; the partners' lounge in the south-west (a
  double-sided library wall, a chesterfield and club chairs, a billiard table under green pendants, a drinks cabinet);
  the visitors' lounge behind reception facing a print on the HALCYON wall; and in Rook's office visitors' chairs, a
  credenza, a globe and a floor lamp.
- **Floor 63.** A workshop (bench and pegboard, tool chest, racking, gas cylinder cage, drums on a spill pallet), the
  sectional water tank and the sprinkler pumps, an air handler ducted out through the facade, the house transformer in
  its cage with the UPS strings, and the engineers' corner between the chillers (desk with the BMS on screen, rota
  board, lockers, a brew counter, a tired sofa).
- **Floor 61.** The VIP gallery over the kitchen (balustrades of breakable glass, a table laid for ten with
  candelabras, a champagne counter, two lounge corners), window benches along the wings, planters on the balcony.
- **The kitchen.** Quarry tiles, the cook line (burners, pans and stock pots, ovens, the canopy hood), the prep line
  (boards, sinks, a plate gantry), the pass with its heat lamps and tickets, two-door fridges and stock shelving.
- **Floor 59.** CRAC units, the gas suppression bank, boxed servers, a crash cart, the UPS string and a battery rack,
  spares shelving and an engineers' bench; in the security office lockers, a brew counter and fridge, the guards' rota,
  a table and a coat stand.
- **Both stair wells.** Handrails on every flight, the floor number on each landing, a hose cabinet by each door.

In dev builds (`?dev`) a piece whose footprint lands on a wall, glass or another piece is reported in the console.

- **Rook's access card.** Behind his desk, hold F for 1 s: the top drawer runs out and you take the card (+200).
- **The CCTV wall.** Twelve screens on the office's west wall show the four security cameras on floor 59 (the vault,
  the hall's west and east aisles, and the lift lobby), live at low resolution and 5 frames a second (2 on Low), with
  scanlines, static and a time stamp; the last four have lost their signal. The cameras only render while someone is
  within 18 m of a bank of screens.
- **The lift doors.** With the card taken, the whole squad within 3 m of the express lift's doors (L2, in the lift lobby
  at the core) and someone at the doors, hold F for 2 s to pry them open (0.9 m). Let go early and they close again.
  Opening them starts the SHAFT phase.

**Lift shaft (the express shaft, L2):**

| Key | Action |
| --- | --- |
| F | At the open doors on floor 62: clip on to the beam. On the floor 59 sill: hold to place your door charge. With every charge armed: **BREACH** |
| W | Lower (2 m/s) |
| Left Shift | Brake to a stop |
| I J K L | Look round (first person) |

The stairs below floor 60 are welded shut and rigged, so the only way down is the shaft. Clip on at the open doors and
you swing out under the beam over them, then hang free in the dark shaft: concrete walls, guide rails, four hoist cables,
the counterweight, a caged work lamp at every landing, and the lift car parked far below. With nothing held the
descender eases you to a stop. You turn slowly on the rope after the swing in, and the view turns with you; the spin
dies away at 2 rad/s². The cables and the counterweight are solid: knock into one and it turns you. The draught howls,
the cables creak, and every sound echoes for about 3 s. After 12.6 m the rope's stop knot puts your boots on the floor 59
doors' 0.15 m sill, facing the doors and leaning back out over the shaft on the rope.

- **The door charge.** Hold F: a 0.6 m strip charge sticks down the inside of the doors at 40% of the hold (its LED
  blinks) and arms at 80% (solid). It takes 2 s; the Breacher takes 1.2 s. The icons on the right show each player's
  charge.
- **The Sync Breach.** With the whole squad on the sill and every charge armed, Mercer says so and F is **BREACH** for
  anyone. The VAULT phase begins, you turn your face from the doors, and 0.5 s later the charges blow both leaves out
  of their tracks into the lift lobby. With the whole squad stacked on the sill it is a Sync Breach: 0.3× for 3 s, as in
  Mission 1. Hostiles on floor 59 go on alert 0.8 s late, and any within 6 m of the doors are flashed for 1.5 s. You step
  through into the lobby in first person; once everyone is through, the floor 59 checkpoint is set.
- Shot down to nothing on the rope, you hang limp on the descender and bleed out as on the facade.

**Floor 59.** A cold server hall: six rows of black racks in tempered-glass cages with blinking red and green LEDs and a
low fog, the vault room north of the core with its round door and the drill rig bolted to it, the data core on its
pedestal behind the door, and the security office in the south with six monitors (the four cameras, then stair B and the
roof, which show static for now). Both stair doors are welded shut and rigged.

**The objective marker.** Indoors and on the roof a cyan diamond marks the way on, with its name and distance: the
rappel anchor once the roof is secure, the main breaker in the plant room, Rook's office and then the express lift
doors on floor 62, the drill on floor 59 and Rook after the crash. When the goal is on another floor the diamond sits
on the stairs to take (stair A where it can), with an arrow up or down; out of view it is held to the screen's edge.
When only one or two hostiles are left on your floor (the roof, the Sky Lounge's two levels, 62 or 59) a red marker
hangs over each. Settings → Objective marker turns it all off.

**The fight inside.** The Sky Lounge, the executive floor and floor 59 are fought with Mission 1's rules: the same
detection, cover, bursts, morale, surrender and hostage shields, points (+200 a hostile, +50 headshot, +100 knife or
takedown, +500 zip-tied, −500 a civilian hit) and civilian-hit limit, on each floor's own walkable grid.

- **Kestrel mercenaries** carry the AR-9 (30 rounds at 700 rpm, 18 damage) and a weapon light. Their plates take chest
  and belly rounds at 0.6×, and their helmets stop a P9 headshot from beyond 10 m (sparks, no blood). On Operator and
  Tier One each carries one frag. He throws it at anyone who has held the same spot behind cover for 4 s within 15 m, on his own floor or below
  him (from the mezzanine down into the hall).
  When two mercs fight the same player, the second goes round to the other level after 3 s out of sight, by the
  mezzanine stairs or across the glass bridge. In the Sky Lounge, G4 and G5 grab a kneeling guest as a shield as soon
  as they fight the squad. G10 waits in the kitchen until 20 s after the window breach.
- **The Heavy** (250 health) wears armour that takes torso rounds at 0.4×. His visor stops the first head hit from
  anything but the MR-12; the second kills. He walks in at 0.7 m/s with the K-60 (100 rounds at 900 rpm, 22 damage).
  He fires 3 to 5 s bursts at you, or at where you were last seen to keep your head down, and never takes cover:
  once the fight starts he walks in on it from his post until he has someone in sight. Morale means nothing to him
  until he is below 30%.
- **Frags.** 1.5 s fuse, 6 m radius, 120 damage at the centre falling off linearly. A red grenade icon (with its
  distance, held to the screen's edge when it is out of view) marks every live frag. Guests within 4 m of where one
  lands scramble 3 m away and kneel again.
- **Explosions** (frags, tripwires, charges) on Full: inside 40% of the radius, 2 to 4 limbs come off, with gibs, a
  black scorch mark and a ring of blood spray. Everything caught is thrown outward (500 N·s at the centre). Reduced has
  blood and scorch but no severing; Off has scorch and dust only. A merc killed within 2 m of a blown window has an even
  chance of going out through it.
- **Suppression.** Every K-60 round passing within 2 m of you adds 25 to a meter that drains at 40 a second. Above 50
  the edges of the view blur, the colour drains and your aim sways 1.5× as much.
- **In the power cut** a merc sees 25 m inside his light's 30° cone and only 10 m outside it, detects you at 0.6×, and
  hits you at 0.6× while you wear night vision. His weapon light gives him away, and so does his muzzle flash: anyone
  who fires in the dark is marked with an orange ring for 1.5 s. Up to six weapon lights are real
  lights at once (the nearest casts shadows on High and Ultra). In the plant room the noise halves everyone's hearing.

**What they look like.** The mercenaries wear the soldier model's plate carrier, pouches and black balaclava, with
its helmet repainted in Kestrel's dark greys and an orange armband on the left arm. The Heavy adds rounded front, back
and side plates, a neck guard, shoulder and thigh plates and a smoked face shield. The roof sentries wear a short olive
rain poncho over the shoulders, its corners hanging lower, with the hood up and open round the face; their arms and
rifles stay free. Rook's long charcoal raincoat is cloth: three Verlet panels pinned round his waist (the back and two
open front halves, wider at the hem) that swing with his stride, catch the wind and drag on his legs, over a
low-profile armour vest. At the gala the guests hold champagne flutes, the waiters carry trays of them, and Marsh
raises hers to eye height for the toast. When the shooting starts the glasses go; guests kneel with their fingers
laced on their heads and the waiters with their hands up; a gown's skirt pools round the knees whenever its wearer
kneels or crouches. Behind the stage a pleated midnight velvet drape hangs from a gilt pelmet with the Winter Gala
banner, warm uplighters washing up its folds and white flowers on marble plinths either side, and while the gala is
still a party none of the mission's hostiles are in the room. The animation viewer shows all of this with
`?debug=anim&mission=highwire` (N and B step through the mission's clips on its people).

**The gala's hostages.** 96 guests and waiting staff kneel in rows in front of the stage, hands on heads or raised. The squad's
rounds that hit them are civilian hits, and 100 damage kills one. Shots and hits nearby make them cower. Shout **GET
DOWN** (H) and everyone within 10 m lies flat for 2.5 s, out of the line of fire and below a blast. A guest let go by a
shield walks back to their place. Once the Sky Lounge is
secure, the guests get up a column at a time and walk out through the east service door to the kitchen. Wraith 1's crew
chief comes down from the balcony and waves them through from beside the door.

**Tripwires.** Stair A is rigged: one wire across the flight between floors 61 and 62, one across the floor 62 stair
door. Each is a thin wire 0.3 m above the step. It only glints in a hostile's weapon light, through night vision, or
within 3 m. Hold F for 2 s at a wire to defuse it (+200). Walk through one and it blows (5 m, 150 damage at the centre)
and the tower goes to Alarm.

**The vault drill.** The drill's timer starts at the floor 59 breach (top centre): 6:00, or 3:00 if the Alarm was raised
before it. It turns red under 1:00. The Tech can jam it once from up to 20 m (hold F for 4 s: +1:00). With no hostile
left standing on floor 59, hold F for 3 s at the drill to stop it (+1,500) and secure the data core (+500); the timer
turns green. If it reaches zero, the vault opens and Rook's team takes the core. The drill tech
is unarmed: he puts his hands up as soon as you come within 8 m with a clear line, shout, or hurt him.

**Hawk.** From the window breach on, the comms wheel's "Follow me" (hold Z, press the comma key, release) becomes
"Overwatch, take the shot". 2 s later Hawk kills the hostile tagged last (M) if Wraith 2 has a clear line to him through the tower's outer
glass and no civilian is within 1 m of it. His round leaves its hole in the curtain wall. A ring at the bottom left
fills over his 25 s cooldown.

**The Rook reveal.** Once the drill is stopped (or the vault has opened and floor 59 is clear), a security feed takes
over: green, grainy CCTV with a running timestamp. Stair B's camera shows Rook dragging Elena Marsh up to the roof; the
roof camera shows his black Corsair coming down out of the rain. He stops, looks into the lens, smiles and shoots it.
Static, Mercer on the radio, and a short cut of the squad sprinting up the stairs. You come out of the stair B door on
to the roof in first person: the stair B checkpoint.

**The finale.** The Corsair hovers 3 m over the helipad, turning its open right door towards the nearest of you so
its door gunner can fire his K-60 (he waits until it is steady in the hover). Four hostiles cover Rook from their posts:
behind the north-east HVAC unit, on the west side of the roof, on the pad's north side and at the top of the south pad
stairs. Rook walks Marsh round the penthouse, up the south pad stairs and towards the door. A round into Marsh is a
civilian hit, and her death fails the mission. After 45 s, or once all four are down, the Corsair settles on the deck,
Marsh is pushed aboard and Rook climbs in after her. It lifts off at 3 m/s, accelerating north; the altitude bar on the
right shows how far it has to go. Past 60 m it is gone, and the mission fails. Its hull stops rounds except at the open
door. The tail rotor takes 300 damage while it spins: an MR-12 round does 150, an MK7 34 and a P9 28. Or call Hawk
("Overwatch, take the shot") once it has lifted off: he takes the tail rotor with one round. Kill Rook before he boards
and Marsh is free, but the Corsair still lifts off and still has to be brought down.

**The crash.** With the tail rotor gone, time drops to 0.3x for 3 s and the camera pulls out to a wide shot. The
Corsair spins, Marsh tumbles out of the door and rolls clear across the deck, and it hits the pad's east edge 2.5 s
after the rotor failed. The main rotor shatters into three blade fragments that fly out at 40 m/s and kill anyone in
their way (never towards Marsh). The fireball is a blast, and the wreck burns: 20 damage a second within 4 m. Back in
first person, Rook drags himself out of the wreck with 1 health and crawls away: hold F for 1.5 s within 1.5 m to
arrest him (+2,000, and the Cuffed medal), or shoot him (+500). If the vault had opened, the data core's case lies on
the deck by the wreck: hold F for 3 s to recover it (+250).

**Extraction and debrief.** About 60 s: the rain eases and the moon breaks through; Wraith 1 lands beside the wreck,
paramedics and police come up the pad stairs, the hostages are led out, Marsh nods at the squad from her foil
blanket, and Mercer has a word (the arrest or the kill version). Then the crane shot out to the whole tower and the
title. The debrief is Mission 1's score screen with Mission 2's points, rating and eight medals. At the end, each hostage
alive is worth +20, Marsh unharmed +1,000, Wraith 1's hull above 75 +300, and the time bonus up to +3,000 (full
under 20 minutes, none at 40). Ratings: S at 14,000, A at 11,000, B at 8,000, C at 5,000, then D, after the difficulty
multiplier. Mission 2 keeps its own best score, rating and medals.

### Controls (hardware keyboard)

The left hand stays on WASD and the right hand on I J K L for the camera. No mouse or trackpad is used during play.
Command, Control and Globe are never bound, and P pauses because many iPad keyboards have no Escape key. Every key can be
rebound in **Settings → Controls**, and there is an **Arrows** preset that looks with the arrow keys instead.

| Key | Action |
| --- | --- |
| W A S D | Move · fly (dive, arch, track) · steer the dive recovery |
| I J K L | Look (tap for a small step, hold to turn) |
| Space | Fire · fire the grapple |
| U | Aim down sights · aim the grapple · the marksman scope |
| Shift | Run · streamline · grip on the roof · hold your breath (scoped) |
| C | Crouch |
| Q / E | Lean left / right · left and right hand on the roof |
| R | Reload · reel in |
| F | Action (doors, hatch, revive, zip-tie, the lance) · pay out the line |
| G | Flashbang |
| X | Knife · takedown · cut the line |
| Z | Comms wheel (hold, press a call key, release) |
| 1 / 2 / 3 | Primary · sidearm · gadget (tap: the thermal drone, hold: med-kit) |
| H / Y | Shout GET DOWN (to passengers) · DROP IT (to hijackers) |
| N | Night vision |
| M | Mark a target for the squad |
| Tab | Scoreboard |
| P or Esc | Pause |
| ` | FPS and debug overlay |

**Touch:** when no keyboard is in use, a floating left stick, drag-to-look and on-screen buttons appear for each phase.

**Gamepad:** any standard controller (Xbox, PlayStation, MFi).

| Button | Action |
| --- | --- |
| Left stick / right stick | Move / look |
| RT / LT | Fire / aim |
| A / B / X / Y | Action / crouch / reload / swap weapon |
| LB / RB | Flashbang / gadget |
| L3 / R3 | Run, streamline, grip / knife |
| D-pad | Up: comms (point the right stick at a call) · down: NVG · left and right: lean |
| View / Menu | Score / pause |

In menus, the D-pad or left stick moves, A selects and B goes back.

### Roles (online)

| Role | Kit |
| --- | --- |
| Pointman | Ballistic shield and P9 |
| Breacher | MK7, extra flashbangs and the thermal lance |
| Tech | Thermal drone, plus the override tablet for a faster hatch |
| Medic | Four med-kits and a two-second revive |

Solo, you carry the lance and the drone whatever your role.

### Extras

- **Director Mode.** From the debrief, **WATCH REPLAY** plays the whole mission back from the green light.
  - Scrub the timeline and play at 0.1×, 0.25×, 0.5×, 1× or 2×.
  - Cameras: follow, orbit, free-fly, or a dolly between two points you set with `[` and `]`.
  - Picture: hide the interface, 2.39:1 letterbox, 9:16 framing guide, depth of field (High and Ultra), film grain, and a
    time-of-day override.
  - Keys: Space play · , and . step 5 s · 1–5 speed · C camera · T target · H interface · B letterbox · V 9:16 ·
    F depth of field · G grain · N time of day · R restart · P exit.
- **Photo mode.** Solo pause menu → **PHOTO MODE**. A free camera over the frozen moment, with the same picture options.
- **Locker** (title menu). Pick your role and cosmetics: helmet stripe, grapple line, freefall smoke trail and camo. These
  unlock through medals and ratings, and a Golden Grapple goes to an S rank on Tier One.
- **Settings.** Aim assist, gore (Full, Reduced, Off), quality (Low to Ultra, or Auto), field of view, camera shake
  (which also scales the first-person head bob, so 0% gives a still view), speed streaks, subtitles, colour-blind-friendly markers, look sensitivity and more. Everything is saved on the device.

## Deploy on GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages**. Choose **Deploy from a branch**, pick the branch and the `/ (root)` folder, then save.
3. After a minute the game is live at `https://<user>.github.io/<repo>/`.

The `.nojekyll` file stops GitHub Pages from running Jekyll over the files. Every path in the game is relative, so it works
from a project subfolder.

To run it locally, serve the folder with any static file server (ES modules don't load from `file://`). For example:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

## Firebase setup (online co-op)

Online play uses the free **Spark** plan: Realtime Database plus Anonymous Authentication. Until a real config is pasted
in, the game is solo-only and the online menu explains why.

1. Create a project at <https://console.firebase.google.com/>. You don't need Analytics.
2. **Build → Authentication → Get started → Sign-in method:** enable **Anonymous**.
3. **Build → Realtime Database → Create database:** pick a location and start in **locked mode**.
4. Open the **Rules** tab, replace the rules with the contents of [`database.rules.json`](database.rules.json), and
   publish. The rules allow the following:
   - Only signed-in players can read a room.
   - Each player can write only their own player node.
   - Only the host writes the hijackers and can delete the room.
   - Events are append-only and stamped with the sender's id.
   - Anyone can take over the room's meta when the host has gone (host migration).
5. **Project settings → General → Your apps → Web (`</>`):** register an app (no hosting needed) and copy its
   `firebaseConfig`.
6. Paste the values into [`js/firebase-config.js`](js/firebase-config.js): `apiKey`, `authDomain`, `databaseURL`,
   `projectId` and `appId`. The `databaseURL` must be the `https://…firebaseio.com` (or `…firebasedatabase.app`) address
   shown at the top of the Realtime Database page.
7. **Authentication → Settings → Authorised domains:** add your GitHub Pages domain (`<user>.github.io`).

A Firebase web config isn't a secret: the database rules are what protect the data. Commit it as normal.

Then:
- One player picks **HOST** and shares the five-letter room code.
- The others pick **JOIN** and enter the code.
- In the cargo bay, everyone picks a role at the locker and walks to the READY marker.
- The host chooses difficulty and weather at the mission table and starts the mission.

### What goes over the network

```
rooms/{CODE}/meta             host, createdAt, version, phase, phaseAt, seed, weather, difficulty, alert, timerEnd, hull, breach
            /players/{uid}    name, role, cosmetic, ready, joinedAt, hp, down, s (packed state), t, dv (dive attitude)
            /npcs             { s: packed hijackers, t }            host only, 10 Hz
            /events/{push}    { k, by, d, t }                       processed in push-key order
```

- **Player state** (`s`, 10 Hz) is one comma-separated string:
  `x,y,z,yaw,pitch,sub,anim,animT,hp,flags,ax,ay,az,len,roll,w`.
  - Positions are in the frame for `sub`: the transport while on the ramp, the airliner otherwise.
  - Angles are in degrees. `anim` is a clip index. `ax…len` are the grapple anchor and the line length.
  - `w` is the weapon in hand.
  - `sub`: 0 lobby · 1 ramp · 2 freefall · 3 grapple · 4 tow · 5 roof · 6 cabin · 7 downed · 8 out · 9 pilot seat.
- **Hijackers** (`npcs.s`, from the host) is a list of `id|x|z|yaw|state|anim|animT|hp|morale|flags|watching|meter|shots`
  separated by `;`. A dead hijacker is sent once with `D`.
- **Authority.** The host runs the hijackers and the mission. Everyone else plays their own operator, and their shots and
  actions travel as events. If the host leaves, the oldest remaining player takes over.

## Voices and music

### Voices

Every line is voiced: [`audio/voice/`](audio/voice/) holds a recording of each of the 153 lines in
[`audio/voice/script.csv`](audio/voice/script.csv) (columns `lineId`, `speaker`, `delivery note`, `text`), listed in
`audio/voice/manifest.json`:

```json
{ "lines": ["brief_mercer_01", "brief_mercer_02"], "music": [] }
```

The lines were made with [`tools/voices/generate.py`](tools/voices/generate.py). It uses
[Chatterbox](https://github.com/resemble-ai/chatterbox), an open-source neural voice model with an emotion control,
which runs offline and is free. Each character is played by a real person's voice from the CSTR VCTK Corpus, a set of
recordings released for voice research: a deep Surrey voice for Captain Mercer, an Edinburgh voice for Voss, American
voices for OVERLORD and the squad, and Australian, South African, Canadian and Scottish voices for the hijackers. Those
are fetched by [`tools/voices/references.py`](tools/voices/references.py). The delivery note sets the performance:
shouted and frightened lines get more emotion, calm and cold ones less and slower, quick ones faster. The cockpit's
warning voice is meant to sound synthetic, so it alone uses the Kokoro voice model. Every take is checked by ear with
the Whisper speech-recogniser. A take whose transcript doesn't match the script is performed again, and the closest
match is kept. To regenerate, or to voice a changed line, see the instructions at the top of the script.

Mission 2's lines start with `hw_` and add five speakers: `marsh` (Elena Marsh), `rook` and `rookPA` (Silas Rook, in the
room and over the building's PA), `news` (the news anchor), `hawk` (the Overwatch sniper, on the radio) and `crew` (the
crew chief).

Lines play through Web Audio with the right space: cargo-bay reverb, the tower's PA, or a radio filter for radio voices.
The music dips under them, and they drive the characters' lip-sync. You can replace any file with your own recording
under the same name. A line missing from the manifest falls back to the browser's speech synthesis, and a file that isn't
listed is never requested.

### Music

The score is orchestral, rendered by [`tools/music/score.py`](tools/music/score.py) into
[`audio/music/`](audio/music/). The music is original, written out as notes in the script and played with the GeneralUser
GS SoundFont through FluidSynth, then mixed with a hall reverb and some cinematic sound design: sub hits, braams and
reversed cymbals.

- **Mission 1, "Skybreach":** D minor, 120 bpm, with a horn theme over spiccato strings and taiko.
- **Mission 2, "Highwire":** E minor, 128 bpm, around a synth-bass ostinato and low brass.

Each mission's music comes as four layers that loop in sync: the bed (low strings, basses and choir), the pulse
(ostinato strings and synth bass), the percussion, and the power (brass theme, choir and high strings). The game fades the
layers by situation and intensity. In stealth only the bed plays. As the alert rises the pulse comes in, then the drums,
then the brass, so an alarm brings in the full orchestra.

The briefings' timeline cues move the same layers, and the big moments use recorded hits: the green-light braam, slams,
breach timpani and the riser. There are also a string quartet for the gala (which thins, cuts out and muffles with the
story), the sunrise and the Highwire ending, a slow major-key resolution of each theme.

`audio/music/score.json` describes the loops. Without it, or while a mission's music is still loading, the procedural
synth score plays instead. Each file carries a second of overlap either side of its loop points, so the loops stay
seamless whatever an MP3 decoder does at the file's start.

To change the music, edit the notes in the script and run it:
`python tools/music/score.py --sf2 GeneralUser-GS.sf2` (setup at the top of the script).

## Credits

**Soldier model** ([`assets/soldier/`](assets/soldier/)): "Rigged and Textured Mid-Poly Soldier" by DenisAlbu
(<https://sketchfab.com/3d-models/rigged-and-textured-mid-poly-soldier-29883983eddd4808a4f90aec5ca57f16>), licensed under
[CC BY-SA 4.0](http://creativecommons.org/licenses/by-sa/4.0/). For SKYBREACH it was changed as follows:
- textures packed into atlases and recoloured for the hijackers and Voss;
- the mesh simplified and compressed, with simpler versions for distant soldiers;
- a jaw morph added for lip-sync.

The adapted files are shared under the same licence; see [`assets/soldier/LICENCE.txt`](assets/soldier/LICENCE.txt). If the
model can't load, the game falls back to its procedural characters.

**Voices** ([`audio/voice/`](audio/voice/)): performed by [Chatterbox](https://github.com/resemble-ai/chatterbox)
(MIT, by Resemble AI, whose inaudible watermark the files carry), in voices from the
[CSTR VCTK Corpus](https://doi.org/10.7488/ds/2645) by Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald,
University of Edinburgh (CC BY 4.0); the cockpit warnings by [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
(Apache 2.0) through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) (MIT). Takes were checked with Whisper
(MIT) through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0).

**Music** ([`audio/music/`](audio/music/)): composed for SKYBREACH and rendered with the
[GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) SoundFont by S. Christian Collins, which may be used
"without restriction for your own music creation, private or commercial", played by
[FluidSynth](https://www.fluidsynth.org/) (LGPL; used only to render, and not shipped).

Three.js © the three.js authors (MIT). Firebase © Google (Apache 2.0).

## Testing shortcuts

These URL parameters are for development:
- `?phase=RAMP|FREEFALL|TOW|TRAVERSE|HATCH|CABIN|BUSINESS|COCKPIT|RECOVERY|DEBRIEF` jumps into a solo mission at that point.
- `&difficulty=` and `&seed=` set the difficulty and seed.
- `&spawn=N` adds test hijackers.
- `?dev` exposes test helpers on `G.dev`.
- `?debug=anim|audio|fly` opens the animation viewer, the sound board or a free camera (`?debug=anim&mission=highwire`
  shows Mission 2's people and clips).
- `?mission=highwire&solo` starts Mission 2 at the air station lobby (skipping the cold open), and
  `&phase=COLD_OPEN|LOBBY|BRIEFING|OVERWATCH|FASTROPE|ROOF|PLANT|RAPPEL|SKYLOUNGE|EXEC|SHAFT|VAULT|ROOK_REVEAL|FINALE|CRASH|EXTRACTION|DEBRIEF`
  jumps to that point (PLANT: down the stair A bulkhead in the plant room; RAPPEL: on your rope with the roof taken;
  SKYLOUNGE: on the balcony just after the window breach; EXEC: at the stair A door on floor 62; SHAFT: on the rope
  under the beam with the card taken and the doors pried; VAULT: in the floor 59 lift lobby after the breach;
  ROOK_REVEAL: floor 59 cleared and the drill stopped; FINALE: out of the stair B door; CRASH: the tail rotor just
  destroyed after lift-off; EXTRACTION and DEBRIEF: Rook arrested in the wreck). Add `&core=taken` for the vault opened
  instead, and `&rook=kill` for Rook shot instead of arrested.

## Notes on Mission 2's layout

- **The Sky Lounge kitchen's service doors.** The specification puts them at (±6, −16.8, −8.5) on the kitchen's south wall.
  That wall is only 0.5 m from the north face of the lift core, so doors there would open into the core. They are on the
  kitchen's east and west walls instead, at the same corners (x ±8, z −9.3), opening into the hall.
- **Rooftop sentry S2.** The specification stands S2 at (+16, 0, −16), which is inside the north-east HVAC unit
  (4.0 × 2.5 m, centred at (+15, 0, −15)). S2 stands just east of the unit instead, at (+17.8, 0, −16), between it and
  the lattice mast, still facing south.
- **Drapes.** The specification has curtains flapping at blown-out panes but lists no curtains in the rooms. Floor-length
  drapes hang beside the Sky Lounge's breakable windows (the mezzanine's and the south side of the hall), one at each
  pane's left-hand fin, so there is something for the wind to move.
- **The rappel push-off.** The specification's controls say a push-off swings you out about 2.5 m, but its pendulum
  formula (4 m/s out against ω = √(9.81 / L)) peaks at about 4.2 m on the 11.5 m rope. The game follows the formula.
- **The plant room's stairs.** The specification has the squad go down to the plant room from the roof and back up
  again, and reach floor 62 up stair A from the Sky Lounge. The flights between floors 63 and 62 are chained shut, so
  the plant room cannot be used to walk round the window breach.
- **The chillers.** Each 8 × 8 m chiller area holds two 8 × 3 × 3 m units with a 2 m aisle between them, so the units
  are the size the specification gives and the area is the one it marks out.
- **The vault door.** The specification puts the round door "in its south wall, centred (0, −19.4, −10)" with the drill
  crew standing at z −10.8 to −11.5, which is inside the vault room, north of that wall. The vault room's outer wall at
  z −10 is open in the middle to the hall, and the round door is in the strongroom's south wall inside it, at z −13, so
  the drill rig and its crew stand in front of the door. The data core is at (0, −20.0, −16) behind it, as specified.
- **The finale's cover.** The specification gives F1 to F4 their posts but not how long they take to react to the
  squad coming out of the stair B door; they hold their fire for 1.5 s first, so the door is not an instant death.
- **The extraction's crew** come out of the stairwell on to the roof and up the pad's south stairs, as the pad is the
  only way to the wreck.
- **The counterweight.** At (−0.3, −14, −7.7) the 1.4 m counterweight reaches 0.4 m past the shaft's east wall (x = 0);
  it runs in a pocket in that wall.
- **Status LEDs in the power cut.** The specification turns LED strips dark in the cut. The server racks' status LEDs
  on floor 59 keep blinking: the racks run on their own UPS, like the drill's generator.
