#!/usr/bin/env python3
"""Apsersa - server cadangan (Python 3) bila Node.js tidak terpasang."""
import http.server, os, socketserver, sys, webbrowser, functools

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app')

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
                      '.onnx': 'application/octet-stream', '.avif': 'image/avif', '.webp': 'image/webp'}
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        super().end_headers()
    def log_message(self, *a):
        pass

class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

port = int(os.environ.get('PORT', 5177))
for p in range(port, port + 20):
    try:
        httpd = Server(('127.0.0.1', p), functools.partial(Handler, directory=ROOT))
        break
    except OSError:
        continue
else:
    sys.exit('Tidak ada port kosong.')
url = f'http://localhost:{p}/'
print(f'\n  Apsersa berjalan di  {url}\n  Tekan Ctrl+C untuk berhenti.\n')
if not os.environ.get('NO_OPEN'):
    webbrowser.open(url)
try:
    httpd.serve_forever()
except KeyboardInterrupt:
    pass
