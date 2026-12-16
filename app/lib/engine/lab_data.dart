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
    this.form,
    this.hazard,
    this.chemId,
    this.stock = false,
    this.modelled = true,
    this.caution,
  });

  final String id;
  final String name;
  final String formula;
  final String label;
  final ItemKind kind;

  /// Particle form of a solid reagent (powder > granules > ribbon/chips): a finer
  /// form gives a surface reaction more area to run on. Liquids have none.
  final String? form;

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

  /// Safety note shown as a warning each time it is added (e.g. teacher-only
  /// concentrated acids).
  final String? caution;
}

/// Colour a dissolved species gives the liquid, scaled by concentration.
/// Mirrors `colours` in the web bench's reactions.json.
class SpeciesColour {
  const SpeciesColour(this.species, this.color, this.label, this.minM, this.fullM,
      {this.diluteBelowM, this.diluteLabel, this.withSpecies});
  final String species;
  final int color;
  final String label;

  /// Below this concentration (mol/L) the colour is not noticeable.
  final double minM;

  /// At or above this concentration the colour is at full strength.
  final double fullM;
  final double? diluteBelowM;
  final String? diluteLabel;

  /// Only applies when this species is also present (iodine + starch).
  final String? withSpecies;
}

/// A solid formed in the liquid: its colour tints the mixture.
class PrecipitateColour {
  const PrecipitateColour(this.species, this.color, this.label);
  final String species;
  final int color;
  final String label;
}

/// Coloured species, applied in order (later entries tint over earlier ones).
const labColours = <SpeciesColour>[
  // BEGIN GENERATED colours (chemicals/tools/gen_dart_data.py)
  SpeciesColour('Cu2+', 0xFF1F6FD6, 'blue', 0.002, 0.25),
  SpeciesColour('Fe2+', 0xFFC5E1A5, 'pale green', 0.01, 0.5),
  SpeciesColour('Fe3+', 0xFFD9B44A, 'pale yellow', 0.002, 0.2),
  SpeciesColour('MnO4-', 0xFF6A1B9A, 'purple', 2e-06, 0.002, diluteBelowM: 2e-05, diluteLabel: 'pale pink'),
  SpeciesColour('I2(aq)', 0xFF8A4B12, 'yellow-brown', 0.0001, 0.02, diluteBelowM: 0.001, diluteLabel: 'pale yellow'),
  SpeciesColour('I2(aq)', 0xFF141432, 'blue-black', 1e-06, 0.0001, withSpecies: 'starch(aq)'),
  // END GENERATED colours
];

