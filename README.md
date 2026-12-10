# Drammen Train Clock (Android)

An always-on landscape home display for the Drammen → Oslo S commute. It shows the time, the weather, the next train you can realistically catch, its track and when to leave. Behind it runs the approved animated Drammen scene (prototype V5.6).

![Display](docs/screenshots/delayed.png)

## Status

| Milestone (from the brief) | State |
|---|---|
| 1. Visual screen and controls with deterministic fixtures | Done. The bundled scene is the approved V5.6 prototype plus a thin production layer (`tools/display/bridge.{js,css}`) with deliberate differences: the train runs left to right with its nose on the right, rests when no train is due and stands parked for a cancelled one, both text boxes start at one fixed level just below the bridge (headings never move; the boxes grow downward only when the card has a tag), and the scene repaints at most every 10 s. Demo mode and the design preview use fixtures. |
| 2. Clock, countdown, season and solar engines, with tests | Done. 104 JVM unit tests (see "Tests"). |
| 3. Entur and MET integration, cache and error states | Running against the live APIs on a test phone: departures, tracks and the weather forecast load. The 304, 203 and 429 paths and long-run behaviour have not been exercised. |
| 4. Always-on lifecycle, settings, accessibility | Implemented and run on one Android 16 phone. Not endurance-tested. |
| 5. Target-device visual and endurance tests | Open. Needs your hardware. |

The debug build (`assembleDebug`) and the release build (`assembleRelease`, with R8 minification and resource shrinking) both build with AGP 8.7.3. The release APK comes out **unsigned**: signing is not configured. A release build refuses to start while `trainclock.contact` is still the placeholder.

## Before first run (owner decisions)

Edit `gradle.properties` (or override a value in `~/.gradle/gradle.properties`, which keeps your contact details out of the project):

| Property | What to set |
|---|---|
| `trainclock.applicationId` | Your package name. The current value `dev.trainclock.drammen` is a placeholder. |
| `trainclock.enturClientName` | `<company>-<application>`. Entur requires this `ET-Client-Name` header. |
| `trainclock.contact` | Email address or website. MET Norway rejects requests whose User-Agent has no contact details. Release builds fail until this is set. |
| `trainclock.metBaseUrl` | `https://api.met.no`, or your caching proxy (same paths) before any wider distribution. |
| `trainclock.originStopPlace` / `destinationStopPlace` | Defaults: `NSR:StopPlace:11` (Drammen) and `NSR:StopPlace:59872` (Oslo S). |

