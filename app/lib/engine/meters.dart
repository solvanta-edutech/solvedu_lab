// EduLabs meters: pH meter, conductivity meter, colorimeter and stopwatch.
// Mirror of src/engine/meters.ts; data from src/data/instruments.json ("meters"),
// copied into instruments.dart by chemicals/tools/gen_dart_data.py.

import 'dart:convert';
import 'dart:math' as math;

import 'chem_engine.dart';
import 'instruments.dart';
import 'lab_data.dart';

final Map<String, dynamic> _m =
    (jsonDecode(instrumentsJson) as Map<String, dynamic>)['meters']
        as Map<String, dynamic>;

double _d(dynamic x) => (x as num).toDouble();

/// Molar ionic conductivities (S cm² mol⁻¹, per mole) at 25 °C, CRC Handbook.
final Map<String, double> ionLambda = {
  for (final e in (_m['conductivity']['lambda'] as Map<String, dynamic>).entries)
    e.key: _d(e.value)
};

/// ε (L mol⁻¹ cm⁻¹) by species, then by wavelength (nm, as a string key).
final Map<String, Map<String, double>> colourEpsilon = {
  for (final e in (_m['colorimeter']['epsilon'] as Map<String, dynamic>).entries)
    e.key: {
      for (final w in (e.value as Map<String, dynamic>).entries) w.key: _d(w.value)
    }
};

/// Colorimeter filters (nm and name).
final List<(int, String)> colorimeterFilters = [
  for (final f in _m['colorimeter']['filters'] as List)
    ((f['nm'] as num).toInt(), f['name'] as String)
];

double _litres(Vessel v) => math.max(v.volumeMl / 1000, 1e-12);

/// Ions are species ending in a charge (H+, SO4^2-, Fe3+ …).
bool isIon(String s) => RegExp(r'[+-]$').hasMatch(s);

/// Round to n significant figures.
double sigFig(double x, int n) {
  if (x == 0) return 0;
  final p = (math.log(x.abs()) / math.ln10).floor() - n + 1;
  return roundTo(x, math.pow(10, p).toDouble());
}

// ------------------------------------------------------------------ pH meter

class PhReading {
  const PhReading(this.value, this.calibrated);
  final double? value;
  final bool calibrated;
}

/// Glass-electrode pH meter: seeded offset and slope error until a two-point
/// calibration (pH 4 and 7 buffers), then within ±0.02 pH.
class PhMeter {
  factory PhMeter(int seed) {
    final r = seededRandom(seed ^ 0x9E3779B9);
    final s = _m['phMeter'] as Map<String, dynamic>;
    final off = (r() * 2 - 1) * _d(s['uncalibratedOffsetMax']);
    final slope = 1 + (r() * 2 - 1) * _d(s['uncalibratedSlopeErrorMax']);
    final res = (r() * 2 - 1) * _d(s['accuracyCalibrated']) * 0.9;
    return PhMeter._(off, slope, res);
  }
  PhMeter._(this.offset, this.slope, this._residual);
  final double offset;
  final double slope;
  final double _residual;
  bool calibrated = false;

  void calibrate() => calibrated = true;

  PhReading read(double truePH) {
    if (!truePH.isFinite) return PhReading(null, calibrated);
    final shown = calibrated
        ? truePH + _residual
        : 7 + (truePH - 7) * slope + offset;
    return PhReading(
        roundTo(shown.clamp(0.0, 14.0), _d(_m['phMeter']['resolution'])),
        calibrated);
  }
}

// ------------------------------------------------------------------ conductivity

class ConductivityReading {
  const ConductivityReading(this.uScm, this.missing);
  final double? uScm;
  final List<String> missing;
}

