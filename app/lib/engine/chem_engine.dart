import 'dart:math' as math;

import 'instruments.dart';
import 'lab_data.dart';
import 'rules.dart';
import 'separation.dart';

/// EduLabs Level-1 chemistry engine (Dart port of the web bench's engine).
///
/// Pure Dart, no Flutter: the bench painter only reads [readings]. Laws are
/// applied from `lab_data.dart`, so the same rule covers every experiment.

const _roomTempC = 25.0;
const _waterHeatCapacity = 4.18; // J / (g K)
const _eps = 1e-9;
const _kw = 1e-14;
/// One drop, cm³: also what clings to glass that is emptied without rinsing.
/// Mirrors DROP_ML in the TS engine.
const dropMl = 0.05;

/// What clings to any glass emptied without rinsing, cm³.
/// PROVISIONAL SIMULATION ASSUMPTION: not measured, and not an apparatus
/// specification. The same as FILM_ML on the web (docs/FILM_VOLUME_SOURCE.md),
/// and not the same thing as a drop, though the number is.
const filmLeftMl = 0.05;
const _maxSensibleDrops = 10;

int _drops(double ml) => math.max(1, (ml / dropMl).round());

enum ObsKind { observation, warning, info, test }

class LabObservation {
  const LabObservation(this.t, this.text, this.kind,
      {this.type = 'observation', this.ruleId = 'engine', this.params});
  final double t;
  final String text;
  final ObsKind kind;

  /// Stage 6: the semantic event type (see the TS EventType union).
  final String type;

  /// Stage 6: the reaction id, rules.json rule, apparatus key or engine law behind the event.
  final String ruleId;

  /// Stage 6: structured parameters (species, thresholds, amounts) for replay and inspection.
  final Map<String, dynamic>? params;

  Map<String, dynamic> toJson() => {
        't': double.parse(t.toStringAsFixed(2)),
        'text': text,
        'kind': kind.name,
        'type': type,
        'ruleId': ruleId,
        if (params != null && params!.isNotEmpty) 'params': params,
      };

  factory LabObservation.fromJson(Map<String, dynamic> j) => LabObservation(
        (j['t'] as num?)?.toDouble() ?? 0,
        j['text'] as String? ?? '',
        ObsKind.values.firstWhere((k) => k.name == j['kind'],
            orElse: () => ObsKind.info),
        // Older saved sessions predate Stage 6: they load with neutral defaults.
        type: j['type'] as String? ?? 'observation',
        ruleId: j['ruleId'] as String? ?? 'engine',
        params: (j['params'] as Map?)?.cast<String, dynamic>(),
      );
}

/// The liquid clinging to unrinsed glass, cm³, and the drops of indicator in it.
class Film {
  double ml = 0;
  final Map<String, double> drops = {};

  Film copy() => Film()
    ..ml = ml
    ..drops.addAll(drops);
}

class Vessel {
  Vessel({this.capacityMl = 250});

  final double capacityMl;
  double volumeMl = 0;
  double tempC = _roomTempC;
  final Map<String, double> species = {};
  final List<String> indicators = [];
  Map<String, double> gasRate = {};
  final Map<String, double> lastGasAt = {};
  final Map<String, double> lastActiveAt = {};
  final List<LabObservation> observations = [];

  /// Indicator drops added, per indicator id (one drop = 0.05 mL). Pouring shares them
  /// out, so a vessel can hold part of a drop.
  final Map<String, double> indicatorDrops = {};

  /// pH from the equilibrium solver while dissolved carbonate is present.
  double? eqPH;

  /// Names of substances in the vessel the engine does not model (pH withheld).
  final List<String> unmodelled = [];

  /// Cumulative extent per reaction id (moles): monotone, capped by the limiting
  /// reagent, freezes when a reactant runs out. Mirrors the TS engine's `progress`.
  final Map<String, double> progress = {};

  /// True while a magnetic stirrer is running: surface reactions roughly double
  /// (teaching approximation). Mirrors the TS engine's `stirred`.
  bool stirred = false;

  /// Moles of each solid species per particle form, e.g. `{'Mg(s)': {'powder': 0.01}}`.
  /// Recorded when a reagent with a `form` is added and forgotten once the solid is
  /// used up. Mirrors the TS engine's `forms`.
  final Map<String, Map<String, double>> forms = {};

  /// Heating: power delivered into the liquid (W), e.g. a hot plate.
  double heatW = 0;

  /// Water-bath set temperature (°C) while standing in one; null = not in a bath.
  double? bathC;

  /// Time boiling started (for the observation), or null.
  double? boilingSince;

  /// True after centrifuging: the precipitate is packed at the bottom.
  bool centrifuged = false;

  /// Moles of each suspended solid that has sunk to the bottom (exponential settling,
  /// τ per species from separation.json). Cleared when anything is added or the stirrer
  /// runs; chunky pieces in `settledSolids` are always at the bottom and never tracked.
  final Map<String, double> settled = {};

