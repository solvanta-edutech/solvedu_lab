import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/meters.dart';

// Mirrors tests/meters.test.ts on the web bench.
void main() {
  LabItem item(String id) => labItemById(id)!;

  test('CRC ionic conductivities are stored per mole', () {
    expect(ionLambda['H+'], 349.65);
    expect(ionLambda['SO4^2-'], 160);
    expect(ionLambda['Cu2+'], 107.2);
    expect((colourEpsilon['MnO4-']!['525']! * 0.001 / 158.03 - 0.016).abs(),
        lessThan(0.0005));
  });

  test('HCl titrated with NaOH: conductivity minimum at 25.0 cm³', () {
    final v = Vessel();
    addVolume(v, item('hcl01'), 25, 0);
    final ks = <double>[];
    var t = 0.0;
    for (var ml = 0.0; ml <= 50; ml += 2.5) {
      if (ml > 0) addVolume(v, item('naoh01'), 2.5, t, quiet: true);
      t += 0.1;
      step(v, 0.1, t);
      ks.add(conductivity(v).uScm!);
    }
    final iMin = ks.indexOf(ks.reduce((a, b) => a < b ? a : b));
    expect(iMin * 2.5, 25);
    expect(ks.first, greaterThan(ks[iMin] * 2));
  });

  test('water reads near zero; +2 %/K', () {
    final w = Vessel();
    addVolume(w, item('water'), 50, 0);
    expect(conductivity(w).uScm!, lessThan(0.1));
    final v = Vessel();
    addVolume(v, item('hcl01'), 25, 0);
    final cold = conductivity(v).uScm!;
    v.tempC = 35;
    expect((conductivity(v).uScm! / cold - 1.2).abs(), lessThan(0.01));
  });

  test('Beer–Lambert and blank zeroing', () {
    final a = Vessel();
    addVolume(a, item('kmno4'), 1, 0);
    addVolume(a, item('water'), 99, 0);
    final b = Vessel();
    addVolume(b, item('kmno4'), 2, 0);
    addVolume(b, item('water'), 98, 0);
    final a1 = absorbance(a, 525).a!;
    expect((a1 - 2530 * 0.0002).abs(), lessThan(0.001));
    expect((absorbance(b, 525).a! / a1 - 2).abs(), lessThan(1e-6));
    final c = Colorimeter();
    final w = Vessel();
    addVolume(w, item('water'), 50, 0);
    expect(c.read(w).a, 0.02);
    c.zeroed = true;
    expect(c.read(w).a, 0);
    final cu = Vessel();
    addVolume(cu, item('cuso4'), 50, 0);
    expect(c.read(cu).a, isNull);
  });

  test('pH meter: off before calibration, ±0.02 after', () {
    var worst = 0.0;
    for (var seed = 1; seed <= 50; seed++) {
      final m = PhMeter(seed);
      worst = [worst, (m.read(3).value! - 3).abs()].reduce((a, b) => a > b ? a : b);
      m.calibrate();
      for (final pH in [2.0, 7.0, 12.0]) {
        expect((m.read(pH).value! - pH).abs(), lessThanOrEqualTo(0.02 + 1e-9));
      }
    }
    expect(worst, greaterThan(0.1));
    expect(PhMeter(1).read(double.nan).value, isNull);
  });

  test('stopwatch', () {
    final s = Stopwatch();
    s.start(10);
    expect(s.elapsed(12.345), 2.35);
    s.lap(15);
    s.stop(20);
    expect(s.elapsed(100), 10);
    s.reset();
    expect(s.elapsed(300), 0);
    expect(formatStopwatch(75.5), '1:15.50');
  });
}
