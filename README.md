# EduLabs Chemistry Bench (prototype v0.2: web + mobile app)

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
