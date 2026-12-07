import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:edulabs_app/main.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  for (final size in const [Size(360, 740), Size(800, 1280), Size(1280, 800)]) {
    testWidgets('opens the bench and lab work at ${size.width.toInt()}px', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(const EduLabsApp());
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
