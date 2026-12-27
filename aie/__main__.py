"""Main local CLI dispatcher for AI-E packages.

Examples::

    python -m aie adk status
    python -m aie memory search --project video --query preview
    python -m aie.adk status
"""

from __future__ import annotations

import sys


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in {"-h", "--help", "help"}:
        sys.stdout.write(
            "AI-E local CLI\n"
            "  python -m aie adk <command>     Agent Development Kit\n"
            "  python -m aie memory <command>  Shared memory store\n"
            "  python -m aie.adk <command>     Same ADK CLI\n"
            "  python -m aie.memory <command>  Same memory CLI\n"
        )
        return 0
    command = args[0]
    rest = args[1:]
    if command in {"adk", "agent"}:
        from aie.adk.cli import main as adk_main

        return adk_main(rest)
    if command == "memory":
        from aie.memory.__main__ import main as memory_main

        return memory_main(rest)
    sys.stderr.write(f"unknown command: {command}\n")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
