#!/usr/bin/env python3
"""Build app/src/main/assets/display/index.html from the approved HTML prototype.

Usage:
  python3 tools/build_display_asset.py            # rebuild the asset from design/prototype-v5.6.html
  python3 tools/build_display_asset.py --check    # exit 1 if the asset is out of date (writes nothing)
  python3 tools/build_display_asset.py SRC OUT    # explicit paths

What it does (and nothing else):
  * keeps the prototype's CSS, SVG artwork, embedded cloud textures, palettes,
    weather tables, particle renderer and script exactly as approved;
  * moves the preview header and controls into a hidden developer panel
    (#devPanel) so production opens straight into the clock;
  * removes the embedded handoff brief and prototype footer;
  * appends tools/display/bridge.css and tools/display/bridge.js, which let the
    Android app drive the screen with real data.
Re-run it whenever the prototype, bridge.js or bridge.css change.
"""
import argparse
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
DEFAULT_SRC = ROOT / 'design' / 'prototype-v5.6.html'
DEFAULT_OUT = ROOT / 'app' / 'src' / 'main' / 'assets' / 'display' / 'index.html'

# Prototype functions that bridge.js reassigns; if the prototype renames one the bridge would
# fail at runtime on the device, so fail here instead.
BRIDGED_FUNCTIONS = [
    'departures', 'seasonalAnchors', 'localMinute', 'calendarMonth', 'paintAtmosphere', 'resetParticles',
    'draw', 'openBoard', 'closeBoard', 'updateLighting', 'renderLight',
]


def fail(message: str):
    sys.exit(f'build_display_asset: {message}')


def find(s: str, marker: str, start: int = 0) -> int:
    i = s.find(marker, start)
    if i < 0:
        fail(f'marker not found in the prototype: {marker!r}')
    return i


def cut(s: str, start_marker: str, end_marker: str):
    """Split s into (before, section, after); the section runs from start_marker to end_marker inclusive."""
    i = find(s, start_marker)
    j = find(s, end_marker, i) + len(end_marker)
    return s[:i], s[i:j], s[j:]


def build(src: str) -> str:
    # 1. Header (title, SIMULATED DATA label, Next train / Full screen buttons)
    before, header, rest = cut(src, '<header class="top">', '</header>')
    # 2. Stage stays as is; controls + footer + brief follow it.
    stage_end = find(rest, '<section class="controls"')
    stage = rest[:stage_end]
    tail = rest[stage_end:]
    controls_end = find(tail, '</section>') + len('</section>')
    controls = tail[:controls_end]
    after_controls = tail[controls_end:]
    script_at = find(after_controls, '<script>')
    script_and_end = after_controls[script_at:]
    # The approved script must stay byte-for-byte; bridge is appended after it.
    script_close = script_and_end.rindex('</script>') + len('</script>')
    script = script_and_end[:script_close]

    missing = [n for n in BRIDGED_FUNCTIONS if f'function {n}(' not in script]
    if missing:
        fail(f'the prototype no longer defines functions that bridge.js overrides: {", ".join(missing)}')

    css = (HERE / 'display' / 'bridge.css').read_text(encoding='utf-8')
    js = (HERE / 'display' / 'bridge.js').read_text(encoding='utf-8')

    if before.count('</head>') != 1:
        fail('expected exactly one </head> before the stage')
    before = before.replace('</head>', '<meta name="color-scheme" content="dark"><style>' + css + '</style></head>', 1)
    dev_panel = (
        '<div class="devpanel" id="devPanel" hidden>'
        '<button class="devclose" id="devClose">Close preview</button>'
        + header + controls +
        '<p style="color:#91a0b0;font-size:12px">Developer preview: all departures, temperatures and notices in this mode are simulated samples, not live data.</p>'
        '</div><div class="preview-badge">PREVIEW · SIMULATED DATA</div>'
    )
    return before + stage + dev_panel + '</main>' + script + '<script>' + js + '</script></body></html>'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('src', nargs='?', type=pathlib.Path, default=DEFAULT_SRC)
    parser.add_argument('out', nargs='?', type=pathlib.Path, default=DEFAULT_OUT)
    parser.add_argument('--check', action='store_true', help='compare with the existing asset instead of writing it')
    args = parser.parse_args()

    html = build(args.src.read_text(encoding='utf-8'))
    data = html.encode('utf-8')
    if args.check:
        if not args.out.exists() or args.out.read_bytes() != data:
            fail(f'{args.out} is out of date; run tools/build_display_asset.py')
        print(f'{args.out} is up to date')
        return
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(data)  # bytes, so line endings never change per platform
    print(f'wrote {args.out} ({len(data):,} bytes)')


if __name__ == '__main__':
    main()
