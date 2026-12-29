#!/usr/bin/env python3
"""把 before/after 同场景真实 Chrome 截图纵向拼接、标注内容起点/省下的高度（仅写 docs 验证目录）。"""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / "evidence"
SHOTS = ROOT / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)

FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_CJK = "/System/Library/Fonts/PingFang.ttc"
SCENES = [
    ("board-light-1440", "light"),
    ("board-dark-1440", "dark"),
    ("board-light-1024", "light"),
    ("board-dark-1024", "dark"),
    ("board-light-480", "light"),
    ("trash-dark-1024", "dark"),
]


def font(size: int, cjk: bool = False):
    try:
        return ImageFont.truetype(FONT_CJK if cjk else FONT, size)
    except Exception:
        return ImageFont.truetype(FONT, size)


def load(side: str) -> dict:
    return json.loads((EVIDENCE / side / "result.json").read_text())


def compose(scenario: str, theme: str) -> Path:
    results = {side: load(side) for side in ("before", "after")}
    before = results["before"]["scenarios"][scenario]
    after = results["after"]["scenarios"][scenario]
    imgs = {side: Image.open(EVIDENCE / side / "shots" / f"{scenario}.png").convert("RGB") for side in ("before", "after")}
    w = imgs["after"].width
    pad = 16
    label_h = 34
    gap = 12
    bg = "#151920" if theme == "dark" else "#f3f4f6"
    fg = "#eef2f8" if theme == "dark" else "#111827"
    muted = "#9aa4b2" if theme == "dark" else "#6b7280"
    accent = "#7dd3fc" if theme == "dark" else "#0369a1"

    saved = round(before["content"]["y"] - after["content"]["y"], 2)
    before_title = f"BEFORE  v0.5.41  ·  {scenario}  ·  content top y={before['content']['y']}px  (header {before['header']['h'] if before.get('header') else 0}px)"
    after_title = f"AFTER  v0.5.42  ·  {scenario}  ·  content top y={after['content']['y']}px  (header 0px)  ·  saved {saved}px"

    total_h = pad + label_h + imgs["before"].height + gap + label_h + imgs["after"].height + pad
    out = Image.new("RGB", (w, int(total_h)), bg)
    draw = ImageDraw.Draw(out)
    y = pad
    draw.text((pad, y + 6), before_title, fill=muted, font=font(15))
    y += label_h
    out.paste(imgs["before"], (0, int(y)))
    y += imgs["before"].height + gap
    draw.text((pad, y + 6), after_title, fill=accent, font=font(15))
    y += label_h
    out.paste(imgs["after"], (0, int(y)))

    # 用虚线标出「旧内容起点」相对 after 的位置，直观看到省下的那条带。
    old_top = before["content"]["y"]
    new_top = after["content"]["y"]
    if saved > 0.5 and w >= 400:
        ay = pad + label_h + imgs["before"].height + gap + label_h
        line_y = int(round(ay + new_top))
        draw.line([(0, line_y), (w, line_y)], fill=accent, width=1)
    path = SHOTS / f"compare-{scenario}.png"
    out.save(path)
    print(f"wrote {path}  before={before['content']['y']} after={after['content']['y']} saved={saved}")
    return path


if __name__ == "__main__":
    for scenario, theme in SCENES:
        compose(scenario, theme)
