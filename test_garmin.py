"""Run with: uv run test_garmin.py"""
import io, os, tempfile, time, unittest, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from garmin_personal_api import HttpError

import app
import garmin
import web
from demo import Demo


def http_error(status):
    return HttpError(status_code=status, method="GET", url="x", response_text="")


class Numbers(unittest.TestCase):
    def test_km_splits(self):
        track = [(s, s * 4.0, 150) for s in range(0, 601, 7)]
        splits = garmin.km_splits(track)
        self.assertEqual([(s["km"], s["pace"]) for s in splits], [(1, 250), (1, 250), (.38, 250)])
        self.assertEqual(garmin.km_splits([]), [])

    def test_pauses_do_not_count(self):
        t = datetime(2026, 1, 1)
        at = lambda s: t + timedelta(seconds=s)
        m = {"record_mesgs": [{"timestamp": at(0), "distance": 0}, {"timestamp": at(100), "distance": 500}, {"timestamp": at(500), "distance": 1000}],
             "event_mesgs": [{"event": "timer", "event_type": "stop_all", "timestamp": at(100)}, {"event": "timer", "event_type": "start", "timestamp": at(400)}]}
        self.assertEqual(garmin.shape_activity(m)["splits"][0]["pace"], 200)

    def test_readiness(self):
        day = {"score": 80, "hrv": 60, "hrvLow": 55, "hrvHigh": 65, "rhr": 50, "bbMax": 90}
        self.assertEqual(garmin.readiness(day, 50), {"value": 85, "parts": {"sleep": 80, "hrv": 85, "rhr": 85, "battery": 90}})
        self.assertIsNone(garmin.readiness({"score": 80}, None))

    def test_formats(self):
        self.assertEqual(garmin.clock("2026-08-31T22:50:00.0"), "22:50")
        self.assertEqual(garmin.clock(1767221400000), "22:50")
        self.assertEqual((garmin.kilograms(78500), garmin.kilograms(78.5)), (78.5, 78.5))
        self.assertEqual([garmin.sport(k) for k in ("trail_running", "indoor_cycling", "strength_training", "hiking", "yoga", None)],
                         ["run", "ride", "strength", "walk", "other", "other"])
        self.assertIsNone(garmin.training_load(30, None, 50, 190))

    def test_unnamed_exercise(self):
        e = garmin.exercise({"category": "UNKNOWN", "sets": 3})
        self.assertEqual((e["name"], e["primary"], e["sets"]), ("Unnamed exercise", [], 3))

    def test_chunks_cover_every_day_once(self):
        for months in (1, 3):
            start, end, seen = date(2025, 11, 15), date(2026, 11, 14), []
            for a, b in garmin.chunks(start, end, months):
                seen += [a + timedelta(days=i) for i in range((b - a).days + 1)]
            self.assertEqual(len(seen), len(set(seen)))
            self.assertTrue(set(seen) >= {start + timedelta(days=i) for i in range(365)})


