// Separation techniques on engine vessels: pouring a portion (into a test tube),
// filtration, centrifuging and decanting, the separating funnel and distillation.
// Mirror of src/engine/separation.ts; data from src/data/separation.json.

import 'dart:convert';
import 'dart:math' as math;

import 'chem_engine.dart';
import 'instruments.dart';

// BEGIN GENERATED separation-json (python3 chemicals/tools/gen_dart_data.py)
const String separationJson = r'''
{
 "_about": "Physical data used by the separation engine (filtration, centrifuge, separating funnel, distillation). Water is the solvent for everything else.",
 "water": {
  "density": 0.998,
  "bp": 100,
  "_basis": "Standard values (0.998 g/mL at 20 °C, 100 °C at 1 atm)"
 },
 "liquids": {
  "C6H14(l)": {
   "name": "hexane",
   "density": 0.659,
   "bp": 69,
   "molarMass": 86.18,
   "waterSolubility_g_per_100g": 0.0014,
   "_basis": "Merck/Avantor n-hexane EMSURE: density 0.659 g/cm³ (20 °C), bp 69 °C; solubility 0.0014 g/100 g (CSU Stanislaus solvent table)"
  },
  "CH3COOC2H5(l)": {
   "name": "ethyl ethanoate",
   "density": 0.902,
   "bp": 77,
   "molarMass": 88.11,
   "waterSolubility_g_per_100g": 8.7,
   "_basis": "Density 0.902 g/mL, bp 77 °C (ODU solvent table); solubility 8.7 g/100 g water (LibreTexts / CSU Stanislaus solvent tables)"
  },
  "CH3COCH3(l)": {
   "name": "propanone (acetone)",
   "density": 0.791,
   "bp": 56,
   "molarMass": 58.08,
   "miscible": true,
   "_basis": "Density 0.791 g/mL (20 °C), bp 56 °C, miscible with water (CRC via ATSDR/PubChem; Parchem spec)"
  },
  "kerosene(l)": {
   "name": "kerosene",
   "density": 0.8,
   "bp": 150,
   "molarMass": 167,
   "waterSolubility_g_per_100g": 0,
   "_basis": "EduLabs estimate, not checked against a supplier value: kerosene is a mixture (≈0.78–0.81 g/mL, boils over ≈150–300 °C); bp is the start of the range; molar mass implied by the bench item (5 mL = 0.024 mol)"
  }
 },
 "settledSolids": [
  "Mg(s)",
  "CaCO3(s)",
  "Na2CO3(s)",
  "KMnO4(s)",
  "H2C2O4·2H2O(s)",
  "(NH4)2Fe(SO4)2·6H2O(s)",
  "CO(NH2)2(s)",
  "CaCl2(s)",
  "KHC8H4O4(s)",
  "EBT(s)"
 ],
 "_settledSolids": "Pieces and crystals that stay behind when you pour (ribbon, chips, undissolved crystals). Fine precipitates are suspended and pour with the liquid unless centrifuged or filtered.",
 "settle": {
  "_about": "A suspended solid sinks to the bottom: the still-suspended fraction shrinks exponentially with time constant tau in seconds (about 63% of what is still suspended settles per tau, ~99% after 5 tau). EduLabs estimates for a school bench, not measured rates; stirring or adding anything resuspends the sediment, and pieces in settledSolids are already at the bottom.",
  "defaultTauS": 120,
  "tauS": {
   "Cu(OH)2(s)": 60,
   "Cu(s)": 45,
   "S(s)": 300
  }
 },
 "filterPaperRetainsMl": 1.0,
 "decantLeavesMl": 0.3,
 "distilLeavesMl": 2.0,
 "testTubeMl": 20,
 "_volumes": "EduLabs display values: liquid held by a wet filter paper, liquid left over a packed centrifuge pellet, and the volume left in the flask so it is never distilled to dryness; a 150 × 16 mm test tube holds about 20 cm³."
}
''';
// END GENERATED separation-json

final Map<String, dynamic> _sep =
    jsonDecode(separationJson) as Map<String, dynamic>;

