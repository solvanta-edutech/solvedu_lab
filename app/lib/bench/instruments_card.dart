import 'package:flutter/material.dart';

import '../engine/instruments.dart';
import '../engine/lab_data.dart';
import '../theme.dart';

/// How a volume reached the flask.
enum Delivery { pipette, cylinder, burette }

/// Measuring instruments: pipette, measuring cylinder and burette (with a close-up of the
/// scale at the meniscus) and the titration results table. Mirror of src/ui/instruments.ts.
///
/// The learner never sees the true volumes, only the scale and their own readings.
class InstrumentsCard extends StatefulWidget {
  const InstrumentsCard({
    super.key,
    required this.set,
    required this.selected,
    required this.deliver,
    required this.log,
    required this.note,
  });

  final InstrumentSet set;
  final LabItem? selected;

  /// Adds a true volume of [item] to the flask; false if refused (e.g. overflow).
  final bool Function(LabItem item, double trueCm3, Delivery how, String? shown) deliver;
  final void Function(String type, Map<String, dynamic> detail) log;
  final void Function(String text) note;

  @override
  State<InstrumentsCard> createState() => _InstrumentsCardState();
}

class _InstrumentsCardState extends State<InstrumentsCard> {
  final _reading = TextEditingController();
  final _cylVol = TextEditingController(text: '20');
  final List<TitrationRow> _rows = [];
  int _pipette = 0;
  int _cylinder = 2;
  double? _pendingInitial;
  bool _rough = false;
  bool _announced = false;
  String _msg = '';

  Burette get _b => widget.set.burette;

  @override
  void dispose() {
    _reading.dispose();
    _cylVol.dispose();
    super.dispose();
  }

  LabItem? _liquid() {
    final item = widget.selected;
    if (item == null) {
      setState(() => _msg = 'Choose a reagent bottle first.');
      return null;
    }
    if (item.kind != ItemKind.liquid) {
      setState(() => _msg =
          '${item.name} is not a solution: use the bottle\'s own dropper or spatula.');
      return null;
    }
    return item;
  }

  void _pipetteIn() {
    final item = _liquid();
    if (item == null) return;
    final p = widget.set.pipettes[_pipette];
    if (widget.deliver(item, p.trueVolumeCm3, Delivery.pipette,
        '${p.spec.recordAs} cm³ by pipette')) {
      widget.log('pipette', {'item': item.id, 'nominal': p.spec.capacityCm3});
    }
  }

  void _measure() {
    final item = _liquid();
    if (item == null) return;
    final c = widget.set.cylinders[_cylinder];
    final target = double.tryParse(_cylVol.text.trim()) ?? 0;
    final err = c.validTarget(target);
    if (err != null) {
      setState(() => _msg = err);
      return;
    }
    final m = c.measure(target);
    final shown =
        '${_fmt(m.recorded)} cm³ by ${_fmt(c.spec.capacityCm3)} cm³ measuring cylinder';
    if (widget.deliver(item, m.trueCm3, Delivery.cylinder, shown)) {
      widget.log('cylinder',
          {'item': item.id, 'recorded': m.recorded, 'size': c.spec.capacityCm3});
    }
  }

  void _fill() {
    final item = _liquid();
    if (item == null) return;
    setState(() {
      _b.fill(item.id);
      _pendingInitial = null;
      _announced = false;
      _msg = 'Burette rinsed and filled with ${item.name}. '
          'Read the initial reading at eye level.';
    });
    widget.log('burette-fill', {'item': item.id});
  }

  void _fromBurette(double v, String how) {
    final item = labItemById(_b.itemId ?? '');
    if (item == null) {
      setState(() => _msg = 'Fill the burette first.');
      return;
    }
    if (v <= 0) {
      setState(() => _msg = 'The burette is empty: refill it before you go on.');
      return;
    }
    if (!_announced) {
      widget.note('Titrating with ${item.name} from the burette. '
          'Swirl the flask after each addition.');
      _announced = true;
    }
    widget.deliver(item, v, Delivery.burette, null);
    widget.log('burette-$how', {'item': item.id});
    setState(() {});
  }