class Pipeline(unittest.TestCase):
    def test_overview_and_pages(self):
        o = garmin.overview(Demo(), date.today())
        self.assertEqual((len(o["days"]), o["problems"], o["days"][-1]["date"]), (365, {}, o["today"]))
        self.assertTrue(all(d["ready"] and d["sleep"] and d["steps"] for d in o["days"]))
        run = next(a for a in o["activities"] if a["sport"] == "run")
        lift = next(a for a in o["activities"] if a["sport"] == "strength")
        a = garmin.activity(Demo(), run["id"])
        self.assertEqual(len([s for s in a["splits"] if s["km"] == 1]), run["meters"] // 1000)
        self.assertAlmostEqual(a["route"][0][0], 46.5, 2)
        self.assertTrue(a["hr"] and a["elevation"])
        self.assertTrue(all(s["reps"] and s["category"] in garmin.MUSCLES for s in garmin.activity(Demo(), lift["id"])["sets"]))
        d = garmin.day(Demo(), date.today(), o["days"][-2]["date"])
        self.assertEqual((len(d["hr"]), len(d["battery"]), d["hr"][0][0]), (144, 24, 0))
        self.assertEqual(garmin.fuel(Demo(), date.today())["days"][-1]["goal"]["calories"], 2600)

    def test_nothing_to_show_is_an_error(self):
        with self.assertRaises(garmin.RateLimited):
            garmin.overview(Mock(call=Mock(side_effect=garmin.RateLimited), last=Demo().last, demo=False), date.today())

    def test_rejected_key_is_an_error_not_an_empty_year(self):
        with self.assertRaises(HttpError):
            garmin.overview(Mock(call=Mock(side_effect=http_error(400)), last=Demo().last, demo=False), date.today())

    def test_zipped_and_foreign_files(self):
        run = next(a for a in garmin.overview(Demo(), date.today())["activities"] if a["sport"] == "run")
        for name, content, found in (("1.fit", Demo().download_activity(run["id"]), True), ("1.gpx", b"<gpx/>", False)):
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w") as z: z.writestr(name, content)
            self.assertEqual(bool(garmin.decode_activity(buffer.getvalue())["splits"]), found)

    def test_missing_metrics_do_not_blank_the_page(self):
        demo = Demo()
        def call(name, *args, **kwargs):
            if "hrv" in name: raise http_error(500)
            if name.startswith(("get_daily_sleep", "get_weight", "get_heart", "get_fitness")): return None
            return Demo.call(demo, name, *args, **kwargs)
        o = garmin.overview(Mock(call=call, last=demo.last, demo=False), date.today())
        self.assertEqual(list(o["problems"]), ["Heart rate variability"])
        self.assertEqual(set(o["days"][-1]["ready"]["parts"]), {"rhr", "battery"})


class Web(unittest.TestCase):
    def test_uses_the_browsers_time_zone(self):
        # 23:30 UTC on Jan 1 is 07:30 on Jan 2 in Manila
        self.assertEqual(garmin.minute_of_day(1767310200000, ZoneInfo("Asia/Manila")), 450)
        self.assertEqual(garmin.minute_of_day("2026-01-01T23:30:00.0", ZoneInfo("Asia/Manila")), 450)
        days = {web.answer(Demo(), f"view=overview&tz={z}")[1]["today"] for z in ("Pacific/Kiritimati", "Pacific/Pago_Pago")}
        self.assertEqual(len(days), 2)

    def test_pulse_changes_only_when_garmin_has_something_new(self):
        d = {"lastSyncTimestampGMT": "2026-01-01T10:00:00.123", "totalSteps": 5, "bmrKilocalories": 1}
        beat = lambda **new: garmin.pulse(Mock(call=Mock(return_value={**d, **new})), date(2026, 1, 1))
        self.assertEqual(beat()["synced"], "2026-01-01T10:00:00Z")
        self.assertEqual(beat()["mark"], beat(bmrKilocalories=2)["mark"])
        self.assertNotEqual(beat()["mark"], beat(lastSyncTimestampGMT="2026-01-01T10:05:00.0")["mark"])
        self.assertIsNone(garmin.pulse(Mock(call=Mock(return_value=None)), date(2026, 1, 1))["synced"])

    def test_a_month_can_still_fill_in_after_a_late_sync(self):
        source = Mock()
        with ThreadPoolExecutor(1) as pool:
            garmin.Loader(source).ranged(pool, "Sleep", "sleep", date(2026, 1, 1), date(2026, 3, 20), 1)
        self.assertEqual([c.kwargs["ttl"] for c in source.call.call_args_list], [18 * 86400, garmin.SHORT, garmin.SHORT])

    def test_bad_requests(self):
        for query, status in (("", 404), ("view=nope", 404), ("view=day", 400), ("view=day&date=x", 400), ("view=activity&id=../1", 400),
                              ("view=overview&tz=../../etc", 400), ("view=overview&tz=No/Where", 400)):
            with patch("traceback.print_exc"): self.assertEqual(web.answer(Demo(), query)[0], status, query)


class Key(unittest.TestCase):
    def start(self, env_file, accepted="good-key"):
        """Checks the key from an .env file in an otherwise empty setup; returns why it stopped, or None."""
        def token(_, key):
            if key != accepted: raise http_error(400)
        with tempfile.TemporaryDirectory() as home, patch.dict("os.environ", {"USERPROFILE": home, "HOME": home}), patch("builtins.print"), \
                patch("app.PersonalApiAuthenticator.obtain_token", token), patch("app.ROOT", Path(home)):
            os.environ.pop("GARMIN_PERSONAL_API_KEY", None)
            (Path(home) / ".env").write_text(env_file, encoding="utf-8")
            try: app.check_key()
            except SystemExit as e: return str(e)

    def test_key_from_env_file(self):
        for text in ("GARMIN_PERSONAL_API_KEY=good-key", "# note\n GARMIN_PERSONAL_API_KEY = \"good-key\" \n", "\ufeffGARMIN_PERSONAL_API_KEY=good-key"):
            self.assertIsNone(self.start(text))
        self.assertIn("did not accept", self.start("GARMIN_PERSONAL_API_KEY=wrong"))
        self.assertIn("No key yet", self.start("GARMIN_PERSONAL_API_KEY=\n"))
        self.assertIn("invisible", self.start("GARMIN_PERSONAL_API_KEY=\x16\x16\x16"))


class Cache(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.live = garmin.Live(Path(self.dir.name) / "c.db")
        self.client = Mock()
        self.live.connect = Mock(return_value=self.client)
        self.addCleanup(lambda: (self.live.db.close(), self.dir.cleanup()))

    def test_ttl_and_refresh(self):
        self.client.x.side_effect = [1, 2, 3]
        self.assertEqual([self.live.call("x"), self.live.call("x"), self.live.call("x", since=time.time() + 1)], [1, 1, 2])
        self.assertEqual(self.live.call("x", ttl=garmin.FOREVER, since=time.time() + 1), 2)

    def test_a_copy_from_before_the_period_settled_is_fetched_again(self):
        today = date(2026, 3, 20)
        ttl = garmin.keep_for(today - timedelta(days=40), today)  # settled 10 days ago
        self.client.x.side_effect = ["partial", "complete"]
        for expected, days_ago in (("partial", 35), ("complete", 5), ("complete", 0)):
            self.assertEqual(self.live.call("x", ttl=ttl), expected)
            self.live.db.execute("update cache set at = ?", (time.time() - days_ago * 86400,))

    def test_rejected_token_is_replaced_once(self):
        self.client.x.side_effect = [http_error(401), 7]
        self.assertEqual(self.live.call("x"), 7)
        self.live.connect.assert_called_with(stale=self.client)

    def test_rate_limit_pauses_all_calls(self):
        self.client.x.side_effect = http_error(429)
        for _ in range(3):
            with self.assertRaises(garmin.RateLimited): self.live.call("x")
        self.assertEqual(self.client.x.call_count, 1)

    def test_failed_refresh_keeps_the_last_good_answer(self):
        self.client.x.side_effect = [5, http_error(500)]
        load = garmin.Loader(self.live)
        load.get("X", "x", start=1)
        load.since = time.time() + 1
        self.assertEqual((load.get("X", "x", start=1, ttl=60), list(load.problems)), (5, ["X"]))


if __name__ == "__main__":
    unittest.main()
