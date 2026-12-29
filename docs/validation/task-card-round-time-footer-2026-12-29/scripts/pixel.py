#!/usr/bin/env python3
"""v0.5.36 操作条 overlay 的像素级断言（before vs after，4x 放大截图）。

每个 zoom 场景有四张同 clip 截图：
  - zoom-*.png            真实 hover 画面（图标 + 渐变）
  - zoom-*-noaction.png   注入 opacity:0 隐藏操作条（对照）
  - zoom-*-paint.png      测试态：把操作条背景染成洋红，像素 bbox = 操作条 border box
  - 由 pixel.py 对 paint 图求洋红像素 bbox → 换回 CSS 像素 → 与 geometry.json 的
    footer 内容盒右缘 / 内容区中线比较（after 应 0 偏差；before 记录旧偏移）。
  - 对 normal - noaction 的 diff bbox 作为「实际绘制墨迹」记录在案。
输出 evidence/pixel.json。
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
root = here.parent
geo = json.loads((root / "evidence/geometry.json").read_text())
report = {"checks": {"pass": 0, "fail": 0}, "failures": [], "pairs": {}}


def round2(n):
    return round(float(n) * 100) / 100


def record(name, ok, detail=""):
    report["checks"]["pass" if ok else "fail"] += 1
    if not ok and len(report["failures"]) < 80:
        report["failures"].append({"check": name, "detail": detail})


for case_id, data in geo["cases"].items():
    zoom = data.get("zoom")
    if not zoom:
        continue
    for suffix in ("running", "review-pending"):
        z = zoom.get(suffix)
        if z is None:
            continue
        clip = z["clip"]
        scale = clip["scale"]
        with_path = root / "shots" / Path(z["file"]).name
        base = with_path.with_name(with_path.stem)
        no_path = base.with_name(base.name + "-noaction.png")
        paint_path = base.with_name(base.name + "-paint.png")
        if not with_path.exists() or not no_path.exists() or not paint_path.exists():
            continue
        normal = np.asarray(Image.open(with_path).convert("RGB")).astype(np.int16)
        noaction = np.asarray(Image.open(no_path).convert("RGB")).astype(np.int16)
        paint = np.asarray(Image.open(paint_path).convert("RGB")).astype(np.int16)
        diff = np.max(np.abs(normal - noaction), axis=2)
        iy, ix = np.where(diff > 8)
        magenta = (paint[:, :, 0] > 180) & (paint[:, :, 2] > 180) & (paint[:, :, 1] < 150)
        py, px = np.where(magenta)
        entry = {
            "label": data["label"],
            "case": case_id,
            "suffix": suffix,
            "size": [int(normal.shape[1]), int(normal.shape[0])],
            "inkDiffPixels": int(len(ix)),
            "paintPixels": int(len(px)),
            "scale": scale,
        }
        if len(px) == 0:
            record(f"{case_id} {suffix} paint-probe action box non-empty", False, "0 magenta pixels")
            report["pairs"][f"{case_id}:{suffix}"] = entry
            continue
        left = clip["x"] + px.min() / scale
        right = clip["x"] + (px.max() + 1) / scale
        top = clip["y"] + py.min() / scale
        bottom = clip["y"] + (py.max() + 1) / scale
        foot = z["foot"]
        content_center = foot["top"] + 1 + 8 + (foot["h"] - 1 - 8) / 2
        entry.update(
            {
                "actionBoxPixelCSS": {
                    "left": round2(left),
                    "right": round2(right),
                    "top": round2(top),
                    "bottom": round2(bottom),
                    "centerY": round2((top + bottom) / 2),
                    "width": round2(right - left),
                    "height": round2(bottom - top),
                },
                "domActionBox": z["actions"],
                "footLeft": foot["left"],
                "footRight": round2(foot["right"]),
                "contentCenterY": round2(content_center),
                "rightError": round2(right - foot["right"]),
                "centerError": round2((top + bottom) / 2 - content_center),
            }
        )
        if len(ix) > 0:
            entry["inkBBoxCSS"] = {
                "left": round2(clip["x"] + ix.min() / scale),
                "right": round2(clip["x"] + (ix.max() + 1) / scale),
                "top": round2(clip["y"] + iy.min() / scale),
                "bottom": round2(clip["y"] + (iy.max() + 1) / scale),
            }
            entry["inkInsideActionBox"] = bool(
                entry["inkBBoxCSS"]["left"] >= left - 1
                and entry["inkBBoxCSS"]["right"] <= right + 1
                and entry["inkBBoxCSS"]["top"] >= top - 1
                and entry["inkBBoxCSS"]["bottom"] <= bottom + 1
            )
        report["pairs"][f"{case_id}:{suffix}"] = entry
        if data["label"] == "after":
            record(f"{case_id} {suffix} pixel action box right = footer right (±0.75px)", abs(entry["rightError"]) <= 0.75, f"{entry['rightError']}")
            record(f"{case_id} {suffix} pixel action box center = footer content center (±0.75px)", abs(entry["centerError"]) <= 0.75, f"{entry['centerError']}")
            record(f"{case_id} {suffix} pixel action box inside footer horizontally", left >= foot["left"] - 1.0 and right <= foot["right"] + 1.0, f"left={round2(left)} footLeft={foot['left']}")
            record(f"{case_id} {suffix} pixel action box not clipped at card bottom", bottom <= z["card"]["y"] + z["card"]["h"] - 0.5, f"bottom={round2(bottom)} cardBottom={z['card']['y'] + z['card']['h']}")
            record(f"{case_id} {suffix} pixel ink inside painted action box", entry.get("inkInsideActionBox") is True, "")
        else:
            record(f"{case_id} {suffix} before pixel box has old offset", abs(entry["rightError"]) > 0.75 or abs(entry["centerError"]) > 0.75, f"{entry['rightError']}/{entry['centerError']}")


after_pairs = [p for p in report["pairs"].values() if p["label"] == "after" and "rightError" in p]
before_pairs = [p for p in report["pairs"].values() if p["label"] == "before" and "rightError" in p]
report["summary"] = {
    "pairs": len(report["pairs"]),
    "afterMaxAbsRightError": round2(max((abs(p["rightError"]) for p in after_pairs), default=0)),
    "afterMaxAbsCenterError": round2(max((abs(p["centerError"]) for p in after_pairs), default=0)),
    "beforeRightErrors": sorted(set(p["rightError"] for p in before_pairs)),
    "beforeCenterErrors": sorted(set(p["centerError"] for p in before_pairs)),
}
(root / "evidence/pixel.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
print(f"pixel: {report['checks']['pass']}/{report['checks']['pass'] + report['checks']['fail']} checks passed")
if report["checks"]["fail"] > 0:
    for failure in report["failures"][:30]:
        print(" -", json.dumps(failure, ensure_ascii=False))
    raise SystemExit(1)
