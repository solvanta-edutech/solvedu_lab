# The film on emptied glass: what was wrong, and how it is owned

Written before the correction, from the engine at commit `711fe12`. The results after it are at the end.

## The source of the duplicate

`recordUnrinsed` in `src/engine/chemistry.ts` (Stage 4 of the first lab, December 2026). When a vessel is emptied it writes down one drop's share (0.05 cm³) of what the vessel holds as its film. It takes nothing out of the vessel. `transfer` and `filter` in `src/engine/separation.ts` then move the whole contents out as well. `flushUnrinsed` later adds the film to whatever goes in next. So that share exists twice: once where it was poured, and once in the next contents.

Two smaller faults of the same kind:

- The film has solutes but no liquid. When it joins the next contents their volume does not change.
- Sediment that stays in the vessel is written into the film too.

The phone app has its own copy of the engine (`app/lib/engine/chem_engine.dart` and `separation.dart`) with the same fault. It was corrected afterwards: see `PHONE_FILM_CORRECTION.md`.

## How much, measured on 40 cm³ of copper(II) sulfate solution

| Operation | Copper from nowhere, mol | Share of the contents |
| --- | --- | --- |
| Poured out, all of it | 2.5e-5 | 0.125 % |
| Poured out, over the brim of the receiver | 2.5e-5 | 0.125 % |
| Poured out fast, the last of it splashing | 2.5e-5 | 0.125 % |
| Poured away, all of it | 2.5e-5 | 0.125 % |
| Filtered | 2.5e-5 | 0.125 % |
| All of it drawn into a pipette | 2.5e-5 | 0.125 % |
| Poured out in part; decanted; lower layer run off; distilled; washed; solids tipped out | 0 | 0 |

It adds up. 40 cm³ of acid poured to and fro 40 times ends with 0.04205 mol from 0.04000: 5.1 % more acid than was put in.

## Who owns the film

1. The film is a place, with one owner: the engine, in the vessel it clings to (`unrinsed` for its substances, `film` for its liquid and any indicator).
2. When a vessel is emptied, 0.05 cm³ of its liquid stays on the glass, with that share of everything dissolved or suspended in it. If there is less than that, all of it stays. **It is taken out of what leaves.**
3. Sediment that stays in the vessel is not part of the film.
4. What lands, what is spilt and what is on a filter paper come from the rest. The film, what landed, what was lost and what stayed add up to what was there.
5. The next liquid to go in takes the film with it: substances, liquid and indicator, once. The film brings no heat of its own.
6. A solid alone does not take the film up. It waits for liquid.
7. Washing takes the film with it. After a rinse that leaves less than a millionth of a mole, it goes down the drain with the washings, as before.
8. A measuring instrument is calibrated for what it delivers, so what a pipette leaves inside itself is already allowed for. It delivers its volume in full. To draw a vessel's last drop is not possible: the film stays.

The 0.05 cm³ is the engine's old figure and is not changed. No source for it is recorded. It is a provisional assumption, not a measurement: see `FILM_VOLUME_SOURCE.md`.

## What it touches

- **Engine:** `transfer` (pouring, pouring away, drawing up), `filter`, and everything that puts liquid into glass emptied before.
- **Not touched:** equations, constants, rates, temperatures of reaction, equilibria, decanting, layers, distilling, centrifuging.
- **Experiments:** any in which glass is poured empty or filtered from. As scripted for the numerical check, none of the nine practicals does either.
- **Mixtures and separations (3,738):** the filtrations.

# After the correction

Results model `2026.12-s2` (was `2026.12-s1`). A lab saved under the old model isn't carried on, because its numbers would mix the two.

## Copper from nowhere, measured again on 40 cm³

Nothing, for every row of the table above. 40 pours of acid to and fro end with 0.04000 mol from 0.04000, and 40 cm³ from 40 cm³.

## What changes, and by how much

| What you do | Before | Now |
| --- | --- | --- |
| Pour 40 cm³ out, all of it, into a vessel with room | 40 cm³ lands | 39.95 cm³ lands; 0.05 stays on the glass |
| The same into a full or nearly full vessel | 40 cm³ less the room runs over | 0.05 cm³ less runs over |
| The same fast, with splashing | the last of it splashes | 0.05 cm³ less splashes |
| Pour it all away | 40 cm³ goes down | 39.95 cm³ goes down |
| Filter 40 cm³ | 39 cm³ filtrate, 1 in the paper | 38.95 cm³ filtrate, 1 in the paper, 0.05 on the glass |
| Put 10 cm³ into glass emptied without rinsing | 10 cm³, with the trace | 10.05 cm³, with the same trace |
| Put a solid alone into such glass | the solid takes the trace | the trace stays on the glass until liquid goes in |
| Fill such glass to the brim | it takes its full volume | 0.05 cm³ less fits |
| Draw a vessel's last drop into a pipette | allowed | refused, with the reason |
| Pour out in part; decant; run off a layer; distil; wash; centrifuge | | no change |

A learner's own practical changes in these ways only if they empty glass without rinsing it, or filter. Then a volume or amount moves by at most one 0.05 cm³ film for each emptying.

Every number that moved in the 3,738 comparisons is in `FILM_CHANGED_RESULTS.md`: the 42 filtrations.

## Tests that expected the old figures

Each was looked at by itself. None was removed or loosened to pass.

| Test | What it held | Now |
| --- | --- | --- |
| `conservation`: pouring, 5 cases | 0.05 cm³ more ran over or landed | the corrected figures, and it checks the film as well |
| `conservation`: 1,000 random transfers | it wiped the films off, because they were extra | the films are in the sum, and it still comes out even |
| `conservation`, `separation`, `bridge`: filtering | 0.05 cm³ more filtrate or overflow | the corrected figures |
| `bridge`: 3,000 random operations | allowed the film to appear from nowhere when it was taken up | allows nothing to appear |
| `bridge-equivalence`: old lab against new | the old lab's sums, without the film | the same sums with it |
| `consequences`: traces, and one shared scenario | 10 cm³ after adding 10 | 10.05 cm³ |
| `materials`: "says what the engine counts twice" | that the double count is reported | replaced by `film.test.ts`: there is none |
| `session`: the golden run | model `2026.12-s1` | only the label is new; every number is the same |

The shared scenario (`contamination-after-filter` in `fixtures/scenarios/consequences.json`) is also read by the phone app's tests. It was left as it was at first, and the web test stated the corrected figures itself. The phone app's engine now has the same correction, so the file holds the corrected figures and both read them. `PHONE_FILM_CORRECTION.md` compares the two engines.

## Found on the way, and not changed

- Glass that was poured empty (not filtered or rinsed) still lists its indicator, so what goes in next shows the indicator's full colour, though only a trace is there. The amounts are right; the colour is not. It was so before.
- No source is recorded for the 0.05 cm³.
