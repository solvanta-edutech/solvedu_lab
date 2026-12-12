# Phase 0 audit — making outcomes emerge from state

Date: 2026-12-11 · Commit: `9ec473c` · Read-only audit of `src/engine/*`, `src/data/*.json`,
`app/lib/engine/*` before any engine change.

## 1. How a reaction is matched and applied today

**Matching** (`src/engine/chemistry.ts` → `step(v, data, dt, t)`): every tick, the engine loops
over *all* entries in `reactions.json`. A reaction "matches" when every reactant species is present
in `v.species` with amount > 1e-9 mol. There is no separate matcher; presence *is* the match.

**Applying**: the extent (mol of reaction) is limited by the limiting reagent
(`maxExtent = min(amount / coefficient)`):

- `mode: "instant"` → `extent = maxExtent`: **completes entirely within one tick**
  (neutralisation, precipitation, dissolving).
- `mode: "surface"` → `extent = min(maxExtent, rateK × Π[aqueous concentrations] × dt)`, with the
  Arrhenius temperature factor and optional autocatalysis. Already genuinely time-stepped.

Reactants are decremented with a `max(0, …)` guard; products are added; gases go to
`gasRate` (mol/s for this tick) instead of `species` (except CO₂ escaping the carbonate solver,
which removes it from `species`). Reaction enthalpy warms the liquid in the same tick.

`noReaction` pairs are **not** consulted during `step()` — they only drive the
"no verified data for X with Y" warning at pour time (`warnIfUnsupported`).

**Dart mirror**: `app/lib/engine/chem_engine.dart` is a line-for-line port (`step`, `rateConstant`,
`arrhenius`, `heatStep`, `_equilibrateCarbonate`, `pH`, `readings`), fed by generated data blocks.

## 2. How time is handled

- `main.ts` runs a fixed timestep: `SIM_DT = 0.05` s (20 ticks per simulated second) inside a
  `requestAnimationFrame` accumulator; `t` is session sim-seconds.
- `step(v, data, dt, t)` is pure and manually steppable — the existing tests already call it
  tick-by-tick.
- **No `Date.now` / `Math.random` in either engine.** Randomness exists only in `instruments`
  (session-seeded) and in `scene/lab.ts` (visual bubbles only). The engines are deterministic today.

## 3. Where each quantity is computed

| Quantity | Where | How |
|---|---|---|
| Heat | `step()` (reaction enthalpy), `heatStep()` | power in (hot plate/Bunsen), bath time constant, Newton cooling τ=180 s, boiling at 100 °C with evaporation (2260 J/g) |
| Gas | `step()`, `equilibrateCarbonate()` | `gasRate` = extent×coeff/dt; `lastGasAt` feeds the 5 s splint/limewater window; CO₂ escapes above saturation |
| Colour | `readings()` | concentration-weighted blend of `colours` entries (minM → fullM), then indicator range by pH, then precipitate tint |
| pH | `pH()` | strong H⁺/OH⁻ per volume; `eqPH` from a bisection solver for the carbonate system; `NaN` while an unmodelled substance is present |
| Precipitate | `readings().solids` | just the moles of `(s)` species; `separation.ts` filters/centrifuges/pours with a static `settledSolids` list |

## 4. What is already dynamic vs static/instantaneous

**Already dynamic:** surface-mode rates (concentration, Arrhenius temperature, autocatalysis),
heat in/out, boiling and evaporation, colour that fades on dilution, pH from amounts and volume,
carbonate equilibrium with two end points, per-tick gas rates, two independent working vessels,
indicator-drop and overflow warnings, seeded instrument errors.

**Static or instantaneous (the gaps):**

1. `mode: "instant"` reactions finish in a single tick — no progress, no observable duration.
2. No cumulative per-reaction progress state anywhere (nothing to inspect, explain or replay).
3. No particle form: `items.json` has no form field, so Mg powder and Mg ribbon behave identically.
4. No stirring factor in any rate.
5. Pouring is an instantaneous `addItem` — no pour rate, so no splash, spill or lost moles.
6. Container is always open — no pressure, ever.
7. Precipitate does not settle over time (only a `centrifuged` flag + separation operations).
8. No contamination carry-over from unrinsed apparatus; no hot-apparatus handling warning.
9. Gas tests use a fixed 5 s window from the last production, ignoring what is in the headspace.
10. Indicator colour snaps at a range boundary (fixed 0.85 blend, no interpolation).