double _d(dynamic x) => (x as num).toDouble();

class LiquidData {
  LiquidData(Map<String, dynamic> j)
      : name = j['name'] as String,
        density = _d(j['density']),
        bp = _d(j['bp']),
        molarMass = _d(j['molarMass']),
        miscible = j['miscible'] == true,
        waterSolubility = _d(j['waterSolubility_g_per_100g'] ?? 0);
  final String name;
  final double density, bp, molarMass, waterSolubility;
  final bool miscible;
}

final Map<String, LiquidData> sepLiquids = {
  for (final e in (_sep['liquids'] as Map<String, dynamic>).entries)
    e.key: LiquidData(e.value as Map<String, dynamic>)
};
final double waterDensity = _d(_sep['water']['density']);
final double waterBp = _d(_sep['water']['bp']);
final List<String> settledSolids = List<String>.from(_sep['settledSolids'] as List);

/// Settling time constant τ (s) for a suspended solid: the still-suspended fraction
/// shrinks exponentially (≈63% of what is still suspended settles per τ). Per-species
/// values and the default live in separation.json `settle` (the TS engine reads the
/// same file directly).
double settleTau(String s) {
  final spec = _sep['settle'];
  if (spec is! Map) return 120;
  final tau = (spec['tauS'] as Map?)?[s];
  if (tau is num) return tau.toDouble();
  final dflt = spec['defaultTauS'];
  return dflt is num ? dflt.toDouble() : 120;
}
final double filterPaperRetainsMl = _d(_sep['filterPaperRetainsMl']);
final double decantLeavesMl = _d(_sep['decantLeavesMl']);
final double distilLeavesMl = _d(_sep['distilLeavesMl']);
final double testTubeMl = _d(_sep['testTubeMl']);

/* Stage 4 bench-consequence limits (splash, hot handling) — instruments.json
   `apparatus`; the web engine reads the same block from the JSON directly. */

double get _narrowUpToMl => apparatusValue('pour', 'narrowUpToMl', 50);
double get _splashLossPct => apparatusValue('pour', 'splashLossPct', 0.25);
double get _hotTouchC => apparatusValue('hot', 'touchC', 50);
double get _shockFromC => apparatusValue('hot', 'shockFromC', 60);
double get _shockToC => apparatusValue('hot', 'shockToC', 40);

/// Pour speed (cm³/s) above which a pour into a narrow/wide receiver splashes.
double _splashAboveMlS(bool narrow) {
  final pour = apparatusSpec['pour'];
  final above = pour is Map ? pour['splashAboveMlS'] : null;
  final v = above is Map ? above[narrow ? 'narrow' : 'wide'] : null;
  return v is num ? v.toDouble() : (narrow ? 4 : 12);
}

/// A test tube or small cylinder: narrow mouths splash far more easily than beakers.
bool _isNarrow(Vessel v) => v.capacityMl <= _narrowUpToMl;

/// Handling a vessel above the hot-to-touch temperature is a safety slip (Stage 4).
void _warnHot(Vessel v, double t) {
  if (v.tempC >= _hotTouchC) {
    v.note(
        t,
        'The vessel is at ${v.tempC.toStringAsFixed(0)} °C — too hot to '
        'handle: use tongs or a heatproof mat.',
        kind: ObsKind.warning,
        type: 'hot',
        ruleId: 'apparatus.hot.touch',
        params: {'tempC': v.tempC.round()});
  }
}

bool _isSolid(String s) => s.endsWith('(s)');
bool _isSettled(String s) => settledSolids.contains(s);

double organicVolume(Vessel v, String s) {
  final d = sepLiquids[s];
  return d == null ? 0 : v.amount(s) * d.molarMass / d.density;
}

double waterVolume(Vessel v) {
  var org = 0.0;
  for (final s in v.species.keys) {
    if (sepLiquids.containsKey(s)) org += organicVolume(v, s);
  }
  return math.max(0, v.volumeMl - org);
}

