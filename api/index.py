"""The data endpoint on Vercel. Unlike on your computer, anyone can reach it, so it always needs the password."""
import hmac, os, sys, tempfile, time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import garmin
import web

SHORTEST = 16
# shortcut: /tmp is emptied when Vercel stops the function, so a cold start fetches the year again (about 45 calls);
# move the cache to a hosted database if Garmin starts limiting requests
TEMP = Path(tempfile.gettempdir()) / "wellness"
source = garmin.Live(TEMP / "cache.db", token_file=TEMP / "token.json")


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        password = os.environ.get("DASHBOARD_PASSWORD", "")
        if len(password) < SHORTEST:
            return web.send(self, 503, {"error": f"Set DASHBOARD_PASSWORD in Vercel to at least {SHORTEST} characters, then redeploy."})
        given = unquote(self.headers.get("Authorization", "").removeprefix("Bearer "))
        if not hmac.compare_digest(given.encode(), password.encode()):
            if given:
                time.sleep(1)  # slows down guessing
            return web.send(self, 401, {"error": "That password is not right." if given else ""})
        web.send(self, *web.answer(source, urlparse(self.path).query))

    def log_message(self, *args):
        pass
