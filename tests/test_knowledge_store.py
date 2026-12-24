from __future__ import annotations

import hashlib
import importlib.util
import json
import socket
import subprocess
import sys
from pathlib import Path

import pytest

from aie.evals.rag.report import build_local_report, load_thresholds, write_local_report
from aie.knowledge.config import default_thresholds_path, load_knowledge_config
from aie.knowledge.embed import HashingEmbedder, build_embedder
from aie.knowledge.loaders import LoaderResult, SubprocessDocumentLoader
from aie.knowledge.manifest import ManifestEntry, build_manifest, dumps_manifest, loads_manifest, source_id_for
from aie.knowledge.models import Chunk, EmbedderUnavailable, KnowledgeBackendError, KnowledgeError
from aie.knowledge.rerank import PassthroughReranker, build_reranker
from aie.knowledge.retrieve import HybridRetriever, reciprocal_rank_fusion
from aie.knowledge.stores import open_vector_store
from aie.knowledge.stores.sqlite import SqliteVecStore


def _embedder() -> HashingEmbedder:
    return HashingEmbedder(model_id="BAAI/bge-m3", fallback_model_id="BAAI/bge-small-en-v1.5", device="cpu")


def test_sqlite_search_stays_inside_the_project_and_redacts(tmp_path: Path) -> None:
    embedder = _embedder()
    vec_expected = importlib.util.find_spec("sqlite_vec") is not None
    store = SqliteVecStore(tmp_path)
    assert store.vec_extension_loaded is vec_expected
    video_vector = embedder.embed_query("thumbnail preview width")
    music_vector = embedder.embed_query("music stem cue")
    store.upsert(
        [
            Chunk(
                id="video-1",
                project="video",
                agent="editor",
                text="thumbnail preview width is 640",
                embedding=video_vector,
                source_id="notes",
                licence="internal",
                reference_only=False,
            ),
            Chunk(
                id="music-1",
                project="music",
                text="music stem cue stays in music",
                embedding=music_vector,
                source_id="notes",
                licence="internal",
            ),
            Chunk(
                id="secret-1",
                project="video",
                text="token sk-abcdefghijklmnopqrstuvwxyz",
                embedding=embedder.embed_query("token"),
                source_id="notes",
                licence="internal",
                reference_only=True,
                page=3,
            ),
        ]
    )
    lexical = store.search_bm25("thumbnail", project="video")
    assert [item.chunk.id for item in lexical] == ["video-1"]
    assert store.search_bm25("thumbnail", project="music") == []
    assert store.search_bm25("thumbnail", project="video", agent="shared") == []
    assert store.vec_extension_loaded is vec_expected
    semantic = store.search_vector(video_vector, project="music")
    assert "video-1" not in [item.chunk.id for item in semantic]
    hidden = store.search_bm25("token", project="video")
    assert hidden[0].chunk.reference_only is True
    assert hidden[0].chunk.page == 3
    assert "sk-" not in hidden[0].chunk.text
    assert "[redacted]" in hidden[0].chunk.text
    store.delete(["video-1"])
    assert store.search_bm25("thumbnail", project="video") == []
    store.close()

    again = SqliteVecStore(tmp_path)
    assert [item.chunk.id for item in again.search_bm25("stem", project="music")] == ["music-1"]
    again.close()


def test_hybrid_retrieval_uses_the_interfaces(tmp_path: Path) -> None:
    embedder = _embedder()
    store = SqliteVecStore(tmp_path)
    first = embedder.embed_query("alpha thumbnail")
    second = embedder.embed_query("beta thumbnail")
    store.upsert(
        [
            Chunk(id="a", project="video", text="alpha thumbnail", embedding=first, source_id="s", licence="internal"),
            Chunk(id="b", project="video", text="beta thumbnail", embedding=second, source_id="s", licence="internal"),
        ]
    )
    retriever = HybridRetriever(store, embedder, PassthroughReranker(), candidates=10, top_k=1)
    hits = retriever.search("alpha thumbnail", project="video")
    assert len(hits) == 1
    assert hits[0].chunk.project == "video"
    assert hits[0].retriever == "rrf"
    fused = reciprocal_rank_fusion(
        (
            [hits[0]],
            [],
        )
    )
    assert fused[0].chunk.id == hits[0].chunk.id
    store.close()