  /// True while the vessel is stoppered (Stage 4): gases given off can no longer
  /// escape, so they collect in the headspace until the stopper pops out at the
  /// apparatus burst pressure (instruments.json `apparatus.pressure`). A beaker
  /// cannot be stoppered — that check lives in the UI, which knows the vessel type.
  bool sealed = false;

  /// Moles of each gas trapped in the headspace of a stoppered vessel.
  final Map<String, double> headGas = {};

  /// The film left clinging to the glass when the vessel was emptied without rinsing:
  /// moles of each substance in the last drop. It is taken out of what was poured
  /// (docs/FILM_CORRECTION.md), and joins the contents the next time liquid goes in —
  /// contamination you can see in the readings.
  final Map<String, double> unrinsed = {};

  /// The liquid of that film, and the indicator in it. Null on dry glass.
  Film? film;

  double amount(String s) => species[s] ?? 0;

  bool get hasSolids =>
      species.entries.any((e) => e.key.endsWith('(s)') && e.value > 1e-6);

  /// A deep copy, for undo.
  Vessel copy() {
    final v = Vessel(capacityMl: capacityMl)
      ..volumeMl = volumeMl
      ..tempC = tempC
      ..gasRate = Map.of(gasRate)
      ..eqPH = eqPH
      ..heatW = heatW
      ..bathC = bathC
      ..boilingSince = boilingSince
      ..centrifuged = centrifuged;
    v.indicatorDrops.addAll(indicatorDrops);
    v.species.addAll(species);
    v.progress.addAll(progress);
    v.settled.addAll(settled);
    v.sealed = sealed;
    v.headGas.addAll(headGas);
    v.unrinsed.addAll(unrinsed);
    v.film = film?.copy();
    v.stirred = stirred;
    for (final e in forms.entries) {
      v.forms[e.key] = Map.of(e.value);
    }
    v.indicators.addAll(indicators);
    v.lastGasAt.addAll(lastGasAt);
    v.lastActiveAt.addAll(lastActiveAt);
    v.observations.addAll(observations);
    v.unmodelled.addAll(unmodelled);
    return v;
  }

  /// Append one typed event to the vessel's stream (Stage 6). `type` says what happened,
  /// `ruleId` names the reaction/rule/apparatus value behind it; explain() turns them into
  /// plain English. Mirrors the TS engine's note().
  void note(double t, String text,
          {ObsKind kind = ObsKind.observation,
          String type = 'system',
          String ruleId = 'action.ui',
          Map<String, dynamic>? params}) =>
      observations.add(
          LabObservation(t, text, kind, type: type, ruleId: ruleId, params: params));
}

class LabReadings {
  const LabReadings({
    required this.volumeMl,
    required this.tempC,
    required this.pH,
    required this.liquidColor,
    required this.liquidAlpha,
    required this.colourLabel,
    required this.bubbleRate,
    required this.mg,
    required this.caco3,
    required this.cu,
    required this.precipitate,
    this.precipitateColor = 0xFF8EC5F0,
    this.boiling = false,
    this.pressureAtm,
  });

  final double volumeMl;
  final double tempC;
  final double pH; // NaN when empty
  final int liquidColor;
  final double liquidAlpha;
  final String colourLabel;
  final double bubbleRate; // total gas mol/s
  final double mg;
  final double caco3;
  final double cu;
  final double precipitate;

  /// Colour of the main precipitate (for drawing the particles).
  final int precipitateColor;

  /// True while the liquid is at its boiling point with heat going in.
  final bool boiling;

  /// Absolute pressure inside a stoppered vessel (atm, 1.0 = the air already in
  /// the headspace); null while the vessel is open to the air.
  final double? pressureAtm;

  bool get hasLiquid => volumeMl > 0;
}

bool _isAqueous(String s) => !s.endsWith('(s)') && !s.endsWith('(g)');

/// Adds any volume of a liquid [item], scaling its dispense amounts (amounts are
/// per [LabItem.volumeMl]). Used by the pipette, measuring cylinder and burette.
bool addVolume(Vessel v, LabItem item, double volumeMl, double t,
    {String? shown, bool quiet = false}) {
  if (!(item.volumeMl > 0) || !(volumeMl > 0) || item.kind == ItemKind.solid) {
    return false;
  }
  final f = volumeMl / item.volumeMl;
  final scaled = LabItem(
    id: item.id,
    name: item.name,
    formula: item.formula,
    label: item.label,
    kind: item.kind,
    volumeMl: volumeMl,
    adds: {for (final e in item.adds.entries) e.key: e.value * f},
    color: item.color,
    indicator: item.indicator,
    hazard: item.hazard,
    chemId: item.chemId,
    stock: item.stock,
    modelled: item.modelled,
    caution: item.caution,
  );
  return addItem(v, scaled, t, shown: shown, quiet: quiet);
}

