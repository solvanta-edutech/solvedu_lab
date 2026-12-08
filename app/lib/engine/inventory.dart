import 'dart:convert';

import 'lab_data.dart';

/// EduLabs chemical inventory (Batch 1): the verified label, GHS hazards,
/// PPE and first aid for each bottle. Read from
/// `assets/chemicals/chemicals_inventory.json`, the same file the web bench uses.

class Statement {
  const Statement(this.code, this.text);
  final String code;
  final String text;
}

/// How far a property value can be trusted, read from its value and basis
/// text. Mirrors `propStatus` in `src/data/inventory.ts`.
enum PropStatus { sourced, estimate, unverified, general }

extension PropStatusText on PropStatus {
  /// Badge text; empty for a plain descriptive note.
  String get label => switch (this) {
        PropStatus.sourced => 'Sourced',
        PropStatus.estimate => 'Estimate',
        PropStatus.unverified => 'Unverified',
        PropStatus.general => '',
      };
}

final _unverifiedRe = RegExp(r'unverified|not verified|not re-verified|not stated|not separately verified');
final _estimateRe = RegExp(r'estimate|calculated|interpolated|expected|not measured|not a direct measurement');

/// Unverified wins over estimate. A value with a basis that is neither is
/// backed by a named source; a plain note with no basis is general.
PropStatus propStatus(String text, {bool hasBasis = true}) {
  final t = text.toLowerCase();
  if (_unverifiedRe.hasMatch(t)) return PropStatus.unverified;
  if (_estimateRe.hasMatch(t)) return PropStatus.estimate;
  return hasBasis ? PropStatus.sourced : PropStatus.general;
}

const _propNames = {
  'density_g_per_ml': 'Density (g/cm³)',
  'density_g_per_cm3': 'Density (g/cm³)',
  'pH': 'pH',
  'flash_point_c': 'Flash point (°C)',
  'transition_range': 'Colour range',
  'melting_boiling_point': 'Melting / boiling point',
  'melting_point_c': 'Melting point (°C)',
  'boiling_point_c': 'Boiling point (°C)',
  'decomposition_c': 'Decomposition (°C)',
  'molar_mass_g_per_mol': 'Molar mass (g/mol)',
  'appearance': 'Appearance',
  'ignition': 'Ignition',
  'flammability': 'Flammability',
  'solubility': 'Solubility',
  'odour': 'Odour',
};

String _prettyKey(String k) {
  final named = _propNames[k];
  if (named != null) return named;
  final t = k.replaceAll('_', ' ');
  return t.isEmpty ? t : t[0].toUpperCase() + t.substring(1);
}

/// One physical property of a record, with its trust status.
class PropertyRow {
  const PropertyRow(this.name, this.value, this.basis, this.status);
  final String name;
  final String value;
  final String? basis;
  final PropStatus status;
}

/// A source the record was checked against.
class Source {
  const Source(this.key, this.url);
  final String key;
  final String url;

  /// Host name used as the link text.
  String get host {
    final h = Uri.tryParse(url)?.host ?? '';
    if (h.isEmpty) return url;
    return h.startsWith('www.') ? h.substring(4) : h;
  }
}

class ChemicalRecord {
  const ChemicalRecord({
    required this.id,
    required this.name,
    required this.physicalState,
    this.category = '',
    required this.concentration,
    required this.cas,
    required this.containerType,
    required this.material,
    required this.labelAsset,
    required this.pictograms,
    required this.signalWord,
    required this.hazards,
    required this.precautions,
    required this.basis,
    required this.storage,
    required this.ppe,
    required this.incompatibilities,
    required this.firstAid,
    required this.disposal,
    required this.mistakes,
    this.properties = const [],
    this.sources = const [],
    this.molecularWeight = 0,
  });

  /// g/mol, from the inventory record (0 when not given).
  final double molecularWeight;

  final String id;
  final String name;

  /// Solid, Liquid or Gas, from the inventory record.
  final String physicalState;

  /// Inventory category, e.g. "A Acids" (used to group the stockroom).
  final String category;
  final String concentration;
  final String cas;
  final String containerType;
  final String material;

  /// Asset path of the 2048 × 640 wrap label (front | rear).
  final String labelAsset;
  final List<String> pictograms;
  final String signalWord;
  final List<Statement> hazards;
  final List<Statement> precautions;
  final String basis;
  final String storage;
  final List<String> ppe;
  final List<String> incompatibilities;
  final Map<String, String> firstAid;
  final String disposal;
  final List<String> mistakes;

