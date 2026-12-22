// EduLabs Level-1 chemistry engine — Stage 5: general rules.
// When two substances meet, classifyPair() decides what the lab may say:
//   covered       — an explicit experiment (labReactions) or a known no-reaction
//                   pair: silent, the reaction itself will speak on the next tick.
//   no_reaction   — a verified general rule says nothing happens: a result in
//                   itself, stated with its reason ("No reaction: …").
//   predicts      — a verified general rule says the substances WOULD react, but
//                   this bench has no coded experiment: name the rule, then
//                   refuse to fake the result.
//   not_simulated — nothing covers the pair: the plain "no verified data" warning.
// Rules never invent quantities, colours or rates — only what rules.json states.
// Pure module: it classifies pairs; chem_engine.dart decides how to note the verdict.
// Mirror of src/engine/rules.ts; the two must stay in step.

import 'dart:convert';

import 'lab_data.dart';

// BEGIN GENERATED rules-json (emitted from src/data/rules.json by pyjson.js —
// chemicals/tools/gen_dart_data.py does not know this file, so
// app/test/rules_test.dart asserts this const still decodes to the same JSON.)
const String rulesJson = r'''
{
 "_about": "General chemistry rules (Stage 5): what the lab knows without a coded experiment. When two substances meet, classifyPair() checks the explicit reactions first (reactions.json), then these rules. A rule either states NO REACTION (a result in itself) or PREDICTS a reaction — which the lab then refuses to fake: it names the rule and says the experiment is not verified. Anything no rule covers is not_simulated: the plain 'no verified data' warning. Scope: only combinations reachable with this lab's reagents; pairs like Cu2+ + I- are deliberately left out because their real outcome (CuI + I2) has no verified experiment here.",
 "activitySeries": {
  "order": [
   "K",
   "Na",
   "Ca",
   "Mg",
   "Al",
   "Mn",
   "Zn",
   "Fe",
   "Ni",
   "Sn",
   "Pb",
   "(H)",
   "Cu",
   "Ag",
   "Au"
  ],
  "metals": {
   "Mg(s)": "Mg",
   "Cu(s)": "Cu"
  },
  "ions": {
   "Cu2+": "Cu",
   "Ca2+": "Ca",
   "Mg2+": "Mg",
   "Fe2+": "Fe",
   "Fe3+": "Fe",
   "Mn2+": "Mn",
   "Na+": "Na",
   "K+": "K"
  },
  "_basis": "Standard school activity (reactivity) series. EduLabs lists only the entries its own reagents need: Mg(s) is the one elemental metal on the bench, and the iron/copper/manganese salts are the ions it can meet."
 },
 "cations": {
  "species": [
   "H+",
   "Na+",
   "K+",
   "NH4+",
   "Ca2+",
   "Mg2+",
   "Cu2+",
   "Mn2+",
   "Fe2+",
   "Fe3+"
  ],
  "reason": "two metal ions in the same solution: no precipitate, no gas and no electron transfer to drive a reaction.",
  "_basis": "Within the lab's reagent set no cation-cation redox occurs (checked against the standard potentials, e.g. Cu2+/Cu = +0.34 V against Fe3+/Fe2+ = +0.77 V)."
 },
 "inertSolids": {
  "species": [
   "CaCO3(s)"
  ],
  "reason": "is an insoluble solid: it does not react with dissolved salts — only an acid dissolves it.",
  "_basis": "Calcium carbonate is insoluble in water and neutral towards salts; its only routine reaction in the lab is with acid (rxn-acid-carbonate)."
 },
 "pairRules": [
  {
   "id": "oh-mno4",
   "pair": [
    "OH-",
    "MnO4-"
   ],
   "outcome": "no_reaction",
   "reason": "permanganate only reacts as an oxidant, and hydroxide cannot be oxidised.",
   "_basis": "No redox pair: MnO4- needs a reducing agent."
  },
  {
   "id": "oh-i",
   "pair": [
    "OH-",
    "I-"
   ],
   "outcome": "no_reaction",
   "reason": "an alkali and an iodide salt stay dissolved — no precipitate, no gas, no electron transfer.",
   "_basis": "Both soluble; neither ion oxidises or reduces the other."
  },
  {
   "id": "oh-s2o3",
   "pair": [
    "OH-",
    "S2O3^2-"
   ],
   "outcome": "no_reaction",
   "reason": "thiosulphate is stable in alkali; it decomposes only in acid.",
   "_basis": "Textbook stability of thiosulphate: acid gives S + SO2 (rxn-thiosulphate-acid), alkali does not."
  },
  {
   "id": "co3-i",
   "pair": [
    "CO3^2-",
    "I-"
   ],
   "outcome": "no_reaction",
   "reason": "carbonate cannot oxidise iodide, and iodide cannot reduce carbonate.",
   "_basis": "Two anions with no driving force between them."
  },
  {
   "id": "co3-s2o3",
   "pair": [
    "CO3^2-",
    "S2O3^2-"
   ],
   "outcome": "no_reaction",
   "reason": "carbonate and thiosulphate do not exchange electrons.",
   "_basis": "Two anions with no driving force between them."
  },
  {
   "id": "co3-mno4",
   "pair": [
    "CO3^2-",
    "MnO4-"
   ],
   "outcome": "no_reaction",
   "reason": "permanganate would have to oxidise carbonate, which it cannot.",
   "_basis": "Carbonate is already fully oxidised as carbon dioxide in disguise."
  },
  {
   "id": "co3-nh4",
   "pair": [
    "CO3^2-",
    "NH4+"
   ],
   "outcome": "no_reaction",
   "reason": "ammonium carbonate stays dissolved — no precipitate, no gas, no electron transfer.",
   "_basis": "(NH4)2CO3 is soluble and does not decompose in water at room temperature."
  },
  {
   "id": "co3-mg",
   "pair": [
    "CO3^2-",
    "Mg(s)"
   ],
   "outcome": "no_reaction",
   "reason": "carbonate does not oxidise magnesium metal, so nothing happens.",
   "_basis": "No redox: carbonate is not an oxidant towards metals."
  },
  {
   "id": "mg-i",
   "pair": [
    "Mg(s)",
    "I-"
   ],
   "outcome": "no_reaction",
   "reason": "iodide ions do not attack magnesium metal.",
   "_basis": "Iodide is already reduced; it cannot take electrons from magnesium."
  },
  {
   "id": "mg-s2o3",
   "pair": [
    "Mg(s)",
    "S2O3^2-"
   ],
   "outcome": "no_reaction",
   "reason": "thiosulphate does not oxidise magnesium metal.",
   "_basis": "Thiosulphate is not a strong enough oxidant at room temperature."
  },
  {
   "id": "fe2-i2",
   "pair": [
    "Fe2+",
    "I2(aq)"
   ],
   "outcome": "no_reaction",
   "reason": "iodine is not a strong enough oxidant to take electrons from iron(II).",
   "_basis": "E(I2/I-) = +0.54 V < E(Fe3+/Fe2+) = +0.77 V, so the reaction runs the wrong way."
  },
  {
   "id": "fe2-s2o3",
   "pair": [
    "Fe2+",
    "S2O3^2-"
   ],
   "outcome": "no_reaction",
   "reason": "iron(II) and thiosulphate do not exchange electrons.",
   "_basis": "No redox pair at these potentials."
  },
  {
   "id": "nh4-i",
   "pair": [
    "NH4+",
    "I-"
   ],
   "outcome": "no_reaction",
   "reason": "ammonium iodide stays dissolved — no precipitate, no gas, no electron transfer.",
   "_basis": "All ammonium salts are soluble; no redox."
  },
  {
   "id": "nh4-s2o3",
   "pair": [
    "NH4+",
    "S2O3^2-"
   ],
   "outcome": "no_reaction",
   "reason": "ammonium thiosulphate stays dissolved — no precipitate, no gas, no electron transfer.",
   "_basis": "Soluble salt; no redox."
  },
  {
   "id": "nh4-mno4",
   "pair": [
    "NH4+",
    "MnO4-"
   ],
   "outcome": "no_reaction",
   "reason": "ammonium and permanganate do not react in neutral solution.",
   "_basis": "Permanganate oxidises ammonium only under forcing conditions, not in this bench experiment."
  },
  {
   "id": "mno4-i2",
   "pair": [
    "MnO4-",
    "I2(aq)"
   ],
   "outcome": "no_reaction",
   "reason": "two oxidants together: neither can oxidise the other.",
   "_basis": "Iodine is already oxidised; permanganate cannot oxidise it further."
  },
  {
   "id": "mno4-fe3",
   "pair": [
    "MnO4-",
    "Fe3+"
   ],
   "outcome": "no_reaction",
   "reason": "iron(III) is already oxidised, so permanganate has nothing to take.",
   "_basis": "Fe3+ is the oxidised member of its couple; no further oxidation."
  },
  {
   "id": "i-mn2",
   "pair": [
    "I-",
    "Mn2+"
   ],
   "outcome": "no_reaction",
   "reason": "no electron transfer: iodide does not reduce manganese(II).",
   "_basis": "E(Mn3+/Mn2+) is high but Mn2+ is stable; no reaction in neutral solution."
  },
  {
   "id": "i2-mn2",
   "pair": [
    "I2(aq)",
    "Mn2+"
   ],
   "outcome": "no_reaction",
   "reason": "iodine does not oxidise manganese(II) in this solution.",
   "_basis": "E(MnO4-/Mn2+) in acid is +1.51 V, so iodine cannot oxidise Mn2+ to permanganate."
  },
  {
   "id": "i2-fe3",
   "pair": [
    "I2(aq)",
    "Fe3+"
   ],
   "outcome": "no_reaction",
   "reason": "both are already oxidised — no electron transfer.",
   "_basis": "Neither can take electrons from the other."
  },
  {
   "id": "s2o3-mn2",
   "pair": [
    "S2O3^2-",
    "Mn2+"
   ],
   "outcome": "no_reaction",
   "reason": "thiosulphate does not reduce manganese(II), and manganese(II) cannot oxidise thiosulphate.",
   "_basis": "No redox pair in neutral solution."
  },
  {
   "id": "cu-mno4",
   "pair": [
    "Cu2+",
    "MnO4-"
   ],
   "outcome": "no_reaction",
   "reason": "two oxidants together: neither can oxidise the other.",
   "_basis": "Cu2+ is the oxidised form of copper; permanganate has nothing to take."
  },
  {
   "id": "cu-i2",
   "pair": [
    "Cu2+",
    "I2(aq)"
   ],
   "outcome": "no_reaction",
   "reason": "copper(II) and iodine solution do not react.",
   "_basis": "Iodine cannot reduce Cu2+ and Cu2+ cannot oxidise iodine."
  },
  {
   "id": "nh4-i2",
   "pair": [
    "NH4+",
    "I2(aq)"
   ],
   "outcome": "no_reaction",
   "reason": "ammonium and iodine solution do not react.",
   "_basis": "No redox and no precipitate."
  },
  {
   "id": "oh-fe2",
   "pair": [
    "OH-",
    "Fe2+"
   ],
   "outcome": "predicts",
   "reason": "iron(II) hydroxide is insoluble: a green precipitate would form.",
   "_basis": "Standard solubility rule: most hydroxides are insoluble except group 1 and Ca/Ba/Sr."
  },
  {
   "id": "oh-fe3",
   "pair": [
    "OH-",
    "Fe3+"
   ],
   "outcome": "predicts",
   "reason": "iron(III) hydroxide is insoluble: a brown precipitate would form.",
   "_basis": "Standard solubility rule; Fe(OH)3 is the classic rust-brown precipitate."
  },
  {
   "id": "oh-mn2",
   "pair": [
    "OH-",
    "Mn2+"
   ],
   "outcome": "predicts",
   "reason": "manganese(II) hydroxide is insoluble: a precipitate would form.",
   "_basis": "Standard solubility rule: most hydroxides are insoluble."
  },
  {
   "id": "co3-cu2",
   "pair": [
    "CO3^2-",
    "Cu2+"
   ],
   "outcome": "predicts",
   "reason": "copper(II) carbonate is insoluble: a precipitate would form.",
   "_basis": "In practice the green basic copper carbonate; the lab only claims that a precipitate would form."
  },
  {
   "id": "co3-fe2",
   "pair": [
    "CO3^2-",
    "Fe2+"
   ],
   "outcome": "predicts",
   "reason": "iron(II) carbonate is insoluble: a precipitate would form.",
   "_basis": "Standard solubility rule: most carbonates are insoluble except group 1 and ammonium."
  },
  {
   "id": "co3-mn2",
   "pair": [
    "CO3^2-",
    "Mn2+"
   ],
   "outcome": "predicts",
   "reason": "manganese(II) carbonate is insoluble: a precipitate would form.",
   "_basis": "Standard solubility rule: most carbonates are insoluble except group 1 and ammonium."
  },
  {
   "id": "oh-i2",
   "pair": [
    "OH-",
    "I2(aq)"
   ],
   "outcome": "predicts",
   "reason": "iodine disproportionates in alkali: iodide and iodate would form.",
   "_basis": "Halogen + alkali disproportionation (school: I2 + 2OH- -> I- + IO- + H2O, further to iodate)."
  },
  {
   "id": "oh-nh4",
   "pair": [
    "OH-",
    "NH4+"
   ],
   "outcome": "predicts",
   "reason": "ammonium ions react with alkali to release ammonia.",
   "_basis": "NH4+ + OH- -> NH3 + H2O; warming drives the ammonia off (classic test)."
  },
  {
   "id": "mno4-s2o3",
   "pair": [
    "MnO4-",
    "S2O3^2-"
   ],
   "outcome": "predicts",
   "reason": "permanganate oxidises thiosulphate: the purple colour would fade.",
   "_basis": "Classic redox: permanganate is reduced to colourless Mn2+ while oxidising thiosulphate to sulphate."
  },
  {
   "id": "i-fe3",
   "pair": [
    "I-",
    "Fe3+"
   ],
   "outcome": "predicts",
   "reason": "iron(III) oxidises iodide to iodine: the solution would turn brown.",
   "_basis": "2Fe3+ + 2I- -> 2Fe2+ + I2; E(Fe3+/Fe2+) = +0.77 V > E(I2/I-) = +0.54 V."
  },
  {
   "id": "mg-mno4",
   "pair": [
    "Mg(s)",
    "MnO4-"
   ],
   "outcome": "predicts",
   "reason": "permanganate would oxidise magnesium metal.",
   "_basis": "Permanganate is a strong oxidant; magnesium a strong reductant — the bench has no recorded modelled run of this."
  },
  {
   "id": "mg-i2",
   "pair": [
    "Mg(s)",
    "I2(aq)"
   ],
   "outcome": "predicts",
   "reason": "iodine would oxidise magnesium metal to magnesium ions.",
   "_basis": "Halogen + metal: 2e transfer to I2; not coded as an experiment here."
  },
  {
   "id": "mg-nh4",
   "pair": [
    "Mg(s)",
    "NH4+"
   ],
   "outcome": "predicts",
   "reason": "acidic ammonium ions would react slowly with magnesium, releasing ammonia.",
   "_basis": "Ammonium salts are acidic (pH ~5); magnesium sits above (H) in the activity series."
  }
 ]
}
''';
// END GENERATED rules-json

