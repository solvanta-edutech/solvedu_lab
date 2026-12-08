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
    this.chemId,
    this.stock = false,
    this.modelled = true,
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

  /// Hazard line from the GHS label (signal word + hazard statements).
  final String? hazard;

  /// EduLabs inventory record (CHEM-NNNN) in assets/chemicals, if any.
  final String? chemId;

  /// Kept in the stockroom and fetched to the bench when picked.
  final bool stock;

  /// False when the engine has no verified model of this substance yet: its
  /// label and handling work, but the pH reading is withheld.
  final bool modelled;
}

/// Colour a dissolved species gives the liquid, scaled by concentration.
/// Mirrors `colours` in the web bench's reactions.json.
class SpeciesColour {
  const SpeciesColour(this.species, this.color, this.label, this.minM, this.fullM,
      {this.diluteBelowM, this.diluteLabel});
  final String species;
  final int color;
  final String label;

  /// Below this concentration (mol/L) the colour is not noticeable.
  final double minM;

  /// At or above this concentration the colour is at full strength.
  final double fullM;
  final double? diluteBelowM;
  final String? diluteLabel;
}

/// Coloured species, applied in order (later entries tint over earlier ones).
const labColours = <SpeciesColour>[
  SpeciesColour('Cu2+', 0xFF1F6FD6, 'blue', 0.002, 0.25),
  SpeciesColour('Fe2+', 0xFFC5E1A5, 'pale green', 0.01, 0.5),
  SpeciesColour('MnO4-', 0xFF6A1B9A, 'purple', 0.000002, 0.002,
      diluteBelowM: 0.00002, diluteLabel: 'pale pink'),
  SpeciesColour('I2(aq)', 0xFF8A4B12, 'yellow-brown', 0.0001, 0.02,
      diluteBelowM: 0.001, diluteLabel: 'pale yellow'),
];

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

