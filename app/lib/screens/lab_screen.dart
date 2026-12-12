import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart' show Ticker;
import 'package:flutter/services.dart';

import '../bench/bench_painter.dart';
import '../bench/instruments_card.dart';
import '../engine/chem_engine.dart';
import '../engine/events.dart';
import '../engine/instruments.dart';
import '../engine/inventory.dart';
import '../engine/lab_data.dart';
import '../engine/lab_session.dart';
import '../engine/practicals.dart';
import '../storage/lab_store.dart';
import '../theme.dart';

/// EduLabs Chemistry Bench, mobile app. Same science and practicals as the
/// web bench; runs fully offline and keeps sessions on the phone.
class LabHomeScreen extends StatefulWidget {
  const LabHomeScreen({super.key});

  @override
  State<LabHomeScreen> createState() => _LabHomeScreenState();
}

class _LabHomeScreenState extends State<LabHomeScreen> {
  int _tab = 0; // 0 bench, 1 my lab work
  List<LabSession> _history = const [];

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    final h = await LabStore().all();
    if (mounted) setState(() => _history = h);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('EduLabs', style: TextStyle(fontWeight: FontWeight.w800)),
            Text('Chemistry bench · practical skills',
                style: TextStyle(fontSize: 12, color: Colors.white70)),
          ],
        ),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: SizedBox(
              width: double.infinity,
              child: SegmentedButton<int>(
                segments: const [
                  ButtonSegment(value: 0, icon: Icon(Icons.science_outlined), label: Text('Bench')),
                  ButtonSegment(value: 1, icon: Icon(Icons.assignment_outlined), label: Text('My lab work')),
                ],
                selected: {_tab},
                onSelectionChanged: (s) {
                  setState(() => _tab = s.first);
                  if (_tab == 1) _reload();
                },
              ),
            ),
          ),
          Expanded(
            // IndexedStack keeps the bench alive while you look at past work;
            // TickerMode pauses the simulation clock while it is hidden.
            child: IndexedStack(
              index: _tab,
              children: [
                TickerMode(enabled: _tab == 0, child: _LabBench(onSaved: _reload)),
                _LabWorkList(sessions: _history, onChanged: _reload),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Bench
// ---------------------------------------------------------------------------

class _LabBench extends StatefulWidget {
  const _LabBench({required this.onSaved});

  final VoidCallback onSaved;

  @override
  State<_LabBench> createState() => _LabBenchState();
}

class _LabBenchState extends State<_LabBench>
    with SingleTickerProviderStateMixin {
  static const _simDt = 0.05;

  late final Ticker _ticker;
  final BenchScene _scene = BenchScene();
  final TextEditingController _notebook = TextEditingController();
  final TextEditingController _name = TextEditingController();
  final LabStore _store = LabStore();
  final List<Vessel> _undo = [];

  /// Stage 6: the ticked event stream, saved with the session so it can be
  /// replayed exactly as it ran (mirror of the web Recorder's `eventLog`).
  final EventLog _eventLog = EventLog();

  Vessel _vessel = Vessel();
  late LabSession _session;
  Duration _last = Duration.zero;
  double _acc = 0, _uiAcc = 0, _t = 0;
  String? _selected;
  bool _busy = false;
  String _practicalId = '';
  TaskFlags _flags = TaskFlags();
  bool _practicalDone = false;
  LabReadings _r = readings(Vessel());
  Inventory? _inventory;
  bool _burnerOn = false;

  /// This session's measuring instruments (seeded, so the session can be replayed).
  final InstrumentSet _instruments =
      InstrumentSet(DateTime.now().millisecondsSinceEpoch % 1000000);

  @override
  void initState() {
    super.initState();
    _session = _newSession();
    _log('instruments', {'seed': _instruments.seed});
    _ticker = createTicker(_onTick)..start();
    rootBundle.loadString(Inventory.assetPath).then((src) {
      if (mounted) setState(() => _inventory = Inventory.fromJsonString(src));
    });
    _store.learnerName().then((n) {
      if (!mounted) return;
      _name.text = n;
      _session.learnerName = n;
    });
  }

  @override
  void dispose() {
    _ticker.dispose();
    _scene.dispose();
    _notebook.dispose();
    _name.dispose();
    super.dispose();
  }

  LabSession _newSession() => LabSession(
        id: 'LAB-${DateTime.now().millisecondsSinceEpoch}',
        learnerName: _name.text.trim(),
        startedAt: DateTime.now().toUtc().toIso8601String(),
      );

  void _log(String type, [Map<String, dynamic> detail = const {}]) =>
      _session.events.add(LabEvent(_t, type, detail));

  void _onTick(Duration elapsed) {
    final dt = math.min(.1, (elapsed - _last).inMicroseconds / 1e6);
    _last = elapsed;
    _acc += dt;
    while (_acc >= _simDt) {
      _t += _simDt;
      step(_vessel, _simDt, _t);
      _eventLog.capture(_vessel, (_t / _simDt).round());
      _acc -= _simDt;
    }
    final r = readings(_vessel);
    _scene.tick(dt, r);
    _uiAcc += dt;
    if (_uiAcc >= .25) {
      _uiAcc = 0;
      _updateFlags(r);
      if (mounted) setState(() => _r = r);
    }
  }

  void _updateFlags(LabReadings r) {
    if (_practicalId.isEmpty) return;
    if (r.bubbleRate > 0) _flags.bubbles = true;
    if (r.colourLabel.contains('pink')) _flags.pink = true;
    if (_flags.pink &&
        _vessel.indicators.contains('phenolphthalein') &&
        r.hasLiquid &&
        r.colourLabel.startsWith('colourless')) {
      _flags.neutral = true;
    }
    if (r.tempC >= 27) _flags.warm = true;
    if (r.precipitate > 1e-5) _flags.precip = true;
    if (r.cu > 1e-4) _flags.copper = true;
    if (_vessel.indicators.contains('methyl-orange') &&
        r.hasLiquid &&
        (r.colourLabel.startsWith('orange') || r.colourLabel.startsWith('red'))) {
      _flags.moEnd = true;
    }
    final p = practicalById(_practicalId);
    if (p != null && !_practicalDone && p.firstOpen(StepCtx(_flags, _session.events)) < 0) {
      _practicalDone = true;
      _vessel.note(_t, 'Practical complete! ${p.conclusion}', kind: ObsKind.test);
      _log('practical-complete', {'id': p.id});
    }
  }

  String _flameWarning(LabItem item) =>
      '${item.name} is highly flammable (GHS02). P210: keep away from heat, '
      'sparks and open flames. Turn the Bunsen burner off before you open it.';

  /// Stockroom bottle currently fetched to the bench, if any.
  String? _stockOut;

  void _select(LabItem it) {
    if (it.stock && _stockOut != it.id) {
      _stockOut = it.id;
      _log('fetch-stock', {'item': it.id, 'chemId': it.chemId});
    }
    setState(() => _selected = it.id);
    _log('select', {'item': it.id});
    if (_burnerOn && (_inventory?.isFlammable(it) ?? false)) {
      _vessel.note(_t, _flameWarning(it), kind: ObsKind.warning);
    }
  }

  void _toggleBurner(bool on) {
    setState(() {
      _burnerOn = on;
      _scene.burnerOn = on;
      _log('burner', {'on': on});
      final item = labItemById(_selected ?? '');
      if (!on) {
        _vessel.note(_t, 'Bunsen burner turned off at the gas tap.', kind: ObsKind.info);
      } else if (item != null && (_inventory?.isFlammable(item) ?? false)) {
        _vessel.note(_t, 'Burner lit while ${item.name} is out. ${_flameWarning(item)}',
            kind: ObsKind.warning);
      } else {
        _vessel.note(
            _t,
            'Bunsen burner lit: blue roaring flame. Keep flammable bottles '
            '(flame pictogram) away while it burns.',
            kind: ObsKind.info);
      }
    });
  }

  Future<void> _add() async {
    final item = labItemById(_selected ?? '');
    if (item == null || _busy) return;
    if (_burnerOn && (_inventory?.isFlammable(item) ?? false)) {
      // Flame rule: block the pour and record a safety slip, as a teacher would.
      setState(() {
        _session.safetySlips++;
        _vessel.note(_t, 'Stopped: ${_flameWarning(item)}', kind: ObsKind.warning);
        _log('flame-rule', {'item': item.id, 'blocked': true});
      });
      return;
    }
    _undo.add(_vessel.copy());
    if (_undo.length > 30) _undo.removeAt(0);
    setState(() => _busy = true);
    _scene
      ..pourColor = Color(item.color)
      ..pourIsSolid = item.kind == ItemKind.solid;
    for (var i = 1; i <= 12; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 60));
      if (!mounted) return;
      _scene.pour = i / 12;
      if (i == 8) {
        final mass = _inventory?.portionMassG(item);
        final ok = addItem(_vessel, item, _t,
            shown: mass == null
                ? null
                : '${_instruments.balance.reading(mass)!.toStringAsFixed(2)} g on the balance');
        _log(ok ? 'pour' : 'warning',
            {'item': item.id, 'volumeMl': item.volumeMl, 'accepted': ok});
        if (!ok) {
          _undo.removeLast();
        } else {
          _checkPpe(item);
        }
      }
    }
    _scene.pour = null;
    if (mounted) setState(() => _busy = false);
  }

  void _checkPpe(LabItem item) {
    final hazard = item.hazard;
    if (hazard == null) return;
    if (_session.ppe['goggles'] != true) {
      _session.safetySlips++;
      _vessel.note(
          _t,
          'Safety: you handled ${item.name} without goggles. In a real lab, '
          'put goggles on before opening any bottle.',
          kind: ObsKind.warning);
      _log('ppe-missing', {'item': item.id, 'missing': 'goggles'});
    } else if (hazard.contains('Corrosive') && _session.ppe['gloves'] != true) {
      _vessel.note(_t, 'Tip: gloves protect your skin from corrosive ${item.name}.',
          kind: ObsKind.info);
    }
  }

  void _test(GasTest kind) {
    final result = gasTest(_vessel, kind, _t);
    _log('test', {'test': kind.name, 'result': result});
    setState(() => _r = readings(_vessel));
  }

  void _undoStep() {
    if (_busy || _undo.isEmpty) return;
    setState(() {
      _vessel = _undo.removeLast();
      _vessel.note(_t, 'Last step undone. Practice mode: mistakes are how you learn.',
          kind: ObsKind.info);
      _log('undo');
      _r = readings(_vessel);
    });
  }

  void _newBeaker() {
    if (_busy) return;
    setState(() {
      if (_vessel.volumeMl > 0 || _vessel.hasSolids) _undo.add(_vessel.copy());
      final emptied = _vessel.volumeMl > 0 || _vessel.hasSolids;
      _vessel = Vessel();
      if (emptied) {
        _vessel.note(
            _t,
            'Beaker emptied into the labelled waste container (never down the '
            'sink for metal salts). Fresh beaker ready.',
            kind: ObsKind.info);
      }
      _log('reset');
      _r = readings(_vessel);
    });
  }

  void _choosePractical(String id) {
    setState(() {
      _practicalId = id;
      _session.practicalId = id;
      _flags = TaskFlags();
      _practicalDone = false;
      _log('practical', {'id': id});
      if (id.isNotEmpty && _vessel.volumeMl > 0) {
        _vessel.note(_t, 'Tip: start this practical with a new beaker.', kind: ObsKind.info);
      }
    });
  }

  void _snack(String msg, {bool error = false}) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        content: Text(msg),
        backgroundColor: error ? LabColors.warn : null,
      ));
  }

  void _fillSession() {
    _session
      ..learnerName = _name.text.trim()
      ..notebook = _notebook.text
      ..completed = _practicalDone
      ..observations
          .replaceRange(0, _session.observations.length, _vessel.observations)
      ..eventLog
          .replaceRange(0, _session.eventLog.length, _eventLog.ticks);
  }

  Future<void> _save({required bool finish}) async {
    if (finish) {
      final ok = await showDialog<bool>(
            context: context,
            builder: (c) => AlertDialog(
              title: const Text('Finish this practical?'),
              content: const Text('The session is saved with every step, '
                  'observation and your notebook, then locked so it can\'t be '
                  'changed. You can still copy the report afterwards.'),
              actions: [
                TextButton(
                    onPressed: () => Navigator.pop(c, false),
                    child: const Text('Keep working')),
                FilledButton(
                    onPressed: () => Navigator.pop(c, true),
                    child: const Text('Finish')),
              ],
            ),
          ) ??
          false;
      if (!ok || !mounted) return;
    }
    _fillSession();
    if (finish) _session.finishedAt = DateTime.now().toUtc().toIso8601String();
    await _store.setLearnerName(_name.text);
    final saved = await _store.save(_session);
    if (!mounted) return;
    if (!saved) {
      _snack('This session is already finished.', error: true);
      return;
    }
    widget.onSaved();
    if (finish) {
      _snack('Practical finished. Find it under My lab work.');
      setState(() {
        _session = _newSession();
        _vessel = Vessel();
        _undo.clear();
        _notebook.clear();
        _practicalId = '';
        _flags = TaskFlags();
        _practicalDone = false;
        _r = readings(_vessel);
      });
    } else {
      _snack('Draft saved on this phone.');
    }
  }

  Future<void> _copyReport() async {
    _fillSession();
    final p = practicalById(_practicalId);
    await Clipboard.setData(
        ClipboardData(text: labReport(_session, practicalName: p?.name ?? 'Free practice')));
    if (mounted) _snack('Lab report copied. Paste it into WhatsApp or email.');
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final wide = c.maxWidth >= 900;
      final bench = Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: ColoredBox(
            color: const Color(0xFFE3ECF3),
            child: CustomPaint(
              painter: BenchPainter(_scene),
              child: const SizedBox.expand(),
            ),
          ),
        ),
      );
      final panel = <Widget>[
        _safetyCard(),
        _practicalCard(),
        _reagentCard(),
        _instrumentsCard(),
        _readingsCard(),
        _testsCard(),
        _observationsCard(),
        _notebookCard(),
        _actionsCard(),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
          child: Text(
            'Level 1 simulation for school chemistry. Reactions await '
            'chemistry-teacher verification. A simulation is practice, not a '
            'replacement for real lab work.',
            style: TextStyle(fontSize: 12, color: LabColors.muted),
          ),
        ),
      ];
      if (wide) {
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Padding(
                padding: const EdgeInsets.only(top: 12, bottom: 12),
                child: bench,
              ),
            ),
            SizedBox(
              width: math.min(400.0, c.maxWidth * .42),
              child: ListView(padding: const EdgeInsets.only(top: 6), children: panel),
            ),
          ],
        );
      }
      return ListView(
        padding: const EdgeInsets.only(top: 12),
        children: [
          SizedBox(height: math.max(220.0, math.min(320.0, c.maxWidth * .7)), child: bench),
          const SizedBox(height: 8),
          ...panel,
        ],
      );
    });
  }

  Widget _card(String title, List<Widget> children) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
        child: Card(
          margin: EdgeInsets.zero,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title,
                    style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: LabColors.ink)),
                const SizedBox(height: 8),
                ...children,
              ],
            ),
          ),
        ),
      );

  Widget _safetyCard() {
    const ppe = {'goggles': '🥽 Goggles', 'coat': '🥼 Lab coat', 'gloves': '🧤 Gloves'};
    final ready = ppe.keys.every((k) => _session.ppe[k] == true);
    return _card('Safety first', [
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final e in ppe.entries)
          FilterChip(
            label: Text(e.value),
            selected: _session.ppe[e.key] == true,
            onSelected: (on) => setState(() {
              _session.ppe[e.key] = on;
              _log('ppe', {'item': e.key, 'on': on});
            }),
          ),
      ]),
      const SizedBox(height: 6),
      FilterChip(
        avatar: Icon(Icons.local_fire_department,
            size: 18, color: _burnerOn ? const Color(0xFF2F6FE0) : LabColors.muted),
        label: Text(_burnerOn ? 'Bunsen burner: lit' : 'Bunsen burner: off'),
        selected: _burnerOn,
        onSelected: _busy ? null : _toggleBurner,
      ),
      const SizedBox(height: 6),
      Text(
        ready
            ? 'Dressed for the lab. Safety slips: ${_session.safetySlips}'
            : 'Put on your PPE before handling chemicals. '
                'Safety slips: ${_session.safetySlips}',
        style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: ready ? LabColors.ok : LabColors.warn),
      ),
    ]);
  }

  Widget _practicalCard() {
    final p = practicalById(_practicalId);
    final ctx = StepCtx(_flags, _session.events);
    final open = p?.firstOpen(ctx) ?? -1;
    return _card('Practical', [
      DropdownButtonFormField<String>(
        key: ValueKey('practical-${_session.id}'),
        initialValue: _practicalId,
        isExpanded: true,
        decoration: const InputDecoration(isDense: true, border: OutlineInputBorder()),
        items: [
          const DropdownMenuItem(value: '', child: Text('Free practice')),
          for (final pr in practicals)
            DropdownMenuItem(value: pr.id, child: Text(pr.name, overflow: TextOverflow.ellipsis)),
        ],
        onChanged: _busy ? null : (v) => _choosePractical(v ?? ''),
      ),
      const SizedBox(height: 8),
      if (p == null)
        Text('Mix anything on the shelf, or pick a practical for step-by-step '
            'guidance.', style: TextStyle(fontSize: 13, color: LabColors.muted))
      else ...[
        Text('Aim: ${p.aim}', style: const TextStyle(fontSize: 13)),
        const SizedBox(height: 6),
        for (var i = 0; i < p.steps.length; i++)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 2),
            child: Row(children: [
              Icon(
                p.steps[i].done(ctx)
                    ? Icons.check_circle
                    : (i == open ? Icons.arrow_right_alt : Icons.radio_button_unchecked),
                size: 18,
                color: p.steps[i].done(ctx)
                    ? LabColors.ok
                    : (i == open ? LabColors.accent : LabColors.muted),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(p.steps[i].label,
                    style: TextStyle(
                        fontSize: 13,
                        fontWeight: i == open ? FontWeight.w700 : FontWeight.w400)),
              ),
            ]),
          ),
        if (open < 0)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text('✅ ${p.conclusion}',
                style: TextStyle(fontSize: 13, color: LabColors.ok)),
          ),
      ],
    ]);
  }

  /// Stockroom: the rest of the inventory, grouped by category with a search
  /// box. Picking a bottle fetches it to the bench and selects it.
  Future<void> _openStockroom() async {
    final picked = await showModalBottomSheet<LabItem>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => _Stockroom(
        items: [for (final i in labItems) if (i.stock) i],
        inventory: _inventory,
        selectedId: _selected,
      ),
    );
    if (picked != null && mounted) _select(picked);
  }

  Widget _reagentCard() {
    final item = labItemById(_selected ?? '');
    final amount = item == null
        ? ''
        : item.kind == ItemKind.solid
            ? 'one portion'
            : item.kind == ItemKind.indicator
                ? '${math.max(1, (item.volumeMl / 0.05).round())} drops'
                : '${item.volumeMl.round()} mL';
    final rec = _inventory?.forItem(item);
    return _card('Reagents', [
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final it in labItems)
          // Stockroom bottles only show here once fetched to the bench.
          if (!it.stock || it.id == _stockOut)
            ChoiceChip(
              avatar: CircleAvatar(backgroundColor: Color(it.color), radius: 7),
              label: Text(it.label),
              selected: _selected == it.id,
              onSelected: _busy ? null : (_) => _select(it),
            ),
        ActionChip(
          avatar: const Icon(Icons.inventory_2_outlined, size: 18),
          label: Text('Stockroom (${labItems.where((i) => i.stock).length})'),
          onPressed: _busy ? null : _openStockroom,
        ),
      ]),
      if (item != null) ...[
        const SizedBox(height: 8),
        Text('${item.name}  ·  ${item.formula}',
            style: const TextStyle(fontWeight: FontWeight.w600)),
        if (rec != null)
          _SafetySheet(rec)
        else if (item.hazard != null)
          Text('⚠ ${item.hazard}',
              style: TextStyle(fontSize: 12, color: LabColors.warn)),
      ],
      const SizedBox(height: 8),
      SizedBox(
        width: double.infinity,
        child: FilledButton.icon(
          onPressed: item == null || _busy ? null : _add,
          icon: const Icon(Icons.science_outlined),
          label: Text(item == null ? 'Choose a reagent' : 'Add $amount to beaker'),
        ),
      ),
    ]);
  }

  String _thermometerText() {
    final th = _instruments.thermometer.reading(_r.tempC);
    return th == null ? 'off the scale' : '${th.toStringAsFixed(1)} °C';
  }

  /// Adds a measured volume from the pipette, cylinder or burette.
  bool _deliver(LabItem item, double trueCm3, Delivery how, String? shown) {
    if (_burnerOn && (_inventory?.isFlammable(item) ?? false)) {
      setState(() {
        _session.safetySlips++;
        _vessel.note(_t, 'Stopped: ${_flameWarning(item)}', kind: ObsKind.warning);
        _log('flame-rule', {'item': item.id, 'blocked': true});
      });
      return false;
    }
    final quiet = how == Delivery.burette;
    if (!quiet) {
      _undo.add(_vessel.copy());
      if (_undo.length > 30) _undo.removeAt(0);
    }
    final ok = addVolume(_vessel, item, trueCm3, _t, shown: shown, quiet: quiet);
    if (!quiet) {
      if (!ok) {
        _undo.removeLast();
      } else {
        _checkPpe(item);
      }
    }
    setState(() {});
    return ok;
  }

  Widget _instrumentsCard() => _card('Measuring instruments (Class B glassware)', [
        InstrumentsCard(
          set: _instruments,
          selected: labItemById(_selected ?? ''),
          deliver: _deliver,
          log: _log,
          note: (text) => setState(
              () => _vessel.note(_t, text, kind: ObsKind.info)),
        ),
      ]);

  Widget _readingsCard() {
    Widget tile(String k, String v) => Container(
          width: 150,
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: LabColors.tile,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(k, style: TextStyle(fontSize: 11, color: LabColors.muted)),
            const SizedBox(height: 2),
            Text(v,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontWeight: FontWeight.w700, color: LabColors.brand)),
          ]),
        );
    return _card('Readings', [
      Wrap(spacing: 6, runSpacing: 6, children: [
        tile('Volume', '${_r.volumeMl.toStringAsFixed(1)} mL'),
        tile('Thermometer', _thermometerText()),
        // pH is NaN when the beaker holds a substance the engine does not model yet.
        tile('pH meter', !_r.hasLiquid ? '–' : _r.pH.isNaN ? 'not modelled' : _r.pH.toStringAsFixed(1)),
        tile('Colour', _r.hasLiquid ? _r.colourLabel : 'empty'),
        tile('Gas given off', _r.bubbleRate > 0 ? 'yes, bubbling' : 'none'),
      ]),
    ]);
  }

  Widget _testsCard() => _card('Test the gas', [
        Wrap(spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(
            onPressed: () => _test(GasTest.splint),
            icon: const Icon(Icons.local_fire_department_outlined),
            label: const Text('Burning splint'),
          ),
          OutlinedButton.icon(
            onPressed: () => _test(GasTest.limewater),
            icon: const Icon(Icons.opacity),
            label: const Text('Limewater'),
          ),
        ]),
      ]);

  Widget _observationsCard() {
    final latest = _vessel.observations.reversed.take(12).toList();
    Color tint(ObsKind k) => switch (k) {
          ObsKind.warning => LabColors.warn,
          ObsKind.test => LabColors.test,
          ObsKind.info => LabColors.muted,
          ObsKind.observation => LabColors.ok,
        };
    return _card('Observations', [
      if (latest.isEmpty)
        Text('Nothing yet. Add a reagent to begin.',
            style: TextStyle(fontSize: 13, color: LabColors.muted)),
      for (final o in latest)
        InkWell(
          // Stage 6: every event is typed; tapping it shows the plain-English why.
          onTap: () => _showWhy(o),
          child: Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
            decoration: BoxDecoration(
              border: Border(left: BorderSide(color: tint(o.kind), width: 3)),
              color: LabColors.tile,
              borderRadius: BorderRadius.circular(6),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${o.t.toStringAsFixed(0)}s  ${o.text}',
                    style: const TextStyle(fontSize: 13)),
                Text('why?', style: TextStyle(fontSize: 11, color: LabColors.muted)),
              ],
            ),
          ),
        ),
    ]);
  }

  /// Plain-English explanation of a typed event (Stage 6), with its rule id.
  void _showWhy(LabObservation o) {
    final body = explain(o);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Why?'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(o.text),
              const SizedBox(height: 10),
              Text(body, style: TextStyle(color: LabColors.muted)),
              if (o.ruleId.isNotEmpty) ...[
                const SizedBox(height: 10),
                Text('rule: ${o.ruleId}  ·  type: ${o.type}',
                    style: TextStyle(fontSize: 11, color: LabColors.muted)),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Close')),
        ],
      ),
    );
  }

  Widget _notebookCard() => _card('Lab notebook', [
        TextField(
          controller: _notebook,
          minLines: 3,
          maxLines: 6,
          decoration: const InputDecoration(
            hintText: 'Write what you see: colour changes, bubbles, '
                'temperature, your conclusion…',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 6),
        TextButton.icon(
          onPressed: () {
            final last = _vessel.observations.reversed
                .where((o) => o.kind == ObsKind.observation || o.kind == ObsKind.test)
                .firstOrNull;
            if (last == null) return;
            final sep = _notebook.text.isEmpty || _notebook.text.endsWith('\n') ? '' : '\n';
            _notebook.text = '${_notebook.text}$sep[${last.t.toStringAsFixed(0)}s] ${last.text}\n';
          },
          icon: const Icon(Icons.add),
          label: const Text('Add latest observation'),
        ),
      ]);

  Widget _actionsCard() => _card('Finish', [
        TextField(
          controller: _name,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            isDense: true,
            labelText: 'Your name (for the report)',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        Wrap(spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(
            onPressed: _undo.isEmpty || _busy ? null : _undoStep,
            icon: const Icon(Icons.undo),
            label: const Text('Undo'),
          ),
          OutlinedButton.icon(
            onPressed: _busy ? null : _newBeaker,
            icon: const Icon(Icons.delete_sweep_outlined),
            label: const Text('Dispose & new beaker'),
          ),
          OutlinedButton.icon(
            onPressed: _busy ? null : () => _save(finish: false),
            icon: const Icon(Icons.save_outlined),
            label: const Text('Save draft'),
          ),
          OutlinedButton.icon(
            onPressed: _session.events.isEmpty ? null : _copyReport,
            icon: const Icon(Icons.copy_all_outlined),
            label: const Text('Copy report'),
          ),
          FilledButton.icon(
            onPressed: _busy || _session.events.isEmpty ? null : () => _save(finish: true),
            icon: const Icon(Icons.flag_outlined),
            label: const Text('Finish'),
          ),
        ]),
      ]);
}

