# EduLabs app (Flutter)

The mobile app version of the EduLabs Chemistry Bench. It lives inside the EduLabs project next to
the web bench and uses the same reagents, reactions and five guided practicals. It is a standalone
product: no Solvanta login, no server. Everything runs and saves offline on the phone.

Current app version: `0.17.0+5`, bundling the v0.17 web lab with the compact lab shell, dynamic
inventory, camera presets and the guided HCl/NaOH titration.

## The 3D lab inside the app (v0.14)

The app opens the same 3D lab as the website: the building, the stockroom and equipment store, the
full-screen bench with its floating cards, and the first-person prompts. The built web lab is bundled
in `assets/web/` and shown full screen in a WebView, so it works offline and every change to the web
lab reaches the app too.

Android's WebView will not run the lab's JavaScript modules from app files, so `lib/web/lab_server.dart`
serves them over HTTP on the phone's loopback address only (127.0.0.1, port 47823). Nothing is reachable
from other devices and nothing is downloaded. The bottle labels and pictograms are not bundled twice:
the server reads them from `assets/chemicals/`.

The Android back button closes the open card first, then walks you back to your bench; at the bench,
pressing back twice leaves the app. If the WebView cannot start, the app offers the classic 2D bench
(`lib/screens/lab_screen.dart`), which still uses the Dart engine in `lib/engine/`.

The bundled web lab includes the guided WASSCE HCl/NaOH titration (unknown acid, PPE and parallax
gates, faint-pink endpoint with a 30 s hold, rough plus accurate trials, /100 assessment and report).
The native 2D fallback does not implement that practical yet; it keeps the simpler bench practicals.
The shared Dart data mirrors the indicator ranges and fixtures, but the full guided model lives in
the web build.

Before running the app, build the web lab and copy it in:

```bash
npm run build              # in the repo root
app/tool/sync_web.sh       # copies dist/ into app/assets/web/ (not committed)
```

On Android, the app also needs to be allowed to use the network on the phone itself, so it can serve
the lab to its WebView. Add these two things to `android/app/src/main/AndroidManifest.xml` (CI does it
automatically):

```xml
<uses-permission android:name="android.permission.INTERNET"/>
<application android:usesCleartextTraffic="true" ...>
```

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