/// Precipitates the engine can form, with their colours (reactions.json).
const labPrecipitates = <PrecipitateColour>[
  // BEGIN GENERATED precipitates (chemicals/tools/gen_dart_data.py)
  PrecipitateColour('Cu(OH)2(s)', 0xFF8EC5F0, 'pale blue'),
  PrecipitateColour('S(s)', 0xFFF2E6A0, 'pale yellow'),
  PrecipitateColour('DNP-hydrazone(s)', 0xFFF0A030, 'orange-yellow'),
  PrecipitateColour('MnO2(s)', 0xFF2B2623, 'black'),
  // END GENERATED precipitates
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
    this.eaKJ,
    this.autocatSpecies,
    this.autocatHalfConc = 0,
    this.verifiedBy = 'pending',
  });

  final String id;
  final String name;
  final String equation;
  final Map<String, double> reactants;
  final Map<String, double> products;
  final ReactionMode mode;

  /// mol/s per (mol/L) of aqueous reactants, for surface reactions, at 25 °C.
  final double rateK;

  /// Activation energy (kJ/mol): surface rates follow the Arrhenius equation from 25 °C.
  final double? eaKJ;

  /// Autocatalysis: rate × (1 + [autocatSpecies]/autocatHalfConc).
  final String? autocatSpecies;
  final double autocatHalfConc;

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
    form: 'powder',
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
    form: 'ribbon',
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
    form: 'chips',
    volumeMl: 0,
    adds: {'CaCO3(s)': 0.005},
    color: 0xFFF2EFE8,
  ),
  // Stockroom bottles: fetched to the bench when picked.
  // BEGIN GENERATED stock-items (chemicals/tools/gen_dart_data.py)
  LabItem(
    id: 'h2so4b',
    chemId: 'CHEM-0014',
    name: 'Sulphuric acid 1.0 M (bench)',
    formula: 'H2SO4(aq)',
    label: 'H2SO4 1.0 M',
    kind: ItemKind.liquid,
    volumeMl: 10.0,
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
    volumeMl: 0.0,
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
    volumeMl: 10.0,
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
    volumeMl: 0.0,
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
    volumeMl: 10.0,
    adds: {'Fe2+': 0.001, 'NH4+': 0.002, 'SO4^2-': 0.012, 'H+': 0.02},
    color: 0xFFE3F0D0,
    hazard: 'Warning: May be corrosive to metals. Causes skin irritation. Causes serious eye irritation.',
    stock: true,
  ),
  LabItem(
    id: 'kmno4s',
    chemId: 'CHEM-0019',
    name: 'Potassium permanganate (solid)',
    formula: 'KMnO4(s)',
    label: 'KMnO4 (s)',
    kind: ItemKind.solid,
    volumeMl: 0.0,
    adds: {'KMnO4(s)': 0.0005},
    color: 0xFF3B0D4A,
    hazard: 'Danger: May intensify fire; oxidiser. Harmful if swallowed. Causes severe skin burns and eye damage. Suspected of damaging the unborn child. Very toxic to aquatic life with long lasting effects.',
    stock: true,
  ),
  LabItem(
    id: 'kmno4',
    chemId: 'CHEM-0020',
    name: 'Potassium permanganate 0.02 M',
    formula: 'KMnO4(aq)',
    label: 'KMnO4 0.02 M',
    kind: ItemKind.liquid,
    volumeMl: 10.0,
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
    volumeMl: 10.0,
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
    volumeMl: 10.0,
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
    volumeMl: 1.0,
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
    volumeMl: 10.0,
    adds: {'I2(aq)': 0.0005},
    color: 0xFF7A3B0C,
    hazard: 'Warning: May cause damage to organs through prolonged or repeated exposure.',
    stock: true,
  ),
  LabItem(
    id: 'acetone',
    chemId: 'CHEM-0025',
    name: 'Propanone (acetone)',
    formula: 'CH3COCH3(l)',
    label: 'Acetone',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'CH3COCH3(l)': 0.068},
    color: 0xFFF4F7FA,
    hazard: 'Danger: Highly flammable liquid and vapour. Causes serious eye irritation. May cause drowsiness or dizziness. Repeated exposure may cause skin dryness or cracking.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'kerosene',
    chemId: 'CHEM-0026',
    name: 'Kerosene',
    formula: 'kerosene(l)',
    label: 'Kerosene',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'kerosene(l)': 0.024},
    color: 0xFFF5E9C8,
    hazard: 'Danger: Flammable liquid and vapour. May be fatal if swallowed and enters airways. Causes skin irritation. May cause drowsiness or dizziness. Toxic to aquatic life with long lasting effects.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'etac',
    chemId: 'CHEM-0027',
    name: 'Ethyl ethanoate',
    formula: 'CH3COOC2H5(l)',
    label: 'Ethyl ethanoate',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'CH3COOC2H5(l)': 0.051},
    color: 0xFFF4F7FA,
    hazard: 'Danger: Highly flammable liquid and vapour. Causes serious eye irritation. May cause drowsiness or dizziness. Repeated exposure may cause skin dryness or cracking.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'hexane',
    chemId: 'CHEM-0028',
    name: 'Hexane',
    formula: 'C6H14(l)',
    label: 'Hexane',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'C6H14(l)': 0.038},
    color: 0xFFF4F7FA,
    hazard: 'Danger: Highly flammable liquid and vapour. May be fatal if swallowed and enters airways. Causes skin irritation. May cause drowsiness or dizziness. Suspected of damaging fertility. May cause damage to organs through prolonged or repeated exposure. Toxic to aquatic life with long lasting effects.',
    stock: true,
    modelled: false,
    caution: 'Hexane is teacher-only: highly flammable and harmful with repeated exposure. Fume cupboard, no flames.',
  ),
  LabItem(
    id: 'cacl2',
    chemId: 'CHEM-0029',
    name: 'Calcium chloride, anhydrous',
    formula: 'CaCl2(s)',
    label: 'CaCl2 (anhydr.)',
    kind: ItemKind.solid,
    volumeMl: 0.0,
    adds: {'CaCl2(s)': 0.0025},
    color: 0xFFF4F4F0,
    hazard: 'Warning: Harmful if swallowed. Causes serious eye irritation.',
    stock: true,
  ),
  LabItem(
    id: 'hclc',
    chemId: 'CHEM-0030',
    name: 'Hydrochloric acid, concentrated (37 %)',
    formula: 'HCl(aq) conc.',
    label: 'HCl conc.',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'H+': 0.06, 'Cl-': 0.06},
    color: 0xFFF6F8E8,
    hazard: 'Danger: May be corrosive to metals. Causes severe skin burns and eye damage. May cause respiratory irritation.',
    stock: true,
    caution: 'Concentrated hydrochloric acid is teacher-only: corrosive, gives off choking fumes. Always add acid to water, in a fume cupboard.',
  ),
  LabItem(
    id: 'hno3c',
    chemId: 'CHEM-0031',
    name: 'Nitric acid, concentrated (65 %)',
    formula: 'HNO3(aq) conc.',
    label: 'HNO3 conc.',
    kind: ItemKind.liquid,
    volumeMl: 5.0,
    adds: {'HNO3(conc)': 0.072},
    color: 0xFFFFF2C4,
    hazard: 'Danger: May intensify fire; oxidiser. May be corrosive to metals. Causes severe skin burns and eye damage. Toxic if inhaled. Corrosive to the respiratory tract.',
    stock: true,
    modelled: false,
    caution: 'Concentrated nitric acid is teacher-only: oxidiser, corrosive, toxic fumes. Fume cupboard only.',
  ),
  LabItem(
    id: 'koh01',
    chemId: 'CHEM-0032',
    name: 'Potassium hydroxide 0.1 M',
    formula: 'KOH(aq)',
    label: 'KOH 0.1 M',
    kind: ItemKind.liquid,
    volumeMl: 10.0,
    adds: {'K+': 0.001, 'OH-': 0.001},
    color: 0xFFF4F8FB,
    hazard: 'Warning: May be corrosive to metals. Causes skin irritation. Causes serious eye irritation.',
    stock: true,
  ),
  LabItem(
    id: 'ebt',
    chemId: 'CHEM-0033',
    name: 'Eriochrome black T (solid)',
    formula: 'EBT(s)',
    label: 'EBT indicator',
    kind: ItemKind.solid,
    volumeMl: 0.0,
    adds: {'EBT(s)': 1e-05},
    color: 0xFF1C1C1C,
    hazard: 'Warning: Causes serious eye irritation. Toxic to aquatic life with long lasting effects.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'edta',
    chemId: 'CHEM-0034',
    name: 'EDTA (disodium) 0.01 M',
    formula: 'Na2H2EDTA(aq)',
    label: 'EDTA 0.01 M',
    kind: ItemKind.liquid,
    volumeMl: 10.0,
    adds: {'Na+': 0.0002, 'H2EDTA^2-': 0.0001},
    color: 0xFFF2F6F8,
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'nh3buf',
    chemId: 'CHEM-0035',
    name: 'Ammonia buffer pH 10',
    formula: 'NH3/NH4Cl(aq)',
    label: 'Buffer pH 10',
    kind: ItemKind.liquid,
    volumeMl: 2.0,
    adds: {'NH3(aq)': 0.015, 'NH4+': 0.002},
    color: 0xFFF2F6F8,
    hazard: 'Danger: Causes severe skin burns and eye damage. May cause respiratory irritation. Very toxic to aquatic life.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'khp',
    chemId: 'CHEM-0036',
    name: 'Potassium hydrogen phthalate',
    formula: 'KHC8H4O4(s)',
    label: 'KHP',
    kind: ItemKind.solid,
    volumeMl: 0.0,
    adds: {'KHC8H4O4(s)': 0.0025},
    color: 0xFFFBFBF8,
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'diwater',
    chemId: 'CHEM-0037',
    name: 'Deionised water',
    formula: 'H2O(l)',
    label: 'Deionised water',
    kind: ItemKind.liquid,
    volumeMl: 20.0,
    adds: {},
    color: 0xFFEEF6FB,
    stock: true,
  ),
  LabItem(
    id: 'urea',
    chemId: 'CHEM-0038',
    name: 'Urea',
    formula: 'CO(NH2)2(s)',
    label: 'Urea',
    kind: ItemKind.solid,
    volumeMl: 0.0,
    adds: {'CO(NH2)2(s)': 0.0025},
    color: 0xFFFBFBF8,
    stock: true,
  ),
  LabItem(
    id: 'brady',
    chemId: 'CHEM-0039',
    name: 'Brady\'s reagent (2,4-DNPH)',
    formula: 'DNPH in H3PO4(aq)',
    label: 'Brady\'s reagent',
    kind: ItemKind.liquid,
    volumeMl: 0.15,
    adds: {'DNPH(aq)': 2e-05},
    color: 0xFFE8642A,
    hazard: 'Danger: Causes severe skin burns and eye damage.',
    stock: true,
    modelled: false,
  ),
  LabItem(
    id: 'na',
    chemId: 'CHEM-0040',
    name: 'Sodium (a small piece)',
    formula: 'Na(s)',
    label: 'Sodium',
    kind: ItemKind.solid,
    form: 'chips',
    volumeMl: 0.0,
    adds: {'Na(s)': 0.0022},
    color: 0xFFC9CED3,
    hazard: 'Danger: In contact with water releases flammable gases which may ignite spontaneously. Causes severe skin burns and eye damage. Reacts violently with water.',
    stock: true,
  ),
  LabItem(
    id: 'h2o2',
    chemId: 'CHEM-0041',
    name: 'Hydrogen peroxide 6 % (20 volume)',
    formula: 'H2O2(aq)',
    label: 'H2O2 6 %',
    kind: ItemKind.liquid,
    volumeMl: 10.0,
    adds: {'H2O2(aq)': 0.0176},
    color: 0xFFF4F8FB,
    hazard: 'Warning: Causes serious eye irritation.',
    stock: true,
  ),
  LabItem(
    id: 'mno2',
    chemId: 'CHEM-0042',
    name: 'Manganese(IV) oxide (catalyst)',
    formula: 'MnO2(s)',
    label: 'MnO2',
    kind: ItemKind.solid,
    form: 'powder',
    volumeMl: 0.0,
    adds: {'MnO2(s)': 0.0023},
    color: 0xFF2B2623,
    hazard: 'Warning: Harmful if swallowed. Harmful if inhaled. May cause damage to organs through prolonged or repeated exposure.',
    stock: true,
  ),
  // END GENERATED stock-items
];

