"""Isolates the difference between Benchmark A and B.

Three variants of the same direct call:
  1. minimal prompt, fresh connection   (Benchmark A baseline)
  2. JARVIS's real system prompt, fresh connection  (prompt cost)
  3. JARVIS's real system prompt, reused connection (connection cost)
"""

from __future__ import annotations

import http.client
import json
import re
import ssl
import statistics
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys_path_added = False

import sys

sys.path.insert(0, str(ROOT / "scripts"))
from bench_router import base_url, read_benchmark_model, read_env  # noqa: E402

USER_MESSAGE = "In one sentence, what is the capital of Japan?"
MINIMAL_PROMPT = "You are a helpful assistant. Answer in one short plain sentence."


def jarvis_system_prompt() -> str:
    """The exact prompt the backend sends, read from source."""
    source = (ROOT / "lib" / "assistant" / "prompt.ts").read_text(encoding="utf-8")
    block = source.split("SYSTEM_PROMPT = [", 1)[1].split("].join", 1)[0]
    parts = re.findall(r'"((?:[^"\\]|\\.)*)"', block)
    return " ".join(p.encode().decode("unicode_escape") for p in parts)


def measure(
    url: str,
    api_key: str,
    model: str,
    system_prompt: str,
    conn: http.client.HTTPConnection | None,
    reuse: bool,
    runs: int,
    label: str,
) -> None:
    parsed = urlparse(url)
    path = (parsed.path.rstrip("/") or "") + "/chat/completions"
    payload = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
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

    first_tokens: list[float] = []
    headers_ms: list[float] = []
    totals: list[float] = []

    for i in range(runs):
        started = time.perf_counter()
        active = conn
        if not reuse or active is None:
            if parsed.scheme == "https":
                active = http.client.HTTPSConnection(
                    parsed.hostname or "",
                    parsed.port or 443,
                    timeout=90,
                    context=ssl.create_default_context(),
                )
            else:
                active = http.client.HTTPConnection(
                    parsed.hostname or "", parsed.port or 80, timeout=90
                )
            active.connect()

        try:
            active.request("POST", path, body=payload.encode(), headers=headers)
            resp = active.getresponse()
            headers_at = time.perf_counter()
            headers_ms.append((headers_at - started) * 1000)

            if resp.status != 200:
                print(f"  {label} run {i+1}: status {resp.status}")
                resp.read(1000)
                continue

            first_at = None
            buffer = ""
            while True:
                chunk = resp.read1(4096) if hasattr(resp, "read1") else resp.read(1)
                if not chunk:
                    break
                now = time.perf_counter()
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
                        chunk_obj = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    choices = chunk_obj.get("choices") or []
                    if choices and (choices[0].get("delta") or {}).get("content"):
                        if first_at is None:
                            first_at = now
            if first_at:
                first_tokens.append((first_at - started) * 1000)
                totals.append((time.perf_counter() - started) * 1000)
        finally:
            if not reuse:
                active.close()
        time.sleep(0.4)

    if first_tokens:
        print(
            f"{label:38s} prompt_chars={len(system_prompt):4d} "
            f"headers_median={statistics.median(headers_ms):7.1f}ms "
            f"first_token_median={statistics.median(first_tokens):7.1f}ms "
            f"total_median={statistics.median(totals):7.1f}ms "
            f"(n={len(first_tokens)})"
        )
    else:
        print(f"{label}: no successful runs")


def main() -> int:
    env = read_env()
    api_key = env.get("MAYSON_ROUTER_API_KEY", "").strip()
    url = base_url(env)
    model = read_benchmark_model()
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    jarvis_prompt = jarvis_system_prompt()
    print(f"jarvis system prompt length = {len(jarvis_prompt)} chars")
    print()

    measure(url, api_key, model, MINIMAL_PROMPT, None, False, runs, "minimal prompt, fresh conn")
    measure(url, api_key, model, jarvis_prompt, None, False, runs, "jarvis prompt, fresh conn")

    parsed = urlparse(url)
    shared = http.client.HTTPSConnection(
        parsed.hostname or "",
        parsed.port or 443,
        timeout=90,
        context=ssl.create_default_context(),
    )
    shared.connect()
    measure(url, api_key, model, jarvis_prompt, shared, True, runs, "jarvis prompt, reused conn")
    shared.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