void _moveFraction(Vessel from, Vessel to, double f, bool Function(String) pick,
    double volumeMl, [double Function(String)? settledOf]) {
  for (final e in from.species.entries.toList()) {
    if (!pick(e.key) || !(e.value > 0)) continue;
    // Sediment stays behind: only the suspended part of a settled solid pours over.
    final st = settledOf == null ? 0.0 : settledOf(e.key);
    final m = math.max(0.0, e.value - st) * f;
    from.species[e.key] = e.value - m;
    to.species[e.key] = to.amount(e.key) + m;
    // Particle forms travel with the solid they describe (Stage 4: a pour used to lose them).
    final by = from.forms[e.key];
    if (by != null && m > 0) {
      final ff = m / e.value;
      for (final fe in by.entries.toList()) {
        final moved = fe.value * ff;
        final left = fe.value - moved;
        if (left <= 1e-15) {
          by.remove(fe.key);
        } else {
          by[fe.key] = left;
        }
        final toBy = (to.forms[e.key] ??= <String, double>{});
        toBy[fe.key] = (toBy[fe.key] ?? 0) + moved;
      }
      if (by.isEmpty) from.forms.remove(e.key);
    }
  }
  for (final e in from.indicatorDrops.entries.toList()) {
    final m = e.value * f;
    from.indicatorDrops[e.key] = e.value - m;
    to.indicatorDrops[e.key] = (to.indicatorDrops[e.key] ?? 0) + m;
    // A trace from a film is not seen.
    if (from.indicators.contains(e.key) && !to.indicators.contains(e.key)) {
      to.indicators.add(e.key);
    }
  }
  final before = to.volumeMl;
  to.volumeMl += volumeMl;
  from.volumeMl = math.max(0, from.volumeMl - volumeMl);
  to.tempC = to.volumeMl > 0
      ? (to.tempC * before + from.tempC * volumeMl) / to.volumeMl
      : from.tempC;
  for (final u in from.unmodelled) {
    if (!to.unmodelled.contains(u)) to.unmodelled.add(u);
  }
}

/// A splash or overflow runs onto the bench and is lost for good: scale
/// everything by (1 − f). Settled sediment is left alone — the clamp in
/// settleStep/readings keeps it honest.
void _loseFraction(Vessel v, double f) {
  final keep = 1 - f;
  for (final s in v.species.keys.toList()) {
    v.species[s] = math.max(0, v.amount(s) * keep);
  }
  for (final id in v.indicatorDrops.keys.toList()) {
    v.indicatorDrops[id] = v.indicatorDrops[id]! * keep;
  }
  for (final s in v.forms.keys.toList()) {
    final by = v.forms[s]!;
    for (final form in by.keys.toList()) {
      final left = (by[form] ?? 0) * keep;
      if (left <= 1e-15) {
        by.remove(form);
      } else {
        by[form] = left;
      }
    }
    if (by.isEmpty) v.forms.remove(s);
  }
  v.volumeMl *= keep;
}

/// How much of each solid lies at the bottom, and so is no part of a film.
double Function(String) _sediment(Vessel v) =>
    (s) => _isSettled(s) ? double.infinity : (v.settled[s] ?? 0.0);

