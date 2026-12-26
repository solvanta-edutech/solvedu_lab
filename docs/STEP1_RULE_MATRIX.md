# Step 1: test matrix for the transfer rules

**Superseded on 26 December 2026 by `STAGE1_RULE_MATRIX.md`.** Kept as the record of Step 1.

Written before the implementation. It says what each route does today, what it should do after Step 1, and why. "Same" means that nothing changes.

## Kinds of verdict

| Verdict | Meaning | Example |
| --- | --- | --- |
| Refused, impossible | It could not happen in a real laboratory | Pouring out of a stoppered flask |
| Refused, unsafe | It could happen, and a teacher would stop it | Propanone beside a lit burner |
| Refused, not modelled | The lab cannot work out the result, so it does nothing | A measured dose that would overflow |
| Allowed, with a consequence | It happens, and so does the consequence | A tipped glass runs over |
| Allowed, with a caution | It happens, and the lab says what the risk is | Glass taken past its rated temperature jump |

A check never changes anything. Reporting a refusal (note, log, safety slip) is separate from deciding it.

## Routes

| Id | Route |
| --- | --- |
| R1 | Bottle tipped by hand into a vessel |
| R2 | Fixed dose or scoop into a vessel |
| R3 | Pipette or cylinder filled from a bottle |
| R4 | Pipette or cylinder emptied into a vessel or the volumetric flask |
| R5 | Burette filled from a bottle |
| R6 | Burette into the conical flask, by tap or drop |
| R7 | Bottle or wash bottle into the volumetric flask |
| R8 | Solid weighed into the boat |
| R9 | Boat tipped into a vessel or the volumetric flask |
| R10 | Glass tipped into glass |
| R11 | Glass tipped into the sink or waste |
| R12 | Panel "Pour" button |
| R13 | Panel filter, decant, separating funnel, distil |
| R14 | Guided titration: pipette the acid |
| R15 | Guided titration: add indicator |

## 1. Protective equipment

Rule: the lab's existing policy (`features/lab_policy.ts`). Goggles and coat for every bench chemical; gloves too when the label carries a hazard statement.

Basis: the PPE field and GHS label of each inventory record, with their supplier safety sheets; and the general rule always to wear eye protection (RSC, *Interactive Lab Primer: working safely*).

| Routes | Today | After | Changed |
| --- | --- | --- | --- |
| R1, R2, R3, R5, R6, R14 | Refused, unsafe | Same | |
| R4 | Checked for a vessel, not for the volumetric flask | Refused, unsafe | Yes |
| R7, R8, R15 | Not checked | Refused, unsafe | Yes |
| R9, R10, R11, R12, R13 | Not checked | Refused, unsafe, without goggles and coat | Yes |

Limit: for a mixture in a vessel the lab does not know whether it still counts as hazardous after dilution, so gloves are not demanded there. No dilution threshold is invented.

## 2. Flammable substances and ignition sources

Rule: a flammable liquid is not opened, moved or poured while the Bunsen burner is lit.

Basis: P210 on each label (GHS02, liquids), and CLEAPSS Student Safety Sheet 61: no naked flames.

What counts as flammable in a vessel is a mixture, so it is decided from measured data:

| Contents | Verdict beside a flame | Basis |
| --- | --- | --- |
| A separate layer of hexane, kerosene, ethyl ethanoate or neat propanone, one drop (0.05 cm³) or more | Refused, unsafe | It is the labelled liquid itself: P210 |
| Propanone in water, liquid at or above its flash point | Refused, unsafe | Measured closed-cup flash points: Janès and Chaineaux (INERIS, 2013), aidic.it/cet/13/31/158.pdf. 20 vol %: 3 °C. 10 vol %: 16 °C. 5 vol %: 29.5 °C |
| Propanone in water, below its flash point | Allowed, with a caution | The same data |
| Propanone below 5 vol % | Allowed, with a caution | Not measured, so not refused |
| Ethyl ethanoate, all dissolved | Allowed, with a caution | No flash-point data found, so not refused |

| Routes | Today | After | Changed |
| --- | --- | --- | --- |
| R1, R2, R4 (vessel), R6 | Refused, unsafe | Same | |
| R3, R5, R7, R15, R4 (volumetric flask) | Not checked | Refused, unsafe | Yes |
| R10, R11, R12, R13 | Not checked | By the table above | Yes |
| R8, R9 | Solids: not flammable liquids | Same | |

