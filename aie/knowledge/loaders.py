"""Document loader contract.

Docling and Unstructured run in a separate interpreter. This module does
not import either package. The child command is a JSON bridge. Phase 1's
bridge refuses to load those packages; a later phase points
``AIE_LOADER_PYTHON`` at a venv that can.
"""

from __future__ import annotations

import hashlib
import json
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol, Sequence

from aie.memory.names import redact_text

from .models import KnowledgeError, LoaderNotConfigured

Runner = Callable[[Sequence[str]], "LoaderResult"]


@dataclass(frozen=True)
class LoadedChunk:
    text: str
    heading: str = ""
    page: int | None = None


@dataclass(frozen=True)
class LoadedDocument:
    source_path: str
    sha256: str
    chunks: tuple[LoadedChunk, ...]
    reference_only: bool
    licence: str


@dataclass(frozen=True)
class LoaderResult:
    returncode: int
    stdout: str
    stderr: str


class DocumentLoader(Protocol):
    def load(self, path: Path, *, reference_only: bool = False, licence: str = "unspecified") -> LoadedDocument:
        """Turn one file into redacted chunks. The file bytes stay on disk."""


class SubprocessDocumentLoader:
    """Build and run the external loader command. Tests inject ``runner``."""

    def __init__(self, *, interpreter: str, loader: str, runner: Runner | None = None) -> None:
        if loader not in {"docling", "unstructured"}:
            raise LoaderNotConfigured("loader is not supported")
        self.interpreter = interpreter.strip()
        self.loader = loader
        self._runner = runner if runner is not None else _subprocess_runner

    def build_command(self, path: Path) -> list[str]:
        if not self.interpreter:
            raise LoaderNotConfigured("AIE_LOADER_PYTHON is required when ingesting")
        return [
            self.interpreter,
            "-m",
            "aie.knowledge.loader_child",
            "--loader",
            self.loader,
            "--path",
            str(path),
        ]

    def load(self, path: Path, *, reference_only: bool = False, licence: str = "unspecified") -> LoadedDocument:
        source = Path(path)
        if not source.is_file():
            raise LoaderNotConfigured("document path is not a file")
        digest = sha256_file(source)
        completed = self._runner(self.build_command(source))
        if completed.returncode != 0:
            raise KnowledgeError("document loader process failed")
        try:
            payload = json.loads(completed.stdout)
        except json.JSONDecodeError as exc:
            raise KnowledgeError("document loader returned unreadable text") from exc
        raw_chunks = payload.get("chunks") if isinstance(payload, dict) else None
        if not isinstance(raw_chunks, list):
            raise KnowledgeError("document loader returned no chunks")
        chunks: list[LoadedChunk] = []
        for item in raw_chunks:
            if not isinstance(item, dict):
                raise KnowledgeError("document loader returned a chunk that is not an object")
            text = redact_text(str(item.get("text") or ""))
            if not text.strip():
                continue
            page = item.get("page")
            if page is not None and (not isinstance(page, int) or isinstance(page, bool) or page < 0):
                raise KnowledgeError("document loader returned a bad page")
            chunks.append(LoadedChunk(text=text, heading=str(item.get("heading") or "")[:200], page=page))
        return LoadedDocument(
            source_path=str(source),
            sha256=digest,
            chunks=tuple(chunks),
            reference_only=reference_only,
            licence=licence.strip() or "unspecified",
        )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _subprocess_runner(argv: Sequence[str]) -> LoaderResult:
    completed = subprocess.run(list(argv), capture_output=True, text=True, check=False)
    return LoaderResult(completed.returncode, completed.stdout or "", completed.stderr or "")
