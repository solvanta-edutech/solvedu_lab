// EduLabs Level-1 chemistry engine — Stage 6: typed events and explainability.
// Mirror of src/engine/events.ts; the two must produce identical explanations.
//
// Every note the engine raises is a LabObservation carrying a semantic `type` and a
// `ruleId`: the reaction id, the rules.json rule, the apparatus value or the engine law
// behind it. explain(event) turns that into a plain-English, SHS-level "why". EventLog
// records the stream tick by tick, so a practical can be replayed exactly as it ran.
// The event stream is the only interface the UI reads: { type, ruleId, text } + explain().

import 'chem_engine.dart';
import 'instruments.dart';
import 'lab_data.dart';
import 'rules.dart';
import 'separation.dart';

double _apparatus(String section, String key, double fallback) =>
    apparatusValue(section, key, fallback);

/// Print a number the way JavaScript's string interpolation does: integral values
/// without a trailing ".0" (so the TS and Dart explanations match character for character).
String _num(num x) {
  final d = x.toDouble();
  return d == d.roundToDouble() ? d.toStringAsFixed(0) : d.toString();
}

String _pct(double f) => '${_num(double.parse((f * 100).toStringAsFixed(2)))}%';

/// Why did this event happen, in plain English at senior-high-school level?
/// Data-driven where it can be: labReactions supplies equation and enthalpy, rules.dart
/// the basis of a verdict, separation.dart the settling constant, instruments.dart the
/// apparatus limits. Unknown or legacy events explain themselves with their own text.
String explain(LabObservation o) {
  switch (o.type) {
    case 'reaction':
      for (final r in labReactions) {
        if (r.id != o.ruleId) continue;
        final heat = r.deltaHkJ < 0
            ? ' It releases heat (ΔH ≈ ${r.deltaHkJ.toStringAsFixed(0)} kJ per mol of reaction).'
            : r.deltaHkJ > 0
                ? ' It takes in heat (ΔH ≈ +${r.deltaHkJ.toStringAsFixed(0)} kJ per mol of reaction).'
                : '';
        return '${r.name} — ${r.equation}.$heat';
      }
      return o.text;
    case 'no_reaction':
      final basis = ruleBasis(o.ruleId);
      return basis != null
          ? 'This follows a general rule, not a bench experiment: $basis'
          : o.text;
    case 'predicted':
      final basis = ruleBasis(o.ruleId);
      return basis != null
          ? '$basis EduLabs has no modelled experiment for this pair, so it shows no result.'
          : o.text;
    case 'not_simulated':
      return 'EduLabs only states outcomes its modelled data covers. Nothing in reactions.json or rules.json matches this pair, and the lab never invents a result.';
    case 'unsupported':
      return "This substance is outside the set of substances EduLabs models, so its reactions and pH are withheld rather than guessed.";
    case 'measured':
      return 'A gas test tells you which gas is present at the mouth of the vessel; it does not identify anything else in the mixture.';
    case 'settling':
      final species =
          o.params != null && o.params!['species'] is String
              ? o.params!['species'] as String
              : '';
      if (species.isEmpty) {
        return 'Particles denser than the liquid sink slowly to the bottom (separation.json).';
      }
      return "Particles of $species are denser than the liquid, so gravity pulls them to the bottom; this solid's settling time constant is ${_num(settleTau(species))} s (separation.json).";
    case 'hot':
      return 'Above ${_num(_apparatus('hot', 'touchC', 50))} °C the glass can burn skin, so hold it with tongs or set it on a heatproof mat (instruments.json).';
    case 'shock':
      return 'Hot liquid into cold thin glass: the inner surface expands before the outer one, so the glass can crack. Warm the receiver first (from ${_num(_apparatus('hot', 'shockFromC', 60))} °C into ${_num(_apparatus('hot', 'shockToC', 40))} °C or less, instruments.json).';
    case 'splash':
      return 'Pouring faster than ${_num(_apparatus('pour', 'splashAboveMlS.narrow', 4))} cm³/s into a narrow vessel (${_num(_apparatus('pour', 'splashAboveMlS.wide', 12))} cm³/s into a wide one) breaks the stream into droplets; about ${_pct(_apparatus('pour', 'splashLossPct', 0.25))} of the pour is lost to the bench (teaching values, instruments.json).';
    case 'overflow':
      return 'The receiving vessel was already full, so the excess had nowhere to go and ran down the outside onto the bench.';
    case 'contamination':
      return 'An emptied vessel keeps a little of the old solution on its walls. How much depends on the glass and the liquid; this lab takes it as 0.05 cm³ every time, which is an assumption, not a measurement. Rinse it before the next use, or those traces join the new contents.';
    case 'pressure':
      return 'A stoppered vessel traps any gas given off in the headspace. Above ${_num(_apparatus('pressure', 'burstAtm', 1.5))} atm the stopper is pushed out first, which is safer than the glass bursting (instruments.json).';
    case 'sealed':
      return o.ruleId == 'action.unseal'
          ? 'Opening the vessel releases the trapped gas into the room and returns the pressure to normal.'
          : 'With the stopper in, gas cannot escape: any gas given off collects in the headspace and the pressure rises.';
    case 'indicator':
      return 'Indicator is a visual aid, not a reagent to pour: 2–3 drops are enough, and extra indicator can shift the observed end point.';
    case 'hazard':
      return "This warning comes from the reagent's safety label, not from a reaction: treat every hazard statement as real.";
    case 'poured':
      return 'The liquid carries everything dissolved or suspended in it; settled sediment stays behind in the source vessel.';
    case 'filtered':
      return 'Filter paper holds back insoluble solids while the solution runs through; the wet paper keeps about 1 cm³ of liquid.';
    case 'decanted':
      return 'Decanting pours the clear liquid off the settled solid, which stays at the bottom of the source vessel.';
    case 'centrifuged':
      return 'Spinning packs the solid into a pellet at the bottom, so the liquid above it can be poured off clear.';
    case 'separated':
      return 'Liquids that do not mix form layers ordered by density in a separating funnel, so the lower layer can be run off first.';
    case 'distilled':
      return 'Each liquid boils at its own temperature, so heating to a set head temperature collects the more volatile liquid first and leaves salts behind.';
    case 'added':
      return 'Mixing puts the reagents in the same vessel, so every modelled reaction in reactions.json and every rule in rules.json that matches now applies.';
    case 'observation':
      if (o.ruleId == 'law.boiling') {
        return "At 100 °C water's vapour pressure equals the air pressure; extra heat boils water away and leaves the dissolved substances behind.";
      }
      if (o.ruleId == 'law.carbonate-equilibrium') {
        return 'Dissolved carbon dioxide is in equilibrium with the carbonate system; once the solution is saturated the excess escapes as gas.';
      }
      return o.text;
    default:
      return o.text;
  }
}

