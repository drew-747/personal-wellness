"""Made-up data in the exact shape of Garmin's Personal API, for --demo and for the tests."""
import math
from datetime import date, datetime, timedelta, timezone
from random import Random

from garmin_fit_sdk import Encoder

RUN, RIDE, STRENGTH, WALK = "running", "indoor_cycling", "strength_training", "walking"
WEEK = {0: STRENGTH, 1: RIDE, 3: RUN, 4: STRENGTH, 5: RIDE, 6: RUN}
LOWER = [("DEADLIFT", "BARBELL_DEADLIFT", 3, 5, 105), ("SQUAT", "BARBELL_BACK_SQUAT", 4, 5, 78), ("LUNGE", "DUMBBELL_LUNGE", 3, 10, 18),
         ("CALF_RAISE", "STANDING_CALF_RAISE", 3, 12, 40), ("PLANK", "PLANK", 3, 1, 0)]
UPPER = [("BENCH_PRESS", "BARBELL_BENCH_PRESS", 4, 6, 62), ("ROW", "BARBELL_ROW", 4, 5, 54), ("SHOULDER_PRESS", "OVERHEAD_BARBELL_PRESS", 3, 5, 38),
         ("PULL_UP", "PULL_UP", 3, 8, 0), ("CURL", "DUMBBELL_CURL", 3, 10, 12), ("TRICEPS_EXTENSION", "TRICEPS_PRESSDOWN", 2, 12, 22)]


def days(a, b):
    a, b = date.fromisoformat(a), min(date.fromisoformat(b), date.today())
    return [a + timedelta(days=i) for i in range((b - a).days + 1)]


def rng(d, salt=""):
    return Random(f"{d}{salt}")


def form(d):
    """0 to 1 over the past year, so trends have a direction."""
    return max(0, min(1, 1 - (date.today() - d).days / 365))


