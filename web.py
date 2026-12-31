"""Answers the dashboard's data requests. Shared by app.py (your computer) and api/index.py (Vercel)."""
import json, time, traceback
from datetime import datetime
from urllib.parse import parse_qs
from zoneinfo import ZoneInfo

import requests
from garmin_personal_api import GarminPersonalApiError, HttpError

import garmin


def answer(source, query):
    """Turns /api?view=... into (status, data)."""
    q = {k: v[0] for k, v in parse_qs(query).items()}
    try:
        zone = ZoneInfo(q["tz"]) if "tz" in q else None  # the browser's time zone; the server may be in another one
        today = datetime.now(zone).date()
        since = float(q.get("since", 0))
        match q.get("view"):
            case "pulse": return 200, garmin.pulse(source, today)
            case "overview": return 200, {**garmin.overview(source, today, since), "now": time.time()}
            case "day": return 200, garmin.day(source, today, q["date"], zone, since)
            case "fuel": return 200, garmin.fuel(source, today, since)
            case "activity": return 200, garmin.activity(source, q["id"])
        return 404, {"error": "Not found"}
    except HttpError as e:
        hint = " Your API key may be wrong or expired. Correct GARMIN_PERSONAL_API_KEY, then restart or redeploy." if e.status_code in (400, 401, 403) else ""
        return 502, {"error": f"Garmin answered {e.status_code}.{hint}"}
    except garmin.RateLimited:
        return 503, {"error": "Garmin is limiting requests. Wait a minute, then try again."}
    except requests.RequestException:
        return 502, {"error": "Could not reach Garmin. Try again in a minute."}
    except GarminPersonalApiError:
        return 500, {"error": "The Garmin key is missing. Set GARMIN_PERSONAL_API_KEY."}
    except (ValueError, KeyError):
        traceback.print_exc()
        return 400, {"error": "That request could not be read."}
    except Exception:
        traceback.print_exc()
        return 500, {"error": "Something broke while preparing your data. The server log shows the details."}


def send(handler, status, body):
    data = json.dumps(body, separators=(",", ":"), default=str).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(data)
