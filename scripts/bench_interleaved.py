"""Interleaved A/B: does the 703-char JARVIS system prompt add latency?

Alternates minimal and JARVIS prompts request by request so any drift in
provider queue time affects both equally.
"""

from __future__ import annotations

import statistics
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from bench_isolate import MINIMAL_PROMPT, jarvis_system_prompt, measure  # noqa: E402
from bench_router import base_url, read_benchmark_model, read_env  # noqa: E402

import http.client  # noqa: E402
import ssl  # noqa: E402


def main() -> int:
    env = read_env()
    api_key = env.get("MAYSON_ROUTER_API_KEY", "").strip()
    url = base_url(env)
    model = read_benchmark_model()
    pairs = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    jarvis = jarvis_system_prompt()

    parsed = urlparse(url)
    shared = http.client.HTTPSConnection(
        parsed.hostname or "",
        parsed.port or 443,
        timeout=90,
        context=ssl.create_default_context(),
    )
    shared.connect()

    print("interleaved, reused connection, 1 request per variant per round")
    for round_no in range(1, pairs + 1):
        print(f"-- round {round_no} --")
        measure(url, api_key, model, MINIMAL_PROMPT, shared, True, 1, "minimal")
        measure(url, api_key, model, jarvis, shared, True, 1, "jarvis ")
        time.sleep(0.3)

    shared.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
