# Stage B4: liquid conservation and undo

## Corrected in the chemistry engine

| Fault | Before | Now |
| --- | --- | --- |
| Pouring fast into a vessel without room | The splash was counted on top of the overflow. 20 cm³ into 2 cm³ of room left −0.0005 mol of Na⁺ behind | What runs over is lost first, and only what is left can splash |
| Filtering more than the receiver holds | 100 cm³ into a 20 cm³ tube: 79 cm³ vanished | It runs over the brim, and a note says how much was lost |
| Boiling an organic liquid | Its volume fell but not its amount, so distilling it left the vessel at −9.9 cm³ | Once the water is gone, the amount falls with the volume |
| Separating funnel | The engine overfilled a small receiver (the bridge has refused since B3) | The engine refuses too |

The files are `separation.ts`, `chemistry.ts` (boiling only) and `instruments.ts` (filling the burette). No reaction, rate, constant or data file changed. While a vessel still holds water, boiling gives exactly what it gave before.

## Corrected at the burette

- A refused delivery was put back twice, so the scale showed solution that had never been there. Only the instrument panel puts it back now, once.
- Refilling with another solution made the rest of the old one vanish. It is now noted and counted as waste. The same solution is topped up.
- A delivery that was all air, from an uncleared jet, was "refused". Now the scale falls and nothing reaches the flask, so the titre reads high, as it should.
- If something does not fit in the volumetric flask, the pipette or cylinder keeps it.

## Undo

Undo brings back the working vessel, any other the step changed, the volumetric flask, the burette and its scale, the titration table and open reading, the weighing boat, the green tally, and the part of the guided titration that follows from them.

- New undoable steps: burette drops, a run of the tap (one hold is one step), filling, everything done to the volumetric flask, weighing, and clearing the titration table.
- Undoing "Dispose" also brings back the practical's checklist.
- Marks already lost and the session log are not undone.
- Undo no longer gives a vessel its dissolved air a second time. 60 steps are kept (30 before).

## Volume and substance

They are conserved separately. `tests/conservation.test.ts` calls the engine directly and checks both over 1,000 random transfers.

## Limits

- **The phone app's own older engine** (`app/lib/engine`) still has these faults. The Stage B rules leave it alone. The 3D lab inside the app uses this web engine, so it has the corrections.
- **A vessel emptied without rinsing** keeps a trace of one drop on top of what was poured out. That is how the lab models contamination, and it adds about 0.05 cm³ worth of substance.
- **Boiling a mixture** still takes the water before the organic liquid, though in life propanone boils away first. That is a question of chemistry for the reviewer, not of accounting.
- **Many portions of urea in a drop of liquid** still cool it below absolute zero. That is a fault in the heat model, outside B4.
- **Undo does not cover** where vessels and heaters stand, the heater settings, or broken glass.
