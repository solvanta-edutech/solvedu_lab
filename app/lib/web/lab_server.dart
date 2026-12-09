import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

/// Serves the built web lab (the same 3D lab as the website) to the app's
/// WebView from the app's own bundled assets.
///
/// Android's WebView will not run the lab's JavaScript modules from `file://`
/// URLs, so the files are served over HTTP on the phone's loopback address
/// (127.0.0.1) only: nothing is reachable from other devices, and nothing is
/// downloaded from the internet.
///
/// Paths map to assets like this:
/// - `/chemicals/labels/…` and `/chemicals/pictograms/…` reuse the label images
///   the app already bundles in `assets/chemicals/`;
/// - everything else (`/index.html`, `/assets/…`, `/chemicals/models/…`) comes
///   from `assets/web/`, which CI fills from the web build (see
///   `tool/sync_web.sh`).
class LabServer {
  LabServer(this.load);

  /// Reads one bundled asset by its key, e.g. `rootBundle.load`.
  final Future<ByteData> Function(String key) load;

  HttpServer? _server;

  /// A fixed port keeps the page's origin the same between launches, so what
  /// the lab saves in the browser's local storage (notebook, settings) is kept.
  static const preferredPort = 47823;

  int get port => _server?.port ?? 0;

  Future<int> start({int port = preferredPort}) async {
    try {
      _server = await HttpServer.bind(InternetAddress.loopbackIPv4, port);
    } on SocketException {
      _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    }
    _server!.listen(_handle);
    return _server!.port;
  }

  Future<void> stop() async => _server?.close(force: true);

  Future<void> _handle(HttpRequest req) async {
    final res = req.response;
    final key = assetKeyFor(req.uri.pathSegments);
    if (req.method != 'GET' && req.method != 'HEAD' || key == null) {
      res.statusCode = HttpStatus.notFound;
      await res.close();
      return;
    }
    try {
      final data = await load(key);
      res.headers
        ..contentType = ContentType.parse(mimeFor(key))
        ..set(HttpHeaders.cacheControlHeader, 'no-cache');
      res.contentLength = data.lengthInBytes;
      if (req.method == 'GET') res.add(data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes));
    } catch (_) {
      res.statusCode = HttpStatus.notFound;
    }
    await res.close();
  }

  /// Asset key for a request path, or null if the path is not allowed.
  static String? assetKeyFor(List<String> segments) {
    final parts = segments.where((s) => s.isNotEmpty).toList();
    if (parts.any((s) => s == '..' || s == '.' || s.contains('\\'))) return null;
    if (parts.isEmpty) return 'assets/web/index.html';
    if (parts.length >= 3 && parts[0] == 'chemicals' && (parts[1] == 'labels' || parts[1] == 'pictograms')) {
      return 'assets/${parts.join('/')}';
    }
    return 'assets/web/${parts.join('/')}';
  }

  static String mimeFor(String path) {
    final dot = path.lastIndexOf('.');
    final ext = dot < 0 ? '' : path.substring(dot + 1).toLowerCase();
    return switch (ext) {
      'html' => 'text/html; charset=utf-8',
      'js' || 'mjs' => 'text/javascript; charset=utf-8',
      'css' => 'text/css; charset=utf-8',
      'json' => 'application/json; charset=utf-8',
      'svg' => 'image/svg+xml',
      'png' => 'image/png',
      'jpg' || 'jpeg' => 'image/jpeg',
      'webp' => 'image/webp',
      'glb' => 'model/gltf-binary',
      'gltf' => 'model/gltf+json',
      'wasm' => 'application/wasm',
      'woff2' => 'font/woff2',
      'ktx2' => 'image/ktx2',
      'bin' => 'application/octet-stream',
      _ => 'application/octet-stream',
    };
  }
}
