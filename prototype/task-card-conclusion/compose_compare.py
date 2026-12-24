#!/usr/bin/env python3
"""第 2 轮对照图：把「待验收」列在 252 / 220 / 196 / 164 四档卡宽下拼在一起。
只读 shots/*.png + shots/layout.json + verification.json。
生成：
  shots/compare-dark.png   四档卡宽（暗色，列首）
  shots/compare-light.png  四档卡宽（亮色，列首）
  shots/compare-five-dark.png  5 个关键词的样卡（v0.4.18）在四档卡宽下
用法：python3 compose_compare.py
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SHOTS = HERE / 'shots'
FONT = '/System/Library/Fonts/STHeiti Medium.ttc'

layout = json.loads((SHOTS / 'layout.json').read_text())
verification = json.loads((HERE / 'verification.json').read_text())
widths_m = verification['measurements']['widths']

SCALE = 1.12
PAD = 22
GAP = 16


def make(out_name, files, title, subtitle, labels, theme):
    bg = '#0b0d11' if theme == 'dark' else '#edf0f5'
    fg = '#e7eaf0' if theme == 'dark' else '#1c2430'
    muted = '#9aa4b3' if theme == 'dark' else '#596576'
    accent = '#8fb0ff' if theme == 'dark' else '#3563e9'

    crops = []
    for f in files:
        im = Image.open(SHOTS / f'{f}.png').convert('RGB')
        l, t, r, b = layout[f]['col']
        # 列边框外扩 3px，顶部留 6px 空隙，底部裁到列底
        box = (max(0, l - 3), max(0, t - 6), min(im.width, r + 3), min(im.height, b + 1))
        c = im.crop(box)
        cw = int(c.width * SCALE)
        ch = int(c.height * SCALE)
        crops.append(c.resize((cw, ch), Image.LANCZOS))

    content_w = sum(c.width for c in crops) + GAP * (len(crops) - 1)
    total_w = PAD * 2 + content_w
    top = PAD + 30
    label_block = 64
    crop_h = max(c.height for c in crops)
    total_h = top + label_block + crop_h + PAD

    canvas = Image.new('RGB', (total_w, total_h), bg)
    draw = ImageDraw.Draw(canvas)
    title_font = ImageFont.truetype(FONT, 20)
    sub_font = ImageFont.truetype(FONT, 12)
    label_font = ImageFont.truetype(FONT, 15)
    small_font = ImageFont.truetype(FONT, 11)

    draw.text((PAD, PAD - 3), title, font=title_font, fill=fg)
    tw = draw.textlength(title, font=title_font)
    draw.text((PAD + tw + 14, PAD + 4), subtitle, font=sub_font, fill=muted)

    x = PAD
    for i, f in enumerate(files):
        crop = crops[i]
        label, note = labels[i]
        draw.text((x, top), label, font=label_font, fill=accent)
        draw.multiline_text((x, top + 21), note, font=small_font, fill=muted, spacing=3)
        canvas.paste(crop, (x, top + label_block))
        x += crop.width + GAP

    out = SHOTS / out_name
    canvas.save(out)
    print('wrote', out.relative_to(HERE), canvas.size)


def note_for(w, layout_key):
    m = widths_m[str(w)]
    first = layout[layout_key]['cards'][0]
    five = m['five']
    return f'首卡 {first["h"]:.0f}px · {first["chips"]} 词 {first["rows"]} 行\n5 词样卡 {five["h"]:.0f}px · {five["rows"]} 行'


# ---- 四档卡宽 · 暗色
make(
    'compare-dark.png',
    ['C-dark', 'C-w220', 'C-w196', 'C-w164'],
    '待验收卡 · C 方案（角标 + 底部关键词）· 四档卡宽对照',
    '暗色 · 同一批真实待验收任务 · ≤5 个关键词全部直列、不收起',
    [(f'卡宽 {w}', note_for(w, key)) for w, key in zip((252, 220, 196, 164), ('C-dark', 'C-w220', 'C-w196', 'C-w164'))],
    'dark',
)

# ---- 四档卡宽 · 亮色
make(
    'compare-light.png',
    ['C-light', 'C-light-w220', 'C-light-w196', 'C-light-w164'],
    '待验收卡 · C 方案（角标 + 底部关键词）· 四档卡宽对照',
    '亮色 · 同一批真实待验收任务 · ≤5 个关键词全部直列、不收起',
    [(f'卡宽 {w}', note_for(w, key)) for w, key in zip((252, 220, 196, 164), ('C-light', 'C-light-w220', 'C-light-w196', 'C-light-w164'))],
    'light',
)

# ---- 5 个关键词样卡（v0.4.18）· 暗色
five_labels = []
for w in (252, 220, 196, 164):
    f = widths_m[str(w)]['five']
    five_labels.append((f'卡宽 {w} · 5 个关键词', f'全部直列 · {f["rows"]} 行\n卡高 {f["h"]:.0f}px'))
make(
    'compare-five-dark.png',
    ['C-five-w252', 'C-five-w220', 'C-five-w196', 'C-five-w164'],
    '5 个关键词样卡（v0.4.18 已发布并安装）· 四档卡宽对照',
    '暗色 · 全部直接列出，不折叠 · 长词在 chip 内折行（不省略）',
    five_labels,
    'dark',
)
