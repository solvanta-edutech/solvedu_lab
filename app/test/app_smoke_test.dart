import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:edulabs_app/main.dart';
import 'package:edulabs_app/screens/lab_screen.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  for (final size in const [Size(360, 740), Size(800, 1280), Size(1280, 800)]) {
    testWidgets('opens the classic 2D bench and lab work at ${size.width.toInt()}px', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);

      // The 3D lab runs in a WebView, which widget tests cannot host; the 2D bench is its fallback.
      await tester.pumpWidget(const EduLabsApp(home: LabHomeScreen()));
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('EduLabs'), findsOneWidget);
      expect(find.text('Safety first'), findsOneWidget);
      expect(tester.takeException(), isNull);

      await tester.tap(find.text('My lab work'));
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('No lab work yet'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}
