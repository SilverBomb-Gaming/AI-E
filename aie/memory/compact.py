"""Compaction for one project/agent namespace.

Older notes and facts are replaced in default search by one summary record.
Decisions stay in place. The summary is extractive unless a summarizer
returns text. A failing summarizer does not fail the compaction.
"""

from __future__ import annotations

from .models import CompactResult, MemoryStoreError
from .names import DEFAULT_KEEP_RECENT, DEFAULT_MIN_BATCH, MAX_COMPACT_BATCH
from .summarize import Summarizer, SummarizerError, extractive_summary


def compact_namespace(
    store: object,
    *,
    project: str,
    agent: str,
    summarizer: Summarizer | None = None,
    keep_recent: int = DEFAULT_KEEP_RECENT,
    min_batch: int = DEFAULT_MIN_BATCH,
) -> CompactResult:
    if keep_recent < 0 or keep_recent > MAX_COMPACT_BATCH:
        raise MemoryStoreError("keep_recent is outside the allowed range")
    if min_batch < 1 or min_batch > MAX_COMPACT_BATCH:
        raise MemoryStoreError("min_batch is outside the allowed range")

    records = store.compactable_records(project=project, agent=agent)  # type: ignore[attr-defined]
    if keep_recent <= 0:
        chosen = list(records)
    elif len(records) <= keep_recent:
        chosen = []
    else:
        chosen = list(records[: len(records) - keep_recent])

    if len(chosen) < min_batch:
        return CompactResult(
            summary_mode="skipped",
            summary=None,
            compacted_ids=(),
            warning="Not enough notes to compact.",
        )

    texts = [record.text for record in chosen]
    summary_mode = "extractive"
    warning = ""
    summary_text = extractive_summary(texts)
    if summarizer is not None:
        try:
            model_text = summarizer.summarize(texts).strip()
        except (SummarizerError, OSError, TimeoutError) as exc:
            warning = f"Local summary failed ({exc.__class__.__name__}); stored an extractive summary."
            model_text = ""
        if model_text:
            summary_text = model_text
            summary_mode = str(getattr(summarizer, "summary_mode", "ollama") or "ollama")
            warning = ""

    source_ids = [record.id for record in chosen]
    summary = store.insert_summary(  # type: ignore[attr-defined]
        project=project,
        agent=agent,
        text=summary_text,
        source_ids=source_ids,
        summary_mode=summary_mode,
    )
    store.mark_compacted(ids=source_ids, summary_id=summary.id)  # type: ignore[attr-defined]
    return CompactResult(
        summary_mode=summary_mode,
        summary=summary,
        compacted_ids=tuple(source_ids),
        warning=warning,
    )
