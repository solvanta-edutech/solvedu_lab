# Where the 0.05 cm³ film comes from

The question: when glass is emptied without rinsing, the engine leaves 0.05 cm³ on it. Is that a measured volume, a sourced specification of the apparatus, or an assumption?

## Verdict

**It is a provisional simulation assumption.** It is not a measured residual volume and not an apparatus specification. Nobody recorded a source when it was introduced, and none was found for it since.

- The number is one drop, borrowed. The engine already had `DROP_ML = 0.05` for counting indicator drops. The film was written as "one drop" and took the same constant.
- One value for every vessel is not scientifically appropriate. A film depends on the wetted area, the height, the liquid and the draining time.
- For a 250 cm³ beaker or conical flask it is probably **too low**, by about 2 to 25 times. For a 20 cm³ test tube it is nearest to right: about right to 6 times too low. These are estimates.
- No published measurement was found for a beaker, a conical flask or a test tube. Published measurements were found for cylinders, pipettes and a burette.
- **The number has not been changed.** It is now labelled as an assumption in the code, the data and the text learners read.

## History

| When | Commit | What happened | Reason given |
| --- | --- | --- | --- |
| 7 Dec 2026 | `22c53f3` (author "EduLabs") | First version. `DROP_ML = 0.05`, used only to count indicator drops | none |
| 8 Dec 2026 | `14e278d` (author "Claude") | `dropCm3: 0.05` for the burette in `instruments.json` | "EduLabs display value … not measured" |
| 12 Dec 2026 | `b999b73` (author "lesleyadjetey") | Contamination carry-over. `recordUnrinsed` uses `DROP_ML` as the film | none. The other limits added then are labelled teaching values; this one is not mentioned |
| 27 Dec 2026 | `33479cf` | The film is taken out of what is poured, and has its own liquid | value kept; "No source for it is recorded" |

So the same 0.05 stood for two different things: a drop that falls from a tip, and a film that stays on a wall. Nothing in physics makes them equal.

## What it applies to

| Glass | Film in the lab? |
| --- | --- |
| Beaker, conical flask, test tubes, and any vessel type added later | Yes, 0.05 cm³ each time it is poured empty, poured away or filtered from. If less than that is there, all of it stays |
| Volumetric flask | The rule would apply, but the lab never pours it empty. A pipette cannot take its last 0.05 cm³. Emptying it washes it |
| Pipette | None. It delivers its volume in full. That is right in principle: its calibration allows for the film |
| Burette | None. It has its own model. Also right in principle |
| Measuring cylinder | None: it delivers all it holds. **That is not right for a real cylinder**, which is marked for what it contains. See the measurements below |
| Weighing boat | None. The lab says that it is rinsed in |

Pouring out in part, decanting, running off a layer, distilling and centrifuging leave no film. Decanting leaves 0.3 cm³, distilling 2 cm³ and a filter paper 1 cm³. Those are separate values, already labelled as display values in `separation.json`.

## What has been published

**Measured, and read for this note.** Osborne and Veazey, *The testing of glass volumetric apparatus*, Bulletin of the Bureau of Standards 4, 1908: <https://nvlpubs.nist.gov/nistpubs/bulletin/04/nbsbulletinv4n4p553_A2b.pdf>.

They weighed cylinders dry, then again after filling, emptying and one minute of draining (Table VIII). The paper gives percentages; the volumes here are worked out from them.

| Cylinder, cm³ | Left behind, % | Left behind, cm³ |
| --- | --- | --- |
| 10 | 0.35 | 0.035 |
| 25 | 0.35 | 0.09 |
| 50 | 0.20 | 0.10 |
| 100 | 0.17 | 0.17 |
| 250 | 0.12 | 0.30 |

The same paper repeats W. Schloesser's figures of 1907 for water left after outflow at about 21 °C (Table VII): 0.061 cm³ in a 10 cm³ pipette, 0.216 in a 100 cm³ pipette, 0.191 in a 50 cm³ burette.

Two things follow. What stays grows with the size of the glass. And it does not grow in proportion, so a fixed percentage would be wrong too.

**Specifications and procedures, read.** They name a draining time but give no film volume.

- NBSIR 74-461: a flask "to deliver" is emptied over 30 s and drained for another 30 s. <https://nvlpubs.nist.gov/nistpubs/Legacy/IR/nbsir74-461.pdf>
- BRAND, *Volumetric Measurement in the Laboratory*: a cylinder marked "to contain" delivers less than its mark by about its error limit, if held tilted for 30 s more. Pipettes and burettes are adjusted for the film that stays. (Link in the source list.)

