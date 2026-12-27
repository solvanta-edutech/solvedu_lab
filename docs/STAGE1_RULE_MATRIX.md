# Stage 1: permission, hazards and results

This replaces `STEP1_RULE_MATRIX.md`, which is kept as the record of Step 1. No chemist has approved anything here. Passing tests are not scientific approval.

## Three questions, three places

| Question | Where | What it may do |
| --- | --- | --- |
| Can it happen? | `src/interaction/transfer-rules.ts` | Refuse, only for what is impossible |
| Is it dangerous? | `src/interaction/hazards.ts`, `hazard-watch.ts` | Warn, and mark a safety slip. It never refuses |
| What comes of it? | The chemistry engine, through the ChemistryBridge | Work out the result, or show none |

An action that is not modelled and a result that is not modelled are different. If the action can be shown, it happens, the material is kept, and the lab says that the result is not simulated.

## Permission, on all 15 routes

| Situation | Answer |
| --- | --- |
| Into or out of a stoppered vessel | Refused: impossible |
| A measured volume that does not fit (R2, R4, R6, R7, R14, R15) | Allowed: it fills the vessel, the rest runs over, and both are counted |
| Everything else | Allowed |

The bridge still refuses what it always has: an empty vessel, a vessel into itself, glassware into the volumetric flask, a lower layer too big for the receiver, and numbers it cannot use.

## Hazards

| Hazard | When | Slip | Result shown | Basis |
| --- | --- | --- | --- | --- |
| Protective equipment | Goggles or coat missing on any route; gloves too when a labelled reagent is handled | Yes | Injury is not simulated | Reagent records; RSC Interactive Lab Primer |
| Flame, certain | Burner lit, and a flammable reagent moves, or a flammable mixture is in the source, the receiver, or any open vessel | Yes | Fire is not simulated | P210; propanone in water by Janès and Chaineaux (2013) |
| Flame, not known | A dilute or unmeasured mixture beside a lit burner | No | Fire is not simulated | No figure exists |
| Sodium | Sodium and water meet, whichever arrives, in a narrow neck or with less than 50 cm³ of water | Yes | Reaction, heat and hydrogen; not spitting or fire | Handling notes, P223. **The 50 cm³ has no source** |
| Sodium, dry or in a liquid with no water | It is put there | No | None | As above |
| Water into concentrated acid | Undiluted hydrochloric or nitric acid receives water | No | Heat of dilution is not simulated | Handling notes of both records |
| Four mixtures | As in Step 1, and now in separations too | No | None | Incompatibilities in the reagent records |
| Sudden change of temperature | From 100 °C, or 30 °C for soda glass | No | Cracking is not simulated | Makers' ratings: DURAN p. 206, Hecht-Assistent 42775039 |

New hazards that were never slips before (concentrated acid) do not count as slips until a reviewer has said they should.

## One slip for each danger

A danger is warned of, logged and counted when it begins. It goes on until its cause has gone: dressed, burner off, sodium used up, solvent gone. However many times the learner acts in it, it is one slip. When it has ended, the same thing again is a new one. A dose still falling keeps its danger alive until it lands. The mark schemes are unchanged.

## The water guard

A reaction runs only if everything it uses is there. The engine keeps no species for water, so `src/engine/water.ts` works out how much there is: the volume, less the organic liquids. Reagent amounts are recorded to 0.001 mol in 5 cm³, so up to about 2 % of a neat solvent's volume is rounding and does not count as water.

## Known limits

- Less than about 2 % of real water in a solvent cannot be told from rounding, and is treated as none.
- Ethanol in the indicators counts as water. It is a few drops.
- The lit burner is the only ignition source that is watched. Distance is not considered. A splint, a hot plate and hot glass are not.
- A solvent in a pipette, cylinder or burette is judged as it moves, not while it is held. Step 2 gives those places contents.
- What runs over is counted but has no place on the bench yet.
- The lab still refuses to let a vessel over 50 °C be lifted by hand, or a lit burner or hot plate be moved. These are not transfers, and were not changed.
- Dropped glass lands whole and keeps what it holds, with a warning and a slip. There is no impact model, so breaking is not simulated.
- The engine's own warning about hot liquid in a cold tube (60 °C into 40 °C) is a teaching value in `instruments.json`. It breaks nothing.
- The phone app's own engine has none of this.

## The 64 results that the water guard changed

3,738 mixtures and separations were run through the engine before and after. 3,674 are the same to the last digit. These 64 are not:

- **56: a solid put into a neat solvent** (propanone, hexane, ethyl ethanoate or kerosene), whichever went in first. It used to dissolve or react as if in water. Now it stays as it is.
- **8: sodium in 0.1 cm³ of water**, from methyl orange, phenolphthalein, universal indicator or Brady's reagent, whichever went in first. More sodium used to react than there was water for. Now 0.00173 mol reacts, and not 0.00211.

The full list, with the numbers before and after, is in `docs/STAGE1_CHANGED_RESULTS.md`.