/// One tick of the event stream: everything the vessel gained during that tick.
class TickEvents {
  TickEvents(this.tick, this.t, this.events);
  final int tick;
  final double t;
  final List<LabObservation> events;

  Map<String, dynamic> toJson() => {
        'tick': tick,
        't': t,
        'events': [for (final e in events) e.toJson()],
      };

  factory TickEvents.fromJson(Map<String, dynamic> j) => TickEvents(
        (j['tick'] as num?)?.toInt() ?? 0,
        (j['t'] as num?)?.toDouble() ?? 0,
        [
          for (final e in (j['events'] as List? ?? const []))
            LabObservation.fromJson(Map<String, dynamic>.from(e as Map))
        ],
      );
}

/// Records the event stream tick by tick. Call capture() once per engine tick (and after
/// any action that raises notes); replay() then returns the exact ordered stream the
/// learner saw. If the vessel is rewound (undo), the log trims itself so replay() still
/// matches the vessel. Mirror of EventLog in src/engine/events.ts.
class EventLog {
  final List<TickEvents> ticks = [];
  int _total = 0;

  /// Append the events added since the last capture. Returns how many were new.
  int capture(Vessel vessel, int tick) {
    final n = vessel.observations.length;
    if (n < _total) {
      // The vessel was rewound: drop the events that are no longer visible.
      while (_total > n) {
        final last = ticks.last;
        final drop = last.events.length < _total - n ? last.events.length : _total - n;
        last.events.removeRange(last.events.length - drop, last.events.length);
        _total -= drop;
        if (last.events.isEmpty) ticks.removeLast();
      }
    }
    if (n == _total) return 0;
    final events = vessel.observations
        .sublist(_total, n)
        .map((e) => LabObservation(e.t, e.text, e.kind,
            type: e.type,
            ruleId: e.ruleId,
            params: e.params == null ? null : Map<String, dynamic>.from(e.params!)))
        .toList();
    ticks.add(TickEvents(tick, events.isEmpty ? 0 : events.first.t, events));
    _total = n;
    return events.length;
  }

  /// The whole stream, in order, exactly as it was recorded.
  List<LabObservation> replay() =>
      [for (final x in ticks) ...x.events];

  /// How many events have been captured.
  int get count => _total;

  void clear() {
    ticks.clear();
    _total = 0;
  }
}
