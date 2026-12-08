import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../engine/chem_engine.dart';

/// Animation state for the bench: bubbles and the pour stream. Driven by the
/// screen's ticker; the painter only reads it. Kept light (2D canvas, no 3D)
/// so it runs smoothly on low-end Android phones.
class BenchScene extends ChangeNotifier {
  LabReadings? readings;
  final List<_Bubble> _bubbles = [];
  final math.Random _rng = math.Random(7);
  double _spawn = 0;

  /// 0..1 while pouring, null otherwise.
  double? pour;
  Color pourColor = const Color(0xFFDFF1FF);
  bool pourIsSolid = false;

  /// Bunsen burner beside the beaker; the flame flickers while lit.
  bool burnerOn = false;
  double flameT = 0;

  void tick(double dt, LabReadings r) {
    readings = r;
    if (burnerOn) flameT += dt;
    // Bubble spawn rate follows the engine's gas production.
    if (r.hasLiquid) _spawn += math.min(60.0, r.bubbleRate * 2.5e5) * dt;
    while (_spawn >= 1 && _bubbles.length < 80) {
      _bubbles.add(_Bubble(
        x: (_rng.nextDouble() - .5) * .7,
        y: 0,
        v: .25 + _rng.nextDouble() * .35,
        r: 1.6 + _rng.nextDouble() * 2.2,
      ));
      _spawn -= 1;
    }
    _spawn = math.min(_spawn, 3);
    final level = (r.volumeMl / 250).clamp(0.0, 1.0);
    for (final b in _bubbles) {
      b.y += b.v * dt * .6;
      b.x += math.sin(b.y * 40) * .002;
    }
    _bubbles.removeWhere((b) => b.y >= level);
    notifyListeners();
  }
}

class _Bubble {
  _Bubble({required this.x, required this.y, required this.v, required this.r});
  double x; // -0.5..0.5 of inner width
  double y; // 0..1 of inner height from the bottom
  final double v;
  final double r;
}

class BenchPainter extends CustomPainter {
  BenchPainter(this.scene) : super(repaint: scene);

  final BenchScene scene;