/// Adds one dispense of [item]. Returns false (and notes why) if refused.
/// [shown] is what the learner is told was added (the true volume stays hidden);
/// [quiet] is for burette drops and runs: no "poured in" note or repeated caution.
bool addItem(Vessel v, LabItem item, double t,
    {String? shown, bool quiet = false}) {
  final addVol = item.volumeMl;
  v.centrifuged = false; // adding anything stirs up a packed pellet
  v.settled.clear(); // …and lifts settled sediment back into suspension
  if (v.volumeMl + addVol + (addVol > 0 ? filmMl(v) : 0) > v.capacityMl) {
    v.note(
        t,
        'The flask would overflow (capacity ${v.capacityMl.round()} mL). '
        'Nothing was added.',
        kind: ObsKind.warning,
        type: 'overflow',
        ruleId: 'law.capacity',
        params: {'capacityMl': v.capacityMl.round()});
    return false;
  }
  // The film left in an unrinsed vessel joins the first liquid to go in. A solid by
  // itself does not take it up.
  if (addVol > 0) flushUnrinsed(v, t, _roomTempC);
  if (addVol > 0) {
    final total = v.volumeMl + addVol;
    v.tempC = v.volumeMl > 0
        ? (v.tempC * v.volumeMl + _roomTempC * addVol) / total
        : _roomTempC;
    v.volumeMl = total;
  }
  final before = v.species.entries
      .where((e) => e.value > _eps)
      .map((e) => e.key)
      .toList();
  item.adds.forEach((s, n) {
    v.species[s] = v.amount(s) + n;
    // A solid reagent brings its particle form along for the surface-area factor.
    final form = item.form;
    if (form != null && n > 0 && s.endsWith('(s)')) {
      final byForm = v.forms.putIfAbsent(s, () => <String, double>{});
      byForm[form] = (byForm[form] ?? 0) + n;
    }
  });
  final ind = item.indicator;
  if (ind != null) {
    if (!v.indicators.contains(ind)) v.indicators.add(ind);
    final prev = v.indicatorDrops[ind] ?? 0;
    final after = prev + _drops(addVol);
    v.indicatorDrops[ind] = after;
    if (prev <= _maxSensibleDrops && after > _maxSensibleDrops) {
      v.note(
          t,
          'That is ${_plain(after)} drops of indicator. 2–3 drops are enough: extra '
          'indicator can shift the end point and wastes reagent.',
          kind: ObsKind.warning,
          type: 'indicator',
          ruleId: 'law.indicator-drops',
          params: {'drops': _plain(after)});
    }
  }

  final newUnmodelled = !item.modelled && !v.unmodelled.contains(item.name);
  if (newUnmodelled) v.unmodelled.add(item.name);
  if (quiet) {
    if (newUnmodelled) {
      v.note(
          t,
          'EduLabs does not model ${item.name} yet: no reactions or pH are '
          'shown while it is in the flask.',
          kind: ObsKind.warning,
          type: 'unsupported',
          ruleId: 'model.unmodelled',
          params: {'item': item.id});
    } else if (item.modelled) {
      _warnIfUnsupported(v, item, before, t);
    }
    return true;
  }
  final verb = item.kind == ItemKind.liquid ? 'poured in' : 'added';
  final vol = shown != null
      ? ' ($shown)'
      : item.kind == ItemKind.indicator
      ? ' (${_drops(addVol)} drops)'
      : addVol > 0
          ? ' (${_fmt(addVol)} mL)'
          : '';
  v.note(t, '${item.name} $verb$vol.', kind: ObsKind.info,
      type: item.kind == ItemKind.indicator ? 'indicator' : 'added',
      ruleId: item.kind == ItemKind.indicator ? 'action.indicator' : 'action.add',
      params: {'item': item.id, 'volumeMl': addVol});
  if (item.kind == ItemKind.solid && v.volumeMl == 0) {
    v.note(t, 'The solid sits in an empty beaker. Add a liquid to see any '
        'reaction.', kind: ObsKind.info,
        type: 'observation', ruleId: 'law.solid-alone');
  }
  final caution = item.caution;
  if (caution != null) {
    v.note(t, '⚠ $caution', kind: ObsKind.warning,
        type: 'hazard', ruleId: 'item.caution', params: {'item': item.id});
  }
  if (!item.modelled) {
    v.note(
        t,
        'EduLabs does not model ${item.name} yet: no reactions or pH are shown '
        'while it is in the beaker. Its label, hazards and handling are real.',
        kind: ObsKind.warning,
        type: 'unsupported',
        ruleId: 'model.unmodelled',
        params: {'item': item.id});
  } else {
    _warnIfUnsupported(v, item, before, t);
  }
  return true;
}

/// A count as JavaScript prints it: a whole number without ".0".
num _plain(double x) => x == x.roundToDouble() ? x.toInt() : x;

String _fmt(double x) =>
    x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(1);

/* ---------- Stage 4: consequences — contamination carry-over and stoppered pressure ---------- */

/// The liquid clinging to unrinsed glass, cm³.
double filmMl(Vessel v) => v.film?.ml ?? 0;

