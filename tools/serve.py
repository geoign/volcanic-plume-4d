"""Development server: the repository at /, the staging folder of the heavy files at /heavy/.

Usage: python tools/serve.py [port]   (default 8771; the pages rewrite the heavy URLs to /heavy/ on localhost)
"""
from __future__ import annotations

import sys
import tomllib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
STAGE = Path(tomllib.loads((REPO / "local.toml").read_text(encoding="utf-8"))["stage"])


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json", ".bin": "application/octet-stream"}

    def translate_path(self, path: str) -> str:
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/heavy/"):
            return str(STAGE / clean[len("/heavy/"):])
        return super().translate_path(path)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:  # only errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(REPO)))
    print(f"http://127.0.0.1:{port}/  (heavy files from {STAGE})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
