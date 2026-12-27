# Stage 2: where all the material is

Every substance in the lab is somewhere, and the lab knows where. Moving, selecting or putting down a piece of equipment moves nothing that is in it.

## The parts

| File | What it does |
| --- | --- |
| `src/materials/ledger.ts` | The general ledger: materials, amounts, places, states, moves and changes. It knows no chemistry. |
| `src/materials/chemistry.ts` | What each substance is made of: atoms and charge. It works no reaction out. |
| `src/materials/bench.ts` | This lab: watches `ChemistryBridge`, and keeps what is outside the vessels. |
| `src/engine/bridge.ts` | Still the only way into the engine. It now tells a watcher what each operation changed. |
| `src/engine/session.ts` | Holds the material with the vessels: checkpoints, rollback, snapshot, journal, replay. |
| `src/features/saved-lab.ts` | Keeps the lab in this browser, to carry on after the page is closed. |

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

`stock`, `vessel`, `headspace`, `film`, `instrument`, `boat`, `paper`, `stream`, `drain`, `spill`, `air`. Three more say what is not ordinary:

- `opening`: what was there before the record began.
- `surplus`: counted twice by the engine (see below).
- `unexplained`: nothing should ever be here. The tests fail if anything is.

Only `stock`, `air` and these three may give more than they were given, and each says why.

## One new route

R16, `tool-drain`: a pipette or cylinder is emptied into the sink or the waste container. It asks the same two questions as every route (is it possible, is it dangerous), and is judged like any other disposal.

## Undo, replay, saving

- **Undo** puts back the vessels of the step, everything outside the vessels, and the ledger. If something was moved between those vessels and another since, the other goes back too. What went on by itself elsewhere stays.
- **Replay** plays every operation again, material included, and ends the same.
- **Saving** is every 10 s and when the page is left. The next visit offers to carry on. A test is never kept.

## Other subjects

A subject is a `Domain`: a function from a name to what it is made of. The tests use the same ledger, unchanged, for energy in a battery (joules are conserved), a robot built from parts (parts are conserved) and yeast cells on a dish. A new kind of place is one entry in `PLACES`, and equipment that keeps its own contents is a `Holder`.

## Known limits

1. **The film is counted twice.** Glass poured empty keeps a film of 0.05 cm³. The engine counts it with what was poured, and again on the glass. So each time a vessel is poured empty, up to 0.05 cm³ of its contents appears from nowhere. The ledger books it to `surplus`. It does not happen in any of the nine practicals as tested. Correcting it would change results, so it waits for approval.
2. **Bottles do not run out.** Each is declared endless, with the reason. A bottle that runs out is supported and tested, but none is set so.
3. **Water is worked out from volume**, at 1 g for each cm³, as the engine does. For a neat organic liquid it can come out a little below nothing, because the recorded amounts are rounded.
4. **Nothing dries at room temperature.** Only boiling makes vapour. A spill or a wet paper stays wet.
5. **Spills do not react or spread.** A puddle marks the place. Its size means nothing.
6. **Nothing reacts in a pipette or a cylinder.** Contents stay as they were drawn.
7. **Glass does not break.** `breakGlass` moves the contents to a spill where the glass lies, and is tested, but nothing calls it: there is no impact model.
8. **Seven substances are followed by name and not by atoms** if they have no formula: kerosene, starch, eriochrome black T, EDTA, and the three indicators' dyes.
9. **Undo does not cover** where things stand, heater settings or clothing. **Saving does not bring back** undo steps, the camera, the pH calibration or the stopwatch.
