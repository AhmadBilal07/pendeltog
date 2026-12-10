# Deviations from the brief and open items

## Deviations (deliberate)

1. **Renderer: bundled WebView, not native Compose/Canvas.** The brief allows this as the first milestone for visual parity. It reuses the prototype's artwork and animation code and wraps a few of its functions (`tools/display/bridge.js`). Deliberate differences from the prototype: the train runs left to right with its nose on the right; it rests, with the two text boxes hidden, when no train is due (after the last train until 30 minutes before the first) and stands parked, with the conductor holding a *Cancelled* flag, when the next departure is cancelled; the text boxes start at a fixed level just below the bridge and grow downward only when the card shows a tag; lighting is checked once a second and the scene repainted at most every 10 s; and frame rate and particle density come from Settings. Cost: WebView memory and power use. A native renderer can consume the same `DisplayState` JSON later.
2. **MET Sunrise 3.0 instead of 2.0.** MET terminated Sunrise 2.0 on 1 Sept 2023. Version 3.0 is used, with a local NOAA calculation as fallback.
3. **Date format "Tuesday 8 December" (no comma).** This matches what the prototype actually renders (en-GB `Intl`), not the static placeholder text inside its HTML.
4. **Flytoget excluded by default.** The brief allows airport trains by default only if ticket details are made clear. Flytoget needs its own ticket and that can't be verified here, so it is opt-in in Settings. When included, it is tagged *Flytoget · check ticket*.
5. **Replacement buses included by default,** with the bus artwork, *Bus replacement* instead of a track, an approximate leave time (*~*), and a notice that the walk to the bus stop is not verified. You can exclude them in Settings.
6. **Board weather and attribution:** the footer reads "Entur · MET Norway forecast · updated h:mm", which marks the weather as a forecast without cluttering the home screen.
7. **Settings entry point:** hold a finger anywhere on the screen for about 2 s. There is no visible settings or mic button, as the brief requires.
8. **Bad-weather walk** (12 min in heavy snow or sleet) is optional and **off** by default, as the brief asks.
9. **Night dimming default** is 23:00–06:00. It also lowers the window brightness override and applies the prototype's `data-night` styling.
10. **Per-track walk and the run rule.** Walk is set per track (track 6 = 7 min by default). A train closer than its walk but with at least 6:30 left is catchable by running (*Run now*, *Leave by* hidden). Between 6:30 and 5:00 it stays on the card as *Too late now*; under 5:00 the next catchable train is shown. Under 6:30 only track 6 can still be caught on foot.
11. **After that** lists the next three trains and shows their tracks instead of minutes.
12. **Launch splash and icon.** An animated train loader replaces the launcher icon on the splash screen and holds until the page has content (at most 4 s); the app uses an adaptive launcher icon.
13. **Seat availability is not shown.** The occupancy field was removed from the query, model and display.
14. **No voice trigger.** The optional "Next train" voice phrase was removed, together with the microphone permission and its Settings section. Tap the card to open the board.

## Not verified (needs live access or a device)

- Live **Entur** responses. The GraphQL query was run against the live API (HTTP 200, no errors, 27 calls in 4 h of which 18 reach Oslo S) and the app shows live departures on a test phone. Open questions:
  - **Drammen stop place ID.** `NSR:StopPlace:11` comes from an official 2022 list. One third-party site shows `NSR:StopPlace:59952`, which may be a parent or multimodal ID, or may have changed after the 2025 station rebuild. The app checks the name Entur returns and refuses the data if it does not contain "Drammen" (the reason is written to the log). If it's wrong, change `trainclock.originStopPlace`.
  - **Replacement buses** are detected by `transportSubmode == railReplacementBus`. It's unconfirmed whether rail replacement buses at Drammen are attached to the same stop place.
  - **No "held up" status:** Entur has no explicit field for it, so the app has none. Uncertainty uses `predictionInaccurate`.
  - Cancellation semantics are taken from `cancellation` on the Drammen call and on the Oslo S call. `realTimeJourneyState` and `departureReplacedBy` are not used yet.
  - Whether the `filters` argument should restrict modes server-side. Filtering is currently done client-side.
- **MET**: the forecast loads on the test phone, but the 304, 203 and 429 paths and Sunrise 3.0 have not been exercised, and sunrise falls back to a local calculation when MET is unreachable. A failed weather request backs off from 10 minutes up to an hour.
- **Release build and lint.** The debug build compiles, assembles and runs on a test phone. The release build (R8 and resource shrinking) builds but has not been run, signing is not configured, and lint has not been run.
- WebView performance and thermals on the target hardware, long-run memory, frame pacing at the 30 fps default, and burn-in shift visibility.
- Snow cover uses the calendar estimate only. No snow-depth source is integrated, because no reliable one has been verified.

## Acceptance checklist status (brief §7)

| Item | Status |
|---|---|
| Screenshots vs HTML at 1610×720 and other aspects; no clipping with 2-digit tracks and delays | Done in headless Chromium (flag fits "+120 min"). Those screenshots predate the latest scene and layout changes and need regenerating. Re-check on device. |
| 12 AM/PM, midnight, DST, leap day, seasonal daylight | Unit tested |
| Each weather × day/night × season | Partly checked (clear winter day, heavy-snow night, summer rain). Use the design preview (opened with an `adb` intent, see the README) for the rest. |
| Train normal/short/unknown, conductor, bus, lights | Rendered and checked. Live Entur data never supplies a length, so the train is always drawn with four cars; `short` appears only in demo data. |
| Real-data cases (run, too late, exactly the walk time, delays, cancelled, missing realtime/track, track change, uncertain, none, bus, identical times, midnight) | Unit tested with fixtures. Live data seen for the common cases only. |
| Board open/close/timeout/Back, reduced motion, dimming, rotation/resume | Code written. Device test pending. |
| API timeout, malformed response, 429, stale cache, offline cold start, reconnection | Parser, cache, backoff and offline state unit tested. Network paths pending. |
| Endurance on target hardware | Pending |
