# Stage 2 release notes (candidate)

**Not released.** This describes the commit that contains it. Releasing needs the owner's explicit approval of that commit. What is live is Stage 1, `6d12ffe` (`RELEASES.md`).

## For learners

- Everything you use is somewhere. Liquid in a cylinder or pipette stays there when you put it down. A spill stays until it is wiped up. A filter paper stays with its residue.
- Undo covers pouring, moving, heaters, goggles, coat and gloves.
- "Keep my lab" keeps your lab on this computer, under your name and a lab code. Nobody else is shown it.
- Glass that is emptied without rinsing keeps a little liquid. New liquid in it is not coloured by an indicator that is hardly there.
- Help and settings has a list of what this lab assumes.

## Every result that differs from the live app

| What | Change | Full list |
| --- | --- | --- |
| Glass poured empty | 0.05 cm³ stays on it, and is taken out of what was poured. It used to be counted twice | `FILM_CORRECTION.md` |
| 42 filtrations of the 3,738 comparisons | The filtrate is 0.05 cm³ less, at the same strength | `FILM_CHANGED_RESULTS.md` |
| Reused glass with an indicator: 65 of 120 cases | It looks different. No amount changed | `INDICATOR_CHANGED_RESULTS.md` |
| A vessel's last 0.05 cm³ into a pipette | Refused, with the reason | `FILM_CORRECTION.md` |
| A pipette filled from the volumetric flask | The solution leaves the flask when the pipette is filled, not when it is emptied | `STAGE2_MATERIALS.md` |
| Phone app, simple 2D bench: the film | As on the web | `PHONE_FILM_CORRECTION.md` |
| Phone app, a fast pour that also runs over | It never leaves less than nothing. Before, it could | `PHONE_FILM_CORRECTION.md` |

The nine practicals as scripted, the golden run's numbers, and the other 3,696 comparisons are the same as in the live app.

## Assumptions, not measurements

- **0.05 cm³ left on emptied glass.** Provisional, for every kind of vessel. No measurement was found for a beaker, conical flask or test tube. Each kind can have its own figure when one is weighed (`FILM_VOLUME_SOURCE.md`).
- **How strong an indicator looks.** A scale chosen for the screen. It has not been validated by experiment (`INDICATOR_COLOUR.md`).
- **The 19 reactions** are waiting for a chemistry teacher's review.

## Limits

- Atoms are not followed for five substances: kerosene, starch and the three indicators. So this is not complete atom-level conservation (`STAGE2_MATERIALS.md`).
- The lab code prevents accidents. It is not security.
- Labs saved by an older results model are not carried on. The live app saves no labs, so no learner loses one.
- The live app's notebook was shared by everyone who used a browser. Its text is offered once, as older notes with no name on them.

## What was and was not tested

- Browser tests ran in desktop Chromium, drawn by software.
- **Phone:** the 458 phone tests cover the engine only. They ran with the Dart SDK and a small stand-in for the Flutter test tool. `flutter test`, `flutter analyze`, the app's screen test and an app build were **not** run, and no phone or tablet was used.