/// Pour [ml] of the well-mixed liquid; suspended precipitate goes, settled solids stay.
/// Returns the volume that landed in the receiver.
///
/// Stage 4 consequences: pouring faster than the receiver takes splashes (a quarter
/// of the pour runs onto the bench), asking for more than the room overflows onto
/// the bench, a hot source or cold receiver is a hazard worth saying, and an
/// unrinsed receiver adds its film. A source that is emptied keeps a film, taken out
/// of what is poured; [clings] is false for a pipette, which is calibrated for what it
/// delivers. [rateMlS] is the pour rate in cm³/s (the UI's careful/steady/quick
/// choice); without it no splash is judged.
double transfer(Vessel from, Vessel to, double ml, double t,
    [double? rateMlS, bool clings = true]) {
  var avail = from.volumeMl;
  final room = math.max(0.0, to.capacityMl - to.volumeMl - filmMl(to));
  var requested = math.max(0.0, math.min(ml, avail));
  if (!(requested > 0)) return 0;
  _warnHot(from, t);
  if (from.tempC >= _shockFromC &&
      to.tempC <= _shockToC &&
      _isNarrow(to)) {
    from.note(
        t,
        'Hot liquid into a cold narrow vessel: the glass can crack from the '
        'sudden change. Warm the receiver with a little warm water first.',
        kind: ObsKind.warning,
        type: 'shock',
        ruleId: 'apparatus.hot.shock',
        params: {
          'fromC': from.tempC.round(),
          'toC': to.tempC.round(),
        });
  }

  var into = 0.0;
  var spill = 0.0;
  var splash = 0.0;
  void share() {
    into = math.min(requested, room);
    spill = requested - into; // the receiver was full: it runs down the outside
    splash = 0;
    if (into > 0 &&
        rateMlS != null &&
        rateMlS > _splashAboveMlS(_isNarrow(to))) {
      splash = into * _splashLossPct;
      // What runs over is lost too: only what is left after both can splash.
      splash = math.min(splash, avail - requested);
    }
  }

  share();
  if (clings && into + splash + spill >= avail - 1e-9) {
    leaveFilm(from, _sediment(from)); // the vessel ends empty: a drop stays on the glass
    avail = from.volumeMl;
    requested = math.min(ml, avail);
    if (!(requested > 0)) return 0; // there was only a film's worth
    share();
  }
  final bench = splash + spill; // lost to the bench, not received by anyone
  flushUnrinsed(to, t, from.tempC); // the film in an unrinsed receiver joins what you pour in

  if (bench > 0) _loseFraction(from, bench / avail);
  if (into > 0) {
    _moveFraction(from, to, into / math.max(avail - bench, 1e-9),
        (s) => !_isSettled(s), into, (s) => from.settled[s] ?? 0.0);
  }
  if (splash > 0) {
    from.note(t,
        'Poured too quickly: ${splash.toStringAsFixed(1)} cm³ splashed out and was lost.',
        kind: ObsKind.warning,
        type: 'splash',
        ruleId: 'apparatus.pour.splash',
        params: {'lostMl': (splash * 100).round() / 100});
  }
  if (spill > 0) {
    from.note(t,
        'The receiving vessel was full: ${spill.toStringAsFixed(1)} cm³ ran onto the bench and was lost.',
        kind: ObsKind.warning,
        type: 'overflow',
        ruleId: 'apparatus.pour.overflow',
        params: {'lostMl': (spill * 100).round() / 100});
  }
  if (into > 0) {
    to.note(t, '${into.toStringAsFixed(1)} cm³ poured in.',
        kind: ObsKind.info,
        type: 'poured',
        ruleId: 'action.pour',
        params: {'volumeMl': (into * 100).round() / 100});
  }
  return into;
}

/// Filter into a receiver; every solid stays on the paper (returned as the residue).
Map<String, double> filter(Vessel from, Vessel into, double t) {
  _warnHot(from, t);
  leaveFilm(from, _sediment(from)); // the flask ends empty: a drop stays on the glass
  flushUnrinsed(into, t, from.tempC);
  final residue = <String, double>{};
  for (final e in from.species.entries.toList()) {
    if (_isSolid(e.key) && e.value > 0) {
      residue[e.key] = e.value;
      from.species[e.key] = 0;
    }
  }
  final liquid = from.volumeMl;
  final through = math.max(
      0.0,
      math.min(liquid - filterPaperRetainsMl, into.capacityMl - into.volumeMl));
  if (liquid > 0 && through > 0) {
    _moveFraction(from, into, through / liquid, (s) => !_isSolid(s), through);
  }
  for (final s in from.species.keys.toList()) {
    from.species[s] = 0;
  }
  from.forms.clear(); // the solids left with the paper: no forms remain in the flask
  from.volumeMl = 0;
  from.indicators.clear();
  from.indicatorDrops.clear();
  from.centrifuged = false;
  from.settled.clear(); // nothing left in the vessel to settle
  into.note(
      t,
      'Filtrate collected (${through.toStringAsFixed(1)} cm³).'
      '${residue.isEmpty ? ' The filter paper is clean: there was no solid to remove.' : ''}',
      kind: ObsKind.info,
      type: 'filtered',
      ruleId: 'action.filter',
      params: {
        'volumeMl': (through * 100).round() / 100,
        'solids': residue.length,
      });
  return residue;
}

