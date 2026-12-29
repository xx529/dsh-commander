#!/usr/bin/env python3
"""从 before/after 真实 Chrome 整页截图裁剪同卡，生成并排对照图（仅写 docs 验证目录）。"""
from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / "evidence"
SHOTS = ROOT / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)

FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
SCENES = [
    ("detailed-light-1440-natural", "light", ["d-0001", "d-1000", "d-3031", "d-5959", "d-010000", "d-010649", "d-995959", "d-9995959"]),
    ("detailed-dark-1024-natural", "dark", ["d-0001", "d-5959", "d-010649", "d-9995959"]),
    ("detailed-light-1440-164", "light", ["d-0001", "d-5959", "d-010649", "d-9995959"]),
]


def load_result(side: str) -> dict:
    return json.loads((EVIDENCE / side / "result.json").read_text())


def compose(scenario: str, theme: str, ids: list[str]) -> Path:
    results = {side: load_result(side) for side in ("before", "after")}
    cards = {
        side: {card["id"]: card for card in results[side]["scenarios"][scenario]["cards"]}
        for side in ("before", "after")
    }
    images = {
        side: Image.open(EVIDENCE / side / "shots" / f"{scenario}.png").convert("RGB")
        for side in ("before", "after")
    }
    scale = 1.25
    card_width = int(round(cards["after"][ids[0]]["width"] * scale))
    max_height = int(round(max(cards[side][cid]["height"] for side in cards for cid in ids) * scale))
    margin = 18
    gap = 14
    top = 58
    row_gap = 14
    bg = "#151920" if theme == "dark" else "#f3f4f6"
    fg = "#eef2f8" if theme == "dark" else "#111827"
    muted = "#9aa4b2" if theme == "dark" else "#6b7280"
    width = margin * 2 + card_width * 2 + gap
    height = top + len(ids) * (max_height + row_gap) + margin
    out = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(out)
    title_font = ImageFont.truetype(FONT, 15)
    small_font = ImageFont.truetype(FONT, 12)

    left_x = margin
    right_x = margin + card_width + gap
    draw.text((left_x, 14), "BEFORE · v0.5.42", fill=fg, font=title_font)
    draw.text((right_x, 14), "AFTER · v0.5.43", fill=fg, font=title_font)
    draw.text((left_x, 35), scenario, fill=muted, font=small_font)
    draw.text((right_x, 35), "natural + left / no scaleX", fill=muted, font=small_font)

    for row, card_id in enumerate(ids):
        y = top + row * (max_height + row_gap)
        for side, x in (("before", left_x), ("after", right_x)):
            card = cards[side][card_id]
            sx, sy = int(round(card["x"])), int(round(card["y"]))
            sw, sh = int(round(card["width"])), int(round(card["height"]))
            crop = images[side].crop((sx, sy, sx + sw, sy + sh))
            crop = crop.resize((int(round(sw * scale)), int(round(sh * scale))), Image.Resampling.LANCZOS)
            out.paste(crop, (x, y))
            label = f'{card["durationText"]}'
            draw.text((x, y - 16), label, fill=muted, font=small_font)
    out_path = SHOTS / f"compare-{scenario}.png"
    out.save(out_path, optimize=True)
    return out_path


for scenario, theme, ids in SCENES:
    path = compose(scenario, theme, ids)
    print(path)
