#!/usr/bin/env python3
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json

HERE = Path(__file__).resolve().parent
E = HERE / 'evidence'
S = HERE / 'shots'
MED = '/System/Library/Fonts/STHeiti Medium.ttc'
LIGHT = '/System/Library/Fonts/STHeiti Light.ttc'
TASKS = [
    ('t-blocked', '受阻 3% + 低'),
    ('t-review', '待验收 71% + 高'),
    ('t-running', '运行中 时间 · 步数 · 414k · 4% · 普通'),
    ('t-done-high', '已验收 41% + 高'),
    ('t-done-normal', '已验收 23% + 普通'),
]
SCALE = 4
PAD = 6
for theme in ('light', 'dark'):
    for width in (1440, 1024):
        geo_b = json.loads((E / f'before-{width}-{theme}-geometry.json').read_text())
        geo_a = json.loads((E / f'after-{width}-{theme}-geometry.json').read_text())
        im_b = Image.open(S / f'before-{width}-{theme}.png').convert('RGB')
        im_a = Image.open(S / f'after-{width}-{theme}.png').convert('RGB')
        def task_rect(geo, tid):
            for c in geo['data']:
                if c['id'] != tid: continue
                xs = [m['chip']['x'] for m in c['metrics']] + [m['chip']['x'] + m['chip']['w'] for m in c['metrics']]
                ys = [m['chip']['y'] for m in c['metrics']] + [m['chip']['y'] + m['chip']['h'] for m in c['metrics']]
                return (int(min(xs)) - PAD, int(min(ys)) - PAD, int(max(xs) + PAD + 0.999), int(max(ys) + PAD + 0.999))
            raise KeyError(tid)
        rects = [task_rect(geo_a, tid) for tid, _ in TASKS]
        crops_b = [im_b.crop(r).resize(((r[2]-r[0])*SCALE, (r[3]-r[1])*SCALE), Image.LANCZOS) for r in rects]
        crops_a = [im_a.crop(r).resize(((r[2]-r[0])*SCALE, (r[3]-r[1])*SCALE), Image.LANCZOS) for r in rects]
        bg = '#eef1f5' if theme == 'light' else '#0b0d10'
        fg = '#111827' if theme == 'light' else '#e5e7eb'
        sub = '#475569' if theme == 'light' else '#9ca3af'
        line = '#cbd5e1' if theme == 'light' else '#2a303a'
        maxw = max(max(c.width for c in crops_b), max(c.width for c in crops_a))
        left_w = 285
        gap = 20
        margin = 24
        head = 66
        row_h = max(c.height for c in crops_a + crops_b) + 18
        canvas = Image.new('RGB', (margin*2 + left_w + maxw*2 + gap, head + row_h*len(TASKS) + margin), bg)
        d = ImageDraw.Draw(canvas)
        ft = ImageFont.truetype(MED, 24); fs = ImageFont.truetype(LIGHT, 14); fl = ImageFont.truetype(MED, 15)
        d.text((margin, 16), f'指标图标 · 文字/数字垂直居中（{width}×1000 · {theme}）', font=ft, fill=fg)
        d.text((margin + left_w, 46), 'Before · v0.5.28', font=fl, fill=sub)
        d.text((margin + left_w + maxw + gap, 46), 'After · v0.5.29', font=fl, fill=sub)
        y = head
        for (tid, label), cb, ca in zip(TASKS, crops_b, crops_a):
            d.text((margin, y + 4), label, font=fs, fill=fg)
            x1 = margin + left_w; x2 = x1 + maxw + gap
            canvas.paste(cb, (x1, y)); canvas.paste(ca, (x2, y))
            d.rectangle((x1-1, y-1, x1+cb.width, y+cb.height), outline=line, width=1)
            d.rectangle((x2-1, y-1, x2+ca.width, y+ca.height), outline=line, width=1)
            y += row_h
        out = S / f'zoom-{width}-{theme}.png'
        canvas.save(out)
        print(out)
