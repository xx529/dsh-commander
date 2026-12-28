#!/usr/bin/env python3
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SHOTS = HERE / 'shots'
FONT_MED = '/System/Library/Fonts/STHeiti Medium.ttc'
FONT_LIGHT = '/System/Library/Fonts/STHeiti Light.ttc'

def make(theme: str, width: int):
    before = Image.open(SHOTS / f'before-{theme}-{width}.png').convert('RGB')
    after = Image.open(SHOTS / f'after-{theme}-{width}.png').convert('RGB')
    margin, gap, header, footer = 24, 24, 78, 58
    canvas_w = margin * 2 + before.width + gap + after.width
    canvas_h = margin + header + before.height + footer + margin
    bg = '#eef1f5' if theme == 'light' else '#0b0d10'
    fg = '#111827' if theme == 'light' else '#e5e7eb'
    sub = '#475569' if theme == 'light' else '#9ca3af'
    line = '#cbd5e1' if theme == 'light' else '#2a303a'
    sheet = Image.new('RGB', (canvas_w, canvas_h), bg)
    draw = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype(FONT_MED, 28)
    sub_font = ImageFont.truetype(FONT_LIGHT, 16)
    foot_font = ImageFont.truetype(FONT_LIGHT, 15)
    left_x = margin
    right_x = margin + before.width + gap
    y = margin
    draw.text((left_x, y), 'Before · v0.5.27 当前真实看板', font=title_font, fill=fg)
    draw.text((right_x, y), 'After · v0.5.28 生产构建', font=title_font, fill=fg)
    sub_y = y + 39
    draw.text((left_x, sub_y), f'{width}×1000 · {theme} · 同一组 6 卡 / 5 列数据', font=sub_font, fill=sub)
    draw.text((right_x, sub_y), f'{width}×1000 · {theme} · 同一组 6 卡 / 5 列数据', font=sub_font, fill=sub)
    top = margin + header
    sheet.paste(before, (left_x, top))
    sheet.paste(after, (right_x, top))
    draw.rectangle((left_x - 1, top - 1, left_x + before.width, top + before.height), outline=line, width=1)
    draw.rectangle((right_x - 1, top - 1, right_x + after.width, top + after.height), outline=line, width=1)
    note_y = top + before.height + 12
    draw.text((margin, note_y), '生产构建截图：before 为 v0.5.27 旧构建，after 为 v0.5.28 当前 lib/client.js；同夹具、同视口', font=foot_font, fill=sub)
    draw.text((margin, note_y + 21), '指标：堆叠令牌图标 414k = 本轮 414,000 tokens；圆环 4% = 上下文；旗帜 = 优先级；步数只显示 12', font=foot_font, fill=sub)
    out = SHOTS / f'compare-{theme}-{width}.png'
    sheet.save(out)
    print(out)

for theme in ('light', 'dark'):
    for width in (1440, 1024):
        make(theme, width)
