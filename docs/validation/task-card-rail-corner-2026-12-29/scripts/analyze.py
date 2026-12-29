#!/usr/bin/env python3
"""色轨圆角矩阵像素断言（Pillow + numpy）。

判定逻辑：
  - with/without 只差 `.dshc-board-card::before`（display:none），所以两类截图的差 = 色轨贡献。
  - 用 rail 颜色做投影得到每像素的 rail 覆盖率 alpha ∈ [0,1]。
  - 用圆角矩形 SDF 计算像素中心到卡片外轮廓的有符号距离（正=轮廓外）。
  - 「外突像素」= 轮廓外且 alpha ≥ 0.5 的色轨像素（半覆盖以上；亚像素 AA 过渡单列）。
输出：matrix-summary.json（聚合 + 每场景）、matrix-cards.json（逐卡指标）。
"""
import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image


def parse_rgb(text):
    return tuple(int(v) for v in re.findall(r"\d+", text)[:3])


def load_rgb(path):
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)


def signed_distance(cx, cy, x0, y0, w, h, r):
    """圆角矩形 SDF：负=内部，正=外部，单位 CSS px。"""
    hx, hy = w / 2.0, h / 2.0
    qx = np.abs(cx - (x0 + hx)) - (hx - r)
    qy = np.abs(cy - (y0 + hy)) - (hy - r)
    outside = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2)
    inside = np.minimum(np.maximum(qx, qy), 0)
    return outside + inside - r


def analyze_card(with_img, without_img, card):
    x0, y0, w, h, r = card["rect"]["x"], card["rect"]["y"], card["rect"]["w"], card["rect"]["h"], card["radius"]
    H, W, _ = with_img.shape
    # ROI 只需覆盖卡片外扩 3px（色轨只会出现在左缘/卡角）。
    xa = max(0, int(math.floor(x0)) - 3)
    xb = min(W, int(math.ceil(x0 + w)) + 3)
    ya = max(0, int(math.floor(y0)) - 3)
    yb = min(H, int(math.ceil(y0 + h)) + 3)
    a = with_img[ya:yb, xa:xb]
    b = without_img[ya:yb, xa:xb]
    delta = a - b
    changed = np.max(np.abs(delta), axis=2) > 0.5
    rail = np.array(parse_rgb(card["rail"]), dtype=np.float32)
    denom = np.sum((rail - b) ** 2, axis=2)
    numer = np.sum(delta * (rail - b), axis=2)
    alpha = np.where(denom > 1e-6, numer / np.maximum(denom, 1e-6), 0.0)
    alpha = np.clip(alpha, 0.0, 1.0)
    alpha = np.where(changed, alpha, 0.0)
    xs = np.arange(xa, xb, dtype=np.float32) + 0.5
    ys = np.arange(ya, yb, dtype=np.float32) + 0.5
    cx, cy = np.meshgrid(xs, ys)
    sdf = signed_distance(cx, cy, x0, y0, w, h, r)
    # 0.01px 容差：浮点/布局舍入的边界像素（中心在几何轮廓上）不当作「外突」。
    outside = sdf > 0.01
    changed_out = changed & outside
    high = changed_out & (alpha >= 0.5)
    mid = changed_out & (alpha >= 0.2)
    low = changed_out & (alpha >= 0.1)
    any_out = changed_out & (alpha > 0.0)
    max_out_high = float(sdf[high].max()) if high.any() else 0.0
    max_out_any = float(sdf[any_out].max()) if any_out.any() else 0.0
    max_alpha_out = float(alpha[changed_out].max()) if changed_out.any() else 0.0

    # 中段左右：沿左缘的色轨积分宽度（CSS px）；卡高足够时应有 3px。
    mid_y = int(round(y0 + h / 2.0))
    if 0 <= mid_y < H:
        row = alpha[max(0, mid_y - ya), :]
        # 只看卡片左缘附近（避免把其它东西算进来）
        rail_width_mid = float(row.sum())
    else:
        rail_width_mid = 0.0
    # 直边段：去掉上下圆角区，逐行积分色轨宽度。
    straight_ya = int(math.ceil(y0 + r)) + 1
    straight_yb = int(math.floor(y0 + h - r)) - 1
    rows_alpha = alpha.sum(axis=1) if alpha.size else np.array([])
    if straight_yb >= straight_ya and rows_alpha.size > 0:
        i0 = max(0, straight_ya - ya)
        i1 = min(rows_alpha.size, straight_yb - ya + 1)
        straight = rows_alpha[i0:i1]
        straight_min = float(straight.min()) if straight.size else 0.0
        straight_max = float(straight.max()) if straight.size else 0.0
        straight_missing = int((straight < 2.5).sum())
        straight_rows = int(straight.size)
    else:
        straight_min = straight_max = 0.0
        straight_missing = straight_rows = 0
    # 上/下圆角区有可见色轨的行数（证明弧线仍然沿边接着画）。
    top_rows = int((rows_alpha[: max(0, min(rows_alpha.size, int(round(y0 + r)) - ya))] > 0.2).sum())
    bot_start = max(0, int(round(y0 + h - r)) - ya)
    bot_rows = int((rows_alpha[bot_start:] > 0.2).sum()) if rows_alpha.size > 0 else 0
    return {
        "id": card["id"], "status": card["status"], "tone": card["tone"],
        "rect": card["rect"], "radius": card["radius"],
        "changed_pixels": int(changed.sum()),
        "outside_pixels_any_alpha": int(any_out.sum()),
        "outside_pixels_alpha_ge_0_1": int(low.sum()),
        "outside_pixels_alpha_ge_0_2": int(mid.sum()),
        "outside_pixels_alpha_ge_0_5": int(high.sum()),
        "max_outward_px_alpha_ge_0_5": round(max_out_high, 4),
        "max_outward_px_any": round(max_out_any, 4),
        "max_alpha_outside": round(max_alpha_out, 4),
        "rail_width_mid": round(rail_width_mid, 3),
        "straight_rows": straight_rows,
        "straight_rows_missing": straight_missing,
        "straight_min_coverage": round(straight_min, 3),
        "straight_max_coverage": round(straight_max, 3),
        "corner_top_rows_with_rail": top_rows,
        "corner_bottom_rows_with_rail": bot_rows,
    }


