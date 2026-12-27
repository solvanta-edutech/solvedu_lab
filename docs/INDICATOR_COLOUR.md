# The colour of an indicator in used glass

## What was wrong

A vessel had two records of its indicator: the number of drops, and a list of indicators "in" it. The colour came from the list. The list was not cleared when glass was poured empty, and it took no account of how much was there. So pink alkali was poured out, new alkali was poured in, and the new liquid was the full pink of the first, from a trace 540 times weaker than a normal dose. Three rinses did not help. Filtering cleared the list, so there the trace showed nothing at all.

## What it is now

Three things are kept apart (`src/engine/indicators.ts`):

| Thing | Where it is | When it changes |
| --- | --- | --- |
| How much indicator there is | `indicatorDrops` in the vessel: the only record | It moves with the liquid. None is made or lost |
| The colour of the liquid | Worked out each time, from the drops, the volume and the pH | Whenever any of the three does |
| What is left on used glass | `film.drops` | It colours nothing until liquid takes it up. Then it counts for exactly what it is |

The list is gone. **Nothing is reset** when a vessel is emptied, filled or washed: the colour is right because the amount is right.

The colour is in proportion to the strength of the indicator, up to a full colour. Coloured ions already work this way in the lab.

## The scale is an assumption

`src/data/indicator-display.json` has two figures, marked `"status": "assumption"`:

- **10 drops in 1 dm³ and over:** the full colour. That is one drop in 100 cm³. The guided titrations all use more, so they look as they did.
- **1 drop in 1 dm³ and over:** the liquid is named by the colour ("pink"). Below that the tint is still drawn, but the liquid is called colourless.

They are choices for the screen. They are not measured. They are the same for every indicator, though real dyes differ.

**How far off could this be?** An estimate for phenolphthalein, which has data. The bottle is 1 % (10 g/dm³), so a drop has 1.6 × 10⁻⁶ mol. Its red form absorbs 21,500 dm³ mol⁻¹ cm⁻¹ at 554 nm in 0.1 M sodium hydroxide ([PhotochemCAD](https://www.photochemcad.com/databases/common-compounds/arylmethane-dyes/phenolphthalein)). The trace on glass poured empty, in 20 cm³ of new alkali, would absorb about 0.04 across 7 cm of liquid: some 10 % of green light. A careful eye against white paper might just see it. So for this dye the lab may show a trace a little too faint. No source was found for what the eye can just see, nor a usable one for methyl orange. A scale for each dye needs those, and a reviewer.

## What changed

Only glass used again. No amount changed anywhere. The 3,738 mixtures and separations and the nine practicals look the same to the last digit. Every changed colour is in `INDICATOR_CHANGED_RESULTS.md`.

Three things follow from it that a learner may notice:

- An indicator diluted below one drop in 100 cm³ fades. Before, it never did.
- After filtering, the first glass now shows a very faint trace in the next liquid. Before, it showed none, though the trace was there.
- The task checks and the colorimeter's "no data for an indicator" message go by indicators strong enough to name the colour.

The results model is `2026.12-s3`. A lab saved under an older model is not carried on. Stage 2 has not been released, so no learner has one from it.

## Tests

`tests/indicators.test.ts`: emptying in whole and in part; new liquid in used glass, with and without a new dose; another indicator's trace; rinsing three times and washing up; 40 pours to and fro; dilution by halves; undo; a saved session; replay. In each, the drops add up to what was put in. A browser test does the same on the screen.

Five older tests set up an indicator by writing its name in the list, with no amount. They now give it 3 drops, a usual dose. What they check is unchanged.
