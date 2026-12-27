# Stage 2: where all the material is

Every amount in the lab is in some place, and the lab knows which. Moving, selecting or putting down a piece of equipment moves nothing that is in it.

## What is guaranteed, and what is not

- **Atoms and charge** are checked for every substance with a recorded formula, through every reaction and every transfer in the tests.
- **Five substances have no recorded formula.** For them only the amount is followed (see "Followed by name"). So this is not complete atom-level conservation.
- **Water is worked out**, not read: the engine has no species for it. The hydrogen decides how much there is, so hydrogen is not an independent check. Oxygen, the other atoms and the charge are.
- **Heat is not in the ledger.** The engine has the temperatures.
- The tests show that the bookkeeping agrees with the engine. They do not show that the engine's chemistry is right: that needs a chemistry teacher's review.

## The parts

| File | What it does |
| --- | --- |
| `src/materials/ledger.ts` | The general ledger: materials, amounts, places, states, moves and changes. It knows no chemistry. |
| `src/materials/chemistry.ts` | What each substance is made of: atoms and charge. It works no reaction out. |
| `src/materials/bench.ts` | This lab: watches `ChemistryBridge`, and keeps what is outside the vessels. |
| `src/engine/bridge.ts` | Still the only way into the engine. It now tells a watcher what each operation changed. |
| `src/engine/session.ts` | Holds the material with the vessels: checkpoints, rollback, snapshot, journal, replay. |
| `src/engine/controls.ts` | How things are set: clothing, heaters, and what stands on them. Part of the session. |
| `src/data/supply.json` | Whether each bottle runs out, and why not. |
| `src/features/saved-lab.ts` | Keeps a lab for its own learner, to carry on later. |

## Who owns what

No amount has two owners.

- **The engine** owns what is in a vessel, the gas above it, and the film on unrinsed glass. The ledger reads these where they are.
- **`BenchMaterials`** owns what is in an instrument, the boat, or on its way through the air. The burette's level is the burette's own.
- **The ledger** owns the rest: drains, spills, filter papers, the air, and what has been taken from each bottle.

`ledger.audit()` reads every place afresh from its owner and adds up the atoms and charge. If anything was missed, the sum is not nothing.

## Moves and changes

A **move** takes an amount from one place to another. A **change** turns materials into others, and is refused unless every atom and the charge come out even.

The ledger never decides that something reacts. After each tick it reads how far each reaction went (`progress`, from the engine) and writes that down.

The engine has no species for water. The ledger works out how much water each change made or used from the hydrogen. The oxygen, the other atoms and the charge are then a real check.

## Places

`stock`, `vessel`, `headspace`, `film`, `instrument`, `boat`, `paper`, `stream`, `drain`, `spill`, `air`. Two more say what is not ordinary:

- `opening`: what was there before the record began.
- `unexplained`: nothing should ever be here. The tests fail if anything is.

Only `stock`, `air` and these two may give more than they were given, and each says why.

## Where everything came from

`ledger.sources()` lists every place that has given more than it was given, with the reason and the amounts. A test adds up the atoms from the sources and the atoms in the lab: they are the same. So nothing in the lab is new.

**Bottles.** Each of the 42 bottles has its own entry in `supply.json`. All are set as endless. That is a choice made for teaching, not a fact about a store. What each has given is counted and shown in the Green chemistry card. A bottle with no entry may not be taken from.

A bottle that runs out can be declared, and the ledger counts it. The app does not yet stop a learner pouring from an empty one, so none may be declared finite until it does. A test keeps it so.

## Followed by name

| Substance | Why it has no formula here | Counted in |
| --- | --- | --- |
| Kerosene | A petroleum fraction: a mixture | mol, as its record gives it |
| Starch | A polymer of no one size | mol, as its record gives it |
| Phenolphthalein, methyl orange, universal indicator | How much dye is in a drop is not recorded | drops |

For these five:

