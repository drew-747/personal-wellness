"""Reads Garmin data (cached in data/cache.db) and shapes it for the dashboard."""
import io, json, math, re, sqlite3, threading, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests
from garmin_fit_sdk import Decoder, Stream
from garmin_personal_api import (DEFAULT_BEARER_TOKEN_CACHE_FILE, GarminPersonalApiClient, HttpError,
                                 PersonalApiAuthenticator, resolve_api_key)

FOREVER, SHORT, PULSE = 10**10, 600, 45
SETTLED = timedelta(days=30)  # a watch can sync weeks late, so only older periods are kept for good
HISTORY_DAYS = 365

# Primary muscles count a full set, secondary ones half a set.
MUSCLES = {
    "BENCH_PRESS": (["chest"], ["triceps", "shoulders"]), "PUSH_UP": (["chest"], ["triceps", "shoulders"]),
    "FLYE": (["chest"], ["shoulders"]), "SHOULDER_PRESS": (["shoulders"], ["triceps"]),
    "LATERAL_RAISE": (["shoulders"], []), "SHOULDER_STABILITY": (["shoulders"], []), "SHRUG": (["back"], []),
    "TRICEPS_EXTENSION": (["triceps"], []), "CURL": (["biceps"], ["forearms"]),
    "ROW": (["back"], ["biceps"]), "PULL_UP": (["back"], ["biceps"]),
    "DEADLIFT": (["hamstrings", "glutes"], ["back", "quads"]), "HYPEREXTENSION": (["back"], ["glutes", "hamstrings"]),
    "SQUAT": (["quads"], ["glutes", "hamstrings"]), "LUNGE": (["quads", "glutes"], ["hamstrings"]),
    "LEG_CURL": (["hamstrings"], []), "HIP_RAISE": (["glutes"], ["hamstrings"]), "HIP_STABILITY": (["glutes"], []),
    "HIP_SWING": (["glutes", "hamstrings"], ["core"]), "CALF_RAISE": (["calves"], []), "PLYO": (["quads"], ["calves"]),
    "OLYMPIC_LIFT": (["quads", "back"], ["shoulders", "glutes"]), "CARRY": (["forearms"], ["core", "back"]),
    "CHOP": (["core"], []), "CORE": (["core"], []), "CRUNCH": (["core"], []), "SIT_UP": (["core"], []),
    "PLANK": (["core"], ["shoulders"]), "LEG_RAISE": (["core"], []),
}


class RateLimited(Exception):
    pass


class Live:
    """Garmin's official Personal API client behind a small SQLite cache."""

    def __init__(self, cache_file: Path, token_file=DEFAULT_BEARER_TOKEN_CACHE_FILE):
        cache_file.parent.mkdir(exist_ok=True)
        self.db = sqlite3.connect(cache_file, check_same_thread=False)
        self.db.execute("create table if not exists cache (key text primary key, at real, value text)")
        self.lock, self.auth_lock = threading.Lock(), threading.Lock()
        self.paused_until = 0.0
        self.auth, self.client = PersonalApiAuthenticator(bearer_token_cache_file=token_file), None
        self.token_expires = 0.0

    def connect(self, stale=None):
        """Get a client with a valid token. `stale` is a client whose token was just rejected."""
        with self.auth_lock:
            rejected = stale is not None and stale is self.client
            if self.client is None or rejected or self.token_expires - time.time() < 300:
                token = self.auth.obtain_token(resolve_api_key(), force_refresh=rejected)
                self.client, self.token_expires = GarminPersonalApiClient(token.access_token), token.expires_at
            return self.client

    def cached(self, key):
        with self.lock:
            return self.db.execute("select at, value from cache where key = ?", (key,)).fetchone()

    def last(self, name, *args, ttl=None, **kwargs):
        """The last good answer, however old. For when Garmin is unavailable."""
        row = self.cached(json.dumps([name, args, kwargs], default=str))
        return json.loads(row[1]) if row else None

    def call(self, name, *args, ttl=SHORT, since=0, decode=None, **kwargs):
        """`since` is when new data was last noticed: recent answers saved before that are fetched again."""
        key = json.dumps([name, args, kwargs], default=str)
        row = self.cached(key)
        if row and time.time() - row[0] < ttl and (row[0] >= since or ttl > 3600):
            return json.loads(row[1])
        if time.time() < self.paused_until:
            raise RateLimited
        client = self.connect()
        try:
            try:
                value = getattr(client, name)(*args, **kwargs)
            except HttpError as e:
                if e.status_code != 401:
                    raise
                value = getattr(self.connect(stale=client), name)(*args, **kwargs)
        except HttpError as e:
            if e.status_code == 429:
                self.paused_until = time.time() + 60
                raise RateLimited from e
            raise
        value = decode(value) if decode else value
        with self.lock, self.db:
            self.db.execute("replace into cache values (?, ?, ?)", (key, time.time(), json.dumps(value, default=str)))
        return value


