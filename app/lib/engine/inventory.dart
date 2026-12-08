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

class ChemicalRecord {
  const ChemicalRecord({
    required this.id,
    required this.name,
    required this.physicalState,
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
  });

  final String id;
  final String name;

  /// Solid, Liquid or Gas, from the inventory record.
  final String physicalState;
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

  /// Flammable liquid: GHS02 (flame) on the label and liquid contents, so vapour
  /// can reach a flame (P210). Flammable solids such as magnesium ribbon are
  /// excluded: burning a short piece held in tongs is a standard practical.
  bool get flammable => pictograms.contains('GHS02') && physicalState == 'Liquid';

  /// Hazard line used on the bench and by the PPE check.
  String? get hazardLine => hazards.isEmpty
      ? null
      : '$signalWord: ${hazards.map((h) => h.text).join(' ')}';

  static List<Statement> _statements(Object? list) => [
        for (final s in (list as List? ?? const []))
          Statement((s as Map)['code'] as String, s['text'] as String),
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
}
