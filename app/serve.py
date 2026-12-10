#!/usr/bin/env python3
"""Serve Standlight locally (e.g. to test on a Mac, or to open from an iPad on the same Wi-Fi).
Usage: python3 serve.py [port]   then open http://<this-computer's-IP>:port
Note: iPad 'Add to Home Screen' with offline support needs HTTPS — use GitHub Pages / Netlify for that."""
import http.server, sys, os
sys.stdout.reconfigure(line_buffering=True)
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
print(f'Standlight at http://localhost:{port}')
import socket
class S(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6
    def server_bind(self):
        try: self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except Exception: pass
        super().server_bind()
S(('::', port), H).serve_forever()