void centrifuge(Vessel v, double t) {
  _warnHot(v, t);
  v.centrifuged = true;
  for (final e in v.species.entries) {
    if (_isSolid(e.key) && !_isSettled(e.key) && e.value > 1e-9) {
      v.settled[e.key] = e.value; // everything packs down
    }
  }
  final hasPpt = v.species.entries
      .any((e) => _isSolid(e.key) && !_isSettled(e.key) && e.value > 1e-9);
  v.note(
      t,
      hasPpt
          ? 'Centrifuged: the precipitate has packed into a firm pellet at the bottom; the liquid above is clear.'
          : 'Centrifuged: nothing settled out (there was no precipitate).',
      kind: ObsKind.info,
      type: 'centrifuged',
      ruleId: 'action.centrifuge',
      params: {'pellet': hasPpt});
}

double decant(Vessel from, Vessel into, double t) {
  final liquid = from.volumeMl;
  final v = math.max(
      0.0,
      math.min(liquid - decantLeavesMl,
          into.capacityMl - into.volumeMl - filmMl(into)));
  if (!(v > 0)) return 0;
  _warnHot(from, t);
  flushUnrinsed(into, t, from.tempC);
  final keep = from.centrifuged;
  // Naturally settled sediment stays behind too, even without centrifuging.
  final settledBehind = from.species.entries.any((e) =>
      _isSolid(e.key) &&
      !_isSettled(e.key) &&
      e.value > 1e-9 &&
      (from.settled[e.key] ?? 0) > 1e-9);
  _moveFraction(from, into, v / liquid,
      (s) => !_isSolid(s) || (!keep && !_isSettled(s)), v,
      (s) => from.settled[s] ?? 0.0);
  into.note(
      t,
      keep || settledBehind
          ? 'Clear liquid decanted (${v.toStringAsFixed(1)} cm³); the solid stays behind.'
          : '${v.toStringAsFixed(1)} cm³ poured off, but the precipitate was still suspended and went with it: centrifuge first.',
      kind: ObsKind.info,
      type: 'decanted',
      ruleId: 'action.decant',
      params: {
        'volumeMl': (v * 100).round() / 100,
        'clear': keep || settledBehind,
      });
  return v;
}

class Layer {
  Layer(this.name, this.aqueous);
  final String name;
  final bool aqueous;
  double volumeMl = 0;
  double density = 0;
  final Map<String, double> species = {};
}

/// Layers, lowest (densest) first. Same model as the web bench.
List<Layer> layers(Vessel v) {
  final water = waterVolume(v);
  final aq = Layer('aqueous (water) layer', true)..volumeMl = water;
  final org = Layer('organic layer', false);
  var orgMass = 0.0;
  var waterG = water * waterDensity;
  for (final e in v.species.entries) {
    final s = e.key;
    final n = e.value;
    if (!(n > 0)) continue;
    final d = sepLiquids[s];
    if (d == null) {
      if (!_isSettled(s)) aq.species[s] = n;
      continue;
    }
    final mass = n * d.molarMass;
    var dissolvedG =
        d.miscible ? mass : math.min(mass, d.waterSolubility / 100 * waterG);
    if (water <= 0) dissolvedG = 0;
    final dissolved = dissolvedG / d.molarMass;
    if (dissolved > 0) {
      aq.species[s] = dissolved;
      aq.volumeMl += dissolvedG / d.density;
      waterG += dissolvedG;
    }
    final rest = n - dissolved;
    if (rest > 1e-12) {
      org.species[s] = rest;
      org.volumeMl += rest * d.molarMass / d.density;
      orgMass += rest * d.molarMass;
    }
  }
  aq.density = aq.volumeMl > 0 ? waterG / aq.volumeMl : waterDensity;
  final out = <Layer>[];
  if (aq.volumeMl > 0.01) out.add(aq);
  if (org.volumeMl > 0.01) {
    org.density = orgMass / org.volumeMl;
    out.add(org);
  }
  out.sort((a, b) => b.density.compareTo(a.density));
  return out;
}

