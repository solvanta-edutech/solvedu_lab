// Stage 4 (Dart mirror): consequences — pour splashes and overflow, stoppered-vessel
// pressure, contamination carry-over and hot-apparatus handling. Exact counterpart of
// tests/consequences.test.ts, including the shared fixture
// fixtures/scenarios/consequences.json, so both engines must agree on losses,
// pressures, trace carry-over and the notes they raise within 1e-9.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/separation.dart';

LabItem item(String id) => labItemById(id)!;

/// Advance whole fixed ticks (0.05 s each).
void ticks(Vessel v, int n) => fastForward(v, n * 0.05, 0);

List<String> notesOf(Vessel v) => v.observations.map((o) => o.text).toList();
bool hasNote(Vessel v, String sub) => notesOf(v).any((x) => x.contains(sub));

/// 50 cm³ of salt water in a 250 cm³ flask.
Vessel salty() {
  final v = Vessel();
  v.volumeMl = 50;
  v.species['Na+'] = 0.005;
  v.species['Cl-'] = 0.005;
  return v;
}

/// The blue-mixture flask: sodium sulphate solution with copper(II) hydroxide.
Vessel dirtyFlask() {
  final v = Vessel();
  v.volumeMl = 40;
  v.species['Na+'] = 0.04;
  v.species['SO4^2-'] = 0.02;
  v.species['Cu(OH)2(s)'] = 0.02;
  return v;
}

Vessel hot() {
  final v = Vessel();
  v.volumeMl = 40;
  v.tempC = 85;
  v.species['Na+'] = 0.004;
  return v;
}

