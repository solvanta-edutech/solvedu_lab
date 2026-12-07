import 'package:flutter/material.dart';

import 'screens/lab_screen.dart';
import 'theme.dart';

void main() => runApp(const EduLabsApp());

class EduLabsApp extends StatelessWidget {
  const EduLabsApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'EduLabs',
        debugShowCheckedModeBanner: false,
        theme: edulabsTheme(),
        home: const LabHomeScreen(),
      );
}
