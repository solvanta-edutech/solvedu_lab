// Stage 1 (Dart mirror): time-stepped reactions — the exact counterpart of
// tests/tick.test.ts, run against the same data (lab_data.dart is generated
// from the same JSON).
//
// Rules under test: progress advances per tick in moles, never goes negative,
// stops when the limiting reagent is exhausted, fastForward() is exactly
// "step() in a loop", and a scripted run is deterministic.

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';

LabItem item(String id) => labItemById(id)!;

/// Serializable core state, for exact run-to-run comparisons.
Map<String, dynamic> stateOf(Vessel v) => {
      'volumeMl': v.volumeMl,
      'tempC': v.tempC,
      'species': Map.of(v.species),
      'progress': Map.of(v.progress),
      'gasRate': Map.of(v.gasRate),
      'eqPH': v.eqPH,
    };

void main() {
  group('stage 1: time-stepped reactions', () {
    test(
        'an instant reaction completes within its tick and records progress '
        'at the limiting extent', () {
      final v = Vessel();
      v.volumeMl = 100;
      v.species['H+'] = 0.01;
      v.species['OH-'] = 0.004; // limiting reagent
      step(v, .05, .05);
      expect(v.species['OH-'], closeTo(0, 1e-12)); // exhausted, never negative
      expect(v.species['H+'], closeTo(0.006, 1e-12)); // excess acid remains
      expect(v.progress['rxn-neutralisation'], closeTo(0.004, 1e-12));
      for (final n in v.species.values) {
        expect(n, greaterThanOrEqualTo(0));
      }
      // A second tick changes nothing: the limiting reagent is gone.
      step(v, .05, .1);
      expect(v.progress['rxn-neutralisation'], closeTo(0.004, 1e-12));
    });

    test('a surface reaction advances tick by tick and stops at the limiting '
        'reagent', () {
      final v = Vessel();
      v.volumeMl = 100;
      v.species['Mg(s)'] = 0.01; // limiting: 0.01 mol
      v.species['H+'] = 1; // large excess (10 M) so the rate stays ~constant
      var t = 0.0;
      var prev = 0.0;
      for (var i = 0; i < 400; i++) {
        t += .05;
        step(v, .05, t);
        final p = v.progress['rxn-acid-metal-mg'] ?? 0;
        expect(p, greaterThanOrEqualTo(prev)); // monotone
        expect(v.species['Mg(s)'], greaterThanOrEqualTo(-1e-12));
        expect(v.species['H+'], greaterThanOrEqualTo(-1e-12));
        prev = p;
      }
      // 0.0002 x 10 M x 0.05 s = 1e-4 mol/tick -> Mg (0.01 mol) is used up
      // after ~100 ticks, then progress freezes at the initial amount of the
      // limiting reagent.
      expect(prev, closeTo(0.01, 1e-6));
      expect(v.species['Mg(s)'], closeTo(0, 1e-6));
      // Still frozen after another 300 ticks.
      for (var i = 0; i < 300; i++) {
        t += .05;
        step(v, .05, t);
      }
      expect(v.progress['rxn-acid-metal-mg'], closeTo(0.01, 1e-6));
    });

    test('fastForward() is exactly equivalent to stepping tick by tick', () {
      Vessel build() {
        final v = Vessel();
        v.volumeMl = 100;
        v.species['Mg(s)'] = 0.01;
        v.species['H+'] = 0.05;
        return v;
      }

      final a = build();
      final b = build();
      var t = 0.0;
      for (var i = 0; i < 60; i++) {
        t += .05;
        step(a, .05, t);
      }
      final tB = fastForward(b, 3, 0); // 3 s / 0.05 s = 60 ticks
      expect(tB, t);
      expect(stateOf(b), equals(stateOf(a)));
      // Zero seconds advances nothing.
      expect(fastForward(Vessel(), 0, 7), 7);
    });

    test('the same script of actions produces an identical run every time '
        '(deterministic)', () {
      Map<String, dynamic> runScenario() {
        final v = Vessel();
        var t = 0.0;
        const script = [
          ('add', 'hcl'),
          ('add', 'cuso4'),
          ('add', 'naoh'),
          ('ticks', '40'),
          ('add', 'mg'),
          ('ticks', '120'),
          ('add', 'phth'),
          ('ticks', '20'),
        ];
        for (final (kind, value) in script) {
          if (kind == 'add') {
            addItem(v, item(value), t);
          } else {
            for (var i = 0; i < int.parse(value); i++) {
              t += .05;
              step(v, .05, t);
            }
          }
        }
        return {
          't': t,
          'state': stateOf(v),
          'notes': [
            for (final o in v.observations) '${o.t}:${o.text}',
          ],
        };
      }

      final first = runScenario();
      expect(runScenario(), equals(first));
      // And a third time, to be sure nothing hides in one comparison.
      expect(runScenario(), equals(first));
    });
  });
}
