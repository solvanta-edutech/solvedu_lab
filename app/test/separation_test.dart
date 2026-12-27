import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';
import 'package:edulabs_app/engine/meters.dart';
import 'package:edulabs_app/engine/separation.dart';

// Mirrors tests/separation.test.ts on the web bench.
void main() {
  LabItem item(String id) => labItemById(id)!;

  Vessel blueMixture() {
    final v = Vessel();
    addVolume(v, item('cuso4'), 20, 0);
    addVolume(v, item('naoh'), 20, 0);
    for (var i = 0; i < 20; i++) {
      step(v, 0.1, i * 0.1);
    }
    return v;
  }

  test('sourced data', () {
    expect(sepLiquids['C6H14(l)']!.density, 0.659);
    expect(sepLiquids['CH3COOC2H5(l)']!.waterSolubility, 8.7);
    expect(sepLiquids['CH3COCH3(l)']!.miscible, isTrue);
  });

  test('pour into a test tube; pieces of Mg stay behind', () {
    final v = Vessel();
    addVolume(v, item('hcl'), 50, 0);
    addItem(v, item('mg'), 0);
    final tube = Vessel(capacityMl: testTubeMl);
    expect(transfer(v, tube, 5, 0), 5);
    expect(tube.amount('Mg(s)'), 0);
    expect(transfer(v, tube, 50, 0), 15);
  });

  test('filtration keeps Cu(OH)2 on the paper', () {
    final v = blueMixture();
    final flask = Vessel();
    final res = filter(v, flask, 0);
    expect(res['Cu(OH)2(s)']!, greaterThan(0));
    expect(flask.amount('Cu(OH)2(s)'), 0);
    // The paper keeps some, and a film stays on the glass.
    expect((flask.volumeMl - (40 - filterPaperRetainsMl - dropMl)).abs(), lessThan(1e-6));
  });

  test('decant after centrifuging leaves the pellet', () {
    final v = blueMixture();
    centrifuge(v, 0);
    final out = Vessel();
    decant(v, out, 0);
    expect(out.amount('Cu(OH)2(s)'), 0);
    final w = blueMixture();
    final out2 = Vessel();
    decant(w, out2, 0);
    expect(out2.amount('Cu(OH)2(s)'), greaterThan(0)); // suspended: it poured over
  });

  test('separating funnel: hexane on water', () {
    final v = Vessel();
    addVolume(v, item('cuso4'), 30, 0);
    addVolume(v, item('hexane'), 20, 0);
    final ls = layers(v);
    expect(ls.length, 2);
    expect(ls.first.aqueous, isTrue);
    final out = Vessel();
    drainLowerLayer(v, out, 0);
    expect(out.amount('Cu2+'), greaterThan(0));
    expect((v.volumeMl - 20).abs(), lessThan(0.5));
  });

  test('acetone mixes: one layer; distils off first', () {
    final v = Vessel();
    addVolume(v, item('water'), 40, 0);
    addVolume(v, item('acetone'), 10, 0);
    expect(layers(v).length, 1);
    final out = Vessel();
    distil(v, out, 60, 0);
    expect((out.volumeMl - 10).abs(), lessThan(0.5));
    expect((waterVolume(v) - 40).abs(), lessThan(0.5));
  });

  test('distilling salt water gives pure water', () {
    final v = Vessel();
    addVolume(v, item('hcl'), 25, 0);
    addVolume(v, item('naoh'), 25, 0);
    for (var i = 0; i < 20; i++) {
      step(v, 0.1, i * 0.1);
    }
    final out = Vessel();
    final r = distil(v, out, 100, 0);
    expect(r.fractions, ['water (bp 100 °C)']);
    expect(conductivity(out).uScm!, lessThan(0.1));
    expect(v.amount('Na+'), greaterThan(0));
  });
}