/// A vessel is about to be emptied without rinsing: a film ([filmLeftMl]) of what it
/// holds stays on the glass, or all of it if there is no more. It is taken out of the
/// contents, so what leaves is the rest, and nothing is counted twice. [stays] is how
/// much of a solid lies at the bottom: that is no part of the film. The film joins the
/// next contents (see [flushUnrinsed]), so an unrinsed flask contaminates what you put
/// in it afterwards. Mirrors leaveFilm() in the TS engine.
void leaveFilm(Vessel v, [double Function(String)? stays]) {
  if (!(v.volumeMl > 0)) return;
  final ml = math.min(filmLeftMl, v.volumeMl);
  final f = ml / v.volumeMl;
  for (final e in v.species.entries.toList()) {
    final s = e.key, n = e.value;
    final m = math.max(0.0, n - (stays == null ? 0.0 : stays(s))) * f;
    if (!(m > 0)) continue;
    v.species[s] = n - m;
    v.unrinsed[s] = (v.unrinsed[s] ?? 0) + m;
    v.forms[s]?.updateAll((_, moles) => moles * (1 - m / n));
  }
  final film = v.film ??= Film();
  film.ml += ml;
  for (final e in v.indicatorDrops.entries.toList()) {
    final id = e.key, n = e.value;
    if (!(n > 0)) continue;
    v.indicatorDrops[id] = n * (1 - f);
    film.drops[id] = (film.drops[id] ?? 0) + n * f;
  }
  v.volumeMl = ml == v.volumeMl ? 0 : v.volumeMl - ml;
}

/// The film on unrinsed glass joins the liquid that is going in: its substances, its
/// own liquid and its indicator. It brings no heat: empty glass takes the temperature
/// of what goes in ([tempC]). A trace of indicator is kept count of, but is too little
/// to colour anything, so it is not listed among the indicators you can see.
void flushUnrinsed(Vessel v, double t, double tempC) {
  final film = v.film;
  if (film != null) {
    if (!(v.volumeMl > 0)) v.tempC = tempC;
    v.volumeMl += film.ml;
    film.drops.forEach((id, n) {
      v.indicatorDrops[id] = (v.indicatorDrops[id] ?? 0) + n;
    });
    v.film = null;
  }
  if (v.unrinsed.isEmpty) return;
  v.unrinsed.forEach((s, n) {
    if (n > 0) v.species[s] = v.amount(s) + n;
  });
  v.unrinsed.clear();
  v.note(
      t,
      'This vessel was not rinsed after its last use: traces of the previous '
      'contents are still in it, so the result may be contaminated.',
      kind: ObsKind.warning,
      type: 'contamination',
      ruleId: 'law.contamination');
}

/// Absolute pressure inside a stoppered vessel (atm): the air already in the
/// headspace (1 atm) plus the moles of gas trapped by the stopper (ideal gas
/// law; headspace = capacity − liquid volume). Null while the vessel is open —
/// steam pressure from boiling is not modelled, only gases that are given off.
double? pressureAtm(Vessel v) {
  if (!v.sealed) return null;
  var n = 0.0;
  for (final m in v.headGas.values) {
    n += m;
  }
  final headMl = math.max(v.capacityMl - v.volumeMl, 1.0);
  final pPa = n * _gasR * (v.tempC + 273.15) / (headMl * 1e-6);
  return 1 + pPa / 101325;
}

/// Stopper the vessel: gases given off can no longer escape.
void seal(Vessel v, double t) {
  if (v.sealed) return;
  v.sealed = true;
  v.note(
      t,
      'The vessel is stoppered: gas can no longer escape, so pressure will '
      'build up if anything gives off gas.',
      kind: ObsKind.info,
      type: 'sealed',
      ruleId: 'action.seal');
}

/// Remove the stopper: the trapped gas escapes into the room.
void unseal(Vessel v, double t) {
  if (!v.sealed) return;
  v.sealed = false;
  v.headGas.clear();
  v.note(t, 'The stopper is out: the trapped gas escapes into the room.',
      kind: ObsKind.info, type: 'sealed', ruleId: 'action.unseal');
}

/// End-of-tick step for a stoppered vessel: trap the gas given off this tick,
/// then check the pressure. The stopper always fails first — a safe, loud pop
/// instead of bursting glass.
void _pressureStep(Vessel v, double dt, double t) {
  v.gasRate.forEach((s, rate) {
    final n = rate * dt;
    if (n > 0) v.headGas[s] = (v.headGas[s] ?? 0) + n;
  });
  final p = pressureAtm(v)!;
  if (p > burstAtm) {
    v.sealed = false;
    v.headGas.clear();
    v.note(
        t,
        'The stopper pops out: the pressure reached ${p.toStringAsFixed(1)} atm '
        '— far too much for a stoppered flask. Never seal a vessel that is '
        'giving off gas or being heated.',
        kind: ObsKind.warning,
        type: 'pressure',
        ruleId: 'apparatus.pressure',
        params: {'atm': (p * 100).round() / 100});
  }
}

/// `apparatus.pressure.burstAtm` from instruments.json (the safe failure pressure).
final double burstAtm = apparatusValue('pressure', 'burstAtm', 1.5);

