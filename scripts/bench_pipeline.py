"""Benchmark B — the identical request through the JARVIS backend.

Measures: client-observed time to first streamed token, the backend's own
reported first-token time and server time, and the gap between the two (the
backend's processing overhead).
"""

from __future__ import annotations

import http.client
import json
import statistics
import time
from urllib.parse import urlparse

import sys

HOST = "127.0.0.1"
PORT = 3000
PATH = "/api/assistant/stream"
USER_MESSAGE = "In one sentence, what is the capital of Japan?"


def percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, round((pct / 100) * (len(ordered) - 1))))
    return ordered[k]


def run_once(conn: http.client.HTTPConnection, reuse: bool) -> dict[str, object]:
    payload = json.dumps(
        {
            "messages": [{"role": "user", "content": USER_MESSAGE}],
            "voice": False,
        }
    )
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Content-Length": str(len(payload.encode())),
    }

    result: dict[str, object] = {"ok": False}
    started = time.perf_counter()
    first_byte = None
    first_token = None
    marks: dict[str, int] = {}
    done_payload: dict[str, object] = {}
    buffer = ""
    text = ""

    try:
        if not reuse:
            conn.connect()
        conn.request("POST", PATH, body=payload.encode(), headers=headers)
        resp = conn.getresponse()
        result["status"] = resp.status
        headers_at = time.perf_counter()
        result["ttfb_headers_ms"] = (headers_at - started) * 1000

        if resp.status != 200:
            result["error_body"] = resp.read(2000).decode("utf-8", "replace")[:300]
            return result

        while True:
            chunk = resp.read1(4096) if hasattr(resp, "read1") else resp.read(1)
            if not chunk:
                break
            now = time.perf_counter()
            if first_byte is None:
                first_byte = now
            buffer += chunk.decode("utf-8", "replace")

            while "\n" in buffer:
                line, buffer = buffer.split("\n", 1)
                line = line.strip()
                if not line:
                    continue
                try:
                    frame = json.loads(line)
                except json.JSONDecodeError:
                    continue
                event = frame.get("event")
                data = frame.get("data") or {}
                if event == "mark":
                    marks[data.get("name", "?")] = data.get("at", 0)
                elif event == "token":
                    if first_token is None:
                        first_token = now
                    text += data.get("text", "")
                elif event == "done":
                    done_payload = data
                elif event == "error":
                    result["stream_error"] = data

        finished = time.perf_counter()
        result["ok"] = bool(text)
        result["text"] = text[:200]
        result["total_ms"] = (finished - started) * 1000
        result["first_byte_ms"] = (first_byte - started) * 1000 if first_byte else None
        result["first_token_ms"] = (
            (first_token - started) * 1000 if first_token else None
        )
        result["server_first_token_ms"] = (
            done_payload.get("firstTokenAt", 0) - started * 1000
            if done_payload.get("firstTokenAt")
            else None
        )
        result["server_ms"] = done_payload.get("serverMs")
        result["model"] = done_payload.get("model")
        result["marks"] = marks
    except Exception as exc:  # noqa: BLE001
        result["error"] = f"{type(exc).__name__}: {exc}"
        result["total_ms"] = (time.perf_counter() - started) * 1000
    finally:
        if not reuse:
            conn.close()

    return result


def main() -> int:
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    reuse = "--reuse" in sys.argv

    conn = http.client.HTTPConnection(HOST, PORT, timeout=90)
    results = []
    for i in range(1, runs + 1):
        r = run_once(conn, reuse)
        results.append(r)
        print(
            f"run {i:2d} ok={r.get('ok')} status={r.get('status')} "
            f"headers={r.get('ttfb_headers_ms', float('nan')):.0f}ms "
            f"first_byte={r.get('first_byte_ms') or float('nan'):.0f}ms "
            f"first_token={r.get('first_token_ms') or float('nan'):.0f}ms "
            f"total={r.get('total_ms', float('nan')):.0f}ms "
            f"serverMs={r.get('server_ms')} model={r.get('model')}"
            + (f" error={r.get('error')}" if r.get("error") else "")
            + (f" stream_error={r.get('stream_error')}" if r.get("stream_error") else "")
        )
        time.sleep(0.5)

    ok = [r for r in results if r.get("ok")]
    print()
    print(f"succeeded {len(ok)}/{runs} (connection reuse={reuse})")
    for field in ("ttfb_headers_ms", "first_byte_ms", "first_token_ms", "total_ms"):
        values = [float(r[field]) for r in ok if r.get(field) is not None]
        if values:
            print(
                f"{field:22s} median={statistics.median(values):8.1f} "
                f"p90={percentile(values, 90):8.1f} max={max(values):8.1f}"
            )
    servers = [float(r["server_ms"]) for r in ok if r.get("server_ms")]
    if servers:
        print(f"server_ms (backend-reported) median={statistics.median(servers):.1f}")

    if ok:
        marks = ok[0].get("marks") or {}
        if marks:
            base = min(marks.values())
            print(
                "marks(relative ms)="
                + str({k: v - base for k, v in sorted(marks.items(), key=lambda kv: kv[1])})
            )
        print(f"sample_text={ok[0].get('text')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
