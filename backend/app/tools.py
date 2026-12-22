"""TinyFish internet tools for JARVIS, wrapped as LangChain tools.

The live chat loop runs in the Next.js server (``lib/assistant/tools.ts``) and
calls the TinyFish REST API directly, because that is the process that streams
answers to the browser. This module gives the Python voice backend the same
three tools through ``langchain-tinyfish``, so the local backend can run the
identical read-only web actions without a second implementation of the safety
rules.

Nothing here ever returns the API key, and no tool is exposed to the browser.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

TOOL_NAMES = {
    "search": "tinyfish_search",
    "fetch": "tinyfish_fetch",
    "automation": "tinyfish_web_automation",
}

TOOL_LABELS = {
    TOOL_NAMES["search"]: "Searching the web",
    TOOL_NAMES["fetch"]: "Reading sources",
    TOOL_NAMES["automation"]: "Interacting with website",
}

TOOL_DESCRIPTIONS = {
    TOOL_NAMES["search"]: "Search the live web for current information.",
    TOOL_NAMES["fetch"]: "Read the full content of up to ten web pages.",
    TOOL_NAMES["automation"]: (
        "Run a browser agent on one website. Read-only research only; "
        "anything that changes the site needs the owner's approval first."
    ),
}

# A false positive only costs one confirmation; a false negative could send mail.
_MUTATING_ACTION = re.compile(
    r"\b(send|sending|sent|submit|submitting|post|posting|publish|publishing|share|"
    r"sharing|reply|replying|message|messaging|email|emailing|tweet|purchase|"
    r"purchasing|buy|buying|order|ordering|checkout|pay|paying|payment|transfer|"
    r"book|booking|reserve|reserving|delete|deleting|remove|removing|deactivate|"
    r"unsubscribe|sign ?up|signup|register|registering|subscribe|subscribing|"
    r"upload|uploading|apply|applying|fill|filling|enter|entering|confirm|"
    r"confirming|accept|accepting|agree|change|changing|update|updating|edit|"
    r"editing|save|saving|create|creating|cancel|cancelling|canceling|log ?in|"
    r"login|sign ?in|signin|withdraw|donate|donating|contact|contacting)\b",
    re.IGNORECASE,
)

_READ_ONLY_ACTION = re.compile(
    r"\b(extract|extracting|read|reading|find|finding|list|listing|get|getting|"
    r"fetch|fetching|summari[sz]e|summari[sz]ing|compare|comparing|check|checking|"
    r"collect|collecting|gather|gathering|identify|identifying|locate|locating|"
    r"scan|scanning|look ?up|view|viewing|show|showing|tell|count|measure|"
    r"measuring|review|reviewing|research|researching|monitor|monitoring|watch)\b",
    re.IGNORECASE,
)


def tinyfish_configured() -> bool:
    """True when the backend holds a TinyFish key."""
    return bool(os.getenv("TINYFISH_API_KEY", "").strip())


def classify_risk(name: str, args: dict[str, Any]) -> dict[str, str]:
    """Decides whether a tool call may run on its own.

    Search and fetch only read public pages, so they always may. The browser
    agent can change a site, so it needs approval unless the goal is clearly
    read-only, and an ambiguous goal needs approval too.
    """
    if name == TOOL_NAMES["search"]:
        return {"risk": "read_only", "reason": "Searching the web only reads public results."}
    if name == TOOL_NAMES["fetch"]:
        return {"risk": "read_only", "reason": "Reading a page does not change anything."}
    if name != TOOL_NAMES["automation"]:
        return {"risk": "needs_confirmation", "reason": "This tool is not on the read-only allowlist."}

    goal = args.get("goal") if isinstance(args.get("goal"), str) else ""
    mutating = _MUTATING_ACTION.search(goal)
    if mutating:
        return {
            "risk": "needs_confirmation",
            "reason": (
                f'The goal asks the agent to "{mutating.group(0).lower()}", '
                "which can change something on that website."
            ),
        }
    if _READ_ONLY_ACTION.search(goal):
        return {"risk": "read_only", "reason": "The goal only reads information from the page."}
    return {
        "risk": "needs_confirmation",
        "reason": "The goal is not clearly read-only, so it needs your approval first.",
    }


def _build_tools() -> dict[str, Any]:
    """Instantiates the LangChain tools, keyed by the name the model uses."""
    from langchain_tinyfish import (  # imported lazily: optional dependency
        TinyFishFetch,
        TinyFishSearch,
        TinyFishWebAutomation,
    )

    return {
        TOOL_NAMES["search"]: TinyFishSearch(),
        TOOL_NAMES["fetch"]: TinyFishFetch(),
        TOOL_NAMES["automation"]: TinyFishWebAutomation(),
    }


def tool_catalogue() -> list[dict[str, str]]:
    """What the backend can offer, for discovery and for the system prompt."""
    return [
        {
            "name": name,
            "label": TOOL_LABELS[name],
            "description": TOOL_DESCRIPTIONS[name],
        }
        for name in TOOL_LABELS
    ]


def _arguments_for(name: str, args: dict[str, Any]) -> dict[str, Any]:
    """Keeps only the fields each TinyFish tool actually accepts."""
    if name == TOOL_NAMES["search"]:
        allowed = ("query", "location", "language", "purpose")
    elif name == TOOL_NAMES["fetch"]:
        allowed = ("urls", "format", "purpose", "links")
    else:
        allowed = ("url", "goal")
    return {key: value for key, value in args.items() if key in allowed and value is not None}


def _sources_from(payload: Any) -> list[dict[str, str]]:
    """Pulls the pages a tool actually used out of its JSON result."""
    try:
        parsed = json.loads(payload) if isinstance(payload, str) else payload
    except (TypeError, ValueError):
        return []

    sources: list[dict[str, str]] = []
    seen: set[str] = set()

    def add(url: Any, title: Any) -> None:
        if not isinstance(url, str) or not url.startswith(("http://", "https://")):
            return
        if url in seen:
            return
        seen.add(url)
        sources.append({"title": title if isinstance(title, str) and title else url, "url": url})

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            url = node.get("url") or node.get("final_url")
            if isinstance(url, str):
                add(url, node.get("title"))
            for value in node.values():
                if isinstance(value, (dict, list)):
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(parsed)
    return sources[:10]


def execute_tool(name: str, args: dict[str, Any], approved: bool = False) -> dict[str, Any]:
    """Runs one TinyFish tool and reports exactly what happened.

    A tool that could change something on a website refuses to run unless the
    caller passes ``approved=True``. The result always carries the sources the
    tool actually returned, so the assistant never invents one.
    """
    if not tinyfish_configured():
        return {
            "ok": False,
            "tool": name,
            "error": "TINYFISH_NOT_CONFIGURED",
            "message": "Add TINYFISH_API_KEY to backend/.env, then restart the backend.",
            "sources": [],
        }

    assessment = classify_risk(name, args)
    if assessment["risk"] == "needs_confirmation" and not approved:
        return {
            "ok": False,
            "tool": name,
            "error": "APPROVAL_REQUIRED",
            "message": assessment["reason"],
            "sources": [],
        }

    try:
        tools = _build_tools()
    except ImportError:
        return {
            "ok": False,
            "tool": name,
            "error": "TINYFISH_SDK_MISSING",
            "message": "Install backend/requirements.txt so langchain-tinyfish is available.",
            "sources": [],
        }

    tool = tools.get(name)
    if tool is None:
        return {
            "ok": False,
            "tool": name,
            "error": "UNKNOWN_TOOL",
            "message": "No such tool is registered.",
            "sources": [],
        }

    try:
        result = tool.invoke(_arguments_for(name, args))
    except Exception as exc:  # the provider, the network or the input
        return {
            "ok": False,
            "tool": name,
            "error": "TOOL_FAILED",
            "message": str(exc)[:300],
            "sources": [],
        }

    return {
        "ok": True,
        "tool": name,
        "label": TOOL_LABELS.get(name, name),
        "result": result,
        "sources": _sources_from(result),
    }