// ---------------------------------------------------------------------------
// My lab work
// ---------------------------------------------------------------------------

class _LabWorkList extends StatelessWidget {
  const _LabWorkList({required this.sessions, required this.onChanged});

  final List<LabSession> sessions;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    if (sessions.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.science_outlined, size: 48, color: LabColors.muted),
            SizedBox(height: 12),
            Text('No lab work yet',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            SizedBox(height: 4),
            Text('Do a practical on the bench, then save a draft or finish it.',
                textAlign: TextAlign.center, style: TextStyle(color: LabColors.muted)),
          ]),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      itemCount: sessions.length,
      itemBuilder: (context, i) {
        final s = sessions[i];
        final p = practicalById(s.practicalId);
        final date = s.startedAt.length >= 10 ? s.startedAt.substring(0, 10) : s.startedAt;
        return Card(
          margin: const EdgeInsets.only(bottom: 8),
          child: ListTile(
            leading: Icon(
              s.completed ? Icons.verified_outlined : Icons.science_outlined,
              color: s.completed ? LabColors.ok : LabColors.accent,
            ),
            title: Text(p?.name ?? 'Free practice',
                maxLines: 1, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              [date, '${s.events.length} actions', 'safety slips: ${s.safetySlips}']
                  .join(' · '),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: _Badge(finished: s.isFinished),
            onTap: () => _showDetail(context, s, p),
          ),
        );
      },
    );
  }

  void _showDetail(BuildContext context, LabSession s, Practical? p) {
    Widget section(String t) => Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 6),
          child: Text(t,
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: LabColors.brand)),
        );
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheet) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: .8,
        builder: (sheet, scroll) => ListView(
          controller: scroll,
          padding: const EdgeInsets.all(16),
          children: [
            Text(p?.name ?? 'Free practice',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            Text([
              if (s.learnerName.isNotEmpty) s.learnerName,
              s.completed ? 'all steps completed' : 'steps not completed',
              'PPE: ${s.ppe.entries.where((e) => e.value).map((e) => e.key).join(', ').ifEmpty('none')}',
            ].join(' · ')),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              FilledButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(
                      text: labReport(s, practicalName: p?.name ?? 'Free practice')));
                  if (sheet.mounted) {
                    ScaffoldMessenger.of(sheet).showSnackBar(const SnackBar(
                        content: Text('Lab report copied. Paste it into WhatsApp or email.')));
                  }
                },
                icon: const Icon(Icons.copy_all_outlined),
                label: const Text('Copy report'),
              ),
              OutlinedButton.icon(
                onPressed: () async {
                  final ok = await showDialog<bool>(
                        context: sheet,
                        builder: (c) => AlertDialog(
                          title: const Text('Delete this session?'),
                          content: const Text('It is removed from this phone and can\'t be recovered.'),
                          actions: [
                            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
                            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete')),
                          ],
                        ),
                      ) ??
                      false;
                  if (!ok) return;
                  await LabStore().delete(s.id);
                  onChanged();
                  if (sheet.mounted) Navigator.pop(sheet);
                },
                icon: const Icon(Icons.delete_outline),
                label: const Text('Delete'),
              ),
            ]),
            section('Notebook'),
            Text(s.notebook.isEmpty ? '(empty)' : s.notebook),
            section('Observations'),
            for (final o in s.observations)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Text('${o.t.toStringAsFixed(0)}s  ${o.text}',
                    style: const TextStyle(fontSize: 13)),
              ),
            section('Bench actions'),
            for (final e in s.events)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Text(
                    '${e.t.toStringAsFixed(1)}s  ${e.type}  '
                    '${e.detail.entries.map((d) => '${d.key}: ${d.value}').join(', ')}',
                    style: const TextStyle(fontSize: 12, fontFamily: 'monospace')),
              ),
          ],
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.finished});

  final bool finished;

  @override
  Widget build(BuildContext context) {
    final c = finished ? LabColors.ok : LabColors.warn;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: c.withValues(alpha: .1),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(finished ? 'Finished' : 'Draft',
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: c)),
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}


