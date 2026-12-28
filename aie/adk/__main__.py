"""CLI for the Agent Development Kit.

Examples::

    python -m aie.adk constitution show
    python -m aie.adk skills list
    python -m aie.adk run --prompt "review this module"
    python -m aie.adk run --backend ollama --prompt "review this module"
    python -m aie.adk plugins list
    python -m aie.adk jobs start --command-line "python -c \\"print(1)\\""
"""

from __future__ import annotations

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