def aggregate(cards):
    return {
        "cards": len(cards),
        "cards_with_external_pixel_alpha_ge_0_5": sum(1 for c in cards if c["outside_pixels_alpha_ge_0_5"] > 0),
        "outside_pixels_alpha_ge_0_5": sum(c["outside_pixels_alpha_ge_0_5"] for c in cards),
        "max_outward_px_alpha_ge_0_5": max((c["max_outward_px_alpha_ge_0_5"] for c in cards), default=0.0),
        "cards_with_external_pixel_any_alpha": sum(1 for c in cards if c["outside_pixels_any_alpha"] > 0),
        "outside_pixels_any_alpha": sum(c["outside_pixels_any_alpha"] for c in cards),
        "max_outward_px_any": max((c["max_outward_px_any"] for c in cards), default=0.0),
        "max_alpha_outside": max((c["max_alpha_outside"] for c in cards), default=0.0),
        "min_rail_width_mid": min((c["rail_width_mid"] for c in cards), default=0.0),
        "cards_with_straight_rows_missing": sum(1 for c in cards if c["straight_rows_missing"] > 0),
        "cards_without_top_corner_rail": sum(1 for c in cards if c["corner_top_rows_with_rail"] == 0),
        "cards_without_bottom_corner_rail": sum(1 for c in cards if c["corner_bottom_rows_with_rail"] == 0),
    }


