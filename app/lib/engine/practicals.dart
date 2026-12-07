import 'lab_session.dart';

/// Guided EduLabs practicals. Each step is checked against the session's
/// event log and live flags, the same evidence the session records, so a step
/// can't be ticked without the pupil actually doing it.

class TaskFlags {
  bool bubbles = false;
  bool pink = false;
  bool neutral = false;
  bool warm = false;
  bool precip = false;
  bool copper = false;
}

class StepCtx {
  StepCtx(this.flags, this.events);

  final TaskFlags flags;
  final List<LabEvent> events;

  bool poured(String itemId) => events.any((e) =>
      e.type == 'pour' && e.detail['item'] == itemId && e.detail['accepted'] == true);

  bool tested(String kind, String word) => events.any((e) =>
      e.type == 'test' &&
      e.detail['test'] == kind &&
      '${e.detail['result']}'.contains(word));
}

class PracticalStep {
  const PracticalStep(this.label, this.done);
  final String label;
  final bool Function(StepCtx c) done;
}

class Practical {
  const Practical({
    required this.id,
    required this.name,
    required this.aim,
    required this.steps,
    required this.conclusion,
  });

  final String id;
  final String name;
  final String aim;
  final List<PracticalStep> steps;
  final String conclusion;

  /// Index of the first unfinished step, or -1 when all are done.
  int firstOpen(StepCtx c) {
    for (var i = 0; i < steps.length; i++) {
      if (!steps[i].done(c)) return i;
    }
    return -1;
  }
}

final practicals = <Practical>[
  Practical(
    id: 'h2',
    name: 'Which gas does magnesium give with acid?',
    aim: 'Identify the gas made when magnesium reacts with dilute '
        'hydrochloric acid.',
    steps: [
      PracticalStep('Pour hydrochloric acid into the beaker', (c) => c.poured('hcl')),
      PracticalStep('Add magnesium ribbon', (c) => c.poured('mg')),
      PracticalStep('Observe effervescence (bubbles)', (c) => c.flags.bubbles),
      PracticalStep('Test the gas with a burning splint',
          (c) => c.tested('splint', 'squeaky pop')),
    ],
    conclusion: 'A squeaky pop shows the gas is hydrogen. '
        'Mg + 2HCl → MgCl₂ + H₂',
  ),
  Practical(
    id: 'co2',
    name: 'Test for carbon dioxide',
    aim: 'Show that marble chips (calcium carbonate) give carbon dioxide '
        'with acid.',
    steps: [
      PracticalStep('Pour hydrochloric acid into the beaker', (c) => c.poured('hcl')),
      PracticalStep('Add marble chips', (c) => c.poured('caco3')),
      PracticalStep('Observe effervescence', (c) => c.flags.bubbles),
      PracticalStep('Test the gas with limewater',
          (c) => c.tested('limewater', 'milky')),
    ],
    conclusion: 'Limewater turns milky, so the gas is carbon dioxide. '
        'CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂',
  ),
  Practical(
    id: 'neut',
    name: 'Neutralise an alkali',
    aim: 'Use an indicator to see when an acid exactly neutralises an '
        'alkali, and notice the temperature.',
    steps: [
      PracticalStep('Pour sodium hydroxide into the beaker', (c) => c.poured('naoh')),
      PracticalStep('Add phenolphthalein indicator', (c) => c.poured('phth')),
      PracticalStep('See the solution turn pink (alkaline)', (c) => c.flags.pink),
      PracticalStep('Add hydrochloric acid until the pink disappears',
          (c) => c.flags.neutral),
      PracticalStep('Notice the temperature rise (exothermic)', (c) => c.flags.warm),
    ],
    conclusion: 'Acid + alkali → salt + water. The pink colour disappears at '
        'neutral, and heat is given out.',
  ),
  Practical(
    id: 'ppt',
    name: 'Make a precipitate',
    aim: 'Mix two solutions to form an insoluble solid.',
    steps: [
      PracticalStep('Pour copper(II) sulfate into the beaker', (c) => c.poured('cuso4')),
      PracticalStep('Add sodium hydroxide', (c) => c.poured('naoh')),
      PracticalStep('Observe the pale blue precipitate', (c) => c.flags.precip),
    ],
    conclusion: 'Cu²⁺ + 2OH⁻ → Cu(OH)₂, a pale blue precipitate (a test for '
        'copper(II) ions).',
  ),
  Practical(
    id: 'disp',
    name: 'Displacement reaction',
    aim: 'Show that magnesium is more reactive than copper.',
    steps: [
      PracticalStep('Pour copper(II) sulfate into the beaker', (c) => c.poured('cuso4')),
      PracticalStep('Add magnesium ribbon', (c) => c.poured('mg')),
      PracticalStep('Observe a reddish-brown copper coating', (c) => c.flags.copper),
    ],
    conclusion: 'Magnesium displaces copper. Mg + CuSO₄ → MgSO₄ + Cu, so Mg '
        'is more reactive.',
  ),
];

Practical? practicalById(String? id) {
  for (final p in practicals) {
    if (p.id == id) return p;
  }
  return null;
}