**Theory, read.** Concus, *On the liquid film remaining in a draining circular cylindrical vessel*, 1970: the film first laid down grows with (viscosity × speed)^(2/3), and depends only weakly on surface tension in a wide vessel. <https://escholarship.org/content/qt0zm4q14c/qt0zm4q14c.pdf>

**Not read.** H. Jeffreys, *The draining of a vertical plate*, 1930 (<https://doi.org/10.1017/S0305004100015437>): only its opening lines were seen. Schloesser's own papers were not seen. The texts of ISO 384, 648, 1042 and 4788 and ASTM E542 and E694 were not opened, so nothing here rests on them.

## ESTIMATE of the film, by vessel

**These are calculated, not measured.** For a clean wall fully wetted by water and draining under its own weight:

    h(z, t) = sqrt( μ z / (ρ g t) )      mean over the length L = (2/3) sqrt( μ L / (ρ g t) )
    film volume = wetted area × mean thickness

z is the distance down from the top, t the draining time. The law follows from laminar flow in a thin layer, ∂h/∂t + (ρg/μ) h² ∂h/∂z = 0; it is known as Jeffreys' solution. Inputs: μ = 1.00 mPa s, ρ = 998 kg/m³, g = 9.81 m/s². Shapes are the lab's own 3D models. The volumetric flask is taken as a ball of radius 39 mm with a neck of radius 7 mm. The base is counted as wall.

| Vessel | Inside area, cm² | Length L, mm | All wetted, 5 s, cm³ | 30 s | 60 s | 0.05 cm³ against 30 s |
| --- | --- | --- | --- | --- | --- | --- |
| Test tube, 20 cm³ | 74 | 153 | 0.28 | 0.11 | 0.08 | half |
| Beaker, 250 cm³ | 247 | 125 | 0.83 | 0.34 | 0.24 | a seventh |
| Conical flask, 250 cm³ | 298 | 180 | 1.20 | 0.49 | 0.35 | a tenth |
| Volumetric flask, 250 cm³ | 252 | 258 | 1.22 | 0.50 | 0.35 | a tenth |

**Part-filled glass has less.** Counting only the area that a small portion covers, at 30 s: about 0.09 cm³ for 40 cm³ in the beaker, 0.13 for 40 cm³ in the conical flask, 0.04 for 10 cm³ in a test tube. Pouring wets more than that, so these are low.

**Check against the measurements.** For cylinders five times as long as wide, the same sum at 60 s gives 0.02, 0.05, 0.09, 0.16 and 0.34 cm³. The Bureau measured 0.035, 0.09, 0.10, 0.17 and 0.30. It agrees within a factor of about two, and best for the larger sizes. This does not prove the beaker and flask figures.

What the estimate leaves out: the drop at the lip (perhaps another 0.05), a tilted rather than upright wall, corners, the spout, and dirty glass, on which water gathers in beads and more or less may stay.

**Other liquids.** The film goes as the square root of (viscosity ÷ density). With rough textbook values, not looked up for this note, against water at 20 °C: propanone and hexane 0.6 to 0.7 times, water at 60 °C 0.7, ethanol 1.2, concentrated sulfuric acid about 4, glycerol about 30. Surface tension hardly changes a draining film, but it decides whether the liquid spreads or beads. Propanone and hexane also evaporate. The lab uses 0.05 for all of them.

## What would change if the number changed

Run on temporary copies of the engine with only this number altered.

| | 0 | **0.05** | 0.2 | 0.5 | 1.0 |
| --- | --- | --- | --- | --- | --- |
| Old solution in the refill, beaker 40 then 40 cm³ | 0 % | **0.12 %** | 0.50 % | 1.2 % | 2.4 % |
| The same, test tube 10 then 10 cm³ | 0 % | **0.50 %** | 2.0 % | 4.8 % | 9.1 % |
| pH of 25 cm³ of water put in after 0.1 M HCl | 7.0 | **3.7** | 3.1 | 2.7 | 2.4 |
| 10 cm³ rinses until the lab calls it clean: 0.1 M HCl | 0 | **1** | 1 | 2 | 3 |
| The same: copper sulfate from the shelf | 0 | **1** | 2 | 3 | 3 |
| The same: concentrated HCl | 0 | **2** | 3 | 4 | 5 |
| Filtrate from 40 cm³, cm³ | 39 | **38.95** | 38.8 | 38.5 | 38 |
| Filtrate from 2 cm³, cm³ | 1 | **0.95** | 0.8 | 0.5 | 0 |
| Precipitate that reaches the paper | 100 % | **99.9 %** | 99.6 % | 98.9 % | 97.9 % |
| Least that must be there to draw 25 cm³ | 25 | **25.05** | 25.2 | 25.5 | 26 |

- **The nine practicals, as scripted, do not change at all.** Their results are identical at all five values, because none of them empties glass and uses it again, or filters. A learner who reuses glass without rinsing it will see a change.
- Nothing is made or lost at any value: 40 pours to and fro keep 40 cm³ in all.
- "Clean" means that less than 1e-6 mol is left. A larger film means more rinses for the same rule. At 0.05 one rinse is often enough, which may teach learners to rinse too little.
- Test tubes feel a change most, because they hold least. One large value for every vessel would be wrong for them.
- A change alters recorded results. The results model's version would have to move, older saved labs could not be carried on, and tests and the phone app would need the same change.

**Uses of 0.05 that are not the film and must not follow it:** indicator drops (`DROP_ML`; drop counts in `main.ts`, `panel.ts` and the phone app's `lab_screen.dart`), the burette drop (`dropCm3`), the smallest amount of solvent that is judged for danger (`hazards.ts`), "is there anything to pour" and spill limits in `main.ts`, the mark on the volumetric flask, burette reading, marking, and the 0.05 s clock tick. Before this note, changing `DROP_ML` would have changed the indicator count along with the film.

**Uses that do follow it:** `leaveFilm` (pouring empty, pouring away, filtering) and the refusal to draw a vessel's last drop. `forgetFilm` in `bridge.ts` has a separate 0.05 for "the glass is empty"; look at it if the film changes.

## Choices for the owner

1. **Keep 0.05 as a labelled assumption.** Nothing changes. It understates what an unrinsed beaker or flask carries over.
2. **One value for each kind of vessel, once measured.** The right shape for the model. A field on the vessel type would hold it.
3. **Calculate it from shape, liquid and time.** The most general, and it suits a lab built from general laws. It needs checking by measurement first.

**Recommended: 1 now, then 2 from measurements.** Do not put the estimates above into the engine as if they were data. Option 3 can come later, tested against the measurements of 2.

### A measurement that a school could do

Needs a 0.01 g balance, water, a timer and a cloth.

1. Weigh the clean, dry vessel.
2. Fill it to a chosen volume. Pour it out as a learner would. Hold it tipped for 5 s and touch the lip to the receiver.
3. Dry the outside only. Weigh at once.
4. Film in cm³ = gain in g ÷ 0.998.
5. Do it ten times, drying the vessel each time. Then repeat with 30 s, and with a small and a large filling.
6. For test tubes, weigh all five together and divide by five: one film is near the limit of the balance.
7. Write down the vessel, filling, draining time, water temperature, mean and spread.

A 0.01 g balance reads to about 0.01 cm³. That is a fifth of the present value, but only a few per cent of the film expected in a beaker.

## Where it is labelled

- `src/data/instruments.json`, `apparatus.film`: `residualCm3`, a `status` of "provisional simulation assumption", and a `_basis`. This is the one place that holds the number for the web lab. It is copied into the phone app's data by the generator.
- `src/engine/chemistry.ts`: `FILM_ML` for the film, separate from `DROP_ML` for a drop.
- `src/engine/events.ts`: the learner is told that the figure is an assumption.
- `app/lib/engine/chem_engine.dart` and `events.dart`: the phone app's engine has the same two names, and says the same to the learner.
- Help and settings, "What this lab assumes": the figure for each kind of vessel, and whether it is assumed or measured.

## Putting a measurement in

The project owner decided on 27 December 2026 to keep 0.05 cm³ as a provisional assumption until vessels have been weighed. The estimates above are not to be used as data.

A measurement is one entry in `src/data/residual-volumes.json`, under the id of the vessel type. It must say its basis (`measured` or `published`) and its source. A measurement needs at least 3 readings and their spread. An entry that is not sound is refused when the lab starts.

Nothing else changes. The engine takes that much out of what leaves, and the material ledger follows what the engine did. Vessel types without an entry keep the provisional figure.

A session keeps the figures that it began with. So a new measurement never alters a lab that was saved, or how an old one plays back.

The phone app's 2D bench has one figure for every vessel. It never pours, so it does not need more.

## Source list

- <https://nvlpubs.nist.gov/nistpubs/bulletin/04/nbsbulletinv4n4p553_A2b.pdf>
- <https://nvlpubs.nist.gov/nistpubs/Legacy/IR/nbsir74-461.pdf>
- <https://www.brand.de/brand/contentserv_data/Context/BRAND%20GMBH%20%2B%20CO%20KG/Dokumente/Produkte/Broschuere/volumetric_measurement_EN.pdf>
- <https://escholarship.org/content/qt0zm4q14c/qt0zm4q14c.pdf>
