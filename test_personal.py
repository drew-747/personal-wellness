import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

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


if __name__ == "__main__":
    unittest.main()
