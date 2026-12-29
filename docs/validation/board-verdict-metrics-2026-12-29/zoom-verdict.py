#!/usr/bin/env python3
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json
HERE = Path(__file__).resolve().parent
SHOTS = HERE / 'shots'
MED = '/System/Library/Fonts/STHeiti Medium.ttc'
LIGHT = '/System/Library/Fonts/STHeiti Light.ttc'
for width in (1440, 1024):
    geo = json.load(open(f'/tmp/verdict-after-{width}.json'))
    card = next(c for c in geo['data'] if c['id'] == 't-review')['card']
    # top of card through metrics row (verdict lives either top-right or metrics row)
    box = (int(card['x'] - 4), int(card['y'] - 4), int(card['x'] + card['w'] + 4), int(card['y'] + 150))
    for theme in ('light', 'dark'):
        b = Image.open(SHOTS / f'before-{width}-{theme}.png').convert('RGB').crop(box)
        a = Image.open(SHOTS / f'after-{width}-{theme}.png').convert('RGB').crop(box)
        scale = 2 if width == 1440 else 3
        b = b.resize((b.width * scale, b.height * scale), Image.LANCZOS)
        a = a.resize((a.width * scale, a.height * scale), Image.LANCZOS)
        bg = '#eef1f5' if theme == 'light' else '#0b0d10'
        fg = '#111827' if theme == 'light' else '#e5e7eb'
        sub = '#475569' if theme == 'light' else '#9ca3af'
        line = '#cbd5e1' if theme == 'light' else '#2a303a'
        margin, gap, head = 24, 24, 58
        canvas = Image.new('RGB', (margin*2 + b.width*2 + gap, head + b.height + margin), bg)
        d = ImageDraw.Draw(canvas)
        ft = ImageFont.truetype(MED, 22); fs = ImageFont.truetype(LIGHT, 14)
        d.text((margin, 14), f'待验收证据 chip 从右上角 → 标题下指标带（{width} · {theme}）', font=ft, fill=fg)
        x1 = margin; x2 = margin + b.width + gap; y = head
        d.text((x1, 40), 'Before · v0.5.29', font=fs, fill=sub)
        d.text((x2, 40), 'After · v0.5.30', font=fs, fill=sub)
        canvas.paste(b, (x1, y)); canvas.paste(a, (x2, y))
        d.rectangle((x1-1, y-1, x1+b.width, y+b.height), outline=line, width=1)
        d.rectangle((x2-1, y-1, x2+a.width, y+a.height), outline=line, width=1)
        out = SHOTS / f'verdict-{width}-{theme}.png'
        canvas.save(out); print(out)
