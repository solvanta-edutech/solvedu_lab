// EduLabs measuring instruments: burette, pipettes, measuring cylinders, volumetric
// flask, thermometer and balance, with the accuracy of real school (Class B) equipment.
//
// Mirror of src/engine/instruments.ts. The same seed gives the same glassware on the web
// and in the app (the generator is mulberry32 on 32-bit integers).
//
// Two kinds of error are kept apart, as in a real lab:
//  - Calibration error: each item is fixed within its published tolerance.
//  - Reading precision: scales are read to half a division (burette 0.05 cm³,
//    thermometer 0.5 °C); the balance shows 0.01 g.

import 'dart:convert';
import 'dart:math' as math;

// BEGIN GENERATED instruments-json (python3 chemicals/tools/gen_dart_data.py)
const String instrumentsJson = r'''
{
 "_about": "Measuring instruments on the EduLabs bench. Tolerances are the published limits for school (Class B) glassware; every piece of glassware gets a fixed calibration error inside its tolerance, like a real item. Readings are rounded the way a careful learner reads them.",
 "burette": {
  "id": "BUR-50-B",
  "name": "Burette, 50 cm³, Class B",
  "capacityCm3": 50,
  "divisionCm3": 0.1,
  "readToCm3": 0.05,
  "toleranceCm3": 0.1,
  "dropCm3": 0.05,
  "dropSpreadCm3": 0.01,
  "flowCm3PerS": 0.6,
  "fillStartMaxCm3": 0.6,
  "standard": "ISO 385, Class B",
  "_basis": {
   "tolerance": "Class B 50 mL burette: ±0.10 mL, 0.10 mL subdivisions (EISCO, DIN ISO 385); Class A is ±0.05 mL",
   "readTo": "Analogue scale read to half a division: ±0.05 cm³, recorded to 2 decimal places (WAEC instructions; RSC, Save My Exams)",
   "drop": "EduLabs display value: a school burette drop of about 0.05 cm³ (analytical burettes can give ≈0.03 mL drops); not measured",
   "flow": "EduLabs display value for a fully open tap; not measured",
   "fillStart": "EduLabs teaching choice: after filling, the meniscus sits a little below 0.00, so the learner must read the initial reading"
  },
  "readTopFor": [
   "kmno4",
   "iodine"
  ],
  "_readTopFor": "Dark solutions (permanganate, iodine) are read at the top of the meniscus because the bottom cannot be seen (textbook practice)"
 },
 "pipettes": [
  {
   "id": "PIP-25-B",
   "name": "Pipette, 25 cm³, Class B",
   "capacityCm3": 25,
   "toleranceCm3": 0.06,
   "recordAs": "25.0",
   "standard": "ISO 648, Class B",
   "_basis": "Fisherbrand Class B 25 mL volumetric pipette ±0.06 mL (Class A ±0.03 mL)"
  },
  {
   "id": "PIP-20-B",
   "name": "Pipette, 20 cm³, Class B",
   "capacityCm3": 20,
   "toleranceCm3": 0.06,
   "recordAs": "20.0",
   "standard": "ISO 648, Class B",
   "_basis": "Class A 20 mL is ±0.03 mL (Fisherbrand); Class B tolerance is twice Class A (DWK), so ±0.06 mL (calculated)"
  }
 ],
 "cylinders": [
  {
   "id": "CYL-10-B",
   "name": "Measuring cylinder, 10 cm³, Class B",
   "capacityCm3": 10,
   "divisionCm3": 0.2,
   "toleranceCm3": 0.2,
   "standard": "ISO 4788, Class B"
  },
  {
   "id": "CYL-25-B",
   "name": "Measuring cylinder, 25 cm³, Class B",
   "capacityCm3": 25,
   "divisionCm3": 0.5,
   "toleranceCm3": 0.5,
   "standard": "ISO 4788, Class B"
  },
  {
   "id": "CYL-50-B",
   "name": "Measuring cylinder, 50 cm³, Class B",
   "capacityCm3": 50,
   "divisionCm3": 1,
   "toleranceCm3": 1,
   "standard": "ISO 4788, Class B"
  },
  {
   "id": "CYL-100-B",
   "name": "Measuring cylinder, 100 cm³, Class B",
   "capacityCm3": 100,
   "divisionCm3": 1,
   "toleranceCm3": 1,
   "standard": "ISO 4788, Class B"
  }
 ],
 "_cylinders": "ISO 4788:2005 Table 1 (subdivisions and Class B limits); DWK/Pyrex Class B catalogue agrees",
 "volumetricFlask": {
  "id": "VF-250-B",
  "name": "Volumetric flask, 250 cm³, Class B",
  "capacityCm3": 250,
  "toleranceCm3": 0.3,
  "standard": "ISO 1042, Class B",
  "_basis": "ISO 1042 Table 1: 250 mL Class B ±0.30 mL (Class A ±0.15 mL); MBL Class B 250 mL ±0.30 mL"
 },
 "thermometer": {
  "id": "THM-110",
  "name": "Thermometer, −10 to 110 °C, liquid-in-glass",
  "minC": -10,
  "maxC": 110,
  "divisionC": 1,
  "readToC": 0.5,
  "toleranceC": 1,
  "_basis": "General-purpose −10 to 110 °C liquid-in-glass thermometers: 1 °C divisions, ±1 °C (Bel-Art H-B, VWR); read to half a division"
 },
 "balance": {
  "id": "BAL-200",
  "name": "Top-pan balance, 200 g × 0.01 g",
  "capacityG": 200,
  "readabilityG": 0.01,
  "_basis": "EduLabs design value for a school top-pan balance (0.01 g readability); not checked against a specific model"
 },
 "titration": {
  "concordanceCm3": 0.1,
  "recordDecimals": 2,
  "_basis": "WAEC asks for burette readings to 2 decimal places and an average of concordant (consistent) titres (WAEC instructions and chief examiner's reports); the 0.10 cm³ concordance limit follows RSC and UK exam-board guidance because no WAEC figure was found (unverified for WAEC)"
 },
 "heating": {
  "hotplateW": {
   "off": 0,
   "low": 40,
   "medium": 100,
   "high": 220
  },
  "bunsenW": 300,
  "bathMinC": 30,
  "bathMaxC": 95,
  "_basis": "EduLabs estimates of the heat that actually reaches the liquid (a 500 W hot plate or a 1–2 kW Bunsen loses most of its heat to the air), chosen so 50 cm³ of water warms by about 1 K every 2 s on 'medium' and boils in roughly 2–3 minutes over a Bunsen; not measured. Water-bath range is a typical thermostatic bath (ambient + 5 to 95 °C)."
 },
 "apparatus": {
  "_about": "Consequence limits for the bench: how fast you may pour before it splashes, how hot glass gets before you must not handle it, and how much pressure a stoppered vessel stands before the stopper pops out. Stage 4 (consequences) reads these.",
  "pour": {
   "narrowUpToMl": 50,
   "splashAboveMlS": {
    "narrow": 4,
    "wide": 12
   },
   "splashLossPct": 0.25,
   "_basis": "EduLabs teaching values, not measured: a stream faster than about 4 cm³/s into a narrow vessel (test tube, small cylinder) splashes, faster than 12 cm³/s into a wide one (beaker, flask); a quarter of the poured liquid is lost when it splashes. Narrow = capacity at or below 50 cm³."
  },
  "hot": {
   "touchC": 50,
   "shockFromC": 60,
   "shockToC": 40,
   "_basis": "Glass above about 50 °C is too to hold without protection such as tongs or a cloth (standard school lab guidance). Pouring liquid at 60 °C or more into cold thin glass (40 °C or below) risks thermal-shock cracking; the 20 K gap is an EduLabs teaching choice."
  },
  "pressure": {
   "burstAtm": 1.5,
   "_basis": "A rubber stopper in a school flask pushes out at roughly 1.5 atm absolute before any glass fails — the safe failure mode, so EduLabs always pops the stopper first. Absolute pressure includes the 1 atm of air already in the headspace; steam pressure is not modelled (the sealed-vessel pressure comes from dissolved gases only)."
  },
  "film": {
   "residualCm3": 0.05,
   "status": "provisional simulation assumption",
   "_basis": "What stays on the glass of any vessel emptied without rinsing. PROVISIONAL SIMULATION ASSUMPTION: not measured, not from an apparatus specification, and no source was recorded when it was introduced. One value is used for every vessel and liquid; a real film depends on the vessel, the liquid and the draining time, and is likely to be larger in a beaker or flask. Not the same thing as a burette drop (dropCm3), though the number is the same. See docs/FILM_VOLUME_SOURCE.md."
  }
 },
 "meters": {
  "phMeter": {
   "id": "phmeter",
   "resolution": 0.01,
   "accuracyCalibrated": 0.02,
   "buffers": [
    4.0,
    7.0
   ],
   "uncalibratedOffsetMax": 0.3,
   "uncalibratedSlopeErrorMax": 0.05,
   "_basis": "School/lab pH meters: 0.01 pH resolution, ±0.02 pH accuracy after calibration, two-point calibration with pH 4 and 7 buffers corrects offset and slope (Flinn, Thermo Fisher, Hanna specs). The size of the error before calibration (up to ±0.3 pH offset, ±5 % slope) is an EduLabs teaching choice, not a measured value."
  },
  "conductivity": {
   "id": "conductivity",
   "unit": "µS/cm",
   "sigFigs": 3,
   "accuracyPct": 1,
   "tempCoeffPerK": 0.02,
   "lambda": {
    "H+": 349.65,
    "K+": 73.48,
    "Na+": 50.08,
    "NH4+": 73.5,
    "Ag+": 61.9,
    "Mg2+": 106.0,
    "Ca2+": 118.94,
    "Cu2+": 107.2,
    "Zn2+": 105.6,
    "Fe2+": 108.0,
    "Fe3+": 204.0,
    "Mn2+": 107.0,
    "Ba2+": 127.2,
    "Pb2+": 142.0,
    "OH-": 198.0,
    "Cl-": 76.31,
    "Br-": 78.1,
    "I-": 76.8,
    "NO3-": 71.42,
    "MnO4-": 61.3,
    "HCO3-": 44.5,
    "HSO4-": 52.0,
    "CH3COO-": 40.9,
    "SO4^2-": 160.0,
    "CO3^2-": 138.6,
    "S2O3^2-": 170.0,
    "C2O4^2-": 148.22
   },
   "_basis": "Molar ionic conductivities at infinite dilution, 25 °C, from the CRC Handbook of Chemistry and Physics (Vanýsek, 'Ionic Conductivity and Diffusion at Infinite Dilution'); the table gives values per 1/z ion, stored here per mole (× |z|). κ = Σ λᵢcᵢ (Kohlrausch's law of independent migration). Values rise 2–3 % per K above 25 °C (CRC); 2 %/K used. Infinite-dilution values over-estimate concentrated solutions (e.g. real 0.1 M HCl is about 8 % lower): an EduLabs simplification, shown on screen. ±1 % accuracy: typical school meter (Flinn)."
  },
  "colorimeter": {
   "id": "colorimeter",
   "pathCm": 1,
   "decimals": 3,
   "maxA": 3,
   "filters": [
    {
     "nm": 430,
     "name": "Blue 430 nm"
    },
    {
     "nm": 470,
     "name": "Blue 470 nm"
    },
    {
     "nm": 525,
     "name": "Green 525 nm"
    },
    {
     "nm": 565,
     "name": "Yellow-green 565 nm"
    },
    {
     "nm": 635,
     "name": "Red 635 nm"
    }
   ],
   "epsilon": {
    "MnO4-": {
     "525": 2530
    }
   },
   "turbidity": {
    "species": "S(s)",
    "perMolPerL": 4000
   },
   "unzeroedOffset": 0.02,
   "_basis": "Permanganate ε(525 nm) ≈ 2530 L mol⁻¹ cm⁻¹, from APHA Standard Methods 4500-KMnO₄ (absorbance 0.016 for 1 mg/L KMnO₄ in a 1 cm cell; M = 158.03 g/mol). Other coloured species have no sourced ε in EduLabs yet: the meter shows '---' rather than guess. Sulphur turbidity (apparent absorbance 4000 per mol/L of sulphur, chosen so a mixture that has just gone cloudy reads about 0.3) and the 0.02 offset before zeroing on a blank are EduLabs display values."
  },
  "stopwatch": {
   "id": "stopwatch",
   "resolution": 0.01
  }
 }
}
''';
// END GENERATED instruments-json