/// κ = Σ λᵢcᵢ (Kohlrausch) in µS/cm, +2 %/K above 25 °C, 3 significant figures.
ConductivityReading conductivity(Vessel v) {
  if (!(v.volumeMl > 0)) return const ConductivityReading(null, []);
  final l = _litres(v);
  var k = 0.0;
  final missing = <String>[];
  v.species.forEach((s, n) {
    if (!isIon(s) || !(n > 1e-12)) return;
    final lambda = ionLambda[s];
    if (lambda == null) {
      missing.add(s);
      return;
    }
    k += lambda * (n / l) * 1000;
  });
  k += (ionLambda['H+']! + ionLambda['OH-']!) * 1e-7 * 1000;
  k *= 1 + _d(_m['conductivity']['tempCoeffPerK']) * (v.tempC - 25);
  return ConductivityReading(
      sigFig(k, (_m['conductivity']['sigFigs'] as num).toInt()), missing);
}

// ------------------------------------------------------------------ colorimeter

class AbsorbanceResult {
  const AbsorbanceResult(this.a, [this.reason]);
  final double? a;
  final String? reason;
}

/// True absorbance at a filter wavelength, or null when a coloured species has no ε.
AbsorbanceResult absorbance(Vessel v, int nm) {
  if (!(v.volumeMl > 0)) return const AbsorbanceResult(null, 'No sample');
  final c = _m['colorimeter'] as Map<String, dynamic>;
  final path = _d(c['pathCm']);
  final l = _litres(v);
  var a = 0.0;
  for (final col in labColours) {
    final conc = v.amount(col.species) / l;
    if (!(conc >= col.minM)) continue;
    final eps = colourEpsilon[col.species]?['$nm'];
    if (eps == null) {
      return AbsorbanceResult(
          null, 'No ε data for ${col.label} (${col.species}) at $nm nm');
    }
    a += eps * path * conc;
  }
  final turb = c['turbidity'] as Map<String, dynamic>;
  a += _d(turb['perMolPerL']) * (v.amount(turb['species'] as String) / l) * path;
  if (v.indicators.isNotEmpty &&
      !readings(v).colourLabel.toLowerCase().contains('colourless')) {
    return const AbsorbanceResult(null, 'Indicator colour: no ε data');
  }
  return AbsorbanceResult(a);
}

class ColorimeterReading {
  const ColorimeterReading(this.a, this.t, [this.reason]);
  final double? a;
  final double? t;
  final String? reason;
}

/// Zero it on a blank first, or readings carry a small offset.
class Colorimeter {
  bool zeroed = false;
  int nm = 525;

  ColorimeterReading read(Vessel v) {
    final c = _m['colorimeter'] as Map<String, dynamic>;
    final r = absorbance(v, nm);
    if (r.a == null) return ColorimeterReading(null, null, r.reason);
    final shown = math.min(
        _d(c['maxA']), r.a! + (zeroed ? 0 : _d(c['unzeroedOffset'])));
    final a = roundTo(shown, math.pow(10, -(c['decimals'] as num)).toDouble());
    return ColorimeterReading(a, roundTo(100 * math.pow(10, -a).toDouble(), 0.1));
  }
}

// ------------------------------------------------------------------ stopwatch

class Stopwatch {
  double? _startedAt;
  double _accumulated = 0;
  final List<double> laps = [];

  bool get running => _startedAt != null;

  void start(double t) => _startedAt ??= t;

  void stop(double t) {
    final s = _startedAt;
    if (s != null) {
      _accumulated += t - s;
      _startedAt = null;
    }
  }

  void lap(double t) => laps.add(elapsed(t));

  void reset() {
    _startedAt = null;
    _accumulated = 0;
    laps.clear();
  }

  double elapsed(double t) {
    final s = _startedAt;
    return roundTo(_accumulated + (s == null ? 0 : t - s),
        _d(_m['stopwatch']['resolution']));
  }
}

String formatStopwatch(double s) {
  final m = s ~/ 60;
  final rest = s - m * 60;
  return '$m:${rest.toStringAsFixed(2).padLeft(5, '0')}';
}