/// GHS label summary and full safety sheet for an inventory bottle.
/// One property row: name, value, its basis, and a trust badge.
class _PropertyTile extends StatelessWidget {
  const _PropertyTile(this.p);

  final PropertyRow p;

  static const _badge = {
    PropStatus.sourced: (Color(0xFFDCFCE7), Color(0xFF14532D)),
    PropStatus.estimate: (Color(0xFFFEF3C7), Color(0xFF78350F)),
    PropStatus.unverified: (Color(0xFFF1F5F9), Color(0xFF334155)),
  };

  @override
  Widget build(BuildContext context) {
    final colors = _badge[p.status];
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(border: Border(top: BorderSide(color: LabColors.line))),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 104,
            child: Text(p.name, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(p.value, style: const TextStyle(fontSize: 12.5)),
                if (p.basis != null)
                  Text(p.basis!, style: TextStyle(fontSize: 11.5, color: LabColors.muted)),
              ],
            ),
          ),
          if (colors != null)
            Semantics(
              label: 'Status: ${p.status.label}',
              child: Container(
                margin: const EdgeInsets.only(left: 6),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(color: colors.$1, borderRadius: BorderRadius.circular(999)),
                child: Text(p.status.label,
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: colors.$2)),
              ),
            ),
        ],
      ),
    );
  }
}

