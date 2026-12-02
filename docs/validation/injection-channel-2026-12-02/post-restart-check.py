#!/usr/bin/env python3
"""DSH 重启后自动核对 dsh-commander v0.2.12 注入通道。

用法：post-restart-check.py <commander-port> [validation-dir]
只读 + 一次 `injection=dispatch-confirm` 探针（取消一个不存在的验证任务，不改真实任务）；
结果写 validation-dir/post-restart-check.json 与 restart-smoke.log。
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.request

PORT = sys.argv[1] if len(sys.argv) > 1 else ""
DIR = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parent)
HOME = pathlib.Path(os.path.expanduser("~"))
PKG = HOME / ".dsh/profiles/desktop/node_modules/dsh-commander"
BASE = f"http://127.0.0.1:{PORT}"
REQUEST_ID = "req_inj_restart_20261202"
TEXT = "[dispatch-confirm] 取消\ndecisionId=dec_verify_restart_20261202 taskId=task_verify_restart_20261202"


def log(line: str) -> None:
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    with (DIR / "restart-smoke.log").open("a", encoding="utf-8") as fh:
        fh.write(f"[post-check] {stamp} {line}\n")


def http_json(path: str, body: dict | None = None) -> tuple[int, dict]:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method="POST" if body is not None else "GET",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read().decode("utf-8", "replace")
            return response.status, json.loads(raw) if raw else {}
    except Exception as error:  # noqa: BLE001 - report, don't crash the restart job
        return 0, {"error": str(error)}


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_session_events(session_id: str) -> list[dict]:
    candidates = glob.glob(str(HOME / ".dsh/sessions/*" / session_id / "session.v4.jsonl.zstd"))
    if not candidates:
        return []
    try:
        raw = subprocess.check_output(["zstd", "-dc", candidates[0]], stderr=subprocess.DEVNULL)
    except Exception as error:  # noqa: BLE001
        log(f"read session failed: {error}")
        return []
    events = []
    for line in raw.decode("utf-8", "replace").splitlines():
        try:
            events.append(json.loads(line))
        except Exception:  # noqa: BLE001
            continue
    return events


def main() -> int:
    result: dict[str, object] = {"ok": False, "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    status, health = http_json("/commander/health")
    result["health"] = {"status": status, "body": health}
    log(f"health {status} {health}")
    if status != 200 or health.get("ok") is not True:
        (DIR / "post-restart-check.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return 1

    version = json.loads((PKG / "package.json").read_text(encoding="utf-8"))["version"]
    result["installedVersion"] = version
    result["artifacts"] = {
        name: sha256(PKG / rel)
        for name, rel in {
            "window.js": "lib/window.js",
            "client.js": "lib/client.js",
            "nativeShell": "native/dist/darwin-arm64/dsh-commander-shell",
        }.items()
    }
    log(f"installed {version} artifacts={result['artifacts']}")

    _, state = http_json("/commander/state")
    session_id = str((state.get("binding") or {}).get("sessionId") or "")
    result["bindingSessionId"] = session_id
    result["dispatchConfirmUserMessagesBefore"] = sum(
        1 for message in state.get("messages") or [] if str(message.get("text") or "").startswith("[dispatch-confirm]")
    )
    log(f"binding session={session_id}")

    inject_status, inject_body = http_json(
        "/commander/message",
        {"text": TEXT, "requestId": REQUEST_ID, "injection": "dispatch-confirm"},
    )
    result["injectResponse"] = {"status": inject_status, "body": inject_body}
    log(f"inject status={inject_status} body={inject_body}")
    if inject_status != 200:
        result["error"] = "injection POST failed"
        (DIR / "post-restart-check.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return 1

    time.sleep(6)
    events = read_session_events(session_id) if session_id else []
    injections = [
        event
        for event in events
        if event.get("type") == "user/message"
        and isinstance(event.get("data"), dict)
        and str((event["data"].get("source") or {}).get("kind") or "") == "commander-dispatch-confirm"
        and str((event["data"].get("source") or {}).get("requestId") or "") == REQUEST_ID
    ]
    injection = injections[-1] if injections else None
    result["injectedEvent"] = {
        "found": injection is not None,
        "source": (injection or {}).get("data", {}).get("source"),
        "text": "".join(
            str(block.get("text") or "")
            for block in ((injection or {}).get("data", {}).get("content") or [])
            if isinstance(block, dict)
        ),
    }
    # 只统计本次 requestId 之后出现的 [dispatch-confirm] 用户消息（历史消息允许存在）。
    injection_seq = int((injection or {}).get("seq") or 0)
    new_user_bubbles = [
        event
        for event in events
        if event.get("type") == "user/message"
        and int(event.get("seq") or 0) >= injection_seq
        and isinstance(event.get("data"), dict)
        and str((event["data"].get("source") or {}).get("kind") or "") == "user"
        and "[dispatch-confirm]" in "".join(
            str(block.get("text") or "")
            for block in (event["data"].get("content") or [])
            if isinstance(block, dict)
        )
    ]
    result["newDispatchConfirmUserMessages"] = len(new_user_bubbles)
    injected_source = result["injectedEvent"].get("source") or {}
    result["turnEvidence"] = [
        {"seq": event.get("seq"), "type": event.get("type"), "turn": (event.get("data") or {}).get("turn")}
        for event in events
        if int(event.get("seq") or 0) >= injection_seq
        and event.get("type") in {"agent/inbox/spliced", "turn/start", "assistant/message", "turn/end", "tool/call", "tool/result"}
    ][:20]
    result["ok"] = (
        injection is not None
        and result["newDispatchConfirmUserMessages"] == 0
        and injected_source.get("kind") == "commander-dispatch-confirm"
    )
    log(f"injection found={injection is not None} newUserBubbles={result['newDispatchConfirmUserMessages']} ok={result['ok']}")
    (DIR / "post-restart-check.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
