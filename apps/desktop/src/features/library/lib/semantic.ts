import { invoke } from "@tauri-apps/api/core";
import { appStorage } from "@/lib/storage/app-storage";
import { transaction } from "./fulltext";
import type { LibraryItem } from "./library";

/** An OpenAI-compatible embeddings service the user chose; the key is in the credential store. */
export type EmbeddingConfig = { endpoint: string; model: string };

const KEY = "glossa-embedding-v1";
const BATCH = 32;
/** Characters of PDF text that describe a paper well enough: abstract and introduction. */
const TEXT_PREFIX = 3000;
export const MIN_SCORE = 0.2;

export function storedEmbedding(): EmbeddingConfig | null {
  try {
    const value = JSON.parse(appStorage.getItem(KEY) ?? "null") as Partial<EmbeddingConfig> | null;
    if (!value?.endpoint || !value.model) return null;
    return { endpoint: value.endpoint, model: value.model };
  } catch {
    return null;
  }
}

export function storeEmbedding(config: EmbeddingConfig | null) {
  try {
    if (config) appStorage.setItem(KEY, JSON.stringify(config));
    else appStorage.setItem(KEY, "null");
  } catch {}
}

export function embeddingKeyScope(endpoint: string) {
  return JSON.stringify(["", "embedding", endpoint.trim().replace(/\/+$/, "")]);
}

export function saveEmbeddingKey(endpoint: string, apiKey: string) {
  return invoke<void>("agent_api_key_write", { scope: embeddingKeyScope(endpoint), apiKey });
}

export async function hasEmbeddingKey(endpoint: string): Promise<boolean> {
  const key = await invoke<string | null>("agent_api_key_read", {
    scope: embeddingKeyScope(endpoint),
  }).catch(() => null);
  return !!key;
}

export function embed(config: EmbeddingConfig, texts: string[]): Promise<number[][]> {
  return invoke<number[][]>("embedding_request", {
    endpoint: config.endpoint,
    model: config.model,
    texts,
  });
}

/** What a paper is about, as one text: its metadata and the start of its PDF. */
export function paperText(item: LibraryItem, pdfText = ""): string {
  return [
    item.title,
    item.authors.join(", "),
    item.venue,
    item.year,
    item.tags.join(", "),
    pdfText.slice(0, TEXT_PREFIX),
  ]
    .filter(Boolean)
    .join("\n");
}

/** FNV-1a, so a cached vector is reused only for the same text and model. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

export function cosine(first: readonly number[], second: readonly number[]): number {
  let dot = 0;
  let a = 0;
  let b = 0;
  for (let index = 0; index < Math.min(first.length, second.length); index += 1) {
    const x = first[index] ?? 0;
    const y = second[index] ?? 0;
    dot += x * y;
    a += x * x;
    b += y * y;
  }
  return a && b ? dot / Math.sqrt(a * b) : 0;
}

/** Items most similar to the query, best first, above `MIN_SCORE`. */
export function rankBySimilarity(
  query: readonly number[],
  vectors: ReadonlyMap<string, readonly number[]>,
  limit = 30,
): { key: string; score: number }[] {
  return [...vectors]
    .map(([key, vector]) => ({ key, score: cosine(query, vector) }))
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((first, second) => second.score - first.score)
    .slice(0, limit);
}

const cacheKey = (config: EmbeddingConfig, text: string) => `${config.model}\n${textHash(text)}`;

/**
 * A vector for every paper, from the on-device cache where the text and model are unchanged,
 * else from the embeddings service in batches.
 */
export async function paperVectors(
  config: EmbeddingConfig,
  papers: readonly { key: string; text: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, number[]>> {
  const vectors = new Map<string, number[]>();
  const missing: { key: string; text: string }[] = [];
  for (const paper of papers) {
    const cached = await transaction<unknown>(
      "readonly",
      (store) => store.get(cacheKey(config, paper.text)),
      "vectors",
    );
    if (Array.isArray(cached)) vectors.set(paper.key, cached as number[]);
    else missing.push(paper);
  }
  for (let start = 0; start < missing.length; start += BATCH) {
    onProgress?.(start, missing.length);
    const batch = missing.slice(start, start + BATCH);
    const result = await embed(
      config,
      batch.map((paper) => paper.text),
    );
    for (const [index, paper] of batch.entries()) {
      const vector = result[index];
      if (!vector) continue;
      vectors.set(paper.key, vector);
      await transaction(
        "readwrite",
        (store) => store.put(vector, cacheKey(config, paper.text)),
        "vectors",
      );
    }
  }
  return vectors;
}