class _Stockroom extends StatefulWidget {
  const _Stockroom({required this.items, required this.inventory, required this.selectedId});

  final List<LabItem> items;
  final Inventory? inventory;
  final String? selectedId;

  @override
  State<_Stockroom> createState() => _StockroomState();
}

class _StockroomState extends State<_Stockroom> {
  String _q = '';

  String _haystack(LabItem it) {
    final r = widget.inventory?.forItem(it);
    return [it.name, it.label, it.formula, it.chemId ?? '', r?.name ?? '']
        .join(' ')
        .toLowerCase();
  }

  @override
  Widget build(BuildContext context) {
    final groups = <String, List<LabItem>>{};
    for (final it in widget.items) {
      if (_q.isNotEmpty && !_haystack(it).contains(_q)) continue;
      final cat = widget.inventory?.forItem(it)?.category ?? 'Other';
      groups.putIfAbsent(cat.isEmpty ? 'Other' : cat, () => []).add(it);
    }
    final cats = groups.keys.toList()..sort();
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, 0, 16, 16 + MediaQuery.of(context).viewInsets.bottom),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * .75),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Stockroom', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              TextField(
                decoration: const InputDecoration(
                  prefixIcon: Icon(Icons.search),
                  hintText: 'Search name, formula or CHEM number',
                  isDense: true,
                  border: OutlineInputBorder(),
                ),
                onChanged: (v) => setState(() => _q = v.trim().toLowerCase()),
              ),
              const SizedBox(height: 8),
              Flexible(
                child: cats.isEmpty
                    ? const Padding(padding: EdgeInsets.all(12), child: Text('No bottle matches.'))
                    : ListView(
                        shrinkWrap: true,
                        children: [
                          for (final cat in cats) ...[
                            Padding(
                              padding: const EdgeInsets.only(top: 8, bottom: 4),
                              child: Text(cat.toUpperCase(),
                                  style: TextStyle(fontSize: 12, letterSpacing: .5, color: LabColors.muted)),
                            ),
                            Wrap(spacing: 6, runSpacing: 6, children: [
                              for (final it in groups[cat]!)
                                ChoiceChip(
                                  avatar: CircleAvatar(backgroundColor: Color(it.color), radius: 7),
                                  label: Text(it.label),
                                  tooltip: '${it.name} (${it.chemId ?? ''})',
                                  selected: widget.selectedId == it.id,
                                  onSelected: (_) => Navigator.of(context).pop(it),
                                ),
                            ]),
                          ],
                        ],
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SafetySheet extends StatelessWidget {
  const _SafetySheet(this.r);

  final ChemicalRecord r;

  @override
  Widget build(BuildContext context) {
    const small = TextStyle(fontSize: 12.5);
    final danger = r.signalWord == 'Danger';
    Widget statements(List<Statement> list) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final st in list)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: '${st.code} ', style: const TextStyle(fontWeight: FontWeight.w700)),
                  TextSpan(text: st.text),
                ]), style: small),
              ),
          ],
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final p in r.pictograms)
              Semantics(
                label: 'GHS pictogram $p',
                child: Image.asset('assets/chemicals/pictograms/$p.png', width: 44, height: 44),
              ),
            if (r.signalWord != 'None')
              Text(r.signalWord.toUpperCase(),
                  style: TextStyle(
                      fontWeight: FontWeight.w800,
                      letterSpacing: .5,
                      color: danger ? const Color(0xFFB00020) : LabColors.ink)),
          ],
        ),
        if (r.hazards.isEmpty)
          Text('No GHS hazard classification at this concentration.',
              style: small.copyWith(color: LabColors.ok))
        else
          statements(r.hazards),
        const SizedBox(height: 4),
        Text('${r.concentration} · CAS ${r.cas} · ${r.containerType}, ${r.material}',
            style: small.copyWith(color: LabColors.muted)),
        Text('PPE: ${r.ppe.join(', ')}', style: small),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          onPressed: () => _showLabel(context, r),
          icon: const Icon(Icons.zoom_in),
          label: const Text('Read the bottle label'),
        ),
        Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            tilePadding: EdgeInsets.zero,
            childrenPadding: EdgeInsets.zero,
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            title: Text('Label and safety sheet (${r.id})',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: LabColors.accent)),
            children: [
              GestureDetector(
                onTap: () => _showLabel(context, r),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: Image.asset(r.labelAsset,
                      semanticLabel: 'Bottle label for ${r.name} (tap to enlarge)'),
                ),
              ),
              if (r.precautions.isNotEmpty) ...[
                const SizedBox(height: 6),
                const Text('Precautions', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                statements(r.precautions),
              ],
              const SizedBox(height: 6),
              Text('First aid. Eyes: ${r.firstAid['eyes']} Skin: ${r.firstAid['skin']} '
                  'Swallowed: ${r.firstAid['ingestion']}', style: small),
              Text('Keep away from: ${r.incompatibilities.join('; ')}', style: small),
              Text('Storage: ${r.storage}', style: small),
              Text('Disposal: ${r.disposal}', style: small),
              if (r.properties.isNotEmpty) ...[
                const SizedBox(height: 6),
                const Text('Properties', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                for (final p in r.properties) _PropertyTile(p),
              ],
              const SizedBox(height: 4),
              Text('Watch out for: ${r.mistakes.join('; ')}', style: small),
              Text('Educational label from a fictional supplier. ${r.basis}',
                  style: small.copyWith(color: LabColors.muted)),
              if (r.sources.isNotEmpty) ...[
                const SizedBox(height: 6),
                const Text('Sources', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                for (final (i, src) in r.sources.indexed)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: SelectableText.rich(
                      TextSpan(children: [
                        TextSpan(text: '${i + 1}. ${src.host}  ',
                            style: TextStyle(fontWeight: FontWeight.w600, color: LabColors.accent)),
                        TextSpan(text: src.url, style: TextStyle(color: LabColors.muted)),
                      ]),
                      style: const TextStyle(fontSize: 11.5),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}


/// Full-screen label viewer: pinch to zoom up to 8× on the 4096 px label.
void _showLabel(BuildContext context, ChemicalRecord r) {
  showDialog<void>(
    context: context,
    barrierColor: const Color(0xEB0A1018),
    builder: (ctx) => Dialog.fullscreen(
      backgroundColor: const Color(0xFF0A1018),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 8, 0),
            child: Row(
              children: [
                Expanded(
                  child: Text('${r.id} label · pinch to zoom, drag to move',
                      style: const TextStyle(color: Colors.white70, fontSize: 13)),
                ),
                IconButton(
                  tooltip: 'Close',
                  onPressed: () => Navigator.pop(ctx),
                  icon: const Icon(Icons.close, color: Colors.white),
                ),
              ],
            ),
          ),
          Expanded(
            child: InteractiveViewer(
              minScale: 1,
              maxScale: 8,
              constrained: true,
              boundaryMargin: const EdgeInsets.all(80),
              child: Center(
                child: Image.asset(
                  r.labelAsset,
                  filterQuality: FilterQuality.high,
                  semanticLabel: 'Bottle label for ${r.name}',
                ),
              ),
            ),
          ),
        ],
      ),
    ),
  );
}