def compare_geometry(before_geo, after_geo):
    keys = ("id", "status", "density", "tone", "rect", "radius", "borderColor", "background", "overflow", "clipPath", "text", "childOrder", "box")
    if len(before_geo["cards"]) != len(after_geo["cards"]):
        return {"identical": False, "reason": "card count differs"}
    for b, a in zip(before_geo["cards"], after_geo["cards"]):
        for key in keys:
            if b.get(key) != a.get(key):
                return {"identical": False, "card": b["id"], "key": key, "before": b.get(key), "after": a.get(key)}
    return {"identical": True}


def compare_screenshots(before_scenario_dir, after_scenario_dir, geo):
    """比较前后两次 with.png：只允许卡片左缘 3px 色轨带（外扩 2px）内发生变化。"""
    b = np.asarray(Image.open(before_scenario_dir / "with.png").convert("RGB"), dtype=np.int16)
    a = np.asarray(Image.open(after_scenario_dir / "with.png").convert("RGB"), dtype=np.int16)
    if a.shape != b.shape:
        return {"identical": False, "reason": f"shape {b.shape} vs {a.shape}"}
    diff = np.max(np.abs(a - b), axis=2)
    changed = diff > 0
    H, W = changed.shape
    allowed = np.zeros((H, W), dtype=bool)
    for card in geo["cards"]:
        x0, y0, w, h = card["rect"]["x"], card["rect"]["y"], card["rect"]["w"], card["rect"]["h"]
        xa = max(0, int(math.floor(x0)) - 2)
        xb = min(W, int(math.ceil(x0)) + 6)
        ya = max(0, int(math.floor(y0)) - 2)
        yb = min(H, int(math.ceil(y0 + h)) + 2)
        allowed[ya:yb, xa:xb] = True
    outside = changed & ~allowed
    outside_delta = diff[outside]
    return {
        "identical": False,
        "changed_pixels": int(changed.sum()),
        "changed_pixels_outside_rail_strips": int(outside.sum()),
        # Chrome 文字/图标抗锯齿在重复截图间有 0–7 的逐通道漂移（同构建复跑可见）；
        # 以 Δ>16 作为「可见内容变化」阈值（同构建复跑在 timeline 图标处实测最大噪声 Δ=12）。
        "changed_pixels_outside_rail_strips_delta_gt_16": int((outside_delta > 16).sum()) if outside_delta.size else 0,
        "max_channel_delta_outside_rail_strips": int(outside_delta.max()) if outside_delta.size else 0,
        "max_channel_delta": int(diff.max()) if changed.any() else 0,
        "allowed_rail_strip_pixels": int(allowed.sum()),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    before_dir = Path(args.before)
    after_dir = Path(args.after)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    before_manifest = json.loads((before_dir / "manifest.json").read_text())
    after_manifest = json.loads((after_dir / "manifest.json").read_text())
    names = [s["name"] for s in after_manifest["scenarios"]]
    before_names = {s["name"] for s in before_manifest["scenarios"]}
    assert names == [s["name"] for s in before_manifest["scenarios"]], "scenario lists differ"

    all_before_cards, all_after_cards = [], []
    per_scenario = []
    cards_detail = []
    diffs_ok = True
    geometry_all_identical = True
    geometry_mismatch = None
    for name in names:
        bdir = before_dir / "scenarios" / name
        adir = after_dir / "scenarios" / name
        bgeo = json.loads((bdir / "geometry.json").read_text())
        ageo = json.loads((adir / "geometry.json").read_text())
        scenario = ageo["scenario"]
        b_img = load_rgb(bdir / "with.png")
        b_wo = load_rgb(bdir / "without.png")
        a_img = load_rgb(adir / "with.png")
        a_wo = load_rgb(adir / "without.png")
        b_cards = [analyze_card(b_img, b_wo, c) for c in bgeo["cards"]]
        a_cards = [analyze_card(a_img, a_wo, c) for c in ageo["cards"]]
        for c in b_cards:
            c["scenario"] = name
            c["build"] = "before"
        for c in a_cards:
            c["scenario"] = name
            c["build"] = "after"
        all_before_cards.extend(b_cards)
        all_after_cards.extend(a_cards)
        cards_detail.extend(b_cards)
        cards_detail.extend(a_cards)
        gcmp = compare_geometry(bgeo, ageo)
        scr = compare_screenshots(bdir, adir, ageo)
        if not gcmp["identical"]:
            geometry_all_identical = False
            geometry_mismatch = {"scenario": name, **gcmp}
        if scr.get("identical", False) is not True and scr.get("changed_pixels_outside_rail_strips_delta_gt_16", 1) != 0:
            diffs_ok = False
        per_scenario.append({
            "name": name, "theme": scenario["theme"], "density": scenario["density"], "mode": scenario["mode"],
            "cardWidth": scenario.get("cardWidth"), "viewportWidth": scenario["viewportWidth"],
            "cards": len(a_cards),
            "before": aggregate(b_cards), "after": aggregate(a_cards),
            "geometry_identical": gcmp["identical"], "before_after_screenshot": scr,
        })
        print(f"{name:40s} before outside(a>=.5)={sum(c['outside_pixels_alpha_ge_0_5'] for c in b_cards):4d} maxOut={max(c['max_outward_px_alpha_ge_0_5'] for c in b_cards):.2f} | after outside(a>=.5)={sum(c['outside_pixels_alpha_ge_0_5'] for c in a_cards):2d} maxOut={max(c['max_outward_px_alpha_ge_0_5'] for c in a_cards):.2f} | geoEq={gcmp['identical']} shotDiffOutside={scr.get('changed_pixels_outside_rail_strips')}")

    summary = {
        "generated_at": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "scenarios": len(names),
        "before": aggregate(all_before_cards),
        "after": aggregate(all_after_cards),
        "before_after": {
            "geometry_and_content_identical": geometry_all_identical,
            "geometry_mismatch": geometry_mismatch,
            "screenshot_diff_only_in_rail_strips_above_render_noise": diffs_ok,
            "total_changed_pixels": sum(s["before_after_screenshot"].get("changed_pixels", 0) for s in per_scenario),
            "total_changed_pixels_outside_rail_strips_strict": sum(s["before_after_screenshot"].get("changed_pixels_outside_rail_strips", 0) for s in per_scenario),
            "total_changed_pixels_outside_rail_strips_delta_gt_16": sum(s["before_after_screenshot"].get("changed_pixels_outside_rail_strips_delta_gt_16", 0) for s in per_scenario),
            "max_channel_delta_outside_rail_strips": max((s["before_after_screenshot"].get("max_channel_delta_outside_rail_strips", 0) for s in per_scenario), default=0),
            "scenarios": len(per_scenario),
        },
        "per_scenario": per_scenario,
        "dimensions": {
            "themes": sorted({s["theme"] for s in per_scenario}),
            "densities": sorted({s["density"] for s in per_scenario}),
            "modes": sorted({s["mode"] for s in per_scenario}),
            "forced_card_widths": sorted({s["cardWidth"] for s in per_scenario if s["cardWidth"]}),
            "natural_viewports": sorted({s["viewportWidth"] for s in per_scenario if s["mode"] == "natural"}),
            "statuses": sorted({c["status"] for c in all_after_cards}),
            "tones": sorted({str(c["tone"]) for c in all_after_cards}),
        },
    }
    (out_dir / "matrix-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    (out_dir / "matrix-cards.json").write_text(json.dumps(cards_detail, ensure_ascii=False, indent=2) + "\n")
    print("\nSUMMARY before:", json.dumps(summary["before"], ensure_ascii=False))
    print("SUMMARY after: ", json.dumps(summary["after"], ensure_ascii=False))
    print("before_after:", json.dumps(summary["before_after"], ensure_ascii=False))
    print("dimensions:", json.dumps(summary["dimensions"], ensure_ascii=False))


if __name__ == "__main__":
    main()
