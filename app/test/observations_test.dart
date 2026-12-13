// Stage 3 (Dart mirror): observations — precipitate settling, indicator colour
// blending and settled-pour rules. Exact counterpart of tests/observations.test.ts,
// including the shared fixture fixtures/scenarios/observations.json, so both engines
// must agree on settled amounts, labels and liquid colours within 1e-9.

import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/separation.dart';

LabItem item(String id) => labItemById(id)!;

/// Advance whole fixed ticks (0.05 s each).
void ticks(Vessel v, int n) => fastForward(v, n * 0.05, 0);

/// Copper(II) hydroxide: the instant reaction makes 0.005 mol of blue precipitate in 50 mL.
Vessel cuoh2() {
  final v = Vessel();
  v.volumeMl = 50;
  v.species['Cu2+'] = 0.005;
  v.species['OH-'] = 0.012;
  return v;
}

/// A vessel at a chosen pH in 50 mL (acid below 7, alkali above).
Vessel atPH(double p, [List<String>? indicators]) {
  final v = Vessel();
  v.volumeMl = 50;
  if (p < 7) {
    v.species['H+'] = math.pow(10, -p).toDouble() * 0.05;
  } else if (p > 7) {
    v.species['OH-'] = math.pow(10, p - 14).toDouble() * 0.05;
  }
  if (indicators != null) v.indicators.addAll(indicators);
  return v;
}

/// Lower-case #rrggbb, the same form the TS engine's liquidColor uses.
String _hex(int c) => '#${(c & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';

List<int> _rgb(int c) => [(c >> 16) & 0xFF, (c >> 8) & 0xFF, c & 0xFF];

int _dist(int a, int b) {
  final ra = _rgb(a), rb = _rgb(b);
  var m = 0;
  for (var i = 0; i < 3; i++) {
    final d = (ra[i] - rb[i]).abs();
    if (d > m) m = d;
  }
  return m;
}

