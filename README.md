# Personal wellness

A private dashboard for your own Garmin Connect data. It runs on your computer, or on Vercel, and gets its data from Garmin's official Personal API.

## Start

1. Create a key at <https://connect.garmin.com/app/settings/personalApiToken>.
2. Put it in a file named `.env` in this folder: `GARMIN_PERSONAL_API_KEY=your-key`. Git ignores this file.
3. Run `uv run app.py`. It checks the key with Garmin first.

To look around with made-up data, run `uv run app.py --demo`.

The key expires after the period you picked in Garmin Connect. To replace it, change `.env` and start again.

## Put it on Vercel

**The hosted version has no password. Anyone who knows its address can see your health data**, including heart rate, sleep, weight and the GPS routes of your workouts. To keep it private, run it only on your computer or turn on Deployment Protection in Vercel for the production address.

```shell
vercel link
vercel env add GARMIN_PERSONAL_API_KEY production
vercel deploy --prod
```

- `.vercelignore` lists the only files that are uploaded. `.env` and `data/` stay on your computer.
- Vercel keeps no files between cold starts, so the first visit after a quiet spell fetches the year from Garmin again.
- When you replace an expired Garmin key, update it in Vercel too, then deploy again.

## Pages

- **Today** combines a daily check-in, the next workout, a race countdown, recent running and lifting, and watch readings. Accept and Skip record your response. Adjust opens a form for you to review.
- **Training** includes Running, Strength, Workouts, Planner and Races. Preview a starter week, edit individual sessions, or log workouts missing from Garmin. Auto matches one workout of the same sport on the same day. Review manual entries after a sync to avoid double counting. Verify race details with organizers. Saving a race never registers you.
- **Recovery** pairs your check-in with sleep and watch data. **Trends** includes weekly, monthly and annual recaps. Older periods may have partial Garmin coverage.
- **More** opens Body, Fuel, Calendar, Journal, Profile and Coach. Set separate training and rest day targets in Profile. You can paste selected context from ChatGPT with its source and date. The app cannot access your chat history.

### Evolt scans

In Body, choose **Import Evolt PDF** or drop a report. The browser reads the first page of the supported Evolt 360 layout locally. Use an unlocked PDF up to 10 MB and five pages. Check the name, date, units and measurements against the original, correct any fields and choose **Save confirmed scan**. Use manual entry for images or other layouts.

Body sorts readings by scan time and supports comparing, editing, deleting and exporting scans. The app retains confirmed values, a file fingerprint and corrections. It discards the PDF and the report name. Suggested nutrition ranges stay separate from your targets.

### Coach

Local answers use rules and your recorded data. Optional AI explanations require an `OPENAI_API_KEY` in your local `.env` and a server restart. Review the editable preview before choosing **Send to OpenAI**. The server sends the preview with coaching instructions to the Responses API with `store: false`. API charges may apply.

## Live updates

While the page is open, it asks Garmin once a minute when your watch last synced, and loads new data as soon as that changes. Garmin gets nothing from the watch between syncs, so to see something right away, open Garmin Connect on your phone.

## What is estimated

Garmin's Personal API leaves some numbers out, so the dashboard works them out (see `garmin.py`):

- **Readiness**: the average of sleep score, HRV against your usual range, resting heart rate against your past 28 days, and Body Battery peak. It is not Garmin's Training Readiness.
- **Training load**: Banister TRIMP, from heart rate and time. It is not Garmin's training load.
- **Sets by muscle**: from the exercise type. Helping muscles count as half a set. Sets your watch could not name are left out, and the page says how many.
- **Kilometer splits**: from the original activity file.

The API gives total time in each sleep stage, not when each stage happened.

## Your data

On your computer, answers from Garmin are kept in `data/cache.db`, which git ignores. Periods that ended more than 30 days ago are fetched once. If you edit or delete an old activity in Garmin Connect, delete `data/cache.db` to fetch everything again.

Your local profile, confirmed measurements, journal and training records live in `data/athlete.db`. Demo mode uses `data/demo.db`. Clearing the Garmin cache leaves both intact. Hosted copies store personal entries in that browser only. Clearing site data can erase those entries. They never sync automatically between devices.

Use **Profile → Download backup** to keep a private JSON copy. Restoring replaces all the personal entries in the current workspace. Backups exclude Garmin data and original PDFs. Keep the database, exports and backups private.

## Development

- Run `uv run python -m unittest` and `node --test test_training.mjs` (Node 22 or newer).
- Rebuild the 3D figure: `uv run tools/build_body.py`

Figure: [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, CC0. Photo: [Snowy mountain range](https://commons.wikimedia.org/wiki/File:Snowy_mountain_range.jpg), CC0. Font: Manrope, OFL. 3D: three.js, MIT.
PDF import uses PDF.js from `pdfjs-dist` 5.4.624, Apache-2.0. The license is in `public/vendor/pdf-LICENSE.txt`.
