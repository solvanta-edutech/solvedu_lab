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
      expect(readings(v).colourLabel, 'pink');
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

    test('every Batch 1 item links to a record and its hazard line matches the label', () {
      final linked = labItems.where((i) => i.chemId != null).toList();
      expect(linked.length, 13);
      expect(linked.length, labItems.length); // every bench reagent is an inventory record
      for (final i in linked) {
        final r = inv.forItem(i);
        expect(r, isNotNull, reason: i.id);
        expect(i.hazard, r!.hazardLine, reason: i.id);
      }
    });

    test('flame rule covers flammable liquids, not magnesium ribbon (P210)', () {
      expect(labItems.where(inv.isFlammable).map((i) => i.id).toList()..sort(), ['phth', 'univ']);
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
}
