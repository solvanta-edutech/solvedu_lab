// Stage 2 shared fixture (Dart side): the SAME JSON file as tests/scenarios.test.ts,
// so the Flutter engine must reproduce the TS engine's golden values tick for tick.
// Regenerate the goldens with the TS suite (REGEN_FIXTURE=1), then run this file.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';

void main() {
  final fixture = jsonDecode(
          File('../fixtures/scenarios/rates.json').readAsStringSync())
      as Map<String, dynamic>;
  final scenarios =
      (fixture['scenarios'] as List).cast<Map<String, dynamic>>();

  group('stage 2 shared fixture: fixtures/scenarios/rates.json', () {
    for (final sc in scenarios) {
      test('${sc['id']}: ${sc['description']}', () {
        final reaction = sc['reaction'] as String;
        final ticks = (sc['ticks'] as num).toDouble();
        final progress = <String, double>{};
        for (final r in (sc['runs'] as List).cast<Map<String, dynamic>>()) {
          final v = Vessel();
          v.volumeMl = (r['volumeMl'] as num).toDouble();
          v.tempC = (r['tempC'] as num?)?.toDouble() ?? 25;
          (r['species'] as Map<String, dynamic>)
              .forEach((s, n) => v.species[s] = (n as num).toDouble());
          final forms = r['forms'] as Map<String, dynamic>?;
          forms?.forEach((s, byForm) {
            v.forms[s] = {
              for (final e in (byForm as Map<String, dynamic>).entries)
                e.key: (e.value as num).toDouble()
            };
          });
          v.stirred = r['stirred'] as bool? ?? false;
          fastForward(v, ticks * 0.05, 0);
          final label = r['label'] as String;
          final exp = r['expect'] as Map<String, dynamic>;
          final got = v.progress[reaction] ?? 0;
          progress[label] = got;
          expect(got, closeTo((exp['progress'] as num).toDouble(), 1e-9),
              reason: '${sc['id']}/$label progress');
          expect(v.tempC, closeTo((exp['tempC'] as num).toDouble(), 1e-6),
              reason: '${sc['id']}/$label tempC');
        }
        for (final rel in (sc['relations'] as List).cast<Map<String, dynamic>>()) {
          final lhs = progress[rel['lhs'] as String]!;
          final rhs = progress[rel['rhs'] as String]!;
          final op = rel['op'] as String;
          if (op == 'gt') {
            expect(lhs, greaterThan(rhs),
                reason: '${rel['lhs']} > ${rel['rhs']}');
          } else if (op == 'eq') {
            expect(lhs, rhs, reason: '${rel['lhs']} == ${rel['rhs']}');
          } else {
            final value = (rel['value'] as num).toDouble();
            final tolerance = (rel['tolerance'] as num).toDouble();
            expect((lhs / rhs - value).abs(), lessThanOrEqualTo(tolerance),
                reason: '${rel['lhs']}/${rel['rhs']}');
          }
        }
      });
    }
  });
}
