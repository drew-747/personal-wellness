"""The data endpoint on Vercel. It has no password: anyone who knows the address can read the data."""
import sys, tempfile
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import garmin
import web

# shortcut: /tmp is emptied when Vercel stops the function, so a cold start fetches the year again (about 45 calls);
# move the cache to a hosted database if Garmin starts limiting requests
TEMP = Path(tempfile.gettempdir()) / "wellness"
source = garmin.Live(TEMP / "cache.db", token_file=TEMP / "token.json")


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        web.send(self, *web.answer(source, urlparse(self.path).query))

    def log_message(self, *args):
        pass
