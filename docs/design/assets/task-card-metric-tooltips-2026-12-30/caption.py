#!/usr/bin/env python3
"""给设计预览截图加底部说明条；只在 docs/design 资产目录落盘。"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
MANIFEST = Path('/tmp/dshc-metric-tooltip-raw/manifest.json')
FONT = '/System/Library/Fonts/STHeiti Medium.ttc'


def main() -> None:
    shots = json.loads(MANIFEST.read_text())
    for shot in shots:
        image = Image.open(shot['rawPath']).convert('RGB')
        dpr = shot.get('dpr', 2)
        title_font = ImageFont.truetype(FONT, 26 if dpr == 2 else 34)
        note_font = ImageFont.truetype(FONT, 20 if dpr == 2 else 26)
        bar_h = 88 if dpr == 2 else 112
        out = Image.new('RGB', (image.width, image.height + bar_h), '#161a20')
        out.paste(image, (0, 0))
        draw = ImageDraw.Draw(out)
        y = image.height
        draw.line([(0, y), (image.width, y)], fill='#2c3138', width=1)
        pad = 28 if dpr == 2 else 36
        draw.text((pad, y + (12 if dpr == 2 else 15)), f"设计预览 · {shot['title']}", font=title_font, fill='#d5dbe4')
        draw.text((pad, y + (49 if dpr == 2 else 63)), shot['note'], font=note_font, fill='#8e98a6')
        out.save(shot['output'])
        print(shot['output'], out.size)


if __name__ == '__main__':
    main()
