import 'package:flutter/material.dart';

/// EduLabs colours, the same palette as the web bench (src/style.css).
class LabColors {
  static const ink = Color(0xFF16212B);
  static const muted = Color(0xFF5B6B78);
  static const line = Color(0xFFD7DEE5);
  static const bg = Color(0xFFF6F8FA);
  static const brand = Color(0xFF123A5C);
  static const accent = Color(0xFF1F6FD6);
  static const warn = Color(0xFFB45309);
  static const test = Color(0xFF6D28D9);
  static const ok = Color(0xFF15803D);
  static const tile = Color(0xFFEEF3F8);
}

ThemeData edulabsTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: LabColors.brand,
    primary: LabColors.brand,
    secondary: LabColors.accent,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: LabColors.bg,
    appBarTheme: const AppBarTheme(
      backgroundColor: LabColors.brand,
      foregroundColor: Colors.white,
      elevation: 0,
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: LabColors.line),
      ),
    ),
  );
}
