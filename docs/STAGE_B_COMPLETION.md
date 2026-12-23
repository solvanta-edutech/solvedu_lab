# Stage B completion report

23 December 2026. Results model `2026.12-b5`.

Stage B is complete except for three things that need people or a device: the test on a reference Android phone, the chemistry review, and a trial on a real touchpad. None of them has been done.

## What was built

| Part | Result | Notes |
|---|---|---|
| B1 | One controller owns every mouse, touch and pen gesture | `STAGE_B1_INPUT.md` |
| B2 | Bottles and glassware stay in the hand, and are opened, tipped and poured by mouse or touchpad without buttons | `STAGE_B2_HANDLING.md` |
| B3 | Vessels are data, and one checked bridge is the only way into the chemistry engine | `STAGE_B3_VESSELS.md` |
| B4 | Liquid is conserved in every transfer, and undo brings back the whole bench | `STAGE_B4_CONSERVATION.md` |
| B5 | One clock, seeded chance, a journal that replays to the same result, and action records | `STAGE_B5_REPLAY.md` |
| B6 | The checks and measurements below | this page |

## Checks

Run on the B5 build. Drawing was done in software, in desktop Chrome.

| Suite | Covers | Passed |
|---|---|---|
| Unit tests | Engine, registry, bridge, conservation, replay | 788 of 788 |
| `gestures.py` | Who owns each gesture: mouse and touch | 23 of 23 |
| `holding.py` | Holding, tipping, opening: mouse, wheel, keys and touch | 22 of 22 |
| `practicals.py`, press and drag | The 9 practicals, walking, Tidy Bench | 18 of 18 |
| `practicals.py`, by hand | The same with bottles and glassware held | 18 of 18 |
| `vessels.py` | The seven vessels, bad operations, an eighth vessel | 5 of 5 |
| `undo.py` | Undo of the whole bench, refilling, spills | 9 of 9 |
| `replay.py` | Real sessions played back | 4 of 4 |

Eight of the browser tests use touch alone, sent as real touch events to a phone-sized window of desktop Chrome. That tests the lab's handling of fingers. It is not a test on a phone.

One test, the press-and-drag titration, has failed now and then in earlier runs and passed when run again. The test tool misses a card that redraws about once a second. It passed in this run.

## Measurements

From `tests/browser/profile.py`, phone-sized window, with seven vessels in use, reactions running and three heaters out. The machine has two processor cores and no graphics chip.

| Measured | Full speed | Slowed 4× | Slowed 6× |
|---|---|---|---|
| One tick of the simulation (20 a second) | 0.04 ms | 0.23 ms | 0.32 ms |
| The lab's own work per frame, without drawing | 0.8 ms | 2.6 ms | 3.8 ms |

| Measured | Value |
|---|---|
| Draw calls and triangles in one frame, opening view | 439 and 172,000 |
| Script | 1.4 MB (0.4 MB compressed) |
| Chemical data (JSON), before compression | 6.4 MB |
| Session record of a 40-minute lesson, a drop every second | 122 kB |
| Time to replay that lesson | 1.8 s |
| Extra memory after it | under 1 MB |

- The chemistry is a small part of the work. On a phone the drawing is more likely to set the frame rate, with 439 draw calls. That is a guess until a phone is measured.
- The chemical data is the largest download, which matters on a slow connection.
- Frame rate is not reported, because drawing in software says nothing about a phone.
- No limits have been set. The brief asks for figures from the reference phone first.

## Not done

1. **Reference Android phone.** No model has been named and no phone was tested. Still to measure: frame rate, loading time, memory, heat over a lesson, and whether fingers can hold, tip and tap comfortably.
2. **Chemistry review.** The 19 reactions are "modelled". Passing tests show that the program does what it was written to do, not that the science is right.
3. **A real touchpad, Safari and Firefox.**

## Limits carried forward

- The phone app's own older 2D engine still has the faults B4 corrected. Stage B leaves the app alone. The 3D lab inside the app has the corrections.
- Boiling a mixture takes the water before propanone. This is for the reviewer.
- Many portions of urea in a drop of liquid cool it below absolute zero. This is a fault in the heat model.
- Undo does not cover where things stand, heater settings or broken glass.
- A vessel emptied without rinsing keeps one drop that was not taken from what was poured out.
- A pipette or cylinder can be filled from a closed bottle.
- Heaters move only by dragging, and Tidy Bench and heaters do not know an added vessel.
- There is no save button yet. Snapshots and replay are the foundation for one.

## Next

Stage C, the assembly system, has not been started and needs its own approval.
