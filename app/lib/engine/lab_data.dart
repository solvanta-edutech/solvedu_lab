/// EduLabs reaction data: reagents, reactions, indicator colour ranges.
///
/// The science lives here as data, not in code: the engine in
/// `chem_engine.dart` applies whatever is listed. Adding a reaction means
/// adding one entry (and a test). Every reaction keeps `verifiedBy` as
/// 'pending' until a chemistry teacher signs it off.
///
/// Mirrors `src/data/items.json` and `src/data/reactions.json` in the EduLabs
/// web bench so both clients give identical results.
library;

enum ItemKind { liquid, solid, indicator }

class LabItem {
  const LabItem({
    required this.id,
    required this.name,
    required this.formula,
    required this.label,
    required this.kind,
    required this.volumeMl,
    required this.adds,
    required this.color,
    this.indicator,
    this.hazard,
  });

  final String id;
  final String name;
  final String formula;
  final String label;
  final ItemKind kind;

  /// Volume added by one dispense (0 for solids).
  final double volumeMl;

  /// Moles of each species added by one dispense.
  final Map<String, double> adds;

  /// ARGB colour of the reagent in its bottle.
  final int color;
  final String? indicator;
  final String? hazard;
}

enum ReactionMode { instant, surface }

class LabReaction {
  const LabReaction({
    required this.id,
    required this.name,
    required this.equation,
    required this.reactants,
    required this.products,
    required this.mode,
    required this.deltaHkJ,
    required this.observations,
    this.rateK = 0.001,
    this.verifiedBy = 'pending',
  });

  final String id;
  final String name;
  final String equation;
  final Map<String, double> reactants;
  final Map<String, double> products;
  final ReactionMode mode;

  /// mol/s per (mol/L) of aqueous reactants, for surface reactions.
  final double rateK;

  /// kJ per mole of reaction extent (negative = exothermic).
  final double deltaHkJ;
  final List<String> observations;
  final String verifiedBy;
}

class IndicatorRange {
  const IndicatorRange(this.maxPH, this.color, this.alpha, this.label);
  final double maxPH;
  final int color;
  final double alpha;
  final String label;
}

const labItems = <LabItem>[
  LabItem(
    id: 'hcl',
    name: 'Hydrochloric acid',
    formula: 'HCl(aq)',
    label: 'HCl 1.0 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H+': 0.01, 'Cl-': 0.01},
    color: 0xFFE8F4FF,
    hazard: 'Corrosive. Wear goggles; never add water to concentrated acid.',
  ),
  LabItem(
    id: 'naoh',
    name: 'Sodium hydroxide',
    formula: 'NaOH(aq)',
    label: 'NaOH 1.0 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Na+': 0.01, 'OH-': 0.01},
    color: 0xFFEEF7EE,
    hazard: 'Corrosive to skin and eyes. Wear goggles.',
  ),
  LabItem(
    id: 'cuso4',
    name: 'Copper(II) sulfate',
    formula: 'CuSO4(aq)',
    label: 'CuSO4 0.5 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Cu2+': 0.005, 'SO4^2-': 0.005},
    color: 0xFF2F7FE0,
    hazard: 'Harmful if swallowed. Irritant.',
  ),
  LabItem(
    id: 'water',
    name: 'Distilled water',
    formula: 'H2O(l)',
    label: 'Water',
    kind: ItemKind.liquid,
    volumeMl: 20,
    adds: {},
    color: 0xFFDFF1FF,
  ),
  LabItem(
    id: 'mg',
    name: 'Magnesium ribbon',
    formula: 'Mg(s)',
    label: 'Mg ribbon',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'Mg(s)': 0.004},
    color: 0xFFB9BCC2,
    hazard: 'Flammable solid. Keep away from flames.',
  ),
  LabItem(
    id: 'caco3',
    name: 'Marble chips',
    formula: 'CaCO3(s)',
    label: 'Marble chips',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'CaCO3(s)': 0.005},
    color: 0xFFF2EFE8,
  ),
  LabItem(
    id: 'phth',
    name: 'Phenolphthalein indicator',
    formula: 'indicator',
    label: 'Phenolphthalein',
    kind: ItemKind.indicator,
    indicator: 'phenolphthalein',
    volumeMl: 0.5,
    adds: {},
    color: 0xFFFFFFFF,
    hazard: 'Contains ethanol. Flammable.',
  ),
  LabItem(
    id: 'univ',
    name: 'Universal indicator',
    formula: 'indicator',
    label: 'Universal ind.',
    kind: ItemKind.indicator,
    indicator: 'universal',
    volumeMl: 0.5,
    adds: {},
    color: 0xFF3C9A3C,
  ),
];