/// The parsed general-rule set (see src/data/rules.json).
final Map<String, dynamic> rulesSpec = jsonDecode(rulesJson) as Map<String, dynamic>;

List<dynamic> get _pairRules => rulesSpec['pairRules'] as List<dynamic>;

/// What the lab may say about the pair (a, b) — mirror of PairVerdict in
/// src/engine/rules.ts. `kind` is one of: covered, no_reaction, predicts,
/// not_simulated. Deterministic and side-effect free.
class PairVerdict {
  const PairVerdict(this.kind, {this.ruleId = '', this.reason = ''});
  final String kind;
  final String ruleId;
  final String reason;
}

/// Whether an equilibrium pair (carbonate system with acid/alkali) is covered.
bool _equilibriumPair(String a, String b) {
  final carb = labCarbonate.species;
  bool acidBase(String s) => s == 'H+' || s == 'OH-';
  return (carb.contains(a) && (carb.contains(b) || acidBase(b))) ||
      (carb.contains(b) && acidBase(a));
}

/// Classify the pair (a, b) against the verified experiments first, then the
/// general rules in rules.json, and fall back to not_simulated when nothing
/// covers it. Never invents.
PairVerdict classifyPair(String a, String b) {
  // 1. Verified experiments and known no-reaction pairs win over any general rule.
  if (_equilibriumPair(a, b)) return const PairVerdict('covered');
  if (labReactions.any(
      (r) => r.reactants.containsKey(a) && r.reactants.containsKey(b))) {
    return const PairVerdict('covered');
  }
  if (labNoReaction
      .any((p) => (p.$1 == a && p.$2 == b) || (p.$1 == b && p.$2 == a))) {
    return const PairVerdict('covered');
  }

  // 2. Explicit pair rules (anion/anion, solid/ion, redox, solubility, gas …).
  for (final r in _pairRules) {
    final pair = r['pair'] as List<dynamic>;
    if ((pair[0] == a && pair[1] == b) || (pair[0] == b && pair[1] == a)) {
      final outcome = r['outcome'] as String;
      return PairVerdict(
        outcome == 'no_reaction' ? 'no_reaction' : 'predicts',
        ruleId: r['id'] as String,
        reason: r['reason'] as String,
      );
    }
  }

  // 3. General rule: two cations in the same solution have no driving force.
  final cations = rulesSpec['cations'] as Map<String, dynamic>;
  final cationList = (cations['species'] as List<dynamic>).cast<String>();
  if (cationList.contains(a) && cationList.contains(b)) {
    return PairVerdict('no_reaction',
        ruleId: 'cation-cation', reason: cations['reason'] as String);
  }

  // 4. General rule: an inert (insoluble, unreactive) solid just sits there without acid.
  final inertSpec = rulesSpec['inertSolids'] as Map<String, dynamic>;
  final inertList = (inertSpec['species'] as List<dynamic>).cast<String>();
  final inert = inertList.contains(a) ? a : (inertList.contains(b) ? b : null);
  if (inert != null) {
    return PairVerdict('no_reaction',
        ruleId: 'inert-solid',
        reason: '$inert ${inertSpec['reason'] as String}');
  }

  // 5. General rule: activity series (elemental metal meets one of its ions' solutions).
  final series = rulesSpec['activitySeries'] as Map<String, dynamic>;
  final order = (series['order'] as List<dynamic>).cast<String>();
  final metals = (series['metals'] as Map<String, dynamic>).cast<String, String>();
  final ions = (series['ions'] as Map<String, dynamic>).cast<String, String>();
  final metalSpec = metals.containsKey(a) ? a : (metals.containsKey(b) ? b : null);
  if (metalSpec != null) {
    final other = metalSpec == a ? b : a;
    final ionEl = ions[other];
    if (ionEl != null) {
      final metalEl = metals[metalSpec]!;
      final mi = order.indexOf(metalEl);
      final oi = order.indexOf(ionEl);
      if (metalEl == ionEl) {
        return PairVerdict('no_reaction',
            ruleId: 'activity-same',
            reason:
                '$metalSpec and $other are the same element: nothing can be displaced.');
      }
      if (mi >= 0 && oi >= 0 && mi > oi) {
        return PairVerdict('no_reaction',
            ruleId: 'activity-below',
            reason:
                '$metalEl is below $ionEl in the activity series, so it cannot displace it from solution.');
      }
      if (mi >= 0 && oi >= 0 && mi < oi) {
        return PairVerdict('predicts',
            ruleId: 'activity-above',
            reason:
                'The activity series says $metalEl is more reactive than $ionEl, so it would reduce $ionEl ions from solution.');
      }
    }
  }

  // 6. Nothing covers this pair: do not invent a result.
  return const PairVerdict('not_simulated');
}

/// The plain-English basis behind a rule verdict, for explain() — mirror of
/// ruleBasis() in src/engine/rules.ts. `ruleId` is what classifyPair() put on
/// the event: a pair-rule id, "cation-cation", "inert-solid", an "activity-*"
/// rule, or "not-simulated".
String? ruleBasis(String ruleId) {
  for (final r in _pairRules) {
    if (r['id'] == ruleId) return r['_basis'] as String?;
  }
  if (ruleId == 'cation-cation') {
    return (rulesSpec['cations'] as Map<String, dynamic>)['_basis'] as String?;
  }
  if (ruleId == 'inert-solid') {
    return (rulesSpec['inertSolids'] as Map<String, dynamic>)['_basis'] as String?;
  }
  if (ruleId.startsWith('activity-')) {
    return (rulesSpec['activitySeries'] as Map<String, dynamic>)['_basis']
        as String?;
  }
  if (ruleId == 'not-simulated') return rulesSpec['_about'] as String?;
  return null;
}
