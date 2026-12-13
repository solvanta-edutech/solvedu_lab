import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/inventory.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/practicals.dart';

LabItem item(String id) => labItemById(id)!;

double run(Vessel v, double seconds, [double start = 0]) {
  var t = start;
  for (var i = 0; i < (seconds * 20).round(); i++) {
    t += .05;
    step(v, .05, t);
  }
  return t;
}

Vessel carbonateFlask() {
  final v = Vessel();
  addItem(v, item('na2co3'), 0); // 0.0025 mol
  addItem(v, item('water'), 0);
  run(v, .5);
  return v;
}

void main() {
  // Same checks as the web bench's tests/chemistry.test.ts ("Batch 1 titration set").
  group('Batch 1 titration set', () {
    test('sodium carbonate dissolves to an alkaline solution (pH about 11.7)', () {
      final v = carbonateFlask();
      expect(v.amount('Na2CO3(s)'), lessThan(1e-9));
      expect(pH(v), inInclusiveRange(11.3, 12.1));
    });

    test('phenolphthalein end point comes at half the acid', () {
      final v = carbonateFlask();
      addItem(v, item('phth'), 1);
      addItem(v, item('hcl01'), 1);
      addItem(v, item('hcl01'), 1);
      run(v, .5, 1);
      expect(readings(v).colourLabel, 'faint pink');
      addItem(v, item('hcl01'), 2);
      run(v, .5, 2);
      expect(pH(v), inInclusiveRange(6.5, 8.2));
      expect(readings(v).colourLabel, 'colourless');
    });

    test('methyl orange end point needs twice the acid', () {
      final v = carbonateFlask();
      addItem(v, item('mo'), 1);
      for (var i = 0; i < 4; i++) {
        addItem(v, item('hcl01'), 1);
      }
      run(v, .5, 1);
      expect(readings(v).colourLabel, 'yellow');
      addItem(v, item('hcl01'), 2);
      addItem(v, item('hcl01'), 2);
      run(v, 1, 2);
      expect(['orange', 'red'], contains(readings(v).colourLabel));
    });

    test('bench acid on sodium carbonate fizzes and turns limewater milky', () {
      final v = carbonateFlask();
      addItem(v, item('hcl'), 1);
      final t = run(v, 1, 1);
      expect(readings(v).bubbleRate, greaterThan(0));
      expect(gasTest(v, GasTest.limewater, t), contains('milky'));
    });

    test('sulphuric acid needs twice the moles of sodium hydroxide', () {
      final v = Vessel();
      addItem(v, item('h2so4'), 0);
      addItem(v, item('naoh01'), 0);
      run(v, .5);
      expect(pH(v), closeTo(7, 1e-6));
    });

    test('counts indicator drops and warns past ten', () {
      final v = Vessel();
      addItem(v, item('water'), 0);
      for (var i = 0; i < 4; i++) {
        addItem(v, item('mo'), 0);
      }
      expect(v.indicatorDrops['methyl-orange'], 12);
      expect(v.observations.any((o) => o.text.contains('drops of indicator')), isTrue);
    });

    test('the carbonate practical exists and needs both end points', () {
      final p = practicalById('carb')!;
      expect(p.steps.length, 7);
      expect(p.firstOpen(StepCtx(TaskFlags(), [])), 0);
    });
  });

  group('inventory link and flame rule', () {
    final inv = Inventory.fromJsonString(
        File('assets/chemicals/chemicals_inventory.json').readAsStringSync());

    test('every item links to a record and its hazard line matches the label', () {
      final linked = labItems.where((i) => i.chemId != null).toList();
      expect(linked.length, labItems.length); // every bench reagent is an inventory record
      expect(linked.length, inv.records.length); // and the stockroom holds the rest
      for (final i in linked) {
        final r = inv.forItem(i);
        expect(r, isNotNull, reason: i.id);
        expect(i.hazard, r!.hazardLine, reason: i.id);
      }
    });

    test('flame rule covers flammable liquids, not magnesium ribbon (P210)', () {
      expect(labItems.where(inv.isFlammable).map((i) => i.id).toList()..sort(),
          ['acetone', 'etac', 'hexane', 'kerosene', 'phth', 'univ']);
      expect(inv.forItem(labItemById('mg'))!.pictograms, contains('GHS02'));
      expect(inv.isFlammable(labItemById('mg')), isFalse);
    });

    test('label and pictogram assets exist', () {
      for (final r in inv.records) {
        expect(File(r.labelAsset).existsSync(), isTrue, reason: r.labelAsset);
        for (final p in r.pictograms) {
          expect(File('assets/chemicals/pictograms/$p.png').existsSync(), isTrue);
        }
      }
    });
  });

  // Same checks as tests/safety.test.ts ("property values carry how far they can be trusted").
  group('property trust status', () {
    final inv = Inventory.fromJsonString(
        File('assets/chemicals/chemicals_inventory.json').readAsStringSync());
    PropStatus? status(String id, String name) {
      for (final p in inv.forItem(item(id))!.properties) {
        if (p.name == name) return p.status;
      }
      return null;
    }

    test('marks the checked, estimated and unchecked values from the Batch 1b web check', () {
      expect(status('naoh', 'Density (g/cm³)'), PropStatus.sourced);
      expect(status('naoh', 'pH'), PropStatus.sourced);
      expect(status('cuso4', 'Density (g/cm³)'), PropStatus.estimate);
      expect(status('cuso4', 'pH'), PropStatus.unverified);
      expect(status('univ', 'Flash point (°C)'), PropStatus.sourced);
    });

    test('every linked record lists its properties and at least one source link', () {
      for (final it in labItems.where((i) => i.chemId != null)) {
        final r = inv.forItem(it)!;
        expect(r.properties, isNotEmpty, reason: r.id);
        expect(r.sources, isNotEmpty, reason: r.id);
        for (final s in r.sources) {
          expect(s.url, startsWith('http'), reason: r.id);
        }
      }
    });
  });

  // Same checks as tests/chemistry.test.ts ("Batch 2 redox set (stockroom)").
  group('Batch 2 redox set (stockroom)', () {
    test('the app items match the web bench items.json exactly', () {
      final web = (jsonDecode(File('../src/data/items.json').readAsStringSync()) as List)
          .cast<Map<String, dynamic>>();
      expect(labItems.map((i) => i.id).toList(), web.map((w) => w['id']).toList());
      for (final w in web) {
        final it = labItemById(w['id'] as String)!;
        final d = w['dispense'] as Map<String, dynamic>;
        expect(it.chemId, w['chemId'], reason: it.id);
        expect(it.volumeMl, (d['volumeMl'] as num).toDouble(), reason: it.id);
        expect(it.adds, {
          for (final e in (d['adds'] as Map<String, dynamic>).entries) e.key: (e.value as num).toDouble()
        }, reason: it.id);
        expect(it.stock, w['shelf'] == 'stock', reason: it.id);
        expect(it.modelled, w['modelled'] != false, reason: it.id);
        expect(it.form, w['form'], reason: it.id); // particle form (stage 2)
      }
    });

    test('puts every bottle from Batch 2 onwards (CHEM-0014 to 0039) in the stockroom', () {
      expect([for (final i in labItems) if (i.stock) i.chemId],
          [for (var k = 14; k <= 39; k++) 'CHEM-00$k']);
    });

    test('withholds pH (NaN) once an unmodelled substance is in the beaker, and says why', () {
      final v = Vessel();
      addItem(v, item('water'), 0);
      expect(pH(v), 7);
      addItem(v, item('oxa'), 1);
      expect(pH(v).isNaN, isTrue);
      expect(v.unmodelled, ['Oxalic acid 0.05 M']);
      expect(v.observations.any((o) => o.kind == ObsKind.warning && o.text.contains('does not model Oxalic acid 0.05 M')), isTrue);
      expect(v.observations.where((o) => o.text.contains('no verified data')), isEmpty);
      // Undo keeps the flag with the copy.
      expect(v.copy().unmodelled, ['Oxalic acid 0.05 M']);
    });

    test('colours permanganate purple, pale pink when very dilute, iodine yellow-brown', () {
      final v = Vessel();
      addItem(v, item('kmno4'), 0);
      expect(readings(v).colourLabel, 'purple');
      final p = Vessel(capacityMl: 100000)..volumeMl = 20000;
      addItem(p, item('kmno4'), 0);
      expect(readings(p).colourLabel, 'pale pink');
      final i = Vessel();
      addItem(i, item('iodine'), 0);
      expect(readings(i).colourLabel, 'yellow-brown');
      final c = Vessel();
      addItem(c, item('cuso4'), 0);
      expect(readings(c).colourLabel, 'blue');
    });

    test('treats K+ as a spectator and still flags real gaps honestly', () {
      final v = Vessel();
      addItem(v, item('h2so4b'), 0);
      addItem(v, item('ki'), 1);
      expect(v.observations.any((o) => o.text.contains('K+ with')), isFalse);
      expect(v.observations.any((o) => o.text.contains('no verified data')), isFalse); // I- + H+: no reaction
      // Cu2+ + I- really reacts (CuI + I2) but is not coded yet, so the engine says so.
      addItem(v, item('cuso4'), 2);
      expect(v.observations.any((o) => o.text.contains('no verified data for Cu2+ with I-')), isTrue);
    });
  });

  // Same checks as tests/chemistry.test.ts ("Batch 2 and Batches 7–9 reactions").
  group('Batch 2 and Batches 7–9 reactions', () {
    String label(Vessel v) => readings(v).colourLabel;

    test('the app reaction data matches the web reactions.json exactly', () {
      final web = jsonDecode(File('../src/data/reactions.json').readAsStringSync()) as Map<String, dynamic>;
      final rx = (web['reactions'] as List).cast<Map<String, dynamic>>();
      expect(labReactions.map((r) => r.id).toList(), rx.map((r) => r['id']).toList());
      Map<String, double> m(Object? o) =>
          {for (final e in (o as Map<String, dynamic>).entries) e.key: (e.value as num).toDouble()};
      for (final w in rx) {
        final r = labReactions.firstWhere((x) => x.id == w['id']);
        expect(r.reactants, m(w['reactants']), reason: r.id);
        expect(r.products, m(w['products']), reason: r.id);
        expect(r.deltaHkJ, (w['deltaH_kJ'] as num).toDouble(), reason: r.id);
        expect(r.mode.name, w['mode'], reason: r.id);
        if (w.containsKey('rateK')) expect(r.rateK, (w['rateK'] as num).toDouble(), reason: r.id);
      }
      expect(labSpectators.toList()..sort(), (web['spectators'] as List).cast<String>().toList()..sort());
      expect(labNoReaction.map((p) => '${p.$1}|${p.$2}').toList(),
          (web['noReaction'] as List).map((p) => '${p[0]}|${p[1]}').toList());
      expect(labColours.map((c) => '${c.species}|${c.label}|${c.withSpecies}').toList(),
          (web['colours'] as List).map((c) => '${c['species']}|${c['label']}|${c['with']}').toList());
      expect(labPrecipitates.map((p) => p.species).toList(),
          (web['precipitates'] as List).map((p) => p['species']).toList());
    });

    test('acidified permanganate is decolourised by iron(II), then purple in excess', () {
      final v = Vessel();
      addItem(v, item('fas'), 0);
      addItem(v, item('kmno4'), 1);
      run(v, .5, 1);
      expect(v.amount('MnO4-'), lessThan(1e-9));
      expect(v.amount('Fe3+'), closeTo(0.001, 1e-6));
      expect(label(v), 'pale yellow');
      addItem(v, item('kmno4'), 2);
      run(v, .5, 2);
      expect(label(v), 'purple');
    });

    test('iodometry: iodine from KI, blue-black with starch, cleared by thiosulphate', () {
      final v = Vessel();
      addItem(v, item('h2so4b'), 0);
      addItem(v, item('ki'), 1);
      addItem(v, item('kmno4'), 2);
      run(v, .5, 2);
      expect(v.amount('I2(aq)'), closeTo(0.0005, 1e-6));
      expect(label(v), 'yellow-brown');
      addItem(v, item('starch'), 3);
      expect(label(v), 'blue-black');
      addItem(v, item('thio'), 4);
      run(v, .5, 4);
      expect(v.amount('I2(aq)'), lessThan(1e-9));
      expect(label(v), 'colourless');
    });

    test('permanganate and oxalic acid react only slowly when cold', () {
      final v = Vessel();
      addItem(v, item('h2so4b'), 0);
      addItem(v, item('oxa'), 0);
      addItem(v, item('kmno4'), 0);
      run(v, 1);
      final after1 = v.amount('MnO4-');
      expect(after1, greaterThan(0.00019));
      run(v, 60, 1);
      expect(v.amount('MnO4-'), lessThan(after1));
    });

    test('thiosulphate and acid give a pale yellow sulphur precipitate', () {
      final v = Vessel();
      addItem(v, item('thio'), 0);
      addItem(v, item('h2so4b'), 0);
      run(v, 60);
      final r = readings(v);
      expect(r.precipitate, greaterThan(1e-5));
      expect(r.colourLabel, contains('cloudy pale yellow precipitate'));
      expect(r.precipitateColor, 0xFFF2E6A0);
    });

    test('anhydrous calcium chloride warms the water; urea cools it', () {
      final hot = Vessel();
      addItem(hot, item('water'), 0);
      addItem(hot, item('cacl2'), 0);
      run(hot, .1);
      expect(hot.tempC, greaterThan(26.5));
      final cold = Vessel();
      addItem(cold, item('water'), 0);
      addItem(cold, item('urea'), 0);
      run(cold, .1);
      expect(cold.tempC, lessThan(24.8));
    });

    test("Brady's reagent gives an orange-yellow precipitate with propanone", () {
      final v = Vessel();
      addItem(v, item('acetone'), 0);
      addItem(v, item('brady'), 1);
      run(v, .5, 1);
      expect(readings(v).colourLabel, contains('orange-yellow precipitate'));
    });

    test('teacher-only warning; conc. nitric acid never makes hydrogen with magnesium', () {
      final v = Vessel();
      addItem(v, item('water'), 0);
      addItem(v, item('hno3c'), 1);
      addItem(v, item('mg'), 2);
      run(v, 5, 2);
      expect(v.observations.any((o) => o.kind == ObsKind.warning && o.text.contains('teacher-only')), isTrue);
      expect(v.lastGasAt['H2(g)'], isNull);
    });
  });
}
