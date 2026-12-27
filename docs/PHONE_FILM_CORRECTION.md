# The film correction in the phone app

`FILM_CORRECTION.md` says what was wrong on the web and who owns the film. This is the same correction in the phone app's own engine, from commit `00d83da`.

## Which phone path uses which engine

| Path | Engine |
| --- | --- |
| The 3D lab (`app/lib/screens/web_lab_screen.dart`), which the app opens | The web engine, inside the bundled web build. It is corrected when the app is next built with a current web build. |
| The 2D bench (`app/lib/screens/lab_screen.dart`), offered only if the 3D lab cannot start | The Dart engine in `app/lib/engine/`. It is corrected here. |

The 2D bench has one beaker. It adds, tests, undoes and takes a new beaker. It has no button for pouring out, filtering, decanting, running off a layer or distilling. So **no learner could meet this fault on the 2D bench**. It was in the engine, and in its tests.

## What was wrong

The Dart engine wrote down one drop (0.05 cm³) of the contents as the film, and then moved all the contents out as well. That drop existed twice.

## What changed

- `leaveFilm` replaces `recordUnrinsed`. It takes the drop out of what leaves.
- `Vessel.film` holds the film's liquid and its indicator, as on the web. `unrinsed` holds its substances.
- `flushUnrinsed` gives all three to the next liquid, once. The film brings no heat.
- A solid alone does not take the film up. Sediment that stays is not in the film.
- The film counts in the room left in a vessel when adding, pouring and decanting.
- `transfer` has `clings`. It is false for a measuring instrument, which delivers all it holds.
- Undo copies the film (`Vessel.copy`).
- Indicator drops can be parts of a drop. They were rounded to whole drops at each pour, so a film could hold none. The web already did this.
- An indicator that is there only as a trace is not listed, as on the web.

No equation, constant or reaction data is changed. No screen is changed: a new beaker is a new vessel, without a film, and undo uses the copy. The generated data blocks are the same.

## Numbers, before and after

40 cm³ of copper(II) sulfate solution (0.0200 mol of copper), measured with the old and the new Dart engine.

| What is done | Before | Now |
| --- | --- | --- |
| Poured out, with room | 40 cm³ lands; copper adds up to 0.020025 mol | 39.95 cm³ lands; 0.020000 mol |
| Poured out into a 20 cm³ tube | 20 cm³ runs over | 19.95 cm³ runs over |
| 35 cm³ poured quickly, the rest splashing | 5 cm³ splashes | 4.95 cm³ splashes |
| Filtered | 39 cm³ filtrate | 38.95 cm³ filtrate |
| 10 cm³ of water put in afterwards | 10 cm³ | 10.05 cm³ |
| A solid put in afterwards | takes up 0.000025 mol of copper | takes up none |
| 40 cm³ of acid poured to and fro 40 times | 0.04205 mol from 0.04000 | 0.04000 mol |
| 10 of 40.15 cm³ poured, with 3 drops of indicator in it | 1 drop goes, 2 stay | 0.747 goes, 2.253 stay |

## Tests that changed

Each was looked at by itself. None was removed or loosened.

| Test | Before | Now |
| --- | --- | --- |
| `consequences_test.dart`: the traces join whatever you add next | 10 cm³ | 10.05 cm³, and the film is gone |
| `consequences_test.dart`: filtering records one drop | the substances | the same, and 0.05 cm³ of film |
| `separation_test.dart`: filtration | 39 cm³ | 38.95 cm³ |
| `consequences.json`: `contamination-after-filter` | 10 cm³; filtrate 39 cm³, 0.039 mol Na⁺, 0.0195 mol SO₄²⁻ | 10.05 cm³; 38.95 cm³, 0.03895 mol, 0.019475 mol |
| `consequences.test.ts` (web) | stated its own figures for that run | reads the shared file, like the phone |

New: `app/test/film_test.dart`, `tests/film-scenarios.test.ts` and `fixtures/scenarios/film.json`.

## Web against phone

The web engine made `film.json`: 248 runs with nine reagents and their partners, and with carbonates, oils and distilling. They pour in part, pour out, run over, splash, filter, decant, run off a layer, distil, refill, rinse, wash, undo, and pour again and again. Both test suites read it.

3,706 numbers are compared: volume, every substance, film, indicator drops, temperature and pH. The largest difference is 2.3 × 10⁻¹⁶ of the value. That is the last bit of the number. Nothing is above rounding.

## A saved session

The phone saves the record of the work: actions, observations, the event stream, the notebook and safety. It does not save what is in the beaker, so it saves no film. Nothing in old records has to change, and what they say was said is not altered.

## A second fault, corrected in its own commit

A fast pour that also ran over could lose more than there was. 40 cm³, with 38 poured quickly into a 20 cm³ tube, left −0.0015 mol of copper: less than nothing. The web limits the splash to what is left after the overflow. The phone now has the same line. It is a transfer rule and not the film, so it is a commit by itself and can be refused by itself.

## Older differences from the web, found and not changed

These were there before. Only the last can be met on the 2D bench, which has none of the actions in the others. The 248 runs keep away from them.

- **Running off a lower layer.** The phone does not check for room, so the receiver can hold more than it can. The film's room is not checked there either.
- **Filtering into a vessel that is too small.** The amounts agree. The phone does not say that some ran over.
- **Distilling.** The web takes no more of a liquid than the vessel's volume. The phone has no such limit.
- **Rinsing with water.** The web can say "Rinsing". The phone always gives the warning about traces.
- **Reactions without water.** The web stops them. The phone does not.

- **The indicator's colour.** The web now works it out from the drops there are (`INDICATOR_COLOUR.md`). The phone's 2D bench keeps its list of indicators. It has one vessel and never pours, so the fault cannot be met there.


## Not run

**The 458 phone tests are not Flutter tests.** They check the engine alone, with a stand-in for the Flutter test tool. No Flutter build and no device has been tested.

- The Flutter SDK is not on this machine. `flutter analyze`, `flutter test`, `app_smoke_test.dart` and an app build were not run.
- The other Dart tests ran with the Dart SDK and a small stand-in for `flutter_test`.
- `dart analyze` found nothing in `lib/engine` and the three film-related test files. It ran without the `flutter_lints` rules, and did not check the screens.
- Nothing was tried on a phone.
