import http.client
import json
import os
import tempfile
import threading
import unittest
from functools import partial
from pathlib import Path
from unittest.mock import patch

from app import Handler, Server
from personal import explain, workspace


class PersonalTests(unittest.TestCase):
    def test_reopen_conflicts_and_invalid_saves(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "athlete.db"
            state = dict(profile={"goal": "Running"}, scans=[], sessions=[], races=[], journal=[], logs=[], decisions=[])
            self.assertEqual(workspace(path)[1]["version"], 0)
            self.assertEqual(workspace(path, {"version": 0, "state": state}), (200, {"version": 1}))
            self.assertEqual(workspace(path, {"version": 0, "state": {}})[0], 409)
            self.assertEqual(workspace(path, {"version": 1, "state": dict(state, scans=[None])})[0], 400)
            self.assertEqual(workspace(path)[1]["state"], state)
            self.assertEqual(workspace(path.with_name("demo.db"))[1]["state"], {})

    @patch.dict(os.environ, OPENAI_API_KEY="fake")
    @patch("personal.requests.post")
    def test_only_send_the_approved_preview(self, post):
        for consent in (False, None, "true", 1):
            self.assertEqual(explain({"consent": consent, "preview": "test"})[0], 400)
        self.assertEqual(explain({"consent": True, "preview": "x"*12001})[0], 400)
        post.assert_not_called()
        post.return_value.json.return_value = {"output": [{"content": [{"type": "output_text", "text": "Reply"}]}]}
        self.assertEqual(explain({"consent": True, "preview": "test", "notes": "PRIVATE"}), (200, {"text": "Reply"}))
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["input"], "test")
        self.assertFalse(payload["store"])
        self.assertNotIn("PRIVATE", str(payload))

    def test_only_named_hosts_can_read_or_write(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(Handler, "private_path", lambda _: Path(folder) / "athlete.db"):
            for allow in (None, "pc.example.ts.net"):
                server = Server(("127.0.0.1", 0), partial(Handler, source=None, allow=allow))
                threading.Thread(target=server.serve_forever, daemon=True).start()
                local = f"127.0.0.1:{server.server_port}"

                def status(host, origin=None):
                    connection = http.client.HTTPConnection("127.0.0.1", server.server_port)
                    headers = {"Host": host, **({"Origin": origin, "Content-Type": "application/json"} if origin else {})}
                    connection.request("POST" if origin else "GET", "/profile", json.dumps({"version": -1}) if origin else None, headers)
                    code = connection.getresponse().status
                    connection.close()
                    return code

                reached = 409  # past the host check, then refused for its old version
                self.assertEqual([status(local), status(local, f"http://{local}"), status(local, "https://evil.example")], [200, reached, 403])
                self.assertEqual(status("evil.example"), 403)
                self.assertEqual(status("pc.example.ts.net"), 200 if allow else 403)
                self.assertEqual(status("pc.example.ts.net", "https://pc.example.ts.net"), reached if allow else 403)
                self.assertEqual(status("pc.example.ts.net", "http://pc.example.ts.net"), 403)
                server.shutdown()
                server.server_close()


if __name__ == "__main__":
    unittest.main()
