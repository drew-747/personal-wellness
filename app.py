"""Personal wellness dashboard. Start it with: uv run app.py   (or: uv run app.py --demo)"""
import argparse, json, os, webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import requests
from garmin_personal_api import GarminPersonalApiError, HttpError, PersonalApiAuthenticator, resolve_api_key

import garmin
import web
import personal

ROOT = Path(__file__).parent


class Handler(SimpleHTTPRequestHandler):
    # Windows can map .js to text/plain in the registry, which stops modules from loading.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css",
                      ".html": "text/html; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2"}

    def __init__(self, *args, source, allow=None, **kwargs):
        self.source, self.allow = source, allow  # allow: one more host name, served over HTTPS by a private proxy
        super().__init__(*args, directory=str(ROOT / "public"), **kwargs)

    def hosts(self):
        port = self.server.server_port
        return {f"127.0.0.1:{port}": "http", f"localhost:{port}": "http", **({self.allow: "https"} if self.allow else {})}

    def private_path(self):
        return ROOT / "data" / ("demo.db" if getattr(self.source, "demo", False) else "athlete.db")

    def do_POST(self):
        host, hosts = self.headers.get("Host"), self.hosts()
        if host not in hosts or self.headers.get("Origin") != f"{hosts[host]}://{host}":
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json" or self.path not in ("/profile", "/coach"):
            return self.send_error(400)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 2_000_000:
                return web.send(self, 413, {"error": "Profile too large. Export a backup before removing records."})
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError
            result = personal.explain(payload) if self.path == "/coach" else personal.workspace(self.private_path(), payload)
            web.send(self, *result)
        except (ValueError, RecursionError):
            web.send(self, 400, {"error": "Invalid data."})

    def do_GET(self):
        # Refuse other host names, so a website cannot reach this health data through DNS rebinding.
        if self.headers.get("Host") not in self.hosts():
            return self.send_error(403)
        url = urlparse(self.path)
        if url.path == "/profile":
            return web.send(self, *personal.workspace(self.private_path()))
        if url.path != "/api":
            return super().do_GET()
        web.send(self, *web.answer(self.source, url.query))

    def end_headers(self):
        if urlparse(self.path).path not in ("/api", "/profile", "/coach"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 64  # the default of 5 makes Windows refuse some of a browser's parallel requests
    daemon_threads = True


def read_key():
    """The key from .env, or from the places Garmin's own client looks."""
    env = ROOT / ".env"
    for line in env.read_text(encoding="utf-8-sig").splitlines() if env.exists() else []:
        name, _, value = line.partition("=")
        if name.strip() in ("GARMIN_PERSONAL_API_KEY", "OPENAI_API_KEY") and (value := value.strip().strip("\"'")):
            os.environ[name.strip()] = value
    return resolve_api_key()


def check_key():
    """Stop with a clear reason unless Garmin accepts the key."""
    try:
        key = read_key()
        if not key.isprintable():
            raise SystemExit("The key contains invisible characters. Paste it into .env again.")
        with PersonalApiAuthenticator() as auth:
            auth.obtain_token(key)
        print("Garmin accepted your key.")
    except HttpError as e:
        if e.status_code in (400, 401, 403):
            raise SystemExit(f"Garmin did not accept your key (answer {e.status_code}). It may be incomplete, deleted or expired. "
                             "Check it in .env.") from None
        print("Could not check the key with Garmin right now. Starting with the data already on this computer.")
    except requests.RequestException:
        print("Could not reach Garmin. Starting with the data already on this computer.")
    except GarminPersonalApiError:
        raise SystemExit("No key yet. Paste it into .env after GARMIN_PERSONAL_API_KEY= and save, then start again.\n"
                         "To look around with sample data, run: uv run app.py --demo") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true", help="use made-up sample data instead of Garmin")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--allow-host", metavar="NAME", help="also answer to this name, for a private HTTPS proxy such as Tailscale Serve")
    args = parser.parse_args()
    if args.demo:
        from demo import Demo
        source = Demo()
    else:
        check_key()
        source = garmin.Live(ROOT / "data" / "cache.db")
    (ROOT / "data").mkdir(exist_ok=True)
    server = Server(("127.0.0.1", args.port), partial(Handler, source=source, allow=args.allow_host))
    address = f"http://127.0.0.1:{args.port}"
    print(f"Dashboard: {address}   (Ctrl+C to stop)")
    if args.allow_host:
        print(f"On your private network: https://{args.allow_host}")
    if not args.no_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
