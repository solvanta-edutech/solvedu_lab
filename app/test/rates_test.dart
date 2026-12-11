// Stage 2 (Dart mirror): condition-dependent rates — the exact counterpart of
// tests/rates.test.ts, against the same data (lab_data.dart mirrors items.json).
//
//   rate = base_rate × concentration × temperature × surface area × stirring
//
// Concentration and temperature were already in the engine; particle form and
// stirring are new, and both default to "change nothing".

import 'package:flutter_test/flutter_test.dart';

import 'package:edulabs_app/engine/chem_engine.dart';
import 'package:edulabs_app/engine/lab_data.dart';

LabItem item(String id) => labItemById(id)!;
LabReaction mgReaction() => labReactions.firstWhere((r) => r.id == 'rxn-acid-metal-mg');

/// Mg + HCl vessel, optionally with the Mg recorded in a particle form.
Vessel mgVessel({String? form, double mgMoles = 0.02}) {
  final v = Vessel();
  v.volumeMl = 100;
  v.species['Mg(s)'] = mgMoles;
  v.species['H+'] = 0.5; // large excess so the Mg limits
  if (form != null) v.forms['Mg(s)'] = {form: mgMoles};
  return v;
}

LabItem solidMg(String form) => LabItem(
      id: 'mg-$form',
      name: 'Magnesium $form',
      formula: 'Mg(s)',
      label: 'Mg',
      kind: ItemKind.solid,
      volumeMl: 0,
      adds: {'Mg(s)': 0.004},
      color: 0xFFB9BCC2,
      form: form,
    );

void main() {
  group('stage 2: surface area (particle form)', () {
    test('orders the forms powder > granules > ribbon = chips, no form counts as 1', () {
      final ribbon = rateConstant(mgVessel(form: 'ribbon'), mgReaction());
      expect(rateConstant(mgVessel(form: 'powder'), mgReaction()) / ribbon, 4.0);
      expect(rateConstant(mgVessel(form: 'granules'), mgReaction()) / ribbon, 2.0);
      expect(rateConstant(mgVessel(form: 'chips'), mgReaction()), ribbon);
      // No recorded form (a solid formed in the vessel, e.g. a precipitate) counts as one lump.
      expect(formFactor(mgVessel(), mgReaction()), 1.0);
      expect(rateConstant(mgVessel(), mgReaction()), ribbon);
    });

    test('weights two forms of one solid by their amounts', () {
      final mixed = mgVessel();
      mixed.forms['Mg(s)'] = {'powder': 0.01, 'ribbon': 0.01};
      // (4 × 0.01 + 1 × 0.01) / 0.02 = 2.5
      expect(formFactor(mixed, mgReaction()), closeTo(2.5, 1e-12));
      final mostlyPowder = mgVessel();
      mostlyPowder.forms['Mg(s)'] = {'powder': 0.019, 'ribbon': 0.001};
      expect(formFactor(mostlyPowder, mgReaction()),
          closeTo((4 * 0.019 + 0.001) / 0.02, 1e-12));
    });

    test('records the form of a solid reagent when it is added', () {
      final v = Vessel();
      addItem(v, item('mg'), 0);
      addItem(v, item('caco3'), 0);
      addItem(v, item('na2co3'), 0);
      expect(v.forms, {
        'Mg(s)': {'ribbon': 0.004},
        'CaCO3(s)': {'chips': 0.005},
        'Na2CO3(s)': {'powder': 0.0025},
      });
      // The same bottle data with a powder form gives four times the surface area.
      final powder = Vessel();
      addItem(powder, solidMg('powder'), 0);
      expect(formFactor(powder, mgReaction()), 4.0);
    });

    test('forgets the form once the solid is used up, so a re-add starts fresh', () {
      final v = mgVessel(form: 'powder', mgMoles: 0.001);
      final t = fastForward(v, 1, 0); // 4e-4 mol/tick: the Mg is gone in three ticks
      expect(v.species['Mg(s)'], closeTo(0, 1e-12));
      expect(v.forms.containsKey('Mg(s)'), isFalse);
      expect(v.progress['rxn-acid-metal-mg'], closeTo(0.001, 1e-12));
      addItem(v, solidMg('ribbon'), t);
      expect(v.forms['Mg(s)'], {'ribbon': 0.004});
    });

    test('a powder reacts faster than the same mass as ribbon, tick by tick', () {
      final powder = mgVessel(form: 'powder');
      final ribbon = mgVessel(form: 'ribbon');
      final chips = mgVessel(form: 'chips');
      for (final v in [powder, ribbon, chips]) {
        fastForward(v, 2.5, 0); // 50 ticks
      }
      double p(Vessel v) => v.progress['rxn-acid-metal-mg'] ?? 0;
      expect(p(ribbon), greaterThan(0));
      expect(p(powder), greaterThan(p(ribbon)));
      // ~4× per tick, a little less over 50 ticks because the powder eats more H+.
      expect(p(powder) / p(ribbon), inInclusiveRange(3.7, 4.0));
      expect(p(chips), p(ribbon)); // same factor, same inputs: bit-identical
      for (final v in [powder, ribbon, chips]) {
        expect(v.species['Mg(s)'], greaterThanOrEqualTo(0));
        expect(v.species['H+'], greaterThanOrEqualTo(0));
      }
    });
  });

  group('stage 2: stirring', () {
    test('doubles the rate while the stirrer runs, and changes nothing when off', () {
      final off = mgVessel(form: 'ribbon');
      final on = mgVessel(form: 'ribbon')..stirred = true;
      expect(rateConstant(on, mgReaction()), 2 * rateConstant(off, mgReaction()));
      expect(rateConstant(mgVessel(), mgReaction()), rateConstant(mgVessel(), mgReaction()));
      // Stirring composes with the form factor: powder + stirrer = 8× ribbon at rest.
      final powderStirred = mgVessel(form: 'powder')..stirred = true;
      expect(rateConstant(powderStirred, mgReaction()) / rateConstant(off, mgReaction()), 8.0);
    });

    test('doubles the progress of a running reaction', () {
      final off = mgVessel(form: 'ribbon');
      final on = mgVessel(form: 'ribbon')..stirred = true;
      fastForward(off, 2.5, 0);
      fastForward(on, 2.5, 0);
      final ratio = (on.progress['rxn-acid-metal-mg'] ?? 0) /
          (off.progress['rxn-acid-metal-mg'] ?? 0);
      expect(ratio, inInclusiveRange(1.95, 2.05));
    });
  });

  group('stage 2: temperature (already in the engine, asserted here for the rate law)', () {
    test('is about 2× per 10 °C near 25 °C for a typical activation energy', () {
      final up = arrhenius(45, 35);
      expect(up, inInclusiveRange(1.7, 2.1)); // Ea = 45 kJ/mol ≈1.8× per 10 °C
      expect(arrhenius(45, 25), 1.0); // the reference point
      expect(arrhenius(null, 65), 1.0); // no Ea given: temperature-independent
    });
  });
}
