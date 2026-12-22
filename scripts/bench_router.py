"""Benchmark A — call the Mayson Router directly, the way JARVIS does.

Reads the same env file and the same model id the backend resolves, then
measures connection, headers, first token and total time for 10 identical
requests. Prints no secrets.
"""

from __future__ import annotations

import http.client
import json
import re
import socket
import ssl
import statistics
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent


def read_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for name in (".env", ".env.local"):
        path = ROOT / name
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def read_benchmark_model() -> str:
    """The model the backend actually resolves (override, else default)."""
    env = read_env()
    override = env.get("MAYSON_ROUTER_MODEL_OVERRIDE", "").strip()
    if override and not re.fullmatch(r"(off|none|auto|false|0)", override, re.I):
        return override
    source = (ROOT / "lib" / "assistant" / "router.ts").read_text(encoding="utf-8")
    match = re.search(r'const BENCHMARK_MODEL\s*=\s*"([^"]+)"', source)
    if match:
        return match.group(1)
    return env.get("MAYSON_ROUTER_DEFAULT_MODEL", "").strip()


def base_url(env: dict[str, str]) -> str:
    raw = env.get("MAYSON_ROUTER_BASE_URL", "").strip().rstrip("/")
    if not raw:
        source = (ROOT / "lib" / "assistant" / "router.ts").read_text(encoding="utf-8")
        match = re.search(r'const FALLBACK_BASE_URL\s*=\s*"([^"]+)"', source)
        raw = (match.group(1) if match else "").rstrip("/")
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    return raw


SYSTEM_PROMPT = (
    "You are a helpful assistant. Answer in one short plain sentence."
)
USER_MESSAGE = "In one sentence, what is the capital of Japan?"


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return float("nan")
    ordered = sorted(values)
    k = max(0, min(len(ordered) - 1, round((pct / 100) * (len(ordered) - 1))))
    return ordered[k]


def run_once(
    url: str, api_key: str, model: str, timeout: float = 60.0
) -> dict[str, object]:
    parsed = urlparse(url)
    host = parsed.hostname or ""
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    path = (parsed.path.rstrip("/") or "") + "/chat/completions"

    payload = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": USER_MESSAGE},
            ],
            "temperature": 0.4,
            "max_tokens": 200,
            "stream": True,
        }
    )

    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "Authorization": f"Bearer {api_key}",
        "Content-Length": str(len(payload.encode())),
    }

    result: dict[str, object] = {"ok": False}

    started = time.perf_counter()
    conn: http.client.HTTPConnection | None = None
    try:
        # ---- connect ----
        t0 = time.perf_counter()
        if parsed.scheme == "https":
            conn = http.client.HTTPSConnection(
                host, port, timeout=timeout, context=ssl.create_default_context()
            )
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.connect()
        connected = time.perf_counter()
        result["connect_ms"] = (connected - t0) * 1000

        # ---- send + response headers ----
        conn.request("POST", path, body=payload.encode(), headers=headers)
        resp = conn.getresponse()
        headers_at = time.perf_counter()
        result["ttfb_headers_ms"] = (headers_at - connected) * 1000
        result["status"] = resp.status

        # Header metadata the router exposes, if any.
        for name in (
            "x-request-id",
            "request-id",
            "x-ratelimit-remaining",
            "x-mayson-request-id",
            "server",
            "cf-ray",
            "x-envoy-upstream-service-time",
            "x-upstream-latency",
        ):
            value = resp.getheader(name)
            if value:
                result.setdefault("headers", {})[name] = value

        if resp.status != 200:
            body = resp.read(2000).decode("utf-8", "replace")
            result["error_body"] = body[:400]
            result["total_ms"] = (time.perf_counter() - started) * 1000
            return result

        # ---- stream ----
        first_token_at = None
        tokens: list[str] = []
        chunk_times: list[float] = []
        buffer = ""

        while True:
            chunk = resp.read1(4096) if hasattr(resp, "read1") else resp.read(1)
            if not chunk:
                break
            now = time.perf_counter()
            chunk_times.append((now - headers_at) * 1000)
            buffer += chunk.decode("utf-8", "replace")

            while "\n" in buffer:
                line, buffer = buffer.split("\n", 1)
                line = line.strip()
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    continue
                try:
                    parsed_chunk = json.loads(data)
                except json.JSONDecodeError:
                    continue

                if "error" in parsed_chunk:
                    result["stream_error"] = str(parsed_chunk["error"])[:300]
                    continue

                if parsed_chunk.get("model"):
                    result["model_reported"] = parsed_chunk["model"]
                for key in ("id", "provider", "usage"):
                    if key in parsed_chunk and key not in result:
                        result[key] = parsed_chunk[key]

                choices = parsed_chunk.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                content = delta.get("content")
                if isinstance(content, str) and content:
                    if first_token_at is None:
                        first_token_at = now
                    tokens.append(content)

        finished = time.perf_counter()
        result["ok"] = bool(tokens)
        result["text"] = "".join(tokens)[:200]
        result["token_chunks"] = len(tokens)
        result["total_ms"] = (finished - started) * 1000
        result["generation_ms"] = (finished - (first_token_at or headers_at)) * 1000
        if first_token_at:
            result["first_token_ms"] = (first_token_at - started) * 1000
            result["first_token_after_headers_ms"] = (first_token_at - headers_at) * 1000
        if chunk_times:
            result["first_byte_after_headers_ms"] = chunk_times[0]
    except (socket.timeout, TimeoutError):
        result["error"] = "timeout"
        result["total_ms"] = (time.perf_counter() - started) * 1000
    except Exception as exc:  # noqa: BLE001
        result["error"] = f"{type(exc).__name__}: {exc}"
        result["total_ms"] = (time.perf_counter() - started) * 1000
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:  # noqa: BLE001
                pass

    return result


