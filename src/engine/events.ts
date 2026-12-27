// EduLabs Level-1 chemistry engine — Stage 6: typed events and explainability.
//
// Every note the engine raises is an Observation carrying a semantic `type` and a `ruleId`:
// the reaction id, the rules.json rule, the apparatus value or the engine law that produced
// it. `explain(event)` turns that into a plain-English, SHS-level "why". `EventLog` records
// the stream tick by tick, so a practical can be replayed exactly as it unfolded.
// The event stream is the only interface for the scene and the Flutter app: consumers read
// `{ type, ruleId, text }` and call explain(), they never re-derive chemistry themselves.
// Mirrored in app/lib/engine/events.dart; keep the two explain() texts identical.

import instJson from "../data/instruments.json";
import reactionsJson from "../data/reactions.json";
import { settleTau } from "./chemistry";
import { ruleBasis } from "./rules";
import { boilingPointC, roomKPa } from "./room";
import type { Observation, ReactionData, Vessel } from "./types";

/** Stage 4 bench limits (burst pressure, pour splash, hot handling) — same data the engine uses. */
const apparatus = (instJson as unknown as {
  apparatus: {
    pour: { narrowUpToMl: number; splashAboveMlS: { narrow: number; wide: number }; splashLossPct: number };
    hot: { touchC: number; shockFromC: number; shockToC: number };
    pressure: { burstAtm: number };
  };
}).apparatus;

const dataDefault = reactionsJson as unknown as ReactionData;

/** Percent of a splash that is lost, as a whole number ("25%"). */
const pct = (f: number) => `${parseFloat((f * 100).toFixed(2))}%`;

/**
 * Why did this event happen, in plain English at senior-high-school level?
 * Data-driven where it can be: reactions.json supplies equation and enthalpy, rules.json the
 * basis of a verdict, separation.json the settling constant, instruments.json the apparatus
 * limits. Unknown or legacy events explain themselves with their own text.
 */