void _warnIfUnsupported(
    Vessel v, LabItem item, List<String> before, double t) {
  bool reactive(String s) => !labSpectators.contains(s) && !s.endsWith('(g)');
  // A solid that simply dissolves is judged by what it dissolves into.
  Iterable<String> expand(String s) {
    for (final r in labReactions) {
      if (r.mode == ReactionMode.instant &&
          r.reactants.length == 1 &&
          r.reactants.containsKey(s)) {
        return r.products.keys;
      }
    }
    return [s];
  }

  final added = item.adds.keys.expand(expand).where(reactive);
  final existing = before.expand(expand).where(reactive);
  for (final a in added) {
    for (final b in existing) {
      if (a == b) continue;
      final verdict = classifyPair(a, b);
      if (verdict.kind == 'no_reaction') {
        v.note(t, 'No reaction: ${verdict.reason}',
            kind: ObsKind.info,
            type: 'no_reaction',
            ruleId: verdict.ruleId,
            params: {'a': a, 'b': b});
      } else if (verdict.kind == 'predicts') {
        v.note(
            t,
            '${verdict.reason} EduLabs has no modelled experiment for this '
                'combination yet, so no result is shown.',
            kind: ObsKind.warning,
            type: 'predicted',
            ruleId: verdict.ruleId,
            params: {'a': a, 'b': b});
      } else if (verdict.kind == 'not_simulated') {
        v.note(
            t,
            'EduLabs has no modelled data for $a with $b yet, so no result '
                'is shown.',
            kind: ObsKind.warning,
            type: 'not_simulated',
            ruleId: 'not-simulated',
            params: {'a': a, 'b': b});
      }
      // "covered" stays silent: the reaction itself speaks on the next tick.
    }
  }
}

double _aqueousConcProduct(Vessel v, LabReaction r) {
  final litres = math.max(v.volumeMl / 1000, _eps);
  var p = 1.0;
  for (final s in r.reactants.keys) {
    if (_isAqueous(s)) p *= v.amount(s) / litres;
  }
  return p;
}

const _gasR = 8.314; // J/(mol K)
const _boilC = 100.0;
const _latentJPerG = 2260.0; // water, at 100 °C

/// Arrhenius factor from 25 °C: exp(−Ea/R · (1/T − 1/298.15)).
double arrhenius(double? eaKJ, double tempC) {
  if (eaKJ == null || eaKJ == 0) return 1;
  return math.exp(-eaKJ * 1000 / _gasR * (1 / (tempC + 273.15) - 1 / 298.15));
}

/// Surface-area multiplier per particle form: relative areas for a school bench,
/// not measured values. Mirrors FORM_FACTORS in the TS engine.
const _formFactors = <String, double>{'powder': 4, 'granules': 2, 'ribbon': 1, 'chips': 1};

/// Stirring refreshes the liquid at the solid's surface: about twice the rate
/// (teaching approximation). Mirrors STIR_FACTOR in the TS engine.
const _stirFactor = 2.0;

/// Combined surface-area factor of a reaction's solid reactants: the amount-weighted
/// mean of their recorded particle forms (4 powder / 2 granules / 1 ribbon or chips).
/// A solid with no recorded form — formed in the vessel, e.g. a precipitate —
/// counts as 1 lump. Mirrors formFactor() in the TS engine.
double formFactor(Vessel v, LabReaction r) {
  var f = 1.0;
  for (final s in r.reactants.keys) {
    if (!s.endsWith('(s)')) continue;
    final byForm = v.forms[s];
    if (byForm == null) continue;
    var moles = 0.0;
    var area = 0.0;
    byForm.forEach((form, n) {
      if (n > 0) {
        moles += n;
        area += n * (_formFactors[form] ?? 1);
      }
    });
    if (moles > _eps) f *= area / moles;
  }
  return f;
}

/// Rate constant for a surface reaction at the vessel's temperature (with autocatalysis).
double rateConstant(Vessel v, LabReaction r) {
  var k = r.rateK * arrhenius(r.eaKJ, v.tempC);
  k *= formFactor(v, r);
  if (v.stirred) k *= _stirFactor;
  final a = r.autocatSpecies;
  if (a != null && r.autocatHalfConc > 0) {
    final litres = math.max(v.volumeMl / 1000, _eps);
    k *= 1 + v.amount(a) / litres / r.autocatHalfConc;
  }
  return k;
}