const labReactions = <LabReaction>[
  // BEGIN GENERATED reactions (chemicals/tools/gen_dart_data.py)
  LabReaction(
    id: 'rxn-neutralisation',
    name: 'Neutralisation',
    equation: 'H+ + OH- -> H2O',
    reactants: {'H+': 1.0, 'OH-': 1.0},
    products: {},
    mode: ReactionMode.instant,
    deltaHkJ: -57.1,
    observations: ['The mixture warms up slightly (neutralisation is exothermic).'],
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-acid-metal-mg',
    name: 'Acid + metal',
    equation: 'Mg + 2HCl -> MgCl2 + H2',
    reactants: {'Mg(s)': 1.0, 'H+': 2.0},
    products: {'Mg2+': 1.0, 'H2(g)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: -467.0,
    observations: ['Effervescence: bubbles of gas form on the magnesium.', 'The magnesium ribbon gets smaller and dissolves.', 'The beaker feels warm.'],
    rateK: 0.0002,
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-acid-carbonate',
    name: 'Acid + carbonate',
    equation: 'CaCO3 + 2HCl -> CaCl2 + H2O + CO2',
    reactants: {'CaCO3(s)': 1.0, 'H+': 2.0},
    products: {'Ca2+': 1.0, 'CO2(g)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: -15.0,
    observations: ['Effervescence: steady bubbling on the marble chips.', 'The marble chips slowly get smaller.'],
    rateK: 0.0001,
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-precip-cu-oh',
    name: 'Precipitation',
    equation: 'Cu2+ + 2OH- -> Cu(OH)2',
    reactants: {'Cu2+': 1.0, 'OH-': 2.0},
    products: {'Cu(OH)2(s)': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['A pale blue gelatinous precipitate forms.'],
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-displacement-mg-cu',
    name: 'Displacement',
    equation: 'Mg + CuSO4 -> MgSO4 + Cu',
    reactants: {'Mg(s)': 1.0, 'Cu2+': 1.0},
    products: {'Mg2+': 1.0, 'Cu(s)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: -532.0,
    observations: ['A reddish-brown coating of copper forms on the magnesium.', 'The blue colour of the solution fades.'],
    rateK: 0.0004,
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-dissolve-na2co3',
    name: 'Dissolving',
    equation: 'Na2CO3(s) -> 2Na+ + CO3^2-',
    reactants: {'Na2CO3(s)': 1.0},
    products: {'Na+': 2.0, 'CO3^2-': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The white powder dissolves to give a colourless solution.'],
    verifiedBy: 'pending (enthalpy of solution not modelled)',
  ),
  LabReaction(
    id: 'rxn-dissolve-kmno4',
    name: 'Dissolving',
    equation: 'KMnO4(s) -> K+ + MnO4-',
    reactants: {'KMnO4(s)': 1.0},
    products: {'K+': 1.0, 'MnO4-': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The purple crystals dissolve: deep purple streaks spread through the water.'],
    verifiedBy: 'pending (enthalpy of solution neglected: small at this amount)',
  ),
  LabReaction(
    id: 'rxn-dissolve-oxalic',
    name: 'Dissolving',
    equation: 'H2C2O4·2H2O(s) -> H2C2O4(aq)',
    reactants: {'H2C2O4·2H2O(s)': 1.0},
    products: {'H2C2O4(aq)': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The colourless crystals dissolve.'],
    verifiedBy: 'pending (enthalpy of solution neglected)',
  ),
  LabReaction(
    id: 'rxn-dissolve-fas',
    name: 'Dissolving',
    equation: '(NH4)2Fe(SO4)2·6H2O(s) -> Fe2+ + 2NH4+ + 2SO4^2-',
    reactants: {'(NH4)2Fe(SO4)2·6H2O(s)': 1.0},
    products: {'Fe2+': 1.0, 'NH4+': 2.0, 'SO4^2-': 2.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The pale green crystals dissolve to a very pale green solution.'],
    verifiedBy: 'pending (enthalpy of solution neglected)',
  ),
  LabReaction(
    id: 'rxn-dissolve-cacl2',
    name: 'Dissolving (exothermic)',
    equation: 'CaCl2(s) -> Ca2+ + 2Cl-',
    reactants: {'CaCl2(s)': 1.0},
    products: {'Ca2+': 1.0, 'Cl-': 2.0},
    mode: ReactionMode.instant,
    deltaHkJ: -81.3,
    observations: ['The granules dissolve and the water gets warm (dissolving anhydrous CaCl2 is exothermic).'],
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-dissolve-urea',
    name: 'Dissolving (endothermic)',
    equation: 'CO(NH2)2(s) -> CO(NH2)2(aq)',
    reactants: {'CO(NH2)2(s)': 1.0},
    products: {'CO(NH2)2(aq)': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 15.2,
    observations: ['The urea dissolves and the water gets colder (dissolving urea is endothermic).'],
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-redox-mno4-fe',
    name: 'Redox: permanganate + iron(II)',
    equation: 'MnO4- + 5Fe2+ + 8H+ -> Mn2+ + 5Fe3+ + 4H2O',
    reactants: {'MnO4-': 1.0, 'Fe2+': 5.0, 'H+': 8.0},
    products: {'Mn2+': 1.0, 'Fe3+': 5.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The purple permanganate is decolourised at once (MnO4- is reduced to almost colourless Mn2+).'],
    verifiedBy: 'pending (heat of reaction neglected)',
  ),
  LabReaction(
    id: 'rxn-redox-mno4-i',
    name: 'Redox: permanganate + iodide',
    equation: '2MnO4- + 10I- + 16H+ -> 2Mn2+ + 5I2 + 8H2O',
    reactants: {'MnO4-': 2.0, 'I-': 10.0, 'H+': 16.0},
    products: {'Mn2+': 2.0, 'I2(aq)': 5.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The purple colour disappears and the solution turns yellow-brown: iodine is formed.'],
    verifiedBy: 'pending (heat of reaction neglected)',
  ),
  LabReaction(
    id: 'rxn-iodine-thiosulphate',
    name: 'Redox: iodine + thiosulphate',
    equation: 'I2 + 2S2O3^2- -> 2I- + S4O6^2-',
    reactants: {'I2(aq)': 1.0, 'S2O3^2-': 2.0},
    products: {'I-': 2.0, 'S4O6^2-': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['The yellow-brown iodine colour fades as thiosulphate is added.'],
    verifiedBy: 'pending (heat of reaction neglected)',
  ),
  LabReaction(
    id: 'rxn-redox-mno4-oxalate',
    name: 'Redox: permanganate + ethanedioic acid (slow when cold, fast hot)',
    equation: '2MnO4- + 5H2C2O4 + 6H+ -> 2Mn2+ + 10CO2 + 8H2O',
    reactants: {'MnO4-': 2.0, 'H2C2O4(aq)': 5.0, 'H+': 6.0},
    products: {'Mn2+': 2.0, 'CO2(g)': 10.0},
    mode: ReactionMode.surface,
    deltaHkJ: 0.0,
    observations: ['Cold, the purple colour fades only very slowly. In the WASSCE titration the flask is heated to 60–70 °C first (heating comes with the apparatus update).'],
    rateK: 0.025,
    eaKJ: 80.0,
    autocatSpecies: 'Mn2+',
    autocatHalfConc: 0.0002,
    verifiedBy: 'pending (Ea estimated from lab results; rate and autocatalysis are display values)',
  ),
  LabReaction(
    id: 'rxn-thiosulphate-acid',
    name: 'Thiosulphate + acid (cloudy sulphur)',
    equation: 'S2O3^2- + 2H+ -> S + SO2 + H2O',
    reactants: {'S2O3^2-': 1.0, 'H+': 2.0},
    products: {'S(s)': 1.0, 'SO2(aq)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: 0.0,
    observations: ['The solution slowly turns cloudy pale yellow as sulphur forms (the \'disappearing cross\' reaction).'],
    rateK: 4e-05,
    eaKJ: 45.0,
    verifiedBy: 'pending (rate is a display value, not measured)',
  ),
  LabReaction(
    id: 'rxn-brady-carbonyl',
    name: 'Brady\'s test (carbonyl)',
    equation: 'R2C=O + 2,4-DNPH -> 2,4-dinitrophenylhydrazone (s) + H2O',
    reactants: {'DNPH(aq)': 1.0, 'CH3COCH3(l)': 1.0},
    products: {'DNP-hydrazone(s)': 1.0},
    mode: ReactionMode.instant,
    deltaHkJ: 0.0,
    observations: ['An orange-yellow precipitate forms: a carbonyl compound (aldehyde or ketone) is present.'],
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-na-water',
    name: 'Sodium + water',
    equation: '2Na + 2H2O -> 2NaOH + H2',
    reactants: {'Na(s)': 2.0},
    products: {'Na+': 2.0, 'OH-': 2.0, 'H2(g)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: -368.6,
    observations: ['The sodium floats, melts into a shiny ball and darts about on the surface.', 'Fizzing and a hissing sound: hydrogen is given off.', 'The sodium gets smaller and disappears.', 'The solution left is alkaline (sodium hydroxide).'],
    rateK: 9e-05,
    verifiedBy: 'pending',
  ),
  LabReaction(
    id: 'rxn-h2o2-mno2',
    name: 'Catalysed decomposition of hydrogen peroxide',
    equation: '2H2O2 -> 2H2O + O2',
    reactants: {'H2O2(aq)': 2.0},
    products: {'O2(g)': 1.0},
    mode: ReactionMode.surface,
    deltaHkJ: -189.2,
    observations: ['Vigorous fizzing as soon as the black powder goes in: oxygen is given off.', 'The tube gets warm.', 'The black manganese(IV) oxide is still there at the end: it is a catalyst, not used up.'],
    rateK: 7e-10,
    eaKJ: 58.0,
    autocatSpecies: 'MnO2(s)',
    autocatHalfConc: 8e-07,
    verifiedBy: 'pending',
  ),
  // END GENERATED reactions
];

/// Ions that take no part in any listed reaction.
const labSpectators = <String>{
  // BEGIN GENERATED spectators (chemicals/tools/gen_dart_data.py)
  'Na+', 'K+', 'Cl-', 'SO4^2-', 'Ca2+', 'Mg2+', 'Cu(OH)2(s)', 'Cu(s)', 'starch(aq)', 'S4O6^2-', 'S(s)', 'DNP-hydrazone(s)', 'CO(NH2)2(aq)', 'SO2(aq)', 'MnO2(s)',
  // END GENERATED spectators
};

/// Pairs known not to react at school level (so no "no data" warning).
const labNoReaction = <(String, String)>[
  // BEGIN GENERATED no-reaction (chemicals/tools/gen_dart_data.py)
  ('CaCO3(s)', 'OH-'),
  ('Mg(s)', 'OH-'),
  ('CaCO3(s)', 'Cu2+'),
  ('Mg(s)', 'CaCO3(s)'),
  ('H+', 'Cu2+'),
  ('MnO4-', 'H+'),
  ('Fe2+', 'H+'),
  ('NH4+', 'H+'),
  ('I-', 'H+'),
  ('I2(aq)', 'H+'),
  ('I2(aq)', 'I-'),
  ('I-', 'Fe2+'),
  ('S2O3^2-', 'I-'),
  ('Fe2+', 'NH4+'),
  ('Fe3+', 'H+'),
  ('Mn2+', 'H+'),
  ('MnO4-', 'Mn2+'),
  // END GENERATED no-reaction
];

const labIndicators = <String, List<IndicatorRange>>{
  'phenolphthalein': [
    IndicatorRange(8.2, 0xFFFFFFFF, 0, 'colourless'),
    IndicatorRange(10.0, 0xFFF2A9CB, 0.45, 'faint pink'),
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