The only ignition source the lab knows is the lit burner. The hot plate is not treated as one: no surface-temperature rule was agreed.

## 3. Thermal shock

Finding: the lab breaks glass at a jump of 150 °C (borosilicate) or 70 °C (test tubes). **No source for these two numbers was found in the code, the data or the documents.** What makers publish is a rating the glass withstands, not a point at which it breaks:

| Glass | Rated jump | Source |
| --- | --- | --- |
| Borosilicate 3.3 (beaker, conical and volumetric flasks) | 100 °C | DURAN technical information, p. 206. It adds that wall thickness and shape matter |
| Soda glass (test tubes) | 30 °C | Hecht-Assistent data sheet 42775039, AR-Glas test tubes |

So nothing new is allowed to break glass.

| Routes | Today | After | Changed |
| --- | --- | --- | --- |
| R1, R2, R10, R12 | Breaks at 150 or 70 °C | Same; and a caution from the rated jump up to that point | Caution added |
| R4, R6, R7, R14 | Nothing | Allowed, with a caution at the rated jump. **Never breaks** | Caution added |
| R13 | Nothing | Same: the engine works out what arrives and when, not the lab | |

Open: whether to keep, change or remove the 150 and 70 °C limits. That needs evidence and a decision.

## 4. Stoppered vessels and unsuitable apparatus

Basis: nothing passes a closed stopper.

| Routes | Today | After | Changed |
| --- | --- | --- | --- |
| R10, R11 out of a stoppered vessel | Cannot be lifted | Same | |
| R12, R13 out of a stoppered vessel | Allowed | Refused, impossible | Yes |
| R1, R2, R4, R6, R9, R10, R12, R13, R14, R15 into a stoppered vessel | Allowed | Refused, impossible | Yes |
| Glass into the volumetric flask | Refused by the bridge | Same | |

## 5. Capacity and overflow

Basis: conservation of volume. No route may lose liquid without saying so.

| Routes | Today | After | Changed |
| --- | --- | --- | --- |
| R1, R10, R11, R12 (a stream) | Runs over; the spill is noted and counted | Same | |
| R13 | Runs over, or refused by the bridge for the funnel | Same | |
| R4, R6, R14 (a measured dose) | Refused; the liquid stays in the instrument | Same, asked through the one rule | |
| R2, R7, R15 (a fixed dose) | Refused by the bridge | Same | |

## 6. Chemical compatibility

| Rule | Routes | Today | After | Basis |
| --- | --- | --- | --- | --- |
| Sodium goes only into a wide vessel with 50 cm³ of water or more | R2 | Refused, unsafe | Same | Existing rule |
| The same | R9 | **Not checked: weighing it first avoids the rule** | Refused, unsafe | Existing rule |
| Strong oxidiser with an organic solvent: fire | R1, R2, R4, R9, R10, R12 | Nothing | Caution | Inventory records of nitric acid, potassium permanganate, propanone |
| Permanganate with hydrochloric acid: chlorine | the same | Nothing | Caution | Inventory record of 0.02 M potassium permanganate |
| Manganese(IV) oxide with concentrated hydrochloric acid: chlorine | R1, R2, R4 | Nothing | Caution | Inventory records of both |
| Iodine with ammonia: unstable compounds | the same | Nothing | Caution | Inventory record of iodine |

The four mixtures are cautions, not refusals. They are allowed today, no reaction is modelled for them, and whether a school lab should stop them is a question for the chemistry reviewer. A caution shows no product, colour or gas.

## Expected effect on what learners can do

New refusals: no goggles or coat on R4 (volumetric flask), R7 to R13 and R15; flammables beside a lit burner on R3, R5, R7, R10 to R13 and R15; anything through a stopper; weighed sodium into a narrow or dry vessel.

New refusals for missing gear, flames and sodium count as safety slips, exactly as they already do on the other routes. The mark scheme itself is not changed.

## Not covered by Step 1

- Pouring water or another safe liquid into an open vessel of solvent beside a flame.
- Lit splints and hot surfaces as ignition sources.
- What happens to a loaded cylinder that is put down, and to filter residue: Step 2.
- The nine practicals must pass unchanged, by drag and by hand.