void main() {
  group('precipitate settling', () {
    test('sinks with the τ from separation.json and conserves the total moles', () {
      final v = cuoh2();
      ticks(v, 1); // the instant reaction forms the precipitate
      final total = v.species['Cu(OH)2(s)']!;
      expect(total, closeTo(0.005, 1e-12));
      expect(settleTau('Cu(OH)2(s)'), 60);
      ticks(v, 399); // 20 s in all
      final settled = v.settled['Cu(OH)2(s)'] ?? 0;
      // exponential: settled = total × (1 − e^(−t/τ))
      expect(settled, closeTo(total * (1 - math.exp(-20 / 60)), 1e-9));
      expect(settled, greaterThan(0));
      expect(settled, lessThan(total));
      expect(v.species['Cu(OH)2(s)'], closeTo(total, 1e-12)); // sinking moves no moles
    });

    test('keeps the per-species τ and the default from separation.json', () {
      expect(settleTau('S(s)'), 300); // colloidal sulphur settles slowly
      expect(settleTau('Cu(s)'), 45);
      expect(settleTau('DNP-hydrazone(s)'), 120); // defaultTauS
      final v = Vessel();
      v.volumeMl = 50;
      v.species['S(s)'] = 0.01;
      ticks(v, 1200); // 60 s
      expect(v.settled['S(s)'], closeTo(0.01 * (1 - math.exp(-60 / 300)), 1e-9));
    });

    test('fires the settling observation once, when it has sunk', () {
      final v = cuoh2();
      ticks(v, 1);
      expect(v.observations.any((o) => o.text.contains('settles to the bottom')), isFalse);
      ticks(v, 12000); // 600 s ≫ 5τ
      final notes =
          v.observations.where((o) => o.text.contains('settles to the bottom')).toList();
      expect(notes, hasLength(1));
      expect(notes.first.text,
          'The pale blue precipitate settles to the bottom of the flask.');
      expect(v.settled['Cu(OH)2(s)'], closeTo(v.species['Cu(OH)2(s)']!, 1e-12));
      ticks(v, 400);
      expect(
          v.observations.where((o) => o.text.contains('settles to the bottom')),
          hasLength(1)); // no repeat
    });

    test('label: cloudy while suspended, settled once it has sunk', () {
      final v = cuoh2();
      ticks(v, 1);
      expect(readings(v).colourLabel, 'colourless, cloudy pale blue precipitate');
      ticks(v, 12000);
      expect(readings(v).colourLabel, 'colourless, settled pale blue precipitate');
      // The total stays visible for the drawing; only the label changes.
      expect(readings(v).precipitate, closeTo(0.005, 1e-9));
    });

    test('stirring keeps particles suspended and lifts settled sediment', () {
      final v = cuoh2();
      ticks(v, 400);
      expect(v.settled['Cu(OH)2(s)'], greaterThan(0));
      v.stirred = true;
      ticks(v, 1);
      expect(v.settled, isEmpty);
      v.stirred = false;
      ticks(v, 400);
      expect(v.settled['Cu(OH)2(s)'] ?? 0, greaterThan(0));
    });

    test('adding anything resuspends the sediment', () {
      final v = cuoh2();
      ticks(v, 400);
      expect(v.settled['Cu(OH)2(s)'], greaterThan(0));
      addItem(v, item('water'), 0);
      expect(v.settled, isEmpty);
      expect(v.centrifuged, isFalse);
    });

    test('chunky pieces are never tracked as settled', () {
      final v = Vessel();
      v.volumeMl = 50;
      addItem(v, item('mg'), 0);
      ticks(v, 12000);
      expect(v.settled, isEmpty);
      expect(v.species['Mg(s)'], greaterThan(0));
    });

    test('a settled precipitate stays when you pour; a fresh one goes with the liquid', () {
      final settled = cuoh2();
      ticks(settled, 12000);
      final tube1 = Vessel();
      decant(settled, tube1, 0);
      expect(tube1.species['Cu(OH)2(s)'] ?? 0, 0); // all sediment stayed behind
      expect(settled.species['Cu(OH)2(s)'], closeTo(0.005, 1e-9));

      final fresh = cuoh2();
      ticks(fresh, 1); // barely settled: 99% still suspended
      final tube2 = Vessel();
      decant(fresh, tube2, 0);
      expect(tube2.species['Cu(OH)2(s)'], greaterThan(0.004));

      // The same split applies to a test-tube pour (transfer).
      final poured = cuoh2();
      ticks(poured, 12000);
      final tube3 = Vessel();
      transfer(poured, tube3, 5, 0);
      expect(tube3.species['Cu(OH)2(s)'] ?? 0, 0);
    });

    test('centrifuging packs the sediment; filtering clears the state', () {
      final v = cuoh2();
      ticks(v, 400);
      centrifuge(v, 0);
      expect(v.settled['Cu(OH)2(s)'], closeTo(v.species['Cu(OH)2(s)']!, 1e-12));
      final flask = Vessel();
      final res = filter(v, flask, 0);
      expect(v.settled, isEmpty);
      expect(res['Cu(OH)2(s)'], closeTo(0.005, 1e-9)); // everything was on the paper
    });
  });

  group('indicator colour blending', () {
    String label(double p, String ind) => readings(atPH(p, [ind])).colourLabel;

    test('keeps the old labels in every band', () {
      expect(label(3, 'phenolphthalein'), 'colourless');
      expect(label(11, 'phenolphthalein'), 'pink');
      expect(label(2, 'methyl-orange'), 'red');
      expect(label(3.5, 'methyl-orange'), 'orange');
      expect(label(5, 'methyl-orange'), 'yellow');
      expect(label(1, 'universal'), 'red');
      expect(label(4, 'universal'), 'orange');
      expect(label(6, 'universal'), 'yellow');
      expect(label(7, 'universal'), 'green');
      expect(label(10, 'universal'), 'blue');
      expect(label(12, 'universal'), 'purple');
    });

    test('fades across the boundary instead of snapping', () {
      int hex(double p) => readings(atPH(p, ['methyl-orange'])).liquidColor;
      var maxStep = 0;
      var prev = hex(3.0);
      for (var i = 1; i <= 20; i++) {
        final cur = hex(3.0 + i * 0.1);
        final d = _dist(prev, cur);
        if (d > maxStep) maxStep = d;
        prev = cur;
      }
      expect(maxStep, lessThan(40)); // no snap at the 3.1 boundary (old engine jumped ~156)
      expect(_dist(hex(3.0), hex(5.0)), greaterThan(80)); // …but the colour really does change
    });

    test('shows a weak faint-pink tint mid-transition, not either endpoint', () {
      final base = readings(atPH(8.35)).liquidColor;
      final partial = readings(atPH(8.35, ['phenolphthalein']));
      final full = readings(atPH(11, ['phenolphthalein'])).liquidColor;
      expect(partial.liquidColor, isNot(base));
      expect(partial.liquidColor, isNot(full));
      expect(partial.colourLabel, 'faint pink');
      expect(partial.liquidAlpha, closeTo(0.35, 1e-6));
    });

    test('changes from colourless to faint pink at 8.2 and deep pink at 10.0',
        () {
      String label(double p) =>
          readings(atPH(p, ['phenolphthalein'])).colourLabel;
      expect(label(8.2), 'colourless');
      expect(label(8.21), 'faint pink');
      expect(label(10), 'faint pink');
      expect(label(10.01), 'pink');
    });

    test('leaves the solution colour untouched below the transition', () {
      expect(readings(atPH(3, ['phenolphthalein'])).liquidColor,
          readings(atPH(3)).liquidColor);
      expect(readings(atPH(3, ['phenolphthalein'])).colourLabel, 'colourless');
    });
  });

  group('stage 3 shared fixture: fixtures/scenarios/observations.json', () {
    final fixture = jsonDecode(
            File('../fixtures/scenarios/observations.json').readAsStringSync())
        as Map<String, dynamic>;
    final runs = (fixture['runs'] as List).cast<Map<String, dynamic>>();

    Vessel build(Map<String, dynamic> setup) {
      final v = Vessel();
      v.volumeMl = (setup['volumeMl'] as num?)?.toDouble() ?? 0;
      v.tempC = (setup['tempC'] as num?)?.toDouble() ?? 25;
      final sp = setup['species'] as Map<String, dynamic>? ?? const {};
      sp.forEach((s, n) => v.species[s] = (n as num).toDouble());
      final inds = setup['indicators'] as List?;
      if (inds != null) v.indicators.addAll(inds.cast<String>());
      v.stirred = setup['stirred'] == true;
      return v;
    }

    for (final r in runs) {
      test('${r['id']}: ${r['description']}', () {
        final v = build(r['setup'] as Map<String, dynamic>);
        fastForward(v, (r['ticks'] as num).toDouble() * 0.05, 0);
        if (r['decant'] == true) decant(v, Vessel(), 0);
        final rd = readings(v);
        final e = r['expect'] as Map<String, dynamic>;

        final expSpecies = e['species'] as Map<String, dynamic>?;
        if (expSpecies != null) {
          expect(v.species.keys.toList()..sort(), expSpecies.keys.toList()..sort(),
              reason: 'species keys');
          expSpecies.forEach((s, n) {
            expect(v.species[s] ?? 0, closeTo((n as num).toDouble(), 1e-9),
                reason: 'species $s');
          });
        }
        final expSettled = e['settled'] as Map<String, dynamic>?;
        if (expSettled != null) {
          expect(v.settled.keys.toList()..sort(), expSettled.keys.toList()..sort(),
              reason: 'settled keys');
          expSettled.forEach((s, n) {
            expect(v.settled[s], closeTo((n as num).toDouble(), 1e-9),
                reason: 'settled $s');
          });
        }
        if (e['colourLabel'] != null) expect(rd.colourLabel, e['colourLabel']);
        if (e['liquidColor'] != null) expect(_hex(rd.liquidColor), e['liquidColor']);
        if (e['liquidAlpha'] != null) {
          expect(rd.liquidAlpha, closeTo((e['liquidAlpha'] as num).toDouble(), 1e-6));
        }
        final note = e['settledNote'] as String?;
        if (note != null) {
          expect(v.observations.any((o) => o.text == note), isTrue,
              reason: 'settling note');
        }
      });
    }
  });
}
