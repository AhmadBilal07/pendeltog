/*
 * Bridge between the Pendeltog app and the approved V5.6 scene.
 *
 * The approved prototype script runs unchanged above this file. This file
 * swaps a handful of its global functions so that, in "display" mode, every
 * value shown on screen comes from the app (window.TrainClock.apply)
 * instead of the prototype's sample fixtures:
 *   - clock/date/departures/board text     -> renderNative()
 *   - lighting minute, season, the day's light phases -> localMinute / calendarMonth / seasonalAnchors
 *   - weather text and visual kind         -> paintAtmosphere wrapper + hidden #weather select
 *   - frame-rate cap and particle density  -> draw / resetParticles wrappers
 *   - lighting update rate                 -> updateLighting / renderLight wrappers (scene repaint every 10 s)
 * In "preview" mode the original prototype behaviour and controls are restored
 * (developer use only; labelled as simulated data).
 *
 * App -> scene: TrainClock.apply(state), TrainClock.setMode('display'|'preview').
 * Scene -> app: window.TrainClockNative.postMessage(name) with name one of onCardTapped, onBoardClose,
 *               onBoardInteraction, openSettings, exitPreview, ready, painted (src/scene/scene.ts).
 * All text is written with textContent; no HTML from the app is ever injected.
 */
