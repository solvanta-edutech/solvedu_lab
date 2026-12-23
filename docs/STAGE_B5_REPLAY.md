# Stage B5: one clock, seeded chance, a journal and action records

## The session: `src/engine/session.ts`

`LabSession` has the only simulation clock, the vessels, the bridge, and a journal.

- **Clock.** It counts ticks of 0.05 s, and the time follows from them. The burette tap, the wash bottle and filling a cylinder now run on it, and so does dissolved air, which used to follow the frame rate. The time allowed for a test still follows a real clock.
- **Chance.** One seed, made when the lab opens and kept in the log, decides the glassware's small errors, each drop's size and what a spatula lifts. `Math.random` is left only in things that are drawn: sparks, splashes, falling glass.
- **Journal.** Each entry has the tick, the operation and its amounts. Every change to a vessel goes through the bridge (B3), so nothing is missed. Refused operations and notes are not in it: they change no contents.
- **Replay.** `replay(record, data)` plays a journal back from its start. It refuses a session recorded with another `MODEL_VERSION`.
- **Snapshot.** `session.snapshot()` is plain data, and `new LabSession(data, seed, snapshot)` goes on from it as if it had never stopped. This is what save and resume will be built on. There is no button for it yet.

The golden run in `tests/session.test.ts` fails if results move while `MODEL_VERSION` does not.

## Action records: `src/engine/actions.ts`

The action log is unchanged, because the practicals and the marking read it. Each entry now also has its tick, the room's temperature and pressure and the working vessel's temperature. The exported log gains three parts:

- `actions`: every entry in one shape: what was done, with which equipment and substance, how much, under what conditions, when, and whether it was done, refused or only looked at. They judge nothing: assessment is a later stage.
- `session`: the start, the journal and the end, to play back.
- `bench`: the burette, the readings, the volumetric flask, the balance and the guided titration as they stood.

## What is different for a learner

On a device too slow to draw 10 frames a second, a held tap or wash bottle now slows down with the rest of the lab, where before it ran ahead of it. Waiting 30 s in the titration now also lets dissolved air change.

## Limits

- A replay gives back the contents of the vessels, the room and the draws of chance. It does not move glassware about on the screen, and does not rebuild the notes or the marks.
- Two browsers may round the last digit differently, so a replay is compared to one part in 10⁹.
- The phone app's older engine has no journal.