export function explain(o: Observation, data: ReactionData = dataDefault): string {
  switch (o.type) {
    case "reaction": {
      const r = data.reactions.find((x) => x.id === o.ruleId);
      if (!r) return o.text;
      const heat =
        r.deltaH_kJ < 0
          ? ` It releases heat (ΔH ≈ ${r.deltaH_kJ.toFixed(0)} kJ per mol of reaction).`
          : r.deltaH_kJ > 0
            ? ` It takes in heat (ΔH ≈ +${r.deltaH_kJ.toFixed(0)} kJ per mol of reaction).`
            : "";
      return `${r.name} — ${r.equation}.${heat}`;
    }
    case "no_reaction": {
      const basis = ruleBasis(o.ruleId ?? "");
      return basis
        ? `This follows a general rule, not a bench experiment: ${basis}`
        : o.text;
    }
    case "predicted": {
      const basis = ruleBasis(o.ruleId ?? "");
      return basis
        ? `${basis} EduLabs has no modelled experiment for this pair, so it shows no result.`
        : o.text;
    }
    case "not_simulated":
      return "EduLabs only states outcomes its modelled data covers. Nothing in reactions.json or rules.json matches this pair, and the lab never invents a result.";
    case "unsupported":
      return "This substance is outside the set of substances EduLabs models, so its reactions and pH are withheld rather than guessed.";
    case "measured":
      return "A gas test tells you which gas is present at the mouth of the vessel; it does not identify anything else in the mixture.";
    case "settling": {
      const species = typeof o.params?.species === "string" ? o.params.species : "";
      if (!species) return "Particles denser than the liquid sink slowly to the bottom (separation.json).";
      return `Particles of ${species} are denser than the liquid, so gravity pulls them to the bottom; this solid's settling time constant is ${settleTau(species)} s (separation.json).`;
    }
    case "hot":
      return `Above ${apparatus.hot.touchC} °C the glass can burn skin, so hold it with tongs or set it on a heatproof mat (instruments.json).`;
    case "shock":
      return `Hot liquid into cold thin glass: the inner surface expands before the outer one, so the glass can crack. Warm the receiver first (from ${apparatus.hot.shockFromC} °C into ${apparatus.hot.shockToC} °C or less, instruments.json).`;
    case "splash":
      return `Pouring faster than ${apparatus.pour.splashAboveMlS.narrow} cm³/s into a narrow vessel (${apparatus.pour.splashAboveMlS.wide} cm³/s into a wide one) breaks the stream into droplets; about ${pct(apparatus.pour.splashLossPct)} of the pour is lost to the bench (teaching values, instruments.json).`;
    case "overflow":
      return "The receiving vessel was already full, so the excess had nowhere to go and ran down the outside onto the bench.";
    case "contamination":
      return "An emptied vessel keeps a little of the old solution on its walls. How much depends on the glass and the liquid; this lab takes it as 0.05 cm³ every time, which is an assumption, not a measurement. Rinse it before the next use, or those traces join the new contents.";
    case "rinse":
      return "Distilled water swirled round an emptied vessel picks up the old solution left on its walls. Empty it and rinse again: each rinse leaves less. In this lab a 10 cm³ rinse leaves about a 200th of the traces, because the film is assumed to be 0.05 cm³.";
    case "disposed":
      return "Heavy-metal salts, oxidisers, solids and unknowns go in the chemical-waste container; dilute acids and alkalis and harmless solutions may go down the sink with plenty of water. Concentrated acid or alkali is neutralised first (disposal.ts).";
    case "pressure":
      return `A stoppered vessel traps any gas given off in the headspace. Above ${apparatus.pressure.burstAtm} atm the stopper is pushed out first, which is safer than the glass bursting (instruments.json).`;
    case "sealed":
      return o.ruleId === "action.unseal"
        ? "Opening the vessel releases the trapped gas into the room and returns the pressure to normal."
        : "With the stopper in, gas cannot escape: any gas given off collects in the headspace and the pressure rises.";
    case "indicator":
      return "Indicator is a visual aid, not a reagent to pour: 2–3 drops are enough, and extra indicator can shift the observed end point.";
    case "hazard":
      return "This warning comes from the reagent's safety label, not from a reaction: treat every hazard statement as real.";
    case "poured":
      return "The liquid carries everything dissolved or suspended in it; settled sediment stays behind in the source vessel.";
    case "filtered":
      return "Filter paper holds back insoluble solids while the solution runs through; the wet paper keeps about 1 cm³ of liquid.";
    case "decanted":
      return "Decanting pours the clear liquid off the settled solid, which stays at the bottom of the source vessel.";
    case "centrifuged":
      return "Spinning packs the solid into a pellet at the bottom, so the liquid above it can be poured off clear.";
    case "separated":
      return "Liquids that do not mix form layers ordered by density in a separating funnel, so the lower layer can be run off first.";
    case "distilled":
      return "Each liquid boils at its own temperature, so heating to a set head temperature collects the more volatile liquid first and leaves salts behind.";
    case "added":
      return "Mixing puts the reagents in the same vessel, so every modelled reaction in reactions.json and every rule in rules.json that matches now applies.";
    case "observation":
      if (o.ruleId === "law.boiling")
        return boilingPointC() === 100
          ? "At 100 °C water's vapour pressure equals the air pressure; extra heat boils water away and leaves the dissolved substances behind."
          : `At ${boilingPointC().toFixed(1)} °C water's vapour pressure equals the room's air pressure (${roomKPa().toFixed(1)} kPa, lower than at sea level, where water boils at 100 °C); extra heat boils water away and leaves the dissolved substances behind.`;
      if (o.ruleId === "law.carbonate-equilibrium")
        return "Dissolved carbon dioxide is in equilibrium with the carbonate system; once the solution is saturated the excess escapes as gas.";
      return o.text;
    default:
      return o.text;
  }
}

/** One tick of the event stream: everything the vessel gained during that tick. */
export interface TickEvents {
  tick: number;
  t: number;
  events: Observation[];
}

const clone = (o: Observation): Observation => ({ ...o, params: o.params ? { ...o.params } : undefined });

/**
 * Records the event stream tick by tick. Call capture() once per engine tick (and after any
 * action that raises notes); replay() then returns the exact ordered stream the learner saw.
 * If the vessel is rewound (undo), the log trims itself so replay() still matches the vessel.
 */
export class EventLog {
  readonly ticks: TickEvents[] = [];
  private total = 0;

  /** Append the events added since the last capture. Returns how many were new. */
  capture(vessel: Vessel, tick: number): number {
    const n = vessel.observations.length;
    if (n < this.total) {
      // The vessel was rewound (undo/vessel switch): drop the events that are no longer visible.
      while (this.total > n) {
        const last = this.ticks[this.ticks.length - 1];
        const drop = Math.min(last.events.length, this.total - n);
        last.events.splice(last.events.length - drop, drop);
        this.total -= drop;
        if (last.events.length === 0) this.ticks.pop();
      }
    }
    if (n === this.total) return 0;
    const events = vessel.observations.slice(this.total, n).map(clone);
    this.ticks.push({ tick, t: events[0]?.t ?? 0, events });
    this.total = n;
    return events.length;
  }

  /** The whole stream, in order, exactly as it was recorded. */
  replay(): Observation[] {
    return this.ticks.flatMap((x) => x.events);
  }

  /** How many events have been captured. */
  get count(): number {
    return this.total;
  }

  clear(): void {
    this.ticks.length = 0;
    this.total = 0;
  }
}