def test_remote_backends_do_not_open_sockets(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("socket")

    monkeypatch.setattr(socket, "create_connection", explode)
    qdrant = open_vector_store(load_knowledge_config({"AIE_VECTOR_BACKEND": "qdrant"}))
    with pytest.raises(KnowledgeBackendError):
        qdrant.search_vector((1.0, 0.0), project="video")
    pgvector = open_vector_store(
        load_knowledge_config(
            {"AIE_VECTOR_BACKEND": "pgvector", "AIE_PGVECTOR_DSN": "postgresql://user:secret-token@127.0.0.1/db"}
        )
    )
    assert "secret-token" not in repr(pgvector)
    with pytest.raises(KnowledgeBackendError):
        pgvector.upsert([])


def test_fastembed_and_reranker_do_not_download(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    config = load_knowledge_config({})
    embedder = build_embedder(config, runtime="fastembed")
    with pytest.raises(EmbedderUnavailable):
        embedder.embed_query("thumbnail")
    reranker = build_reranker(config)
    assert reranker.rerank("thumbnail", [], limit=5) == ()
    blocked = build_reranker(load_knowledge_config({"AIE_RERANK_RUNTIME": "cross-encoder"}))
    with pytest.raises(KnowledgeError):
        blocked.rerank("thumbnail", [], limit=5)
    passthrough = build_reranker(load_knowledge_config({"AIE_RERANK_RUNTIME": "passthrough"}))
    assert passthrough.rerank("thumbnail", [], limit=5) == ()


def test_loader_is_a_subprocess_and_redacts(tmp_path: Path) -> None:
    source = tmp_path / "note.txt"
    source.write_text("hello manual", encoding="utf-8")
    seen: list[list[str]] = []

    def runner(argv: list[str]) -> LoaderResult:
        seen.append(list(argv))
        payload = {"chunks": [{"text": "token sk-abcdefghijklmnopqrstuvwxyz", "heading": "Intro", "page": 2}]}
        return LoaderResult(0, json.dumps(payload), "")

    loader = SubprocessDocumentLoader(interpreter=sys.executable, loader="docling", runner=runner)
    loaded = loader.load(source, reference_only=True, licence="reference-only")
    assert seen[0][0] == sys.executable
    assert seen[0][1:4] == ["-m", "aie.knowledge.loader_child", "--loader"]
    assert "docling" not in sys.modules
    assert "unstructured" not in sys.modules
    assert loaded.reference_only is True
    assert loaded.sha256 == hashlib.sha256(source.read_bytes()).hexdigest()
    assert "sk-" not in loaded.chunks[0].text
    assert loaded.chunks[0].page == 2
    entry = ManifestEntry(
        source_id=source_id_for(loaded.sha256, source.name),
        path=loaded.source_path,
        sha256=loaded.sha256,
        licence=loaded.licence,
        reference_only=True,
        loader="docling",
        media_type="text/plain",
        byte_size=source.stat().st_size,
    )
    restored = loads_manifest(dumps_manifest(build_manifest([entry])))
    assert restored[0].reference_only is True
    assert restored[0].sha256 == loaded.sha256


def test_local_ragas_report_does_not_contact_langfuse(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("network")

    monkeypatch.setattr("urllib.request.urlopen", explode)
    config = load_knowledge_config({"AIE_LANGFUSE_HOST": "http://127.0.0.1:3000"})
    report = build_local_report(config)
    assert report["framework"] == "ragas"
    assert report["report"] == "local"
    assert report["langfuse"] == "configured-not-contacted"
    assert report["embed_model"] == "BAAI/bge-m3"
    path = write_local_report(report, tmp_path)
    assert json.loads(path.read_text(encoding="utf-8"))["seed"] == 20261216
    thresholds = load_thresholds(default_thresholds_path())
    assert thresholds["framework"] == "ragas"
    assert "hit_at_5" in thresholds["metrics"]


def test_import_does_not_pull_model_libraries() -> None:
    script = (
        "import sys\n"
        "import aie.knowledge\n"
        "names = ('docling','fastembed','qdrant_client','ragas','langfuse','unstructured','sqlite_vec')\n"
        "bad = [name for name in names if name in sys.modules]\n"
        "print(','.join(bad))\n"
        "raise SystemExit(1 if bad else 0)\n"
    )
    completed = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, check=False)
    assert completed.returncode == 0, completed.stdout + completed.stderr
