import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';

// Mirrors tests/heating.test.ts on the web bench.
void main() {
  LabItem item(String id) => labItemById(id)!;

  double run(Vessel v, double seconds, [double t0 = 0]) {
    var t = t0;
    final n = (seconds / 0.1).round();
    for (var i = 0; i < n; i++) {
      t += 0.1;
      step(v, 0.1, t);
    }
    return t;
  }

  group('heating', () {
    test('a hot plate warms 50 cm³ of water at 100 W', () {
      final v = Vessel();
      addVolume(v, item('water'), 50, 0);
      v.heatW = 100;
      run(v, 60);
      expect(v.tempC, inInclusiveRange(48, 54));
    });

    test('boils at 100 °C and water boils away', () {
      final v = Vessel();
      addVolume(v, item('water'), 50, 0);
      v.heatW = 300;
      run(v, 300);
      expect((v.tempC - 100).abs(), lessThan(1e-6));
      expect(readings(v).boiling, isTrue);
      expect(v.volumeMl, lessThan(50));
      expect(v.observations.any((o) => o.text.contains('boiling')), isTrue);
    });

    test('cools when the heat is off', () {
      final v = Vessel();
      addVolume(v, item('water'), 50, 0);
      v.tempC = 70;
      run(v, 600);
      expect(v.tempC, lessThan(35));
    });

    test('a water bath brings the flask to its set temperature', () {
      final v = Vessel();
      addVolume(v, item('water'), 50, 0);
      v.bathC = 65;
      run(v, 600);
      expect(v.tempC, inInclusiveRange(63, 65.01));
    });
  });

  group('temperature-dependent rates', () {
    test('Arrhenius: 80 kJ/mol is about 45x faster at 65 °C', () {
      expect((arrhenius(80, 25) - 1).abs(), lessThan(1e-9));
      expect(arrhenius(80, 65), inInclusiveRange(40, 50));
      expect(arrhenius(null, 80), 1);
    });

    Vessel oxalateFlask(double tempC) {
      final v = Vessel();
      addVolume(v, item('oxa'), 25, 0);
      addVolume(v, item('h2so4b'), 20, 0);
      if (tempC > 25) v.bathC = tempC;
      run(v, 900);
      return v;
    }

    double decolourTime(Vessel v, double cm3) {
      addVolume(v, item('kmno4'), cm3, 0, quiet: true);
      final start = v.amount('MnO4-');
      var t = 0.0;
      while (t < 600 && v.amount('MnO4-') > start * 0.05) {
        step(v, 0.1, t);
        t += 0.1;
      }
      return t;
    }

    test('first drops decolourise slowly cold, quickly hot', () {
      final cold = decolourTime(oxalateFlask(25), 0.05);
      final hot = decolourTime(oxalateFlask(65), 0.05);
      expect(cold, greaterThan(30));
      expect(hot, lessThan(cold / 10));
    });

    test('Mn2+ speeds the reaction up (autocatalysis)', () {
      final v = oxalateFlask(25);
      final first = decolourTime(v, 0.05);
      decolourTime(v, 5);
      expect(decolourTime(v, 0.05), lessThan(first / 3));
    });

    test('hot oxalate titration ends at 25 cm³ of 0.02 M KMnO4', () {
      final v = oxalateFlask(65);
      var added = 0.0;
      var t = 0.0;
      bool pink() => RegExp('pink|purple').hasMatch(readings(v).colourLabel);
      while (added < 40) {
        final cm3 = added < 24 ? 1.0 : 0.05;
        addVolume(v, item('kmno4'), cm3, t, quiet: true);
        added += cm3;
        for (var i = 0; i < 300 && pink(); i++) {
          t += 0.1;
          step(v, 0.1, t);
        }
        if (pink()) break;
      }
      expect(added, inInclusiveRange(24.9, 25.2));
    });
  });
}
