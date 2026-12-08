import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/instruments.dart';
import 'package:edulabs_app/engine/lab_data.dart';

// Mirrors tests/instruments.test.ts on the web bench.
void main() {
  final s = instrumentSpecs;

  test('the app reads the same instrument specs as the web', () {
    final web = jsonDecode(File('../src/data/instruments.json').readAsStringSync());
    expect(jsonDecode(instrumentsJson), web);
    expect(s.burette.toleranceCm3, 0.1);
    expect(s.burette.readToCm3, 0.05);
    expect(s.pipettes.first.toleranceCm3, 0.06);
    expect([for (final c in s.cylinders) c.toleranceCm3], [0.2, 0.5, 1, 1]);
    expect(s.concordanceCm3, 0.1);
  });

  test('seeded generator matches the web (golden values)', () {
    final r = seededRandom(42);
    expect([r(), r(), r()].map((x) => x.toStringAsFixed(9)).toList(),
        ['0.601103752', '0.448290559', '0.852465793']);
    expect(InstrumentSet(42).pipettes.first.trueVolumeCm3.toStringAsFixed(6),
        '24.994415');
  });

  test('glassware stays inside its class', () {
    for (var seed = 1; seed <= 200; seed++) {
      final a = InstrumentSet(seed);
      expect(((a.burette.calFactor - 1) * 50).abs(), lessThan(0.1));
      for (final p in a.pipettes) {
        expect((p.trueVolumeCm3 - p.spec.capacityCm3).abs(),
            lessThan(p.spec.toleranceCm3));
      }
      expect((a.flaskTrueCm3 - 250).abs(), lessThan(0.3));
      expect(a.thermometer.offsetC.abs(), lessThan(1));
    }
  });

  group('burette', () {
    test('rounds to 0.05 and checks the learner reading', () {
      final b = Burette(s.burette, seededRandom(7))..fill('naoh01');
      b.scale = 23.47;
      expect(b.correctReading(), 23.45);
      expect(b.checkReading('23.45').ok, isTrue);
      expect(b.checkReading('23.5').ok, isFalse);
      expect(b.checkReading('23.47').ok, isFalse);
      expect(b.checkReading('23.60').ok, isFalse);
    });

    test('dark solutions are read at the top of the meniscus', () {
      final b = Burette(s.burette, seededRandom(7))..fill('kmno4');
      b.scale = 10.02;
      expect(b.readsTop(), isTrue);
      expect(b.correctReading(), 10.0);
    });

    test('drops are about 0.05 cm³ and 50 cm³ delivers within ±0.10', () {
      final b = Burette(s.burette, seededRandom(11))..fill('naoh01');
      for (var i = 0; i < 20; i++) {
        expect(b.drop(), inInclusiveRange(0.04, 0.06));
      }
      b.scale = 0;
      var total = 0.0;
      for (var i = 0; i < 200; i++) {
        total += b.run(1);
      }
      expect((total - 50).abs(), lessThan(0.1));
      expect(b.run(1), 0);
    });
  });

  test('cylinder, thermometer and balance', () {
    final set = InstrumentSet(5);
    final c = set.cylinders.firstWhere((x) => x.spec.capacityCm3 == 50);
    final m = c.measure(30);
    expect(m.recorded, 30);
    expect((m.trueCm3 - 30).abs(), lessThan(0.85));
    expect(c.validTarget(0.5), contains('division'));
    expect(c.validTarget(80), contains('bigger'));
    final th = InstrumentSet(9).thermometer;
    expect(((th.reading(25)! - 25).abs()), lessThanOrEqualTo(1.25));
    expect(th.reading(200), isNull);
    final bal = Balance(s.balance);
    expect(bal.reading(12.3456), 12.35);
    bal.tare(50.123);
    expect(bal.reading(52.6), 2.48);
    expect(bal.reading(250), isNull);
  });

  test('titration table: concordant titres, rough ignored', () {
    final rows = [
      const TitrationRow(0.0, 24.6, rough: true),
      const TitrationRow(0.1, 24.2),
      const TitrationRow(0.2, 24.4),
      const TitrationRow(0.0, 24.75),
    ];
    final sum = summariseTitration(rows);
    expect(sum.titres, [24.6, 24.1, 24.2, 24.75]);
    expect(sum.concordant, [1, 2]);
    expect(sum.average, 24.15);
    final none = summariseTitration(
        const [TitrationRow(0, 24.0), TitrationRow(0, 24.5)]);
    expect(none.average, isNull);
    expect(none.message, contains('repeat'));
  });

  test('full titration: NaOH from the burette neutralises 25.0 cm³ HCl at about 25 cm³', () {
    final set = InstrumentSet(2024);
    final v = Vessel();
    var t = 0.0;
    addVolume(v, labItemById('hcl01')!, set.pipettes.first.trueVolumeCm3, t,
        shown: '25.0 cm³ by pipette');
    addItem(v, labItemById('phth')!, t);
    final naoh = labItemById('naoh01')!;
    set.burette.fill('naoh01');
    final start = set.burette.scale;
    while (set.burette.scale - start < 23) {
      addVolume(v, naoh, set.burette.run(1), t, quiet: true);
    }
    for (var d = 0; d < 200; d++) {
      for (var i = 0; i < 5; i++) {
        t += 0.1;
        step(v, 0.1, t);
      }
      if (readings(v).colourLabel.contains('pink')) break;
      addVolume(v, naoh, set.burette.drop(), t, quiet: true);
    }
    final titre = set.burette.scale - start;
    expect(titre, inInclusiveRange(24.7, 25.3));
  });
}
