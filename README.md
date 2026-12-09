# SKYBREACH

A cinematic co-op tactical shooter for the browser. A hijacked airliner, *Aurora 917*, is flying at ten thousand feet over the
sea at night. Your squad jumps from a transport aircraft, falls into her flight path, fires a grapple into her spine as she
passes underneath, crawls along the roof against a 300 km/h wind, breaches the crew rest and clears the cabin aisle by aisle
up to the cockpit, where the hijackers' leader, Voss, has put her into a dive.

Solo, or online co-op for up to four players. Made for an iPad with a hardware keyboard, and plays in any desktop browser.

- Static site: plain ES modules, no npm, no bundler, no build step.
- Three.js r160 from the unpkg CDN through an import map. Firebase 10.7.1 (online only) loads from the gstatic CDN, and only
  once a real config has been pasted in.
- Every model, texture, animation, sound and piece of music is made in code, except the optional files below.

## Play

Open the game's address, tap or press Enter on the splash screen, and pick **SOLO**, **HOST** or **JOIN** from the title
menu.

Each mission runs in this order:

1. **Briefing.** Captain Mercer briefs the squad in the transport's cargo bay (full or short; skip by holding Space).
2. **Ramp.** At the green light, run off the ramp.
3. **Freefall.** Fly into the airliner's path and fire the grapple at her crown as she passes underneath. You have three
   grapple heads.
4. **Tow.** Ride the line in the slipstream and reel yourself in.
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

### Controls (hardware keyboard)

The left hand stays on WASD and the right hand on I J K L for the camera. No mouse or trackpad is used during play.
Command, Control and Globe are never bound, and P pauses because many iPad keyboards have no Escape key. Every key can be
rebound in **Settings → Controls**, and there is an **Arrows** preset that looks with the arrow keys instead.

| Key | Action |
| --- | --- |
| W A S D | Move · fly (dive, arch, track) · steer the dive recovery |
| I J K L | Look (tap for a small step, hold to turn) |
| Space | Fire · fire the grapple |
| U | Aim down sights · aim the grapple |
| Shift | Run · streamline · grip on the roof |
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
- **Settings.** Aim assist, gore (Full, Reduced, Off), quality (Low to Ultra, or Auto), field of view, camera shake,
  speed streaks, subtitles, colour-blind-friendly markers, look sensitivity and more. Everything is saved on the device.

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

## Optional voice pack and music

The game speaks every line with the browser's speech synthesis, with subtitles. You can swap in recorded or AI-generated
voices instead:

1. [`audio/voice/script.csv`](audio/voice/script.csv) lists every voice line. Its columns are `lineId`, `speaker`, a
   `delivery note` for the performance, and the `text`.
2. Generate each line with any text-to-speech tool and save it as `audio/voice/<lineId>.mp3`.
3. List the files you have in `audio/voice/manifest.json`:

   ```json
   { "lines": ["brief_mercer_01", "brief_mercer_02"], "music": ["briefing"] }
   ```

Listed lines play through Web Audio with the right space: cargo-bay reverb, or a radio filter for radio voices. Any line not
listed falls back to speech synthesis, and nothing that isn't listed is ever requested.

Put `"briefing"` in `music` and add `audio/music/briefing.mp3` to replace the procedural briefing score. The shipped
manifest is empty, so the game runs entirely on its generated audio.

## Credits

**Soldier model** ([`assets/soldier/`](assets/soldier/)): "Rigged and Textured Mid-Poly Soldier" by DenisAlbu
(<https://sketchfab.com/3d-models/rigged-and-textured-mid-poly-soldier-29883983eddd4808a4f90aec5ca57f16>), licensed under
[CC BY-SA 4.0](http://creativecommons.org/licenses/by-sa/4.0/). For SKYBREACH it was changed as follows:
- textures packed into atlases and recoloured for the hijackers and Voss;
- the mesh simplified and compressed;
- a jaw morph added for lip-sync.

The adapted files are shared under the same licence; see [`assets/soldier/LICENCE.txt`](assets/soldier/LICENCE.txt). If the
model can't load, the game falls back to its procedural characters.

Three.js © the three.js authors (MIT). Firebase © Google (Apache 2.0).

## Testing shortcuts

These URL parameters are for development:
- `?phase=RAMP|FREEFALL|TOW|TRAVERSE|HATCH|CABIN|BUSINESS|COCKPIT|RECOVERY|DEBRIEF` jumps into a solo mission at that point.
- `&difficulty=` and `&seed=` set the difficulty and seed.
- `&spawn=N` adds test hijackers.
- `?dev` exposes test helpers on `G.dev`.
- `?debug=anim|audio|fly` opens the animation viewer, the sound board or a free camera.