final Map<String, dynamic> _spec =
    jsonDecode(instrumentsJson) as Map<String, dynamic>;

double _d(dynamic x) => (x as num).toDouble();

/// Stage 4 bench-consequence limits from the `apparatus` block of instruments.json:
/// how fast you may pour before it splashes, how hot glass gets before you must not
/// handle it, and how much pressure a stoppered vessel stands before the stopper pops.
/// The web engine reads the same block from src/data/instruments.json.
Map<String, dynamic> get apparatusSpec =>
    (_spec['apparatus'] as Map?)?.cast<String, dynamic>() ?? const {};

/// `apparatus.<section>.<key>` as a double (fallback only if the block is missing).
/// Dotted keys reach one level deeper, e.g. `apparatusValue('pour', 'splashAboveMlS.narrow', 4)`.
double apparatusValue(String section, String key, double fallback) {
  dynamic v = apparatusSpec[section];
  for (final part in key.split('.')) {
    if (v is! Map) return fallback;
    v = v[part];
  }
  return v is num ? v.toDouble() : fallback;
}

class BuretteSpec {
  BuretteSpec(Map<String, dynamic> j)
      : name = j['name'] as String,
        capacityCm3 = _d(j['capacityCm3']),
        divisionCm3 = _d(j['divisionCm3']),
        readToCm3 = _d(j['readToCm3']),
        toleranceCm3 = _d(j['toleranceCm3']),
        dropCm3 = _d(j['dropCm3']),
        dropSpreadCm3 = _d(j['dropSpreadCm3']),
        flowCm3PerS = _d(j['flowCm3PerS']),
        fillStartMaxCm3 = _d(j['fillStartMaxCm3']),
        readTopFor = List<String>.from(j['readTopFor'] as List);
  final String name;
  final double capacityCm3, divisionCm3, readToCm3, toleranceCm3;
  final double dropCm3, dropSpreadCm3, flowCm3PerS, fillStartMaxCm3;
  final List<String> readTopFor;
}

