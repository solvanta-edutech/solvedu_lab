// Stage 6 (Dart mirror): typed events and explainability. Exact counterpart of
// tests/events.test.ts, including the shared fixture fixtures/scenarios/events.json:
// both engines must emit the same ordered (type, ruleId) stream and the same
// plain-English explanation for every event.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/events.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/lab_session.dart';
import 'package:edulabs_app/engine/rules.dart';
import 'package:edulabs_app/engine/separation.dart';

LabItem item(String id) => labItemById(id)!;

LabObservation ev(String type, String ruleId,
        {Map<String, dynamic>? params}) =>
    LabObservation(0, 'synthetic event', ObsKind.observation,
        type: type, ruleId: ruleId, params: params);

void main() {
  group('explain() turns a typed event into plain English', () {
    test('a reaction names the equation and the enthalpy', () {
      final why = explain(ev('reaction', 'rxn-acid-metal-mg'));
      expect(why, contains('Mg + 2H'));
      expect(why, contains('releases heat'));
    });

    test('an endothermic reaction says it takes heat in', () {
      final r = labReactions.firstWhere((x) => x.deltaHkJ > 0);
      expect(explain(ev('reaction', r.id)), contains('takes in heat'));
    });

    test('a no-reaction cites the general rule basis, not an experiment', () {
      final why = explain(ev('no_reaction', 'cation-cation'));
      expect(why, contains('general rule'));
      expect(why, contains(ruleBasis('cation-cation')!));
    });

    test('a prediction cites the rule and refuses to fake a result', () {
      final why = explain(ev('predicted', 'activity-above'));
      expect(why, contains(ruleBasis('activity-above')!));
      expect(why, contains('no verified experiment'));
    });

    test('the uncovered fallback explains the model boundary', () {
      expect(explain(ev('not_simulated', 'not-simulated')),
          contains('never invents a result'));
    });

    test('settling quotes the solid time constant from separation.json', () {
      final why = explain(ev('settling', 'law.settling',
          params: {'species': 'Cu(OH)2(s)', 'tauS': 60}));
      expect(why, contains('Cu(OH)2(s)'));
      expect(why, contains('60 s'));
    });

    test('apparatus events quote the limits from instruments.json', () {
      expect(explain(ev('hot', 'apparatus.hot.touch')), contains('50 °C'));
      expect(explain(ev('splash', 'apparatus.pour.splash')), contains('25%'));
      expect(explain(ev('pressure', 'apparatus.pressure')), contains('1.5 atm'));
      expect(explain(ev('shock', 'apparatus.hot.shock')), contains('60 °C'));
    });

    test('every type explains to a non-empty sentence', () {
      const types = [
        'added', 'poured', 'filtered', 'decanted', 'centrifuged', 'separated',
        'distilled', 'reaction', 'observation', 'measured', 'no_reaction',
        'predicted', 'not_simulated', 'unsupported', 'indicator', 'hazard',
        'sealed', 'pressure', 'contamination', 'splash', 'overflow', 'hot',
        'shock', 'settling', 'system',
      ];
      for (final type in types) {
        final why = explain(ev(
            type, type == 'reaction' ? 'rxn-neutralisation' : 'synthetic'));
        expect(why.length, greaterThan(10), reason: '$type explains');
      }
    });

    test('legacy saved events load with neutral defaults and explain themselves',
        () {
      final old = LabObservation.fromJson(
          {'t': 1.0, 'text': 'An old saved note.', 'kind': 'info'});
      expect(old.type, 'observation');
      expect(old.ruleId, 'engine');
      expect(explain(old), 'An old saved note.');
    });
  });

  group('EventLog records the stream tick by tick', () {
    Vessel reacting() {
      final v = Vessel();
      v.volumeMl = 40;
      v.species['Mg(s)'] = 0.004;
      v.species['H+'] = 0.02;
      v.species['Cl-'] = 0.02;
      return v;
    }

    test('captures each tick new events once and replays them in order', () {
      final v = reacting();
      final log = EventLog();
      for (var i = 1; i <= 20; i++) {
        fastForward(v, 0.05, (i - 1) * 0.05);
        log.capture(v, i);
      }
      expect(log.count, v.observations.length);
      expect(log.replay().map((o) => o.text).toList(),
          v.observations.map((o) => o.text).toList());
      expect(log.ticks, isNotEmpty);
      for (var i = 1; i < log.ticks.length; i++) {
        expect(log.ticks[i].tick, greaterThan(log.ticks[i - 1].tick));
      }
      for (final tick in log.ticks) {
        expect(tick.events, isNotEmpty);
      }
    });

    test('does not record empty ticks', () {
      final v = Vessel();
      final log = EventLog();
      for (var i = 1; i <= 10; i++) {
        log.capture(v, i);
      }
      expect(log.ticks, isEmpty);
      expect(log.count, 0);
    });

    test('keeps replay equal to the vessel after an undo rewinds it', () {
      final v = reacting();
      final log = EventLog();
      fastForward(v, 0.05, 0);
      log.capture(v, 1);
      final saved = v.observations.length;
      expect(saved, greaterThan(0));

      v.observations.removeLast(); // undo restored an earlier snapshot
      log.capture(v, 2);
      expect(log.replay().map((o) => o.text).toList(),
          v.observations.map((o) => o.text).toList());

      addVolume(v, item('water'), 5, 0.1);
      log.capture(v, 3);
      expect(log.replay().map((o) => o.text).toList(),
          v.observations.map((o) => o.text).toList());
    });

    test('clear() empties the log', () {
      final v = reacting();
      final log = EventLog();
      fastForward(v, 0.1, 0);
      log.capture(v, 1);
      log.clear();
      expect(log.ticks, isEmpty);
      expect(log.count, 0);
      expect(log.replay(), isEmpty);
    });

    test('sessions keep the event log through save and load', () {
      final s = LabSession(
          id: 'LAB-1', startedAt: '2026-01-01T00:00:00Z');
      final v = reacting();
      fastForward(v, 0.1, 0);
      final log = EventLog();
      log.capture(v, 2);
      s.eventLog.addAll(log.ticks);
      s.observations.addAll(v.observations);
      final round = LabSession.fromJson(
          jsonDecode(jsonEncode(s.toJson())) as Map<String, dynamic>);
      expect(round.eventLog.length, log.ticks.length);
      expect(round.eventLog.first.events.first.type, isNotEmpty);
      expect(round.observations.first.ruleId, isNotEmpty);
    });
  });

  // ---------------------------------------------------------------- shared fixture

  group('stage 6 shared fixture: fixtures/scenarios/events.json', () {
    final fixture = jsonDecode(
            File('../fixtures/scenarios/events.json').readAsStringSync())
        as Map<String, dynamic>;
    final runs = (fixture['runs'] as List).cast<Map<String, dynamic>>();

    for (final r in runs) {
      test('${r['id']}: ${r['description']}', () {
        final setup = (r['setup'] as Map?)?.cast<String, dynamic>() ??
            const <String, dynamic>{};
        final v = Vessel(
            capacityMl: (setup['capacityMl'] as num?)?.toDouble() ?? 250);
        v.volumeMl = (setup['volumeMl'] as num?)?.toDouble() ?? 0;
        v.tempC = (setup['tempC'] as num?)?.toDouble() ?? 25;
        ((setup['species'] as Map<String, dynamic>?) ?? const {})
            .forEach((s, n) => v.species[s] = (n as num).toDouble());
        for (final id in (setup['indicators'] as List? ?? const [])) {
          v.indicators.add(id as String);
        }
        v.sealed = setup['sealed'] as bool? ?? false;

        Vessel? recv;
        final receiver = (r['receiver'] as Map?)?.cast<String, dynamic>();
        if (receiver != null) {
          recv = Vessel(
              capacityMl:
                  (receiver['capacityMl'] as num?)?.toDouble() ?? 250);
          recv.volumeMl = (receiver['volumeMl'] as num?)?.toDouble() ?? 0;
          recv.tempC = (receiver['tempC'] as num?)?.toDouble() ?? 25;
          ((receiver['species'] as Map<String, dynamic>?) ?? const {})
              .forEach((s, n) => recv!.species[s] = (n as num).toDouble());
        }

        var t = 0.0;
        for (final a in (r['actions'] as List).cast<Map<String, dynamic>>()) {
          switch (a['op']) {
            case 'ticks':
              t = fastForward(v, (a['n'] as num).toDouble() * 0.05, t);
            case 'seal':
              seal(v, t);
            case 'unseal':
              unseal(v, t);
            case 'transfer':
              transfer(v, recv!, (a['ml'] as num).toDouble(), t,
                  (a['rateMlS'] as num?)?.toDouble());
            case 'filter':
              filter(v, recv!, t);
            case 'decant':
              decant(v, recv!, t);
            case 'centrifuge':
              centrifuge(v, t);
            case 'addVolume':
              addVolume(v, item(a['item'] as String),
                  (a['volumeMl'] as num).toDouble(), t);
            case 'addItem':
              addItem(v, item(a['item'] as String), t);
            case 'separate':
              drainLowerLayer(v, recv!, t);
            case 'distil':
              distil(v, recv!, (a['headC'] as num?)?.toDouble() ?? 100, t);
          }
        }

        // The ordered stream: the source vessel, then the receiver (each action
        // notes the source first), exactly as the TS harness collects it.
        final got = <Map<String, String>>[
          for (final o in v.observations)
            {'type': o.type, 'ruleId': o.ruleId, 'why': explain(o)},
          if (recv != null)
            for (final o in recv.observations)
              {'type': o.type, 'ruleId': o.ruleId, 'why': explain(o)},
        ];
        final want = ((r['expect'] as Map<String, dynamic>)['events'] as List)
            .cast<Map<String, dynamic>>();
        expect(got.length, want.length,
            reason: '${r['id']} event count\n'
                'got:  ${got.map((e) => e['type']).toList()}\n'
                'want: ${want.map((e) => e['type']).toList()}');
        for (var i = 0; i < want.length; i++) {
          expect(got[i]['type'], want[i]['type'],
              reason: '${r['id']} event $i type');
          expect(got[i]['ruleId'], want[i]['ruleId'],
              reason: '${r['id']} event $i ruleId');
          expect(got[i]['why'], want[i]['why'],
              reason: '${r['id']} event $i why');
        }
      });
    }
  });
}
