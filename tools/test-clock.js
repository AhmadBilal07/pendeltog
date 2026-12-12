/*
 * Injected by vite.config.ts: run the app at another time, to try departures and scenes. On the dev server always;
 * in the built app only with ?demo (sample data), so real use never runs on a test clock.
 *
 *   ?at=07:30                  today at 07:30, Oslo time
 *   ?at=2026-06-21T23:30       that date and time, Oslo time
 *   &speed=60                  the clock runs 60 times faster (sunsets in minutes); default 1.
 *                              On its own (?speed=60) it starts from now.
 *   &skip=37                   at every midnight jump ahead to the same time 37 days later, so a run of days
 *                              shows the seasons and the moon's phases (the days themselves still run smoothly)
 *
 * Every Date in the page (app, scene, data requests) follows the test clock. A small label says so.
 */
(function () {
  var q = new URLSearchParams(location.search), at = q.get('at'), speedParam = Number(q.get('speed'));
  if (!at && !(speedParam > 0 && speedParam !== 1)) return;
  if (!window.__pendeltogDevClock && !q.has('demo')) return;
  var RealDate = Date, realNow = RealDate.now();
  if (!at) {
    var hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new RealDate(realNow));
    at = hm;
  }
  var m = /^(?:(\d{4})-(\d{2})-(\d{2})T)?(\d{1,2}):(\d{2})$/.exec(at.trim());
  if (!m) { console.warn('[test clock] ?at= must be HH:MM or YYYY-MM-DDTHH:MM, Oslo time'); return; }
  var osloParts = function (t) {
    var p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new RealDate(t)).forEach(function (x) { p[x.type] = +x.value; });
    return p;
  };
  var today = osloParts(realNow);
  var y = m[1] ? +m[1] : today.year, mo = m[2] ? +m[2] : today.month, d = m[3] ? +m[3] : today.day, h = +m[4], mi = +m[5];
  // The Oslo wall time as an instant: start from UTC and correct by Oslo's offset (twice, around DST changes).
  var wall = RealDate.UTC(y, mo - 1, d, h, mi), target = wall;
  for (var i = 0; i < 2; i++) {
    var p = osloParts(target);
    target += wall - RealDate.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  var speed = Math.max(0.01, Number(q.get('speed')) || 1);
  var DAY = 86400000, skip = Math.max(1, Math.round(Number(q.get('skip')) || 1));
  var startOfDay = (h * 60 + mi) * 60000; // how far into its (Oslo) day the run starts
  var now = function () {
    var run = (RealDate.now() - realNow) * speed;
    var midnights = Math.floor((startOfDay + run) / DAY);
    return Math.round(target + run + midnights * (skip - 1) * DAY);
  };
  function TestDate() {
    var args = Array.prototype.slice.call(arguments);
    if (!(this instanceof TestDate)) return new RealDate(now()).toString();
    return args.length ? new (Function.prototype.bind.apply(RealDate, [null].concat(args)))() : new RealDate(now());
  }
  TestDate.prototype = RealDate.prototype;
  TestDate.now = now;
  TestDate.UTC = RealDate.UTC;
  TestDate.parse = RealDate.parse;
  window.Date = TestDate;
  window.__pendeltogTestSpeed = speed; // the scene repaints the light more often to keep up (bridge.js)
  var label = 'Test time ' + at + (speed !== 1 ? ' ×' + speed : '') + (skip > 1 ? ' · +' + skip + ' days a night' : '');
  console.info('[test clock] ' + label);
  addEventListener('DOMContentLoaded', function () {
    var tag = document.createElement('div');
    tag.textContent = label;
    tag.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:9999;padding:3px 10px;border-radius:99px;' +
      'font:600 12px system-ui,sans-serif;color:#0b1220;background:#eec381;opacity:.85;pointer-events:none';
    document.body.appendChild(tag);
  });
})();
