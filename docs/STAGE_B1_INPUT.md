# Stage B1: unified input and gesture ownership

Branch `stage-b/b1-unified-input`, from `7cd0bd6` (v0.31). Scope: input only. No chemistry, vessel, data, marking or Flutter file is changed.

## What was there

Every path below had its own listeners on the canvas, and each guessed when to switch the camera off.

| Path in v0.31 (`src/scene/lab.ts`) | Handled |
|---|---|
| `bindBottleDrag` | Bottles; spatula and forceps portions |
| `bindVesselDrag` | Beaker, conical flask, test tubes, and the wheel to tilt |
| `bindKitDrag` | Hot plate, Bunsen burner with tripod, water bath |
| `bindSplintDrag` | Splints |
| `bindMarkerDrag` | Marker pen |
| `bindShards` | Sweeping up broken glass |
| `bindPointer`, press and hold | Burette tap, measuring cylinder, volumetric flask |
| `bindPointer`, tap | Everything that is tapped |
| `bindPointer`, look | Turning the head while walking, and mouse capture |
| `OrbitControls` (Three.js) | Turning and zooming the view; heard every press first |

None checked which pointer an event came from. A cancelled touch was treated as letting go. `endDragUp` called a private function of `OrbitControls` to stop the camera sticking.

Other input, unchanged unless noted:

| Where | Handles | B1 |
|---|---|---|
| `src/ui/hud.ts` | Joystick (already tracked its own pointer) | Unchanged |
| `src/scene/walk.ts` | WASD and arrow keys, held down | Unchanged |
| `src/scene/lab.ts` keydown | E, F, Q | Reads `keys.ts` |
| `src/main.ts` keydown (two listeners) | I, F, [, ], Esc, Enter, Ctrl+Z | One listener, reads `keys.ts` |
| `src/ui/immersive.ts`, `src/ui/inventory.ts` | Tab and Esc for panels; press outside to close | Esc marks the event as used |

What the practicals need from input: bottle drag or tap then Enter (all), press and hold on the burette tap (`tit`, `hotox`), tools by tap and by hold (`std`, `hotox`), splint drag (`h2`), heaters and vessel placement (`hotox`).

## The design

```
browser event ─► PointerSample ─► GestureController ─► Gesture (from the scene) ─► the object
 listenForGestures   which pointer,    who owns the press;     grabBottle, grabVessel,
                     where, button     tap, drag, hold, lost   grabKit, tapTarget ...
```

1. **`listenForGestures`** hears events in the capture phase on the window, so ownership is settled before `OrbitControls` sees the press. The camera is switched off for any press it does not own. No private library function is used.
2. **`GestureController`** asks once, at the first press, "what is under this?" (`LabScene.claim`). The answer owns the gesture until its pointer is released, cancelled or lost.
3. **A `Gesture`** says only what its object does with `start`, `drag`, `wheel`, `release`, `tap`, `hold` and `cancel`.

| Owner | When | Second finger |
|---|---|---|
| `camera` | Empty space, or something that stays where it is | Joins in, as a pinch |
| `object` | Anything that can be picked up | Ignored |
| `operate` | A tap, a hold, broken glass | Ignored |
| `look` | Walking | Ignored (the joystick is separate) |

**Release and cancel are different.** Release: the learner let go here, so a bottle pours and glass held past the edge falls. Cancel: the input was lost, so the object goes back. Liquid that has already reached the other vessel stays poured; what is still on its way over the lip stays in the glass.

**Input counts as lost** when the browser cancels the pointer, pointer capture is lost, the window loses focus or is hidden, the mouse moves with no button down, or a first finger lands while an older one is still thought to be held.

## Behaviour that changed on purpose

- Lifting a second finger no longer drops the glass; a cancelled touch no longer pours or breaks anything.
- Pressing something that can be picked up never turns the camera, even while a pour is playing.
- Right and middle buttons belong to the camera; they no longer tap or pick up.
- Keys wait while the hand is busy (Q no longer leaves the bench mid-carry).
- Enter in a text box no longer pours. Ctrl+Z in a one-line text box undoes the typing.
- Heaters start to slide after 8 px, like everything else (was 10).

- Enter on a fold-out heading or a link works that control and does not also pour (it already left buttons alone).

## Found and fixed in the final verification

| Defect | Seen in v0.31 | Test |
|---|---|---|
| Cancelling in the middle of a held pour moved up to 0.5 mL more | Yes | `tests/cancel.test.ts`; browser test 20 |
| Enter on a fold-out heading also poured the selected reagent | Yes | `tests/gestures.test.ts` |
| Letting go of the left button while another was down kept hold of the object | Yes | `tests/gestures.test.ts` |
| A heater caught while Tidy was moving it, then cancelled, stayed in mid-air | Yes | `tests/cancel.test.ts` |
| A mouse press while a finger turned the view froze the view until the finger lifted | No, new in B1 | `tests/gestures.test.ts` |
| Enter poured the selected reagent while walking | Yes | `tests/gestures.test.ts`; browser test 21 |
| Escape on a card, the drawer or an info card also cleared the selected reagent | Yes | `tests/gestures.test.ts`; browser test 22 |

`benchOwnsKey` in `src/input/keys.ts` decides whether a key reaches the bench. Whatever uses Escape first marks the event as used. Escape now also closes the info card, which it did not do before. A pour button left in focus does not answer Enter while walking, and loses the focus when the learner stands up. Escape closes the enlarged label wherever the focus is, and still clears a search box.

Left for later, because they are not about who owns a press: a beaker lifted off a hot plate goes on heating in the hand; if the receiving glass cracks, the drawn stream runs on until the pointer moves (nothing is lost).

## For B2

Keep-holding mode needs a gesture that outlives its press; `claim` is the place to add it. Touch prompts need `updateInteract` to show `hoverFocus` when the pointer is a finger. Keyboard handling can call the same `Gesture` functions with positions chosen by the arrow keys.