  @override
  void paint(Canvas canvas, Size size) {
    final r = scene.readings;
    final w = size.width;
    final h = size.height;

    // bench top
    final benchTop = h * .86;
    canvas.drawRect(Rect.fromLTWH(0, benchTop, w, h - benchTop),
        Paint()..color = const Color(0xFF2F3B44));
    canvas.drawRect(Rect.fromLTWH(0, benchTop, w, 4),
        Paint()..color = const Color(0xFF46555F));

    // beaker geometry
    final bw = math.min(w * .42, h * .62);
    final bh = bw * 1.05;
    final left = (w - bw) / 2;
    final bottom = benchTop - 2;
    final top = bottom - bh;
    final inner = Rect.fromLTRB(left + 4, top + bh * .08, left + bw - 4, bottom - 4);

    // liquid
    if (r != null && r.hasLiquid) {
      final level = (r.volumeMl / 250).clamp(0.0, 1.0);
      final lh = inner.height * level;
      final liquid = Rect.fromLTRB(inner.left, inner.bottom - lh, inner.right, inner.bottom);
      final c = Color(r.liquidColor);
      canvas.drawRRect(
        RRect.fromRectAndCorners(liquid,
            bottomLeft: const Radius.circular(6), bottomRight: const Radius.circular(6)),
        Paint()..color = c.withValues(alpha: r.liquidAlpha.clamp(.15, .95)),
      );
      // meniscus line
      canvas.drawLine(Offset(liquid.left, liquid.top), Offset(liquid.right, liquid.top),
          Paint()
            ..color = Colors.white.withValues(alpha: .55)
            ..strokeWidth = 1.5);

      // precipitate settling on the bottom
      final n = math.min(160, (r.precipitate * 32000).round());
      final rng = math.Random(11);
      final pp = Paint()..color = Color(r.precipitateColor);
      for (var i = 0; i < n; i++) {
        final x = inner.left + 6 + rng.nextDouble() * (inner.width - 12);
        final y = inner.bottom - 3 - rng.nextDouble() * math.min(lh, inner.height * .18);
        canvas.drawCircle(Offset(x, y), 1.6, pp);
      }
    }

    // solids
    if (r != null) {
      if (r.mg > 2e-5) {
        final frac = (r.mg / .004).clamp(.1, 2.5);
        final cuFrac = (r.cu / .003).clamp(0.0, 1.0);
        final ribbon = Color.lerp(const Color(0xFFB9BCC2), const Color(0xFF9A4F24), cuFrac)!;
        final rw = inner.width * .4 * frac / 2.5 + inner.width * .08;
        canvas.drawRRect(
          RRect.fromRectAndRadius(
              Rect.fromCenter(
                  center: Offset(inner.center.dx - inner.width * .1, inner.bottom - 5),
                  width: rw,
                  height: 4),
              const Radius.circular(2)),
          Paint()..color = ribbon,
        );
      } else if (r.cu > 1e-4) {
        canvas.drawOval(
            Rect.fromCenter(
                center: Offset(inner.center.dx, inner.bottom - 4),
                width: inner.width * .35,
                height: 6),
            Paint()..color = const Color(0xFF9A4F24));
      }
      final chips = math.min(12, (r.caco3 / .005 * 4).ceil());
      final cp = Paint()..color = const Color(0xFFF2EFE8);
      final ce = Paint()
        ..color = const Color(0xFFB8B2A6)
        ..style = PaintingStyle.stroke;
      for (var i = 0; i < chips; i++) {
        final x = inner.center.dx + math.cos(i * 2.4) * (8 + (i % 4) * 9);
        final o = Offset(x, inner.bottom - 6 - (i % 2) * 3);
        canvas.drawCircle(o, 5, cp);
        canvas.drawCircle(o, 5, ce);
      }
    }

    // bubbles
    final bp = Paint()..color = Colors.white.withValues(alpha: .85);
    final bs = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = .8;
    for (final b in scene._bubbles) {
      final o = Offset(inner.center.dx + b.x * inner.width, inner.bottom - b.y * inner.height);
      canvas.drawCircle(o, b.r, bp);
      canvas.drawCircle(o, b.r, bs);
    }

    // glass
    final glass = Path()
      ..moveTo(left - 4, top)
      ..lineTo(left, top + 6)
      ..lineTo(left, bottom - 8)
      ..quadraticBezierTo(left, bottom, left + 8, bottom)
      ..lineTo(left + bw - 8, bottom)
      ..quadraticBezierTo(left + bw, bottom, left + bw, bottom - 8)
      ..lineTo(left + bw, top + 6)
      ..lineTo(left + bw + 4, top);
    canvas.drawPath(
        glass,
        Paint()
          ..color = const Color(0xFF9CC7EA).withValues(alpha: .9)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5);
    canvas.drawRect(Rect.fromLTRB(left + 6, top + 10, left + 12, bottom - 14),
        Paint()..color = Colors.white.withValues(alpha: .25));

    // graduations every 50 mL
    final tick = Paint()
      ..color = const Color(0xFF5D7A94)
      ..strokeWidth = 1;
    for (var i = 1; i <= 5; i++) {
      final y = inner.bottom - inner.height * i / 5;
      canvas.drawLine(Offset(left + bw - 18, y), Offset(left + bw - 4, y), tick);
      final tp = TextPainter(
        text: TextSpan(
            text: '${i * 50}',
            style: const TextStyle(fontSize: 9, color: Color(0xFF5D7A94))),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(left + bw - 20 - tp.width, y - tp.height / 2));
    }

    // pour stream
    final p = scene.pour;
    if (p != null && p > .25 && p < .85) {
      final x = inner.center.dx + bw * .18;
      final surface = r == null || !r.hasLiquid
          ? inner.bottom
          : inner.bottom - inner.height * (r.volumeMl / 250).clamp(0.0, 1.0);
      if (scene.pourIsSolid) {
        final y = top - 20 + (surface - top + 20) * ((p - .25) / .6);
        canvas.drawRect(Rect.fromCenter(center: Offset(x, y), width: 10, height: 5),
            Paint()..color = scene.pourColor);
      } else {
        canvas.drawLine(Offset(x, top - 24), Offset(x, surface),
            Paint()
              ..color = scene.pourColor.withValues(alpha: .8)
              ..strokeWidth = 4
              ..strokeCap = StrokeCap.round);
      }
    }

    // Bunsen burner to the right of the beaker
    _paintBurner(canvas, Offset(math.min(w - 26, left + bw + bw * .38), benchTop), bw);

    // label
    final label = TextPainter(
      text: const TextSpan(
          text: 'Beaker 250 mL',
          style: TextStyle(fontSize: 11, color: Colors.white70, fontWeight: FontWeight.w600)),
      textDirection: TextDirection.ltr,
    )..layout();
    label.paint(canvas, Offset((w - label.width) / 2, benchTop + 8));
  }