Also decide the **target device**. `minSdk` is 26 for now. The display page needs an Android System WebView of version 105 or newer (CSS container-query units and the `translate` property). Read and accept the [MET terms](https://api.met.no/doc/TermsOfService) and the Entur terms.

## Build

1. Open the folder in Android Studio (Ladybug or newer, JDK 17).
2. Let Gradle sync. The wrapper is Gradle 8.14.3, with AGP 8.7.3, Kotlin 2.0.21 and Compose BOM 2024.12.01. Accept any version upgrades Studio offers.
3. Run the `app` configuration on a device or emulator in landscape, or use `./gradlew assembleDebug`. The debug APK is written to `app/build/outputs/apk/debug/`.
4. Run unit tests with `./gradlew testDebugUnitTest`.
5. After changing the prototype, `bridge.js` or `bridge.css`, regenerate the display page with `python3 tools/build_display_asset.py`. Add `--check` to see whether the committed asset is up to date without writing anything.

## Using it

- The app opens straight into the clock, without the developer controls. It shows an animated train loader until the first content is ready.
- **Tap the departure card** to open the departure board; tapping it again closes it. The card is outlined in amber while the board is open. The board closes by itself after 20 s, and touching the board restarts the timer. The close button and **Back** also close it.
- **Long-press anywhere on the screen** (hold for about 2 s, without moving) to open Settings; the phone gives a short vibration. There you'll find the default walk time, **walk per track** (track 6 is preset to 7 min; add or remove tracks), buffer, the optional bad-weather walk, Flytoget and replacement-bus filters, keep-screen-on, night dimming with its from/until hours, reduced motion, frame-rate cap, particle density, burn-in shift, refresh interval, stale threshold and demo data, followed by the data attribution. Settings shows no developer or diagnostic information.
- The original prototype controls (the design preview, labelled *PREVIEW · SIMULATED DATA*) are no longer reachable from Settings. Open them from a computer with `adb shell am start -n dev.trainclock.drammen.debug/dev.trainclock.drammen.ui.MainActivity --ez preview true`.
- **Demo data** mode runs the real logic on fixture departures. It's labelled *Demo data* on the card and *Demo data · not live* on the board.

## Architecture

```
app/src/main/
  assets/display/index.html   Approved scene: prototype CSS/SVG/textures/particles + bridge (generated)
  res/                        Splash train loader (animated vector), adaptive launcher icon, themes
  java/dev/trainclock/drammen/
    TrainClockApp.kt, AppContainer.kt   Application and the manual dependency graph (no disk or network work at construction)
    config/      RouteConfig: provider IDs, coordinates, User-Agent (from Gradle properties)
    time/        TimeSource, Oslo formatting, countdown rounding
    domain/      Departure, DepartureFeed, DeparturePlanner, SeasonEngine, SolarCalculator (NOAA), weather mapping
    display/     DisplayStateBuilder composes CardBuilder, BoardBuilder, EnvBuilder; DisplayFormat (shared text),
                 DisplayState (the JSON contract) and DisplayStateJson
    data/        Entur and MET clients (OkHttp), one repository per source, Network/Retry-After, typed provider errors,
                 Backoff, json/ (lenient accessors), entur/ and met/ parsers, cache/ (snapshot store), demo/ fixtures
    settings/    AppSettings (+ SettingsLimits, sanitized()) and the DataStore repository
    ui/          MainActivity (WebView host), DisplayViewModel, SettingsActivity (Compose sections)
design/                       The approved prototype (never restructured)
tools/
  build_display_asset.py      Regenerates the asset from design/prototype-v5.6.html (--check to verify)
  display/bridge.{css,js}     Production layer added to the prototype
docs/                         DEVIATIONS.md and screenshots
```

**Rendering.** The brief allows a locally bundled WebView as the first milestone for visual parity. This build uses that route, so the approved SVG paths, cloud textures, palettes, smoothstep blending, particles, train and conductor are the prototype's. The page loads only from app assets via `WebViewAssetLoader`. All other requests and navigation are blocked. File access is off. JS → native messages go through an origin-restricted `WebMessageListener`; on WebViews without it, a `@JavascriptInterface` fallback is used, which is not origin-restricted. Native → JS sends one JSON object per second, and all text is set with `textContent`. The page contains no business logic. If the WebView renderer process dies, the activity is recreated. A native Compose/Canvas renderer can replace the page later, using the same `DisplayState` contract.

**The decorative train.** The native side decides what it does (`env.scene`) and the page follows:
- *Running*: it crosses the scene left to right while a departure is due within 30 minutes (and while no data has loaded yet).
- *Idle*: after the last train of the day it fades out and rests, together with the two text boxes (the departure card and "After that"). Both come back, and the train starts again from the left edge, 30 minutes before the first train.
- *Cancelled*: if the very next departure is cancelled, the train stands parked and the conductor stands in front of it holding a red flag that reads *Cancelled*.
- A delayed train shows the conductor with a *+N min* flag, as in the prototype.

**Smooth animation.** The prototype repaints the whole scene every 100 ms, which dropped a frame about every second on the test phone. In display mode the bridge checks the light once a second and repaints the scene at most every 10 s (weather, dimming and density changes still repaint at once), and rebuilds the card and board only when their text changes. The progress bars ease between their once-a-second updates.

**Data flow.** The repositories refresh while the display is started.
- Departures refresh every **30 s** by default (30–120 s). After a failure the wait grows from 15 s up to 5 min with jitter, and `Retry-After` is honoured (capped at one hour). When fewer than four running departures fall in the 4-hour window, a second 24-hour request is made; if that one fails, the first result is kept.
- Weather follows `Expires` with `If-Modified-Since` and is never requested more often than every 10 minutes, including after a restart. After a failure it backs off from 10 minutes up to one hour, honouring `Retry-After`.
- Sunrise is fetched once a day, with a local calculation as the fallback; a failed call is retried at most every 30 minutes.
- Each second the view model builds a `DisplayState` from the latest snapshots and the real clock, so countdowns never need network calls. Polling stops when the activity stops (screen off or backgrounded). A step that throws is logged and retried; it never ends the display.
- The last good data is cached to `filesDir/snapshots` (written atomically, off the main thread) and shown with an *Offline · updated …* tag once it is older than the stale threshold. Demo data is never cached.

**Departure selection** (`DeparturePlanner`, see tests). Every comparison is on exact instants; only the display rounds to minutes.

- Expected time falls back to planned time, which is then marked *Timetable only*.
- Delay = (expected − planned) in whole minutes, truncated: 59 s late counts as on time, and an early train shows no delay.
- Minutes to departure = ceil((effective − now) / 1 min). Leave in = floor((effective − now − walk − buffer) / 1 min).
- Walk time is per departure: the walk set for its announced track if there is one (track 6 = 7 min by default), otherwise the default walk. Replacement buses always use the default. In bad-weather mode each track gets the same extra minutes as the default, and bad weather can never shorten the walk.
- **The countdown of the soonest train decides what the card says:**

  | Time left | Card |
  |---|---|
  | at least your walk time | *Leave in N min* (or *Leave now*) |
  | under your walk time, at least **6:30** | *Run now* (urgent); *Leave by* is hidden |
  | under 6:30, at least **5:00** | *Too late now* (urgent). The train stays on the card; the next trains are listed under "After that" |
  | under 5:00 | the train is dropped and the next catchable one is shown |

  Under 6:30, only track 6 can still be caught on foot (using its own shorter walk); every other track needs the 6:30 running floor.
- The selected train is the first non-cancelled one that is catchable (or that is *Too late now*). If an earlier train was dropped, the card reads *Next catchable to Oslo S*, with a tag (*Earlier train cancelled*, *Earlier train too tight* or *Earlier train too late to catch*) and a notice on the board.
- If no loaded train is catchable, the nearest is shown with *May miss train*. If there are none, *No upcoming trains*. No rows are ever invented.
- A missing track shows as *Track —*. A changed track shows the new one on the card with no tag; the board lists it as *Track changed* in that departure's status column only. The "After that" box lists the next three trains with their tracks.
- Uncertain departures and replacement buses show *Leave in ~N min*. The bus walk time is flagged as unverified, and the boarding point is shown only when Entur supplies it.
- Train length is shown only when the provider supplies it. Entur supplies none, so live data is always unknown and the decorative train uses the default four cars. `short` appears only in demo data. Length is never inferred from the line code.

## Tests

104 JVM unit tests. They cover the logic and parsers, not the Android classes.

- `DeparturePlannerTest` covers: the brief's fixture (9:12 → 14 min, leave in 5, delayed 4), exactly 9 minutes, the 6:30 running floor, *Run now*, *Too late now* until 5:00 and the hand-over to the next train, short walks on other tracks, cancelled first train, no trains, only-cancelled trains, may miss, departed trains, scheduled-only, delay going up and down, identical departure times, after midnight, Flytoget and replacement-bus filters, buffer, duplicates, the three-train "following" list and the board limit.
- `TrackWalkTest` covers: track 6 catchable at 8 min, track 3 needing a run at 8 min and skipped well under the floor, unannounced track and a track changed away from 6 using the default walk, buses ignoring track overrides, bad-weather extra time, board leave-by times, and the track-walk codec.
- `DepartureTest` covers: delay truncation, early trains, status precedence, the delay threshold and track-change rules.
- `SettingsTest` covers: dimming windows, bad-weather walk, and clamping of every numeric setting.
- `TimeSeasonSolarTest` covers: 12 AM/PM, the Oslo zone regardless of device zone, DST spring-forward and fall-back (clock, countdowns, minute-of-day and sunrise on those days), leap day, countdown rounding, season continuity and Drammen sunrise/sunset in winter and summer.
- `WeatherMappingTest`, `MetParserTest` and `EnturParserTest` cover: MET symbol → scene mapping, wind chill, degree formatting, MET compact and Sunrise 3.0 parsing, and Entur parsing on a **synthetic** payload shaped after the published schema (Oslo S matched by stop place or parent, non-boarding and non-Oslo services dropped, city buses dropped, replacement-bus and Flytoget detection, a train not calling at Oslo S treated as cancelled, situations), plus GraphQL error handling.
- `DisplayStateBuilderTest` covers: the exact on-screen strings from the brief, the run → too late → may miss sequence, the next train taking over, the train scene (running, resting, parked for a cancelled train), cancelled-first label, offline cold start, stale and demo labels, none, bus, uncertain, track change, board timer, length handling and the "After that" tracks. It also checks that the walk label and the text "Short train" never appear.
- `DisplayStateJsonTest` pins the JSON keys the page reads and checks that awkward text survives escaping.
- `NetworkTest` covers `Retry-After` (seconds, HTTP date, past, malformed, capped) and the mapping from errors to short user messages.
- `CacheAndBackoffTest` covers: snapshot round trips, demo data never cached, corrupt, truncated and old-format files, atomic replacement, and backoff growth, cap and `Retry-After`.

Not covered by unit tests: the repositories and refresh scheduling, DataStore storage, `DisplayViewModel`, the page script (`bridge.js`), the activities and the Compose screens.

The `docs/screenshots/` images were rendered from real `DisplayState` JSON in headless Chromium at 1610×720 and 2400×1080, before the latest scene and layout changes (train direction, text-box level, run rule, parked train). They are not device captures and should be regenerated.

## Attribution and licensing

- Departures: Entur (NLOD). Weather and sunrise: MET Norway (CC BY 4.0 / NLOD). Both are credited in the board footer and in Settings. Yr branding is not used.
- The train livery is *Vy-inspired* and shows "VY". **Review branding and asset rights with Vy before any public distribution.**

See `docs/DEVIATIONS.md` for every deviation from the brief and for open provider questions.
