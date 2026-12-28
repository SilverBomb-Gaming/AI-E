# AI-E code2video-kit optional local vision critique.
# Added 2026-12-28 for AI-E as a replacement for the upstream image-view call.
# Loopback-only. No paid API. Offline mock writes critique.json when no VLM is present.
# Upstream skill: NVlabs/nanolize nano-code2video (Apache-2.0), commit 2b8b148.
# Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
DEFAULT_OLLAMA = "http://127.0.0.1:11434"


class CritiqueError(ValueError):
    """The critique request was rejected."""


def validate_loopback_url(url: str) -> str:
    text = str(url or "").strip() or DEFAULT_OLLAMA
    parsed = urlparse(text)
    host = (parsed.hostname or "").strip().lower()
    if parsed.scheme not in {"http", "https"} or host not in _LOCAL_HOSTS:
        raise CritiqueError(f"vision model URL must be loopback: {text}")
    return text.rstrip("/")


def resolve_ollama_url(env: dict[str, str] | None = None) -> str:
    mapping = os.environ if env is None else env
    for key in ("AIE_C2V_VLM_URL", "AIE_OLLAMA_BASE_URL", "OLLAMA_BASE_URL", "OLLAMA_HOST"):
        raw = str(mapping.get(key) or "").strip()
        if not raw:
            continue
        if "://" not in raw:
            raw = "http://" + raw
        return validate_loopback_url(raw)
    return DEFAULT_OLLAMA


def mock_critique(sheet: str, *, reason: str) -> dict[str, Any]:
    return {
        "ok": True,
        "source": "mock",
        "offline": True,
        "model": "",
        "sheet": sheet,
        "summary": "No local vision model responded. Review the contact sheet by hand.",
        "issues": [],
        "reason": reason,
    }


def critique_sheet(
    sheet: str | Path,
    *,
    output: str | Path | None = None,
    model: str = "",
    url: str = "",
    env: dict[str, str] | None = None,
    timeout: float = 8.0,
) -> dict[str, Any]:
    mapping = dict(os.environ if env is None else env)
    sheet_path = Path(sheet)
    target = Path(output) if output else sheet_path.with_name("critique.json")
    base = validate_loopback_url(url) if url else resolve_ollama_url(mapping)
    model_name = model or str(mapping.get("AIE_C2V_VLM_MODEL") or mapping.get("AIE_ADK_MODEL") or "llava")
    if not sheet_path.is_file():
        payload = mock_critique(str(sheet_path), reason="contact sheet missing")
        target.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        payload["critique_json"] = str(target)
        return payload
    image_b64 = base64.b64encode(sheet_path.read_bytes()).decode("ascii")
    body = {
        "model": model_name,
        "stream": False,
        "messages": [
            {
                "role": "user",
                "content": "Critique this contact sheet for framing, lighting, text legibility, and missing title or end cards. Reply with a short summary.",
                "images": [image_b64],
            }
        ],
    }
    request = urllib.request.Request(
        base + "/api/chat",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = json.loads(response.read().decode("utf-8"))
        message = raw.get("message") if isinstance(raw, dict) else {}
        summary = ""
        if isinstance(message, dict):
            summary = str(message.get("content") or "")
        if not summary and isinstance(raw, dict):
            summary = str(raw.get("response") or "")
        payload = {
            "ok": True,
            "source": "ollama",
            "offline": False,
            "model": model_name,
            "sheet": str(sheet_path),
            "summary": summary or "local vision model returned an empty critique",
            "issues": [],
            "url": base,
        }
    except CritiqueError:
        raise
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        payload = mock_critique(str(sheet_path), reason=str(exc))
        payload["url"] = base
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    payload["critique_json"] = str(target)
    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Optional loopback vision critique")
    parser.add_argument("--sheet", required=True)
    parser.add_argument("--output", default="")
    parser.add_argument("--model", default="")
    parser.add_argument("--url", default="")
    args = parser.parse_args(argv)
    try:
        payload = critique_sheet(args.sheet, output=args.output or None, model=args.model, url=args.url)
    except CritiqueError as exc:
        json.dump({"ok": False, "error": str(exc)}, sys.stdout, indent=2, sort_keys=True)
        sys.stdout.write("\n")
        return 2
    json.dump(payload, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0 if payload.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