  void _paintBurner(Canvas canvas, Offset foot, double bw) {
    final s = (bw / 180).clamp(.6, 1.2);
    final metal = Paint()..color = const Color(0xFF9AA3AB);
    canvas.drawRRect(
        RRect.fromRectAndRadius(
            Rect.fromCenter(center: foot.translate(0, -4 * s), width: 46 * s, height: 8 * s),
            const Radius.circular(3)),
        Paint()..color = const Color(0xFF2B2F33));
    final barrelTop = foot.dy - 78 * s;
    canvas.drawRect(Rect.fromLTRB(foot.dx - 6 * s, barrelTop, foot.dx + 6 * s, foot.dy - 8 * s), metal);
    canvas.drawRect(Rect.fromLTRB(foot.dx - 8 * s, foot.dy - 30 * s, foot.dx + 8 * s, foot.dy - 22 * s),
        Paint()..color = const Color(0xFF7E8890));
    canvas.drawLine(Offset(foot.dx + 8 * s, foot.dy - 14 * s), Offset(foot.dx + 30 * s, foot.dy - 6 * s),
        Paint()
          ..color = const Color(0xFFC0392B)
          ..strokeWidth = 4 * s
          ..strokeCap = StrokeCap.round);
    if (scene.burnerOn) {
      final k = 1 + .07 * math.sin(scene.flameT * 22) + .05 * math.sin(scene.flameT * 41);
      Path cone(double hw, double hh) => Path()
        ..moveTo(foot.dx - hw, barrelTop)
        ..quadraticBezierTo(foot.dx - hw * .8, barrelTop - hh * .6, foot.dx, barrelTop - hh)
        ..quadraticBezierTo(foot.dx + hw * .8, barrelTop - hh * .6, foot.dx + hw, barrelTop)
        ..close();
      canvas.drawPath(cone(9 * s, 44 * s * k), Paint()..color = const Color(0xFF8FB8FF).withValues(alpha: .45));
      canvas.drawPath(cone(5 * s, 20 * s * k), Paint()..color = const Color(0xFF3D7BFF).withValues(alpha: .9));
    }
    final tp = TextPainter(
      text: TextSpan(
          text: scene.burnerOn ? 'Burner lit' : 'Burner',
          style: TextStyle(
              fontSize: 10,
              color: scene.burnerOn ? const Color(0xFFFFC56B) : Colors.white70,
              fontWeight: FontWeight.w600)),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(canvas, Offset(foot.dx - tp.width / 2, foot.dy + 8));
  }

  @override
  bool shouldRepaint(covariant BenchPainter oldDelegate) => true;
}
