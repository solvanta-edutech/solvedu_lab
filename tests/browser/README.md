# Browser tests

Real mouse, keyboard and multi-touch input against a built lab. They are run by hand, not by CI: they need Python with Playwright and Google Chrome, and nothing was added to `package.json`.

```bash
npm run build && npx vite preview --port 4173
python3 tests/browser/gestures.py http://localhost:4173        # 23 gesture-ownership tests (add numbers to run only those)
python3 tests/browser/practicals.py http://localhost:4173      # the 9 practicals, walking, carrying, Tidy Bench, keys
python3 tests/browser/holding.py http://localhost:4173         # Stage B2: 22 tests of keeping things in the hand (mouse, scroll, keys, touch)
python3 tests/browser/vessels.py http://localhost:4173         # Stage B3: the seven vessels, bad operations, and an eighth vessel used by hand
python3 tests/browser/undo.py http://localhost:4173            # Stage B4: undo of the whole bench, refilling, refusals and spills
python3 tests/browser/replay.py http://localhost:4173          # Stage B5: real sessions, played back to the same lab
python3 tests/browser/profile.py http://localhost:4173         # Stage B6: measurements (nothing passes or fails)
python3 tests/browser/looks.py http://localhost:4173 outdir   # the same seven views each time, with what they cost to draw
python3 tests/browser/taps.py http://localhost:4173            # the water taps: mouse, touch, keys, with a glass in the hand, and resting when closed
python3 tests/browser/overlaps.py http://localhost:4173       # does anything solid pass through anything else? (pip install trimesh python-fcl)
python3 tests/browser/ppe.py http://localhost:4173            # safety gear on the wall: seen on opening, put on and off by mouse, touch, keys and walking
python3 tests/browser/rules.py http://localhost:4173          # Stage 1: danger warns and goes ahead, on every route; what does not fit runs over
```

`gestures.py` and `practicals.py` test press-and-drag, so they turn the "Pick things up with a click or tap" setting off. `EDULABS_KEEP=on` does every practical by hand instead: opening, tipping, dripping and scooping.

Drawing is done in software, so allow 10 to 20 minutes for each. A real phone still has to be tried by hand.

On v0.31 (before Stage B1), `practicals.py` passes in full and `gestures.py` fails tests 10 to 16 and 18: those are the faults B1 removes.
