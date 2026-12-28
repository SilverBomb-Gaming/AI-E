import { SAMPLE_DOCUMENTS, SAMPLE_RECIPES, type KnowledgeDocument, type KnowledgeRecipe } from "./corpus";
import { clampText, makeId, overlapScore, tokenize, uniqueTokens } from "./text";

export type KnowledgeChunk = {
  id: string;
  documentId: string;
  title: string;
  project: string;
  source: string;
  heading: string;
  text: string;
};

export type KnowledgeHit = KnowledgeChunk & {
  score: number;
  bm25: number;
  vector: number;
};

export type KnowledgeState = {
  documents: KnowledgeDocument[];
};

const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 120;
const HASH_DIMS = 64;
const FENCE_START = "<<<UNTRUSTED_RETRIEVED_DATA>>>";
const FENCE_END = "<<<END_UNTRUSTED_RETRIEVED_DATA>>>";

export function emptyKnowledge(): KnowledgeState {
  return { documents: SAMPLE_DOCUMENTS.map((document) => ({ ...document })) };
}

export function ingestDocument(
  state: KnowledgeState,
  input: { title: string; body: string; project?: string },
): { state: KnowledgeState; document: KnowledgeDocument } {
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 3 || body.length < 24) {
    throw new Error("Add a title and at least a short paragraph before ingesting.");
  }
  if (body.length > 8000) {
    throw new Error("Keep an ingested document under 8000 characters.");
  }

  const document: KnowledgeDocument = {
    id: makeId("doc"),
    title,
    project: (input.project ?? "demo").trim().toLowerCase() || "demo",
    source: "session-ingest",
    body,
  };

  return {
    document,
    state: { documents: [...state.documents, document] },
  };
}

export function chunkDocuments(documents: KnowledgeDocument[]): KnowledgeChunk[] {
  return documents.flatMap((document) => chunkDocument(document));
}

function chunkDocument(document: KnowledgeDocument): KnowledgeChunk[] {
  const sections = splitSections(document.body);
  const chunks: KnowledgeChunk[] = [];

  for (const section of sections) {
    const windows = windowText(section.text);
    windows.forEach((text, index) => {
      chunks.push({
        id: `${document.id}:${chunks.length}:${index}`,
        documentId: document.id,
        title: document.title,
        project: document.project,
        source: document.source,
        heading: section.heading,
        text,
      });
    });
  }

  return chunks;
}

function splitSections(body: string): Array<{ heading: string; text: string }> {
  const lines = body.split(/\r?\n/);
  const sections: Array<{ heading: string; text: string }> = [];
  let heading = "Overview";
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) {
      sections.push({ heading, text });
    }
    buffer = [];
  };

  for (const line of lines) {
    const match = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (match) {
      flush();
      heading = match[2].trim();
      continue;
    }
    buffer.push(line);
  }
  flush();
  return sections.length > 0 ? sections : [{ heading: "Overview", text: body.trim() }];
}

function windowText(text: string): string[] {
  if (text.length <= CHUNK_SIZE) {
    return [text];
  }
  const windows: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(text.length, start + CHUNK_SIZE);
    windows.push(text.slice(start, end).trim());
    if (end >= text.length) {
      break;
    }
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }
  return windows.filter(Boolean);
}

