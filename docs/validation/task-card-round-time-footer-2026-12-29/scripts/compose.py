#!/usr/bin/env python3
"""把 before/after 的 4x zoom 与 rest 卡片拼成对照图（带文字标签与对齐参考线）。"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

here = Path(__file__).resolve().parent
root = here.parent
shots = root / "shots"
geo = json.loads((root / "evidence/geometry.json").read_text())
pix = json.loads((root / "evidence/pixel.json").read_text())

FONT = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 16)
SMALL = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 12)


def labeled(img, text, color):
    out = Image.new("RGB", (img.width, img.height + 24), (18, 22, 28))
    out.paste(img, (0, 24))
    d = ImageDraw.Draw(out)
    d.text((6, 4), text, fill=color, font=FONT)
    return out


def compose_overlay(dim, theme, suffix):
    case_before = f"before-detailed-{dim}-{theme}"
    case_after = f"after-detailed-{dim}-{theme}"
    a_before = shots / f"before-{dim}-{theme}-zoom-{suffix}.png"
    a_after = shots / f"after-{dim}-{theme}-zoom-{suffix}.png"
    if not (a_before.exists() and a_after.exists()):
        return
    panels = []
    for label, case_id, path in (
        ("before", case_before, a_before),
        ("after", case_after, a_after),
    ):
        img = Image.open(path).convert("RGB")
        z = geo["cases"][case_id]["zoom"][suffix]
        clip = z["clip"]
        scale = clip["scale"]
        d = ImageDraw.Draw(img)
        # green guides: footer right edge and footer content center
        gx = (z["foot"]["right"] - clip["x"]) * scale
        d.line([(gx, 0), (gx, img.height)], fill=(60, 220, 120), width=1)
        gy = (z["foot"]["top"] + 1 + 8 + (z["foot"]["h"] - 1 - 8) / 2 - clip["y"]) * scale
        d.line([(0, gy), (img.width, gy)], fill=(60, 220, 120), width=1)
        pair = pix["pairs"].get(f"{case_id}:{suffix}")
        if pair and "actionBoxPixelCSS" in pair:
            b = pair["actionBoxPixelCSS"]
            x0 = (b["left"] - clip["x"]) * scale
            x1 = (b["right"] - clip["x"]) * scale
            y0 = (b["top"] - clip["y"]) * scale
            y1 = (b["bottom"] - clip["y"]) * scale
            color = (255, 90, 90) if label == "before" else (60, 220, 120)
            d.rectangle([x0, y0, x1 - 1, y1 - 1], outline=color, width=2)
        tag = "BEFORE (v0.5.35)" if label == "before" else "AFTER (v0.5.36)"
        panels.append(labeled(img, f"{tag}  {dim} {theme}  {suffix}", (255, 140, 140) if label == "before" else (140, 240, 160)))
    w = max(p.width for p in panels)
    h = sum(p.height for p in panels) + 6
    out = Image.new("RGB", (w, h), (18, 22, 28))
    y = 0
    for p in panels:
        out.paste(p, (0, y))
        y += p.height + 6
    out.save(shots / f"compare-overlay-{dim}-{theme}-{suffix}.png")
    print("compare-overlay-", dim, theme, suffix, out.size)


def compose_time(dim, theme, card_id="t-running"):
    case_before = f"before-detailed-{dim}-{theme}"
    case_after = f"after-detailed-{dim}-{theme}"
    shots_before = shots / f"before-{dim}-{theme}-rest.png"
    shots_after = shots / f"after-{dim}-{theme}-rest.png"
    if not (shots_before.exists() and shots_after.exists()):
        return
    panels = []
    for label, case_id, path in (
        ("before", case_before, shots_before),
        ("after", case_after, shots_after),
    ):
        img = Image.open(path).convert("RGB")
        card = geo["cases"][case_id]["rest"][card_id]["card"]
        x0 = max(0, int(card["x"] - 4))
        y0 = max(0, int(card["y"] - 4))
        x1 = min(img.width, int(card["x"] + card["w"] + 4))
        y1 = min(img.height, int(card["y"] + card["h"] + 4))
        crop = img.crop((x0, y0, x1, y1))
        tag = "BEFORE v0.5.35" if label == "before" else "AFTER v0.5.36"
        panels.append(labeled(crop, f"{tag}  {dim} {theme} rest", (255, 140, 140) if label == "before" else (140, 240, 160)))
    w = panels[0].width + panels[1].width + 12
    h = max(p.height for p in panels) + 4
    out = Image.new("RGB", (w, h), (18, 22, 28))
    out.paste(panels[0], (0, 0))
    out.paste(panels[1], (panels[0].width + 12, 0))
    # labels are above; add the resting time texts as a footer legend too
    d = ImageDraw.Draw(out)
    t_before = geo["summary"]["timeBeforeAfter"].get(card_id, {}).get("before", "").replace("今日 ", "")
    t_after = geo["summary"]["timeBeforeAfter"].get(card_id, {}).get("after", "").replace("今日 ", "")
    d.text((6, h - 18), f"rest time: before {t_before}  ->  after {t_after}", fill=(200, 210, 220), font=SMALL)
    out.save(shots / f"compare-time-{dim}-{theme}-{card_id}.png")
    print("compare-time-", dim, theme, card_id, out.size)


for dim, theme, suffix in [
    ("1440-natural", "dark", "running"),
    ("1440-natural", "light", "running"),
    ("1440-164", "dark", "running"),
    ("1440-164", "light", "running"),
    ("1024-natural", "dark", "running"),
    ("1024-natural", "light", "running"),
    ("1440-natural", "dark", "review-pending"),
    ("1440-164", "dark", "review-pending"),
    ("1440-164", "light", "review-pending"),
]:
    compose_overlay(dim, theme, suffix)

for dim, theme in [
    ("1440-natural", "dark"),
    ("1440-natural", "light"),
    ("1024-natural", "dark"),
    ("1024-natural", "light"),
    ("1440-164", "dark"),
    ("1440-164", "light"),
]:
    compose_time(dim, theme)