## 5. Smallest set of changes to reach the target

| Stage | TS files | Dart mirrors | Data |
|---|---|---|---|
| 1 Time-stepped | `engine/types.ts` (+`Vessel.progress`), `engine/chemistry.ts` (progress accumulation, `fastForward()`), new `tests/tick.test.ts` + `tests/properties.test.ts` | `chem_engine.dart` (+progress, `fastForward`), new `app/test/tick_test.dart` | none |
| 2 Condition rates | `engine/types.ts` (`Item.form`, `Vessel.stirred`, `Vessel.forms`), `engine/chemistry.ts` (`rateConstant` gains `formFactor` + stir factor; `addItem` records forms) | `chem_engine.dart`, `lab_data.dart` (`LabItem.form` + hand-written bench items — bench items are *not* generated), `batch1_test.dart` (form parity) | optional `form` in `items.json` (mg=ribbon, caco3=chips, na2co3=powder); shared fixture `fixtures/scenarios/rates.json` run by Vitest **and** Flutter. *Amended as built:* per-reaction `formFactors` dropped — the per-form defaults suffice and it would have required editing the CI-checked generator without a local Python; `forms` tracks moles per form so mixed forms are amount-weighted. Gap noted: separation/pour moves solids between vessels without moving `forms` (Stage 4). |
| 3 Observations | `engine/chemistry.ts` (settling tick `settleStep`/`settleTau`, indicator colour interpolation in `readings`, precipitate label split cloudy/settled), `engine/separation.ts` (`moveFraction` leaves settled sediment behind when poured/decanted; centrifuge packs the pellet; filter clears the state) | `chem_engine.dart`, `separation.dart` (`settleTau` accessor; `separationJson` const regenerated byte-exact from the JSON) | `separation.json` `settle` block (τ per species: Cu(OH)₂ 60 s, Cu 45 s, S 300 s, default 120 s); shared fixture `fixtures/scenarios/observations.json` run by Vitest **and** Flutter. *Amended as built:* the enthalpy-spike candidate (§6 item 2) was left alone — boiling already clamps the liquid at 100 °C within the same tick, and spreading the heat over ticks would change existing test expectations; instrument precision and gas-rate-from-reaction were already dynamic, so no change was needed. Simplifications: settling is exponential and independent of particle size, depth and flocculation; a solid snaps to "fully settled" at 99 %; indicator colour blends over ±0.5 pH around each boundary while the label still flips exactly at it. |
| 4 Consequences | `engine/types.ts` (`Vessel.sealed`/`headGas`/`unrinsed`, `Readings.pressureAtm`), `engine/chemistry.ts` (`pressureAtm`, `seal`/`unseal`, end-of-tick `pressureStep` with burst check, `recordUnrinsed`/`flushUnrinsed`, `addItem` flush), `engine/separation.ts` (`transfer` rewrite: rate splash + room overflow + bench loss `loseFraction`, hot/thermal-shock warnings, `forms` move in `moveFraction`, filter/decant/centrifuge/distil/drain gain hot checks + contamination hooks), `main.ts`/`index.html` (pour-rate select, stopper toggle, pressure readout), `engine/recorder.ts` (`seal` action) | `chem_engine.dart` (Vessel fields/copy, `LabReadings.pressureAtm`, seal/unseal/pressure, `addItem` flush), `separation.dart` (mirror transfer/`_loseFraction`/forms/hot), `instruments.dart` (`apparatusSpec` accessor) | `instruments.json` new `apparatus` block (pour splash 4/12 cm³/s, hot 50/60/40 °C, burst 1.5 atm — EduLabs teaching values); shared fixture `fixtures/scenarios/consequences.json` run by Vitest **and** Flutter. *Amended as built:* Flutter gained engine + tests only — no pour/seal UI (the bench UI lives in `main.ts`); the beaker-cannot-be-stoppered check lives in the web UI, not the engine; steam pressure from boiling is not modelled (only gases actually given off, over a 1 atm air baseline) and the stopper always pops first as the safe failure; splash thresholds are teaching values; settled sediment is not scaled by bench loss (clamped by consumers). |
| 5 General rules | **new** `engine/rules.ts` (`classifyPair()` → `covered`/`no_reaction`/`predicts`/`not_simulated`; `warnIfUnsupported` in `engine/chemistry.ts` re-wired to it), `data/rules.json` | **new** `rules.dart` (hand-written `rulesJson` const + `classifyPair` mirror), `chem_engine.dart` (`_warnIfUnsupported` re-wired) | `rules.json` (activity series K…Au incl. Mn, cation–cation rule, inert-solids rule, 37 explicit pair rules — 24 reasoned no-reaction, 13 predicts — each with `_basis`); shared fixture `fixtures/scenarios/rules.json` run by Vitest **and** Flutter. *Amended as built:* rules classify pairs at **pour time** only — verified reactions/noReaction/equilibrium always win, then rules, then `not_simulated` (the unchanged plain "no verified data" warning); a rule never changes state, only states a verdict, and 5 pairs stay deliberately uncovered (Cu²⁺+I⁻, Cu²⁺+S₂O₃²⁻, CO₃²⁻+I₂, CO₃²⁻+Fe³⁺, S₂O₃²⁻+Fe³⁺); `rules.dart`'s const is guarded by a parity test in `rules_test.dart` because `gen_dart_data.py` does not know `rules.json`; instant-reaction competition order (§6 item 1) is **not** resolved by this stage — it stays `reactions.json` order. |
| 6 Explainability | **new** `engine/events.ts` (`EventType`, optional `type`/`ruleId`/`params` on `Observation`, `explain()`, ticked `EventLog`), `engine/chemistry.ts` + `engine/separation.ts` (`note()` now requires an `EventMeta`, every producer typed), `engine/types.ts` (`EventType`/`EventParams`/`EventMeta`), `engine/rules.ts` (`ruleBasis()`), `engine/recorder.ts` (additive `eventLog` export, version 0.4.0), `main.ts` (one `EventLog` per vessel, captured each tick), `ui/panel.ts` (`data-type`/`data-rule` + "why?" disclosure), `ui/immersive.ts` (toast uses the short message), **new** `scripts/timeline.ts` + `scripts/timeline-cli.mjs` (Node CLI, no new deps: Vite SSR loader) | `events.dart` (**new**: `explain()` + `EventLog`/`TickEvents`), `rules.dart` (`ruleBasis`), `chem_engine.dart` (`LabObservation.type/ruleId/params` with tolerant `fromJson`, `note({kind,type,ruleId,params})`), `separation.dart` (typed callsites), `instruments.dart` (`apparatusValue` dotted keys), `lab_session.dart` (additive `eventLog`), `lab_screen.dart` (why dialog, per-tick capture) | shared fixture `fixtures/scenarios/events.json` (8 runs, exact ordered `{type, ruleId, why}` goldens) run by Vitest **and** Flutter; npm script `timeline`. *Amended as built:* event fields are **optional** on `Observation`/defaulted in Dart, so pre-Stage-6 saved sessions load unchanged (no migration needed; additive `eventLog` likewise); the Node CLI needs no `tsx`/`ts-node` — `scripts/timeline-cli.mjs` boots Vite in middleware mode and `ssrLoadModule`s the pure-TS core, which Vitest tests directly; `npm` swallows leading `--flags`, so `every=N` is accepted as well (`node scripts/timeline-cli.mjs … --every 1 --json` for direct use); UI/system notes are `type: "system"`, `ruleId: "action.ui"`; the fixture asserts `type`/`ruleId`/`why` but not `text`, because the engines' stored text can differ in unit spelling (`cm³` vs `cm3` in older notes) while explanations are identical. |

