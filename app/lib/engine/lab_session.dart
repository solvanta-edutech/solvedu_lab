import 'chem_engine.dart';
import 'events.dart';

/// One timestamped bench action: the evidence behind every result.
class LabEvent {
  const LabEvent(this.t, this.type, [this.detail = const {}]);

  final double t;

  /// select | pour | test | reset | undo | ppe | ppe-missing | safety-info |
  /// practical | practical-complete
  final String type;
  final Map<String, dynamic> detail;

  Map<String, dynamic> toJson() =>
      {'t': double.parse(t.toStringAsFixed(2)), 'type': type, 'detail': detail};

  factory LabEvent.fromJson(Map<String, dynamic> j) => LabEvent(
        (j['t'] as num?)?.toDouble() ?? 0,
        j['type'] as String? ?? '',
        Map<String, dynamic>.from((j['detail'] as Map?) ?? const {}),
      );
}

/// One EduLabs bench session. Stored on the device; locked once finished
/// (`finishedAt` set) so the record stays honest evidence of the work.
class LabSession {
  LabSession({
    required this.id,
    this.learnerName = '',
    required this.startedAt,
    this.practicalId = '',
    this.finishedAt = '',
    this.completed = false,
    List<LabEvent>? events,
    List<LabObservation>? observations,
    List<TickEvents>? eventLog,
    this.notebook = '',
    Map<String, bool>? ppe,
    this.safetySlips = 0,
  })  : events = events ?? [],
        observations = observations ?? [],
        eventLog = eventLog ?? [],
        ppe = ppe ?? {'goggles': false, 'coat': false, 'gloves': false};

  final String id;
  String learnerName;
  final String startedAt;
  String practicalId;
  String finishedAt;
  bool completed;
  final List<LabEvent> events;
  final List<LabObservation> observations;

  /// Stage 6: the ticked event stream (same shape as the web `eventLog`).
  /// Additive: sessions saved before Stage 6 simply load with an empty log.
  final List<TickEvents> eventLog;
  String notebook;
  final Map<String, bool> ppe;
  int safetySlips;

  bool get isFinished => finishedAt.isNotEmpty;

  Map<String, dynamic> toJson() => {
        'id': id,
        'learnerName': learnerName,
        'startedAt': startedAt,
        'practicalId': practicalId,
        'finishedAt': finishedAt,
        'completed': completed,
        'events': [for (final e in events) e.toJson()],
        'observations': [for (final o in observations) o.toJson()],
        'eventLog': [for (final t in eventLog) t.toJson()],
        'notebook': notebook,
        'ppe': ppe,
        'safetySlips': safetySlips,
      };

  factory LabSession.fromJson(Map<String, dynamic> j) => LabSession(
        id: j['id'] as String? ?? '',
        learnerName: j['learnerName'] as String? ?? '',
        startedAt: j['startedAt'] as String? ?? '',
        practicalId: j['practicalId'] as String? ?? '',
        finishedAt: j['finishedAt'] as String? ?? '',
        completed: j['completed'] as bool? ?? false,
        events: [
          for (final e in (j['events'] as List? ?? const []))
            LabEvent.fromJson(Map<String, dynamic>.from(e as Map))
        ],
        observations: [
          for (final o in (j['observations'] as List? ?? const []))
            LabObservation.fromJson(Map<String, dynamic>.from(o as Map))
        ],
        eventLog: [
          for (final t in (j['eventLog'] as List? ?? const []))
            TickEvents.fromJson(Map<String, dynamic>.from(t as Map))
        ],
        notebook: j['notebook'] as String? ?? '',
        ppe: {
          for (final e in ((j['ppe'] as Map?) ?? const {}).entries)
            '${e.key}': e.value == true
        },
        safetySlips: (j['safetySlips'] as num?)?.toInt() ?? 0,
      );
}