class Demo:
    demo = True

    def call(self, name, *args, ttl=None, since=None, decode=None, **kwargs):
        value = getattr(self, name)(*args, **kwargs)
        return decode(value) if decode else value

    def last(self, name, *args, **kwargs):
        return None

    def get(self, path, params):
        """The one-day summary, with a watch that syncs every five minutes."""
        now = datetime.now(timezone.utc)
        synced = now.replace(minute=now.minute // 5 * 5, second=0, microsecond=0, tzinfo=None)
        return {"lastSyncTimestampGMT": synced.isoformat() + ".000", "totalSteps": 1}

    def get_user_profile_settings(self):
        return {"displayName": "Sample", "measurementSystem": "metric"}

    def get_heart_rate_zones(self):
        return [{"sport": "DEFAULT", "maxHeartRateUsed": 190, "zone1Floor": 95, "zone2Floor": 114, "zone3Floor": 133, "zone4Floor": 152, "zone5Floor": 171}]

    def get_fitness_age(self, d):
        return [{"chronologicalAge": 34, "fitnessAge": 29.4, "achievableFitnessAge": 27.0, "previousFitnessAge": 29.8, "components": {
            "vigorousDaysAvg": {"value": 2.6, "targetValue": 3, "potentialAge": 28.9}, "rhr": {"value": 48},
            "vigorousMinutesAvg": {"value": 96}, "bmi": {"value": 23.8, "targetValue": 22.6, "potentialAge": 27.9}}}]

    def get_menstrual_cycle_summary(self, d):
        return None

    def get_daily_summaries(self, a, b):
        out = []
        for d in days(a, b):
            r, today = rng(d), d == date.today()
            steps, hard = r.randint(5200, 13800), WEEK.get(d.weekday())
            top = r.randint(68, 98)
            out.append({"calendarDate": d.isoformat(), "movement": {"steps": {"value": steps, "goal": 9000, "distanceInMeters": steps * .76}, "floorsAscended": {"value": r.randint(2, 22), "goal": 10}},
                        "calories": {"burnedTotal": 1900 + steps // 20 + (450 if hard else 0), "burnedActive": steps // 20 + (450 if hard else 0), "consumedValue": r.randint(2100, 2900)},
                        "heartRate": {"minValue": 42, "maxValue": r.randint(120, 182), "restingValue": round(54 - 6 * form(d) + r.gauss(0, 1.3))},
                        "intensityMinutes": {"goal": 150, "moderate": r.randint(5, 40), "vigorous": r.randint(20, 55) if hard in (RUN, RIDE) else 0},
                        "stress": {"avgLevel": r.randint(18, 44), "maxLevel": 88}, "bodyBattery": {"maxValue": top, "minValue": r.randint(12, 35), "latestValue": 48 if today else 22, "chargedValue": r.randint(45, 75), "drainedValue": r.randint(45, 75)},
                        "respiration": {"avgValue": 14}, "pulseOx": {"avgValue": r.randint(94, 98)}, "hydration": {"goalInFractionalMl": 2800, "consumedInFractionalMl": r.randint(1400, 3300)}})
        return {"data": out}

    def get_daily_sleep_summaries(self, a, b):
        out = []
        for d in days(a, b):
            r = rng(d, "sleep"); total = round(r.gauss(26600, 2100)); deep, rem = round(total * r.uniform(.14, .22)), round(total * r.uniform(.18, .26))
            bed = datetime.combine(d - timedelta(days=1), datetime.min.time()) + timedelta(hours=22, minutes=50 + r.randint(-25, 40)); awake = r.randint(300, 2400)
            score = max(35, min(97, round(82 + (total - 26600) / 260 + (deep / total - .18) * 120)))
            out.append({"calendarDate": d.isoformat(), "sleepTimeSeconds": total, "deepSleepSeconds": deep, "remSleepSeconds": rem, "lightSleepSeconds": total - deep - rem, "awakeSleepSeconds": awake,
                        "sleepStartTimestampLocal": bed.isoformat(), "sleepEndTimestampLocal": (bed + timedelta(seconds=total + awake)).isoformat(), "sleepScores": {"overall": {"value": score}},
                        "sleepNeed": {"actual": 480}, "sleepScoreFeedback": "POSITIVE_LONG_AND_DEEP" if score > 79 else "NEGATIVE_NOT_ENOUGH_REM", "avgHeartRate": 50, "averageSpO2Value": 96})
        return out

    def get_daily_hrv_summaries(self, a, b):
        return {"hrvSummaries": [{"calendarDate": d.isoformat(), "lastNightAvg": round(56 + 8 * form(d) + rng(d, "hrv").gauss(0, 4.5)), "weeklyAvg": round(56 + 8 * form(d)), "status": "BALANCED",
                                  "baseline": {"lowUpper": 50, "balancedLow": round(51 + 8 * form(d)), "balancedUpper": round(63 + 8 * form(d))}} for d in days(a, b)]}

    def get_daily_vo2_max(self, a, b):
        return [{"generic": {"calendarDate": d.isoformat(), "vo2MaxPreciseValue": round(46 + 5 * form(d) + rng(d, "vo2").gauss(0, .2), 1)}} for d in days(a, b) if WEEK.get(d.weekday()) == RUN]

    def get_weight_measurements(self, a, b):
        return {"dailyWeightSummaries": [{"summaryDate": d.isoformat(), "latestWeight": {"weight": round(78.5 - 3 * form(d) + rng(d, "kg").gauss(0, .35), 1), "bodyFat": round(18.5 - 3 * form(d), 1), "muscleMass": 60, "bmi": 23.8}}
                                         for d in days(a, b) if d.weekday() in (0, 3, 5)]}

    def search_activities(self, start_date, end_date, limit):
        out = []
        for d in days(start_date, end_date):
            kind, r = WEEK.get(d.weekday()), rng(d, "act")
            if not kind or r.random() < .12: continue
            a = {"activityId": d.toordinal(), "startTimeLocal": f"{d} {r.choice(['06:40', '07:15', '17:50', '18:20'])}:00", "activityType": {"typeKey": kind}, "averageHR": r.randint(128, 156), "maxHR": r.randint(160, 184), "calories": r.randint(280, 760)}
            if kind == RUN:
                km = 6.1 if d.weekday() == 3 else 12.4; pace = 325 - 26 * form(d)
                a |= {"activityName": f"{'Easy' if km < 8 else 'Long'} run", "distance": km * 1000, "duration": km * pace, "averageSpeed": 1000 / pace, "averageRunningCadenceInStepsPerMinute": 172, "avgStrideLength": 116, "elevationGain": r.randint(20, 90), "aerobicTrainingEffect": 3.2}
            elif kind == RIDE:
                a |= {"activityName": "Indoor ride", "distance": 0, "duration": r.randint(4200, 6500), "avgPower": round(165 + 30 * form(d)), "averageBikingCadenceInRevPerMinute": 88, "aerobicTrainingEffect": 3.6}
            else:
                plan, up = (LOWER if d.weekday() == 0 else UPPER), 1 + .3 * form(d)
                a |= {"activityName": "Strength", "duration": 2900, "averageHR": 108, "summarizedExerciseSets": [
                    {"category": c, "subCategory": s, "sets": n, "reps": n * reps, "maxWeight": round(kg * up / 2.5) * 2500, "volume": n * reps * round(kg * up) * 1000} for c, s, n, reps, kg in plan]}
            out.append(a)
        return out

    def get_daily_heart_rate(self, iso):
        d = datetime.fromisoformat(iso); r = rng(iso, "hr"); end = min(datetime.now(), d + timedelta(days=1)); rows = []
        while d < end:
            h = d.hour + d.minute / 60
            rows.append([int(d.timestamp() * 1000), round((50 if h < 7 else 68) + 6 * math.sin(h) + r.gauss(0, 4) + (75 * math.exp(-((h - 18) * 1.6) ** 2)))])
            d += timedelta(minutes=10)
        return {"heartRateValues": rows, "heartRateValueDescriptors": [{"index": 0, "key": "timestamp"}, {"index": 1, "key": "heartrate"}]}

    def get_daily_body_battery(self, a, b, chunks=None):
        d = datetime.fromisoformat(a); now = datetime.now()
        rows = [[int(t.timestamp() * 1000), round(38 + 7.5 * h if h < 7 else 90 - 3.6 * (h - 7) - (9 if h > 18 else 0))] for h in range(24) if (t := d + timedelta(hours=h)) <= now]
        return [{"date": a, "bodyBatteryValuesArray": rows, "bodyBatteryValueDescriptorDTOList": [{"bodyBatteryValueDescriptorIndex": 0, "bodyBatteryValueDescriptorKey": "timestamp"}, {"bodyBatteryValueDescriptorIndex": 1, "bodyBatteryValueDescriptorKey": "bodyBatteryLevel"}]}]

    def get_daily_hrv(self, iso):
        r = rng(iso, "h"); t = datetime.fromisoformat(iso) - timedelta(hours=1)
        return {"hrvReadings": [{"hrvValue": round(58 + 9 * math.sin(i / 9) + r.gauss(0, 7)), "readingTimeLocal": (t + timedelta(minutes=5 * i)).isoformat()} for i in range(90)]}

    def get_daily_food_logs(self, iso):
        r = rng(iso, "food"); meals = []
        for name, k, food in (("BREAKFAST", 520, "Oats with banana"), ("LUNCH", 780, "Chicken rice bowl"), ("DINNER", 860, "Salmon and potatoes"), ("SNACKS", 310, "Greek yogurt")):
            k += r.randint(-90, 90)
            meals.append({"meal": {"mealName": name}, "mealNutritionContent": {"calories": k, "protein": round(k * .065), "carbs": round(k * .11), "fat": round(k * .034)}, "loggedFoods": [{"foodMetaData": {"foodName": food}}]})
        total = {n: sum(m["mealNutritionContent"][n] for m in meals) for n in ("calories", "protein", "carbs", "fat")}
        return {"dailyNutritionContent": total, "dailyNutritionGoals": {"calories": 2600, "protein": 160, "carbs": 300, "fat": 80}, "mealDetails": meals}

    def download_activity(self, activity_id):
        """A real FIT file, so sample data goes through the same decoder as yours."""
        d = date.fromordinal(activity_id); kind = WEEK.get(d.weekday()); t = datetime(d.year, d.month, d.day, 7, tzinfo=timezone.utc)
        a = next(iter(self.search_activities(d.isoformat(), d.isoformat(), 1)))
        e = Encoder(); e.write_mesg({"mesg_num": 0, "type": "activity", "manufacturer": "development", "product": 0, "time_created": t, "serial_number": 1})
        if kind == STRENGTH:
            for x in a["summarizedExerciseSets"]:
                for n in range(x["sets"]):
                    heaviest = n == x["sets"] - 1
                    e.write_mesg({"mesg_num": 225, "timestamp": t, "set_type": "active", "category": [x["category"].lower()], "repetitions": 1 if heaviest and x["category"] == "DEADLIFT" else x["reps"] // x["sets"],
                                  "weight": x["maxWeight"] / 1000 * (1 if heaviest else .85), "duration": 40.0})
            return bytes(e.close())
        far, sec, total = 0.0, 0, a["distance"]
        while far < total or (not total and sec < a["duration"]):
            pace = a["duration"] / total * 1000 * (1.045 - .09 * far / total) if total else 0
            angle = 2 * math.pi * far / total if total else 0
            m = {"mesg_num": 20, "timestamp": t + timedelta(seconds=sec), "heart_rate": round(128 + 26 * min(1, sec / 1500) + 4 * math.sin(sec / 70))}
            if total:
                m |= {"distance": far, "enhanced_altitude": 40 + 18 * math.sin(angle * 2), "position_lat": round((46.5 + .009 * math.sin(angle) + .002 * math.sin(3 * angle)) * 2**31 / 180), "position_long": round((8.0 + .013 * math.cos(angle)) * 2**31 / 180)}
                far += 5000 / pace
            e.write_mesg(m); sec += 5
        return bytes(e.close())
