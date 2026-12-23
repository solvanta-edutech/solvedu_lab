# Stage B2: keeping things in the hand

Before B2 a glass was held only while the button was down. Now it stays in the hand between presses.

## By mouse or touchpad: no buttons

| To | Do |
| --- | --- |
| Pick up a glass or a bottle | Click it. It follows the pointer with no button held |
| Set a glass down | Click the bench. A blue ring with a tick shows where; an amber one says why not |
| Put a bottle back | Click anywhere clear, or Esc |
| Open or close a bottle | Right-click, two-finger click, or O. The cap lies beside the bottle's place |
| Pour | Over a mouth: hold and slide up, or scroll. Let go, scroll back or move away and it comes level |
| Drip an indicator | Click for one drop, hold for more |
| Squeeze the wash bottle | Hold |
| Add a solid | Open the jar, click it, click the glass |

Press-and-drag still works. A pour tipped by scrolling comes level by itself 3 s after the last movement, and at once if the window loses focus. The first scroll over a mouth sets which way tips; the other way only ever levels.

## By touch, and by keyboard

Tap picks up; the bar at the bottom has a tilt slider that springs level. With a reagent selected, a tap still adds its dose. Keys: arrows, Space, Page Up/Down, `[` `]`, O, Esc, F6. The bar shows for the keyboard too and goes when the mouse takes over.

The setting "Pick things up with a click or tap" turns all of this off.

## How it is built

- `src/interaction/held.ts`: the rules, with no 3D in them (`Hand`, `ScrollTilt`, `dispenseOf`, `tapPicksUp`).
- `src/scene/lab.ts`: a kept glass runs the same `grabVessel` gesture as a drag, so there is one pour path. A held bottle is `HeldReagent`; its flow is the same weir formula glassware uses, over the bottle's own shape.
- `src/main.ts`: `onReagentPour` gives each small amount to the existing `addVolume`. One tilt is one undo step, one `pour` in the log (`by: "hand"`, with `spiltMl`) and one note. Goggles, flame and hot-glass rules are checked before the first drop.

The chemistry engine's calculations are unchanged. The only engine file touched is `recorder.ts`: two new log entries, `open-bottle` and `close-bottle`. Opening a bottle earns no marks.

## What is modelled, not measured

- Flow from a bottle is an estimate from its drawn shape. It has not been compared with real bottles.
- Bottles do not run out: the level in the bottle stays the same.
- A wash bottle gives 4 cm³/s and a drop is 0.05 cm³. The first is a chosen figure.
- An open bottle does not evaporate, fume or spill if it is moved about.

## Known limits

- Heaters are still moved by dragging.
- `transfer()` between vessels has the faults listed for B4; they are not hidden or changed here.
- Tested with real mouse, wheel, key and touch events in desktop Chrome only. Not yet tried on a real phone or touchpad, or in Safari or Firefox.