  void _record(bool initial) {
    if (_b.itemId == null) {
      setState(() => _msg = 'Fill the burette first.');
      return;
    }
    final check = _b.checkReading(_reading.text);
    if (!check.ok) {
      widget.log('burette-misread',
          {'typed': _reading.text, 'which': initial ? 'initial' : 'final'});
      setState(() => _msg = check.message);
      return;
    }
    final value = check.value!;
    setState(() {
      if (initial) {
        _pendingInitial = value;
        _msg = 'Initial reading ${value.toStringAsFixed(2)} cm³ recorded. '
            'Now titrate to the end point.';
      } else if (_pendingInitial == null) {
        _msg = 'Record the initial reading before you start.';
        return;
      } else if (value <= _pendingInitial!) {
        _msg = 'The final reading must be larger than the initial reading.';
        return;
      } else {
        final row = TitrationRow(_pendingInitial!, value, rough: _rough);
        _rows.add(row);
        _pendingInitial = null;
        _rough = false;
        _msg = 'Titre ${row.titre.toStringAsFixed(2)} cm³ recorded.';
        widget.log('titre', {
          'initial': row.initial,
          'final': row.finalReading,
          'rough': row.rough,
          'titre': row.titre,
        });
      }
      _reading.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    final set = widget.set;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        DropdownButton<int>(
          value: _pipette,
          items: [
            for (var i = 0; i < set.pipettes.length; i++)
              DropdownMenuItem(
                  value: i,
                  child: Text('${_fmt(set.pipettes[i].spec.capacityCm3)} cm³ pipette')),
          ],
          onChanged: (v) => setState(() => _pipette = v ?? 0),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton(
              onPressed: _pipetteIn, child: const Text('Pipette into flask')),
        ),
      ]),
      Row(children: [
        DropdownButton<int>(
          value: _cylinder,
          items: [
            for (var i = 0; i < set.cylinders.length; i++)
              DropdownMenuItem(
                  value: i,
                  child: Text('${_fmt(set.cylinders[i].spec.capacityCm3)} cm³ '
                      '(±${_fmt(set.cylinders[i].spec.toleranceCm3)})')),
          ],
          onChanged: (v) => setState(() => _cylinder = v ?? 2),
        ),
        const SizedBox(width: 8),
        SizedBox(
          width: 64,
          child: TextField(
            controller: _cylVol,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: const InputDecoration(isDense: true, suffixText: 'cm³'),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton(onPressed: _measure, child: const Text('Measure & pour')),
        ),
      ]),
      const SizedBox(height: 8),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Semantics(
          label: 'Close-up of the burette scale at eye level',
          child: CustomPaint(
            size: const Size(110, 180),
            painter: BuretteScalePainter(
              scale: _b.itemId == null ? null : _b.scale,
              dark: _b.readsTop(),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            FilledButton(onPressed: _fill, child: const Text('Fill burette')),
            const SizedBox(height: 6),
            Row(children: [
              Expanded(
                child: OutlinedButton(
                    onPressed: () => _fromBurette(_b.run(1), 'run'),
                    child: const Text('Tap 1 s')),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: OutlinedButton(
                    onPressed: () => _fromBurette(_b.drop(), 'drop'),
                    child: const Text('1 drop')),
              ),
            ]),
            TextField(
              controller: _reading,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(
                  isDense: true, labelText: 'Burette reading / cm³', hintText: '0.00'),
            ),
            const SizedBox(height: 6),
            Row(children: [
              Expanded(
                child: OutlinedButton(
                    onPressed: () => _record(true), child: const Text('Initial')),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: OutlinedButton(
                    onPressed: () => _record(false), child: const Text('Final')),
              ),
            ]),
            CheckboxListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              value: _rough,
              onChanged: (v) => setState(() => _rough = v ?? false),
              title: const Text('Rough titration', style: TextStyle(fontSize: 12)),
            ),
            Text(
              _b.itemId == null
                  ? 'Empty. Choose a solution and press Fill.'
                  : _b.readsTop()
                      ? 'Dark solution: read the TOP of the meniscus.'
                      : 'Read the bottom of the meniscus, to the nearest 0.05 cm³.',
              style: TextStyle(fontSize: 11, color: LabColors.muted),
            ),
          ]),
        ),
      ]),
      if (_msg.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text(_msg, style: const TextStyle(fontSize: 12)),
        ),
      const SizedBox(height: 6),
      _table(),
      if (_rows.isNotEmpty)
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(
            onPressed: () => setState(() {
              _rows.clear();
              _pendingInitial = null;
            }),
            child: const Text('Clear results table'),
          ),
        ),
      Text(
        'Burette ±0.10 cm³ (read to 0.05), pipette 25 cm³ ±0.06, cylinders ISO 4788 '
        'Class B, thermometer ±1 °C read to 0.5 °C, balance 0.01 g. Each item has its '
        'own small calibration error, like real glassware.',
        style: TextStyle(fontSize: 11, color: LabColors.muted),
      ),
    ]);
  }

  Widget _table() {
    if (_rows.isEmpty) {
      return Text('Your readings appear here (WAEC layout: 2 decimal places).',
          style: TextStyle(fontSize: 12, color: LabColors.muted));
    }
    final s = summariseTitration(_rows);
    var n = 0;
    final heads = [for (final r in _rows) r.rough ? 'Rough' : '${++n}'];
    Widget cell(String text, {bool bold = false, bool conc = false}) => Container(
          color: conc ? const Color(0xFFE3F4E6) : null,
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
          child: Text(text,
              textAlign: TextAlign.right,
              style: TextStyle(
                  fontSize: 12,
                  fontFeatures: const [FontFeature.tabularFigures()],
                  fontWeight: bold || conc ? FontWeight.w600 : FontWeight.w400)),
        );
    TableRow line(String label, String Function(int i) f) => TableRow(children: [
          cell(label),
          for (var i = 0; i < _rows.length; i++)
            cell(f(i), conc: s.concordant.contains(i)),
        ]);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Table(
          defaultColumnWidth: const IntrinsicColumnWidth(),
          border: TableBorder.all(color: const Color(0xFFC9D6E0)),
          children: [
            TableRow(children: [cell(''), for (final h in heads) cell(h, bold: true)]),
            line('Final reading / cm³', (i) => _rows[i].finalReading.toStringAsFixed(2)),
            line('Initial reading / cm³', (i) => _rows[i].initial.toStringAsFixed(2)),
            line('Titre / cm³', (i) => s.titres[i].toStringAsFixed(2)),
          ],
        ),
      ),
      const SizedBox(height: 4),
      Text(s.message, style: const TextStyle(fontSize: 13)),
    ]);
  }
}

