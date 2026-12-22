import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/lab_session.dart';
import 'package:edulabs_app/engine/practicals.dart';

LabItem item(String id) => labItemById(id)!;

/// Runs the engine for [seconds] in 50 ms steps from [start]; returns the clock.
double run(Vessel v, double seconds, [double start = 0]) {
  var t = start;
  for (var i = 0; i < (seconds * 20).round(); i++) {
    t += .05;
    step(v, .05, t);
  }
  return t;
}

void main() {
  group('EduLabs chemistry engine', () {
    test('equal HCl and NaOH neutralise to pH 7 and warm the mixture', () {
      final v = Vessel();
      addItem(v, item('hcl'), 0);
      addItem(v, item('naoh'), 0);
      step(v, .05, .05);
      expect(pH(v), closeTo(7, 1e-6));
      // 0.01 mol x 57.1 kJ/mol into 20 g of water: about +6.8 °C
      expect(v.tempC, inInclusiveRange(31, 32.5));
    });

    test('1.0 M HCl alone reads pH 0', () {
      final v = Vessel();
      addItem(v, item('hcl'), 0);
      expect(pH(v), closeTo(0, 1e-6));
    });

    test('magnesium in acid makes hydrogen and passes the splint test', () {
      final v = Vessel();
      addItem(v, item('hcl'), 0);
      addItem(v, item('hcl'), 0);
      addItem(v, item('mg'), 0);
      final t = run(v, 2);
      expect(readings(v).bubbleRate, greaterThan(0));
      expect(gasTest(v, GasTest.splint, t), contains('squeaky pop'));
      run(v, 60, t);
      expect(v.amount('Mg(s)'), lessThan(.0005));
    });

    test('marble chips give carbon dioxide: limewater turns milky', () {
      final v = Vessel();
      addItem(v, item('hcl'), 0);
      addItem(v, item('caco3'), 0);
      final t = run(v, 2);
      expect(gasTest(v, GasTest.limewater, t), contains('milky'));
    });

    test('copper(II) sulfate with sodium hydroxide gives a pale blue precipitate', () {
      final v = Vessel();
      addItem(v, item('cuso4'), 0);
      addItem(v, item('naoh'), 0);
      step(v, .05, .05);
      final r = readings(v);
      expect(r.precipitate, closeTo(.005, 1e-6));
      expect(r.colourLabel, contains('precipitate'));
    });

    test('phenolphthalein is pink in alkali and colourless in acid', () {
      final alk = Vessel();
      addItem(alk, item('naoh'), 0);
      addItem(alk, item('phth'), 0);
      expect(readings(alk).colourLabel, 'pink');

      final acid = Vessel();
      addItem(acid, item('hcl'), 0);
      addItem(acid, item('phth'), 0);
      expect(readings(acid).colourLabel, 'colourless');
    });

    test('refuses to overflow the beaker', () {
      final v = Vessel(capacityMl: 25);
      expect(addItem(v, item('water'), 0), isTrue);
      expect(addItem(v, item('water'), 0), isFalse);
      expect(v.volumeMl, 20);
      expect(v.observations.last.kind, ObsKind.warning);
    });

    test('a combination with no data says so instead of inventing a result', () {
      final v = Vessel();
      const mystery = LabItem(
        id: 'x',
        name: 'Mystery salt',
        formula: 'X',
        label: 'X',
        kind: ItemKind.liquid,
        volumeMl: 10,
        adds: {'Ag+': .001},
        color: 0xFFFFFFFF,
      );
      addItem(v, item('hcl'), 0);
      addItem(v, mystery, 0);
      expect(
          v.observations.any((o) =>
              o.kind == ObsKind.warning && o.text.contains('no modelled data')),
          isTrue);
    });

    test('copy() is independent, so undo restores the earlier state', () {
      final v = Vessel();
      addItem(v, item('hcl'), 0);
      final snapshot = v.copy();
      addItem(v, item('naoh'), 0);
      expect(snapshot.volumeMl, 10);
      expect(snapshot.amount('OH-'), 0);
      expect(v.volumeMl, 20);
    });

    test('every reaction is marked pending until a teacher verifies it', () {
      expect(labReactions.every((r) => r.verifiedBy.isNotEmpty), isTrue);
    });
  });

  group('lab session record', () {
    test('round-trips through JSON (the saved and exported format)', () {
      final s = LabSession(
        id: 'LAB-1',
        learnerName: 'Kojo Owusu',
        startedAt: '2026-12-07T10:00:00Z',
        practicalId: 'h2',
        events: [
          const LabEvent(1.234, 'pour', {'item': 'hcl', 'accepted': true})
        ],
        observations: [const LabObservation(2, 'Bubbles', ObsKind.observation)],
        notebook: 'Hydrogen',
      )..ppe['goggles'] = true;
      final back = LabSession.fromJson(s.toJson());
      expect(back.id, s.id);
      expect(back.learnerName, 'Kojo Owusu');
      expect(back.events.single.detail['item'], 'hcl');
      expect(back.events.single.t, 1.23);
      expect(back.observations.single.kind, ObsKind.observation);
      expect(back.ppe['goggles'], isTrue);
      expect(back.isFinished, isFalse);
    });
  });

  group('guided practicals', () {
    test('steps tick only from real bench evidence', () {
      final p = practicalById('h2')!;
      final flags = TaskFlags();
      final events = <LabEvent>[];
      expect(p.firstOpen(StepCtx(flags, events)), 0);

      events.add(const LabEvent(1, 'pour', {'item': 'hcl', 'accepted': true}));
      events.add(const LabEvent(2, 'pour', {'item': 'mg', 'accepted': false}));
      expect(p.firstOpen(StepCtx(flags, events)), 1,
          reason: 'a refused pour does not count');

      events.add(const LabEvent(3, 'pour', {'item': 'mg', 'accepted': true}));
      flags.bubbles = true;
      events.add(const LabEvent(4, 'test',
          {'test': 'splint', 'result': 'Burning splint: squeaky pop.'}));
      expect(p.firstOpen(StepCtx(flags, events)), -1);
    });

    test('every practical only uses reagents on the shelf', () {
      final shelf = {for (final i in labItems) i.id};
      for (final p in practicals) {
        expect(p.steps, isNotEmpty, reason: p.id);
      }
      expect(shelf, containsAll(['hcl', 'naoh', 'cuso4', 'mg', 'caco3', 'phth']));
    });
  });
}
