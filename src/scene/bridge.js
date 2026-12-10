/*
 * Bridge between the Pendeltog app and the approved V5.6 scene.
 *
 * The approved prototype script runs unchanged above this file. This file
 * swaps a handful of its global functions so that, in "display" mode, every
 * value shown on screen comes from the app (window.TrainClock.apply)
 * instead of the prototype's sample fixtures:
 *   - clock/date/departures/board text     -> renderNative()
 *   - lighting minute, season, sunrise/set -> localMinute / calendarMonth / seasonalAnchors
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
  seasonalAnchors = function () {
    if (!display() || !S || !S.solar) return P.seasonalAnchors();
    var r = S.solar.rise, z = S.solar.set;
    return [['dawn', r - 30], ['sunrise', r + 7], ['day', (r + z) / 2], ['sunset', z - 8], ['dusk', z + 36], ['night', ((z + 1440 + r) / 2) % 1440]]
      .map(function (a) { return [a[0], Object.assign({}, phases[a[0]], { time: (a[1] + 1440) % 1440 })]; })
      .sort(function (a, b) { return a[1].time - b[1].time; });
  };

  /* ---------- weather text (visuals still come from the prototype tables) ---------- */
  paintAtmosphere = function (p, w) {
    P.paintAtmosphere(p, w);
    if (display()) writeWeatherText();
  };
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
  updateLighting = function (t) {
    if (display() && S && t - lastLightingAt < 1000) return;
    lastLightingAt = t;
    P.updateLighting(t);
  };
  renderLight = function () {
    var now = performance.now();
    if (display() && S && !forceLight && now - lastLightPaint < 10000) return;
    lastLightPaint = now; forceLight = false;
    P.renderLight();
  };
  draw = function (t) {
    if (display() && S && S.env && S.env.fps) {
      if (t - lastDraw < 1000 / S.env.fps - 2) { requestAnimationFrame(draw); return; }
      lastDraw = t;
    }
    // A throw inside the prototype's frame would end its requestAnimationFrame chain and freeze the scene.
    try { P.draw(t); } catch (e) { requestAnimationFrame(draw); }
  };

  /* ---------- departures / clock / board ---------- */
  departures = function () { if (!display()) return P.departures(); renderNative(); };
  openBoard = function () { if (display()) call('onCardTapped'); else P.openBoard(); };
  closeBoard = function () { if (display()) call('onBoardClose'); else P.closeBoard(); };
  $('nextCard').onclick = function () { openBoard(); };
  $('closeBoard').onclick = function (e) { e.stopPropagation(); closeBoard(); };
  $('board').addEventListener('pointerdown', function () { if (display()) call('onBoardInteraction'); }, true);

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
    var clock = $('clock'); clock.replaceChildren(document.createTextNode(S.clock.time), el('span', 'period', S.clock.period));

    var c = S.card;
    setText('nextLabel', c.label);
    var min = $('minutes');
    if (c.minutes === '—') min.replaceChildren(document.createTextNode('—'));
    else min.replaceChildren(document.createTextNode(c.minutes + ' '), el('span', 'minunit', 'min'));
    var info = $('traininfo'); info.replaceChildren(document.createTextNode(c.info));
    if (c.delay) { info.append(' ', el('span', 'delay-separator', '·'), ' ', el('span', 'delay-inline', c.delay)); }
    var meta = $('metadata'); meta.replaceChildren();
    (c.tags || []).forEach(function (t) { meta.append(el('span', 'tag ' + (t.kind || ''), t.text)); });
    setText('primaryTrack', c.track);
    setText('leave', c.leave); $('leave').classList.toggle('urgent', !!c.leaveUrgent);
    $('nextCard').setAttribute('aria-label', c.a11y || 'Open departure board');

    var f = $('following'); f.replaceChildren();
    if (!S.following.length) f.append(el('div', 'following-line', S.followingEmpty));
    S.following.forEach(function (r) { var line = el('div', 'following-line'); line.append(el('strong', null, r.left), el('span', null, r.right)); f.append(line); });

    setText('featureLabel', b.featureLabel); setText('featureTime', b.featureTime); setText('featureDetails', b.featureDetails);
    setText('featureLeave', b.featureLeave); $('featureLeave').classList.toggle('urgent', !!b.featureLeaveUrgent);
    setText('featureBy', b.featureBy);
    var n = $('notice'); n.replaceChildren();
    (b.notices || []).forEach(function (s) { n.append(el('div', 'notice-line', s)); });
    n.classList.toggle('visible', (b.notices || []).length > 0);
    var rows = $('departureRows'); rows.replaceChildren();
    (b.rows || []).forEach(function (r) {
      var row = el('div', 'departure' + (r.cancelled ? ' cancelled' : ''));
      row.append(el('span', 'rowtime', r.time), el('span', 'linebadge', r.line), el('span', null, r.dest),
        el('span', r.statusClass, r.status), el('span', null, r.track), el('span', null, r.inText));
      rows.append(row);
    });
    if (!(b.rows || []).length && b.rowsEmpty) rows.append(el('div', 'departure', b.rowsEmpty));
    var footer = document.querySelector('.board-footer span:last-child'); if (footer) footer.textContent = b.footer;
    var open = !!b.open, stageOpen = stage.classList.contains('board-open');
    if (open !== stageOpen) {
      stage.classList.toggle('board-open', open);
      // The tapped card keeps keyboard focus; drop it so no focus ring outlives the board.
      if (!open && document.activeElement && document.activeElement.blur) document.activeElement.blur();
      if (open) { $('board').removeAttribute('inert'); $('board').setAttribute('aria-hidden', 'false'); }
      else { $('board').setAttribute('inert', ''); $('board').setAttribute('aria-hidden', 'true'); }
    }

    var e = S.env, cancelled = e.scene === 'cancelled';
    applyScene(e.scene);
    op('extraCars', e.trainLength === 'short' ? 0 : 1);
    // A cancelled train is always drawn as a train, even if the next catchable service is a bus.
    var bus = e.vehicle === 'bus' && !cancelled;
    op('trainDrawing', bus ? 0 : 1);
    op('busDrawing', bus ? 1 : 0);
    op('conductor', cancelled || (e.delayFlag > 0 && !bus) ? 1 : 0);
    var flag = $('flagtext'), label = cancelled ? 'Cancelled' : e.delayFlag > 0 ? '+' + e.delayFlag + ' min' : '';
    if (flag.textContent !== label) {
      flag.textContent = label;
      if (label.length > 7) { flag.setAttribute('textLength', '96'); flag.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
      else { flag.removeAttribute('textLength'); flag.removeAttribute('lengthAdjust'); }
    }
    stage.classList.toggle('train-rtl', e.direction === 'rtl');
    stage.style.setProperty('--shift-x', (e.shift ? e.shift[0] : 0) + 'cqw');
    stage.style.setProperty('--shift-y', (e.shift ? e.shift[1] : 0) + 'cqw');
  }

  /*
   * The decorative train: 'running' crosses the scene, 'idle' rests (no train soon: after the last train of the
   * day until 30 minutes before the first), 'cancelled' stands parked with the conductor holding a flag.
   * Leaving a resting or parked state restarts the crossing from the left edge.
   */
  function applyScene(next) {
    if (next === scene) return;
    var was = scene; scene = next;
    stage.classList.toggle('scene-idle', next === 'idle');
    stage.classList.toggle('scene-cancelled', next === 'cancelled');
    if (next === 'running' && was !== 'running') {
      var wrap = $('trainWrap');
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
      requestAnimationFrame(function () { document.body.classList.add('ready'); call('painted'); });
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
   */
  var SVGNS = 'http://www.w3.org/2000/svg', SCENE_W = 1610, SCENE_H = 720, STAR_SPAN = 318;
  var landscape = document.querySelector('.landscape'), frameEl = document.querySelector('.frame');
  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  var skyRect = landscape.querySelector('rect[fill="url(#sky)"]');
  var riverRect = landscape.querySelector('rect[fill="url(#river)"]');
  var veilRect = $('veil');
  var grainRect = landscape.querySelector('rect[filter="url(#grain)"]');
  var skyExt = svgEl('rect', { id: 'skyExt', x: 0, width: SCENE_W, y: 0, height: 0, style: 'fill:var(--sky1)' });
  var starsExt = svgEl('g', { id: 'starsExt' });
  var waterExt = svgEl('rect', { id: 'waterExt', x: 0, width: SCENE_W, y: SCENE_H - 1, height: 0, style: 'fill:var(--water)' });
  skyRect.after(skyExt);
  $('stars').after(starsExt);
  riverRect.after(waterExt);
  var fitted = '';
  function fitScene() {
    var w = frameEl.clientWidth, h = frameEl.clientHeight;
    if (!w || !h) return;
    var extra = Math.max(0, Math.round(SCENE_W * h / w) - SCENE_H);
    var top = Math.round(extra * 0.6), bottom = extra - top, key = top + '/' + bottom;
    if (key === fitted) return;
    fitted = key;
    landscape.setAttribute('viewBox', '0 ' + (-top) + ' ' + SCENE_W + ' ' + (SCENE_H + extra));
    skyExt.setAttribute('y', -top - 1); skyExt.setAttribute('height', top ? top + 2 : 0);
    waterExt.setAttribute('height', bottom ? bottom + 1 : 0);
    veilRect.setAttribute('y', -top); veilRect.setAttribute('height', 570 + top);
    if (grainRect) { grainRect.setAttribute('y', -top); grainRect.setAttribute('height', SCENE_H + extra); }
    starsExt.replaceChildren();
    for (var k = 1; k * STAR_SPAN < top + STAR_SPAN; k++) {
      starsExt.appendChild(svgEl('use', { href: '#stars', transform: 'translate(0 ' + (-k * STAR_SPAN) + ')' }));
    }
  }
  new ResizeObserver(fitScene).observe(frameEl);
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
