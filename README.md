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

Today, Strength, Workouts, Recovery, Body, Fuel, Trends and Calendar.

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

## Development

- Tests: `uv run test_garmin.py`
- Rebuild the 3D figure: `uv run tools/build_body.py`

Figure: [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, CC0. Photo: [Snowy mountain range](https://commons.wikimedia.org/wiki/File:Snowy_mountain_range.jpg), CC0. Font: Manrope, OFL. 3D: three.js, MIT.
