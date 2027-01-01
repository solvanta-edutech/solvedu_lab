import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../web/lab_server.dart';
import 'lab_screen.dart';

/// The full 3D lab, the same one as on the website: walk the building, take
/// reagents from the stockroom, use the bench with first-person prompts.
///
/// The built web lab ships inside the app and is shown full screen in a
/// WebView, so it works offline. If the WebView cannot start, the app falls
/// back to the classic 2D bench.
class WebLabScreen extends StatefulWidget {
  const WebLabScreen({super.key});

  @override
  State<WebLabScreen> createState() => _WebLabScreenState();
}

class _WebLabScreenState extends State<WebLabScreen> {
  final _server = LabServer(rootBundle.load);
  WebViewController? _web;
  String? _error;
  bool _loading = true;
  DateTime? _lastBack;

  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    _start();
  }

  Future<void> _start() async {
    try {
      final port = await _server.start();
      final web = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..setBackgroundColor(const Color(0xFF0F1A24))
        ..setNavigationDelegate(NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
          onWebResourceError: (e) {
            if (e.isForMainFrame ?? true) {
              if (mounted) setState(() => _error = e.description);
            }
          },
          // Keep the lab inside the app: anything off the local server opens nowhere.
          onNavigationRequest: (r) => Uri.parse(r.url).host == '127.0.0.1'
              ? NavigationDecision.navigate
              : NavigationDecision.prevent,
        ));
      await web.loadRequest(Uri.parse('http://127.0.0.1:$port/index.html?app=1'));
      if (mounted) setState(() => _web = web);
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  @override
  void dispose() {
    _server.stop();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    super.dispose();
  }

  /// Android back: let the lab close a card or walk back to the bench first;
  /// at the bench with nothing open, a second press within 2 s leaves the app.
  Future<void> _onBack() async {
    final web = _web;
    if (web != null) {
      try {
        final handled = await web.runJavaScriptReturningResult('window.__eduBack ? window.__eduBack() : false');
        if (handled == true || handled.toString() == 'true') return;
      } catch (_) {}
    }
    final now = DateTime.now();
    if (_lastBack != null && now.difference(_lastBack!) < const Duration(seconds: 2)) {
      await SystemNavigator.pop();
      return;
    }
    _lastBack = now;
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Press back again to leave EduLabs'), duration: Duration(seconds: 2)),
    );
  }

  void _openClassic() {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const LabHomeScreen()));
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _onBack();
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF0F1A24),
        body: _error != null
            ? _Fallback(error: _error!, onClassic: _openClassic, onRetry: () {
                setState(() {
                  _error = null;
                  _loading = true;
                  _web = null;
                });
                _server.stop().then((_) => _start());
              })
            : Stack(
                children: [
                  if (_web != null) Positioned.fill(child: WebViewWidget(controller: _web!)),
                  if (_loading)
                    const Positioned.fill(
                      child: ColoredBox(
                        color: Color(0xFF0F1A24),
                        child: Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Image(image: AssetImage('assets/brand/solvanta_mark.png'), width: 64, height: 64),
                              SizedBox(height: 12),
                              Text('Opening the lab…', style: TextStyle(color: Colors.white70, fontSize: 16)),
                              SizedBox(height: 16),
                              SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 3)),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

class _Fallback extends StatelessWidget {
  const _Fallback({required this.error, required this.onClassic, required this.onRetry});
  final String error;
  final VoidCallback onClassic;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('The 3D lab could not open on this phone.',
                  textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              Text(error, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white60, fontSize: 13)),
              const SizedBox(height: 20),
              FilledButton(onPressed: onClassic, child: const Text('Use the 2D bench instead')),
              const SizedBox(height: 8),
              TextButton(onPressed: onRetry, child: const Text('Try again')),
            ],
          ),
        ),
      );
}
