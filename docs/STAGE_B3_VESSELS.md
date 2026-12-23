# Stage B3: the vessel registry and one way into the engine

## Vessels are data: `src/engine/vessels.ts`

`VESSEL_TYPES` describes each kind of glassware: capacity, neck, glass, where it may be heated, whether it takes a stopper or fits the centrifuge, and which equipment it is collected as. `BENCH_VESSELS` lists what is on the bench. The ids from before B3 are kept: `beaker`, `flask`, `tube0` to `tube4`. The volumetric flask is now registered too, as `volflask`, a "station" vessel.

To add a kind of vessel, add an entry, or do it while the lab runs:

```ts
registry.defineType({ id: "beaker100", name: "small beaker", kitId: "beaker100", capacityMl: 100, neck: "wide", glassJPerK: 45,
  shockLimitC: 150, glass: "borosilicate glass", heat: ["hotplate", "tripod", "bath"], stopper: false, centrifuge: false });
registry.add({ id: "beaker2", type: "beaker100" });
scene.addVesselBody("beaker2", { object, inside, liquid }); // its shape, when there is one
```

An unsound definition throws a `VesselError` that says what is wrong, and changes nothing.

## One way in: `src/engine/bridge.ts`

Everything the lab does to the contents of a vessel is a method of `ChemistryBridge`. Each one:

1. checks the vessels, the amounts, the reagent, the room and what that kind of vessel can do, and refuses without touching anything;
2. calls the engine, whose files and rules are unchanged;
3. puts the vessels back if the engine failed or left something that is not a number.

It returns `{ ok: true, value, faults }` or `{ ok: false, code, message }`. `faults` names the engine's known faults when an operation shows one (`negative-amount`, `over-capacity`, `liquid-lost`). They are reported, not hidden or corrected: that is B4.

`tests/boundary.test.ts` fails if any file outside the engine imports a function that changes a vessel.

## What is different for a learner

Only where the lab was already wrong, or said nothing:

- The separating funnel will not run its lower layer into a vessel without room for it. It used to overfill the vessel.
- An addition that is refused because it would overflow no longer stirs up settled solid.
- Decanting from a vessel with no liquid now says so. Distilling one that has boiled dry collects nothing.
- An addition to the volumetric flask that does not fit now says so.
- A refused operation no longer leaves an undo step that does nothing.
- If you change vessel while a bottle is pouring, the reagent goes into the vessel it is being poured into.

## Limits

- No new glassware is offered to learners, and none has been drawn: B3 adds no experiments or models. An eighth vessel is tested with a plain test shape.
- An added vessel can be picked up, poured, filled and tapped. It cannot stand on a heater yet, and Tidy Bench and newly collected equipment do not know that it is there. That belongs with the assembly system, Stage C.
- The burette, pipettes and cylinders still keep their own volumes. They become vessels in Stage C.
- Liquid can still be poured into, or filtered from, a stoppered flask by the panel's buttons, as before.
- For B4: a fast pour into a nearly full tube leaves negative amounts; filtering more than fits loses liquid; boiling an organic liquid lowers its volume but not its amount, so distilling it afterwards can leave a negative volume; many portions of urea cool a drop of liquid below absolute zero; undo gives a vessel its dissolved air twice.