(function () {
  'use strict';
  var P = {
    departures: departures, seasonalAnchors: seasonalAnchors, localMinute: localMinute,
    calendarMonth: calendarMonth, paintAtmosphere: paintAtmosphere, resetParticles: resetParticles,
    draw: draw, openBoard: openBoard, closeBoard: closeBoard, updateLighting: updateLighting, renderLight: renderLight
  };
  var S = null, scene = 'running', lastKey = null, recvAt = 0, mode = 'display', lastDraw = 0, lastLightingAt = -Infinity, lastLightPaint = -Infinity, forceLight = false;
  // Sends a message to the app (src/scene/scene.ts installs window.TrainClockNative.postMessage).
  // A method with the message's own name is used instead if present.
  function call(name) {
    try {
      var api = window.TrainClockNative;
      if (!api) return;
      if (typeof api[name] === 'function') api[name]();
      else if (typeof api.postMessage === 'function') api.postMessage(name);
    } catch (e) { /* ignore */ }
  }
  function display() { return mode === 'display'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ---------- time, season and solar inputs ---------- */
  localMinute = function () {
    if (!display() || !S) return P.localMinute();
    var m = S.lightMinute + (performance.now() - recvAt) / 60000;
    return ((m % 1440) + 1440) % 1440;
  };
  calendarMonth = function () { return display() && S ? S.monthFraction : P.calendarMonth(); };
  /*
   * The day's light comes from the app (dayLight in src/core/solar.ts): the phases at the From station's sunrise and
   * sunset, or the midnight-sun / polar-night cycle. When the night does not get fully dark (nightDepth < 1, e.g.
   * southern Norway in June), its darkest point is a 'lightnight' phase mixed between dusk and night, added to the
   * prototype's phase tables at run time.
   */
  var LIGHT_NIGHT = 'lightnight', lightNightDepth = null;
  function mixPhase(a, b, t) {
    var p = {};
    Object.keys(a).forEach(function (k) {
      var x = a[k], y = b[k];
      p[k] = Array.isArray(x) ? x.map(function (v, i) { return typeof v === 'string' ? blend(v, y[i], t) : v + (y[i] - v) * t; })
        : typeof x === 'string' ? blend(x, y, t) : x + (y - x) * t;
    });
    return p;
  }
  function prepareLightNight(depth) {
    if (depth === lightNightDepth) return;
    lightNightDepth = depth;
    phases[LIGHT_NIGHT] = mixPhase(phases.dusk, phases.night, depth);
    lightingDark[LIGHT_NIGHT] = lightingDark.dusk + (lightingDark.night - lightingDark.dusk) * depth;
    lightingLit[LIGHT_NIGHT] = lightingLit.dusk + (lightingLit.night - lightingLit.dusk) * depth;
    // Cloud pictures exist per phase: use the dusk or night ones, whichever this night is closer to.
    var like = depth < 0.5 ? 'dusk' : 'night';
    cloudTextures[LIGHT_NIGHT + ':fair'] = cloudTextures[like + ':fair'];
    cloudTextures[LIGHT_NIGHT + ':overcast'] = cloudTextures[like + ':overcast'];
  }
  seasonalAnchors = function () {
    if (!display() || !S || !S.light) return P.seasonalAnchors();
    var depth = S.light.nightDepth, light = depth < 1;
    if (light) prepareLightNight(Math.round(depth * 100) / 100);
    return S.light.anchors
      .map(function (a) {
        var name = a[0] === 'night' && light ? LIGHT_NIGHT : a[0];
        return [name, Object.assign({}, phases[name], { time: a[1] })];
      })
      .sort(function (a, b) { return a[1].time - b[1].time; });
  };

  /* ---------- weather text (visuals still come from the prototype tables) ---------- */
  paintAtmosphere = function (p, w) {
    P.paintAtmosphere(p, w);
    paintBridge(p);
    if (display()) paintMoon();
    if (display()) writeWeatherText();
  };
  /*
   * The prototype gives the bridge one fixed dark slate, which reads as black against a bright day. It follows
   * the light instead: the scene's brightness (p.dark: 1 by day, .27 at night) mixes night slate with daylight
   * concrete, warmed around sunrise and sunset. Pillars and the deck's edge line are darker shades of it.
   */
  /*
   * The real moon (S.moon, from the app): placed by its azimuth and altitude (east on the left, as the sun rises
   * there in this scene), sinking behind the hills when it sets, and drawn in its actual phase: the lit half
   * plus a terminator ellipse, on the right while waxing and on the left while waning. The prototype still
   * decides when the moon may show (night, clear enough); this only hides it more when it is down.
   */
  // The moon is drawn at radius 27 (the seas are laid out for it) and scaled to the sun's disk (radius 21): in the
  // real sky the two look the same size.
  var MOON_R = 27, MOON_SHOWN_R = 21, moonEl = $('moon'), moonGlow = moonEl.querySelector('circle'), moonLitShape = null, moonBloomShape = null, moonHole = null;
  // Built on first use: the SVG helpers (svgEl, SVGNS) are defined further down this file.
  function initMoon() {
    // A softer, more natural moon than the prototype's flat crescent: a shaded disk with faint seas (maria),
    // lit through a roughened phase shape; only the lit part is drawn.
    var moonDefs = document.querySelector('.landscape defs');
    // Nearly flat shading: the full moon looks like a disk, not a ball.
    var moonShade = svgEl('radialGradient', { id: 'moonShade', cx: '0.5', cy: '0.5', r: '0.5' });
    moonShade.appendChild(svgEl('stop', { offset: 0, 'stop-color': '#fffdf5' }));
    moonShade.appendChild(svgEl('stop', { offset: 0.85, 'stop-color': '#fbf8ee' }));
    moonShade.appendChild(svgEl('stop', { offset: 1, 'stop-color': '#ece8dc' }));
    var moonSoft = svgEl('filter', { id: 'moonSoft', x: '-30%', y: '-30%', width: '160%', height: '160%' });
    // The terminator: roughened by noise (craters and mountains catching the light), then softened, so it is
    // neither a ruler-straight line nor a smooth ellipse. The disk's outer edge stays crisp (clipped below).
    moonSoft.appendChild(svgEl('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.35, numOctaves: 3, seed: 11, result: 'n' }));
    moonSoft.appendChild(svgEl('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: 3.2, xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' }));
    moonSoft.appendChild(svgEl('feGaussianBlur', { in: 'd', stdDeviation: 1.1 }));
    // The seas get ragged, natural edges: their shapes are pushed about by fractal noise, then softened.
    var moonMaria = svgEl('filter', { id: 'moonMaria', x: '-20%', y: '-20%', width: '140%', height: '140%' });
    moonMaria.appendChild(svgEl('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.18, numOctaves: 2, seed: 7, result: 'n' }));
    moonMaria.appendChild(svgEl('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: 3, xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' }));
    moonMaria.appendChild(svgEl('feGaussianBlur', { in: 'd', stdDeviation: 1.8 }));
    var moonDisk = svgEl('clipPath', { id: 'moonDisk' });
    moonDisk.appendChild(svgEl('circle', { r: MOON_R }));
    var moonLitMask = svgEl('mask', { id: 'moonLit', maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: 80, height: 80 });
    moonLitShape = svgEl('path', { id: 'moonLitPath', fill: '#fff', filter: 'url(#moonSoft)' });
    moonLitMask.appendChild(moonLitShape);
    var moonBloom = svgEl('filter', { id: 'moonBloom', x: '-80%', y: '-80%', width: '260%', height: '260%' });
    moonBloom.appendChild(svgEl('feGaussianBlur', { stdDeviation: 5 }));
    // The moon is solid: stars behind it are hidden (its dark part included).
    var moonOcclude = svgEl('mask', { id: 'moonOcclude', maskUnits: 'userSpaceOnUse', x: -2000, y: -3000, width: 6000, height: 6000 });
    moonOcclude.appendChild(svgEl('rect', { x: -2000, y: -3000, width: 6000, height: 6000, fill: '#fff' }));
    moonHole = svgEl('circle', { r: MOON_SHOWN_R + 1, fill: '#000' });
    moonOcclude.appendChild(moonHole);
    moonDefs.append(moonShade, moonSoft, moonMaria, moonDisk, moonLitMask, moonBloom, moonOcclude);
    $('stars').setAttribute('mask', 'url(#moonOcclude)');
    var ext = document.getElementById('starsExt'); if (ext) ext.setAttribute('mask', 'url(#moonOcclude)');
    // The seas, roughly where the real ones are on the near side (in units of a 27-radius disk):
    // Procellarum, Imbrium, Serenitatis, Tranquillitatis, Crisium, Fecunditatis, Nubium, Humorum, Nectaris.
    var SEAS = [
      'M-24 -6C-22 -14 -16 -15 -13 -9C-11 -3 -14 4 -12 9C-14 14 -19 13 -22 8C-25 3 -25 -1 -24 -6Z',
      'M-16 -14C-13 -20 -5 -21 -1 -17C1 -13 -2 -8 -7 -7C-11 -6 -15 -9 -16 -14Z',
      'M2 -15C5 -17 9 -16 10 -13C11 -10 8 -8 5 -8C2 -9 1 -12 2 -15Z',
      'M4 -6C7 -9 13 -8 14 -4C15 0 12 3 8 3C4 2 2 -2 4 -6Z',
      'M17 -10C19 -12 22 -11 22 -8C22 -5 19 -5 17 -6C16 -7 16 -9 17 -10Z',
      'M14 2C16 0 19 1 19 4C19 8 16 9 14 7C13 6 13 4 14 2Z',
      'M-9 7C-6 5 -1 6 0 9C1 13 -3 15 -7 14C-10 13 -11 10 -9 7Z',
      'M-17 10C-15 8 -12 9 -12 12C-12 15 -15 16 -17 14C-18 13 -18 11 -17 10Z',
      'M6 8C8 7 10 8 10 10C10 12 8 13 6 12C5 11 5 9 6 8Z',
    ];
    function moonFace() {
      var g = svgEl('g', { 'clip-path': 'url(#moonDisk)' });
      g.appendChild(svgEl('circle', { r: MOON_R, fill: 'url(#moonShade)' }));
      var maria = svgEl('g', { fill: '#b8b9b4', filter: 'url(#moonMaria)', opacity: 0.22 });
      SEAS.forEach(function (d) { maria.appendChild(svgEl('path', { d: d })); });
      g.appendChild(maria);
      return g;
    }
    var moonBody = svgEl('g', { id: 'moonBody', transform: 'scale(' + (MOON_SHOWN_R / MOON_R).toFixed(4) + ')' });
    moonBloomShape = svgEl('use', { href: '#moonLitPath', fill: '#fff6e0', filter: 'url(#moonBloom)', opacity: 0.5 });
    var litFace = moonFace(); litFace.setAttribute('mask', 'url(#moonLit)');
    moonBody.append(moonBloomShape, litFace);
    var oldDisk = moonEl.querySelector('path'); if (oldDisk) oldDisk.remove();
    moonEl.appendChild(moonBody);
  }
  function paintMoon() {
    var m = S && S.moon;
    if (!m) return;
    if (!moonLitShape) initMoon();
    var x = SCENE_W / 2 + (m.azimuth / 90) * 700, y = 420 - (Math.min(m.altitude, 70) / 55) * 330;
    moonEl.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
    moonHole.setAttribute('cx', x.toFixed(1)); moonHole.setAttribute('cy', y.toFixed(1));
    // The lit part: a half disk on the side facing the sun and a terminator ellipse (lit side drawn to +x, then
    // turned towards the sun as seen on the sky, so a crescent tilts the way the real one does).
    var k = Math.cos(2 * Math.PI * m.phase), rx = (MOON_R * Math.abs(k)).toFixed(2), gibbous = k < 0 ? 1 : 0;
    // The limb side reaches past the rim (the face is clipped to the disk), so the roughening only shows on the terminator.
    var R2 = MOON_R + 5;
    moonLitShape.setAttribute('d', 'M0 ' + -MOON_R + 'L0 ' + -R2 + 'A' + R2 + ' ' + R2 + ' 0 0 1 0 ' + R2 + 'L0 ' + MOON_R + 'A' + rx + ' ' + MOON_R + ' 0 0 ' + gibbous + ' 0 ' + -MOON_R + 'Z');
    var dAz = ((m.sunAzimuth - m.azimuth + 540) % 360) - 180;
    var towardSun = Math.atan2(-(m.sunAltitude - m.altitude), dAz * Math.cos(m.altitude * Math.PI / 180)) * 180 / Math.PI;
    moonLitShape.setAttribute('transform', 'rotate(' + towardSun.toFixed(1) + ')');
    moonGlow.setAttribute('opacity', (0.2 + 0.8 * m.illumination).toFixed(2));
    // Fades out as it sets (from 3° above the horizon to 1° below); the hills already cover it near the horizon.
    var up = Math.max(0, Math.min(1, (m.altitude + 1) / 4));
    var shown = parseFloat(moonEl.getAttribute('opacity') || '0') || 0;
    moonEl.style.opacity = String(shown * up);
  }
  /*
   * Flapping birds: the prototype draws its three birds as one fixed path gliding across the sky. Each becomes
   * its own bird whose wing shape is animated (SMIL path morph): the wings bend at the body and the tips travel
   * furthest, the body bobs a little against each downstroke, and a few beats alternate with a long glide, like
   * gulls. Every bird keeps its own rhythm. Left still when reduced motion is asked for.
   */
  function birdPose(tipY, midY, bob) {
    // Body at 0,0 (plus bob); wingspan 28. tipY/midY: where the tips and the wing's mid-curve control sit.
    var y = function (v) { return (v + bob).toFixed(1); };
    return 'M-14 ' + y(tipY) + 'Q-7 ' + y(midY) + ' 0 ' + y(0) + 'Q7 ' + y(midY) + ' 14 ' + y(tipY);
  }
  var BIRD_GLIDE = birdPose(-1.5, -6, 0), BIRD_UP = birdPose(-8, -9, 0.6), BIRD_DOWN = birdPose(6, -1, -1.2);
  /*
   * A cloth flag: the prototype's flag is a stiff rectangle that tilts, arm and pole included, as one piece.
   * Here the pole only sways a little (bridge.css) and the cloth ripples: a travelling wave, nothing at the pole
   * and growing towards the free end. Each frame redraws the cloth's outline (smooth vector edges) and lifts each
   * letter with the cloth under it, with light and dark folds moving in step. Still when reduced
   * motion is asked for.
   */
  var FLAG = { x0: 19, x1: 125, top: -95, bottom: -52, base: -66, amp: 2.4, wave: 64, period: 2600 };
  var flagCloth = null, flagFolds = null, flagFoldGrad = null, flagText = null, flagStill = false, flagLast = 0;
  function flagOffset(x, t) {
    var k = Math.max(0, Math.min(1, (x - FLAG.x0) / (FLAG.x1 - FLAG.x0)));
    return FLAG.amp * k * Math.sin(2 * Math.PI * ((x - FLAG.x0) / FLAG.wave - t / FLAG.period));
  }
  function initFlag() {
    flagCloth = document.querySelector('.flag path[fill="#a7443d"]'); flagText = $('flagtext');
    if (!flagCloth || !flagText) return;
    flagStill = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var defs = document.querySelector('.landscape defs');
    flagFoldGrad = svgEl('linearGradient', { id: 'flagFolds', gradientUnits: 'userSpaceOnUse', x1: FLAG.x0, y1: 0, x2: FLAG.x0 + FLAG.wave, y2: 0, spreadMethod: 'repeat' });
    // Light where the cloth faces up, dark where it faces down (a quarter wave behind the crest).
    [[0, '#fff', 0.1], [0.25, '#000', 0], [0.5, '#000', 0.16], [0.75, '#000', 0], [1, '#fff', 0.1]].forEach(function (st) {
      flagFoldGrad.appendChild(svgEl('stop', { offset: st[0], 'stop-color': st[1], 'stop-opacity': st[2] }));
    });
    var fade = svgEl('linearGradient', { id: 'flagFoldFade', gradientUnits: 'userSpaceOnUse', x1: FLAG.x0, y1: 0, x2: FLAG.x1, y2: 0 });
    fade.appendChild(svgEl('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }));
    fade.appendChild(svgEl('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 1 }));
    var mask = svgEl('mask', { id: 'flagFoldMask', maskUnits: 'userSpaceOnUse', x: FLAG.x0 - 2, y: FLAG.top - 8, width: FLAG.x1 - FLAG.x0 + 6, height: FLAG.bottom - FLAG.top + 16 });
    mask.appendChild(svgEl('rect', { x: FLAG.x0 - 2, y: FLAG.top - 8, width: FLAG.x1 - FLAG.x0 + 6, height: FLAG.bottom - FLAG.top + 16, fill: 'url(#flagFoldFade)' }));
    defs.append(flagFoldGrad, fade, mask);
    flagCloth.setAttribute('fill', '#b0433b');
    flagFolds = svgEl('path', { fill: 'url(#flagFolds)', mask: 'url(#flagFoldMask)' });
    flagCloth.after(flagFolds);
    var pole = document.querySelector('.flag path[d="M17 -39V-95"]');
    if (pole) pole.after(svgEl('circle', { cx: 17, cy: -97, r: 3, fill: '#d8cfbd' }));
    paintFlag(0);
  }
  var flagLettersKey = '', flagLetterXs = [];
  function paintFlag(t) {
    if (!flagCloth) return;
    if (flagStill) t = 0;
    var n = 18, step = (FLAG.x1 - FLAG.x0) / n, top = '', bottom = '', i, x;
    for (i = 0; i <= n; i++) { x = FLAG.x0 + i * step; top += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + (FLAG.top + flagOffset(x, t)).toFixed(2); }
    for (i = n; i >= 0; i--) { x = FLAG.x0 + i * step; bottom += 'L' + x.toFixed(1) + ' ' + (FLAG.bottom + flagOffset(x, t)).toFixed(2); }
    var d = top + bottom + 'Z';
    flagCloth.setAttribute('d', d); flagFolds.setAttribute('d', d);
    flagFoldGrad.setAttribute('gradientTransform', 'translate(' + ((t / FLAG.period * FLAG.wave) % FLAG.wave).toFixed(2) + ' 0)');
    // Letters: each lifted with the cloth at its centre. The lettering may be mirrored back (CSS) to
    // read normally on a mirrored train; then a letter sits over the mirrored spot of the cloth.
    // Where each letter sits along the cloth is measured once per label and way round (measuring forces the
    // browser to lay the text out, which was costly 30 times a second on phones); the ripple only moves it up and down.
    var flipped = (flagText.getCTM().a < 0) !== (flagCloth.getCTM().a < 0);
    var key = flagText.textContent + '|' + flagText.getAttribute('textLength') + '|' + flipped + '|' + flagText.getAttribute('x');
    if (key !== flagLettersKey) {
      flagLettersKey = key; flagLetterXs = [];
      var chars = flagText.getNumberOfChars();
      var box = flagText.getBBox(), mid = box.x + box.width / 2;
      for (i = 0; i < chars; i++) {
        var c = flagText.getExtentOfChar(i), cx = c.x + c.width / 2;
        flagLetterXs.push(flipped ? 2 * mid - cx : cx);
      }
    }
    if (!flagLetterXs.length) return;
    // Relative shifts (dy), not absolute y: an absolute y would start a new text chunk at every letter and
    // break the centring and the fitted length.
    var dys = [], prev = 0;
    for (i = 0; i < flagLetterXs.length; i++) {
      var off = flagOffset(flagLetterXs[i], t);
      dys.push((off - prev).toFixed(2)); prev = off;
    }
    flagText.setAttribute('dy', dys.join(' '));
  }
  /*
   * The lettering must stay on the cloth: measured, not guessed from the number of characters, since phone
   * fonts are wider than desktop ones. Text wider than the cloth (less a margin) is squeezed to fit.
   */
  var FLAG_TEXT_MAX = 90; // the cloth is FLAG.x1 - FLAG.x0 = 106 wide
  function fitFlagText() {
    var t = $('flagtext');
    if (!t) return;
    flagLettersKey = ''; // measure the letters again
    t.removeAttribute('textLength'); t.removeAttribute('lengthAdjust');
    var w = 0;
    try { w = t.getComputedTextLength(); } catch (e) { w = 0; }
    if (w > FLAG_TEXT_MAX) { t.setAttribute('textLength', String(FLAG_TEXT_MAX)); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
  }
  // Fonts can arrive after the first label is set: measure again once they are in (ready can come before a
  // font has even started to load, so also on every font that finishes loading).
  function fontsArrived() { alignedKey = ''; if (typeof alignClock === 'function') alignClock(); fitFlagText(); if (typeof paintFlag === 'function') paintFlag(performance.now()); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fontsArrived);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', fontsArrived);
  // Called from the frame loop; only while the conductor is out, and at most 20 times a second (smooth enough for
  // a slow ripple, and lighter for phones).
  function tickFlag(t) {
    if (!flagCloth || flagStill || t - flagLast < 50) return;
    var conductor = $('conductor');
    if (!conductor || conductor.getAttribute('opacity') === '0') return;
    flagLast = t;
    paintFlag(t);
  }
  /*
   * The rail replacement bus: a lime-green regional bus (as Norwegian "buss for tog" services often are) instead of
   * the prototype's yellow box. Drawn in the train's space, front to the left like the train (the scene mirrors
   * it when it runs the other way), wheels on the same line as the train's. No operator branding: the orange
   * destination display says "Buss for tog". A yellow "Buss for tog" sign on a post stands on the bridge while
   * a bus replaces the train.
   */
  /* The "Buss for tog" sign stands at the end the bus starts from (the left when it drives left to right), its
     arrow pointing down the way the bus goes. */
  function placeBusSign(rtl) {
    var sign = $('busSign'), arrow = $('busSignArrow');
    if (!sign) return;
    sign.setAttribute('transform', 'translate(' + (rtl ? 1450 : 160) + ' 548)');
    if (arrow) arrow.setAttribute('transform', rtl ? 'scale(-1 1)' : '');
  }
  function initBus() {
    var bus = $('busDrawing');
    if (!bus) return;
    var defs = document.querySelector('.landscape defs');
    var body = svgEl('linearGradient', { id: 'busBody', x1: 0, y1: 0, x2: 0, y2: 1 });
    [[0, '#b9d84c'], [0.55, '#a5c63a'], [1, '#8eaf2c']].forEach(function (st) { body.appendChild(svgEl('stop', { offset: st[0], 'stop-color': st[1] })); });
    var glass = svgEl('linearGradient', { id: 'busGlass', x1: 0, y1: 0, x2: 0, y2: 1 });
    [[0, '#2c3a44'], [1, '#151d23']].forEach(function (st) { glass.appendChild(svgEl('stop', { offset: st[0], 'stop-color': st[1] })); });
    defs.append(body, glass);
    // L: length (front at 0). Wheels sit on the rails, BUS_LIFT above the line the train's underbody reaches.
    var L = 178, MID = Math.round(L * 0.5), BUS_LIFT = 9.5;
    var pillars = '';
    for (var px = 46; px < L - 8; px += 20) if (Math.abs(px - MID - 5) > 8) pillars += 'M' + px + ' 15V29';
    var wheel = function (cx) { return [['circle', { cx: cx, cy: 44.5, r: 5, fill: '#171d21' }], ['circle', { cx: cx, cy: 44.5, r: 2.1, fill: '#8d969c' }]]; };
    var parts = [
      // Roof units, body (front to the left), dark skirt.
      ['path', { d: 'M44 10.5Q44 8 47 8H82Q85 8 85 10.5V12H44Z', fill: '#9fbf37' }],
      ['path', { d: 'M' + (L - 58) + ' 10.5Q' + (L - 58) + ' 8.6 ' + (L - 55) + ' 8.6H' + (L - 30) + 'Q' + (L - 27) + ' 8.6 ' + (L - 27) + ' 10.5V12H' + (L - 58) + 'Z', fill: '#9fbf37' }],
      ['path', { d: 'M3 16Q3 11 9 11H' + (L - 5) + 'Q' + L + ' 11 ' + L + ' 15V44H2Q1 44 1 42V22Q1 17 3 16Z', fill: 'url(#busBody)' }],
      ['path', { d: 'M2 41.5H' + L + 'V45Q' + L + ' 46.5 ' + (L - 1.5) + ' 46.5H3.5Q2 46.5 2 45Z', fill: '#2a3238' }],
      // Black front with the windscreen and the orange destination display.
      ['path', { d: 'M1.5 22Q1.5 15 6 13.5L14 12.5V40H1.5Z', fill: '#1b2227' }],
      ['path', { d: 'M3 23Q3.5 18 7 16.8L13 16.2V33H3Z', fill: 'url(#busGlass)' }],
      ['rect', { x: 4, y: 13.2, width: 9.5, height: 2.6, rx: 0.6, fill: '#0e1316' }],
      ['rect', { x: 4.8, y: 13.9, width: 7.8, height: 1.2, fill: '#ff8a1e', opacity: 0.9 }],
      ['rect', { x: 2.6, y: 36.5, width: 3.6, height: 1.6, rx: 0.8, fill: '#fff4cf' }],
      // Side windows (warm at night, like the train's), with pillars.
      ['rect', { x: 26, y: 15, width: L - 30, height: 14, rx: 1.6, fill: 'url(#busGlass)' }],
      ['rect', { x: 27, y: 16.5, width: L - 32, height: 11, rx: 1.2, fill: 'var(--train-window)', opacity: 0.32 }],
      ['path', { d: pillars, stroke: '#1b2227', 'stroke-width': 1.3 }],
      // Doors: front and middle, glass to the floor.
      ['rect', { x: 15, y: 14.5, width: 9.5, height: 27, rx: 1, fill: 'url(#busGlass)', stroke: '#1b2227', 'stroke-width': 0.8 }],
      ['path', { d: 'M19.75 15V41', stroke: '#0e1316', 'stroke-width': 0.6 }],
      ['rect', { x: MID, y: 14.5, width: 9.5, height: 27, rx: 1, fill: 'url(#busGlass)', stroke: '#1b2227', 'stroke-width': 0.8 }],
      ['path', { d: 'M' + (MID + 4.75) + ' 15V41', stroke: '#0e1316', 'stroke-width': 0.6 }],
      // Side destination display.
      ['rect', { x: 30, y: 12.4, width: 14, height: 2.2, rx: 0.5, fill: '#0e1316' }],
      ['rect', { x: 31, y: 13, width: 12, height: 1, fill: '#ff8a1e', opacity: 0.85 }],
    ].concat(wheel(36), wheel(L - 34), wheel(L - 21));
    bus.replaceChildren();
    var lifted = svgEl('g', { transform: 'translate(0 ' + -BUS_LIFT + ')' });
    bus.appendChild(lifted);
    parts.forEach(function (p) { lifted.appendChild(svgEl(p[0], p[1])); });
    var label = svgEl('text', { x: Math.round((MID + 18 + L - 36) / 2), y: 38.5, 'text-anchor': 'middle', 'font-size': 5.6, 'font-weight': 700, fill: '#f4f7ea' });
    label.textContent = 'Buss for tog';
    lifted.appendChild(label);

    // The sign on the bridge (scene units; the bridge group is lowered with the rest), at the end the bus starts
    // from: placed by placeBusSign as the direction changes.
    var sign = svgEl('g', { id: 'busSign', opacity: 0, transform: 'translate(160 548)' });
    sign.appendChild(svgEl('path', { d: 'M0 0V-44', stroke: '#3a4248', 'stroke-width': 2.2 }));
    sign.appendChild(svgEl('rect', { x: -19, y: -86, width: 38, height: 44, rx: 1.5, fill: '#f3c623' }));
    var t1 = svgEl('text', { x: -15, y: -75, 'font-size': 9, 'font-weight': 700, fill: '#2c2433' }); t1.textContent = 'Buss';
    var t2 = svgEl('text', { x: -15, y: -66, 'font-size': 9, 'font-weight': 700, fill: '#2c2433' }); t2.textContent = 'for tog';
    sign.append(t1, t2);
    sign.appendChild(svgEl('circle', { cx: 0, cy: -53, r: 7, fill: '#2c2433' }));
    var arrow = svgEl('g', { id: 'busSignArrow' });
    arrow.appendChild(svgEl('path', { d: 'M-2.6 -56.4L2.4 -51.4M2.4 -55V-51.4H-1.2', stroke: '#f3c623', 'stroke-width': 1.6, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    sign.appendChild(arrow);
    var lamps = $('bridgeLamps');
    if (lamps) lamps.before(sign); else $('bridge').appendChild(sign);
  }
  function initBirds() {
    var flock = document.querySelector('#birds .birds path');
    if (!flock) return;
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // [body x, body y, size, seconds per cycle, start offset]
    var birds = [[174, 315, 1, 3.4, 0], [209, 302, 0.72, 2.9, -1.1], [241, 320, 0.72, 3.8, -2.3]];
    birds.forEach(function (b) {
      var g = svgEl('g', { transform: 'translate(' + b[0] + ' ' + b[1] + ') scale(' + b[2] + ')' });
      var path = svgEl('path', { d: BIRD_GLIDE, 'vector-effect': 'non-scaling-stroke' });
      if (!still) {
        // Three beats in the first ~40% of the cycle, then a glide.
        var poses = [BIRD_GLIDE, BIRD_UP, BIRD_DOWN, BIRD_UP, BIRD_DOWN, BIRD_UP, BIRD_DOWN, BIRD_GLIDE, BIRD_GLIDE];
        var times = [0, 0.05, 0.11, 0.17, 0.23, 0.29, 0.35, 0.42, 1];
        var ease = poses.slice(1).map(function () { return '0.45 0 0.55 1'; }).join(';');
        path.appendChild(svgEl('animate', {
          attributeName: 'd', dur: b[3] + 's', begin: b[4] + 's', repeatCount: 'indefinite',
          values: poses.join(';'), keyTimes: times.join(';'), calcMode: 'spline', keySplines: ease,
        }));
      }
      g.appendChild(path);
      flock.before(g);
    });
    flock.remove();
  }
  var BRIDGE_NIGHT = '#303b45', BRIDGE_DAY = '#8a9097', BRIDGE_WARM = '#7a6a66';
  function paintBridge(p) {
    if (typeof p.dark !== 'number') return;
    var f = Math.max(0, Math.min(1, (p.dark - 0.27) / 0.73));
    var c = blend(BRIDGE_NIGHT, BRIDGE_DAY, f);
    var warm = (p.a === 'sunrise' || p.a === 'sunset' ? 1 - p.mix : 0) + (p.b === 'sunrise' || p.b === 'sunset' ? p.mix : 0);
    if (warm > 0) c = blend(c, BRIDGE_WARM, 0.45 * warm * f);
    stage.style.setProperty('--bridge', c);
    stage.style.setProperty('--bridge-shade', blend(c, '#141c23', 0.28));
    stage.style.setProperty('--bridge-edge', blend(c, '#0d1419', 0.55));
    stage.style.setProperty('--rail', blend('#1c252c', '#3b454c', f));
  }
  // Shows the native weather text, or nothing before the first state (never the prototype's fixtures).
  function writeWeatherText() {
    var w = S && S.weather;
    setText('temp', w ? w.temp : ''); setText('condition', w ? w.condition : ''); setText('detail', w ? w.detail : '');
  }
  resetParticles = function () {
    P.resetParticles();
    if (display() && S && S.env && typeof S.env.density === 'number') {
      particles.length = Math.max(0, Math.round(particles.length * Math.min(1, S.env.density)));
    }
  };
  // The prototype repaints the whole scene every 100 ms to follow the light. Each repaint
  // restyles the entire SVG, which drops a frame and stalls the train on the phone. The light
  // moves by a fraction of a degree per second, so display mode checks it once a second and
  // repaints the scene at most every 10 s. State changes (weather, dim, density) force a repaint.
  // A faster test clock (dev server, ?at=…&speed=N) repaints as often in scene time, so the light still moves smoothly.
  var testSpeed = Math.max(1, window.__pendeltogTestSpeed || 1);
  var LIGHT_CHECK_MS = Math.max(100, 1000 / testSpeed), LIGHT_REPAINT_MS = Math.max(250, 10000 / testSpeed);
  updateLighting = function (t) {
    if (display() && S && t - lastLightingAt < LIGHT_CHECK_MS) return;
    lastLightingAt = t;
    P.updateLighting(t);
  };
  renderLight = function () {
    var now = performance.now();
    if (display() && S && !forceLight && now - lastLightPaint < LIGHT_REPAINT_MS) return;
    lastLightPaint = now; forceLight = false;
    P.renderLight();
  };
  /*
   * Natural snow (display mode, light and heavy snow): the prototype's flakes are same-looking hard dots. Here
   * they come in three depths: many tiny faint slow ones far off, mid ones, and a few large soft out-of-focus
   * ones close by. Each flutters on its own and all drift with the wind. Drawn after the prototype's frame,
   * which is given no particles of its own while it snows.
   */
  var SNOW_LAYERS = {
    // [count, size min, size max (px at 1610 wide), alpha min, alpha max, fall (heights/s) min, max, soft]
    snow: [[120, 1, 1.7, 0.35, 0.55, 0.035, 0.055, 0], [60, 1.9, 2.8, 0.6, 0.8, 0.06, 0.085, 0], [8, 4.5, 7, 0.3, 0.45, 0.11, 0.15, 1]],
    heavySnow: [[520, 1, 1.8, 0.45, 0.7, 0.05, 0.075, 0], [280, 2, 3.2, 0.7, 0.95, 0.085, 0.12, 0], [34, 5, 9, 0.3, 0.48, 0.16, 0.23, 1]],
  };
  var flakes = [], flakesKey = '', lastSnowT = 0;
  function sprite(stops) {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(function (st) { grad.addColorStop(st[0], 'rgba(255,255,255,' + st[1] + ')'); });
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    return c;
  }
  var FLAKE = sprite([[0, 1], [0.45, 0.95], [0.75, 0.35], [1, 0]]), FLAKE_SOFT = sprite([[0, 0.8], [0.35, 0.55], [1, 0]]);
  function makeFlakes(kind) {
    var density = S && S.env && typeof S.env.density === 'number' ? Math.min(1, S.env.density) : 1;
    flakes = [];
    SNOW_LAYERS[kind].forEach(function (L) {
      for (var i = 0, n = Math.round(L[0] * density); i < n; i++) {
        var k = Math.random();
        flakes.push({
          x: Math.random(), y: Math.random(), size: L[1] + (L[2] - L[1]) * k, alpha: L[3] + (L[4] - L[3]) * Math.random(),
          fall: L[5] + (L[6] - L[5]) * k, soft: L[7], depth: L[5] / 0.23,
          wob: 0.6 + Math.random() * 1.4, wobAmp: 0.002 + Math.random() * 0.004, phase: Math.random() * 6.3,
        });
      }
    });
  }
  /*
   * The far and middle flakes (800 in heavy snow) are too small for their own flutter to show, so they are drawn
   * once onto transparent sheets the size of the canvas, and each frame the sheets slide down and with the wind
   * (wrapping round): a few large draws instead of hundreds of small ones, which phones could not keep up with.
   * Each layer is split over SHEETS_PER_LAYER sheets with a little different speed, so the snow keeps its depth.
   * The few large soft flakes close by are still drawn one by one, fluttering.
   */
  var SHEETS_PER_LAYER = 3, sheets = [], sheetsKey = '';
  function bakeSheets(kind, w, h) {
    var density = S && S.env && typeof S.env.density === 'number' ? Math.min(1, S.env.density) : 1;
    var unit = w / 1610;
    sheets = [];
    SNOW_LAYERS[kind].forEach(function (L) {
      if (L[7]) return; // soft flakes are drawn one by one
      var n = Math.round(L[0] * density);
      for (var k = 0; k < SHEETS_PER_LAYER; k++) {
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d'), u = (k + 0.5) / SHEETS_PER_LAYER;
        for (var i = k; i < n; i += SHEETS_PER_LAYER) {
          var sz = L[1] + (L[2] - L[1]) * Math.random(), r = sz * unit * 1.6;
          var x = Math.random() * w, y = Math.random() * h;
          g.globalAlpha = L[3] + (L[4] - L[3]) * Math.random();
          // drawn again across the edges it touches, so the sheet wraps without a seam
          for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
            var px = x + dx * w, py = y + dy * h;
            if (px + r < 0 || px - r > w || py + r < 0 || py - r > h) continue;
            g.drawImage(FLAKE, px - r, py - r, 2 * r, 2 * r);
          }
        }
        sheets.push({ c: c, fall: L[5] + (L[6] - L[5]) * u, depth: L[5] / 0.23, ox: Math.random() * w, oy: Math.random() * h });
      }
    });
  }
  function drawSnow(t, kind) {
    var key = kind + '|' + (S && S.env ? S.env.density : '');
    if (key !== flakesKey) { flakesKey = key; makeFlakes(kind); }
    var dt = Math.min(0.05, (t - lastSnowT) / 1000 || 0.016); lastSnowT = t;
    var frozen = $('pause').checked || reducedMotion();
    var w = canvas.width, h = canvas.height, unit = w / 1610;
    var wind = kind === 'heavySnow' ? 0.05 : 0.018; // widths per second, at the nearest depth
    var sk = key + '|' + w + 'x' + h;
    if (sk !== sheetsKey) { sheetsKey = sk; bakeSheets(kind, w, h); }
    for (var j = 0; j < sheets.length; j++) {
      var sh = sheets[j];
      if (!frozen) {
        sh.oy = (sh.oy + dt * sh.fall * h) % h;
        sh.ox = (sh.ox + dt * wind * (0.4 + sh.depth) * w) % w;
      }
      var x0 = Math.round(sh.ox), y0 = Math.round(sh.oy);
      ctx.drawImage(sh.c, x0, y0); ctx.drawImage(sh.c, x0 - w, y0);
      ctx.drawImage(sh.c, x0, y0 - h); ctx.drawImage(sh.c, x0 - w, y0 - h);
    }
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      if (!f.soft) continue;
      if (!frozen) {
        f.y += dt * f.fall;
        f.x += dt * (wind * (0.4 + f.depth)) + Math.sin(t * 0.001 * f.wob + f.phase) * f.wobAmp * dt * 6;
        if (f.y > 1.03) { f.y = -0.03; f.x = Math.random(); }
        if (f.x > 1.03) f.x = -0.03; else if (f.x < -0.03) f.x = 1.03;
      }
      var r = f.size * unit * 2.2;
      ctx.globalAlpha = f.alpha;
      ctx.drawImage(FLAKE_SOFT, f.x * w - r, f.y * h - r, 2 * r, 2 * r);
    }
    ctx.globalAlpha = 1;
  }
  // Asked every frame: the answer is kept (it only changes with the system setting).
  var reducedMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() { return !!(reducedMq && reducedMq.matches); }
  // Phones: the weather canvas at 1x (the prototype sizes it up to 1.5x); it is redrawn every frame. This observer
  // is registered after the prototype's, so it runs after it on every resize.
  function phoneCanvas() {
    if (Math.min(innerWidth, innerHeight) >= 600 || devicePixelRatio <= 1) return;
    var r = canvas.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  if (window.ResizeObserver) new ResizeObserver(phoneCanvas).observe(canvas);
  phoneCanvas();
  draw = function (t) {
    if (display() && S && S.env && S.env.fps) {
      if (t - lastDraw < 1000 / S.env.fps - 2) { requestAnimationFrame(draw); return; }
      lastDraw = t;
    }
    var kind = val('weather'), ownSnow = display() && SNOW_LAYERS[kind];
    if (ownSnow && particles.length) particles.length = 0;
    // A throw inside the prototype's frame would end its requestAnimationFrame chain and freeze the scene.
    try { P.draw(t); } catch (e) { requestAnimationFrame(draw); }
    try { tickFlag(t); } catch (e) { /* decorative only */ }
    // Twice a second: keep the flag's lettering reading the right way round (the conductor turns with a
    // transition, and the direction can change).
    try {
      if (!(t - lastOrient < 500)) { lastOrient = t; orientFlag(); }
    } catch (e) { /* decorative only */ }
    if (ownSnow) { try { drawSnow(t, kind); } catch (e) { /* keep the frame chain alive */ } }
  };

  /* ---------- departures / clock / board ---------- */
  departures = function () { if (!display()) return P.departures(); renderNative(); };
  openBoard = function () { if (display()) call('onCardTapped'); else P.openBoard(); };
  closeBoard = function () { if (display()) call('onBoardClose'); else P.closeBoard(); };
  $('nextCard').onclick = function () { openBoard(); };
  $('closeBoard').onclick = function (e) { e.stopPropagation(); closeBoard(); };
  $('board').addEventListener('pointerdown', function () { if (display()) call('onBoardInteraction'); }, true);
  /* The table holds the rest of the day and scrolls (touch, wheel, or arrow keys once focused); scrolling it
     counts as using the board, so it does not close mid-read. */
  var boardRows = document.querySelector('#board .rows');
  boardRows.tabIndex = 0;
  boardRows.setAttribute('aria-label', 'Departures for the rest of the day');
  boardRows.addEventListener('scroll', function () { if (display()) call('onBoardInteraction'); }, { passive: true });
  boardRows.addEventListener('keydown', function () { if (display()) call('onBoardInteraction'); });

  function setText(id, s) { var e = $(id); if (e.textContent !== s) e.textContent = s; }

  function setBar(id, fraction) { $(id).style.width = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + '%'; }

  function renderNative() {
    if (!S) return;
    var b = S.board;
    // Cheap parts that change every second: the two progress bars and the board timer text.
    setBar('featureProgress', b.progress); setBar('timerProgress', b.timerFraction); setText('timerLabel', b.timerLabel);
    // Everything else changes about once a minute, so skip the DOM rebuild when nothing differs.
    var key = JSON.stringify([S.date, S.clock, S.card, S.following, S.followingEmpty, S.env,
      Object.assign({}, b, { progress: 0, timerFraction: 0, timerLabel: '' })]);
    if (key === lastKey) return;
    lastKey = key;
    setText('date', S.date);
    var clock = $('clock'), t = S.clock.time;
    clock.replaceChildren(el('span', 'clock-lead', t.charAt(0)), document.createTextNode(t.slice(1)), el('span', 'period', S.clock.period));
    alignClock();

    var c = S.card;
    setText('nextLabel', c.label);
    var min = $('minutes');
    // The card shows the departure time (the prototype's #minutes element and its small unit span).
    if (c.time === '—') min.replaceChildren(document.createTextNode('—'));
    else min.replaceChildren(document.createTextNode(c.time + ' '), el('span', 'minunit', c.period));
    var info = $('traininfo'); info.replaceChildren(document.createTextNode(c.info));
    if (c.delay) { info.append(' ', el('span', 'delay-separator', '·'), ' ', el('span', 'delay-inline', c.delay)); }
    var meta = $('metadata'); meta.replaceChildren();
    (c.tags || []).forEach(function (t) { meta.append(el('span', 'tag ' + (t.kind || ''), t.text)); });
    setText('primaryTrack', c.track);
    setText('leave', c.leave); $('leave').classList.toggle('urgent', !!c.leaveUrgent);
    $('nextCard').setAttribute('aria-label', c.a11y || 'Open departure board');

    var f = $('following'); f.replaceChildren();
    if (!S.following.length) f.append(el('div', 'following-empty', S.followingEmpty));
    // Three columns (bridge.css): the time (bold, small AM/PM, a delay in red after it), the line, the track.
    // The columns are shared by all rows, so a delay never shifts the line or the track.
    S.following.forEach(function (r) {
      var row = el('div', 'following-line'), when = el('span', 'f-when');
      when.append(el('strong', 'f-time', r.time), el('span', 'f-period', r.period));
      if (r.delay) when.append(el('span', 'f-delay', r.delay));
      row.append(when, el('span', 'f-line', r.line), el('span', 'f-track', r.right));
      f.append(row);
    });

    // The prototype's title is fixed text ("Drammen → Oslo S"); it follows the chosen route instead.
    var title = document.querySelector('#board .board-title'); if (title && title.textContent !== b.title) title.textContent = b.title;
    setText('featureLabel', b.featureLabel); setText('featureTime', b.featureTime);
    var fd = $('featureDetails'); fd.replaceChildren(b.featureDetails);
    if (b.featureDelay) fd.append(el('span', 'delay-separator', ' · '), el('span', 'delay-inline', b.featureDelay));
    setText('featureLeave', b.featureLeave); $('featureLeave').classList.toggle('urgent', !!b.featureLeaveUrgent);
    setText('featureBy', ''); // one leave instruction only (featureLeave), as on the card
    var ft = $('featureTrack');
    if (!ft) { ft = el('div', 'feature-track'); ft.id = 'featureTrack'; $('featureLeave').before(ft); }
    setText('featureTrack', b.featureTrack);
    var n = $('notice'); n.replaceChildren();
    (b.notices || []).forEach(function (s) { n.append(el('div', 'notice-line', s)); });
    n.classList.toggle('visible', (b.notices || []).length > 0);
    var rows = $('departureRows'); rows.replaceChildren();
    (b.rows || []).forEach(function (r) {
      var row = el('div', 'departure' + (r.cancelled ? ' cancelled' : '') + (r.next ? ' next-row' : ''));
      row.append(el('span', 'rowtime', r.time), el('span', 'linebadge', r.line), el('span', null, r.dest),
        el('span', r.statusClass, r.status), el('span', null, r.track));
      rows.append(row);
    });
    if (!(b.rows || []).length && b.rowsEmpty) rows.append(el('div', 'departure', b.rowsEmpty));
    var footer = document.querySelector('.board-footer span:last-child'); if (footer) footer.textContent = b.footer;
    var open = !!b.open, stageOpen = stage.classList.contains('board-open');
    if (open !== stageOpen) {
      stage.classList.toggle('board-open', open);
      // The tapped card keeps keyboard focus; drop it so no focus ring outlives the board.
      if (!open && document.activeElement && document.activeElement.blur) document.activeElement.blur();
      if (open) { $('board').removeAttribute('inert'); $('board').setAttribute('aria-hidden', 'false'); boardRows.scrollTop = 0; }
      else { $('board').setAttribute('inert', ''); $('board').setAttribute('aria-hidden', 'true'); }
    }

    var e = S.env, cancelled = e.scene === 'cancelled';
    applyScene(e.scene);
    op('extraCars', e.trainLength === 'short' ? 0 : 1);
    // A cancelled train is always drawn as a train, even if the next catchable service is a bus.
    var bus = e.vehicle === 'bus' && !cancelled;
    op('trainDrawing', bus ? 0 : 1);
    op('busDrawing', bus ? 1 : 0);
    if ($('busSign')) op('busSign', bus ? 1 : 0);
    stage.classList.toggle('vehicle-bus', bus);
    placeBusSign(e.direction === 'rtl');
    op('conductor', cancelled || (e.delayFlag > 0 && !bus) ? 1 : 0);
    var flag = $('flagtext'), label = cancelled ? 'Cancelled' : e.delayFlag > 0 ? '+' + e.delayFlag + ' min' : '';
    if (flag.textContent !== label) {
      flag.textContent = label;
      fitFlagText();
      flag.removeAttribute('dy');
      paintFlag(performance.now());
    }
    stage.classList.toggle('train-rtl', e.direction === 'rtl');
    orientFlag();
    stage.style.setProperty('--shift-x', (e.shift ? e.shift[0] : 0) + 'cqw');
    stage.style.setProperty('--shift-y', (e.shift ? e.shift[1] : 0) + 'cqw');
  }

  /*
   * The decorative train: 'running' crosses the scene, 'idle' rests (no train soon: after the last train of the
   * day until 30 minutes before the first), 'cancelled' stands parked with the conductor holding a flag,
   * 'stopped' (no internet) halts the train where it is.
   * Leaving a resting or parked state restarts the crossing from the left edge.
   */
  function applyScene(next) {
    if (next === scene) return;
    var was = scene; scene = next;
    stage.classList.toggle('scene-idle', next === 'idle');
    stage.classList.toggle('scene-cancelled', next === 'cancelled');
    stage.classList.toggle('scene-stopped', next === 'stopped');
    orientFlag();
    // From 'stopped' the train simply moves on from where it halted; from resting or parked it starts over.
    if (next === 'running' && was !== 'running' && was !== 'stopped') {
      var wrap = $('trainLayer') || $('trainWrap');
      wrap.style.animation = 'none'; void wrap.getBoundingClientRect();
      wrap.style.animation = ''; wrap.style.animationDelay = '0s';
    }
  }

  /*
   * The page stays invisible (black) until the first real state is painted. Without this, the splash exit would
   * reveal the prototype's own default scene (sunrise sky, fixture flag) that the browser paints while the large
   * script is still loading. Native is told once the real content is on screen so it can release the splash.
   */
  var shown = false;
  function markReady() {
    if (shown) return;
    shown = true;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.body.classList.add('ready');
        call('painted');
        // The loading screen (src/scene/loader.html) is gone once faded out, so its animations stop too.
        setTimeout(function () { var l = $('loader'); if (l) l.remove(); }, 700);
      });
    });
  }

  function applyEnvironment(prev) {
    var e = S.env, w = S.weather, changed = false;
    var kind = weather[w.kind] ? w.kind : 'clear'; // an unknown kind would break the prototype's tables
    if ($('weather').value !== kind) { $('weather').value = kind; changed = true; }
    var still = e.motion !== 'full';
    if ($('pause').checked !== still) { $('pause').checked = still; changed = true; }
    if ($('dim').checked !== !!e.dim) { $('dim').checked = !!e.dim; changed = true; }
    if ($('length').value !== e.trainLength) $('length').value = e.trainLength;
    var densityChanged = !prev || prev.env.density !== e.density;
    var monthChanged = !prev || Math.abs(prev.monthFraction - S.monthFraction) > 0.002;
    if (monthChanged) setSeason(!prev);
    if (!prev) lightMinute = localMinute();
    writeWeatherText();
    if (changed || densityChanged || !prev) { forceLight = true; atmosphere(); } else renderLight();
  }

  window.TrainClock = {
    apply: function (state) {
      var prev = S; S = state; recvAt = performance.now();
      if (!display()) return;
      applyEnvironment(prev);
      renderNative();
      markReady();
    },
    setMode: function (m) {
      mode = m === 'preview' ? 'preview' : 'display';
      document.body.classList.toggle('preview', mode === 'preview');
      markReady();
      $('devPanel').hidden = mode !== 'preview';
      if (mode === 'preview') {
        P.closeBoard();
        $('lightMode').value = 'manual'; $('seasonMode').value = 'auto';
        setSeason(true); lightMinute = seasonPhaseTime('sunrise'); stage.style.removeProperty('--shift-x'); stage.style.removeProperty('--shift-y');
        atmosphere(); P.departures();
      } else {
        P.closeBoard(); $('lightMode').value = 'clock'; $('seasonMode').value = 'auto';
        lastKey = null; if (S) { applyEnvironment(null); renderNative(); }
      }
    }
  };

  /*
   * Holding a finger anywhere on the screen for 2 s opens settings (there is no visible settings button).
   * Moving the finger or lifting it early cancels; the release that ends a long press must not also tap the card.
   */
  var LONG_PRESS_MS = 2000, MOVE_TOLERANCE_PX = 12;
  var pressTimer = null, pressStart = null, swallowClick = false;
  function cancelPress() { clearTimeout(pressTimer); pressTimer = null; pressStart = null; }
  document.addEventListener('pointerdown', function (e) {
    swallowClick = false;
    if (!display() || !e.isPrimary) return;
    if (e.target && e.target.closest && e.target.closest('#app-root')) return; // the app's own screens (settings) are not the clock
    cancelPress();
    pressStart = { x: e.clientX, y: e.clientY };
    pressTimer = setTimeout(function () { pressTimer = null; swallowClick = true; call('openSettings'); }, LONG_PRESS_MS);
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > MOVE_TOLERANCE_PX) cancelPress();
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (ev) { document.addEventListener(ev, cancelPress, true); });
  document.addEventListener('click', function (e) {
    if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); }
  }, true);
  $('devClose').onclick = function () { call('exitPreview'); };

  /*
   * Taller screens: the 1610×720 scene keeps its drawing, and the drawing area grows above and below it. The
   * sky's top colour (--sky1) and the water's bottom colour (--water) are plain, so the extensions continue them
   * seamlessly; the stars repeat higher up, and the fog veil and film grain are stretched to cover. The extra
   * height is split 60/40 between sky and water. The prototype's markup is not changed; this adds to it at run time.
   *
   * The info boxes start at a fixed share of the screen height (CARDS_TOP, .bottom's top in bridge.css), and the
   * bridge and its pillars reach down to BRIDGE_BOTTOM in scene units. The drawing is moved up as far as needed to
   * keep the whole bridge above the boxes: on tall screens it takes sky from the top share and gives it to the
   * water; on wide screens (no extra height) it crops a little of the empty sky top instead.
   */
  var SVGNS = 'http://www.w3.org/2000/svg', SCENE_W = 1610, SCENE_H = 720, STAR_SPAN = 318;
  var BRIDGE_DROP = 22; // see below: the shore, water and bridge are lowered so the hillside fills the space
  var CARDS_TOP = 0.7722, BRIDGE_BOTTOM = 608 + BRIDGE_DROP, BRIDGE_GAP = 14;
  var landscape = document.querySelector('.landscape'), frameEl = document.querySelector('.frame');
  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  /*
   * The VY lettering: on the carriage the prototype puts it against the door (x 61-80); here it is centred under
   * the two windows beside it (x 9-48). On the locomotive, centred under its two side windows (x 45-83).
   */
  /*
   * Lettering on the mirrored train is turned back to read normally. It is mirrored about a fixed point, the
   * x it is centred on (all of it is text-anchor middle), in its own coordinates: transform-box view-box with
   * origin 0 0, like an SVG transform attribute. Mirroring about the text's own box (fill-box) put it in the
   * wrong place in WebKit (Safari, and Chrome on iPhone): the flag text beside the flag, the VY logos shifted.
   */
  var lastFlagFlip = null, lastOrient = 0;
  /*
   * The flag faces either way depending on the direction, the cancelled pose and the train's mirroring. Measure
   * it, once the scene classes are applied, and turn the lettering back only if it would read backwards.
   */
  function orientFlag() {
    var flag = $('flagtext');
    if (!flag || !flag.getScreenCTM) return;
    setMirror(flag, 'none');
    var ctm = flag.getScreenCTM();
    var flipCss = ctm && ctm.a < 0 ? mirrorAbout(flag) : 'none';
    if (flipCss !== 'none') setMirror(flag, flipCss);
    if (flipCss !== lastFlagFlip) { lastFlagFlip = flipCss; flag.removeAttribute('dy'); if (typeof paintFlag === 'function') paintFlag(performance.now()); }
  }
  function mirrorAbout(t) {
    return 'translate(' + 2 * Number(t.getAttribute('x') || 0) + 'px, 0px) scale(-1, 1)';
  }
  function setMirror(t, transform) {
    t.style.transformBox = 'view-box';
    t.style.transformOrigin = '0px 0px';
    t.style.transform = transform;
  }
  // The train's own lettering (VY, the bus's destination sign): mirrored unless the train runs westbound, which
  // sets --train-text-flip: none. A variable, so the <use> copies of the carriage follow it too.
  function unmirrorTrainText() {
    document.querySelectorAll('#car text, #trainWrap text:not(#flagtext)').forEach(function (t) {
      setMirror(t, 'var(--train-text-flip, ' + mirrorAbout(t) + ')');
    });
  }
  (function centreLogos() {
    var car = document.querySelector('#car text'), loco = document.querySelector('#trainDrawing text');
    if (car) car.setAttribute('x', '28.5');
    if (loco) loco.setAttribute('x', '64');
  })();
  initBirds();
  initBus();
  initFlag();
  unmirrorTrainText(); // after initBus: the bus's sign is lettering too
  var skyRect = landscape.querySelector('rect[fill="url(#sky)"]');
  var riverRect = landscape.querySelector('rect[fill="url(#river)"]');
  var veilRect = $('veil');
  var grainRect = landscape.querySelector('rect[filter="url(#grain)"]');
  var skyExt = svgEl('rect', { id: 'skyExt', x: 0, width: SCENE_W, y: 0, height: 0, style: 'fill:var(--sky1)' });
  var starsExt = svgEl('g', { id: 'starsExt' });
  var waterExt = svgEl('rect', { id: 'waterExt', x: 0, width: SCENE_W, y: SCENE_H - 1, height: 0, style: 'fill:var(--water)' });
  /*
   * Room between the town and the bridge, filled by more of the scene: everything from the shore down (shore,
   * water and its details, bridge, train) is lowered by BRIDGE_DROP scene units. The hillside, which the prototype
   * already draws down to y 560 behind the shore, and the town, eased down to the shore, fill the space.
   */
  var bridgeG = $('bridge');
  var pillars = bridgeG.querySelector('g[fill="var(--bridge)"]'); if (pillars) pillars.setAttribute('fill', 'var(--bridge-shade, var(--bridge))');
  var edgeLine = bridgeG.querySelector('path[stroke="#18252e"]');
  /* A simple railway track instead of one thick dark line: a slim rail on faint sleepers. */
  if (edgeLine) {
    var track = svgEl('g', { id: 'track' });
    track.appendChild(svgEl('path', { d: 'M0 548.7H1610', stroke: 'var(--bridge-edge, #18252e)', 'stroke-width': 2.6, 'stroke-dasharray': '3.2 4.2', opacity: 0.5 }));
    track.appendChild(svgEl('path', { d: 'M0 546.4H1610', stroke: 'var(--rail, #26323b)', 'stroke-width': 2.2 }));
    edgeLine.replaceWith(track);
  }
  // The prototype sets #reflection's transform on every repaint (to follow the sun), so it is lowered by a wrapper.
  var reflection = $('reflection'), reflectionDrop = svgEl('g', { transform: 'translate(0 ' + BRIDGE_DROP + ')' });
  reflection.before(reflectionDrop); reflectionDrop.appendChild(reflection);
  var bankPath = landscape.querySelector('path[fill="var(--bank)"]');
  [bankPath, bankPath && bankPath.nextElementSibling, $('snowcap'), $('waterDetail'), $('cityReflections'),
    $('bridge'), $('trainWrap').parentNode].forEach(function (n) {
    if (n) n.setAttribute('transform', ('translate(0 ' + BRIDGE_DROP + ') ' + (n.getAttribute('transform') || '')).trim());
  });
  riverRect.setAttribute('y', +riverRect.getAttribute('y') + BRIDGE_DROP);
  riverRect.setAttribute('height', +riverRect.getAttribute('height') - BRIDGE_DROP);
  // The town reaches down to the shore: the prototype draws it squashed to 70% height (local y 446-539 shown
  // at 474-539); it is eased to keep its skyline and end BRIDGE_DROP lower, so its own buildings fill the space.
  var CITY_TOP = 474, CITY_BOTTOM = 539 + BRIDGE_DROP, cityScale = (CITY_BOTTOM - CITY_TOP) / (539 - 446);
  $('city').setAttribute('transform', 'translate(0 ' + (CITY_TOP - 446 * cityScale).toFixed(2) + ') scale(1 ' + cityScale.toFixed(4) + ')');
  skyRect.after(skyExt);
  $('stars').after(starsExt);
  riverRect.after(waterExt);
  /*
   * Layers, for phones: the scene is one large drawing, and anything moving inside it made the browser repaint all
   * of it (hills, town, trees, filters) every frame, which made the train jerky on phones. So the train (with the
   * conductor and flag) gets its own layer, an <svg> over the scene that is slid across as a whole on the GPU
   * (bridge.css .train-layer), and the fog, drawn over the train, gets one above it. Same viewBox as the scene.
   */
  function sceneLayer(cls) {
    var l = svgEl('svg', { 'class': cls, viewBox: landscape.getAttribute('viewBox'), preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    return l;
  }
  var trainLayer = sceneLayer('train-layer'), fogLayer = sceneLayer('fog-layer');
  trainLayer.id = 'trainLayer';
  trainLayer.appendChild($('trainWrap').parentNode);
  fogLayer.appendChild($('fog'));
  /*
   * The rest of the scene is split the same way, so what moves (the drifting clouds, the shimmering water) is redrawn
   * on its own instead of making the browser redraw every hill, tree and house each frame: the sky stays in the
   * scene's own <svg>, then come the clouds, the ground (hills, trees, town, river), the water's movement, the
   * bridge (with the film grain) and the birds, each an <svg> with the same viewBox, stacked in that order and kept
   * on the GPU (bridge.css .scene-layer). Gradients, filters and shapes in the scene's <defs> work across them.
   */
  var parts = Array.prototype.slice.call(landscape.children);
  function from(id, toId) {
    var a = parts.indexOf($(id)), b = toId ? parts.indexOf($(toId)) : parts.length;
    return a < 0 || b < 0 ? [] : parts.slice(a, b);
  }
  function splitLayer(name, nodes) {
    var l = sceneLayer('scene-layer ' + name);
    nodes.forEach(function (n) { l.appendChild(n); });
    return l;
  }
  // Taken before anything is moved, as the water's group, the ground's end, is taken apart below.
  var groundNodes = from('v3Terrain', 'waterDetail');
  var bridgeNodes = from('bridge').filter(function (n) { return n !== $('birds'); });
  /*
   * The water's shimmer is three bands of ripples drifting to and fro and fading, and the town's lights on the water
   * brightening and dimming. Redrawn every frame they were most of the scene's cost, so each band gets a layer of
   * its own, and it is that layer that drifts and fades, as the train's does: the GPU moves a finished picture
   * (bridge.css .flow-layer, .glow-layer). Each band keeps a copy of #waterDetail's attributes (strokes, the drop).
   */
  var waterDetail = $('waterDetail');
  var flowLayers = Array.prototype.slice.call(waterDetail.querySelectorAll('.waterFlow')).map(function (g) {
    var wrap = waterDetail.cloneNode(false);
    wrap.removeAttribute('id');
    wrap.appendChild(g);
    return splitLayer('water-layer flow-layer ' + ((g.getAttribute('class') || '').match(/flow\d/) || [''])[0], [wrap]);
  });
  var glowLayer = splitLayer('water-layer glow-layer', [$('cityReflections')]);
  waterDetail.remove();
  /*
   * The clouds the same way: each drifts slowly to and fro (46 to 72 s), and redrawn every frame they kept the
   * browser repainting. So each cloud gets a layer that drifts as a whole (bridge.css .cloud-layer), by the
   * prototype's distance times the cloud's own width scale. #clouds and #extraClouds stay, empty, where they were:
   * the prototype sets the weather's cloud cover on them (opacity), and that is copied to the copies around each cloud.
   */
  var cloudsG = $('clouds'), extraG = $('extraClouds'), cloudCopies = { clouds: [], extraClouds: [] };
  function copyOf(g) {
    var c = g.cloneNode(false);
    c.removeAttribute('id');
    cloudCopies[g.id].push(c);
    return c;
  }
  var cloudLayers = Array.prototype.slice.call(cloudsG.querySelectorAll('.cloud')).map(function (cloud) {
    var placed = cloud.parentNode, outer = copyOf(cloudsG), holder = outer;
    var scale = /scale\(\s*([\d.]+)/.exec(placed.getAttribute('transform') || '');
    if (extraG && extraG.contains(cloud)) { holder = copyOf(extraG); outer.appendChild(holder); }
    holder.appendChild(placed);
    var speed = cloud.classList.contains('c2') ? 'c2' : cloud.classList.contains('c3') ? 'c3' : 'c1';
    var l = splitLayer('cloud-layer ' + speed, [outer]);
    l.style.setProperty('--cloud-scale', scale ? scale[1] : '1');
    return l;
  });
  [cloudsG, extraG].forEach(function (g) {
    if (!g) return;
    function copy() {
      var v = g.getAttribute('opacity');
      cloudCopies[g.id].forEach(function (c) { if (v === null) c.removeAttribute('opacity'); else c.setAttribute('opacity', v); });
    }
    copy();
    new MutationObserver(copy).observe(g, { attributes: true, attributeFilter: ['opacity'] });
  });
  var birdLayer = splitLayer('bird-layer', [$('birds')]);
  var splitLayers = cloudLayers.concat([splitLayer('ground-layer', groundNodes)], flowLayers, [glowLayer],
    [splitLayer('bridge-layer', bridgeNodes), birdLayer]);
  var lastLayer = landscape;
  splitLayers.concat([trainLayer, fogLayer]).forEach(function (l) { lastLayer.after(l); lastLayer = l; });
  var allLayers = splitLayers.concat([trainLayer, fogLayer]);
  /*
   * The birds' wing beats are SMIL animations, which go on while the weather hides the birds (opacity 0) and kept
   * their layer redrawing: they are paused with them. (Their glide across the sky is CSS, paused in bridge.css.)
   */
  /*
   * The fog's four bands drift to and fro under one blur (#mist), redrawn and blurred again every frame. Each band
   * gets a layer of its own that drifts as a whole (bridge.css .band-layer), with the blur done once. The bands are
   * blurred one by one now, so the blur's area is fixed to the one the group had (its box plus 10%: y 379-632), which
   * also clips the softest edges as before. #fog stays, empty: the prototype sets the fog's density on it (opacity).
   */
  var fogG = $('fog'), fogDefs = document.querySelector('.landscape defs'), fogCopies = [];
  fogDefs.appendChild(svgEl('filter', { id: 'mistBand', filterUnits: 'userSpaceOnUse', x: -600, y: 379, width: 2810, height: 253 }))
    .appendChild(svgEl('feGaussianBlur', { stdDeviation: 16 }));
  var bandLayers = Array.prototype.slice.call(fogG.querySelectorAll('.fogband')).map(function (band, i) {
    var copy = fogG.cloneNode(false);
    copy.removeAttribute('id');
    copy.setAttribute('filter', 'url(#mistBand)');
    copy.appendChild(band);
    fogCopies.push(copy);
    var l = sceneLayer('fog-layer band-layer ' + (i % 2 ? 'band-even' : 'band-odd'));
    l.appendChild(copy);
    return l;
  });
  function fogDensity() {
    var v = fogG.getAttribute('opacity');
    fogCopies.forEach(function (c) { if (v === null) c.removeAttribute('opacity'); else c.setAttribute('opacity', v); });
  }
  fogDensity();
  new MutationObserver(fogDensity).observe(fogG, { attributes: true, attributeFilter: ['opacity'] });
  var lastBand = fogLayer;
  bandLayers.forEach(function (l) { lastBand.after(l); lastBand = l; allLayers.push(l); });
  var birdsG = $('birds');
  function birdsBeat() {
    if (birdsG.getAttribute('opacity') === '0') birdLayer.pauseAnimations(); else birdLayer.unpauseAnimations();
  }
  birdsBeat();
  new MutationObserver(birdsBeat).observe(birdsG, { attributes: true, attributeFilter: ['opacity'] });
  var fitted = '';
  /*
   * Portrait (phones held upright): the scene is drawn wider than the screen (bridge.css: .landscape and the
   * layers at 1610/700 of its width), so its middle, the town, bridge and train, fills the screen
   * about twice as large. Its width is then the drawing's width, and the boxes stand at the bottom: where they
   * start is measured instead of taken from CARDS_TOP.
   */
  var portraitMq = window.matchMedia ? matchMedia('(orientation: portrait)') : null;
  function fitScene() {
    var h = frameEl.clientHeight, portrait = !!(portraitMq && portraitMq.matches);
    var w = portrait ? landscape.getBoundingClientRect().width : frameEl.clientWidth;
    if (!w || !h) return;
    var extra = Math.max(0, Math.round(SCENE_W * h / w) - SCENE_H);
    var bottomEl = document.querySelector('.bottom');
    var cardsTop = portrait && bottomEl && bottomEl.offsetTop > 0 ? bottomEl.offsetTop / h : CARDS_TOP;
    // Scene y where the boxes start is -top + cardsTop * (SCENE_H + extra); keep it below the bridge.
    var clear = Math.floor(cardsTop * (SCENE_H + extra) - BRIDGE_BOTTOM - BRIDGE_GAP);
    var top = Math.min(Math.round(extra * 0.6), clear), bottom = extra - top, key = top + '/' + bottom;
    if (key === fitted) return;
    fitted = key;
    landscape.setAttribute('viewBox', '0 ' + (-top) + ' ' + SCENE_W + ' ' + (SCENE_H + extra));
    allLayers.forEach(function (l) { l.setAttribute('viewBox', landscape.getAttribute('viewBox')); });
    skyExt.setAttribute('y', -top - 1); skyExt.setAttribute('height', top > 0 ? top + 2 : 0);
    waterExt.setAttribute('height', bottom > 0 ? bottom + 1 : 0);
    veilRect.setAttribute('y', Math.min(0, -top)); veilRect.setAttribute('height', 570 + Math.max(0, top));
    if (grainRect) { grainRect.setAttribute('y', Math.min(0, -top)); grainRect.setAttribute('height', SCENE_H + Math.max(0, top) + bottom); }
    starsExt.replaceChildren();
    for (var k = 1; k * STAR_SPAN < top + STAR_SPAN; k++) {
      starsExt.appendChild(svgEl('use', { href: '#stars', transform: 'translate(0 ' + (-k * STAR_SPAN) + ')' }));
    }
  }
  /*
   * The big clock lines up with the date above it. Its digits are equal width so the time does not shift every
   * minute, but an equal-width "1" stands in a wide slot with space on its left (10:00 sat 18 px right of the date).
   * So the first character keeps its natural width (.clock-lead), and the clock is moved by the difference between
   * where the ink of its first character and of the date's first letter starts, measured in the fonts in use.
   */
  var measureCtx = document.createElement('canvas').getContext('2d'), alignedKey = '';
  function inkStart(elm, ch) {
    var cs = getComputedStyle(elm);
    measureCtx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    return -measureCtx.measureText(ch).actualBoundingBoxLeft;
  }
  function alignClock() {
    var clock = $('clock'), date = $('date');
    var c = clock.textContent.charAt(0), d = date.textContent.charAt(0);
    if (!c || !d || !measureCtx) return;
    var key = c + d + getComputedStyle(clock).fontSize + getComputedStyle(date).fontSize;
    if (key === alignedKey) return;
    alignedKey = key;
    clock.style.marginLeft = (inkStart(date, d) - inkStart(clock, c)).toFixed(2) + 'px';
    placeBoard();
  }
  /*
   * The departure board starts level with the top of the big clock's digits, so it stays clear of the settings
   * button in the top-right corner (src/ui/app.css .pt-gear: 14 px from the top, 52 px tall). On short screens,
   * where the digits sit higher than that, it starts just below the button instead.
   */
  var GEAR_CLEAR_PX = 14 + 52 + 8;
  function placeBoard() {
    var clock = $('clock'), board = $('board'), parent = board.offsetParent;
    if (!measureCtx || !parent) return;
    var cs = getComputedStyle(clock);
    measureCtx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    var m = measureCtx.measureText('0123456789');
    var lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize);
    var baseline = clock.offsetTop + (lineHeight - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
    var top = clock.offsetParent.offsetTop + baseline - m.actualBoundingBoxAscent;
    board.style.top = Math.max(GEAR_CLEAR_PX, Math.round(top)) + 'px';
  }
  new ResizeObserver(function () { fitScene(); alignedKey = ''; alignClock(); placeBoard(); }).observe(frameEl);
  fitScene();

  /* Boot in display mode with no fixture text visible until native state arrives. */
  document.body.classList.add('display');
  $('lightMode').value = 'clock'; $('seasonMode').value = 'auto'; lightMinute = localMinute();
  ['date', 'nextLabel', 'traininfo', 'primaryTrack', 'leave', 'temp', 'condition', 'detail'].forEach(function (id) { $(id).textContent = ''; });
  $('clock').textContent = ''; $('minutes').textContent = ''; $('metadata').replaceChildren(); $('following').replaceChildren();
  op('conductor', 0);
  setTimeout(markReady, 3000); // never stay blank if no state arrives
  call('ready');
})();
