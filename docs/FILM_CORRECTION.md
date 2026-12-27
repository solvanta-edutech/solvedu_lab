# The film on emptied glass: what was wrong, and how it is owned

Written before the correction, from the engine at commit `711fe12`. The results after it are at the end.

## The source of the duplicate

`recordUnrinsed` in `src/engine/chemistry.ts` (Stage 4 of the first lab, December 2026). When a vessel is emptied it writes down one drop's share (0.05 cm³) of what the vessel holds as its film. It takes nothing out of the vessel. `transfer` and `filter` in `src/engine/separation.ts` then move the whole contents out as well. `flushUnrinsed` later adds the film to whatever goes in next. So that share exists twice: once where it was poured, and once in the next contents.

Two smaller faults of the same kind:

- The film has solutes but no liquid. When it joins the next contents their volume does not change.
- Sediment that stays in the vessel is written into the film too.

The phone app has its own copy of the engine (`app/lib/engine/chem_engine.dart` and `separation.dart`) with the same fault. It is not changed here.

## How much, measured on 40 cm³ of copper(II) sulfate solution

| Operation | Copper from nowhere, mol | Share of the contents |
| --- | --- | --- |
| Poured out, all of it | 2.5e-5 | 0.125 % |
| Poured out, over the brim of the receiver | 2.5e-5 | 0.125 % |
| Poured out fast, the last of it splashing | 2.5e-5 | 0.125 % |
| Poured away, all of it | 2.5e-5 | 0.125 % |
| Filtered | 2.5e-5 | 0.125 % |
| All of it drawn into a pipette | 2.5e-5 | 0.125 % |
| Poured out in part; decanted; lower layer run off; distilled; washed; solids tipped out | 0 | 0 |

It adds up. 40 cm³ of acid poured to and fro 40 times ends with 0.04205 mol from 0.04000: 5.1 % more acid than was put in.

## Who owns the film

1. The film is a place, with one owner: the engine, in the vessel it clings to (`unrinsed` for its substances, `film` for its liquid and any indicator).
2. When a vessel is emptied, 0.05 cm³ of its liquid stays on the glass, with that share of everything dissolved or suspended in it. If there is less than that, all of it stays. **It is taken out of what leaves.**
3. Sediment that stays in the vessel is not part of the film.
4. What lands, what is spilt and what is on a filter paper come from the rest. The film, what landed, what was lost and what stayed add up to what was there.
5. The next liquid to go in takes the film with it: substances, liquid and indicator, once. The film brings no heat of its own.
6. A solid alone does not take the film up. It waits for liquid.
7. Washing takes the film with it. After a rinse that leaves less than a millionth of a mole, it goes down the drain with the washings, as before.
8. A measuring instrument is calibrated for what it delivers, so what a pipette leaves inside itself is already allowed for. It delivers its volume in full. To draw a vessel's last drop is not possible: the film stays.

The 0.05 cm³ is the engine's old figure and is not changed. No source for it is recorded.

## What it touches

- **Engine:** `transfer` (pouring, pouring away, drawing up), `filter`, and everything that puts liquid into glass emptied before.
- **Not touched:** equations, constants, rates, temperatures of reaction, equilibria, decanting, layers, distilling, centrifuging.
- **Experiments:** any in which glass is poured empty or filtered from. As scripted for the numerical check, none of the nine practicals does either.
- **Mixtures and separations (3,738):** the filtrations.
