# EduLabs app (Flutter)

The mobile app version of the EduLabs Chemistry Bench. It lives inside the EduLabs project next to
the web bench and uses the same reagents, reactions and five guided practicals. It is a standalone
product: no Solvanta login, no server. Everything runs and saves offline on the phone.

## First-time setup

The platform folders (android/, ios/, web/) are not committed. Generate them once, inside this folder:

```bash
cd app
flutter create --project-name edulabs_app --org com.edulabs --platforms android,ios .
flutter pub get
flutter run            # on a phone or emulator
flutter test           # engine tests + screen smoke test
flutter analyze
```

`flutter create .` only adds the missing platform files; it does not overwrite `lib/`, `test/` or
`pubspec.yaml`.

## Layout

```
app/
├── lib/
│   ├── main.dart                 app entry, theme
│   ├── theme.dart                same colours as the web bench (src/style.css)
│   ├── engine/                   the science, a Dart port of web src/engine + src/data
│   │   ├── lab_data.dart         reagents, reactions, indicators (= items.json, reactions.json)
│   │   ├── chem_engine.dart      vessel, pours, 50 ms step, pH, heat, gas tests
│   │   ├── practicals.dart       5 guided practicals (= web src/features/practicals.ts)
│   │   └── lab_session.dart      event log + session record (= web recorder.ts)
│   ├── bench/bench_painter.dart  2D bench drawing (light enough for low-end phones)
│   ├── storage/lab_store.dart    sessions saved on the phone; plain-text lab report
│   └── screens/lab_screen.dart   Bench and My lab work tabs
└── test/
    ├── engine_test.dart          same chemistry checks as the web tests
    └── app_smoke_test.dart       opens both tabs at phone, tablet and laptop widths
```

## v0.3

- Batch 1 inventory reagents (0.1 M HCl, 0.05 M H₂SO₄, 0.1 M NaOH, sodium carbonate, methyl orange,
  phenolphthalein, distilled water) with their GHS safety sheet: pictograms, signal word, hazard and
  precautionary statements, PPE, the bottle label image, first aid, storage and disposal.
- Carbonate equilibrium (two end points), sulphuric acid 1:2 ratio, indicator drop counting, and the
  practical "WASSCE: titrate sodium carbonate with 0.1 M HCl (two indicators)".
- Bunsen burner on the bench with the P210 flame rule for flammable (GHS02) bottles.
- `test/batch1_test.dart` mirrors the web tests and checks every hazard line against the inventory file.

## What the app does

- **Bench:** PPE check, practical picker with live steps, reagent shelf, pour animation, readings
  (volume, temperature, pH, colour, gas), splint and limewater tests, observations, notebook,
  undo and dispose.
- **Save draft / Finish:** drafts can be reopened from My lab work; a finished session is locked.
- **Copy report:** a plain-text lab report to paste into WhatsApp or email for a teacher.
- Switching to My lab work keeps the bench as you left it (the simulation pauses while hidden).

## Keeping web and app in step

The science is written twice for now: TypeScript for the web (`../src/data`, `../src/engine`) and
Dart here (`lib/engine`). When you change a reagent, reaction or practical, change both and run both
test suites (`npm test` at the project root, `flutter test` here). A later step is to make the app
read `../src/data/*.json` directly so the data lives in one place.
