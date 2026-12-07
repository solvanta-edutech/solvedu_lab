import 'dart:math' as math;

import 'lab_data.dart';

/// EduLabs Level-1 chemistry engine (Dart port of the web bench's engine).
///
/// Pure Dart, no Flutter: the bench painter only reads [readings]. Laws are
/// applied from `lab_data.dart`, so the same rule covers every experiment.

const _roomTempC = 25.0;
const _waterHeatCapacity = 4.18; // J / (g K)
const _eps = 1e-9;

enum ObsKind { observation, warning, info, test }

class LabObservation {
  const LabObservation(this.t, this.text, this.kind);
  final double t;
  final String text;
  final ObsKind kind;

  Map<String, dynamic> toJson() =>
      {'t': double.parse(t.toStringAsFixed(2)), 'text': text, 'kind': kind.name};

  factory LabObservation.fromJson(Map<String, dynamic> j) => LabObservation(
        (j['t'] as num?)?.toDouble() ?? 0,
        j['text'] as String? ?? '',
        ObsKind.values.firstWhere((k) => k.name == j['kind'],
            orElse: () => ObsKind.info),
      );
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

  double amount(String s) => species[s] ?? 0;

  bool get hasSolids =>
      species.entries.any((e) => e.key.endsWith('(s)') && e.value > 1e-6);

  /// A deep copy, for undo.
  Vessel copy() {
    final v = Vessel(capacityMl: capacityMl)
      ..volumeMl = volumeMl
      ..tempC = tempC
      ..gasRate = Map.of(gasRate);
    v.species.addAll(species);
    v.indicators.addAll(indicators);
    v.lastGasAt.addAll(lastGasAt);
    v.lastActiveAt.addAll(lastActiveAt);
    v.observations.addAll(observations);
    return v;
  }

  void note(double t, String text, [ObsKind kind = ObsKind.observation]) =>
      observations.add(LabObservation(t, text, kind));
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

  bool get hasLiquid => volumeMl > 0;
}

bool _isAqueous(String s) => !s.endsWith('(s)') && !s.endsWith('(g)');

/// Adds one dispense of [item]. Returns false (and notes why) if refused.
bool addItem(Vessel v, LabItem item, double t) {
  final addVol = item.volumeMl;
  if (v.volumeMl + addVol > v.capacityMl) {
    v.note(
        t,
        'The beaker would overflow (capacity ${v.capacityMl.round()} mL). '
        'Nothing was added.',
        ObsKind.warning);
    return false;
  }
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
  item.adds.forEach((s, n) => v.species[s] = v.amount(s) + n);
  final ind = item.indicator;
  if (ind != null && !v.indicators.contains(ind)) v.indicators.add(ind);

  final verb = item.kind == ItemKind.solid ? 'added' : 'poured in';
  final vol = addVol > 0 ? ' (${_fmt(addVol)} mL)' : '';
  v.note(t, '${item.name} $verb$vol.', ObsKind.info);
  if (item.kind == ItemKind.solid && v.volumeMl == 0) {
    v.note(t, 'The solid sits in an empty beaker. Add a liquid to see any '
        'reaction.', ObsKind.info);
  }
  _warnIfUnsupported(v, item, before, t);
  return true;
}

String _fmt(double x) =>
    x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(1);

void _warnIfUnsupported(
    Vessel v, LabItem item, List<String> before, double t) {
  bool reactive(String s) => !labSpectators.contains(s) && !s.endsWith('(g)');
  final added = item.adds.keys.where(reactive);
  final existing = before.where(reactive);
  for (final a in added) {
    for (final b in existing) {
      if (a == b) continue;
      final covered = labReactions.any((r) =>
              r.reactants.containsKey(a) && r.reactants.containsKey(b)) ||
          labNoReaction
              .any((p) => (p.$1 == a && p.$2 == b) || (p.$1 == b && p.$2 == a));
      if (!covered) {
        v.note(
            t,
            'EduLabs has no verified data for $a with $b yet, so no result '
            'is shown.',
            ObsKind.warning);
      }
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

/// Advances the vessel by [dt] seconds; [t] is the session clock.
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
        extent = math.min(maxExtent, r.rateK * _aqueousConcProduct(v, r) * dt);
      }
      if (extent <= _eps) continue;

      r.reactants.forEach(
          (s, c) => v.species[s] = math.max(0.0, v.amount(s) - c * extent));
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
          v.note(t, o);
        }
      }
      v.lastActiveAt[r.id] = t;
    }
  }
  // Newton cooling back towards room temperature.
  v.tempC += (_roomTempC - v.tempC) * (1 - math.exp(-dt / 180));
}

double pH(Vessel v) {
  final litres = v.volumeMl / 1000;
  if (litres <= 0) return double.nan;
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

  final cu = litres > 0 ? v.amount('Cu2+') / litres : 0.0;
  if (cu > 0.002) {
    final w = math.min(1.0, cu / 0.25);
    color = _mix(color, 0xFF1F6FD6, 0.35 + 0.65 * w);
    alpha = 0.45 + 0.35 * w;
    label = 'blue';
  }
  for (final id in v.indicators) {
    final ranges = labIndicators[id];
    if (ranges == null || p.isNaN) continue;
    final range = ranges.firstWhere((r) => p <= r.maxPH);
    if (range.alpha > 0) {
      color = _mix(color, range.color, 0.85);
      alpha = math.max(alpha, range.alpha);
      label = range.label;
    }
  }
  final precipitate = v.amount('Cu(OH)2(s)');
  if (precipitate > 1e-5) {
    color = _mix(color, 0xFF8EC5F0, 0.5);
    alpha = math.max(alpha, 0.8);
    label = '$label, cloudy pale blue precipitate';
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
  v.note(t, result, ObsKind.test);
  return result;
}
