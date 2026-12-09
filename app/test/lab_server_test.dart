import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:edulabs_app/web/lab_server.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('LabServer.assetKeyFor', () {
    test('root serves the lab page', () {
      expect(LabServer.assetKeyFor([]), 'assets/web/index.html');
      expect(LabServer.assetKeyFor(['']), 'assets/web/index.html');
    });
    test('lab files come from assets/web', () {
      expect(LabServer.assetKeyFor(['index.html']), 'assets/web/index.html');
      expect(LabServer.assetKeyFor(['assets', 'index-abc.js']), 'assets/web/assets/index-abc.js');
      expect(LabServer.assetKeyFor(['chemicals', 'models', 'bottle.json']), 'assets/web/chemicals/models/bottle.json');
    });
    test('labels and pictograms reuse the app\'s own chemical assets', () {
      expect(LabServer.assetKeyFor(['chemicals', 'labels', 'hcl.png']), 'assets/chemicals/labels/hcl.png');
      expect(LabServer.assetKeyFor(['chemicals', 'pictograms', 'GHS05.png']), 'assets/chemicals/pictograms/GHS05.png');
    });
    test('refuses paths that climb out of the assets', () {
      expect(LabServer.assetKeyFor(['..', 'pubspec.yaml']), isNull);
      expect(LabServer.assetKeyFor(['assets', '.', 'x.js']), isNull);
      expect(LabServer.assetKeyFor(['a\\..\\b']), isNull);
    });
  });

  test('content types the lab needs', () {
    expect(LabServer.mimeFor('assets/web/index.html'), startsWith('text/html'));
    expect(LabServer.mimeFor('x/index-1.js'), startsWith('text/javascript'));
    expect(LabServer.mimeFor('x/style.css'), startsWith('text/css'));
    expect(LabServer.mimeFor('x/m.JSON'), startsWith('application/json'));
    expect(LabServer.mimeFor('x/label.png'), 'image/png');
  });

  test('serves bundled files on the loopback address only, and 404s the rest', () async {
    final files = {
      'assets/web/index.html': '<!doctype html><title>EduLabs</title>',
      'assets/chemicals/labels/hcl.png': 'PNG',
    };
    final server = LabServer((key) async {
      final s = files[key];
      if (s == null) throw StateError('missing $key');
      return ByteData.sublistView(Uint8List.fromList(utf8.encode(s)));
    });
    final port = await server.start(port: 0);
    final client = HttpClient();
    Future<(int, String, String?)> get(String path) async {
      final res = await (await client.get('127.0.0.1', port, path)).close();
      return (res.statusCode, await res.transform(utf8.decoder).join(), res.headers.contentType?.mimeType);
    }

    final page = await get('/index.html?app=1');
    expect(page.$1, 200);
    expect(page.$2, contains('EduLabs'));
    expect(page.$3, 'text/html');
    final label = await get('/chemicals/labels/hcl.png');
    expect(label.$1, 200);
    expect(label.$3, 'image/png');
    expect((await get('/missing.js')).$1, 404);
    expect((await get('/../pubspec.yaml')).$1, 404);

    client.close();
    await server.stop();
  });
}
