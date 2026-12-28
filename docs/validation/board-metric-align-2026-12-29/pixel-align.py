#!/usr/bin/env python3
"""Pixel-level visual alignment check for metric chips (1x Chrome screenshots).

For each metric: take the SVG ink rows and the value glyph ink rows, find their
ink bounding rows inside the chip interior, and compare their midpoints. This is
deliberately independent of CSS line-box geometry.
"""
import json
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE / 'evidence'
SHOTS = HERE / 'shots'


def lum(rgb):
    r, g, b = rgb
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ink_rows(img, rect, chip):
    x0 = max(0, int(round(rect['x'])))
    x1 = min(img.width, int(round(rect['x'] + rect['w'])))
    y0 = int(chip['y']) + 2
    y1 = int(chip['y'] + chip['h']) - 2
    rows = []
    for y in range(y0, y1):
        rows.append([lum(img.getpixel((x, y))) for x in range(x0, x1)])
    flat = sorted(v for row in rows for v in row)
    bg = flat[len(flat) // 2]
    scores = [sum(abs(v - bg) for v in row) for row in rows]
    mx = max(scores) if scores else 0
    if mx <= 0:
        return None
    idx = [i for i, s in enumerate(scores) if s > mx * 0.12]
    if not idx:
        return None
    top = y0 + idx[0]
    bottom = y0 + idx[-1]
    total = sum(scores)
    centroid = sum((y0 + i) * s for i, s in enumerate(scores)) / total
    return {'top': top, 'bottom': bottom, 'mid': (top + bottom) / 2, 'centroid': round(centroid, 2)}


def measure(theme, width, variant):
    img = Image.open(SHOTS / f'{variant}-{width}-{theme}.png').convert('RGB')
    geo = json.loads((EVIDENCE / f'{variant}-{width}-{theme}-geometry.json').read_text())
    out = []
    for card in geo['data']:
        for m in card['metrics']:
            icon = ink_rows(img, m['svg'], m['chip'])
            text = ink_rows(img, m['value'], m['chip'])
            if icon is None or text is None:
                continue
            out.append({
                'task': card['id'], 'kind': m['kind'], 'text': m['text'],
                'iconMid': icon['mid'], 'textMid': text['mid'],
                'deltaPx': round(icon['mid'] - text['mid'], 2),
                'iconCentroid': icon['centroid'], 'textCentroid': text['centroid'],
                'geometryDeltaPx': m['svgVsValue'],
            })
    return out


report = {}
for theme in ('light', 'dark'):
    for width in (1440, 1024):
        for variant in ('before', 'after'):
            key = f'{variant}-{width}-{theme}'
            rows = measure(theme, width, variant)
            report[key] = rows
            max_abs = max((abs(r['deltaPx']) for r in rows), default=0)
            print(f'{key}: n={len(rows)} maxAbsPixelDelta={max_abs}px deltas={sorted(set(r["deltaPx"] for r in rows))}')

summary = {}
for variant in ('before', 'after'):
    all_rows = [r for k, rows in report.items() if k.startswith(variant + '-') for r in rows]
    summary[variant] = {
        'samples': len(all_rows),
        'maxAbsPixelDelta': max((abs(r['deltaPx']) for r in all_rows), default=0),
        'maxAbsGeometryDelta': max((abs(r['geometryDeltaPx']) for r in all_rows), default=0),
        'meanAbsPixelDelta': round(sum(abs(r['deltaPx']) for r in all_rows) / max(1, len(all_rows)), 3),
    }
report['summary'] = summary
(EVIDENCE / 'alignment.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(summary, ensure_ascii=False, indent=2))