Every stage also needs the shared cross-language fixture
(`fixtures/scenarios/*.json`) consumed by both `tests/` (Vitest) and `app/test/` (Flutter).

## 6. Scientific simplifications and likely errors noticed

1. **Instant-reaction ordering:** when two `instant` reactions compete for the same species
   (e.g. neutralisation H⁺+OH⁻ vs precipitation Cu²⁺+2OH⁻ in the same beaker), the winner is
   whichever appears first in `reactions.json`. Deterministic but chemically arbitrary — must be
   documented and, later, resolved by rules (Stage 5). *Stage 5 decision: the rules layer
   classifies pour-time pairs only; competition order inside one tick is unchanged (still
   `reactions.json` order) and remains a documented simplification.*
2. **Enthalpy spike:** an instant reaction dumps all its heat in one tick. In a small volume
   (1 mL) a neutralisation would compute a >100 °C jump. Realistically the heat should be spread
   over ticks or capped — a Stage 3 candidate.
3. **Surface rate ignores solid surface area** (no form field) and uses only aqueous
   concentration products; stirring is absent (Stage 2).
4. **"2× per 10 °C" is only approximate:** with Ea = 45 kJ/mol the Arrhenius factor is ≈2×/10 °C
   near 25 °C; with Ea = 80 kJ/mol it is ≈3×/10 °C. Fine scientifically, but docs must not claim
   an exact 2× rule.