| Guarantee | Available? |
| --- | --- |
| The amount is always somewhere: moved, spilt, thrown away, undone, saved, replayed | Yes |
| None is made or lost | Yes: no reaction in the lab makes or uses one |
| Its atoms and charge are conserved | **No.** They are not known |
| Its mass can be given | **No** |
| It could be part of a reaction | **No.** The ledger refuses a change that makes something else of it |
| The liquid it comes in is right | **Partly.** An indicator's drop is counted as water, though some are in ethanol, and so is the water that starch is dissolved in |

`audit().byName` names those present, so a clean audit never says more than it checked.

There were seven. EDTA and eriochrome black T have formulas, with sources, in the lab's own inventory (CHEM-0034 and CHEM-0033), so they are now followed by their atoms.

## One new route

R16, `tool-drain`: a pipette or cylinder is emptied into the sink or the waste container. It asks the same two questions as every route (is it possible, is it dangerous), and is judged like any other disposal.

## Undo, replay, saving

- **Undo** puts back the vessels of the step, everything outside the vessels, the ledger, where equipment and bottles stood, heater settings and clothing. Changing any of these is a step of its own. The safety record is never undone. Time is not undone either: a beaker that a hot plate has warmed is still warm when the hot plate goes back to off.
  If something was moved between those vessels and another since, the other goes back too. What went on by itself elsewhere stays.
- **Replay** plays every operation again, material included, and ends the same.
- **Saving** is every 10 s and when the page is left. A test is never kept.

## Shared computers: whose lab it is

| Case | What happens |
| --- | --- |
| Nobody has given a name | The lab is kept in its own tab only, and goes when the tab is closed. The learner is told. |
| A learner chooses "Keep my lab" | They give a name and get a four-character code. Both are needed to open it again. |
| The next learner opens the page | They are told only that labs can be kept here. They never see whose, and none opens by itself. |
| The same tab is loaded again | It asks "Is this your lab?", or "Are you Ama?", and waits. |
| Nobody has touched the lab for 10 minutes | It asks whether this is still the same learner. |
| Two learners have the same name | The code tells them apart. |
| One lab is open in two tabs | The second does not write over the first, and says so. |
| A kept lab is not opened for 30 days | It is cleared away. The learner is told this when they keep it. |

The notebook belongs to the lab now. Before, everyone who used a browser shared one page of notes; what is still there is offered, not shown.

**The code is not security.** It stops accidents. Somebody who knows how can read what a browser keeps. Real privacy needs accounts on a server. A learner who leaves within 10 minutes without choosing "Next learner" also leaves their lab on the screen for whoever sits down.

## Other subjects

A subject is a `Domain`: a function from a name to what it is made of. The tests use the same ledger, unchanged, for energy in a battery (joules are conserved), a robot built from parts (parts are conserved) and yeast cells on a dish. A new kind of place is one entry in `PLACES`, and equipment that keeps its own contents is a `Holder`.

## Known limits

1. **Bottles do not run out.** See "Where everything came from".
2. **The phone app** still counts the film on emptied glass twice (`FILM_CORRECTION.md`). It is not to be changed without approval.
3. **Water is worked out from volume**, at 1 g for each cm³, as the engine does. For a neat organic liquid it can come out a little below nothing, because the recorded amounts are rounded.
4. **Nothing dries at room temperature.** Only boiling makes vapour. A spill or a wet paper stays wet.
5. **Spills do not react or spread.** A puddle marks the place. Its size means nothing.
6. **Nothing reacts in a pipette or a cylinder.** Contents stay as they were drawn.
7. **Glass does not break.** `breakGlass` moves the contents to a spill where the glass lies, and is tested, but nothing calls it: there is no impact model.
8. **Five substances are followed by name only.** See above.
9. **Saving does not bring back** undo steps, the camera, the pH calibration or the stopwatch.
10. **Collecting equipment and bottles from the stores is not an undo step.** They can be put back by hand.
11. **Washing water is not counted.** Rinsing sends what was in the glass down the drain; the rinsing water itself is not recorded.