class PipetteSpec {
  PipetteSpec(Map<String, dynamic> j)
      : name = j['name'] as String,
        capacityCm3 = _d(j['capacityCm3']),
        toleranceCm3 = _d(j['toleranceCm3']),
        recordAs = j['recordAs'] as String;
  final String name;
  final double capacityCm3, toleranceCm3;
  final String recordAs;
}

class CylinderSpec {
  CylinderSpec(Map<String, dynamic> j)
      : name = j['name'] as String,
        capacityCm3 = _d(j['capacityCm3']),
        divisionCm3 = _d(j['divisionCm3']),
        toleranceCm3 = _d(j['toleranceCm3']);
  final String name;
  final double capacityCm3, divisionCm3, toleranceCm3;
}

class ThermometerSpec {
  ThermometerSpec(Map<String, dynamic> j)
      : minC = _d(j['minC']),
        maxC = _d(j['maxC']),
        readToC = _d(j['readToC']),
        toleranceC = _d(j['toleranceC']);
  final double minC, maxC, readToC, toleranceC;
}

class BalanceSpec {
  BalanceSpec(Map<String, dynamic> j)
      : capacityG = _d(j['capacityG']),
        readabilityG = _d(j['readabilityG']);
  final double capacityG, readabilityG;
}

class InstrumentSpecs {
  InstrumentSpecs(Map<String, dynamic> j)
      : burette = BuretteSpec(j['burette'] as Map<String, dynamic>),
        pipettes = [
          for (final p in j['pipettes'] as List)
            PipetteSpec(p as Map<String, dynamic>)
        ],
        cylinders = [
          for (final c in j['cylinders'] as List)
            CylinderSpec(c as Map<String, dynamic>)
        ],
        flaskCapacityCm3 = _d(j['volumetricFlask']['capacityCm3']),
        flaskToleranceCm3 = _d(j['volumetricFlask']['toleranceCm3']),
        thermometer =
            ThermometerSpec(j['thermometer'] as Map<String, dynamic>),
        balance = BalanceSpec(j['balance'] as Map<String, dynamic>),
        concordanceCm3 = _d(j['titration']['concordanceCm3']);
  final BuretteSpec burette;
  final List<PipetteSpec> pipettes;
  final List<CylinderSpec> cylinders;
  final double flaskCapacityCm3, flaskToleranceCm3;
  final ThermometerSpec thermometer;
  final BalanceSpec balance;
  final double concordanceCm3;
}

