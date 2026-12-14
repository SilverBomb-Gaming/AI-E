"""Command line for the shared memory store.

Examples::

    python -m aie.memory write --project video --text "Preview width is 640."
    python -m aie.memory search --project video --query preview
    python -m aie.memory forget --project video --id mem_abc
    python -m aie.memory compact --project video
"""

from __future__ import annotations

import argparse
import json
import sys

from .store import open_store
from .summarize import load_summarizer
from .tools import execute_memory_tool


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aie-memory", description="Local shared memory for AI-E.")
    parser.add_argument("--root", help="Directory for memory.sqlite3. Overrides AIE_MEMORY_DIR.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    write = subparsers.add_parser("write", help="Store a note.")
    write.add_argument("--project", required=True)
    write.add_argument("--agent", default="shared")
    write.add_argument("--text", required=True)
    write.add_argument("--kind", default="note")
    write.add_argument("--source", default="agent")
    write.add_argument("--tag", action="append", dest="tags", default=[])

    search = subparsers.add_parser("search", help="Search one project.")
    search.add_argument("--project", required=True)
    search.add_argument("--agent", default="")
    search.add_argument("--query", default="")
    search.add_argument("--limit", type=int, default=20)

    forget = subparsers.add_parser("forget", help="Hide a note from default search.")
    forget.add_argument("--project", required=True)
    forget.add_argument("--agent", default="")
    forget.add_argument("--id", default="")
    forget.add_argument("--query", default="")

    compact = subparsers.add_parser("compact", help="Summarize older notes.")
    compact.add_argument("--project", required=True)
    compact.add_argument("--agent", default="shared")
    compact.add_argument("--keep-recent", type=int, default=8)
    compact.add_argument("--min-batch", type=int, default=3)

    args = parser.parse_args(argv)
    store = open_store(args.root) if args.root else open_store()
    try:
        if args.command == "write":
            result = execute_memory_tool(
                "memory_write",
                {
                    "project": args.project,
                    "agent": args.agent,
                    "text": args.text,
                    "kind": args.kind,
                    "source": args.source,
                    "tags": args.tags,
                },
                store=store,
            )
        elif args.command == "search":
            arguments: dict[str, object] = {"project": args.project, "query": args.query, "limit": args.limit}
            if args.agent:
                arguments["agent"] = args.agent
            result = execute_memory_tool("memory_search", arguments, store=store)
        elif args.command == "forget":
            arguments = {"project": args.project}
            if args.agent:
                arguments["agent"] = args.agent
            if args.id:
                arguments["record_id"] = args.id
            if args.query:
                arguments["query"] = args.query
            result = execute_memory_tool("memory_forget", arguments, store=store)
        else:
            result = execute_memory_tool(
                "memory_compact",
                {
                    "project": args.project,
                    "agent": args.agent,
                    "keep_recent": args.keep_recent,
                    "min_batch": args.min_batch,
                },
                store=store,
                summarizer=load_summarizer(),
            )
    finally:
        store.close()
    json.dump(result, sys.stdout, ensure_ascii=True, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
