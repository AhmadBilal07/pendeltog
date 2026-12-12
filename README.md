# Pendeltog

An always-on commuter train clock for any screen: iPhone, Android, laptop or smart TV. It shows the time, the weather, the next train you can realistically catch, its track and when to leave home. Behind it runs an animated, seasonal valley scene (the approved V5.6 design).

Pendeltog is a web app (PWA). It runs entirely in the browser and gets departures from Entur and weather from MET Norway directly, so there is no server. People install it from the browser ("Add to Home Screen" on iPhone, "Install app" in Chrome), and each device keeps its own settings.

> **Work in progress.** This branch (`pendeltog-web`) is rewriting the app for the web. The working Android app is on `main` and tagged `android-baseline`.

## Status

| Step | State |
|---|---|
| 1. Web project: Vite + React + TypeScript, scene page, PWA install and offline cache | Done |
| 2. Port the Android unit tests and the train logic (planner, time, season, sun, weather, parsers, cache) | Done: 111 tests. The screen runs on labelled demo data until step 3. |
| 3. Live data from Entur and MET, cache and error states | Done: live trains and weather, offline cache, honest error states. `?demo` shows labelled sample data. |
| 4. Station picker (search From/To, nearest station) and the settings page | Done: welcome screen on first visit; settings saved on each device. Open with a 2-second press, the S key, or the ⚙ that appears on mouse move or a remote key. |
| 5. Keep the screen awake, night dimming, burn-in shift | Done: Screen Wake Lock (asked again after the app returns or on the next tap), with an Auto-Lock tip where a browser cannot. |
| 6. Free static hosting; test on iPhone, Android, laptop and TV | Next |

## Develop

Needs Node 24 (see `.nvmrc`; with nvm run `nvm use`).

```sh
npm install
npm run dev          # local development server
npm test             # unit tests (Vitest)
npm run build        # checks the scene page, type-checks and builds the PWA into dist/
npm run preview      # serve the production build locally
```

`index.html` is generated. After changing `design/prototype-v5.6.html`, `src/scene/bridge.js` or `src/scene/bridge.css`, run `npm run build:scene`. The build and a unit test fail if it is out of date.

Entur asks every app to name itself: set `VITE_ENTUR_CLIENT_NAME=<yourname>-pendeltog` in `.env.local` (default `private-pendeltog`).

Add `?demo` for clearly labelled sample departures, or `?demo=<situation>` for a particular case: `cancelled`, `too-tight`, `bus`, `uncertain`, `track-changed`, `overtaken`, `on-time`, `none` (default `delayed`). Add `&weather=` for sample weather: `clear`, `partly`, `cloudy`, `fog`, `snow`, `heavy-snow`, `rain`, `sleet`, `thunder`, `showers`, or `cycle` for all of them through the day (try `?demo&weather=cycle&at=2026-12-24T00:00&speed=600`). Add `&offline` to see the no-internet screen. `?demo=cycle` is a tour to leave on screen: the next situation and the next weather every 5 minutes. Add `?preview` to the address to open the original prototype controls (simulated data) for checking weather, seasons and light by hand.

On the dev server (`npm run dev`) only, add `?at=07:30` (today, Oslo time) or `?at=2026-06-21T23:30` to run the whole app at that time, and `&speed=60` to make the clock run faster (on its own, `?speed=60` starts from now). Add `&skip=37` to jump 37 days ahead at every midnight, for the seasons and the moon's phases: `?demo&weather=cycle&at=2026-01-01T00:00&speed=720&skip=37` shows a year of days, two minutes each. Live departures exist only from about today on; for other dates add `&demo`. The weather stays current.

## How it fits together

```
index.html            Generated: the approved prototype scene + bridge (do not edit by hand)
design/               The approved prototype (never restructured)
src/core/             Pure logic: time (Oslo, DST), departures, the planner, season, sun (NOAA), weather, settings, demo data
src/display/          Builds the display state the scene shows (card, board, scene settings): one pure function
src/data/             Entur and MET clients and parsers, refresh rules (retry, backoff, MET's 10-minute floor), the offline cache
src/app/              Refresh scheduling, the once-a-second display loop and the board timer (pauses while hidden)
src/scene/            bridge.js and bridge.css (drive the prototype from app state) and the app <-> scene link
src/ui/               React UI drawn above the scene: settings and the station picker (classes prefixed pt- so the prototype's CSS cannot reach them)
src/main.tsx          App entry
public/               Icons and favicon
tools/build-scene.mjs Builds index.html from the prototype and bridge
tests/                Vitest unit tests
```

The train rules are unchanged from the Android app: the same tests, ported case by case. See the Android README on `main` for the full rules (walk per track, the 6:30 running floor, "Too late now" until 5:00). One change: the "near-home track" exception is gone; any train whose track you can walk to in time counts as catchable, even under the 6:30 running floor.

The scene, the departure card and the departure board are the prototype's own markup, written by `bridge.js` from one display state object the app sends once a second. All text is set with `textContent`. React draws only the app's own screens on top (settings, station picker), so the approved artwork and animation are never re-implemented.

## Attribution and licensing

- Departures: Entur (NLOD). Weather and sunrise: MET Norway (CC BY 4.0 / NLOD).
- The scene's train is Vy-styled and shows "VY". Kept by the owner's choice: Pendeltog is a free, non-commercial app shared among commuters, not affiliated with Vy.

`docs/DEVIATIONS.md` and `docs/screenshots/` describe the Android app on `main`; they will be updated as the web version catches up.