const labReactions = <LabReaction>[
  LabReaction(
    id: 'rxn-neutralisation',
    name: 'Neutralisation',
    equation: 'H+ + OH- -> H2O',
    reactants: {'H+': 1, 'OH-': 1},
    products: {},
    mode: ReactionMode.instant,
    deltaHkJ: -57.1,
    observations: [
      'The mixture warms up slightly (neutralisation is exothermic).'
    ],
  ),
  LabReaction(
    id: 'rxn-acid-metal-mg',
    name: 'Acid + metal',
    equation: 'Mg + 2HCl -> MgCl2 + H2',
    reactants: {'Mg(s)': 1, 'H+': 2},
    products: {'Mg2+': 1, 'H2(g)': 1},
    mode: ReactionMode.surface,
    rateK: 0.0002,
    deltaHkJ: -467,
    observations: [
      'Effervescence: bubbles of gas form on the magnesium.',
      'The magnesium ribbon gets smaller and dissolves.',
      'The beaker feels warm.',
    ],
  ),
  LabReaction(
    id: 'rxn-acid-carbonate',
    name: 'Acid + carbonate',
    equation: 'CaCO3 + 2HCl -> CaCl2 + H2O + CO2',
    reactants: {'CaCO3(s)': 1, 'H+': 2},
    products: {'Ca2+': 1, 'CO2(g)': 1},
    mode: ReactionMode.surface,
    rateK: 0.0001,
    deltaHkJ: -15,
    observations: [
      'Effervescence: steady bubbling on the marble chips.',
      'The marble chips slowly get smaller.',
    ],
  ),
  LabReaction(
    id: 'rxn-precip-cu-oh',
    name: 'Precipitation',
    equation: 'Cu2+ + 2OH- -> Cu(OH)2',
    reactants: {'Cu2+': 1, 'OH-': 2},
    products: {'Cu(OH)2(s)': 1},
    mode: ReactionMode.instant,
    deltaHkJ: 0,
    observations: ['A pale blue gelatinous precipitate forms.'],
  ),
  LabReaction(
    id: 'rxn-displacement-mg-cu',
    name: 'Displacement',
    equation: 'Mg + CuSO4 -> MgSO4 + Cu',
    reactants: {'Mg(s)': 1, 'Cu2+': 1},
    products: {'Mg2+': 1, 'Cu(s)': 1},
    mode: ReactionMode.surface,
    rateK: 0.0004,
    deltaHkJ: -532,
    observations: [
      'A reddish-brown coating of copper forms on the magnesium.',
      'The blue colour of the solution fades.',
    ],
  ),
];

/// Ions that take no part in any listed reaction.
const labSpectators = <String>{
  'Na+', 'Cl-', 'SO4^2-', 'Ca2+', 'Mg2+', 'Cu(OH)2(s)', 'Cu(s)',
};

/// Pairs known not to react at school level (so no "no data" warning).
const labNoReaction = <(String, String)>[
  ('CaCO3(s)', 'OH-'),
  ('Mg(s)', 'OH-'),
  ('CaCO3(s)', 'Cu2+'),
  ('Mg(s)', 'CaCO3(s)'),
  ('H+', 'Cu2+'),
];

const labIndicators = <String, List<IndicatorRange>>{
  'phenolphthalein': [
    IndicatorRange(8.2, 0xFFFFFFFF, 0, 'colourless'),
    IndicatorRange(99, 0xFFE0389B, 0.75, 'pink'),
  ],
  'universal': [
    IndicatorRange(3, 0xFFD7261E, 0.7, 'red'),
    IndicatorRange(5, 0xFFF08A1C, 0.7, 'orange'),
    IndicatorRange(6.5, 0xFFE8D21F, 0.7, 'yellow'),
    IndicatorRange(7.5, 0xFF3C9A3C, 0.7, 'green'),
    IndicatorRange(10, 0xFF2A5FC4, 0.7, 'blue'),
    IndicatorRange(99, 0xFF5B2A92, 0.75, 'purple'),
  ],
};

LabItem? labItemById(String id) {
  for (final i in labItems) {
    if (i.id == id) return i;
  }
  return null;
}