  /// Physical properties in record order, each marked sourced, estimate or unverified.
  final List<PropertyRow> properties;
  final List<Source> sources;

  /// Flammable liquid: GHS02 (flame) on the label and liquid contents, so vapour
  /// can reach a flame (P210). Flammable solids such as magnesium ribbon are
  /// excluded: burning a short piece held in tongs is a standard practical.
  bool get flammable => pictograms.contains('GHS02') && physicalState == 'Liquid';

  /// Hazard line used on the bench and by the PPE check.
  String? get hazardLine {
    if (hazards.isEmpty) return null;
    final text = hazards.map((h) => h.text).join(' ');
    // Some labels (e.g. aquatic-only hazards) carry a pictogram but no signal word.
    return signalWord == 'None' || signalWord.isEmpty ? text : '$signalWord: $text';
  }

  static List<Statement> _statements(Object? list) => [
        for (final s in (list as List? ?? const []))
          Statement((s as Map)['code'] as String, s['text'] as String),
      ];

  static List<PropertyRow> _properties(Object? map) => [
        for (final e in ((map as Map?) ?? const {}).entries)
          if (e.value is Map)
            PropertyRow(
              _prettyKey(e.key as String),
              '${(e.value as Map)['value']}',
              '${(e.value as Map)['basis']}',
              propStatus('${(e.value as Map)['value']} ${(e.value as Map)['basis']}'),
            )
          else
            PropertyRow(_prettyKey(e.key as String), '${e.value}', null,
                propStatus('${e.value}', hasBasis: false)),
      ];

  static List<Source> _sources(Object? list) => [
        for (final s in (list as List? ?? const []))
          Source((s as Map)['key'] as String, s['url'] as String),
      ];

  factory ChemicalRecord.fromJson(Map<String, dynamic> j) {
    final label = j['label'] as Map<String, dynamic>;
    final safety = j['safety'] as Map<String, dynamic>;
    final container = j['container'] as Map<String, dynamic>;
    final edu = j['educational_usage'] as Map<String, dynamic>;
    return ChemicalRecord(
      id: j['chemical_id'] as String,
      name: j['chemical_name'] as String,
      physicalState: j['physical_state'] as String,
      molecularWeight: (j['molecular_weight'] as num?)?.toDouble() ?? 0,
      category: (j['category'] as String?) ?? '',
      concentration: j['concentration'] as String,
      cas: j['cas_number'] as String,
      containerType: container['container_type'] as String,
      material: container['material'] as String,
      labelAsset: 'assets/chemicals/${label['texture']}',
      pictograms: [for (final p in label['ghs_pictograms'] as List) p as String],
      signalWord: label['signal_word'] as String,
      hazards: _statements(label['hazard_statements']),
      precautions: _statements(label['precautionary_statements']),
      basis: label['classification_basis'] as String,
      storage: label['storage_information'] as String,
      ppe: [for (final p in safety['ppe'] as List) p as String],
      incompatibilities: [for (final p in safety['incompatibilities'] as List) p as String],
      firstAid: {
        for (final e in (safety['first_aid'] as Map).entries)
          e.key as String: e.value as String,
      },
      disposal: safety['disposal'] as String,
      mistakes: [for (final p in edu['common_mistakes'] as List) p as String],
      properties: _properties(j['properties']),
      sources: _sources(j['sources']),
    );
  }
}

class Inventory {
  Inventory(this._byId);

  static const assetPath = 'assets/chemicals/chemicals_inventory.json';

  final Map<String, ChemicalRecord> _byId;

  Iterable<ChemicalRecord> get records => _byId.values;

  factory Inventory.fromJsonString(String source) {
    final db = jsonDecode(source) as Map<String, dynamic>;
    return Inventory({
      for (final c in db['chemicals'] as List)
        (c as Map<String, dynamic>)['chemical_id'] as String:
            ChemicalRecord.fromJson(c),
    });
  }

  ChemicalRecord? forItem(LabItem? item) {
    final id = item?.chemId;
    return id == null ? null : _byId[id];
  }

  bool isFlammable(LabItem? item) => forItem(item)?.flammable ?? false;

  /// Mass of one solid portion in grams (amount added × molar mass), or null.
  /// Shown on the balance to 0.01 g. Same rule as the web bench.
  double? portionMassG(LabItem item) {
    if (item.kind != ItemKind.solid || item.adds.length != 1) return null;
    final mw = forItem(item)?.molecularWeight ?? 0;
    return mw > 0 ? item.adds.values.first * mw : null;
  }
}