String _fmt(double x) => x == x.roundToDouble() ? x.toStringAsFixed(0) : '$x';

/// Close-up of the burette scale, ±1.5 cm³ around the meniscus (numbers increase downwards).
class BuretteScalePainter extends CustomPainter {
  BuretteScalePainter({required this.scale, required this.dark});

  /// True meniscus position, cm³; null when the burette is empty.
  final double? scale;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final h = size.height;
    const px = 60.0; // pixels per cm³
    final centre = scale ?? 0.5;
    double y(double v) => h / 2 + (v - centre) * px;
    final tube = Rect.fromLTWH(26, 0, 40, h);
    canvas.drawRect(tube, Paint()..color = const Color(0xFFF4F8FB));
    final s = scale;
    if (s != null) {
      final m = y(s);
      final path = Path()
        ..moveTo(26, m - 6)
        ..quadraticBezierTo(46, m + 4, 66, m - 6)
        ..lineTo(66, h)
        ..lineTo(26, h)
        ..close();
      canvas.drawPath(
          path,
          Paint()
            ..color = (dark ? const Color(0xFF6B1D5E) : const Color(0xFFCFE6FF))
                .withValues(alpha: .85));
      canvas.drawPath(
          Path()
            ..moveTo(26, m - 6)
            ..quadraticBezierTo(46, m + 4, 66, m - 6),
          Paint()
            ..color = const Color(0xFF0D2A44)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.2);
    }
    final tick = Paint()..color = const Color(0xFF222233);
    final first = ((centre - 1.5) * 10).ceil().clamp(0, 500);
    final last = ((centre + 1.5) * 10).floor().clamp(0, 500);
    for (var k = first; k <= last; k++) {
      final yy = y(k / 10);
      final major = k % 10 == 0;
      final half = k % 5 == 0;
      tick.strokeWidth = major ? 1.6 : 1.0;
      canvas.drawLine(Offset(30, yy), Offset(major ? 66.0 : (half ? 56.0 : 48.0), yy), tick);
      if (major) {
        final tp = TextPainter(
          text: TextSpan(
              text: '${k ~/ 10}',
              style: const TextStyle(fontSize: 12, color: Color(0xFF222233))),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(70, yy - tp.height / 2));
      }
    }
    canvas.drawRect(
        tube,
        Paint()
          ..color = const Color(0xFF99AABB)
          ..style = PaintingStyle.stroke);
    final eye = Paint()
      ..color = const Color(0x80E06020)
      ..strokeWidth = 1;
    for (var x = 0.0; x < size.width; x += 6) {
      canvas.drawLine(Offset(x, h / 2), Offset(x + 3, h / 2), eye);
    }
  }

  @override
  bool shouldRepaint(BuretteScalePainter old) =>
      old.scale != scale || old.dark != dark;
}
