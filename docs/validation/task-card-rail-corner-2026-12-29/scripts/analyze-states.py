#!/usr/bin/env python3
"""交互/选择态像素断言：复用 analyze.py 的色轨/圆角 SDF 指标。"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from analyze import analyze_card, load_rgb, aggregate, compare_screenshots  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    before_dir, after_dir, out_dir = Path(args.before), Path(args.after), Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    bm = json.loads((before_dir / "manifest.json").read_text())
    am = json.loads((after_dir / "manifest.json").read_text())
    names = [s["name"] for s in am["states"]]
    assert names == [s["name"] for s in bm["states"]], "state lists differ"
    all_b, all_a = [], []
    per_state = []
    geometry_ok = True
    geometry_mismatch = None
    screenshot_ok = True
    screenshot_details = []
    for name in names:
        bdir, adir = before_dir / "states" / name, after_dir / "states" / name
        bg = json.loads((bdir / "geometry.json").read_text())
        ag = json.loads((adir / "geometry.json").read_text())
        b_img, b_wo = load_rgb(bdir / "with.png"), load_rgb(bdir / "without.png")
        a_img, a_wo = load_rgb(adir / "with.png"), load_rgb(adir / "without.png")
        bc = [analyze_card(b_img, b_wo, c) for c in bg["cards"]]
        ac = [analyze_card(a_img, a_wo, c) for c in ag["cards"]]
        for c in bc:
            c["scenario"] = name; c["build"] = "before"
        for c in ac:
            c["scenario"] = name; c["build"] = "after"
        all_b.extend(bc); all_a.extend(ac)
        # 几何/内容一致（不计 before/rail/attrs/flags/actions 这些预期差异外的东西）
        keys = ("id", "status", "density", "tone", "rect", "radius", "borderColor", "background", "overflow", "clipPath", "maskImage", "text", "childOrder", "box")
        for bcard, acard in zip(bg["cards"], ag["cards"]):
            for key in keys:
                if bcard.get(key) != acard.get(key):
                    geometry_ok = False
                    geometry_mismatch = {"state": name, "card": bcard["id"], "key": key, "before": bcard.get(key), "after": acard.get(key)}
        scr = compare_screenshots(bdir, adir, ag)
        if scr.get("changed_pixels_outside_rail_strips_delta_gt_16", 1) != 0:
            screenshot_ok = False
        screenshot_details.append({"state": name, "changed_pixels": scr.get("changed_pixels", 0), "outside_delta_gt_8": scr.get("changed_pixels_outside_rail_strips_delta_gt_16"), "max_delta_outside": scr.get("max_channel_delta_outside_rail_strips")})
        target = next(c for c in ag["cards"] if c["id"] == ag["target"])
        btarget = next(c for c in bg["cards"] if c["id"] == bg["target"])
        per_state.append({
            "name": name, "theme": ag["theme"], "widthMode": ag["widthMode"], "state": ag["state"],
            "before": aggregate(bc), "after": aggregate(ac),
            "target_after": next(c for c in ac if c["id"] == target["id"]),
            "target_flags": target["flags"], "target_attrs": target["attrs"],
            "target_actions": target["actions"], "target_actions_before": btarget["actions"],
            "target_actions_equal_before_after": target["actions"] == btarget["actions"],
            "card_not_clipped_after": all(c["overflow"] == "visible" and c["clipPath"] == "none" and c["maskImage"] == "none" for c in ag["cards"]),
            "before_after_screenshot": scr,
        })
        print(f"{name:36s} before out>={sum(c['outside_pixels_alpha_ge_0_5'] for c in bc):4d} after out>={sum(c['outside_pixels_alpha_ge_0_5'] for c in ac):2d} geoFieldsEq={geometry_ok} targetFlags={target['flags']} actions={target['actions']['opacity']}")

    summary = {
        "states": len(names),
        "before": aggregate(all_b),
        "after": aggregate(all_a),
        "before_after": {
            "geometry_and_content_identical": geometry_ok,
            "geometry_mismatch": geometry_mismatch,
            "screenshot_diff_only_in_rail_strips_above_render_noise": screenshot_ok,
            "screenshots": screenshot_details,
        },
        "all_after_cards_unclipped": all(p["card_not_clipped_after"] for p in per_state),
        "all_target_actions_equal_before_after": all(p["target_actions_equal_before_after"] for p in per_state),
        "hover_focus_action_rows_visible": [
            {"state": p["name"], "opacity": p["target_actions"]["opacity"], "pointerEvents": p["target_actions"]["pointerEvents"], "count": p["target_actions"]["count"]}
            for p in per_state if p["state"] in ("hover", "focus")
        ],
        "per_state": per_state,
    }
    (out_dir / "states-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    print("states before:", json.dumps(summary["before"], ensure_ascii=False))
    print("states after: ", json.dumps(summary["after"], ensure_ascii=False))
    print("before_after:", json.dumps({k: v for k, v in summary["before_after"].items() if k != "screenshots"}, ensure_ascii=False))
    print("all_after_cards_unclipped:", summary["all_after_cards_unclipped"])
    print("all_target_actions_equal_before_after:", summary["all_target_actions_equal_before_after"])
    print("hover/focus action rows:", json.dumps(summary["hover_focus_action_rows_visible"], ensure_ascii=False)[:600])


if __name__ == "__main__":
    main()
