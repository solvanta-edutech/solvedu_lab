# EduLabs Chemistry Bench — visual/UX audit (v0.16)

This audit records the existing implementation before the visual and interaction refinement work.
It is deliberately about presentation and usability; the chemistry, practical and inventory systems
are working and are treated as the source of truth.

## What already works

- **Chemistry and simulation.** `src/engine/chemistry.ts`, `meters.ts`, `separation.ts`, `instruments.ts`,
  typed events and the ticked event log are tested and unchanged by this work.
- **Bench scene.** `src/scene/lab.ts` builds the detailed 0.25 m-scale bench: beaker, reagent shelf,
  stockroom bottle tray, burette rig, hot plate, tripod, water bath, probe models, tube rack and burner.
- **Walkable building.** `src/scene/world.ts` + `layout.ts` build the main lab, stockroom and equipment
  store, with first-person walking and tap-to-go routes.
- **Inventory.** `src/data/items.json` and `chemicals_inventory.json` drive the bench shelf, stockroom,
  safety sheet, labels and 3D bottle models. `apparatus.json` drives the equipment store.
- **Guided practicals.** `src/features/practicals.ts` and the Titration model/card provide the WAEC
  practical flow, assessment and report. Open Lab is the free-practice task.
- **Full-screen cards.** `src/ui/immersive.ts` turns the old side panel into floating cards and the
  dock into a backpack. `Panel`, `InstrumentPanel`, `Hud` and `TitrationPanel` remain functional.
- **Responsive baseline.** CSS has phone, tablet and desktop breakpoints, and the Flutter app embeds
  the same web lab.

## Problems to fix

1. **Composition.** The default bench view fills the frame with shelf and dark bench-top; the upper
   wall is blank and the room context is lost. Equipment is concentrated while the left side reads as
   unused space.
2. **Furniture and materials.** The bench is a single dark slab with no cabinet face, edge detail,
   splashback texture or believable light falloff. Bottles sit without contact shadows.
3. **Navigation.** Only "Walk around" and a hidden backpack are visible. There is no compact app bar,
   workspace switch, inventory opener, camera presets or help access.
4. **Inventory discovery.** Chemicals are split between the Reagents card and a small stockroom
   `<details>` block; equipment is only available by walking to the store or using the Measure card.
   There is no one place to search/filter both databases.
5. **Selected-object context.** Selecting a bottle opens the full Reagents card, but there is no
   persistent compact selection strip with name, formula, hazard and immediate actions.
6. **Bottom controls.** The game-style hint strip is small and mixes keys, touch hints and status.
   A contextual control bar should do more and say less.
7. **Camera.** OrbitControls works, but there is no overview/glassware/overhead/focus preset and the
   initial view does not show the room or the working surface clearly.
8. **Interaction polish.** Selection is a thin ring; there is no focus action for the selected object,
   no way to rotate it to read its label, and no quick return-to-storage action outside the cards.
9. **Responsive crowding.** On phones the guide, readout, dock, toast and hand strip all compete for
   the lower half of the screen. The new controls must collapse rather than stack.

## Refinement plan

- Add a compact lab app bar (brand, Open Lab / WAEC context, Inventory, Practicals, Walk, camera
  presets, Help/Settings) while keeping the existing 3D scene underneath.
- Improve the bench set inside `LabScene`: tiled splashback, wall panels, window, safety board,
  cabinet face, shelf canopy/LED, contact shadows and better material response.
- Widen the default camera and add presets (Bench, Room, Glassware, Overhead, Focus selected).
- Add one searchable, filterable Inventory drawer that reads `items.json` and `apparatus.json` and
  calls the existing select/take/return/open-card functions.
- Add a compact contextual selection strip for the selected chemical and collected equipment.
- Turn the bottom hint strip into a contextual action bar with a small number of relevant actions,
  keeping the existing hands-on scene interactions.
- Preserve Open Lab and WAEC as separate starting points on the same scene and simulation.
- Test the type-check, web suite, production build, Flutter suite and desktop/phone layouts.

## Implemented in v0.17

- Added `src/ui/inventory.ts` (Chemicals / Equipment tabs, search, categories, stock state, Use,
  Carry, Return, Info) and `src/ui/contextbar.ts` (selected-object actions).
- Added the compact app bar, readout, Help & settings card and responsive rules in `src/lab-shell.css`.
- Expanded `LabScene`: tiled splashback, upper wall panels, side window, periodic-table chart, safety
  board, first-aid box, under-bench cabinet, sink/tap, shelf lighting, contact shadows and a wider
  default camera with Bench, Room, Glassware, Overhead and Focus presets.
- Kept Open Lab and WAEC on one scene and simulation; switching workspace only clears/expands the
  practical. All existing chemistry, practical, event-log and inventory code is unchanged.
- Verified with `tsc --noEmit`, 266 Vitest tests, the production build, `flutter analyze`, 193 Flutter
  tests, and DOM layout checks at 1000, 760 and 390 px. The browser automation tab cannot produce
  reliable screenshots in this session, so the 3D scene was checked through a WebGL canvas readback
  and the shell through computed element rectangles.
