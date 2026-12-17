#!/usr/bin/env python3
"""Bedrock Chat — static file server + optional same-origin proxy.

- Serves index.html and a generated config.js (reads AWS_BEARER_TOKEN_BEDROCK
  from .env next to this file or in the parent directory).
- Exposes /proxy/<path> which forwards requests to Bedrock hosts. The proxy
  exists because a browser page served over HTTPS cannot always call AWS
  directly (CORS). When you run this server on your own machine, the proxy
  path always works; inside the Arena sandbox the proxy cannot reach AWS.

Usage:  python3 server.py [--port 8000]
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent

# Only these AWS host prefixes are reachable through the proxy (no open SSRF).
ALLOWED_PREFIXES = ("bedrock-mantle.", "bedrock-runtime.", "bedrock.")


def load_token() -> str:
    for candidate in (HERE / ".env", HERE.parent / ".env"):
        try:
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line.startswith("AWS_BEARER_TOKEN_BEDROCK="):
                    return line.split("=", 1)[1].strip()
        except OSError:
            continue
    return ""


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "BedrockChat/1.0"

    # ---- helpers -------------------------------------------------------
    def _send(self, status: int, body: bytes, ctype: str = "application/json; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_error_json(self, status: int, message: str):
        self._send(status, json.dumps({"error": {"message": message}}).encode())

    def log_message(self, fmt, *args):  # quieter, prefixed logs
        sys.stderr.write("[bedrock-chat] " + (fmt % args) + "\n")

    # ---- routes --------------------------------------------------------
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/config.js":
            js = "window.__BEDROCK_CONFIG__ = %s;\n" % json.dumps(
                {"token": load_token(), "region": "us-east-1"}
            )
            self._send(200, js.encode(), "application/javascript; charset=utf-8")
            return
        if path.startswith("/proxy/"):
            self._proxy("GET")
            return
        self._serve_static(path)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path.startswith("/proxy/"):
            self._proxy("POST")
            return
        self._send_error_json(404, "not found")

    def _serve_static(self, path: str):
        if path in ("/", ""):
            path = "/index.html"
        rel = path.lstrip("/")
        target = (HERE / rel).resolve()
        if not str(target).startswith(str(HERE)) or not target.is_file():
            self._send_error_json(404, "not found")
            return
        ctype = "text/html; charset=utf-8"
        if rel.endswith(".js"):
            ctype = "application/javascript; charset=utf-8"
        elif rel.endswith(".css"):
            ctype = "text/css; charset=utf-8"
        elif rel.endswith(".md"):
            ctype = "text/plain; charset=utf-8"
        self._send(200, target.read_bytes(), ctype)

    # ---- proxy ---------------------------------------------------------
    def _proxy(self, method: str):
        rest = self.path[len("/proxy/"):]  # includes query string
        region = self.headers.get("X-Bedrock-Region") or "us-east-1"
        kind = self.headers.get("X-Bedrock-Host") or "mantle"
        if kind == "runtime":
            host = f"bedrock-runtime.{region}.amazonaws.com"
        else:
            host = f"bedrock-mantle.{region}.api.aws"
        if not host.startswith(ALLOWED_PREFIXES):
            self._send_error_json(400, "host not allowed")
            return
        url = f"https://{host}/{rest}"

        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(url, data=body, method=method)
        for header in ("Authorization", "Content-Type", "x-api-key",
                       "anthropic-version", "anthropic-beta"):
            value = self.headers.get(header)
            if value:
                req.add_header(header, value)

        try:
            resp = urllib.request.urlopen(req, timeout=300)
        except urllib.error.HTTPError as e:
            resp = e
        except Exception as e:  # network blocked, DNS, timeout...
            self._send_error_json(502, f"proxy cannot reach AWS: {e}")
            return

        try:
            self.send_response(resp.status)
            ctype = resp.headers.get("Content-Type")
            if ctype:
                self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            # Stream the body through so SSE (stream:true) keeps streaming.
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            while True:
                chunk = resp.read(4096)
                if not chunk:
                    break
                self.wfile.write(b"%x\r\n%s\r\n" % (len(chunk), chunk))
                self.wfile.flush()
            self.wfile.write(b"0\r\n\r\n")
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            resp.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="0.0.0.0")
    args = ap.parse_args()
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Bedrock Chat running on http://0.0.0.0:{args.port}  (token: {'loaded' if load_token() else 'missing'})")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