/// Heating and cooling: power in, a water bath, and loss to the room. Water approximation
/// (1 mL = 1 g, 4.18 J/g K); at 100 °C extra heat boils water away (2260 J/g).
void heatStep(Vessel v, double dt, double t) {
  if (!(v.volumeMl > 0)) return;
  final heatCap = v.volumeMl * _waterHeatCapacity;
  if (v.heatW > 0) v.tempC += v.heatW * dt / heatCap;
  final bath = v.bathC;
  if (bath != null) {
    final tau = 40 + v.volumeMl * 1.2;
    v.tempC += (bath - v.tempC) * (1 - math.exp(-dt / tau));
  } else {
    v.tempC += (_roomTempC - v.tempC) * (1 - math.exp(-dt / 180));
  }
  if (v.tempC > _boilC) {
    final excessJ = (v.tempC - _boilC) * heatCap;
    v.volumeMl = math.max(0, v.volumeMl - excessJ / _latentJPerG);
    v.tempC = _boilC;
  }
  final boiling = v.tempC >= _boilC - 0.05 && v.heatW > 0;
  if (boiling && v.boilingSince == null) {
    v.boilingSince = t;
    v.note(
        t,
        'The liquid is boiling: steam rises and water is boiling away, so the '
        'solution is getting more concentrated.',
        kind: ObsKind.info,
        type: 'observation',
        ruleId: 'law.boiling');
  } else if (!boiling) {
    v.boilingSince = null;
  }
}

/// Advances the vessel by [dt] seconds; [t] is the session clock.
/// Suspended solids sink to the bottom over time (exponential, τ per species from
/// separation.json). Stirring lifts the sediment back into suspension, and adding
/// anything clears it (addItem). A solid counts as fully settled once 99% has sunk —
/// the observation fires then, so the label, pouring and decanting all see one clean
/// suspended/settled split. Level-1 simplifications: τ does not depend on particle
/// size, vessel depth or flocculation. Mirrors settleStep in the TS engine.
void _settle(Vessel v, double dt, double t) {
  if (v.stirred) {
    v.settled.clear();
    return;
  }
  for (final s in v.species.keys.toList()) {
    if (!s.endsWith('(s)') || settledSolids.contains(s)) continue;
    final total = v.amount(s);
    if (!(total > _eps)) {
      v.settled.remove(s);
      continue;
    }
    final done = math.min(v.settled[s] ?? 0.0, total);
    final suspended = total - done;
    if (!(suspended > _eps)) {
      v.settled[s] = done;
      continue;
    }
    final next = done + suspended * (1 - math.exp(-dt / settleTau(s)));
    if (total - next <= total * 0.01) {
      v.settled[s] = total; // 99% sunk: treat as fully settled
      if (total - done > total * 0.01) {
        String? ppt;
        for (final x in labPrecipitates) {
          if (x.species == s) {
            ppt = x.label;
            break;
          }
        }
        v.note(
            t,
            ppt == null
                ? 'The solid settles to the bottom of the flask.'
                : 'The $ppt precipitate settles to the bottom of the flask.',
            kind: ObsKind.observation,
            type: 'settling',
            ruleId: 'law.settling',
            params: {'species': s, 'tauS': settleTau(s)});
      }
    } else {
      v.settled[s] = next;
    }
  }
}

void step(Vessel v, double dt, double t) {
  v.gasRate = {};
  if (v.volumeMl > 0) {
    for (final r in labReactions) {
      var maxExtent = double.infinity;
      r.reactants
          .forEach((s, c) => maxExtent = math.min(maxExtent, v.amount(s) / c));
      if (!(maxExtent > _eps)) continue;

      var extent = maxExtent;
      if (r.mode == ReactionMode.surface) {
        extent = math.min(maxExtent, rateConstant(v, r) * _aqueousConcProduct(v, r) * dt);
      }
      // Slow reactions can move less than _eps per step and still matter over a minute.
      if (!(extent > 0)) continue;

      // Cumulative extent per reaction: capped by the limiting reagent above, so it
      // never drives an amount negative and freezes once a reactant is exhausted.
      v.progress[r.id] = (v.progress[r.id] ?? 0) + extent;

      r.reactants.forEach((s, c) {
        final left = math.max(0.0, v.amount(s) - c * extent);
        v.species[s] = left;
        // Solid used up: forget its particle form.
        if (left <= _eps) v.forms.remove(s);
      });
      r.products.forEach((s, c) {
        if (s.endsWith('(g)')) {
          v.gasRate[s] = (v.gasRate[s] ?? 0) + c * extent / math.max(dt, _eps);
          v.lastGasAt[s] = t;
        } else {
          v.species[s] = v.amount(s) + c * extent;
        }
      });

      // Heat released warms the liquid (water approximation: 1 mL = 1 g).
      final joules = -r.deltaHkJ * 1000 * extent;
      v.tempC += joules / (v.volumeMl * _waterHeatCapacity);

      final last = v.lastActiveAt[r.id];
      if (last == null || t - last > 3) {
        for (final o in r.observations) {
          v.note(t, o,
              kind: ObsKind.observation,
              type: 'reaction',
              ruleId: r.id,
              params: {'equation': r.equation, 'name': r.name});
        }
      }
      v.lastActiveAt[r.id] = t;
    }
  }
  if (v.volumeMl > 0) {
    _settle(v, dt, t);
    _equilibrateCarbonate(v, dt, t);
    heatStep(v, dt, t);
  } else {
    v.eqPH = null;
    v.tempC += (_roomTempC - v.tempC) * (1 - math.exp(-dt / 180));
  }

  // Stage 4: a stoppered vessel traps the gas given off this tick and may pop its stopper.
  if (v.sealed) _pressureStep(v, dt, t);
}

