import 'package:flutter/material.dart';

import 'screens/web_lab_screen.dart';
import 'theme.dart';

void main() => runApp(const EduLabsApp());

class EduLabsApp extends StatelessWidget {
  /// [home] defaults to the full 3D lab; tests pass the classic 2D bench.
  const EduLabsApp({super.key, this.home});

  final Widget? home;

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'EduLabs',
        debugShowCheckedModeBanner: false,
        theme: edulabsTheme(),
        home: home ?? const WebLabScreen(),
      );
}
