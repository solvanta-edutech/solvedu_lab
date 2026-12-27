// The film on emptied glass has one owner, and is counted once (docs/FILM_CORRECTION.md).
// Mirrors tests/film.test.ts, and runs fixtures/scenarios/film.json, which the web engine
// made (tests/film-scenarios.test.ts): both engines must agree on every volume, substance,
// film, temperature and pH (docs/PHONE_FILM_CORRECTION.md).

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/events.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/lab_session.dart';
import 'package:edulabs_app/engine/separation.dart';

const cu = 'Cu2+';
const all = 1000.0;

LabItem item(String id) => labItemById(id)!;
Vessel holding(double ml, [String what = 'cuso4', double capacityMl = 250]) {
  final v = Vessel(capacityMl: capacityMl);
  expect(addVolume(v, item(what), ml, 0), isTrue);
  return v;
}

/// All of a substance in glass, contents and films together.
double inGlass(String s, List<Vessel> vs) =>
    vs.fold(0.0, (n, v) => n + v.amount(s) + (v.unrinsed[s] ?? 0));
double mlInGlass(List<Vessel> vs) =>
    vs.fold(0.0, (n, v) => n + v.volumeMl + filmMl(v));
double dropsInGlass(List<Vessel> vs) => vs.fold(
    0.0,
    (n, v) => [...v.indicatorDrops.values, ...?v.film?.drops.values]
        .fold(n, (a, b) => a + b));

/// Everything in a vessel that the two engines must agree on.
Map<String, dynamic> state(Vessel v) {
  final p = pH(v);
  final film = v.film;
  return {
    'volumeMl': v.volumeMl,
    'tempC': v.tempC,
    'pH': p.isNaN ? null : p,
    'species': Map.of(v.species),
    'unrinsed': Map.of(v.unrinsed),
    'film': film == null ? null : {'ml': film.ml, 'drops': Map.of(film.drops)},
    'drops': Map.of(v.indicatorDrops),
  };
}

Map<String, Vessel> play(List<Map<String, dynamic>> actions, Map<String, dynamic> capacity) {
  final vs = {
    for (final e in capacity.entries)
      e.key: Vessel(capacityMl: (e.value as num).toDouble())
  };
  final kept = <String, Vessel>{};
  var t = 0.0;
  for (final a in actions) {
    final id = a['v'] as String;
    final v = vs[id]!;
    double n(String key) => (a[key] as num).toDouble();
    Vessel to() => vs[a['to']]!;
    switch (a['op']) {
      case 'add':
        if (a['ml'] == null) {
          addItem(v, item(a['item'] as String), t);
        } else {
          addVolume(v, item(a['item'] as String), n('ml'), t);
        }
      case 'pour':
        transfer(v, to(), n('ml'), t, (a['rate'] as num?)?.toDouble());
      case 'draw':
        transfer(v, to(), n('ml'), t, null, false);
      case 'filter':
        filter(v, to(), t);
      case 'decant':
        decant(v, to(), t);
      case 'lower':
        drainLowerLayer(v, to(), t);
      case 'distil':
        distil(v, to(), n('headC'), t);
      case 'centrifuge':
        centrifuge(v, t);
      case 'wash':
        vs[id] = Vessel(capacityMl: v.capacityMl);
      case 'keep':
        kept[id] = v.copy();
      case 'undo':
        vs[id] = kept[id]!;
      case 'temp':
        v.tempC = n('c');
      case 'ticks':
        t = fastForward(v, n('n') * 0.05, t);
      default:
        throw StateError('unknown action ${a['op']}');
    }
  }
  return vs;
}

/// The largest difference met, as a share of the value, and where.
double worst = 0;
String worstAt = 'nowhere';
int compared = 0;

void expectNear(dynamic got, dynamic want, String at) {
  if (want is num) {
    expect(got is num, isTrue, reason: at);
    final off = ((got as num) - want).abs().toDouble();
    compared++;
    if (off > 0 && off / want.abs() > worst) {
      worst = off / want.abs();
      worstAt = at;
    }
    expect(off, lessThanOrEqualTo(1e-9 * want.abs()), reason: at);
  } else if (want is Map) {
    expect(got is Map, isTrue, reason: at);
    expect((got as Map).keys.toList()..sort(), want.keys.toList()..sort(), reason: at);
    want.forEach((k, x) => expectNear(got[k], x, '$at $k'));
  } else {
    expect(got, want, reason: at);
  }
}