/// Advances the vessel by whole fixed ticks of 0.05 s for [seconds] and returns
/// the new session time. Exactly equivalent to calling [step] in a loop (same
/// order, same floats) — this is the fast-forward path for "instant" behaviour
/// and tests, while the 20 ticks/sim-second loop stays the normal drive.
double fastForward(Vessel v, double seconds, double t, [double tickDt = 0.05]) {
  final ticks = (seconds / tickDt).round();
  for (var i = 0; i < ticks; i++) {
    t += tickDt;
    step(v, tickDt, t);
  }
  return t;
}

/// Weak acid/base step for dissolved carbonate (same model as the web
/// bench). Solves the proton balance for [H+] with Kw and carbonic acid
/// Ka1/Ka2, shares carbonate between CO3^2-, HCO3- and H2CO3, and keeps any
/// left-over strong acid or alkali as a net H+ or OH- amount. Dissolved CO2
/// above saturation escapes as gas. Level 1: activities = concentrations,
/// heat of protonation ignored.
void _equilibrateCarbonate(Vessel v, double dt, double t) {
  final c = labCarbonate;
  final sCO3 = c.species[0], sHCO3 = c.species[1], sH2CO3 = c.species[2];
  final ct = v.amount(sCO3) + v.amount(sHCO3) + v.amount(sH2CO3);
  if (ct <= _eps) {
    v.eqPH = null;
    return;
  }
  final litres = v.volumeMl / 1000;
  final ka1 = math.pow(10, -c.pKa1).toDouble();
  final ka2 = math.pow(10, -c.pKa2).toDouble();
  final protons = v.amount('H+') -
      v.amount('OH-') +
      v.amount(sHCO3) +
      2 * v.amount(sH2CO3);
  final conc = ct / litres;
  double f(double h) {
    final d = h * h + h * ka1 + ka1 * ka2;
    return h - _kw / h + conc * ((h * ka1 + 2 * h * h) / d) - protons / litres;
  }

  var lo = -15.0, hi = 1.5; // log10 [H+]
  for (var i = 0; i < 90; i++) {
    final mid = (lo + hi) / 2;
    if (f(math.pow(10, mid).toDouble()) > 0) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  final h = math.pow(10, (lo + hi) / 2).toDouble();
  final d = h * h + h * ka1 + ka1 * ka2;
  v.species[sH2CO3] = ct * (h * h / d);
  v.species[sHCO3] = ct * (h * ka1 / d);
  v.species[sCO3] = ct * (ka1 * ka2 / d);
  final strong = (h - _kw / h) * litres;
  v.species['H+'] = math.max(0.0, strong);
  v.species['OH-'] = math.max(0.0, -strong);
  v.eqPH = -math.log(h) / math.ln10;

  final excess = v.amount(sH2CO3) / litres - c.co2SaturationM;
  if (excess > 0) {
    final escaped = excess * litres * (1 - math.exp(-dt / 1.5));
    if (escaped > _eps) {
      v.species[sH2CO3] = v.amount(sH2CO3) - escaped;
      v.gasRate['CO2(g)'] =
          (v.gasRate['CO2(g)'] ?? 0) + escaped / math.max(dt, _eps);
      v.lastGasAt['CO2(g)'] = t;
      final last = v.lastActiveAt['co2-escape'];
      if (last == null || t - last > 3) {
        v.note(t, 'Effervescence: bubbles of a colourless gas (carbon '
            'dioxide) are given off.',
            kind: ObsKind.observation,
            type: 'observation',
            ruleId: 'law.carbonate-equilibrium');
      }
      v.lastActiveAt['co2-escape'] = t;
    }
  }
}

/// pH of the liquid; NaN when empty or when it holds a substance the engine
/// does not model.
double pH(Vessel v) {
  final litres = v.volumeMl / 1000;
  if (litres <= 0) return double.nan;
  if (v.unmodelled.isNotEmpty) return double.nan;
  final eq = v.eqPH;
  if (eq != null) return eq;
  final h = v.amount('H+') / litres;
  final oh = v.amount('OH-') / litres;
  if (h > 1e-7) return math.max(0.0, -math.log(h) / math.ln10);
  if (oh > 1e-7) return math.min(14.0, 14 + math.log(oh) / math.ln10);
  return 7;
}

int _mix(int a, int b, double w) {
  int ch(int c, int shift) => (c >> shift) & 0xFF;
  int lerp(int x, int y) => (x + (y - x) * w).round().clamp(0, 255).toInt();
  final r = lerp(ch(a, 16), ch(b, 16));
  final g = lerp(ch(a, 8), ch(b, 8));
  final bl = lerp(ch(a, 0), ch(b, 0));
  return 0xFF000000 | (r << 16) | (g << 8) | bl;
}

LabReadings readings(Vessel v) {
  final litres = v.volumeMl / 1000;
  final p = pH(v);
  var color = 0xFFDFF1FF;
  var alpha = 0.35;
  var label = 'colourless';

  for (final c in labColours) {
    final m = litres > 0 ? v.amount(c.species) / litres : 0.0;
    if (m <= c.minM) continue;
    final needs = c.withSpecies;
    if (needs != null && !(v.amount(needs) > _eps)) continue;
    final w = math.min(1.0, m / c.fullM);
    color = _mix(color, c.color, 0.35 + 0.65 * w);
    alpha = math.max(alpha, 0.45 + 0.35 * w);
    final below = c.diluteBelowM;
    label = below != null && m < below ? c.diluteLabel! : c.label;
  }
  for (final id in v.indicators) {
    final ranges = labIndicators[id];
    if (ranges == null || ranges.isEmpty || p.isNaN) continue;
    var idx = ranges.indexWhere((r) => p <= r.maxPH);
    if (idx == -1) idx = ranges.length - 1;
    final sel = ranges[idx];
    final prev = idx > 0 ? ranges[idx - 1] : null;
    final next = idx + 1 < ranges.length ? ranges[idx + 1] : null;
    // The liquid colour fades across each range boundary over ±0.5 pH unit (a real
    // indicator changes over about ±1 pH around its pKa — teaching approximation), so
    // the display never snaps from one colour to the next. The LABEL still flips
    // exactly at the boundary, as before.
    var tint = sel.color;
    var a = sel.alpha;
    if (prev != null && p < prev.maxPH + 0.5) {
      final w = p - prev.maxPH + 0.5;
      tint = _mix(prev.color, sel.color, w);
      a = prev.alpha + (sel.alpha - prev.alpha) * w;
    } else if (next != null && p > sel.maxPH - 0.5) {
      final w = p - sel.maxPH + 0.5;
      tint = _mix(sel.color, next.color, w);
      a = sel.alpha + (next.alpha - sel.alpha) * w;
    }
    if (a > 0) {
      var maxA = 0.0;
      for (final r in ranges) {
        if (r.alpha > maxA) maxA = r.alpha;
      }
      color = _mix(color, tint, 0.85 * a / math.max(maxA, 1e-9));
      alpha = math.max(alpha, a);
    }
    if (sel.alpha > 0) label = sel.label;
  }
  // Precipitates: the largest one sets the cloudiness colour and label. Only what is
  // still SUSPENDED clouds the liquid; once it has sunk to the bottom the label says so.
  var precipitate = 0.0;
  PrecipitateColour? top;
  var topN = 0.0;
  PrecipitateColour? cloudy;
  var cloudyN = 0.0;
  for (final pc in labPrecipitates) {
    final n = v.amount(pc.species);
    precipitate += n;
    if (n > 1e-5 && n > topN) {
      top = pc;
      topN = n;
    }
    final susp = n - math.min(v.settled[pc.species] ?? 0.0, n);
    if (susp > 1e-5 && susp > cloudyN) {
      cloudy = pc;
      cloudyN = susp;
    }
  }
  final cloudyPpt = cloudy;
  final topPpt = top;
  if (cloudyPpt != null) {
    color = _mix(color, cloudyPpt.color, 0.5);
    alpha = math.max(alpha, 0.8);
    label = '$label, cloudy ${cloudyPpt.label} precipitate';
  } else if (topPpt != null) {
    label = '$label, settled ${topPpt.label} precipitate';
  }
  final bubbleRate = v.gasRate.values.fold<double>(0, (a, b) => a + b);
  return LabReadings(
    volumeMl: v.volumeMl,
    tempC: v.tempC,
    pH: p,
    liquidColor: color,
    liquidAlpha: alpha,
    colourLabel: label,
    bubbleRate: bubbleRate,
    mg: v.amount('Mg(s)'),
    caco3: v.amount('CaCO3(s)'),
    cu: v.amount('Cu(s)'),
    precipitate: precipitate,
    pressureAtm: pressureAtm(v),
    precipitateColor: top?.color ?? 0xFF8EC5F0,
    boiling: v.boilingSince != null,
  );
}

enum GasTest { splint, limewater }

/// Classic school gas tests at the mouth of the beaker.
String gasTest(Vessel v, GasTest test, double t) {
  bool recent(String g) {
    final at = v.lastGasAt[g];
    return at != null && t - at < 5;
  }

  final String result;
  if (test == GasTest.splint) {
    if (recent('H2(g)')) {
      result = 'Burning splint: squeaky pop. Hydrogen gas is present.';
    } else if (recent('CO2(g)')) {
      result = 'Burning splint: the flame goes out. The gas does not support '
          'burning (try limewater).';
    } else {
      result = 'Burning splint: no change. No gas is being given off.';
    }
  } else {
    result = recent('CO2(g)')
        ? 'Limewater turns milky. Carbon dioxide is present.'
        : 'Limewater stays clear. No carbon dioxide detected.';
  }
  v.note(t, result, kind: ObsKind.test, type: 'measured', ruleId: 'test.$test');
  return result;
}
