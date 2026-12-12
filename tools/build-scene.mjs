#!/usr/bin/env node
/**
 * Builds the app's index.html from the approved HTML prototype (design/prototype-v5.6.html).
 *
 *   node tools/build-scene.mjs           rebuild index.html
 *   node tools/build-scene.mjs --check   exit 1 if index.html is out of date (writes nothing)
 *
 * What it does, and nothing else:
 *  - keeps the prototype's CSS, SVG artwork, embedded cloud textures, palettes, weather tables,
 *    particle renderer and script exactly as approved;
 *  - moves the preview header and controls into a hidden developer panel (#devPanel);
 *  - removes the embedded handoff brief and the prototype footer;
 *  - adds the app's head tags (title, icons, theme colour) and src/scene/bridge.{css,js};
 *  - mounts the app (src/main.tsx) after the scene scripts, so window.TrainClock exists when it starts.
 * Re-run it (npm run build:scene) whenever the prototype or the bridge files change.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'design', 'prototype-v5.6.html');
const OUT = join(ROOT, 'index.html');
const BRIDGE_CSS = join(ROOT, 'src', 'scene', 'bridge.css');
const BRIDGE_JS = join(ROOT, 'src', 'scene', 'bridge.js');
const LOADER = join(ROOT, 'src', 'scene', 'loader.html');

// Prototype functions that bridge.js reassigns. If the prototype renames one, the bridge would fail at
// runtime on the device, so fail here instead.
const BRIDGED_FUNCTIONS = [
  'departures', 'seasonalAnchors', 'localMinute', 'calendarMonth', 'paintAtmosphere', 'resetParticles',
  'draw', 'openBoard', 'closeBoard', 'updateLighting', 'renderLight',
];

const HEAD = [
  '<meta name="color-scheme" content="dark">',
  '<meta name="theme-color" content="#0E2A33">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  // "black", not "black-translucent": drawn behind the status bar, the installed app on iPhone was given a drawing
  // area the status bar's height too short, and the bottom of the screen stayed black. Below the status bar it
  // gets the full height. (Held sideways the status bar is hidden, and the scene still fills the width.)
  '<meta name="apple-mobile-web-app-status-bar-style" content="black">',
  '<meta name="apple-mobile-web-app-title" content="Pendeltog">',
  '<link rel="icon" type="image/png" href="/favicon-64.png">',
  '<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">',
].join('');

function fail(message) {
  console.error(`build-scene: ${message}`);
  process.exit(1);
}

function find(s, marker, start = 0) {
  const i = s.indexOf(marker, start);
  if (i < 0) fail(`marker not found in the prototype: ${JSON.stringify(marker)}`);
  return i;
}

/** Splits s into [before, section, after]; the section runs from startMarker to endMarker inclusive. */
function cut(s, startMarker, endMarker) {
  const i = find(s, startMarker);
  const j = find(s, endMarker, i) + endMarker.length;
  return [s.slice(0, i), s.slice(i, j), s.slice(j)];
}

export function build(src, css, js, loader = '') {
  // 0. The prototype's terrain texture (a 1610x560 PNG over the hills) is damaged: every data chunk fails its
  // checksum and the image data is 190 bytes short. Chrome decodes it as empty, so it was never seen there, but
  // Safari decodes part of it and drew a band of streaky noise across the sky on iPhone. Left out: Chrome looks
  // the same, and the page is about 490 KB smaller. An empty group keeps its id, as the prototype's script sets
  // its opacity.
  // The scene fills the whole screen, behind the iPhone's camera cutout and rounded corners too (installed and
  // held sideways it otherwise had empty bars at both sides); the text and boxes keep clear of them (bridge.css).
  const viewport = '<meta name="viewport" content="width=device-width,initial-scale=1">';
  if (!src.includes(viewport)) fail('expected the viewport <meta> in the prototype');
  src = src.replace(viewport, '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">');
  const texture = /<image id="terrainTexture"[^>]*\/>/;
  if (!texture.test(src)) fail('expected the terrain texture <image> in the prototype');
  src = src.replace(texture, '<g id="terrainTexture"/>');
  // 1. Header (title, SIMULATED DATA label, Next train / Full screen buttons).
  let [before, header, rest] = cut(src, '<header class="top">', '</header>');
  // 2. The stage stays as is; controls, footer and brief follow it.
  const stageEnd = find(rest, '<section class="controls"');
  const stage = rest.slice(0, stageEnd);
  const tail = rest.slice(stageEnd);
  const controlsEnd = find(tail, '</section>') + '</section>'.length;
  const controls = tail.slice(0, controlsEnd);
  const afterControls = tail.slice(controlsEnd);
  const scriptAndEnd = afterControls.slice(find(afterControls, '<script>'));
  // The approved script stays byte for byte; the bridge is added after it.
  const script = scriptAndEnd.slice(0, scriptAndEnd.lastIndexOf('</script>') + '</script>'.length);

  const missing = BRIDGED_FUNCTIONS.filter((n) => !script.includes(`function ${n}(`));
  if (missing.length) fail(`the prototype no longer defines functions that bridge.js overrides: ${missing.join(', ')}`);

  if (before.split('</head>').length !== 2) fail('expected exactly one </head> before the stage');
  if (!/<title>[^<]*<\/title>/.test(before)) fail('expected a <title> in the prototype head');
  before = before
    .replace(/<title>[^<]*<\/title>/, '<title>Pendeltog</title>')
    .replace('</head>', `${HEAD}<style>${css}</style></head>`);

  const devPanel =
    '<div class="devpanel" id="devPanel" hidden>' +
    '<button class="devclose" id="devClose">Close preview</button>' +
    header + controls +
    '<p style="color:#91a0b0;font-size:12px">Developer preview: all departures, temperatures and notices in this mode are simulated samples, not live data.</p>' +
    '</div><div class="preview-badge">PREVIEW · SIMULATED DATA</div>';

  // The loading screen goes first in the body, so it shows while the rest of this large page arrives.
  if (!/<body[^>]*>/.test(before)) fail('expected a <body> before the stage');
  before = before.replace(/<body[^>]*>/, (tag) => tag + loader);

  return (
    before + stage + devPanel + '</main>' + script +
    `<script>${js}</script>` +
    '<div id="app-root"></div><script type="module" src="/src/main.tsx"></script>' +
    '</body></html>'
  );
}

/** The page as it should be, built from the current prototype and bridge files. */
export function buildFromSources() {
  return build(readFileSync(SRC, 'utf8'), readFileSync(BRIDGE_CSS, 'utf8'), readFileSync(BRIDGE_JS, 'utf8'), readFileSync(LOADER, 'utf8'));
}

function main() {
  const check = process.argv.includes('--check');
  const html = buildFromSources();
  if (check) {
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== html) fail('index.html is out of date; run npm run build:scene');
    console.log('index.html is up to date');
    return;
  }
  writeFileSync(OUT, html);
  console.log(`wrote index.html (${Buffer.byteLength(html).toLocaleString('en')} bytes)`);
}

// Run only when executed directly, so tests can import build().
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