final InstrumentSpecs instrumentSpecs = InstrumentSpecs(_spec);

/// Seeded generator (mulberry32), identical to the web version.
double Function() seededRandom(int seed) {
  var a = seed & 0xFFFFFFFF;
  int imul(int x, int y) => (x * y) & 0xFFFFFFFF;
  return () {
    a = (a + 0x6D2B79F5) & 0xFFFFFFFF;
    var t = a;
    t = imul(t ^ (t >> 15), t | 1);
    t ^= (t + imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF;
    return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0;
  };
}

/// Round to a step (e.g. 0.05) without binary-float tails.
double roundTo(double x, double step) {
  final decimals =
      math.max(0, ((-math.log(step) / math.ln10) - 1e-9).ceil() + 1);
  return double.parse(((x / step).round() * step).toStringAsFixed(decimals));
}

double _calibrationError(double Function() rand, double tolerance) =>
    (rand() * 2 - 1) * tolerance * 0.9;

class ReadingCheck {
  const ReadingCheck(this.ok, this.message, [this.value]);
  final bool ok;
  final String message;
  final double? value;
}

/// 50 cm³ burette. [scale] is the true position of the meniscus (0 at the top).
class Burette {
  Burette(this.spec, this._rand)
      : calFactor =
            1 + _calibrationError(_rand, spec.toleranceCm3) / spec.capacityCm3;
  final BuretteSpec spec;
  final double Function() _rand;

  /// True delivered cm³ per scale cm³ (this burette's calibration).
  final double calFactor;
  String? itemId;
  double scale = 0;

  /// Fill, then let a little run out to clear the jet: the meniscus ends a little below 0.00.
  void fill(String id) {
    itemId = id;
    scale = _rand() * spec.fillStartMaxCm3;
  }

  double get remainingCm3 => itemId == null
      ? 0
      : math.max(0.0, (spec.capacityCm3 - scale) * calFactor);

  /// Dark solutions are read at the top of the meniscus.
  bool readsTop() => itemId != null && spec.readTopFor.contains(itemId);

  double exactReading() => math.max(0.0, scale - (readsTop() ? 0.04 : 0));

  /// The reading a careful learner records: nearest 0.05 cm³.
  double correctReading() => roundTo(exactReading(), spec.readToCm3);

  double drop() {
    if (itemId == null) return 0;
    final d = spec.dropCm3 + (_rand() * 2 - 1) * spec.dropSpreadCm3;
    return _deliver(d);
  }

  double run(double seconds) =>
      itemId == null ? 0 : _deliver(spec.flowCm3PerS * seconds);

  double _deliver(double trueCm3) {
    final v = math.min(trueCm3, remainingCm3);
    scale += v / calFactor;
    return v;
  }

  /// Check a reading the learner typed: 2 d.p., last digit 0 or 5, within 0.05 cm³.
  ReadingCheck checkReading(String text) {
    final t = text.trim();
    if (!RegExp(r'^\d{1,2}\.\d{2}$').hasMatch(t)) {
      return const ReadingCheck(false,
          'Write the reading to 2 decimal places, e.g. 0.00 or 23.45 (WAEC asks for 2 d.p.).');
    }
    final value = double.parse(t);
    final last = t[t.length - 1];
    if (last != '0' && last != '5') {
      return const ReadingCheck(false,
          'A burette reads to the nearest 0.05 cm³, so the last digit is 0 or 5.');
    }
    if ((value - exactReading()).abs() > spec.readToCm3 + 1e-9) {
      final where = readsTop() ? 'top' : 'bottom';
      return ReadingCheck(false,
          'Look again: read the $where of the meniscus at eye level. The scale numbers increase downwards.');
    }
    return ReadingCheck(true, 'Reading recorded.', value);
  }
}

class Pipette {
  Pipette(this.spec, double Function() rand)
      : trueVolumeCm3 =
            spec.capacityCm3 + _calibrationError(rand, spec.toleranceCm3);
  final PipetteSpec spec;
  final double trueVolumeCm3;
}

class CylinderMeasure {
  const CylinderMeasure(this.trueCm3, this.recorded);
  final double trueCm3, recorded;
}

class MeasuringCylinder {
  MeasuringCylinder(this.spec, this._rand)
      : calErrorAtFull = _calibrationError(_rand, spec.toleranceCm3);
  final CylinderSpec spec;
  final double Function() _rand;
  final double calErrorAtFull;

  String? validTarget(double target) {
    if (!(target > 0)) return 'Enter a volume greater than 0.';
    if (target > spec.capacityCm3) {
      return 'Too much for a ${_n(spec.capacityCm3)} cm³ cylinder: choose a bigger one.';
    }
    if (target < spec.divisionCm3) {
      return 'Below one division (${_n(spec.divisionCm3)} cm³): use a smaller cylinder or a pipette.';
    }
    return null;
  }

  CylinderMeasure measure(double target) {
    final scale = roundTo(target, spec.divisionCm3 / 2);
    final filling = (_rand() * 2 - 1) * spec.divisionCm3 / 4;
    final trueCm3 =
        (scale + filling) * (1 + calErrorAtFull / spec.capacityCm3);
    return CylinderMeasure(math.max(0.0, trueCm3), scale);
  }
}

String _n(double x) => x == x.roundToDouble() ? x.toStringAsFixed(0) : '$x';

class Thermometer {
  Thermometer(this.spec, double Function() rand)
      : offsetC = _calibrationError(rand, spec.toleranceC);
  final ThermometerSpec spec;
  final double offsetC;

  double? reading(double trueC) {
    final shown = trueC + offsetC;
    if (shown < spec.minC || shown > spec.maxC) return null;
    return roundTo(shown, spec.readToC);
  }
}

class Balance {
  Balance(this.spec);
  final BalanceSpec spec;
  double _tare = 0;
  void tare(double currentG) => _tare = currentG;
  double? reading(double loadG) =>
      loadG > spec.capacityG ? null : roundTo(loadG - _tare, spec.readabilityG);
}

/// One set of bench instruments for a session. Construction order matches the web.
class InstrumentSet {
  factory InstrumentSet(int seed, [InstrumentSpecs? specs]) {
    final s = specs ?? instrumentSpecs;
    final rand = seededRandom(seed);
    final burette = Burette(s.burette, rand);
    final pipettes = [for (final p in s.pipettes) Pipette(p, rand)];
    final cylinders = [for (final c in s.cylinders) MeasuringCylinder(c, rand)];
    final flask = s.flaskCapacityCm3 + _calibrationError(rand, s.flaskToleranceCm3);
    final thermometer = Thermometer(s.thermometer, rand);
    return InstrumentSet._(seed, burette, pipettes, cylinders, flask,
        thermometer, Balance(s.balance));
  }
  InstrumentSet._(this.seed, this.burette, this.pipettes, this.cylinders,
      this.flaskTrueCm3, this.thermometer, this.balance);
  final int seed;
  final Burette burette;
  final List<Pipette> pipettes;
  final List<MeasuringCylinder> cylinders;
  final double flaskTrueCm3;
  final Thermometer thermometer;
  final Balance balance;
}

// ---------------------------------------------------------------- titration table

class TitrationRow {
  const TitrationRow(this.initial, this.finalReading, {this.rough = false});
  final double initial, finalReading;
  final bool rough;
  double get titre => roundTo(finalReading - initial, 0.01);
}

class TitrationSummary {
  const TitrationSummary(this.titres, this.concordant, this.average, this.message);
  final List<double> titres;
  final List<int> concordant;
  final double? average;
  final String message;
}

/// Largest set of accurate titres within [tolerance] of each other (ties: tightest,
/// then latest); average of that set to 2 d.p. Same rule as the web.
TitrationSummary summariseTitration(List<TitrationRow> rows,
    [double? tolerance]) {
  final tol = tolerance ?? instrumentSpecs.concordanceCm3;
  final titres = [for (final r in rows) r.titre];
  final accurate = [
    for (var i = 0; i < rows.length; i++)
      if (!rows[i].rough) i
  ];
  var best = <int>[];
  var bestSpread = double.infinity;
  for (final a in accurate) {
    final group = [
      for (final b in accurate)
        if (titres[b] >= titres[a] - 1e-9 && titres[b] <= titres[a] + tol + 1e-9) b
    ];
    final vals = [for (final g in group) titres[g]];
    final spread = vals.reduce(math.max) - vals.reduce(math.min);
    final later = best.isNotEmpty && group.reduce(math.max) > best.reduce(math.max);
    if (group.length > best.length ||
        (group.length == best.length &&
            (spread < bestSpread - 1e-9 ||
                ((spread - bestSpread).abs() < 1e-9 && later)))) {
      best = group;
      bestSpread = spread;
    }
  }
  if (best.length < 2) {
    return TitrationSummary(
        titres,
        const [],
        null,
        accurate.length < 2
            ? 'Do at least two accurate titrations after the rough one.'
            : 'No two accurate titres agree within ${tol.toStringAsFixed(2)} cm³ yet: repeat the titration.');
  }
  final average = roundTo(
      best.map((i) => titres[i]).reduce((x, y) => x + y) / best.length, 0.01);
  return TitrationSummary(
      titres,
      best,
      average,
      'Average of the concordant titres (${best.map((i) => titres[i].toStringAsFixed(2)).join(', ')}) '
      '= ${average.toStringAsFixed(2)} cm³.');
}
