# EduLabs Chemistry Bench (prototype v0.30: web + mobile app)

[![CI/CD](https://github.com/solvanta-edutech/solvedu_lab/actions/workflows/ci-cd.yml/badge.svg?branch=main)](https://github.com/solvanta-edutech/solvedu_lab/actions/workflows/ci-cd.yml)

A browser-based chemistry bench for SHS practicals. Learners pick reagents, pour them into a beaker,
watch the reaction, read the pH meter and thermometer, and test the gas. Built to run on modest
phones and laptops: plain WebGL, no ray tracing; the application bundle is about 300 KB gzipped,
plus the apparatus models.

## Run it

```bash
npm install
npm run dev       # local dev server, open the printed URL
npm test          # chemistry engine tests (vitest)
npm run build     # production build in dist/
```

## Mobile app

The Flutter app version lives in [`app/`](app/README.md): same reagents, reactions and practicals,
fully offline, sessions saved on the phone with a copyable lab report.

```bash
cd app
flutter create --project-name edulabs_app --org com.edulabs --platforms android,ios .   # first time only
flutter run
```

Before `flutter analyze` or `flutter test`, sync the built web lab into the
app's assets — `app/assets/web/` is gitignored, so a fresh clone does not have
it yet and the analyzer warns about the three missing asset directories (CI
runs this step too):

```bash
npm run build          # in the repo root, makes dist/
app/tool/sync_web.sh   # copies what the app needs into app/assets/web/
```

```
edulabs/
├── index.html, src/, tests/   web bench (TypeScript + Three.js)
└── app/                       mobile app (Flutter)
```

## CI/CD

`.github/workflows/ci-cd.yml` runs on every push and pull request:

| Job | What it checks |
| --- | --- |
| Web bench | `tsc --noEmit`, `npm test`, `npm run build` |
| Chemical inventory in sync | Rebuilds the inventory from `chemicals/tools/batch1_data.py` and fails if the committed JSON (or its web and app copies) differs. Run `python3 chemicals/tools/check_in_sync.py` locally for the same check. |
| Flutter app | `flutter analyze`, `flutter test` |

On a push to `main`, once all three pass, an **Android APK** is built (debug-signed, for testing) and attached to the workflow run as a download for 30 days. The Android platform folder is generated in CI, since the repo keeps only `lib/`, `assets/` and `test/`. Every run also attaches the web build (`web-dist`).

Python tool versions for the inventory are pinned in `chemicals/requirements.txt`.

## Architecture

```
┌────────────────────────── Browser (PWA later) ──────────────────────────┐
│  UI panel (ui/panel.ts)        3D bench (scene/lab.ts, Three.js)         │
│        │  select / add / test         ▲ readings every frame            │
│        ▼                              │                                  │
│  App glue (main.ts) ── fixed 50 ms simulation step ──► Science core     │
│        │                                              (engine/*.ts)      │
│        ▼                                                  ▲              │
│  Recorder (engine/recorder.ts)                            │ JSON data    │
│  timestamped event log = test-mode evidence     data/items.json          │
│                                                 data/reactions.json      │
└──────────────────────────────────────────────────────────────────────────┘
         later: Go API (same stack as Solvanta) for logins, classes, results
```

**Rule of the codebase:** the science lives in data, not code.

- `src/data/items.json`: every reagent and how many moles one pour or portion adds.
- `src/data/reactions.json`: reactions with stoichiometry, enthalpy, rate and observations;
  spectator ions; known "no reaction" pairs; indicator colour ranges.
- `src/engine/chemistry.ts`: one generic engine applies every rule. Instant reactions (neutralisation,
  precipitation) go to completion; surface reactions (acid + metal, acid + carbonate, displacement)
  are rate-limited by concentration. Heat released changes the temperature (q = m c ΔT).
  Unknown combinations produce a "no modelled data" warning instead of an invented result.
- `src/scene/lab.ts`: draws the engine's readings (liquid level and colour, bubbles from gas rate,
  precipitate particles, shrinking ribbon and chips). It contains no chemistry.
- `src/input/gestures.ts`: decides who owns a press on the 3D lab (the camera, an object, a part that
  is worked in place, or the walker's head) and turns it into intentions. It knows nothing about
  apparatus or chemistry. See `docs/STAGE_B1_INPUT.md`.
- `src/input/keys.ts`: one table from keys to intentions.
- `src/engine/recorder.ts`: logs every select, pour, test and reset with a timestamp. Exportable
  as JSON today; it becomes the evidence for teacher-set timed tests.
- `src/ui/inventory.ts`: the searchable chemicals/equipment drawer. Rows come from the existing
  `items.json`, `chemicals_inventory.json` and `apparatus.json`, filtered by category and stock state.
- `src/ui/contextbar.ts`: the selected-object strip, showing only the actions that apply to that
  bottle, vessel or apparatus.
- `src/lab-shell.css`: the compact lab bar, inventory, context strip, readout and responsive shell
  layered over the original immersive styles.

### Typed events and explanations (Stage 6)

Every observation the engine raises is a typed event: `{ t, text, kind, type, ruleId, params }`.
`type` is a closed set (`reaction`, `no_reaction`, `predicted`, `not_simulated`, `splash`,
`pressure`, `settling`, …), and `ruleId` names exactly what produced it — a reaction id from
`reactions.json`, a rule id from `rules.json`, an apparatus key from `instruments.json`, or an
engine law (`law.boiling`, `law.settling`, …). `explain(event)` turns that pair into a plain-English,
SHS-level "why", quoting the same data the engine used; it never invents a new claim. The UI shows
it behind a “why?” disclosure (web) or by tapping the observation (Flutter).

`EventLog` records the stream tick by tick (one fixed 50 ms tick), so a practical can be replayed
exactly as it ran; both session exports carry it (`eventLog`, additive — older saved sessions still
load). The event stream is the interface for the scene and the Flutter app: consumers read
`{ type, ruleId, text }` and call `explain()`; they never re-derive chemistry from English.

Print a timeline and the reading curves from any scenario fixture, with no extra dependencies:

```bash
npm run timeline -- fixtures/scenarios/events.json
npm run timeline -- fixtures/scenarios/events.json hot-shock every=0.5
node scripts/timeline-cli.mjs fixtures/scenarios/consequences.json --json --every 1
```

`fixtures/scenarios/events.json` is run by **both** `tests/events.test.ts` (Vitest) and
`app/test/events_test.dart` (Flutter), asserting the exact ordered `{type, ruleId, why}` stream,
so the two engines cannot drift.


Adding a reaction = add a JSON entry + a test. Every entry has `verifiedBy`, which stays "pending"
until a chemistry teacher signs it off.

## New in v0.2

- **Lab room** (`scene/room.ts`): glass partition onto a neighbouring lab, timber cabinets, fume cupboard,
  plants, and a clickable safety station (eyewash, fire blanket, extinguisher, first aid, exit sign).
  Tapping any of them explains what it is for.
- **Safety first** (`features/safety.ts`): goggles, lab coat and gloves toggles; handling a hazardous
  reagent without goggles counts as a logged "safety slip".
- **Guided practicals** (`features/practicals.ts`): five step-by-step practicals (hydrogen test, CO2 test,
  neutralisation, precipitate, displacement). Steps are ticked from the event log and live readings,
  the same mechanism test mode will use.
- **Lab notebook**: write-up area kept with the learner's lab; one tap adds the latest observation.
- **Green chemistry**: tally of chemicals used and waste, plus disposal reminders.
- **Undo** (button or Ctrl+Z) and **Dispose & new beaker**.
- Session export now includes notebook, PPE, safety slips, green tally and practical status.

## What works since v0.1

- 8 reagents: HCl, NaOH, CuSO4, water, Mg ribbon, marble chips, phenolphthalein, universal indicator
- 5 reactions: neutralisation, acid + metal, acid + carbonate, Cu(OH)2 precipitation, Mg/Cu displacement
- pH meter, thermometer, colour, gas tests (burning splint, limewater), overflow protection
- Works with touch, mouse or keyboard; the side panel works even without the 3D view

## Next steps

1. More guided WASSCE practicals (thermochemistry, qualitative analysis, rates)
2. Test mode: teacher sets a task and timer; randomised unknowns; marking against the WAEC scheme
3. Offline install (service worker + PWA manifest)
4. Teacher verification workflow for every reaction entry
5. Solvanta login and class integration

## Unreleased: one hand on the lab (Stage B1)

All mouse, touch, pen and trackpad presses on the 3D lab now go through one gesture controller. The design, the input map and the list of replaced handlers are in `docs/STAGE_B1_INPUT.md`.

- **Whatever is under the first press owns the whole gesture.** The camera cannot turn while something is in the hand, and turning the camera cannot pick anything up.
- **A second finger cannot move, drop or replace what the first one holds**, or press a button meanwhile. Only a camera gesture takes a second finger in (a pinch).
- **Losing the input is not letting go.** If a touch is cancelled, the window loses focus or a mouse release is missed, the object goes safely back: no pour, no broken glass, and an open burette tap closes.
- **Keys wait while the hand is busy**, so Enter, Ctrl+Z or Q cannot change the bench under a held glass.
- **Fixed on the way:** Enter in a text box (a burette reading, the stock search) no longer also pours the selected reagent, and Ctrl+Z in a one-line text box undoes the typing rather than the experiment.
- **Tests:** `tests/gestures.test.ts` (rules and browser events), and `tests/browser/` for real mouse and multi-touch input.

## v0.31: storage and Tidy Bench at the island workstations (lab redesign, Stage 4B)

A layer over the Stage 4A placement system. Picking up, carrying, setting down, positioning, ownership and keeping objects apart are unchanged; the chemistry engine is untouched.

- **Storage furniture**: each island's service spine now carries a working two-tier glass reagent shelf with guard rails, one half for each side's workstation. Each bench also has a glassware tray, a grey reagent tray beside the sink, teal corner marks round a clear experiment zone, and an acrylic two-tier test-tube rack. The learner's hand kit sits in a caddy with a stand for the measuring cylinders. The wall bench is the shared area and keeps its original layout and six-bottle tray.
- **A shelf sized by real bottles** (`src/scene/storage.ts`): a bottle from the stockroom stands on the first shelf place that fits its measured width and height, with a gap each side and room to lift it out. A bottle too tall for both tiers is never squeezed in. When the shelf is full, bottles go to the worktop reagent tray. When that is full too, the bottle stays in the stockroom and the learner is told why. Equipment from the store is refused the same way when the bench has no room for it. Bottles on the shelf can still be selected, poured, returned and carried to another bench as before.
- **Tidy Bench** (button next to the workstation chip): puts the active bench in order. Bottles go onto the shelf, tallest on the upper tier. The beaker goes to the glassware tray, the rack to the back strip, and the heaters, bath and titration stand to their home spots or the nearest free place, so the experiment zone is left clear. Identities, contents, ownership and set-ups are kept. Anything in use is left alone: a beaker that is hot or on a heater, a lit burner or a hot plate that is on are never moved. Glassware that only holds chemicals is moved only if the learner confirms. The whole plan is checked against the Stage 4A placement rules before anything moves; if any part fails, nothing moves. Running it twice changes nothing the second time.
- **Capacity**: the chip shows how many more typical bottles the shelf can take and warns when storage is full or the work area is crowded.
- **Tests**: `tests/storage.test.ts` covers shelf sizing on every side and orientation, packing and overflow, the access rule, Tidy invariants (no overlaps, nothing lost, in-use and locked items never moved, stable on a second run) and capacity.

## v0.30: every bench is a workstation (lab redesign, Stage 4A)

One learner, many benches: the learner chooses where to work. This is not multiplayer.

- **Workstations** (`src/scene/workstations.ts`): the wall bench and both sides of each island, 9 in all (`bench-wall-01`, `bench-island-1a` … `bench-island-4b`, shown as "Wall bench", "Bench 1A" …). Each has a local frame (origin and yaw in the bench scene's root frame), its usable surface, the sink it drains into (an exclusion zone), an interaction area in front of it, a standing spot, and home spots for each kind of equipment. The module is plain data and maths, so the Stage 4B placement engine can use it directly.
- **Ownership**: a `WorkstationManager` records which bench each piece of equipment stands on (beaker, titration stand, hot plate, burner and tripod, water bath, test-tube rack, balance, volumetric flask, reagent bottles from the stockroom), or that the learner is carrying it, or that it is put away. An object is on one bench at a time; placing checks the surface, the sink and the other equipment there, and a refused placement leaves the object where it was. Objects are never copied, reparented or reset: the chemistry engine is untouched.
- **Choosing a bench**: walk up to a bench and face it (it becomes active after a moment), or aim at it and press E / tap ("Use bench"), or set something down on it. Benches across an aisle are told apart by which way you face. Nothing switches while you are carrying something. The active bench is shown by a chip ("Active workstation: Bench 2A") and a thin teal line along the front of its worktop; the Bench button and the bench views use it.
- **Working at any bench**: equipment collected from the store, and bottles carried from the stockroom, are set out on the active bench. The bench view, the camera presets, dragging and pouring, setting a vessel down, sliding a heater, and emptying into the sink all work on whichever bench is active, including the far side of an island (its frame is turned round). The learner's hand kit (tool tile, spatula, forceps, marker, splints, pipettes and cylinders) goes with the learner to the bench they are working at.
- **Moving equipment between benches**: while walking, aim at a piece of equipment and press E to pick it up; a ring shows where it will go; aim at a bench top and press E to set it down (F puts it back). A vessel and a heater must be on the same bench to heat; the hot plate, burner and bath cannot be moved while hot, lit or in use.
- **State** is kept for the session: each bench keeps its arrangement when the learner leaves and returns. The wall bench keeps its original layout exactly.

### Stage 4A correction: ownership, hand kit, orientation, side-bench models

- **Three kinds of equipment** (`EquipmentCategory` in `workstations.ts`):
  - *shared*: the bench-shelf reagents, the chemical-waste container, the balance and the volumetric-flask set-up. They stay on the wall bench (recorded there as fixtures), are never set out on an island and cannot be carried. At an island, bring reagents from the stockroom.
  - *learner*: the hand kit (tool tile, spatula, forceps, marker, splints, pipettes, measuring cylinders). It belongs to the learner, never to a bench: one set, laid out wherever the learner works (`kitLaidOutAt`), and using a tool at a bench does not make it that bench's.
  - *workstation*: beaker, titration stand (burette, clamp, flask, tile), heaters, rack and stockroom bottles. They stay at the bench where they were set out or assembled until the learner carries them elsewhere.
- **Orientation**: equipment faces the learner's working position. `facingYaw(ws)` is worked out from each bench's world frame (its origin and the front of its worktop), so near and far sides of every island are handled the same way. Assembled apparatus turns as one: the titration stand with its burette, clamp, tile and flask; the rack with its tubes; the burner with its tripod. Bottles turn so their labels face the learner. Pouring stays correct when turned: bottles tilt about the bench axis (Euler order ZYX), a held flask or tube tilts with its stand's or rack's turn cancelled, and the rig and rack offsets (flask, tubes, delivery, water bath) are rotated between frames.
- **Side bench**: only apparatus with no working counterpart at the bench waits there (thermometer, wash bottle, funnels, colorimeter, centrifuge, stopwatch, filtration, separating funnel, distillation set, basin). Equipment set out at a bench (glassware, heaters, rack, burner, meters, balance, volumetric flask, pipettes, cylinders) is no longer also shown on the side bench. The inventory says where each item is ("On Bench 2B", "With you (hand kit)", "Wall bench (shared)").
- **Apparatus models** (`apparatus-models.ts`) rebuilt to match the redesigned lab: PTFE stopcocks and printed graduations on the glassware, cast retort stands with boss clamps, an open stainless water bath with its lid stood up and a control panel, hot plate stirrer with a sloped control panel, top-pan balance with a display and keys, benchtop pH and conductivity meters with electrode stands, colorimeter with a cuvette lid, centrifuge with a viewing lid, a separating funnel held in a ring on its stand, a distillation set with a Liebig condenser on a clamp, a polypropylene tube rack, a wash bottle with a delivery tube, a porcelain basin. Sizes, origins, displays and the heights the bench relies on are unchanged. `tools/models.html` (with `npx vite`) shows them all side by side.

## v0.29: main-lab furniture (lab redesign, Stage 3)

Stage 3 replaces the main lab's timber furniture with laboratory casework. It is all in `src/scene/furniture.ts`; footprints come from `layout.ts` and are unchanged, so collisions, tap targets, the bench scene and every interaction work as before.

- **Islands.** Double-sided white base cabinets (drawer stacks, doors with a drawer over, a sink cabinet) with steel bar handles and recessed graphite plinths; two open knee spaces a side; a 32 mm charcoal epoxy worktop with a recessed epoxy sink, marine lip and drain; a gooseneck tap with wrist-blade levers; a slim service spine carrying sockets, gas (yellow), vacuum (grey) and air (blue) outlets at each working position, all labelled; a teal BENCH n plate on the aisle end. Above the clad spine sits a light aluminium frame (end uprights, a mid post, a top beam with task lights on both sides) carrying one white reagent shelf with steel lips and guard rails, and a service drop (two conduits, the gas one banded yellow) rises from a junction box on the beam to the media ceiling's air beam.
- **Stools.** Adjustable lab stools: contoured vinyl seat on a seat pan with the height lever, chrome gas lift in a telescopic cover, foot ring on a clamp collar with a locking knob, tapered polished-aluminium five-star base on glides; two each side of every island (instanced).
- **Perimeter.** Base cabinets, worktops and upstands along the back-right wall joining the side bench and the fume cupboards, with an aluminium socket rail and a wall cabinet with an under-light in the corner; a wash-up counter with sink on the left wall (`PERIMETER` in `layout.ts`, added to the colliders); white base units under your bench with a navy end panel.
- **Fume cupboards.** Vented storage under (flammables, corrosives); front pilasters with sash guide channels and thin side walls with glass viewing windows; a liner with slotted baffles washed by a sealed roof luminaire; a part-raised framed glass sash with reflections, a full-width pull handle with grip and a MAX SASH marker; airfoil sill; labelled gas/vacuum/air/water outlets and a socket on the pilasters; name plate and a controller (face-velocity readout, SAFE/LOW/ALARM lights, LIGHT/FAN/MUTE buttons). The tap target is unchanged (`userData.info = "fume"`).
- **Write-up desks.** Light laminate tops on graphite sled frames with modesty panels.
- **Performance.** Everything static is merged per material (about 30 meshes, one transparent); one texture atlas holds every label. Draw calls walking the main lab fell from 618 to 549.

## v0.28: the building (lab redesign, Stage 2)

Stage 2 of the laboratory redesign rebuilds the building shell: walls, glass, doors, windows, floors, ceilings and light fittings. It does not touch the benches, storage, apparatus, chemistry or interaction (later stages). It is all in `src/scene/architecture.ts`, driven by data in `layout.ts`.

- **Walls** have real thickness. Outside walls are built outward from their plan lines, so every room keeps its exact size and collision boundaries. They have:
  - painted panels with joints every 1.2 m;
  - coved grey skirting, broken at doorways;
  - rain-screen cladding outside;
  - a navy feature wall around the new main entrance;
  - grey chemical-resistant panels in the stockroom.
- **Glass partition** between the main lab and the instrument room: floor to 3.0 m, with aluminium mullions on a 1.8 m grid, a transom at 2.4 m, a white bulkhead above, frosted teal safety bands at about 1.0 m and 1.5 m, and a pair of glass sliding doors parked open. The room name is in teal letters on the bulkhead.
- **Doors** have navy frames, door signs, aluminium thresholds with a teal inlay, vision panels, kick plates and handles. The stockroom has steel fire doors and the store timber doors; both pairs are held open and swing into the main lab, the escape direction from a chemical store. They have their own colliders and do not narrow the doorways. The new main entrance and fire exit, on the left wall, is closed and solid, with push bars, a card reader and the EXIT sign.
- **Windows** are real openings with aluminium frames, mullions and transoms, inside window boards and outside sills:
  - the main lab has a 2.8 m east window and a clerestory band along the back wall;
  - the store has a clerestory window, plus a vision panel onto the lab;
  - the instrument room has high windows with blinds part-lowered;
  - the stockroom has none, since chemicals are kept out of sunlight.
  Outside there is paving, a path from the entrance, grass, trees, neighbouring campus buildings and a sky. Haze from 34 m hides the horizon.
- **Floors** are seamless epoxy, one per room, with fine flecks, a darker 0.3 m perimeter band and restrained reflections. The stockroom floor is darker and anti-slip.
- **Ceilings** are different in each room:
  - **Main lab:** open to the roof slab at 3.6 m, with down-stand beams, two supply ducts, ladder cable trays, and a media-ceiling frame over each island (aluminium grid, LED panels and a white air beam with swirl diffusers). Linear pendants run along the back wall and the centre aisle. Extract ducts rise from the fume cupboards, there are return grilles and sprinkler heads, and a slatted timber raft with downlights hangs over the write-up desks.
  - **Stockroom and store:** lay-in ceilings at 3.0 m with LED troffers, extract grilles or diffusers, and access panels.
  - **Instrument room:** a lay-in ceiling at 3.2 m with 600 mm LED panels and swirl diffusers.
- **Light fittings** are glowing geometry, not real-time lights. The existing four lights remain; their bounce from below is now cool grey instead of warm brown.
- **The bench** no longer builds its own walls, low ceiling, lamps and windows. It stands against the building's real back wall, whose inside face is at z = −5.975 m, flush with the splashback. Everything on the bench and its wall (shelf, posters, periodic table, air conditioner, gauge) is unchanged.
- **Fixed design flaws:**
  - The EXIT sign hung over the instrument-room doorway; it now hangs over a real exit.
  - A timber "door to the corridor" stood in the wall shared with the instrument room; it is removed.
  - The bench's own back wall stood in front of the building's wall; the bench now uses the building's wall.
- **Moved:** the whiteboard, from beside the new east window to the wall shared with the store; the periodic-table poster, 0.85 m along the entrance wall.
- **Performance:** the building is 43 merged meshes (3 transparent), in place of about 100 separate ones. No new npm dependencies; geometry merging and `RoomEnvironment` ship with three.js.
- **Tests:** `tests/architecture.test.ts` (8) covers walls and glass blocking movement, the closed entrance, windows that never open a gap, window heights under each room's ceiling, door leaves that leave every doorway clear and stand clear of furniture and spots, nothing inside the back wall, and routes to and from every room.

## v0.27: moving apparatus, and room conditions

Stage 7, the last of the features taken from the reference recording.

- **Carry glassware to where you want it.** Pick up the beaker and let go of it:
  - over the hot plate, the tripod or the water bath, it stands there to be heated;
  - over a clear patch of bench, it stays there, and that becomes its place on the bench.
  The prompt says where it will go ("Set down") or, when something is in the way or it is too near the edge, "No room" (it then goes back). The conical flask can be carried to the hot plate or the bath and back to its clamp. An empty beaker or flask can be carried now, unless the glass itself is too hot to hold. Pressing on a heater with a vessel standing on it picks up the vessel.
- **Slide the heaters along the bench.** Drag the hot plate, the Bunsen burner (its tripod goes with it) or the water bath to a clear spot. Each is refused, with the reason, while it is in use: a hot plate that is switched on or has a vessel on it, a lit burner or one with the beaker on its tripod, or a bath with a vessel in it. The hot plate now stays where you put it, and the beaker is carried to it rather than the plate sliding under the beaker. Moves are recorded (`move-apparatus`).
- **Room conditions** (`src/engine/room.ts`). The engine used to assume 25 °C and one atmosphere. It now reads the room's air temperature and pressure:
  - liquids from bottles arrive at room temperature, and hot or cold liquids (and glass) drift back to it;
  - water boils where its vapour pressure equals the air pressure (Clausius–Clapeyron, ΔHvap 40.66 kJ/mol): about 99.1 °C in Kumasi and 92 °C in Addis Ababa;
  - the air above a liquid, and the air sealed in by a stopper, start at the room's pressure;
  - reaction rates follow the liquid's temperature as before (Arrhenius), so a warm room speeds reactions up a little.
  The defaults are exactly the old constants, so the shared fixtures and the Flutter app's Dart engine give the same results.
- **In the lab.**
  - **Where is your lab?** (Help and settings): standard conditions (the default), Accra, Kumasi, the Aburi hills, Nairobi or Addis Ababa. This sets the air pressure from the height above sea level and the outside temperature the room drifts towards.
  - **Air conditioner** high on the back wall: tap it to step off → 26 → 22 → 18 °C. Its display and louvre show the setting.
  - **Room thermometer and barometer** beside the periodic table shows the room's temperature, the air pressure and the boiling point of water. Tap it for an explanation.
  - The heating status now says "boiling at 92.0 °C" (or wherever water boils), and so does the boiling explanation.
- **Fixed: the camera turning on its own after a drag.** A drag (bottle, vessel, splint, marker, burette or heater) used to stop its pointer-up from reaching the camera controls. The controls then acted as if the button were still held, so moving the mouse afterwards turned the view and the next press read as a pinch. A carried vessel also climbed higher with every move, because its carry height was measured from where it already was. Both are fixed.
- Tests: `tests/stage7-room.test.ts` (7) covers the defaults, boiling points by height, boiling in a high lab, cooling to the room, a warmer room speeding the peroxide reaction, sealed and headspace pressure, and clamping.

## v0.26: sodium in water, and oxygen from hydrogen peroxide

Stage 6 of the features taken from the reference recording.

- **Three new chemicals** in the inventory (Batch 10, `chemicals/tools/batch10_data.py`, CHEM-0040 to 0042). Each has cited safety data, a label and a 3D container, built by the usual pipeline and stocked in the stockroom.
  - **Sodium**, lumps under paraffin oil in a glass jar. Water-react. 1, Skin Corr. 1B: H260, H314, EUH014 (harmonised; Sigma-Aldrich, Merck and Loba agree). It is kept in the stockroom cabinet now called "Flammables and reactive metals". The model builder gained a `lumps_oil` content shape for it.
  - **Hydrogen peroxide 6 % ("20 volume")**, in an opaque HDPE bottle with a vented cap. Eye Irrit. 2, H319, from the EU harmonised specific concentration limit for 5–8 %. Two US sheets rate it Eye Dam. 1; the basis records the disagreement and the label follows the EU classification, as for the other batches.
  - **Manganese(IV) oxide**, black powder in an HDPE jar. Acute Tox. 4 (oral and inhalation) and STOT RE 2: H302, H332, H373.
- **Two new reactions** (`reactions.json`):
  - **2Na + 2H₂O → 2NaOH + H₂.** A rice-grain piece (0.05 g) reacts away in about 20 s. It leaves about 0.044 M sodium hydroxide in 50 cm³ (pH ≈ 12.6), warms the water by about 2 °C, and gives off hydrogen.
  - **2H₂O₂ → 2H₂O + O₂, catalysed by MnO₂.** The engine's existing catalyst term makes the rate proportional to the amount of oxide, and the oxide is never used up. On its own the peroxide keeps for months. With a spatula of MnO₂, 10 cm³ gives up its oxygen with a half-life of about half a minute, warming by tens of degrees and speeding up as it warms (Ea 58 kJ/mol). The tube fills with oxygen, and a **glowing splint relights** in it.
- **Sodium on the bench.** The piece floats, melted into a shiny ball, and skates about in short darts, bouncing off the beaker wall, with fizz all round it. With an indicator in the water it leaves trails in the indicator's alkaline colour (pink with phenolphthalein) that spread and fade into the liquid, and it shrinks as it reacts. It is carried by forceps (Stage 2).
- **Sodium goes where it is put (Stage 1).** A narrow neck, less than 50 cm³ of water, or water poured onto dry sodium is a warning and a safety slip, and the reaction follows. The 50 cm³ has no source yet. In a liquid that holds no water it stays sodium, and the lab says that no result is modelled.
- The stoichiometry property test now lets a reaction use up water as well as make it (sodium does), as long as the difference is whole H₂O units. The web and Flutter tests that list the stockroom bottles now run to CHEM-0042.

## Stage 2: where all the material is

Every amount in the lab is in some place, and the lab knows which. Atoms and charge are checked for every substance with a recorded formula; five substances have none and are followed by amount only. See `docs/STAGE2_MATERIALS.md`.

- **Instruments keep what they hold.** A measuring cylinder or pipette that is put down stays full and can be picked up again. Tap the sink or the waste container to empty it.
- **A pipette filled from the volumetric flask takes the solution out of it** when it is filled, and not when it is run in.
- **Filter papers stay**, with their residue, until they are thrown away. **Spills stay** where they fell until they are tapped and wiped up.
- **Glass emptied without rinsing keeps 0.05 cm³**, taken out of what was poured. It used to be counted twice (`docs/FILM_CORRECTION.md`).
- **Undo** covers all of it, and where things stand, heater settings and clothing.
- **A lab belongs to its learner.** Without a name it stays in its own tab. "Keep my lab" (Help and settings) keeps it on the computer under a name and a lab code, and nobody else is shown it.
- What is live, and how each release was authorised: `docs/RELEASES.md`.

## v0.25: hot, cold and dropped glass

Stage 5 of the features taken from the reference recording. It is all in the bench layer (`main.ts` and the scene), so the engine and the fixtures it shares with the Flutter app are unchanged.

- **Glass has a temperature.** Wet glass is at its liquid's temperature. Empty glass on a heat source keeps heating towards the source's own temperature (hot plate low/medium/high 180/260/350 °C, Bunsen and gauze 550 °C), about half the power going into roughly 100 g of glass. It then cools back to room temperature in still air.
  - A beaker heated dry gets a warning in its notes once the glass passes 100 °C.
  - Its readout shows "Dry glass 260 °C: let it cool before adding liquid".
- **Thermal shock is a warning (Stage 1).** Glass used to crack at a jump of 150 °C, or 70 °C for test tubes. No source for either figure was found, so they are gone. The lab warns from the makers' ratings (100 °C and 30 °C) and breaks nothing.
- **Dropped glass lands whole (Stage 1).** Carry a vessel past the edge of the bench and the prompt warns "let go here and it falls". Let go and it falls to the floor. It used to shatter; nothing measured says when it would, so now it keeps all it holds, the learner is warned that real glass could break, and it counts as a safety slip. It stays on the floor under a yellow "⚠ Glass on floor" tag, and cannot be used, until the tag is tapped to pick it up. Logged as `glass-dropped` and `glass-picked-up`.
- A hot vessel still can't be picked up by hand (over 50 °C): pouring hot liquid goes through the Pour panel, as with tongs.

## v0.24: marker-pen labels, and emptying glassware into the sink or the waste

Stage 4 of the features taken from the reference recording.

- **Marker pen.** It lies on the tool tile. Drag it to a beaker, the flask or a test tube and let go, and a small box asks what to write ("A", "0.1 M HCl", "Unknown 2").
  - The label is drawn on the glass in 3D, in marker on labelling tape, and goes wherever the vessel goes.
  - It shows beside the vessel's name in its readout.
  - Drag the pen there again to change it, or leave the box empty to wipe it. Emptying and rinsing keep it; putting the glassware back in the store wipes it.
  - Labels are logged (`label` events).
- **Chemical-waste container.** A labelled container with a funnel stands behind the sink.
  - Pick up a vessel, as in Stage 1, and tip it over the funnel or the sink to empty it.
  - Tip it right over (past about 83°) once the liquid is out, and any solids slide out too.
- **Where it may go** (`src/engine/disposal.ts`, checked as you start to pour):
  - Copper, silver, lead, barium, manganese (permanganate), chromium, nickel, cobalt, zinc and mercury compounds go in the waste, never the sink.
  - Solids never go down the sink, because they block the trap.
  - 1 M acid or alkali is neutralised or diluted first. Dilute acid or alkali, and harmless solutions, may go down the sink with plenty of water.
  - Unknowns go in the waste.
  - The first rinse of a vessel that held a heavy-metal salt goes in the waste too, as in a real laboratory.
  - Harmless contents in the waste get a gentle note: the container fills up, and its collection costs money.
  - Each emptying is logged (`dispose` events with the verdict and reasons). Waste-container volumes count in the green tally, and a wrong drain counts as a safety slip.
- **Rinsing works physically.** An emptied vessel keeps a drop of its old contents. Add distilled water and you get a "Rinsing" note instead of a contamination warning. Empty the rinse, and what remains is about 200 times weaker; below a micromole the glass counts as clean. (The engine's default warning is unchanged, so the fixtures shared with the Flutter engine still agree.)
- New note types `rinse` and `disposed`, each with its explanation.

## v0.23: smoother frame rate, and no side sheet when you pick a reagent

- **Picking a reagent keeps you in the lab.** Choosing a bottle on the bench, or in the inventory, no longer opens the Reagents sheet at the side. The bottle is just in hand: a ring marks it, and the slim bar at the top offers Add, Inspect and Focus. The sheet (safety data, the label) opens only from **Inspect**, or from the Reagents button.
- **Frame rate.** A profile shows the lab's own code takes under 4 ms a frame. The time goes on drawing pixels, so that is where the gains are:
  - The renderer now asks for the faster graphics chip (`powerPreference: "high-performance"`), not the power-saving one. On laptops with two chips this alone can double the frame rate.
  - **Adaptive resolution.** About every 30 frames the lab checks its frame time. Below about 45 frames a second it draws at a lower resolution, down to 60 % of the screen's pixels. After a few seconds of fast frames it steps back up to full (capped at 1.5× on high-density screens). On a test machine with no graphics chip at all this lifted the lab from about 6 to about 12.5 frames a second. A real phone or laptop starts far higher and keeps full sharpness when it can. `__lab.renderScale` shows the current scale in debug mode.
  - The Bunsen burner's light is switched off while the burner is off, rather than left at zero brightness (an unlit light still costs every pixel).

## v0.22: gas above the liquid, and splint tests by hand

Stage 3 of the features taken from the reference recording.

- **Gas above the liquid** (`src/engine/headspace.ts`). An open vessel now keeps the gas a reaction gives off in the space above its liquid, instead of losing it at once.
  - Arriving gas pushes air out of the mouth, and room air slowly mixes it away.
  - A test tube holds a gas for about 30 s, the conical flask for about 18 s and a beaker for about 8 s. Dense CO₂ lingers 2.5× longer and light H₂ escapes about 3× sooner.
  - The space never holds more than it can at room pressure.
  - A stoppered vessel works as before (pressure, stopper pop). When the stopper comes out, its trapped gas joins this and the excess escapes.
  - The readout shows what fills that space, e.g. `Above the liquid: H₂(g) 58 %, air 42 %`.
- **CO₂ settles.** In still air a dense gas lies near the liquid, so lower in the vessel there is more of it than the average (and a light gas is a little richer at the mouth).
- **Wooden splints.** A pot of splints stands on the tool tile.
  - Drag one into the Bunsen flame and hold it there to light it (the burner must be lit).
  - Shake it quickly to blow it out and leave a glowing tip.
  - Bring it to a vessel's mouth, or move down to lower it in, and let go to test the gas there. Each test uses a fresh splint, and a lit splint burns down in about 30 s.
- **The results come from the gas actually there** (`splintTest`):
  - Lighted splint: a squeaky pop at 4 % hydrogen or more (its lower flammability limit), which uses the hydrogen up. Below about 15 % oxygen it goes out (in CO₂: "confirm it with limewater"). In oxygen-rich gas it burns brighter. Otherwise nothing happens.
  - Glowing splint: it relights above about 50 % oxygen and dies below 15 %; in air it just keeps glowing.
  - So a lit splint at the rim of a beaker of marble chips and acid burns on, and goes out when lowered in, as on a real bench.
  - A stoppered vessel has to be opened first.
  - Results show on screen, go in that vessel's notes, and are logged (`test` events with the splint, vessel, depth and outcome).
- The panel's gas tests now also go by the gas above the liquid, not only the last five seconds of bubbling.
- **Fixed:** emptying a test tube used to replace it with a 250 cm³ vessel. Each vessel is now remade at its own size and neck.
- **Not yet:** nothing on the bench gives off oxygen yet, so the glowing splint can't relight. The classic source is hydrogen peroxide with manganese(IV) oxide, which needs two new inventory chemicals.

## v0.21: spatula and forceps for solids

Stage 2 of the features taken from the reference recording.

- A white tile at the front of the bench holds a **spatula** and a pair of **forceps**. Solids are never tipped from their stock jar any more: the jar stays on the shelf.
- **Powders, granules and crystals** go by spatula. It dips into the jar and comes out with a little mound in the solid's colour, then goes to the vessel and rolls over so the powder slides off as a stream of grains.
- **Ribbon and chips** go by forceps. They pinch one piece (a strip of magnesium, a marble chip), open over the vessel and let it drop in.
- **Both ways of adding work.** Choose the solid and press Add, and the right tool fetches a portion and tips it in. Or drag the solid's jar: the tool comes up loaded and follows your hand. Let go over a vessel ("Let go to drop it in (forceps)") or anywhere else to put it back. The engine's checks, PPE and the balance reading apply as before.
- **Tap a tool to inspect it.** It tells you what it is for and why (cross-contamination, no fingers, don't drop pieces in from high up).
- The practical log records which tool was used for each solid (`pour` events carry `tool: "spatula" | "forceps"`), ready for technique marking.
- Readout panels also hide while a bottle or tool is carried, so they don't cover the prompt.

## v0.20: pick up glassware and pour it by hand

Stage 1 of the features taken from the reference recording.

- **Pick it up.** Press on the beaker, the conical flask or any test tube in the rack and drag it. It lifts off the bench (a tube comes out of the rack) and follows your hand.
- **Tip to pour.** Bring it over another vessel and it is held with its lip just above that vessel's mouth, tipped to just short of pouring. Slide up to tip further (or scroll the mouse wheel); slide down to stop. Let go and it is set back where it came from.
- **Real pouring physics** (`src/live/tilt.ts`):
  - The liquid stays level while the glass tips. Its surface is found from the vessel's real shape (stacked discs, circular-segment areas, bisection), and the drawn liquid is clipped at that level.
  - Nothing runs until the surface reaches the lip, so a nearly empty vessel has to be tipped further than a full one. A beaker with 40 cm³ starts to pour at about 77°.
  - The flow over the lip follows the weir law, Q = Cd·(2/3)·√(2g)·b·h^1.5, so tipping further gives a faster stream: about 1–5 cm³/s from a beaker into a test tube, more when tipped hard.
- **The engine's pouring rules all apply.** Too fast into a narrow vessel splashes, a full receiver overflows onto the bench, hot glass can't be held by hand, a stoppered vessel must be opened first, and an empty one has nothing to pour. One held pour is one step: one undo, one log entry (`separate` / `pour`, `by: "hand"`, with the volume and peak rate), and each kind of note once, with its total ("18.2 cm³ poured in.", "0.8 cm³ splashed out").
- **Undo fixed for every two-vessel step.** Undo used to restore only the working vessel, so undoing a pour, filtration, decanting, draining or distillation left the liquid in the receiver as well. Each snapshot now holds both vessels.
- Readout panels let presses through to the glass beneath (only their buttons take the pointer) and hide while you hold a vessel.

## v0.19: hands-on bench, live readouts and a stopper you can see

Taken from a reference recording of a 2D virtual lab, but built into the 3D bench rather than as a separate canvas.

- **Drag to pour.** Press on a bottle and drag it towards a vessel on the bench. The nearest vessel under the pointer is picked. The bottle tips at its rim, a dotted stream shows where the liquid will land, and a ring marks the vessel's mouth. The prompt reads "Release · Let go to pour". Let go to pour, or drop it anywhere else and it goes back to its place. Tapping a bottle and pressing Add still works. The usual PPE checks still apply.
- **Live readouts beside each vessel.** The working vessel shows a small panel at its mouth with volume, temperature and pH, and the equation of any reaction that is running (for example `Mg + 2H⁺ → Mg²⁺ + H₂↑`).
  - The ⋯ button switches on the other lines: amount of substance, concentration, weight, and the equation.
  - The 📌 button keeps a vessel's panel up while you work on another.
  - Lines for the solvent (`H₂O(l)`), spectator ions and dissolved air are labelled as such.
  - pH is withheld when a reaction isn't modelled.
  - The panels hide while walking, in test mode, and during a titration in Examination Mode.
- **Dissolved air.** Water poured into a vessel carries O₂ and N₂ at their Henry's-law solubility for the vessel's temperature (about 8.5 and 13.9 mg/L at 25 °C). Warming the liquid drives some out.
- **Stoppers you can see.** A stoppered vessel now has a rubber bung in its mouth (a cover, on a beaker), and its readout shows the pressure inside (`1.14 atm (stoppered)`). If gas builds up past 1.5 atm, the bung blows out, tumbles onto the bench and fades away, with a flash and a puff of gas. Mg in 10 cm³ of 1 M HCl in a stoppered test tube does this within a second or two. The same reaction in a 250 cm³ flask tops out near 1.4 atm and holds, which is correct: the head space is larger.

Code: `src/live/` (labels, equations, dissolved air, screen effects) with the bench hooks in `src/scene/lab.ts` (`bindBottleDrag`, `showPourGuide`, `setStoppered`, `popStopper`). Tests: `tests/live-*.test.ts`.

## v0.18: instrument room, test mode, balance and volumetric flask

**Phase 3: the clinical and analytical instrument room** is behind the main lab's front door (🔬 Instruments in the backpack).
- It has 15 stations: clinical chemistry, haematology, blood gas, mass spectrometer, HPLC, centrifuge, CO₂ incubator, autoclave, cell counter, plate reader, PCR, liquid handler, flow cytometer, cryostat and digital microscope.
- Walk up to a station and press **E** (or tap it) to open its card. The card covers what the instrument does, how it is used, its safety points and a choice of samples.
- **Run simulation** shows progress on the instrument's own screen, then draws the result. Depending on the instrument, that is a report with H/L flags, a chromatogram, a mass spectrum, a growth curve, an autoclave cycle, a qPCR curve set, a scatter plot or a microscope view.
- Results are teaching simulations built from textbook reference values and real formulas: Beer–Lambert, relative centrifugal force, PCR doubling, least-squares calibration. They are labelled as such everywhere and are never a diagnosis. Content: `src/features/analysers.ts`; models: `src/scene/instrument-models.ts`.

**Test mode** is the Practise/Test switch on the practical card.
- Choose a test (the hot oxalate titration) and press Start. The HCl/NaOH experiment has its own Examination mode in the Titration card (v0.16).
- A timer runs, the step-by-step hints and the automatic average are hidden, and you hand in your average titre.
- Marked out of 30 (`src/features/marking.ts`), with a WASSCE-style grade (A1–F9, as a guide):
  - results table (4)
  - concordance (4)
  - accuracy against the supervisor's titre (10)
  - your stated average (4)
  - procedure (4)
  - safety (4)

**Bench additions**
- **Balance with a weighing boat.** Tap it to tare. Hold a solid's bottle and tap the balance to add a spatula; each spatula varies a little. Then pick up the boat and tip the solid into any vessel. The amount added comes from the mass and the molar mass.
- **250 cm³ volumetric flask (calibrated).**
  - Add solids or solutions.
  - Hold the distilled-water bottle on it to top up: fast into the bulb, slower up the neck, dropwise near the mark.
  - Past the mark spoils the solution; tap to wash it out.
  - Tap to stopper and mix, then pipette the standard solution out.
- **The hot plate is hands-on.** Tap it to stand the vessel on it and switch on; tap again to step the setting.
- **New practicals:** the hot oxalate titration (KMnO₄ against oxalic acid at 60–70 °C) and making a standard oxalic acid solution.
## v0.17: lab shell, dynamic inventory and room polish

The bench now has a compact app bar and a single dynamic inventory instead of a fixed catalogue.
Open Lab and WAEC remain the same scene and simulation; switching workspace only clears or expands
the practical, never the lab.

- **App bar and context.** Open Lab / WAEC, Practicals, Inventory, Walk, Bench/Room/Glass/Top/Focus
  camera presets, fullscreen and Help sit above the bench. Selecting an object opens a compact strip
  with only its valid actions: add, inspect, focus, rotate and clear.
- **Dynamic inventory.** One drawer, two tabs (Chemicals and Equipment), search, category filters,
  live counts and stock locations. Chemicals come from `items.json` and
  `chemicals_inventory.json`; equipment comes from `apparatus.json`. Use closes the drawer and opens
  the reagent card; Carry to bench keeps it open on desktop and closes it on phones.
- **Readout and help.** The bottom-left readout shows the active vessel, volume, temperature, stock
  and PPE state. A Help & settings card explains the controls, can hide the hint strip and can turn
  off camera/card animation; the settings persist in `localStorage`.
- **Room and bench.** The bench gained a tiled splashback, upper wall panels, a side window, a
  periodic-table wall chart, a safety board, a first-aid box, under-bench cabinets, a sink and tap,
  shelf lighting and cheap contact shadows. The default camera is pulled back to show the bench,
  shelf and wall together; no shadow maps were added, so mobile performance stays the same.
- **Responsive shell.** Desktop keeps the app bar in one row; tablets use a two-row bar with a
  full-width navigation row; phones hide the keyboard hint strip, move the readout beside the bag
  button and turn cards into bottom sheets. Nothing permanently covers the 3D workspace.
- **Preserved.** All chemistry, practical, Open Lab, stockroom, apparatus, event-log and WAEC
  functionality is unchanged. The guided HCl/NaOH titration still runs through its six-stage model
  and the full acceptance suite.

## v0.16: guided WASSCE HCl/NaOH titration

The first full guided practical is the WASSCE titration: an unknown hydrochloric acid against standard
0.100 mol/dm³ sodium hydroxide, with phenolphthalein and the real glassware. It runs through stages A–I
on the bench and is not a scripted animation: the titre comes from the acid actually delivered.

- **Unknown acid.** The teacher's bottle is labelled only “HCl (unknown)” while the practical is active.
  The known 0.100 mol/dm³ bottle is hidden, and its reagent chip is masked so the concentration cannot
  leak through the safety sheet. The acid is a real clone of the HCl chemistry with its concentration
  hidden in the label; `molarity()` reads the dispensed solution, not the bottle name.
- **Safety and preparation.** Goggles, lab coat and gloves are required before any hazardous handling.
  Missing PPE is a warning and a safety slip; the practical stays at its first step until it is on (Stage 1).
  A pipette cannot be used without its filler; mouth pipetting is never offered.
- **Apparatus and readings.** The burette must be inspected, clamped, rinsed, filled and cleared of air
  before the initial reading. Readings are taken at eye level: a reading attempted away from the
  meniscus is rejected with a parallax explanation, and the learner is asked to align the eye first.
  Air bubbles account for a 0.30 cm³ loss on the first delivery until the jet is cleared, while the
  recorded burette volume stays high.
- **Indicator and endpoint.** Phenolphthalein is colourless up to pH 8.2, faint pink from 8.2 to 10.0,
  and deep pink above 10.0. The endpoint is the first faint pink that survives 30 seconds; the status
  line shows a live “hold N s more” countdown. A deep-pink overshoot is recorded honestly and
  penalised, not hidden.
- **Trials and calculation.** The first titre is marked rough. Two accurate trials within
  0.10 cm³ are needed before the calculation stage; non-concordant titres do not advance it. The
  learner enters the average and c(HCl), checked against the real data with C₁V₁ = C₂V₂. The report
  can be exported as a plain-text lab report.
- **Assessment.** A /100 result lists marks earned and lost, deductions, mistakes, improvements and the
  next experiment. Scientifically valid alternative answers are not penalised just for differing from
  one expected string.
- **Assistant modes.** Guided, Practice and Examination are selectable. Guided shows the next action and
  hints; Practice hides the step-by-step prompts; Examination hides hints and defers calculation
  feedback until the report is finished.
- **Reset.** Reset clears the experiment, vessels, readings, practical flags and undo history, and
  disposes of the liquids to waste. It keeps collected apparatus, stock, inventory and the assessment.
- **Event log.** Every action records its stage, apparatus, chemical, quantity, previous and current
  volume, safety result, success, error/warning and timestamp, so a session can be replayed and marked.

The acceptance suite covers the named cases: correct experiment, missing PPE, incorrect reading,
parallax, pipette without filler, overshoot, overflow, repeatability, chemical accuracy and reset.

| Acceptance case | Test |
|---|---|
| Correct experiment | `tests/titration_model.test.ts` — reaches the real phenolphthalein end point, confirms 30 s, and records a titre |
| Missing PPE | `tests/titration_model.test.ts` — missing PPE does not stop the work, and is still asked for |
| Incorrect reading | `tests/instruments.test.ts` — rounds readings to 0.05 and checks the learner's reading |
| Parallax | `tests/titration_audit.test.ts` — blocks a reading taken away from eye level and allows one at the meniscus |
| Pipette without filler | `tests/titration_model.test.ts` — refuses to pipette acid without a filler (never by mouth) |
| Overshoot | `tests/titration_model.test.ts` — penalises a deep-pink overshoot but still produces an honest report |
| Overflow | `tests/browser/undo.py` — a full flask runs over, all of it counted, and undo puts it back |
| Repeatability | `tests/titration_model.test.ts` — refuses to advance on non-concordant accurate titres (repeatability) |
| Chemical accuracy | `tests/titration_model.test.ts` — checks the student's average and c(HCl) against the real data and scores /100 |
| Reset | `tests/titration_model.test.ts` — clears the whole model on reset without touching the bench inventory |

The web suite is `npx vitest run`; the Flutter suite is `flutter test` from `app/`.

**Limitations.** The Flutter app embeds this web lab in a WebView, so the guided practical is available
on a phone through the bundled build. The native 2D fallback in `lib/screens/lab_screen.dart` still has
only the simpler practicals and does not implement the full guided HCl model. The chemistry data is
maintained twice (TypeScript and Dart) for the native fallback; the bundled web lab is the source of
truth for the guided practical.

## v0.15: hands-on bench (titrate with the equipment)

Most on-screen buttons are gone. You work by handling the equipment, and a strip at the bottom of the screen shows what is in your hand and what to do with it.

- **Bottles**
  - Tap a bottle to pick it up.
  - Then tap a beaker, flask or test tube to pour into it, or tap the burette to fill it.
  - Tap the bottle again to put it down.
- **Pipettes** lie on their rests in front of the burette stand.
  - Tap one to pick it up, then tap a bottle of solution to fill it to the line.
  - Tap the flask to run it in. The real calibration applies, e.g. 25.01 cm³.
- **Measuring cylinders**
  - Pick one up, then press and hold a bottle to pour into it. The volume climbs in the hand strip.
  - Let go at the volume you need, then tap the vessel to pour.
- **The burette tap**
  - Tap it for one drop.
  - Press and hold to let it run. The tap opens wider the longer you hold, from about 0.6 to 1.8 cm³/s.
- **Readings**
  - Tap the burette tube to read it at eye level. A small box beside the scale takes the reading.
  - The first reading you record is the initial one, the next the final one. The first titre is marked rough.

The dock and the room buttons are in the backpack (🎒 or Tab). Pointing at anything with the mouse shows what a click will do, and that depends on what you are holding.

## v0.14: the app shows the same 3D lab

The Flutter app (`app/`, version 0.14.0) now opens this 3D lab full screen, offline, instead of the flat 2D bench. The 2D bench stays in the app as a fallback. See `app/README.md` for how the lab is bundled and served inside the app.

## v0.14: first-person interaction

Using things in the lab now works the way it does in third-person action games such as The Last of Us.

**Walking**
- A dot marks the centre of the view.
- Anything you look at within reach is framed with white corner brackets, and a prompt names it and its actions, for example **E** Take to my bench, **F** Inspect.
- Usable things nearby glint softly.
- Each pick-up or return appears in a short notification feed on the right.
- On a desktop, click to capture the mouse for free look; Esc frees it. WASD moves you.
- The dock is out of view while you walk. **Tab** (or the 🎒 button) opens it as a backpack.
- On a phone, a large action button shows the current prompt, with a smaller Inspect button beside it.

**At the bench**
- Pointing at a bottle, vessel, burette, the burner or a piece of kit frames it and shows what a click will do, for example "Add the selected reagent" or "Let one drop through".
- **E** does the same as a click. **Q** steps back from the bench.

A strip along the bottom always shows the keys for the current mode.

## v0.13: full-screen bench

The 3D lab now fills the whole window, and the side panel is gone. Its controls appear as floating cards that you open by tapping things in the lab:

- a **bottle** opens Reagents (with its label and the Add button)
- the **hot plate, tripod or water bath** opens Heating
- a **meter probe** opens Meters
- the **test-tube rack** opens Separation
- the **burette tube** opens Measure, as well as the eye-level reading view

A dock along the bottom opens any card directly (Reagents, Measure, Heat, Meters, Separate, Vessel, Seen, Notebook, Safety, Green). Press Esc or ✕ to close a card.

Other changes:
- The guided practical sits in a small card at the top left. It collapses to show only the current step.
- A chip at the bottom left shows the working vessel's volume, temperature and colour. Tap it to open the vessel's readings, gas tests, Undo and Dispose.
- Each new observation appears briefly over the scene.
- ⛶ switches the browser to true full screen.
- On a phone, cards open as a bottom sheet.

## v0.12: Phase 2d, separation

Collect the kit from the equipment store, then use the **Separation** panel:

- **Test tubes**: five 20 cm³ tubes in a rack on your bench. Pour a set volume from the working vessel into any tube, and tap a tube (in the scene or on its chip) to work in it.
- **Filtration**: filter the working vessel into a receiver. Solids stay on the paper and are named in the residue line. The paper keeps 1.0 cm³ of liquid.
- **Centrifuge and decant**: spin a test tube so its precipitate packs into a pellet, then pour the clear liquid off, leaving 0.3 cm³ behind.
- **Separating funnel**: shows the two layers with their volumes and densities, and runs off the lower layer. Hexane on water forms two layers. Acetone mixes with water, so it forms one.
- **Distillation**: collects everything that boils below the chosen still-head temperature. For example, acetone at 56 °C separates from water.

Solvent densities, boiling points and water solubilities are in `src/data/separation.json`, with sources listed there; the kerosene figures are estimates. The TypeScript engine (`src/engine/separation.ts`) and its Dart mirror (`app/lib/engine/separation.dart`) are tested against the same data.

## v0.11: Phase 2c, meters

Collect them from the equipment store; each one reads the working vessel (Meters panel). The pH and conductivity probes stand in the vessel in 3D.

- **pH meter** (0.01 pH): reads with a seeded offset and slope error until you calibrate it with the pH 7 and pH 4 buffers, then to within ±0.02 pH, the typical spec for school and lab meters. Shows "---" for an empty vessel or a substance the engine does not model.
- **Conductivity meter** (µS/cm or mS/cm, 3 significant figures): Kohlrausch's law, κ = Σ λᵢcᵢ, with CRC Handbook limiting ionic conductivities at 25 °C and +2 %/K. A conductometric titration of HCl with NaOH traces the V-shape with its minimum at the equivalence point. Lists any ion it has no data for instead of hiding it. These are infinite-dilution (ideal) values: concentrated solutions read high, and the meter says so.
- **Colorimeter** (430–635 nm filters, 1 cm cuvette, A to 3 d.p. and %T): Beer–Lambert with permanganate ε(525 nm) ≈ 2530 L mol⁻¹ cm⁻¹ (APHA 4500-KMnO₄). It must be zeroed on a blank, and shows "---" for coloured species without a sourced ε rather than guess. Sulphur cloudiness (thiosulphate + acid) gives an apparent absorbance, scaled with an EduLabs display value.
- **Stopwatch** (0.01 s) on lab time, with laps; its time also shows over the 3D view.
- Engine: `src/engine/meters.ts` and `app/lib/engine/meters.dart`, data in `instruments.json` → "meters"; 14 web and 6 app tests.

## v0.10: Phase 2b, heating and temperature-dependent rates

- **The beaker comes from the equipment store.** Your bench starts with no vessel, as in a real lab; every guided practical begins with "Collect a 250 cm³ beaker".
- **Heating kit** (collect from the equipment store; it is set up on your bench):
  - **Hot plate**: Off / Low / Medium / High under the beaker, or under the conical flask in the titration rig. When the flask stands on it, the burette and clamp move up, so you can titrate hot on the plate.
  - **Tripod and gauze over the Bunsen**: the beaker sits on the gauze; it heats while the burner is lit.
  - **Thermostatic water bath** (30–95 °C, set on its display) for the beaker or the flask.
  - Heating panel: choose where the working vessel stands; the status line shows the heat source, and the thermometer reading (±1 °C, read to 0.5 °C) shows the temperature.
- **Engine (web and app, same model):**
  - Heat into the liquid (W) with water's heat capacity (4.18 J/g K), loss to the room, a water-bath time constant, and **boiling at 100 °C** with water boiling away (2260 J/g), so solutions concentrate.
  - **Arrhenius rates** from 25 °C for slow reactions: permanganate–ethanedioic acid Ea ≈ 80 kJ/mol, thiosulphate–acid Ea ≈ 45 kJ/mol. Both are estimated from school and university lab results, not reviewed literature values, and are marked so in `reactions.json`.
  - **Mn²⁺ autocatalysis** for the permanganate–oxalate reaction (qualitative model): slow first drops, then fast.
  - Fixed a bug where slow reactions were skipped once their per-step change fell below 10⁻⁹ mol.
- **Checks:** a first drop of 0.02 M KMnO₄ in acidified ethanedioic acid takes about 1–2 minutes to decolourise cold, and over ten times faster at 65 °C. The hot oxalate titration (25.0 cm³ of 0.05 M ethanedioic acid, 0.02 M KMnO₄) ends between 24.9 and 25.2 cm³ (theory 25.0) using a "pale pink still visible after 30 s" end point, in both engines.
- Heating powers (hot plate 40/100/220 W, Bunsen 300 W reaching the liquid) are EduLabs estimates, marked in `instruments.json`.

## v0.9: Phase 2a, a titration rig at your bench

Collect a **burette**, **conical flask** and **white tile** from the equipment store and they are set up on your bench (front-left): retort stand, boss and clamp, burette over the flask on the tile.

- **Two working vessels.** The beaker and the conical flask each hold their own solution and react independently. Tap a vessel to work in it (a green ring marks it); pours, pipettes, cylinders, readings and observations follow the working vessel. The camera moves to a titration view when you work in the flask.
- **The burette delivers into the flask.** The liquid column in the burette falls as you titrate (driven by the instrument engine), drops fall from the jet (each drop is added when it lands), the tap gives a stream, and the flask swirls after each addition and changes colour at the end point. Tap the burette tap in 3D for one drop.
- **Read at eye level.** Tap the burette tube to bring your eye level with the meniscus: 0.1 cm³ graduations, numbers every 1 cm³ and a curved meniscus, so the reading can be taken to 0.05 cm³. Tap again to go back.
- **Pipette and measuring cylinder** deliveries are animated: the pipette drains into the flask with its tip against the neck; the cylinder is tipped over the rim.
- The flask liquid follows the real conical shape (volume → height table, tested).
- Check: 25.0 cm³ of 0.1 M HCl titrated with 0.1 M NaOH through the rig reached the phenolphthalein end point at 25.02 cm³ (pH 9.8).

## v0.8: walkable lab (Phase 1): main lab, stockroom and equipment store

The bench now stands in a real-scale building (1 unit = 1 m) that you can walk around.

- **Moving:** press "Walk around", then use WASD or the arrow keys (computer) or the joystick (phone), and drag to look around. Tap the floor to walk there, or use the go-to buttons (My bench, Stockroom, Equipment, Safety, Fume cupboards). Routes go round benches and through doorways (grid A* path-finding with collisions, in `src/scene/collide.ts`).
- **Main lab:** your bench (the detailed bench scene, unchanged), a side bench for apparatus, four island benches with sinks, gas taps and stools, two fume cupboards, a safety station (eyewash, safety shower, CO₂ extinguisher, fire blanket, first aid, exit) and write-up desks.
- **Stockroom:** the 26 stockroom bottles at their real container sizes, with their GHS labels, stored by hazard: acids (corrosives cabinet), flammables (yellow cabinet), oxidisers, salts/bases/standards, indicators/test reagents. Tap a bottle to see its pictograms, H statements and storage, then carry it to your bench tray (6 at most), or put it back.
- **Equipment store:** 27 items of apparatus in four glass-fronted cupboards (titration and volumetric, heating and measuring, instruments, separation and organic; `src/data/apparatus.json`). Collect what you need; it is set out on the side bench. The burette, pipettes and cylinders in the Measuring instruments panel, the thermometer reading and the balance now work only once collected. Other apparatus can be collected and examined; using it at the bench is Phase 2.
- **Phase 3:** the clinical and analytical instrument room is open (see v0.16).

## v0.7: measuring instruments with real accuracy

Burette, pipettes, measuring cylinders, volumetric flask, thermometer and balance, on the web bench and in the app (same engine, same seeded results).

| Instrument | Accuracy used | Source |
|---|---|---|
| Burette 50 cm³, Class B | ±0.10 cm³; 0.10 divisions, read to 0.05 | ISO 385; WAEC 2 d.p. |
| Pipette 25 cm³ / 20 cm³, Class B | ±0.06 cm³ | ISO 648 |
| Measuring cylinders 10 / 25 / 50 / 100 cm³, Class B | ±0.2 / ±0.5 / ±1 / ±1 cm³ | ISO 4788 |
| Volumetric flask 250 cm³, Class B | ±0.30 cm³ | ISO 1042 |
| Thermometer −10 to 110 °C | ±1 °C, read to 0.5 °C | supplier specs |
| Balance 200 g | 0.01 g readability | EduLabs design value |

- **Two kinds of error:** each item has a fixed calibration error inside its class (seeded per session and logged, so a session can be replayed), and scales are read to half a division.
- **The learner reads the burette.** A close-up of the scale shows the meniscus; the learner types the reading (2 d.p., ending in 0 or 5). Dark solutions (KMnO₄, iodine) are read at the top of the meniscus. The burette starts a little below 0.00 on purpose.
- **Titration results table** in the WAEC layout: rough titre, concordant titres (within 0.10 cm³) highlighted, average of the concordant titres only.
- **Engine:** `src/engine/instruments.ts` and `app/lib/engine/instruments.dart`; specs in `src/data/instruments.json` (copied into the Dart file by `gen_dart_data.py`, checked in CI). `addVolume()` adds any volume of a solution.
- The drop size (≈0.05 cm³), tap flow rate and balance are display values, marked in the JSON.

## v0.3: chemical inventory, Batch 1

- Bottles come from the EduLabs chemical inventory (`src/data/chemicals_inventory.json`, CHEM-0001 to CHEM-0013):
  real container models, GHS labels, and a label and safety sheet in the side panel when you pick one.
- Models are in `public/chemicals/models/` as glTF JSON (`.gltf.json`), because the artifact host does not
  serve `.glb`. Beside each is its small label (`LBL-*.webp`, 1024 px). `src/scene/label-images.ts` fetches the
  shelf's bottles first, hangs the small labels, and swaps in the full 4096 px PNG only for a label that is read
  close up. `chemicals/tools/sync_to_apps.py` makes all of them from the GLBs of `build_batch.py`.
- Engine: dissolved carbonate equilibrium (pKa 6.35 / 10.33), so sodium carbonate shows two end points;
  sulphuric acid releases 2 H⁺; CO₂ escapes as bubbles above saturation (0.033 mol/L); indicator drops are counted.
- New practical: "WASSCE: titrate sodium carbonate with 0.1 M HCl (two indicators)".
- The 1.0 M bench acid and alkali stay for the gas and neutralisation practicals.
- Bunsen burner beside the beaker (tap it, or use the burner button under Safety first). While it is lit,
  any bottle whose label carries the GHS02 flame pictogram (today: phenolphthalein in ethanol) cannot be
  poured: the pour is stopped, a P210 warning appears and a safety slip is counted. Heating with the burner
  is not simulated yet.
- The Flutter app (`app/`) has the same changes: Batch 1 reagents, carbonate model, drop counting, the
  carbonate practical, the burner and flame rule, and the GHS safety sheet (pictograms, label image, first aid)
  read from `app/assets/chemicals/chemicals_inventory.json`. That file must stay identical to
  `src/data/chemicals_inventory.json`; `npm test` checks this.

## v0.4: every bench reagent verified, readable labels

- Batch 1b brings the six original bench reagents into the inventory: HCl 1.0 M (CHEM-0008), NaOH 1.0 M
  (CHEM-0009), copper(II) sulphate 0.5 M (CHEM-0010), magnesium ribbon (CHEM-0011), marble chips
  (CHEM-0012) and universal indicator pH 4–10 (CHEM-0013). Each has a GHS label checked against supplier
  SDSs, its own container model, and a safety sheet. Every bottle on the bench is now an inventory record.
- Labels are 4096 × 1280 px (twice the previous resolution) with anisotropic filtering, so the small print
  stays sharp up close. On the web, pick a bottle and tap "Read the label on the bottle" for a close-up, or tap
  the label image for a full-size viewer. In the app, "Read the bottle label" opens a pinch-to-zoom viewer.
- The flame rule now covers flammable liquids (phenolphthalein, universal indicator). Magnesium ribbon is a
  flammable solid but is burned in tongs in a standard practical, so it is not blocked.

### v0.4.1: properties and sources on the safety sheet

- Each bottle's safety sheet (web and app) now lists its physical properties (density, pH, flash point and so on)
  with the basis for each value and a badge: **Sourced** (backed by a named supplier or reference), **Estimate**
  (calculated or interpolated) or **Unverified**. Plain notes such as solubility carry no badge.
- The sheet ends with the numbered source links the record was checked against.
- Batch 1b web check: 1.0 M NaOH density 1.04 g/cm³ and pH 13.7 (Merck, Sigma-Aldrich); 0.5 M CuSO₄ density
  about 1.08 g/cm³ (estimate from CRC data); universal indicator confirmed as ethanol-based for the products
  Ghanaian suppliers stock.

## v0.5: Batch 2 (redox titration set) and the stockroom

- 11 new inventory records, CHEM-0014 to CHEM-0024: 1.0 M sulphuric acid, oxalic acid (solid and 0.05 M),
  Mohr's salt (solid and 0.1 M), potassium permanganate (solid and 0.02 M), 0.5 M potassium iodide,
  0.1 M sodium thiosulphate, 1 % starch and 0.05 M iodine. Each has a checked GHS label, its own container model
  and a safety sheet; supplier disagreements are recorded in the classification basis.
- **Stockroom:** the shelf keeps the core bench set; every other bottle is in the stockroom (web: under the
  shelf chips, with search; app: the "Stockroom" chip). Picking one fetches it to the bench. On the web its
  3D model downloads only when first fetched.
- Liquid colours come from data (`colours` in `reactions.json`): permanganate purple (pale pink when very
  dilute), iodine yellow-brown, iron(II) pale green, copper(II) blue.
- Items with `"modelled": false` (oxalic acid, Mohr's salt, solid permanganate) are honest about it: the pH
  meter reads "not modelled" and a note explains. Redox reactions come with the burette work.
- New pictograms GHS01, GHS03, GHS04, GHS06. Labels with four or five pictograms shrink them to keep the text
  readable; labels with a pictogram but no signal word (GHS09-only) print no signal word.
- `chemicals/tools/inventory_data.py` merges the batch files; add a batch there.

## v0.6: reactions for Batch 2 and Batches 7–9

- Redox: acidified permanganate with iron(II) (instant, 1 : 5), with iodide (frees iodine), and with oxalic
  acid (slow when cold, as in real life; heating comes with the apparatus update). Iodine with thiosulphate;
  starch turns iodine blue-black.
- Thiosulphate + acid slowly gives a pale yellow sulphur precipitate. Brady's reagent + propanone gives an
  orange-yellow precipitate. Precipitate colours now come from data (`precipitates` in `reactions.json`).
- Dissolving: KMnO₄, oxalic acid and Mohr's salt solids; anhydrous CaCl₂ warms the water (−81.3 kJ/mol),
  urea cools it (about +15.2 kJ/mol).
- Concentrated acids and hexane carry a teacher-only warning on every pour. Concentrated nitric acid stays
  unmodelled so the dilute-acid rules (e.g. Mg → H₂) never apply to it.
- Still not modelled (pH shown as "not modelled"): weak acids (oxalic acid, KHP), Mohr's salt solid in water,
  the solvents, EDTA, EBT and the ammonia buffer.
- The Flutter data blocks are generated from the web JSON: `python3 chemicals/tools/gen_dart_data.py`
  (CI fails if they are out of date).

## v0.5.1: Batches 7–9 (solvents, advanced standards, advanced organic tests)

- 15 more records, CHEM-0025 to CHEM-0039, all in the stockroom: acetone, kerosene, ethyl ethanoate, hexane,
  anhydrous calcium chloride, concentrated HCl and HNO₃ (teacher-only), 0.1 M KOH, Eriochrome black T,
  0.01 M EDTA, pH 10 ammonia buffer, KHP, deionised water, urea and Brady's reagent.
- The four solvents are flammable liquids, so the Bunsen burner flame rule covers them.
- Tollens' reagent deliberately has no bottle: it is made fresh and never stored (explosion risk). The
  inventory doc gives the preparation.
- Inventory now holds 39 records; Batches 3–6 (cation, anion, gas and organic tests) are next.

### Chemical inventory tooling (`chemicals/`)

```bash
pip install -r chemicals/requirements.txt
python3 chemicals/tools/build_batch.py     # data/edulabs_chemicals.json, build/labels, build/models (GLB)
python3 chemicals/tools/elevations.py      # previews/ front, side and rear design references
python3 chemicals/tools/sync_to_apps.py    # copies everything into src/, public/ and app/assets/
npm test                                   # checks web and app inventories match
```
`chemicals/tools/batch1_data.py`, `batch2_data.py` and `batch7_9_data.py` hold the records (merged by `inventory_data.py`); they are the single source of truth.
