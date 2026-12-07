# EduLabs Chemistry Bench (prototype v0.3: web + mobile app)

A browser-based chemistry bench for SHS practicals. Learners pick reagents, pour them into a beaker,
watch the reaction, read the pH meter and thermometer, and test the gas. Built to run on modest
phones and laptops: plain WebGL, no ray tracing, about 134 KB gzipped.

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

```
edulabs/
├── index.html, src/, tests/   web bench (TypeScript + Three.js)
└── app/                       mobile app (Flutter)
```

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
  Unknown combinations produce a "no verified data" warning instead of an invented result.
- `src/scene/lab.ts`: draws the engine's readings (liquid level and colour, bubbles from gas rate,
  precipitate particles, shrinking ribbon and chips). It contains no chemistry.
- `src/engine/recorder.ts`: logs every select, pour, test and reset with a timestamp. Exportable
  as JSON today; it becomes the evidence for teacher-set timed tests.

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
- **Lab notebook**: write-up area saved in the browser; one tap adds the latest observation.
- **Green chemistry**: tally of chemicals used and waste, plus disposal reminders.
- **Undo** (button or Ctrl+Z) and **Dispose & new beaker**.
- Session export now includes notebook, PPE, safety slips, green tally and practical status.

## What works since v0.1

- 8 reagents: HCl, NaOH, CuSO4, water, Mg ribbon, marble chips, phenolphthalein, universal indicator
- 5 reactions: neutralisation, acid + metal, acid + carbonate, Cu(OH)2 precipitation, Mg/Cu displacement
- pH meter, thermometer, colour, gas tests (burning splint, limewater), overflow protection
- Works with touch, mouse or keyboard; the side panel works even without the 3D view

## Next steps

1. Burette, pipette and conical flask for acid–base titration with titre recording (WASSCE core task)
2. Test mode: teacher sets a task and timer; randomised unknowns; marking against the WAEC scheme
3. Offline install (service worker + PWA manifest)
4. Teacher verification workflow for every reaction entry
5. Solvanta login and class integration

## v0.3: chemical inventory, Batch 1

- 7 bottles come from the EduLabs chemical inventory (`src/data/chemicals_batch1.json`, CHEM-0001 to CHEM-0007):
  real container models, GHS labels, and a label and safety sheet in the side panel when you pick one.
- Models are in `public/chemicals/models/` as self-contained glTF JSON (`.gltf.json`), because the artifact
  host does not serve `.glb`. The original GLBs are in the inventory asset bundle.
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
  read from `app/assets/chemicals/chemicals_batch1.json`. That file must stay identical to
  `src/data/chemicals_batch1.json`; `npm test` checks this.