/// Bench reagents, in shelf order. The first seven link to the EduLabs
/// chemical inventory (Batch 1); hazard lines match their GHS labels.
const labItems = <LabItem>[
  LabItem(
    id: 'hcl01',
    chemId: 'CHEM-0001',
    name: 'Hydrochloric acid 0.1 M',
    formula: 'HCl(aq)',
    label: 'HCl 0.1 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H+': 0.001, 'Cl-': 0.001},
    color: 0xFFE8F2FB,
    hazard: 'Warning: May be corrosive to metals.',
  ),
  LabItem(
    id: 'h2so4',
    chemId: 'CHEM-0002',
    name: 'Sulphuric acid 0.05 M',
    formula: 'H2SO4(aq)',
    label: 'H2SO4 0.05 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H+': 0.001, 'SO4^2-': 0.0005},
    color: 0xFFEEF3F7,
    hazard: 'Warning: May be corrosive to metals.',
  ),
  LabItem(
    id: 'naoh01',
    chemId: 'CHEM-0003',
    name: 'Sodium hydroxide 0.1 M',
    formula: 'NaOH(aq)',
    label: 'NaOH 0.1 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Na+': 0.001, 'OH-': 0.001},
    color: 0xFFF4F8FB,
    hazard: 'Warning: May be corrosive to metals.',
  ),
  LabItem(
    id: 'mo',
    chemId: 'CHEM-0005',
    name: 'Methyl orange indicator (0.1%)',
    formula: 'indicator',
    label: 'Methyl orange',
    kind: ItemKind.indicator,
    indicator: 'methyl-orange',
    volumeMl: 0.15,
    adds: {},
    color: 0xFFF08A1C,
  ),
  LabItem(
    id: 'phth',
    chemId: 'CHEM-0006',
    name: 'Phenolphthalein indicator (1% in ethanol)',
    formula: 'indicator',
    label: 'Phenolphthalein',
    kind: ItemKind.indicator,
    indicator: 'phenolphthalein',
    volumeMl: 0.15,
    adds: {},
    color: 0xFFFDF6E8,
    hazard: 'Danger: Highly flammable liquid and vapour. Causes serious eye irritation. Suspected of causing genetic defects. May cause cancer.',
  ),
  LabItem(
    id: 'hcl',
    chemId: 'CHEM-0008',
    name: 'Hydrochloric acid (bench, 1.0 M)',
    formula: 'HCl(aq)',
    label: 'HCl 1.0 M bench',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H+': 0.01, 'Cl-': 0.01},
    color: 0xFFE8F4FF,
    hazard: 'Warning: May be corrosive to metals.',
  ),
  LabItem(
    id: 'naoh',
    chemId: 'CHEM-0009',
    name: 'Sodium hydroxide (bench, 1.0 M)',
    formula: 'NaOH(aq)',
    label: 'NaOH 1.0 M bench',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Na+': 0.01, 'OH-': 0.01},
    color: 0xFFEEF7EE,
    hazard: 'Danger: May be corrosive to metals. Causes severe skin burns and eye damage.',
  ),
  LabItem(
    id: 'cuso4',
    chemId: 'CHEM-0010',
    name: 'Copper(II) sulphate 0.5 M',
    formula: 'CuSO4(aq)',
    label: 'CuSO4 0.5 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Cu2+': 0.005, 'SO4^2-': 0.005},
    color: 0xFF2F7FE0,
    hazard: 'Warning: Very toxic to aquatic life with long lasting effects.',
  ),
  LabItem(
    id: 'univ',
    chemId: 'CHEM-0013',
    name: 'Universal indicator (pH 4–10)',
    formula: 'indicator',
    label: 'Universal ind.',
    kind: ItemKind.indicator,
    indicator: 'universal',
    volumeMl: 0.15,
    adds: {},
    color: 0xFF3C9A3C,
    hazard: 'Danger: Highly flammable liquid and vapour. Causes serious eye irritation.',
  ),
  LabItem(
    id: 'water',
    chemId: 'CHEM-0007',
    name: 'Distilled water',
    formula: 'H2O(l)',
    label: 'Water',
    kind: ItemKind.liquid,
    volumeMl: 20,
    adds: {},
    color: 0xFFDFF1FF,
  ),
  LabItem(
    id: 'na2co3',
    chemId: 'CHEM-0004',
    name: 'Sodium carbonate, anhydrous',
    formula: 'Na2CO3(s)',
    label: 'Na2CO3',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'Na2CO3(s)': 0.0025},
    color: 0xFFFBFBF8,
    hazard: 'Warning: Causes serious eye irritation.',
  ),
  LabItem(
    id: 'mg',
    chemId: 'CHEM-0011',
    name: 'Magnesium ribbon',
    formula: 'Mg(s)',
    label: 'Mg ribbon',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'Mg(s)': 0.004},
    color: 0xFFB9BCC2,
    hazard: 'Danger: Flammable solid. In contact with water releases flammable gases.',
  ),
  LabItem(
    id: 'caco3',
    chemId: 'CHEM-0012',
    name: 'Marble chips',
    formula: 'CaCO3(s)',
    label: 'Marble chips',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'CaCO3(s)': 0.005},
    color: 0xFFF2EFE8,
  ),
  // Stockroom: Batch 2 redox titration set (fetched to the bench when picked).
  LabItem(
    id: 'h2so4b',
    chemId: 'CHEM-0014',
    name: 'Sulphuric acid 1.0 M (bench)',
    formula: 'H2SO4(aq)',
    label: 'H2SO4 1.0 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H+': 0.02, 'SO4^2-': 0.01},
    color: 0xFFEEF3F7,
    hazard: 'Warning: May be corrosive to metals. Causes skin irritation. Causes serious eye irritation.',
    stock: true,
  ),
  LabItem(
    id: 'oxs',
    chemId: 'CHEM-0015',
    name: 'Oxalic acid dihydrate (solid)',
    formula: 'H2C2O4·2H2O(s)',
    label: 'Oxalic acid (s)',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'H2C2O4·2H2O(s)': 0.0025},
    color: 0xFFF7F7F2,
    hazard: 'Danger: Harmful if swallowed or in contact with skin. Causes serious eye damage.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'oxa',
    chemId: 'CHEM-0016',
    name: 'Oxalic acid 0.05 M',
    formula: 'H2C2O4(aq)',
    label: 'Oxalic acid 0.05 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'H2C2O4(aq)': 0.0005},
    color: 0xFFF2F6F8,
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'fass',
    chemId: 'CHEM-0017',
    name: 'Ammonium iron(II) sulphate (solid)',
    formula: '(NH4)2Fe(SO4)2·6H2O(s)',
    label: 'Mohr\'s salt (s)',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'(NH4)2Fe(SO4)2·6H2O(s)': 0.0025},
    color: 0xFFC5E1A5,
    hazard: 'Warning: Causes skin irritation. Causes serious eye irritation. May cause respiratory irritation.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'fas',
    chemId: 'CHEM-0018',
    name: 'Ammonium iron(II) sulphate 0.1 M',
    formula: '(NH4)2Fe(SO4)2(aq)',
    label: 'Mohr\'s salt 0.1 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Fe2+': 0.001, 'NH4+': 0.002, 'SO4^2-': 0.002},
    color: 0xFFE3F0D0,
    hazard: 'Warning: May be corrosive to metals. Causes skin irritation. Causes serious eye irritation.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'kmno4s',
    chemId: 'CHEM-0019',
    name: 'Potassium permanganate (solid)',
    formula: 'KMnO4(s)',
    label: 'KMnO4 (s)',
    kind: ItemKind.solid,
    volumeMl: 0,
    adds: {'KMnO4(s)': 0.0005},
    color: 0xFF3B0D4A,
    hazard: 'Danger: May intensify fire; oxidiser. Harmful if swallowed. Causes severe skin burns and eye damage. Suspected of damaging the unborn child. Very toxic to aquatic life with long lasting effects.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'kmno4',
    chemId: 'CHEM-0020',
    name: 'Potassium permanganate 0.02 M',
    formula: 'KMnO4(aq)',
    label: 'KMnO4 0.02 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'K+': 0.0002, 'MnO4-': 0.0002},
    color: 0xFF5A0A6E,
    hazard: 'Toxic to aquatic life with long lasting effects.',
    stock: true,
  ),
  LabItem(
    id: 'ki',
    chemId: 'CHEM-0021',
    name: 'Potassium iodide 0.5 M',
    formula: 'KI(aq)',
    label: 'KI 0.5 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'K+': 0.005, 'I-': 0.005},
    color: 0xFFFBF7E6,
    hazard: 'Warning: May cause damage to organs through prolonged or repeated exposure.',
    stock: true,
  ),
  LabItem(
    id: 'thio',
    chemId: 'CHEM-0022',
    name: 'Sodium thiosulphate 0.1 M',
    formula: 'Na2S2O3(aq)',
    label: 'Thiosulphate 0.1 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'Na+': 0.002, 'S2O3^2-': 0.001},
    color: 0xFFF2F6F8,
    stock: true,
  ),
  LabItem(
    id: 'starch',
    chemId: 'CHEM-0023',
    name: 'Starch indicator 1 %',
    formula: 'starch(aq)',
    label: 'Starch 1 %',
    kind: ItemKind.liquid,
    volumeMl: 1,
    adds: {'starch(aq)': 1e-05},
    color: 0xFFF3F1EA,
    stock: true,
  ),
  LabItem(
    id: 'iodine',
    chemId: 'CHEM-0024',
    name: 'Iodine solution 0.05 M',
    formula: 'I2 in KI(aq)',
    label: 'Iodine 0.05 M',
    kind: ItemKind.liquid,
    volumeMl: 10,
    adds: {'I2(aq)': 0.0005},
    color: 0xFF7A3B0C,
    hazard: 'Warning: May cause damage to organs through prolonged or repeated exposure.',
    stock: true,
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
    id: 'rxn-dissolve-na2co3',
    name: 'Dissolving',
    equation: 'Na2CO3(s) -> 2Na+ + CO3^2-',
    reactants: {'Na2CO3(s)': 1},
    products: {'Na+': 2, 'CO3^2-': 1},
    mode: ReactionMode.instant,
    deltaHkJ: 0,
    observations: ['The white powder dissolves to give a colourless solution.'],
    verifiedBy: 'pending (enthalpy of solution not modelled)',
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
  'Na+', 'K+', 'Cl-', 'SO4^2-', 'Ca2+', 'Mg2+', 'Cu(OH)2(s)', 'Cu(s)',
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
  'methyl-orange': [
    IndicatorRange(3.1, 0xFFD7261E, 0.7, 'red'),
    IndicatorRange(4.4, 0xFFF0731C, 0.72, 'orange'),
    IndicatorRange(99, 0xFFF2C21B, 0.65, 'yellow'),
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

/// Dissolved carbonate equilibrium (textbook carbonic acid constants at
/// 25 °C; CO2 solubility about 0.033 mol/L at 1 atm). Same values as the web
/// bench's reactions.json.
class CarbonateData {
  const CarbonateData();
  final double pKa1 = 6.35;
  final double pKa2 = 10.33;
  final double co2SaturationM = 0.033;
  final List<String> species = const ['CO3^2-', 'HCO3-', 'H2CO3'];
}

const labCarbonate = CarbonateData();

LabItem? labItemById(String id) {
  for (final i in labItems) {
    if (i.id == id) return i;
  }
  return null;
}
