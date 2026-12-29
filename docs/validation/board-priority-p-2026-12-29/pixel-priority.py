#!/usr/bin/env python3
"""1x screenshot ink-row midpoint for priority P0–P3 pure-text pills."""
import json
from pathlib import Path
from PIL import Image
HERE = Path(__file__).resolve().parent
im = Image.open(HERE / 'shots/after-1440-light.png').convert('RGB')
geo = json.loads((HERE / 'evidence/after-1440-light-geometry.json').read_text())
def lum(rgb):
    r, g, b = rgb
    return 0.2126*r + 0.7152*g + 0.0722*b
rows = []
for card in geo['data']:
    for m in card['metrics']:
        if m['kind'] != 'priority':
            continue
        chip = m['chip']; r = m['value']
        x0 = int(round(r['x'])); x1 = int(round(r['x'] + r['w']))
        y0 = int(chip['y']) + 2; y1 = int(chip['y'] + chip['h']) - 2
        pix = [[lum(im.getpixel((x, y))) for x in range(x0, x1)] for y in range(y0, y1)]
        flat = sorted(v for row in pix for v in row); bg = flat[len(flat)//2]
        scores = [sum(abs(v - bg) for v in row) for row in pix]
        mx = max(scores); idx = [i for i, s in enumerate(scores) if s > mx * 0.12]
        top = y0 + idx[0]; bottom = y0 + idx[-1]; mid = (top + bottom) / 2
        chip_mid = (int(chip['y']) + int(chip['y'] + chip['h'])) / 2
        rows.append({'task': card['id'], 'level': m['text'], 'chipMid': chip_mid, 'inkTop': top, 'inkBottom': bottom, 'inkMid': mid, 'deltaPx': mid - chip_mid, 'cssValueCenterDeltaPx': m['value']['cy'] - chip_mid})
out = {'samples': len(rows), 'maxAbsDeltaPx': max(abs(r['deltaPx']) for r in rows), 'allowedPx': 0.5, 'rows': rows}
(HERE / 'evidence/priority-pixel-center.json').write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(out, ensure_ascii=False, indent=2))
