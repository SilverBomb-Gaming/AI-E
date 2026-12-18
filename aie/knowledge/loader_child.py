"""External loader bridge.

This process is the seam for Docling or Unstructured. Phase 1 does not
import those packages. A later phase replaces the body, still as a
separate interpreter, so a copyleft or heavy extra stays out of AI-E.
"""

from __future__ import annotations

import argparse
import json


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aie-loader-child")
    parser.add_argument("--loader", required=True)
    parser.add_argument("--path", required=True)
    args = parser.parse_args(argv)
    payload = {
        "ok": False,
        "loader": args.loader,
        "error": "the document loader runs in an external interpreter and is not imported in phase 1",
    }
    print(json.dumps(payload), end="")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