5. **Ideal solutions:** activities = concentrations; heat of protonation ignored; pH of very
   dilute solutions snapped to 7. Already documented in code comments — keep in teacher docs.
6. **Weak acids (oxalic, KHP) and several organics are unmodelled** → pH reads `NaN`. Deliberate
   honesty; must stay visible in the docs as "not simulated", never silently approximated.
7. **Added liquid is always at 25 °C**, even when added to a hot mixture (mixing rule in
   `addItem`).
8. **Gas test window (5 s)** ignores accumulation in the headspace; a closed vessel (Stage 4)
   will need real gas moles to change this.
9. **Boiling can drive volume to 0 while solute moles remain** — the residue is invisible
   (no "solid left behind" observation yet).
10. **No shared TS/Dart fixture exists yet** — parity is currently enforced only by eyeballing
    mirrored tests. The fixture harness closes that gap. *(Resolved in Stages 2–6: every stage
    ships a `fixtures/scenarios/*.json` fixture run by both engines.)*
11. **Stage 6 — explanations are curated, not generated prose.** `explain()` maps a closed
    `EventType` (+ optional params) to written sentences and quotes data (`reactions.json`
    equation/ΔH, `rules.json` `_basis`, `separation.json` τ, `instruments.json` apparatus
    limits). It never derives a new chemical claim and never parses the event text; an event
    type it does not know falls back to the event's own `text`. Adding a new event type means
    updating `events.ts`, `events.dart` and the "every type explains" test.
12. **Stage 6 — the event stream is complete for engine events but not for raw UI state.** The
    Three.js scene still reads `Readings` for continuous quantities (colour, level, bubbles);
    the typed stream covers discrete events. UI/system notes are `type: "system"` with
    `ruleId: "action.ui"`; they explain to their own text unless a specific rule id is given.
13. **Stage 6 — log granularity.** `EventLog` records *new* observations when `capture()` runs
    (once per fixed 0.05 s tick in both apps), grouping them by tick index. It does not store
    separate per-tick readings; the CLI samples `Readings` on demand (`--every`). Undo rewinds
    the log so `replay()` always equals the vessel's visible observations, at the cost that a
    tick index after an undo is not a globally monotonic session clock.
14. **Stage 6 — save-format migration.** `Observation` gained optional `type`/`ruleId`/`params`
    and the session exports (web `Recorder`, Flutter `LabSession`) gained an additive
    `eventLog`; older saved sessions load with neutral defaults (`observation`/`engine`, empty
    log), so no destructive migration was required. Web export version moved 0.3.0 → 0.4.0.

## Gate check (per instructions)

- Does any proposed change break saved data? **No** — session exports contain the event log and
  notebook, not the `Vessel`; `structuredClone` undo copies new fields automatically.
- Does it break the 99 existing tests? **No** — `step()` semantics for `mode: "instant"` stay
  "completes within the tick it runs in"; new state (`progress`) is additive.

→ Proceeding to Stage 1.

**Assumption stated up front:** the brief allows "keep the old instant behaviour available (e.g. a
fast-forward or a large step)". Because the existing tests call `step()` directly and expect
instant reactions to complete in that call, I model *the tick itself as the fast-forward*:
`mode: "instant"` completes within one tick (unchanged), `mode: "surface"` advances per tick
(unchanged), and a new `fastForward(v, data, seconds, t)` helper advances many ticks at once for
tests, replay and UI flows. Making instant reactions multi-tick would break the 99 tests and is
therefore not done.