function termFrequency(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

function bm25Score(queryTokens: string[], documentTokens: string[], avgLength: number, docCount: number, df: Map<string, number>): number {
  const tf = termFrequency(documentTokens);
  const k1 = 1.2;
  const b = 0.75;
  let score = 0;
  for (const token of new Set(queryTokens)) {
    const frequency = tf.get(token) ?? 0;
    if (frequency === 0) {
      continue;
    }
    const docsWithTerm = df.get(token) ?? 0;
    const idf = Math.log(1 + (docCount - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
    const denom = frequency + k1 * (1 - b + b * (documentTokens.length / Math.max(avgLength, 1)));
    score += idf * ((frequency * (k1 + 1)) / denom);
  }
  return score;
}

function hashToken(token: string): number {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hashingVector(tokens: string[]): number[] {
  const vector = Array.from({ length: HASH_DIMS }, () => 0);
  for (const token of tokens) {
    const hash = hashToken(token);
    const index = hash % HASH_DIMS;
    const sign = hash & 1 ? 1 : -1;
    vector[index] += sign;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

function cosine(left: number[], right: number[]): number {
  return left.reduce((sum, value, index) => sum + value * right[index], 0);
}

function rankBy(scores: Array<{ id: string; score: number }>): Map<string, number> {
  return new Map(
    [...scores]
      .sort((left, right) => right.score - left.score)
      .map((entry, index) => [entry.id, index + 1]),
  );
}

export function searchKnowledge(
  state: KnowledgeState,
  input: { query: string; project?: string; limit?: number },
): { hits: KnowledgeHit[]; fence: string } {
  const query = input.query.trim();
  if (query.length < 2) {
    throw new Error("Enter a search query.");
  }

  const project = (input.project ?? "demo").trim().toLowerCase() || "demo";
  const chunks = chunkDocuments(state.documents.filter((document) => document.project === project));
  const queryTokens = tokenize(query);
  const tokenized = chunks.map((chunk) => tokenize(`${chunk.title} ${chunk.heading} ${chunk.text}`));
  const avgLength = tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / Math.max(tokenized.length, 1);
  const df = new Map<string, number>();
  for (const tokens of tokenized) {
    for (const token of new Set(tokens)) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }

  const queryVector = hashingVector(queryTokens);
  const bm25 = chunks.map((chunk, index) => ({
    id: chunk.id,
    score: bm25Score(queryTokens, tokenized[index] ?? [], avgLength, chunks.length, df),
  }));
  const vectors = chunks.map((chunk, index) => ({
    id: chunk.id,
    score: cosine(queryVector, hashingVector(tokenized[index] ?? [])),
  }));
  const bm25Ranks = rankBy(bm25);
  const vectorRanks = rankBy(vectors);
  const bm25ById = new Map(bm25.map((entry) => [entry.id, entry.score]));
  const vectorById = new Map(vectors.map((entry) => [entry.id, entry.score]));

  const fused = chunks
    .map((chunk) => {
      const rrf = 1 / (60 + (bm25Ranks.get(chunk.id) ?? 999)) + 1 / (60 + (vectorRanks.get(chunk.id) ?? 999));
      const lexical = overlapScore(query, `${chunk.title} ${chunk.heading} ${chunk.text}`);
      return {
        ...chunk,
        bm25: bm25ById.get(chunk.id) ?? 0,
        vector: vectorById.get(chunk.id) ?? 0,
        score: rrf + lexical,
      };
    })
    .filter((hit) => hit.bm25 > 0 || hit.vector > 0.05 || overlapScore(query, hit.text) > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, input.limit ?? 5);

  return {
    hits: fused,
    fence: fenceHits(fused),
  };
}

export function fenceHits(hits: KnowledgeHit[]): string {
  if (hits.length === 0) {
    return `${FENCE_START}\nNo passages matched.\n${FENCE_END}`;
  }
  const body = hits
    .map((hit, index) => `[${index + 1}] ${hit.title} / ${hit.heading}\n${clampText(hit.text, 420)}`)
    .join("\n\n");
  return `${FENCE_START}\n${body}\n${FENCE_END}`;
}

export function searchRecipes(query: string, project = "demo"): KnowledgeRecipe[] {
  const normalized = query.trim();
  if (!normalized) {
    return SAMPLE_RECIPES.filter((recipe) => recipe.project === project);
  }
  return SAMPLE_RECIPES.filter((recipe) => recipe.project === project)
    .map((recipe) => ({
      recipe,
      score: overlapScore(normalized, `${recipe.title} ${recipe.trigger} ${recipe.steps.join(" ")}`),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.recipe);
}

export function corpusStats(state: KnowledgeState): { documents: number; chunks: number; recipes: number } {
  return {
    documents: state.documents.length,
    chunks: chunkDocuments(state.documents).length,
    recipes: SAMPLE_RECIPES.length,
  };
}

export function uniqueQueryTokens(query: string): string[] {
  return uniqueTokens(query);
}
