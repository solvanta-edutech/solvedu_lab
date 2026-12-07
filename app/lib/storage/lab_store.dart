import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../engine/lab_session.dart';

/// Keeps lab sessions on the device, so the app works fully offline.
/// A finished session is locked: saving it again is refused.
class LabStore {
  static const _key = 'edulabs.sessions_v1';
  static const _nameKey = 'edulabs.learner_name';

  Future<List<LabSession>> all() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null || raw.isEmpty) return [];
    final list = (jsonDecode(raw) as List)
        .map((e) => LabSession.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList()
      ..sort((a, b) => b.startedAt.compareTo(a.startedAt));
    return list;
  }

  /// Returns false if [session] was already finished (locked).
  Future<bool> save(LabSession session) async {
    final prefs = await SharedPreferences.getInstance();
    final sessions = await all();
    final existing = sessions.where((s) => s.id == session.id).firstOrNull;
    if (existing != null && existing.isFinished) return false;
    final kept = sessions.where((s) => s.id != session.id).toList()..add(session);
    await prefs.setString(_key, jsonEncode([for (final s in kept) s.toJson()]));
    return true;
  }

  Future<void> delete(String id) async {
    final prefs = await SharedPreferences.getInstance();
    final kept = (await all()).where((s) => s.id != id).toList();
    await prefs.setString(_key, jsonEncode([for (final s in kept) s.toJson()]));
  }

  Future<String> learnerName() async =>
      (await SharedPreferences.getInstance()).getString(_nameKey) ?? '';

  Future<void> setLearnerName(String name) async =>
      (await SharedPreferences.getInstance()).setString(_nameKey, name.trim());
}

/// A plain-text lab report for sharing with a teacher (copy, then paste into
/// WhatsApp, email or a document).
String labReport(LabSession s, {String practicalName = 'Free practice'}) {
  final b = StringBuffer()
    ..writeln('EduLabs lab report')
    ..writeln('Practical: $practicalName')
    ..writeln('Learner: ${s.learnerName.isEmpty ? '(not set)' : s.learnerName}')
    ..writeln('Started: ${s.startedAt}')
    ..writeln('Status: ${s.isFinished ? 'finished ${s.finishedAt}' : 'draft'}'
        '${s.completed ? ' · all steps completed' : ''}')
    ..writeln('PPE worn: ${s.ppe.entries.where((e) => e.value).map((e) => e.key).join(', ').ifEmpty('none')}'
        ' · safety slips: ${s.safetySlips}')
    ..writeln()
    ..writeln('Observations')
    ..writeln(s.observations.isEmpty
        ? '(none)'
        : s.observations.map((o) => '  ${o.t.toStringAsFixed(0)}s  ${o.text}').join('\n'))
    ..writeln()
    ..writeln('Notebook')
    ..writeln(s.notebook.isEmpty ? '(empty)' : s.notebook)
    ..writeln()
    ..writeln('Bench actions: ${s.events.length}');
  return b.toString();
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}