Layer? drainLowerLayer(Vessel from, Vessel into, double t) {
  final ls = layers(from);
  if (ls.length < 2) {
    from.note(
        t,
        'Only one layer: the liquids mix, so a separating funnel cannot separate them.',
        kind: ObsKind.warning,
        type: 'separated',
        ruleId: 'action.separate',
        params: {'layers': 1});
    return null;
  }
  final low = ls.first;
  flushUnrinsed(into, t, from.tempC);
  low.species.forEach((s, n) {
    from.species[s] = math.max(0, from.amount(s) - n);
    into.species[s] = into.amount(s) + n;
  });
  if (low.aqueous) {
    from.indicatorDrops.forEach((id, drops) {
      into.indicatorDrops[id] = (into.indicatorDrops[id] ?? 0) + drops;
      if (from.indicators.contains(id) && !into.indicators.contains(id)) {
        into.indicators.add(id);
      }
    });
    from.indicatorDrops.clear();
    from.indicators.clear();
  }
  final before = into.volumeMl;
  into.volumeMl += low.volumeMl;
  into.tempC = into.volumeMl > 0
      ? (into.tempC * before + from.tempC * low.volumeMl) / into.volumeMl
      : from.tempC;
  from.volumeMl = math.max(0, from.volumeMl - low.volumeMl);
  into.note(
      t,
      'Lower ${low.name} run off (${low.volumeMl.toStringAsFixed(1)} cm³, density ${low.density.toStringAsFixed(2)} g/cm³). Close the tap as the boundary reaches it.',
      kind: ObsKind.info,
      type: 'separated',
      ruleId: 'action.separate',
      params: {
        'volumeMl': (low.volumeMl * 100).round() / 100,
        'density': (low.density * 100).round() / 100,
      });
  return low;
}

class DistilResult {
  const DistilResult(this.collectedMl, this.fractions);
  final double collectedMl;
  final List<String> fractions;
}

/// Distil until the still-head thermometer reaches [headC] (ideal, no azeotropes).
DistilResult distil(Vessel from, Vessel into, double headC, double t) {
  final fractions = <String>[];
  var collected = 0.0;
  flushUnrinsed(into, t, into.tempC);
  final order = sepLiquids.entries
      .where((e) => from.amount(e.key) > 0 && e.value.bp <= headC)
      .toList()
    ..sort((a, b) => a.value.bp.compareTo(b.value.bp));
  for (final e in order) {
    final ml = organicVolume(from, e.key);
    final room = into.capacityMl - into.volumeMl;
    final f = math.min(1.0, room / math.max(ml, 1e-9));
    final n = from.amount(e.key) * f;
    from.species[e.key] = from.amount(e.key) - n;
    into.species[e.key] = into.amount(e.key) + n;
    from.volumeMl -= ml * f;
    into.volumeMl += ml * f;
    collected += ml * f;
    fractions.add('${e.value.name} (bp ${e.value.bp.round()} °C)');
  }
  if (headC >= waterBp) {
    final water = waterVolume(from);
    final ml = math.max(0.0,
        math.min(water - distilLeavesMl, into.capacityMl - into.volumeMl));
    if (ml > 0) {
      from.volumeMl -= ml;
      into.volumeMl += ml;
      collected += ml;
      fractions.add('water (bp 100 °C)');
    }
  }
  into.tempC = math.max(into.tempC, 25);
  into.note(
      t,
      fractions.isNotEmpty
          ? 'Distillate collected: ${collected.toStringAsFixed(1)} cm³ of ${fractions.join(', then ')}. Salts and other non-volatile substances stay in the flask.'
          : 'Nothing distilled below ${headC.round()} °C.',
      kind: ObsKind.info,
      type: 'distilled',
      ruleId: 'action.distill',
      params: {
        'collectedMl': (collected * 100).round() / 100,
        'headC': headC.round(),
      });
  return DistilResult(collected, fractions);
}