void main() {
  group('pouring has consequences', () {
    test('a quick pour into a test tube splashes a quarter away', () {
      final v = salty();
      final tube = Vessel(capacityMl: 20);
      expect(transfer(v, tube, 10, 0, 25), 10); // 10 cm³ landed…
      expect(v.volumeMl, closeTo(37.5, 1e-9)); // …but 12.5 left the flask
      expect(v.species['Na+'], closeTo(0.00375, 1e-9));
      expect(tube.volumeMl, closeTo(10, 1e-9));
      expect(tube.species['Na+'], closeTo(0.001, 1e-9));
      expect(
          hasNote(v, 'Poured too quickly: 2.5 cm³ splashed out and was lost.'),
          isTrue);
    });

    test('a careful pour lands every drop', () {
      final v = salty();
      final tube = Vessel(capacityMl: 20);
      transfer(v, tube, 10, 0, 3);
      expect(v.volumeMl, closeTo(40, 1e-9));
      expect(v.species['Na+'], closeTo(0.004, 1e-9));
      expect(tube.volumeMl, closeTo(10, 1e-9));
      expect(hasNote(v, 'splashed'), isFalse);
    });

    test('pouring more than the room spills the excess onto the bench', () {
      final v = salty();
      final tube = Vessel(capacityMl: 20);
      expect(transfer(v, tube, 30, 0), 20); // only the room lands in the tube
      expect(v.volumeMl, closeTo(20, 1e-9)); // 30 cm³ left the flask in total
      expect(v.species['Na+'], closeTo(0.002, 1e-9));
      expect(tube.volumeMl, closeTo(20, 1e-9));
      expect(
          hasNote(
              v,
              'The receiving vessel was full: 10.0 cm³ ran onto the bench '
              'and was lost.'),
          isTrue);
    });

    test('without a rate no splash is judged (scripts pour carefully)', () {
      final v = salty();
      final tube = Vessel(capacityMl: 20);
      transfer(v, tube, 10, 0);
      expect(v.volumeMl, closeTo(40, 1e-9));
      expect(hasNote(v, 'splashed'), isFalse);
    });

    test('the splash leaves the solute behind in proportion', () {
      final v = salty();
      final tube = Vessel(capacityMl: 20);
      transfer(v, tube, 10, 0, 25);
      // Concentration is unchanged by the loss: 0.00375 mol in 37.5 cm³ = 0.001 in 10.
      expect(v.species['Na+']! / v.volumeMl, closeTo(0.005 / 50, 1e-12));
      expect(tube.species['Na+']! / tube.volumeMl, closeTo(0.005 / 50, 1e-12));
    });
  });

  group('hot apparatus', () {
    test('handling a vessel above 50 °C warns every time', () {
      final a = hot();
      transfer(a, Vessel(capacityMl: 20), 5, 0);
      expect(hasNote(a, 'too hot to handle: use tongs or a heatproof mat.'),
          isTrue);

      final b = hot();
      filter(b, Vessel(), 0);
      expect(hasNote(b, 'too hot to handle'), isTrue);

      final c = hot();
      centrifuge(c, 0);
      expect(hasNote(c, 'too hot to handle'), isTrue);

      final d = hot();
      decant(d, Vessel(), 0);
      expect(hasNote(d, 'too hot to handle'), isTrue);
    });

    test(
        'hot liquid into a cold tube risks cracking, but not into warm glass '
        'or a beaker', () {
      final coldTube = hot();
      transfer(coldTube, Vessel(capacityMl: 20), 5, 0); // receiver at 25 °C
      expect(hasNote(coldTube, 'glass can crack from the sudden change'),
          isTrue);

      final warmTube = hot();
      final tube2 = Vessel(capacityMl: 20);
      tube2.tempC = 50; // already warmed
      transfer(warmTube, tube2, 5, 0);
      expect(hasNote(warmTube, 'glass can crack'), isFalse);

      final beaker = hot();
      transfer(beaker, Vessel(), 5, 0); // wide mouth: no shock warning
      expect(hasNote(beaker, 'glass can crack'), isFalse);
    });
  });

  group('stoppered vessels', () {
    test('sealing and unsealing note the change and reset the pressure', () {
      final v = Vessel();
      v.volumeMl = 40;
      seal(v, 0);
      expect(v.sealed, isTrue);
      expect(pressureAtm(v), 1.0); // only the air already in the headspace
      expect(hasNote(v, 'The vessel is stoppered'), isTrue);

      v.headGas['H2(g)'] = 0.004;
      unseal(v, 0);
      expect(v.sealed, isFalse);
      expect(pressureAtm(v), isNull);
      expect(v.headGas, isEmpty);
      expect(
          hasNote(v, 'The stopper is out: the trapped gas escapes into the room.'),
          isTrue);
    });

    test('open vessels have no gauge pressure at all', () {
      final v = Vessel();
      v.volumeMl = 40;
      expect(pressureAtm(v), isNull);
      expect(readings(v).pressureAtm, isNull);
    });

    test('pressure grows while the flask is stoppered and giving off gas', () {
      final v = Vessel();
      v.volumeMl = 40;
      v.species['Mg(s)'] = 0.004;
      v.species['H+'] = 0.02;
      v.species['Cl-'] = 0.02;
      seal(v, 0);
      ticks(v, 400);
      expect(v.sealed, isTrue);
      expect(v.headGas['H2(g)']!, greaterThan(0.001));
      final p = pressureAtm(v)!;
      expect(p, greaterThan(1));
      expect(p, lessThan(1.5)); // below the burst point
      expect(readings(v).pressureAtm, closeTo(p, 1e-12));
    });

    test('the stopper pops out before anything bursts', () {
      final v = Vessel();
      v.volumeMl = 40;
      v.species['Mg(s)'] = 0.05;
      v.species['H+'] = 0.04;
      v.species['Cl-'] = 0.04;
      seal(v, 0);
      ticks(v, 800);
      expect(v.sealed, isFalse);
      expect(v.headGas, isEmpty);
      expect(pressureAtm(v), isNull);
      expect(hasNote(v, 'The stopper pops out'), isTrue);
      expect(hasNote(v, 'far too much for a stoppered flask'), isTrue);
    });
  });

  group('contamination from an unrinsed vessel', () {
    test('filtering records one drop of the old contents', () {
      final v = dirtyFlask();
      filter(v, Vessel(), 0);
      expect(v.volumeMl, 0);
      expect(v.unrinsed['Na+'], closeTo(0.04 * (0.05 / 40), 1e-12));
      expect(v.unrinsed['Cu(OH)2(s)'], closeTo(0.02 * (0.05 / 40), 1e-12));
      expect(v.film!.ml, 0.05);
      expect(v.film!.drops, isEmpty);
      expect(hasNote(v, 'not rinsed'), isFalse); // only warns when they join new contents
    });

    test('the traces join whatever you add next, with a warning', () {
      final v = dirtyFlask();
      filter(v, Vessel(), 0);
      addVolume(v, item('water'), 10, 0);
      expect(v.volumeMl, closeTo(10.05, 1e-9)); // with the film's own liquid
      expect(v.film, isNull);
      expect(v.species['Na+'], closeTo(0.04 * (0.05 / 40), 1e-12));
      expect(v.species['SO4^2-'], closeTo(0.02 * (0.05 / 40), 1e-12));
      expect(v.species['Cu(OH)2(s)'], closeTo(0.02 * (0.05 / 40), 1e-12));
      expect(v.unrinsed, isEmpty); // flushed once — no double counting
      expect(hasNote(v, 'This vessel was not rinsed after its last use'), isTrue);
    });

    test('adding to a clean vessel raises no contamination warning', () {
      final v = Vessel();
      addVolume(v, item('water'), 10, 0);
      expect(hasNote(v, 'not rinsed'), isFalse);
      expect(v.unrinsed, isEmpty);
    });

    test('pouring from an emptied vessel keeps a trace behind for its own next use', () {
      final v = Vessel();
      v.volumeMl = 20;
      v.species['Na+'] = 0.002;
      final tube = Vessel(capacityMl: 20);
      transfer(v, tube, 20, 0); // drains the flask completely
      expect(v.volumeMl, 0);
      expect(v.unrinsed['Na+'], closeTo(0.002 * (0.05 / 20), 1e-12));
      // The tube you poured into was clean, so it warns about nothing…
      expect(tube.unrinsed, isEmpty);
      // …but re-using the drained flask itself flushes its own traces back in.
      addVolume(v, item('water'), 5, 0);
      expect(v.species['Na+'], closeTo(0.002 * (0.05 / 20), 1e-12));
      expect(hasNote(v, 'This vessel was not rinsed after its last use'), isTrue);
    });
  });

  group('particle forms travel with the solid', () {
    test('pouring moves the forms in proportion to the solid', () {
      final v = Vessel();
      v.volumeMl = 40;
      v.species['Cu(OH)2(s)'] = 0.02;
      (v.forms['Cu(OH)2(s)'] ??= <String, double>{})['powder'] = 0.015;
      v.forms['Cu(OH)2(s)']!['granules'] = 0.005;
      final tube = Vessel(capacityMl: 20);
      transfer(v, tube, 10, 0);
      expect(tube.species['Cu(OH)2(s)'], closeTo(0.005, 1e-9));
      expect(tube.forms['Cu(OH)2(s)']!['powder'], closeTo(0.00375, 1e-9));
      expect(tube.forms['Cu(OH)2(s)']!['granules'], closeTo(0.00125, 1e-9));
      expect(v.forms['Cu(OH)2(s)']!['powder'], closeTo(0.01125, 1e-9));
      expect(v.forms['Cu(OH)2(s)']!['granules'], closeTo(0.00375, 1e-9));
    });

    test('filtering clears the forms of the solids that left with the paper', () {
      final v = Vessel();
      v.volumeMl = 40;
      v.species['Cu(OH)2(s)'] = 0.02;
      (v.forms['Cu(OH)2(s)'] ??= <String, double>{})['powder'] = 0.02;
      filter(v, Vessel(), 0);
      expect(v.forms, isEmpty);
    });
  });

  // ---------------------------------------------------------------- shared fixture

  void expectSide(Vessel v, Map<String, dynamic> e, String label) {
    final sp = e['species'] as Map<String, dynamic>?;
    if (sp != null) {
      expect(v.species.keys.toList()..sort(), sp.keys.toList()..sort(),
          reason: '$label species keys');
      sp.forEach((s, n) {
        expect(v.species[s] ?? 0, closeTo((n as num).toDouble(), 1e-9),
            reason: '$label species $s');
      });
    }
    if (e['volumeMl'] != null) {
      expect(v.volumeMl, closeTo((e['volumeMl'] as num).toDouble(), 1e-9),
          reason: '$label volumeMl');
    }
    if (e['tempC'] != null) {
      expect(v.tempC, closeTo((e['tempC'] as num).toDouble(), 1e-6),
          reason: '$label tempC');
    }
    if (e['sealed'] != null) {
      expect(v.sealed, e['sealed'] as bool, reason: '$label sealed');
    }
    if (e.containsKey('pressureAtm')) {
      final p = e['pressureAtm'];
      if (p == null) {
        expect(pressureAtm(v), isNull, reason: '$label pressureAtm');
      } else {
        expect(pressureAtm(v)!, closeTo((p as num).toDouble(), 1e-9),
            reason: '$label pressureAtm');
      }
    }
    final head = e['headGas'] as Map<String, dynamic>?;
    if (head != null) {
      expect(v.headGas.keys.toList()..sort(), head.keys.toList()..sort(),
          reason: '$label headGas keys');
      head.forEach((s, n) {
        expect(v.headGas[s] ?? 0, closeTo((n as num).toDouble(), 1e-9),
            reason: '$label headGas $s');
      });
    }
    final unr = e['unrinsed'] as Map<String, dynamic>?;
    if (unr != null) {
      expect(v.unrinsed.keys.toList()..sort(), unr.keys.toList()..sort(),
          reason: '$label unrinsed keys');
      unr.forEach((s, n) {
        expect(v.unrinsed[s] ?? 0, closeTo((n as num).toDouble(), 1e-12),
            reason: '$label unrinsed $s');
      });
    }
    final fm = e['forms'] as Map<String, dynamic>?;
    if (fm != null) {
      expect(v.forms.keys.toList()..sort(), fm.keys.toList()..sort(),
          reason: '$label forms keys');
      fm.forEach((s, raw) {
        final by = raw as Map<String, dynamic>;
        final got = v.forms[s] ?? <String, double>{};
        expect(got.keys.toList()..sort(), by.keys.toList()..sort(),
            reason: '$label forms $s keys');
        by.forEach((f, n) {
          expect(got[f] ?? 0, closeTo((n as num).toDouble(), 1e-9),
              reason: '$label forms $s/$f');
        });
      });
    }
    final all = notesOf(v);
    for (final sub in (e['notes'] as List? ?? const [])) {
      expect(all.any((x) => x.contains(sub as String)), isTrue,
          reason: '$label note "$sub"');
    }
    for (final sub in (e['noNotes'] as List? ?? const [])) {
      expect(all.any((x) => x.contains(sub as String)), isFalse,
          reason: '$label no note "$sub"');
    }
  }

  group('stage 4 shared fixture: fixtures/scenarios/consequences.json', () {
    final fixture = jsonDecode(
            File('../fixtures/scenarios/consequences.json').readAsStringSync())
        as Map<String, dynamic>;
    final runs = (fixture['runs'] as List).cast<Map<String, dynamic>>();

    for (final r in runs) {
      test('${r['id']}: ${r['description']}', () {
        final setup = r['setup'] as Map<String, dynamic>;
        final v = Vessel(
            capacityMl:
                (setup['capacityMl'] as num?)?.toDouble() ?? 250);
        v.volumeMl = (setup['volumeMl'] as num?)?.toDouble() ?? 0;
        v.tempC = (setup['tempC'] as num?)?.toDouble() ?? 25;
        ((setup['species'] as Map<String, dynamic>?) ?? const {})
            .forEach((s, n) => v.species[s] = (n as num).toDouble());
        final inds = setup['indicators'] as List?;
        if (inds != null) v.indicators.addAll(inds.cast<String>());
        ((setup['forms'] as Map<String, dynamic>?) ?? const {})
            .forEach((s, raw) {
          (v.forms[s] ??= <String, double>{});
          (raw as Map<String, dynamic>)
              .forEach((f, n) => v.forms[s]![f] = (n as num).toDouble());
        });
        v.sealed = setup['sealed'] == true;

        Vessel? recv;
        final rc = setup['receiver'] as Map<String, dynamic>?;
        if (rc != null) {
          recv = Vessel(capacityMl: (rc['capacityMl'] as num?)?.toDouble() ?? 250);
          recv.volumeMl = (rc['volumeMl'] as num?)?.toDouble() ?? 0;
          recv.tempC = (rc['tempC'] as num?)?.toDouble() ?? 25;
          ((rc['species'] as Map<String, dynamic>?) ?? const {})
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
          }
        }

        final e = r['expect'] as Map<String, dynamic>;
        expectSide(v, e, r['id'] as String);
        final re = e['receiver'] as Map<String, dynamic>?;
        if (re != null) {
          expect(recv, isNotNull, reason: '${r['id']} receiver exists');
          expectSide(recv!, re, '${r['id']} receiver');
        }
      });
    }
  });
}
