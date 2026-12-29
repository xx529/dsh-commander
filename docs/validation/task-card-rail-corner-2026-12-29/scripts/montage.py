#!/usr/bin/env python3
"""把 capture-zoom 的前后角部素材拼成带标注的放大对照图（文档/交付用）。"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

MED = "/System/Library/Fonts/STHeiti Medium.ttc"
LIGHT = "/System/Library/Fonts/STHeiti Light.ttc"

ROWS = [
    ("t-review", "上传companion-life-ui到robot并启动", "companion-life-ui · 紫 · 待验收（截图同款）", "#c8b0ff", "#6d28d9"),
    ("t-proposed", "待派发的看板视觉回归任务", "dsh-commander · 橙 · 待派发", "#f3ac82", "#c2410c"),
    ("t-draft", "整理 companion-life-ui 部署检查单", "voice-gateway · 青 · 待派发(draft)", "#8cc9ef", "#0369a1"),
    ("t-running", "检查本机磁盘空间现状", "agent-workspace · 靛 · 运行中", "#b3b9ff", "#4338ca"),
]
SCENES = [("natural1440", "自然 1440"), ("natural1024", "自然 1024"), ("forced220", "窄卡 220")]


def font(path, size):
    return ImageFont.truetype(path, size)


def make_corners(before_root, after_root, out_root, scene, theme):
    dark = theme == "dark"
    bg = "#0b0d10" if dark else "#eef1f5"
    fg = "#e5e7eb" if dark else "#111827"
    sub = "#9ca3af" if dark else "#475569"
    line = "#2a303a" if dark else "#cbd5e1"
    cell = 200
    gap = 12
    label_w = 300
    margin = 24
    header = 94
    caption = 26
    row_h = cell + caption + 16
    width = margin * 2 + label_w + 4 * (cell + gap)
    height = header + len(ROWS) * row_h + margin
    canvas = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(canvas)
    ft = font(MED, 22)
    fs = font(LIGHT, 14)
    fb = font(MED, 16)
    fl = font(LIGHT, 12)
    draw.text((margin, 16), f"工作区色轨圆角贴合 · 修复前 → 修复后（{scene[1]} · {theme}）", font=ft, fill=fg)
    draw.text((margin, 46), "真实 lib/client.js 生产构建 · Chrome · deviceScaleFactor=2 · 每格为卡片角部 48×48 CSS px", font=fs, fill=sub)
    draw.text((margin, 66), "左上角：修复前 / 修复后      左下角：修复前 / 修复后      格内为原始像素（未平滑）放大 2.08×", font=fs, fill=sub)

    def cell_at(x, y, path, cap):
        im = Image.open(path).convert("RGB")
        im = im.resize((cell, cell), Image.NEAREST)
        canvas.paste(im, (x, y))
        draw.rectangle((x - 1, y - 1, x + cell, y + cell), outline=line, width=1)
        draw.text((x, y - caption + 4), cap, font=fl, fill=sub)

    for r, (task, title, meta, accent_dark, accent_light) in enumerate(ROWS):
        y0 = header + r * row_h
        accent = accent_dark if dark else accent_light
        draw.rectangle((margin, y0 + 26, margin + 4, y0 + 26 + 128), fill=accent)
        draw.text((margin + 14, y0 + 26), task, font=fb, fill=fg)
        draw.text((margin + 14, y0 + 48), title[:17], font=fs, fill=fg)
        if len(title) > 17:
            draw.text((margin + 14, y0 + 66), title[17:], font=fs, fill=fg)
        draw.text((margin + 14, y0 + 90), meta, font=fl, fill=sub)
        x0 = margin + label_w
        for i, (which, side) in enumerate([("before", "tl"), ("after", "tl"), ("before", "bl"), ("after", "bl")]):
            cap = f"{'修复前' if which == 'before' else '修复后'} · {'左上' if side == 'tl' else '左下'}"
            path = Path(before_root if which == "before" else after_root) / f"{scene[0]}-{theme}" / f"{task}-{side}.png"
            cell_at(x0 + i * (cell + gap), y0 + caption, path, cap)
    out_root.mkdir(parents=True, exist_ok=True)
    name = f"corners-{scene[0]}-{theme}.png"
    canvas.save(out_root / name)
    print(out_root / name)


def make_full_card(before_root, after_root, out_root, scene, theme):
    dark = theme == "dark"
    bg = "#0b0d10" if dark else "#eef1f5"
    fg = "#e5e7eb" if dark else "#111827"
    sub = "#9ca3af" if dark else "#475569"
    b = Image.open(Path(before_root) / f"{scene}-{theme}" / "t-review-full.png").convert("RGB")
    a = Image.open(Path(after_root) / f"{scene}-{theme}" / "t-review-full.png").convert("RGB")
    margin, gap, header = 26, 30, 90
    W = margin * 2 + b.width + a.width + gap
    H = header + max(b.height, a.height) + margin
    canvas = Image.new("RGB", (W, H), bg)
    draw = ImageDraw.Draw(canvas)
    draw.text((margin, 16), f"截图同款卡片 · companion-life-ui 紫（修复前 / 修复后，{scene} · {theme}）", font=font(MED, 21), fill=fg)
    draw.text((margin, 48), "上传companion-life-ui到robot并启动 · 待验收 · 25% P1 5/5 · 第 2 轮", font=font(LIGHT, 14), fill=sub)
    draw.text((margin, 68), "修复前：左缘色轨的端头圆角被 CSS 钳成 3px，与卡片 10px 圆角不贴合", font=font(LIGHT, 14), fill=sub)
    draw.text((margin + b.width + gap, 68), "修复后：色轨沿用卡片 10px 外弧，左缘仍为 3px", font=font(LIGHT, 14), fill=sub)
    canvas.paste(b, (margin, header)); canvas.paste(a, (margin + b.width + gap, header))
    draw.text((margin, H - 20), "Before", font=font(LIGHT, 12), fill=sub)
    draw.text((margin + b.width + gap, H - 20), "After", font=font(LIGHT, 12), fill=sub)
    out_root.mkdir(parents=True, exist_ok=True)
    out = out_root / f"review-card-{scene}-{theme}.png"
    canvas.save(out)
    print(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before-zoom", default="/tmp/rail-fix/zoom-before")
    ap.add_argument("--after-zoom", default="/tmp/rail-fix/zoom-after")
    ap.add_argument("--out", default="docs/validation/task-card-rail-corner-2026-12-29/shots")
    args = ap.parse_args()
    out_root = Path(args.out)
    for scene in SCENES:
        for theme in ("dark", "light"):
            make_corners(args.before_zoom, args.after_zoom, out_root, scene, theme)
    for theme in ("dark", "light"):
        make_full_card(args.before_zoom, args.after_zoom, out_root, "natural1440", theme)


if __name__ == "__main__":
    main()
