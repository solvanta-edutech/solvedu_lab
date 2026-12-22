# Browser tests

Real mouse, keyboard and multi-touch input against a built lab. They are run by hand, not by CI: they need Python with Playwright and Google Chrome, and nothing was added to `package.json`.

```bash
npm run build && npx vite preview --port 4173
python3 tests/browser/gestures.py http://localhost:4173        # 23 gesture-ownership tests (add numbers to run only those)
python3 tests/browser/practicals.py http://localhost:4173      # the 9 practicals, walking, carrying, Tidy Bench, keys
```

Drawing is done in software, so allow 10 to 20 minutes for each. A real phone still has to be tried by hand.

On v0.31 (before Stage B1), `practicals.py` passes in full and `gestures.py` fails tests 10 to 16 and 18: those are the faults B1 removes.