void main() {
  group('emptying', () {
    test('in part leaves no film', () {
      final a = holding(40), b = Vessel();
      final had = inGlass(cu, [a]);
      for (final ml in [1.0, 5.0, 13.7, 20.0]) {
        transfer(a, b, ml, 0);
        expect(a.film, isNull);
        expect(a.unrinsed, isEmpty);
        expect(inGlass(cu, [a, b]), closeTo(had, 1e-15));
        expect(mlInGlass([a, b]), closeTo(40, 1e-12));
      }
    });

    test('all of it, with room: the film is taken out of what leaves', () {
      final a = holding(40), b = Vessel();
      final had = inGlass(cu, [a]);
      expect(transfer(a, b, all, 0), closeTo(39.95, 1e-12));
      expect(a.volumeMl, 0);
      expect(a.film!.ml, dropMl);
      expect(a.unrinsed[cu], closeTo(had * dropMl / 40, 1e-15));
      expect(b.volumeMl, closeTo(39.95, 1e-12));
      expect(inGlass(cu, [a, b]), closeTo(had, 1e-15));
    });

    test('over the brim: 0.05 cm³ less runs over', () {
      final a = holding(40), b = Vessel(capacityMl: 20);
      final had = inGlass(cu, [a]);
      expect(transfer(a, b, all, 0), 20);
      expect(a.volumeMl, closeTo(0, 1e-12));
      expect(a.observations.last.params!['lostMl'], 19.95);
      expect(inGlass(cu, [a, b]) + had * 19.95 / 40, closeTo(had, 1e-15));
    });

    test('splashing: 0.05 cm³ less splashes', () {
      final a = holding(40), b = Vessel();
      final had = inGlass(cu, [a]);
      expect(transfer(a, b, 35, 0, 60), 35);
      expect(a.volumeMl, closeTo(0, 1e-12));
      expect(a.observations.last.params!['lostMl'], 4.95);
      expect(inGlass(cu, [a, b]) + had * 4.95 / 40, closeTo(had, 1e-15));
    });

    test('over the brim and splashing at once: no more is lost than there is', () {
      for (final ml in [30.0, 36.0, 38.0, 39.9, all]) {
        final a = holding(40), b = Vessel(capacityMl: 20);
        final had = inGlass(cu, [a]);
        transfer(a, b, ml, 0, 60);
        expect(b.volumeMl, 20);
        expect(a.volumeMl, greaterThanOrEqualTo(0), reason: '$ml');
        expect(a.amount(cu), greaterThanOrEqualTo(0), reason: '$ml');
        final lost = a.observations.fold(0.0, (n, o) => n + ((o.params?['lostMl'] as num?) ?? 0));
        expect(mlInGlass([a, b]) + lost, closeTo(40, 0.011), reason: '$ml'); // notes give two decimals
        expect(inGlass(cu, [a, b]) / had, closeTo(1 - lost / 40, 3e-4), reason: '$ml');
      }
    });

    test('less than a drop all stays, and nothing lands', () {
      final a = holding(0.03, 'cuso4', 20), b = Vessel();
      expect(transfer(a, b, 5, 0), 0);
      expect([a.volumeMl, a.film!.ml, b.volumeMl], [0, 0.03, 0]);
    });

    test('sediment that stays is not in the film as well', () {
      const hydroxide = 'Cu(OH)2(s)';
      final a = holding(20), b = Vessel();
      addVolume(a, item('naoh'), 20, 0);
      fastForward(a, 100, 0);
      final had = inGlass(hydroxide, [a]);
      final sunk = a.settled[hydroxide]!;
      expect(sunk, greaterThan(0));
      expect(sunk, lessThan(had * 0.99));
      transfer(a, b, all, 0);
      expect(a.amount(hydroxide), closeTo(sunk, 1e-15));
      expect(a.unrinsed[hydroxide], closeTo((had - sunk) * dropMl / 40, 1e-15));
      expect(inGlass(hydroxide, [a, b]), closeTo(had, 1e-15));
    });

    test('by filtering: receiver, paper and film add up to what there was', () {
      final a = holding(40), b = Vessel();
      final had = inGlass(cu, [a]);
      filter(a, b, 0);
      expect(b.volumeMl, closeTo(38.95, 1e-12));
      expect(a.film!.ml, dropMl);
      expect(inGlass(cu, [a, b]) + had * filterPaperRetainsMl / 40, closeTo(had, 1e-15));
    });

    test('an instrument delivers all it holds, and keeps no film', () {
      final pipette = holding(10, 'cuso4', 20), b = Vessel();
      expect(transfer(pipette, b, 10, 0, null, false), 10);
      expect(pipette.film, isNull);
      expect(b.volumeMl, 10);
    });
  });

  test('40 pours to and fro end with what there was', () {
    final vs = [holding(40, 'hcl'), Vessel()];
    final had = inGlass('H+', vs);
    for (var i = 0; i < 40; i++) {
      transfer(vs[i % 2], vs[1 - i % 2], all, 0);
      expect(inGlass('H+', vs), closeTo(had, 1e-13), reason: 'pour $i');
      expect(mlInGlass(vs), closeTo(40, 1e-10), reason: 'pour $i');
    }
  });

  group('what takes the film up', () {
    test('the next liquid, once', () {
      final a = holding(40), b = Vessel();
      transfer(a, b, all, 0);
      final trace = a.unrinsed[cu]!;
      addVolume(a, item('water'), 10, 0);
      expect(a.volumeMl, closeTo(10.05, 1e-12));
      expect(a.amount(cu), closeTo(trace, 1e-15));
      expect(a.film, isNull);
      expect(a.unrinsed, isEmpty);
      addVolume(a, item('water'), 10, 0);
      expect(a.amount(cu), closeTo(trace, 1e-15));
    });

    test('not a solid by itself', () {
      final a = holding(40), b = Vessel();
      transfer(a, b, all, 0);
      addItem(a, item('caco3'), 0);
      expect(a.film!.ml, dropMl);
      expect(a.volumeMl, 0);
      expect(a.amount(cu), 0);
      expect(hasNote(a, 'not rinsed'), isFalse);
      addVolume(a, item('water'), 10, 0);
      expect(a.film, isNull);
      expect(a.volumeMl, closeTo(10.05, 1e-12));
    });

    test('rinsing: each one leaves a two-hundredth, the washings hold the rest', () {
      final a = holding(40), b = Vessel(), sink = Vessel(capacityMl: 1e6);
      final had = inGlass(cu, [a]);
      transfer(a, b, all, 0);
      var trace = a.unrinsed[cu]!;
      for (var i = 0; i < 3; i++) {
        addVolume(a, item('water'), 10, 0);
        transfer(a, sink, all, 0);
        expect(a.unrinsed[cu], closeTo(trace * 0.05 / 10.05, 1e-15));
        trace = a.unrinsed[cu]!;
        expect(inGlass(cu, [a, b, sink]), closeTo(had, 1e-14));
      }
    });

    test('it brings no heat', () {
      final a = holding(40), b = Vessel();
      a.tempC = 80;
      transfer(a, b, all, 0);
      addVolume(a, item('water'), 10, 0);
      expect(a.tempC, closeTo(25, 1e-12));
    });

    test('indicator drops are shared out, and a trace is not listed', () {
      final a = holding(40, 'naoh'), b = Vessel(), c = Vessel();
      addItem(a, item('phth'), 0);
      expect(dropsInGlass([a]), 3);
      transfer(a, b, all, 0);
      expect(a.film!.drops['phenolphthalein'], closeTo(3 * 0.05 / 40.15, 1e-15));
      expect(dropsInGlass([a, b]), closeTo(3, 1e-12));
      filter(b, c, 0); // filtering clears the list of indicators that can be seen
      addVolume(b, item('water'), 5, 0);
      expect(b.indicatorDrops['phenolphthalein'], greaterThan(0));
      expect(b.indicators, isEmpty);
    });

    test('a film takes up room, so a vessel never holds more than it can', () {
      final a = holding(20, 'cuso4', 20), b = Vessel();
      transfer(a, b, all, 0);
      expect(addVolume(a, item('water'), 20, 0), isFalse);
      expect(a.film!.ml, dropMl); // refused: it is still there
      addVolume(b, item('water'), 20, 0);
      transfer(b, a, 30, 0);
      expect(a.volumeMl, closeTo(20, 1e-12));
    });
  });

  group('undo, replay and a saved session', () {
    test('a copy put back has its film, and is not changed by what came after', () {
      final a = holding(40), b = Vessel();
      addItem(a, item('phth'), 0);
      final before = a.copy();
      final was = jsonEncode(state(a));
      transfer(a, b, all, 0);
      expect(jsonEncode(state(before)), was);
      final emptied = a.copy();
      final film = jsonEncode(state(a));
      addVolume(a, item('water'), 10, 0);
      transfer(a, b, all, 0);
      expect(jsonEncode(state(emptied)), film);
      final other = emptied.copy();
      other.film!.ml = 1;
      other.film!.drops['phenolphthalein'] = 1;
      expect(jsonEncode(state(emptied)), film);
      // Taken from the glass again, it goes on just as the first one did.
      addVolume(emptied, item('water'), 10, 0);
      transfer(emptied, Vessel(), all, 0);
      expect(jsonEncode(state(emptied)), jsonEncode(state(a)));
    });

    test('the event stream plays back what was said, losses and traces included', () {
      final a = holding(40), b = Vessel(capacityMl: 20);
      final log = EventLog()..capture(a, 0);
      transfer(a, b, all, 1);
      log.capture(a, 1);
      final undo = a.copy();
      addVolume(a, item('water'), 10, 2);
      log.capture(a, 2);
      List<String> said(Iterable<LabObservation> x) =>
          [for (final o in x) jsonEncode(o.toJson())];
      expect(said(log.replay()), said(a.observations));
      expect(log.replay().map((o) => o.type), containsAll(['overflow', 'contamination']));
      log.capture(undo, 3); // rewound: the warning about the film goes, with the step
      expect(said(log.replay()), said(undo.observations));
      expect(log.replay().map((o) => o.type), isNot(contains('contamination')));
    });

    test('a saved session holds the record of the work, and no vessel or film', () {
      final a = holding(40), b = Vessel();
      transfer(a, b, all, 1);
      addVolume(a, item('water'), 10, 2);
      final log = EventLog()..capture(a, 2);
      final saved = LabSession(
          id: 's', startedAt: '2026-12-27', observations: a.observations, eventLog: log.ticks);
      final json = jsonDecode(jsonEncode(saved.toJson())) as Map<String, dynamic>;
      expect(json.keys.toSet(), {
        'id', 'learnerName', 'startedAt', 'practicalId', 'finishedAt', 'completed', 'events',
        'observations', 'eventLog', 'notebook', 'ppe', 'safetySlips', //
      });
      final back = LabSession.fromJson(json);
      expect(jsonEncode(back.toJson()), jsonEncode(saved.toJson()));
      expect(back.observations.map((o) => o.type), contains('contamination'));
    });
  });

  group('the same as the web: fixtures/scenarios/film.json', () {
    final fixture = jsonDecode(File('../fixtures/scenarios/film.json').readAsStringSync())
        as Map<String, dynamic>;
    final capacity = fixture['capacityMl'] as Map<String, dynamic>;
    for (final r in (fixture['runs'] as List).cast<Map<String, dynamic>>()) {
      test(r['id'] as String, () {
        final vs = play((r['actions'] as List).cast<Map<String, dynamic>>(), capacity);
        (r['expect'] as Map<String, dynamic>).forEach((id, want) =>
            expectNear(state(vs[id]!), want, '${r['id']}: $id'));
      });
    }
    test('the largest difference is no more than rounding', () {
      // ignore: avoid_print
      print('$compared numbers compared; largest difference $worst of the value, at $worstAt');
      expect(compared, greaterThan(1000));
      expect(worst, lessThan(1e-9));
    });
  });
}

bool hasNote(Vessel v, String sub) => v.observations.any((o) => o.text.contains(sub));