# ---------- helpers ----------

def dig(d, *keys):
    for k in keys:
        d = d.get(k) if isinstance(d, dict) else None
    return d


def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def kilograms(v):
    """The spec says kilograms, but Garmin has historically sent grams."""
    return None if not v else round(v / 1000 if v > 1000 else v, 1)


def clock(v):
    """HH:MM from a local timestamp sent either as ISO text or as epoch milliseconds."""
    if isinstance(v, (int, float)) or isinstance(v, str) and v.isdigit():
        return datetime.fromtimestamp(int(v) / 1000, timezone.utc).strftime("%H:%M")
    m = re.search(r"[T ](\d\d:\d\d)", v or "")
    return m and m[1]


def minute_of_day(v, zone=None):
    """Minutes after midnight in the given time zone (this computer's if none), from a UTC timestamp."""
    if isinstance(v, str) and not v.isdigit():
        t = datetime.fromisoformat(v.replace("Z", "+00:00"))
        t = (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(zone)
    else:
        t = datetime.fromtimestamp(int(v) / 1000, zone)
    return t.hour * 60 + t.minute


def curve(rows, descriptors, wanted, zone=None):
    """[[minute, value]] from Garmin's column-described arrays."""
    cols = {}
    for d in descriptors or []:
        index = next((v for k, v in d.items() if k.lower().endswith("index")), None)
        key = next((v for k, v in d.items() if k.lower().endswith("key")), "")
        cols[key.lower()] = index
    at = next((i for k, i in cols.items() if "timestamp" in k), 0)
    val = next((i for k, i in cols.items() if wanted in k and "timestamp" not in k), 1)
    return [[minute_of_day(r[at], zone), r[val]] for r in rows or [] if len(r) > max(at, val) and r[val] is not None]


def chunks(start: date, end: date, months: int):
    """Calendar-aligned ranges, so finished ones can be cached for good."""
    at = date(start.year, (start.month - 1) // months * months + 1, 1)
    while at <= end:
        n = at.year * 12 + at.month - 1 + months
        nxt = date(n // 12, n % 12 + 1, 1)
        yield at, min(nxt - timedelta(days=1), end)
        at = nxt


def keep_for(end: date, today: date):
    """How long an answer about a period stays good. A copy fetched before the period settled may miss late data, so it is fetched again."""
    settled_days = (today - SETTLED - end).days
    return settled_days * 86400 if settled_days > 0 else SHORT


# ---------- derived numbers ----------

def sport(type_key):
    k = (type_key or "").lower()
    for name, words in {"strength": ["strength"], "run": ["running", "run"], "ride": ["cycling", "biking", "ride", "bmx"],
                        "swim": ["swim"], "walk": ["walk", "hik"]}.items():
        if any(w in k for w in words):
            return name
    return "other"


def readiness(day, usual_rhr):
    """0-100 estimate: the plain average of up to four parts. Garmin's own score is not in the Personal API."""
    clamp = lambda v: max(0, min(100, round(v)))
    parts = {}
    if day.get("score"): parts["sleep"] = clamp(day["score"])
    if day.get("hrv") and day.get("hrvLow") and day.get("hrvHigh"):
        middle = (day["hrvLow"] + day["hrvHigh"]) / 2
        parts["hrv"] = clamp(85 + 100 * (day["hrv"] - middle) / middle)
    if day.get("rhr") and usual_rhr: parts["rhr"] = clamp(85 - 5 * (day["rhr"] - usual_rhr))
    if day.get("bbMax"): parts["battery"] = clamp(day["bbMax"])
    return {"value": round(mean(parts.values())), "parts": parts} if len(parts) >= 2 else None


def training_load(minutes, avg_hr, rest_hr, max_hr):
    """Banister TRIMP: minutes weighted by how much of the heart-rate reserve was used."""
    if not (avg_hr and rest_hr and max_hr and max_hr > rest_hr):
        return None
    r = max(0, min(1, (avg_hr - rest_hr) / (max_hr - rest_hr)))
    return round(minutes * r * 0.64 * math.exp(1.92 * r))


def pretty(name):
    return (name or "").replace("_", " ").strip().capitalize()


def exercise(e):
    category = (e.get("category") or "UNKNOWN").upper()
    primary, secondary = MUSCLES.get(category, ([], []))
    return {"name": "Unnamed exercise" if category == "UNKNOWN" else pretty(e.get("subCategory") or category), "category": category, "sets": e.get("sets") or 0,
            "reps": e.get("reps") or 0, "volume": round((e.get("volume") or 0) / 1000),
            "max": round((e.get("maxWeight") or 0) / 1000, 1) or None, "primary": primary, "secondary": secondary}


# ---------- FIT files ----------

def decode_activity(zipped: bytes):
    """Kilometre splits, heart rate, route and strength sets from an original activity file."""
    empty = {"splits": [], "hr": [], "route": [], "elevation": [], "sets": []}
    if zipped[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(zipped)) as z:
            name = next((n for n in z.namelist() if n.lower().endswith(".fit")), None)
            if not name:
                return empty
            zipped = z.read(name)
    stream = Stream.from_byte_array(bytearray(zipped))
    if not Decoder(stream).is_fit():
        return empty
    stream.reset()
    messages, _ = Decoder(stream).read()
    return shape_activity(messages)


def shape_activity(m):
    records = [r for r in m.get("record_mesgs", []) if r.get("timestamp")]
    pauses, stopped = [], None
    for e in m.get("event_mesgs", []):
        if e.get("event") != "timer": continue
        if str(e.get("event_type", "")).startswith("stop"): stopped = stopped or e["timestamp"]
        elif e.get("event_type") == "start" and stopped:
            pauses.append((stopped, e["timestamp"])); stopped = None

    def moving(t):
        return (t - records[0]["timestamp"]).total_seconds() - sum(
            (min(t, b) - a).total_seconds() for a, b in pauses if t > a)

    track = [(moving(r["timestamp"]), r["distance"], r.get("heart_rate")) for r in records if r.get("distance") is not None]
    thin = lambda xs, n=200: xs[::max(1, len(xs) // n)]
    degrees = 180 / 2**31
    return {
        "splits": km_splits(track),
        "hr": thin([[round(moving(r["timestamp"])), r["heart_rate"]] for r in records if r.get("heart_rate")]),
        "route": thin([[round(r["position_lat"] * degrees, 5), round(r["position_long"] * degrees, 5)] for r in records
                       if r.get("position_lat") is not None and r.get("position_long") is not None], 400),
        "elevation": thin([[round(r["distance"]), round(r.get("enhanced_altitude", r.get("altitude")), 1)] for r in records
                           if r.get("distance") is not None and r.get("enhanced_altitude", r.get("altitude")) is not None]),
        "sets": [{"category": str(first(s.get("category")) or "unknown").upper(), "reps": s.get("repetitions"),
                  "kg": s.get("weight"), "seconds": s.get("duration")}
                 for s in m.get("set_mesgs", []) if s.get("set_type") in ("active", 1)],
    }


def first(v):
    return next((x for x in v if x is not None), None) if isinstance(v, (list, tuple)) else v


def km_splits(track):
    """[(seconds, metres, bpm)] -> one entry per kilometre, plus a last part of at least 200 m."""
    out, mark, began, beats = [], 1000, 0.0, []
    for (t0, d0, _), (t1, d1, hr) in zip(track, track[1:]):
        if hr: beats.append(hr)
        while d1 >= mark and d1 > d0:
            at = t0 + (t1 - t0) * (mark - d0) / (d1 - d0)
            out.append({"km": 1, "pace": round(at - began), "hr": round(mean(beats)) if beats else None})
            began, mark, beats = at, mark + 1000, []
    if track and (left := track[-1][1] - (mark - 1000)) >= 200:
        out.append({"km": round(left / 1000, 2), "pace": round((track[-1][0] - began) / left * 1000),
                    "hr": round(mean(beats)) if beats else None})
    return out


# ---------- what the dashboard asks for ----------

class Loader:
    """Runs calls side by side and collects failures, so one missing metric never blanks the page."""

    def __init__(self, source, since=0):
        self.source, self.since, self.problems, self.error = source, since, {}, None

    def get(self, label, name, *args, quiet=False, **kwargs):
        try:
            return self.source.call(name, *args, since=self.since, **kwargs)
        except RateLimited as e:
            self.error = e
            self.problems["Garmin"] = "is limiting requests. Wait a minute, then refresh to fill in the rest."
        except HttpError as e:
            if e.status_code in (401, 403) and label == "Profile":
                raise
            if not quiet and e.status_code != 404:
                self.error = e
                self.problems[label] = f"did not load (Garmin answered {e.status_code})."
        except requests.RequestException as e:
            self.error = e
            self.problems[label] = "did not load (no connection to Garmin)."
        return self.source.last(name, *args, **kwargs)

    def ranged(self, pool, label, name, start, end, months, **kwargs):
        return [pool.submit(self.get, label, name, a.isoformat(), b.isoformat(), ttl=keep_for(b, end), **kwargs)
                for a, b in chunks(start, end, months)]


def pulse(source, today):
    """One small request that tells whether the watch has synced (or food or water was logged) since last time."""
    d = source.call("get", "/usersummary-service/usersummary/daily", params={"calendarDate": today.isoformat()}, ttl=PULSE) or {}
    synced = d.get("lastSyncTimestampGMT")
    watched = ("totalSteps", "activeKilocalories", "consumedKilocalories", "bodyBatteryMostRecentValue")
    return {"synced": synced and synced[:19] + "Z", "mark": json.dumps([today.isoformat(), synced, *(d.get(k) for k in watched)])}


def overview(source, today, since=0):
    start = today - timedelta(days=HISTORY_DAYS - 1)
    load = Loader(source, since)
    load.get("Profile", "get_user_profile_settings")  # fails loudly when the key is not accepted
    with ThreadPoolExecutor(4) as pool:
        search = lambda a, b, ttl: load.get("Activities", "search_activities", start_date=a, end_date=b, limit=500, ttl=ttl)
        jobs = {
            "daily": load.ranged(pool, "Daily summary", "get_daily_summaries", start, today, 3),
            "sleep": load.ranged(pool, "Sleep", "get_daily_sleep_summaries", start, today, 1),
            "hrv": load.ranged(pool, "Heart rate variability", "get_daily_hrv_summaries", start, today, 1),
            "vo2": load.ranged(pool, "VO2 max", "get_daily_vo2_max", start, today, 3),
            "weight": load.ranged(pool, "Weight", "get_weight_measurements", start, today, 3),
            "acts": [pool.submit(search, a.isoformat(), b.isoformat(), keep_for(b, today))
                     for a, b in chunks(start, today, 3)],
        }
        zones = pool.submit(load.get, "Heart rate zones", "get_heart_rate_zones", ttl=86400)
        age = pool.submit(load.get, "Fitness age", "get_fitness_age", today.isoformat(), ttl=3600)
        cycle = pool.submit(load.get, "Cycle", "get_menstrual_cycle_summary", today.isoformat(), ttl=3600, quiet=True)
        got = {k: [r for j in v if (r := j.result())] for k, v in jobs.items()}
        zones, age, cycle = zones.result() or [], age.result(), cycle.result()

    if load.error and not any(got.values()):
        raise load.error  # nothing to show, so say why instead of drawing an empty year

    days = {(start + timedelta(days=i)).isoformat(): {} for i in range(HISTORY_DAYS)}
    def put(day, values):
        if day in days: days[day].update({k: v for k, v in values.items() if v is not None})

    for d in (d for r in got["daily"] for d in r.get("data") or []):
        put(d.get("calendarDate"), {
            "steps": dig(d, "movement", "steps", "value"), "stepGoal": dig(d, "movement", "steps", "goal"),
            "meters": dig(d, "movement", "steps", "distanceInMeters"), "floors": dig(d, "movement", "floorsAscended", "value"),
            "kcal": dig(d, "calories", "burnedTotal"), "kcalActive": dig(d, "calories", "burnedActive"),
            "eaten": dig(d, "calories", "consumedValue") or None,
            "rhr": dig(d, "heartRate", "restingValue"), "hrMin": dig(d, "heartRate", "minValue"), "hrMax": dig(d, "heartRate", "maxValue"),
            "moderate": dig(d, "intensityMinutes", "moderate"), "vigorous": dig(d, "intensityMinutes", "vigorous"),
            "minutesGoal": dig(d, "intensityMinutes", "goal"),
            # Garmin sends negative stress levels when there was not enough data.
            "stress": s if (s := dig(d, "stress", "avgLevel")) and s > 0 else None,
            "bbMax": dig(d, "bodyBattery", "maxValue"), "bbMin": dig(d, "bodyBattery", "minValue"), "bbNow": dig(d, "bodyBattery", "latestValue"),
            "bbUp": dig(d, "bodyBattery", "chargedValue"), "bbDown": dig(d, "bodyBattery", "drainedValue"),
            "breath": dig(d, "respiration", "avgValue"), "spo2": dig(d, "pulseOx", "avgValue"),
            "water": dig(d, "hydration", "consumedInFractionalMl") or None, "waterGoal": dig(d, "hydration", "goalInFractionalMl")})
    for s in (s for r in got["sleep"] for s in r):
        if not s.get("sleepTimeSeconds"): continue
        put(s.get("calendarDate"), {
            "sleep": s["sleepTimeSeconds"], "deep": s.get("deepSleepSeconds"), "light": s.get("lightSleepSeconds"),
            "rem": s.get("remSleepSeconds"), "awake": s.get("awakeSleepSeconds"), "nap": s.get("napTimeSeconds") or None,
            "score": dig(s, "sleepScores", "overall", "value"), "bed": clock(s.get("sleepStartTimestampLocal")),
            "wake": clock(s.get("sleepEndTimestampLocal")), "need": dig(s, "sleepNeed", "actual"),
            "feedback": pretty(re.sub("^(POSITIVE|NEGATIVE)_", "", s.get("sleepScoreFeedback") or "")) or None,
            "sleepHr": s.get("avgHeartRate"), "sleepStress": s.get("avgSleepStress"), "sleepSpo2": s.get("averageSpO2Value")})
    for h in (h for r in got["hrv"] for h in r.get("hrvSummaries") or []):
        put(h.get("calendarDate"), {"hrv": h.get("lastNightAvg"), "hrvWeek": h.get("weeklyAvg"), "hrvStatus": pretty(h.get("status")) if h.get("status") not in (None, "NONE", "INVALID") else None,
                                    "hrvLow": dig(h, "baseline", "balancedLow"), "hrvHigh": dig(h, "baseline", "balancedUpper")})
    for v in (v for r in got["vo2"] for v in r):
        for field, part in (("vo2", "generic"), ("vo2Bike", "cycling")):
            if p := v.get(part): put(p.get("calendarDate"), {field: p.get("vo2MaxPreciseValue") or p.get("vo2MaxValue")})
    for w in (w for r in got["weight"] for w in r.get("dailyWeightSummaries") or []):
        x = w.get("latestWeight") or {}
        put(w.get("summaryDate"), {"weight": kilograms(x.get("weight")), "fat": x.get("bodyFat"), "muscle": kilograms(x.get("muscleMass")),
                                   "bmi": x.get("bmi"), "bodyWater": x.get("bodyWater")})

    rows = [{"date": k, **v} for k, v in days.items()]
    for i, d in enumerate(rows):
        d["usualRhr"] = (r := mean(p.get("rhr") for p in rows[max(0, i - 28):i])) and round(r, 1)
        d["ready"] = readiness(d, d["usualRhr"])

    max_hr = next((z.get("maxHeartRateUsed") for z in zones if z.get("maxHeartRateUsed")), None)
    acts = {}
    for a in (a for r in got["acts"] for a in r):
        day, stride = (a.get("startTimeLocal") or "")[:10], a.get("avgStrideLength")
        minutes = (a.get("duration") or 0) / 60
        at = days.get(day, {})
        acts[a["activityId"]] = {
            "id": a["activityId"], "name": a.get("activityName") or "Activity", "date": day, "time": (a.get("startTimeLocal") or "")[11:16],
            "type": pretty(dig(a, "activityType", "typeKey")), "sport": sport(dig(a, "activityType", "typeKey")),
            "seconds": round(a.get("duration") or 0), "meters": round(a.get("distance") or 0), "speed": a.get("averageSpeed"),
            "kcal": a.get("calories"), "hr": a.get("averageHR"), "hrMax": a.get("maxHR"), "climb": a.get("elevationGain"),
            "cadence": a.get("averageRunningCadenceInStepsPerMinute") or a.get("averageBikingCadenceInRevPerMinute"),
            "power": a.get("avgPower"), "stride": stride, "pr": bool(a.get("isPR")),
            "aerobic": a.get("aerobicTrainingEffect"), "anaerobic": a.get("anaerobicTrainingEffect"),
            "load": training_load(minutes, a.get("averageHR"), at.get("rhr"), max_hr or 190),
            "exercises": [exercise(e) for e in a.get("summarizedExerciseSets") or []]}
    return {
        "today": today.isoformat(), "demo": bool(getattr(source, "demo", False)), "problems": load.problems,
        "days": rows, "activities": sorted(acts.values(), key=lambda a: (a["date"], a["time"]), reverse=True),
        "zones": [{"sport": pretty(z.get("sport")), "max": z.get("maxHeartRateUsed"),
                   "floors": [z.get(f"zone{i}Floor") for i in range(1, 6)]} for z in zones],
        "age": (age[0] if isinstance(age, list) and age else age if isinstance(age, dict) else None),
        "cycle": {k: cycle.get(k) for k in ("dayInCycle", "daysUntilNextPhase", "predictedCycleLength", "periodLength")}
                 if isinstance(cycle, dict) and cycle.get("dayInCycle") else None}


def day(source, today, iso, zone=None, since=0):
    ttl, load = keep_for(date.fromisoformat(iso), today), Loader(source, since)
    hr = load.get("Heart rate", "get_daily_heart_rate", iso, ttl=ttl) or {}
    battery = first(load.get("Body Battery", "get_daily_body_battery", iso, iso, chunks=24, ttl=ttl)) or {}
    hrv = load.get("Heart rate variability", "get_daily_hrv", iso, ttl=ttl) or {}
    return {"problems": load.problems,
            "hr": curve(hr.get("heartRateValues"), hr.get("heartRateValueDescriptors"), "heart", zone),
            "battery": curve(battery.get("bodyBatteryValuesArray"), battery.get("bodyBatteryValueDescriptorDTOList"), "level", zone),
            "hrv": [[clock(r.get("readingTimeLocal")), r["hrvValue"]] for r in hrv.get("hrvReadings") or [] if r.get("hrvValue")]}


def fuel(source, today, since=0):
    load = Loader(source, since)
    dates = [(today - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    with ThreadPoolExecutor(4) as pool:
        logs = list(pool.map(lambda d: load.get("Food log", "get_daily_food_logs", d, ttl=1800), dates))
    keep = ("calories", "protein", "carbs", "fat")
    pick = lambda d: {k: d.get(k) for k in keep} if d else None
    return {"problems": load.problems, "days": [{
        "date": d, "eaten": pick(dig(l or {}, "dailyNutritionContent")), "goal": pick(dig(l or {}, "dailyNutritionGoals")),
        "meals": [{"name": pretty(dig(x, "meal", "mealName")), **(pick(x.get("mealNutritionContent")) or {}),
                   "foods": [dig(f, "foodMetaData", "foodName") for f in x.get("loggedFoods") or [] if dig(f, "foodMetaData", "foodName")]}
                  for x in (l or {}).get("mealDetails") or []]} for d, l in zip(dates, logs)]}


def activity(source, activity_id):
    return source.call("download_activity", int(activity_id), ttl=FOREVER, decode=decode_activity)