def summarize(values: list[float]) -> dict[str, float]:
    if not values:
        return {"median": float("nan"), "p90": float("nan"), "max": float("nan")}
    return {
        "median": round(statistics.median(values), 1),
        "p90": round(percentile(values, 90), 1),
        "max": round(max(values), 1),
    }


def main() -> int:
    env = read_env()
    api_key = env.get("MAYSON_ROUTER_API_KEY", "").strip()
    if not api_key:
        print("no router key configured")
        return 1

    url = base_url(env)
    model = read_benchmark_model()
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 10

    print(f"base_url={url}")
    print(f"model={model}")
    print(f"runs={runs}")
    print()

    results = []
    for i in range(1, runs + 1):
        r = run_once(url, api_key, model)
        results.append(r)
        print(
            f"run {i:2d} ok={r.get('ok')} status={r.get('status')} "
            f"connect={r.get('connect_ms', float('nan')):.0f}ms "
            f"headers={r.get('ttfb_headers_ms', float('nan')):.0f}ms "
            f"first_token={r.get('first_token_ms', float('nan')):.0f}ms "
            f"total={r.get('total_ms', float('nan')):.0f}ms"
            + (f" model={r.get('model_reported')}" if r.get("model_reported") else "")
            + (f" error={r.get('error')}" if r.get("error") else "")
        )
        time.sleep(0.5)

    ok = [r for r in results if r.get("ok")]
    print()
    print(f"succeeded {len(ok)}/{runs}")
    for field in (
        "connect_ms",
        "ttfb_headers_ms",
        "first_token_ms",
        "first_token_after_headers_ms",
        "generation_ms",
        "total_ms",
    ):
        values = [float(r[field]) for r in ok if r.get(field) is not None]
        if values:
            s = summarize(values)
            print(f"{field:30s} median={s['median']:>8} p90={s['p90']:>8} max={s['max']:>8}")

    models = {r.get("model_reported") for r in results if r.get("model_reported")}
    if models:
        print(f"models_reported={sorted(models)}")

    request_ids = {
        r.get("id") for r in results if r.get("id")
    }
    if request_ids:
        print(f"sample_request_ids={sorted(request_ids)[:3]}")

    header_samples = [r["headers"] for r in results if r.get("headers")]
    if header_samples:
        print(f"response_headers_sample={header_samples[0]}")

    print(f"sample_text={ok[0].get('text') if ok else None}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
