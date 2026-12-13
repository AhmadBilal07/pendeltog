# Pendeltog

**An always-on train clock for commuters.** Leave it on a phone, tablet, laptop or TV by the door, and at a glance it tells you the time, the weather, the next train you can actually catch, its track and when to leave home.

Behind it runs an animated valley scene with a Vy train that follows the real sun, the season and the weather. Pendeltog is a free web app: nothing to download from a store, no account and no server. Departures come live from Entur and weather from MET Norway.

**Open it:** [pendeltog.vercel.app](https://pendeltog.vercel.app) · **Try it with sample data:** [demo](https://pendeltog.vercel.app/?demo)

---

## Features

| | Feature | What it does |
|---|---|---|
| 🚆 | **Next catchable train** | Skips trains you can no longer reach, using your walk time to each track |
| ⏱️ | **When to leave** | "Leave in 4 min", then "Run now" when it gets tight |
| 📋 | **After that** | The next three departures, with their line and track |
| 🗒️ | **Detailed schedule** | Tap the next-train box for the full departure board |
| ⚠️ | **Honest about problems** | Delays, cancellations, replacement buses, track changes and uncertain times |
| 🌦️ | **Weather** | Temperature, conditions, feels-like and wind from MET Norway |
| 🌄 | **Living scene** | Day and night follow the real sun; snow, rain, fog and thunder follow the weather |
| 🌙 | **Night dimming** | Dims to just the clock and weather at night, on your own schedule |
| 🕐 | **12- or 24-hour clock** | Show times as "9:05 PM" or "21:05"; switch it in Settings |
| 🔆 | **Stays awake** | Keeps the screen on, and shifts slightly over time to protect it from burn-in |
| 📍 | **Any route in Norway** | Search for your stations, or use your location to find the nearest one |
| 📴 | **Works offline** | Shows the last departures it fetched, clearly marked, when the internet drops |
| 📱 | **Installs like an app** | Full screen on iPhone, Android, laptop and TV; settings stay on each device |

---

## Demo links

Demo links run the real app on sample departures, labelled "Demo data", so they work any time of day. A small "Test time" label shows when a link sets the clock.

### ⏩ A whole day in 2 minutes

**[▶ Watch 24 hours, sped up](https://pendeltog.vercel.app/?demo&weather=cycle&at=00:00&speed=720)**

The clock runs 720× faster: from midnight through sunrise, day and sunset to night, with the weather changing through the day.

More to leave running:

| Demo | Link |
|---|---|
| 📅 A year of days: the seasons and the moon, two minutes a day | [open](https://pendeltog.vercel.app/?demo&weather=cycle&at=2026-01-01T00:00&speed=720&skip=37) |
| 🔁 Tour: a new situation and new weather every 5 minutes | [open](https://pendeltog.vercel.app/?demo=cycle) |

### 🌦️ Every scene

| Scene | Time | Link |
|---|---|---|
| ☀️ Clear day | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=clear&at=12:00) |
| 🌤️ Partly cloudy | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=partly&at=12:00) |
| ☁️ Cloudy | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=cloudy&at=12:00) |
| 🌫️ Fog | 09:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=fog&at=09:00) |
| 🌦️ Showers | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=showers&at=12:00) |
| 🌧️ Rain, day | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=rain&at=12:00) |
| 🌧️ Rain, night | 23:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=rain&at=23:00) |
| 🌨️ Sleet | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=sleet&at=12:00) |
| ❄️ Light snow, day | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=light-snow&at=12:00) |
| ❄️ Light snow, night | 23:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=light-snow&at=23:00) |
| 🌨️ Heavy snow, day | 12:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=heavy-snow&at=12:00) |
| 🌨️ Heavy snow, night | 23:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=heavy-snow&at=23:00) |
| ⛈️ Thunder | 20:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=thunder&at=20:00) |
| 🌅 Sunset | 16:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=clear&at=16:00) |
| 🌌 Clear night | 23:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=clear&at=23:00) |
| 🌸 Spring morning | 1 May, 07:30 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=partly&at=2026-05-01T07:30) |
| 🌞 Midsummer evening | 21 June, 22:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=clear&at=2026-06-21T22:00) |
| 🍂 Autumn afternoon | 10 October, 15:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=cloudy&at=2026-10-10T15:00) |
| 🎄 Christmas Eve | 24 December, 16:00 | [open](https://pendeltog.vercel.app/?demo=on-time&weather=light-snow&at=2026-12-24T16:00) |

### 🚦 Every train situation

| Situation | What you see | Link |
|---|---|---|
| ✅ On time | "Leave in …" | [open](https://pendeltog.vercel.app/?demo=on-time&weather=clear&at=12:00) |
| 🕐 Delayed | The delay in red, and the conductor waves a "+4 min" flag | [open](https://pendeltog.vercel.app/?demo=delayed&weather=clear&at=12:00) |
| ❌ Cancelled | The cancelled train is named, and the next one you can catch is shown | [open](https://pendeltog.vercel.app/?demo=cancelled&weather=clear&at=12:00) |
| 🏃 Earlier train too tight | The next one you can reach, with a note | [open](https://pendeltog.vercel.app/?demo=too-tight&weather=clear&at=12:00) |
| 🚌 Replacement bus | A bus crosses the bridge instead, with where to board | [open](https://pendeltog.vercel.app/?demo=bus&weather=clear&at=12:00) |
| ❔ Uncertain time | Marked "Estimate uncertain" | [open](https://pendeltog.vercel.app/?demo=uncertain&weather=clear&at=12:00) |
| 🔀 Track changed | The new track | [open](https://pendeltog.vercel.app/?demo=track-changed&weather=clear&at=12:00) |
| ⏭️ Overtaken | A train overtaken by a later one | [open](https://pendeltog.vercel.app/?demo=overtaken&weather=clear&at=12:00) |
| 🌉 No trains | An empty bridge | [open](https://pendeltog.vercel.app/?demo=none&weather=clear&at=12:00) |
| 📴 No internet | The offline screen | [open](https://pendeltog.vercel.app/?demo&offline) |

> **Tip:** tap the next-train box in any demo to open the detailed schedule.

---

## Install it as an app

Installed, Pendeltog opens full screen from your home screen, without the browser's address bar, and works offline. Your route and settings are kept.

### 📱 iPhone and iPad

1. Open **[pendeltog.vercel.app](https://pendeltog.vercel.app)** in **Safari**.
2. Tap the **Share** button (the square with an arrow pointing up). If you don't see it, tap **⋯** first.
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add**. Pendeltog now has its own icon on your home screen.

> **Keep it on all day:** an iPhone may still lock the screen. Set **Settings → Display & Brightness → Auto-Lock → Never**, and keep it on a charger.

### 🤖 Android

1. Open **[pendeltog.vercel.app](https://pendeltog.vercel.app)** in **Chrome**.
2. Tap the **⋮** menu in the top-right corner.
3. Tap **Add to home screen**, then **Install**. Some phones say **Install app** instead.
4. Confirm. Pendeltog now has its own icon on your home screen and in your app list.

> Chrome may also offer an **Install** banner by itself; tapping it does the same. In Samsung Internet, use **☰ → Add page to → Home screen**.

### 💻 Laptop and TV

- **Chrome or Edge on a computer:** click the install icon at the right end of the address bar, then **Install**.
- **Smart TV:** open the address in the TV's browser and leave it running.

### ⚙️ First start

Pick your **From** and **To** stations (or tap the location button to use the nearest one), and you're done. To open settings later, **press and hold anywhere for 2 seconds**, press **S** on a keyboard, or click the **⚙** that appears when you move the mouse.

---

## For developers

Vite, React and TypeScript, with no backend. Needs Node 24 (see `.nvmrc`; with nvm, run `nvm use`).

```sh
npm install
npm run dev          # local development server
npm test             # unit tests (Vitest)
npm run build        # checks the scene page, type-checks and builds the PWA into dist/
npm run preview      # serve the production build locally
```

- **The scene page is generated.** `index.html` is built from `design/prototype-v5.6.html`, `src/scene/bridge.js`, `src/scene/bridge.css` and `src/scene/loader.html`. After changing any of them, run `npm run build:scene`. The build fails if it's out of date.
- **Entur client name.** Entur asks every app to name itself: set `VITE_ENTUR_CLIENT_NAME=<yourname>-pendeltog` in `.env.local` (default `private-pendeltog`).

### Address options

| Option | Effect |
|---|---|
| `?demo` or `?demo=<situation>` | Sample departures: `on-time`, `delayed` (default), `cancelled`, `too-tight`, `bus`, `uncertain`, `track-changed`, `overtaken`, `none`, or `cycle` for a tour |
| `&weather=<kind>` | Sample weather: `clear`, `partly`, `cloudy`, `fog`, `showers`, `rain`, `sleet`, `light-snow`, `heavy-snow`, `thunder`, or `cycle` for all of them through the day |
| `&at=07:30` or `&at=2026-06-21T23:30` | Run the app at that Oslo time |
| `&speed=60` | Make the clock run 60× faster |
| `&skip=37` | Jump 37 days ahead at every midnight, for the seasons and the moon |
| `&offline` | Pretend there's no internet |
| `?preview` | The original design prototype, with its hand controls |

`at`, `speed` and `skip` work together with `?demo` on the live site, and with anything on the dev server. Real use never runs on a test clock.

### How it fits together

```
index.html            Generated: the approved prototype scene + bridge (do not edit by hand)
design/               The approved prototype (never restructured)
src/core/             Pure logic: time (Oslo, DST), departures, the planner, season, sun, weather, settings, demo data
src/display/          Builds the display state the scene shows (card, board, scene settings): one pure function
src/data/             Entur and MET clients and parsers, refresh rules, the offline cache
src/app/              Refresh scheduling, the once-a-second display loop and the board timer
src/scene/            bridge.js, bridge.css and the loader (drive the prototype from app state)
src/ui/               React UI above the scene: settings and the station picker
tools/                The scene builder and the test clock
tests/                Vitest unit tests
```

The scene, the next-train box and the departure board are the prototype's own markup, filled in by `bridge.js` from one display state the app sends once a second. React draws only the app's own screens on top (settings, the station picker), so the artwork and animation are never re-implemented.

---

## Credits

- **Departures:** [Entur](https://entur.no) (NLOD). **Weather and sunrise:** [MET Norway](https://www.met.no) (CC BY 4.0 / NLOD).
- The scene's train is Vy-styled and shows "VY". Pendeltog is a free, non-commercial app shared among commuters, and is not affiliated with Vy.
