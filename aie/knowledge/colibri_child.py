"""Colibri HTTP client launched only as a gpu_guard child.

The parent knowledge process does not import this module. The child posts
to the configured localhost OpenAI-compatible endpoint.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from aie.knowledge.colibri import ColibriClient, ColibriError, api_key_from_env
from aie.knowledge.ollama_child import _messages
from aie.memory.summarize import SummarizerError


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aie-colibri-child")
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--request", required=True)
    parser.add_argument("--timeout", type=float, default=120.0)
    args = parser.parse_args(argv)
    try:
        request = json.loads(Path(args.request).read_text(encoding="utf-8"))
        messages = _messages(request)
        client = ColibriClient(
            base_url=args.base_url,
            model=args.model,
            timeout=args.timeout,
            api_key=api_key_from_env(),
        )
        answer = client.complete(messages)
    except (OSError, ValueError, ColibriError, SummarizerError, json.JSONDecodeError):
        _emit(mode="gpu", answer="")
        return 1
    _emit(mode="gpu", answer=answer)
    return 0


def _emit(*, mode: str, answer: str) -> None:
    json.dump({"mode": mode, "answer": answer}, sys.stdout, ensure_ascii=True)
    sys.stdout.write("\n")


if __name__ == "__main__":
    raise SystemExit(main())
