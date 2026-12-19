/**
 * Ideas captured on the fly ("闪念"): one Markdown file per idea in `ideas/`, with a small
 * front matter block so the list can sort, filter and triage them, and a plain body that
 * Git, the agents and the knowledge graph read like any other note.
 */

export const IDEAS_DIRECTORY = "ideas";
export const IDEA_STATUSES = ["inbox", "done"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

/** Where the author was when the idea came: a file, optionally a line or PDF page and a quote. */
export type IdeaSource = { path: string; line?: number; page?: number; quote?: string };

export type IdeaDraft = { text: string; created: Date; source?: IdeaSource };

export type Idea = {
  path: string;
  created: string;
  status: IdeaStatus;
  tags: string[];
  source?: IdeaSource;
  /** The note body without front matter. */
  body: string;
  /** The first line of the idea, for lists. */
  title: string;
};

const TAG = /(^|[\s(（，,。.;；])#([\p{L}\p{N}][\p{L}\p{N}_/-]*)/gu;

/** `#tag` words in the text, lower-cased and without duplicates, in order of appearance. */
export function extractTags(text: string): string[] {
  const tags = new Set<string>();
  for (const match of text.matchAll(TAG)) if (match[2]) tags.add(match[2].toLowerCase());
  return [...tags];
}

function pad(value: number, length = 2) {
  return String(value).padStart(length, "0");
}

/** An ISO 8601 timestamp in local time with its UTC offset, e.g. `2026-12-19T15:30:12+09:00`. */
export function localTimestamp(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hours}:${minutes}`;
}

/** The first non-empty line, without Markdown heading or list markers. */
export function ideaTitle(text: string): string {
  const line = text.split("\n").find((item) => item.trim() && !item.trim().startsWith(">")) ?? "";
  return line
    .trim()
    .replace(/^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/, "")
    .trim();
}

/** A file-name-safe slug from the idea's first line; letters of any script are kept. */
export function ideaSlug(text: string, max = 40): string {
  const slug = ideaTitle(text)
    // Tags at the end label the idea; tags inside the sentence are words of it.
    .replace(/(?:\s+#[\p{L}\p{N}][\p{L}\p{N}_/-]*)+\s*$/u, "")
    .replace(TAG, "$1$2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return Array.from(slug).slice(0, max).join("").replace(/-+$/, "") || "idea";
}

/** `ideas/2026-12-19-153012-slug.md`, numbered when that name is already taken. */
export function ideaPath(draft: IdeaDraft, taken: ReadonlySet<string> = new Set()): string {
  const date = draft.created;
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const base = `${IDEAS_DIRECTORY}/${stamp}-${ideaSlug(draft.text)}`;
  let path = `${base}.md`;
  for (let index = 2; taken.has(path); index++) path = `${base}-${index}.md`;
  return path;
}

export function isIdeaPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  return normalized.startsWith(`${IDEAS_DIRECTORY}/`) && /\.md$/i.test(normalized);
}

function linkTo(path: string) {
  return /\.(md|markdown|pdf)$/i.test(path) ? `[[${path}]]` : `\`${path.replace(/`/g, "")}\``;
}

/** The line under an idea that says where it came from, e.g. `[[papers/a.pdf]] · p. 7`. */
export function sourceLine(source: IdeaSource, labels: { page: string; line: string }): string {
  const where = source.page
    ? ` · ${labels.page.replace("{n}", String(source.page))}`
    : source.line
      ? ` · ${labels.line.replace("{n}", String(source.line))}`
      : "";
  return `${linkTo(source.path)}${where}`;
}

/** The Markdown file for a new idea. */
export function serializeIdea(
  draft: IdeaDraft,
  labels: { source: string; page: string; line: string },
): string {
  const text = draft.text.trim();
  const front = [
    "---",
    `created: ${JSON.stringify(localTimestamp(draft.created))}`,
    "status: inbox",
    `tags: ${JSON.stringify(extractTags(text))}`,
  ];
  const { source } = draft;
  if (source) {
    front.push(`source: ${JSON.stringify(source.path)}`);
    if (source.page) front.push(`page: ${source.page}`);
    else if (source.line) front.push(`line: ${source.line}`);
  }
  front.push("---", "");
  const parts = [text];
  if (source?.quote?.trim())
    parts.push(
      source.quote
        .trim()
        .split("\n")
        .map((line) => `> ${line}`.trimEnd())
        .join("\n"),
    );
  // A full-width colon (Chinese) needs no space after it.
  const gap = labels.source.endsWith("：") ? "" : " ";
  if (source) parts.push(`${labels.source}${gap}${sourceLine(source, labels)}`);
  return `${front.join("\n")}\n${parts.join("\n\n")}\n`;
}

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function frontValue(raw: string): unknown {
  const value = raw.trim();
  if (!value) return "";
  if (/^["[{]/.test(value) || /^-?\d+$/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      // A hand-edited YAML list such as `[a, b]` is not JSON.
      if (value.startsWith("["))
        return value
          .slice(1, -1)
          .split(",")
          .map((item) => item.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      return value;
    }
  }
  return value.replace(/^'|'$/g, "");
}

function splitFront(content: string): { fields: Map<string, unknown>; body: string } {
  const match = FRONT.exec(content);
  const fields = new Map<string, unknown>();
  if (!match) return { fields, body: content };
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    fields.set(line.slice(0, colon).trim(), frontValue(line.slice(colon + 1)));
  }
  return { fields, body: content.slice(match[0].length) };
}

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

export function parseIdea(path: string, content: string): Idea {
  const { fields, body } = splitFront(content);
  const created = fields.get("created");
  const status = fields.get("status");
  const tags = fields.get("tags");
  const source = fields.get("source");
  const text = body.trim();
  const ownTags = Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.toLowerCase())
    : [];
  return {
    path,
    created: typeof created === "string" ? created : createdFromPath(path),
    status: status === "done" ? "done" : "inbox",
    tags: [...new Set([...ownTags, ...extractTags(text)])],
    source:
      typeof source === "string" && source
        ? { path: source, page: positive(fields.get("page")), line: positive(fields.get("line")) }
        : undefined,
    body: text,
    title: ideaTitle(text),
  };
}

/** The timestamp in an idea's file name, for files written by hand without front matter. */
function createdFromPath(path: string): string {
  const match = /(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(path);
  return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}` : "";
}

/** The file with its `status` field set, adding front matter when the file has none. */
export function withStatus(content: string, status: IdeaStatus): string {
  const match = FRONT.exec(content);
  if (!match) return `---\nstatus: ${status}\n---\n\n${content}`;
  const lines = (match[1] ?? "").split(/\r?\n/);
  const index = lines.findIndex((line) => /^status\s*:/.test(line));
  if (index >= 0) lines[index] = `status: ${status}`;
  else lines.push(`status: ${status}`);
  return `---\n${lines.join("\n")}\n---\n${content.slice(match[0].length)}`;
}

/** The file with one more line at its end, such as a link to a paper. */
export function withLine(content: string, line: string): string {
  if (content.includes(line)) return content;
  return `${content.replace(/\s*$/, "")}\n\n${line}\n`;
}

/** Newest first; an idea whose time is unknown goes last. */
export function sortIdeas(ideas: readonly Idea[]): Idea[] {
  return [...ideas].sort(
    (a, b) => (b.created || "").localeCompare(a.created || "") || a.path.localeCompare(b.path),
  );
}

/** Ideas matching every space-separated term (in the body, tags or source); `#tag` terms match tags. */
export function filterIdeas(
  ideas: readonly Idea[],
  options: { query?: string; status?: IdeaStatus | "all"; tag?: string | null },
): Idea[] {
  const terms = (options.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return ideas.filter((idea) => {
    if (options.status && options.status !== "all" && idea.status !== options.status) return false;
    if (options.tag && !idea.tags.includes(options.tag)) return false;
    const haystack = `${idea.body}\n${idea.source?.path ?? ""}`.toLowerCase();
    return terms.every((term) =>
      term.startsWith("#") && term.length > 1
        ? idea.tags.includes(term.slice(1))
        : haystack.includes(term) || idea.tags.some((tag) => tag.includes(term)),
    );
  });
}

/** Every tag in use, most used first. */
export function ideaTags(ideas: readonly Idea[]): string[] {
  const counts = new Map<string, number>();
  for (const idea of ideas)
    for (const tag of idea.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

/** Where an idea goes when it becomes a note: `notes/<title>.md`, numbered when taken. */
export function notePathForIdea(idea: Idea, taken: ReadonlySet<string>): string {
  const base = `notes/${ideaSlug(idea.body, 60)}`;
  let path = `${base}.md`;
  for (let index = 2; taken.has(path); index++) path = `${base}-${index}.md`;
  return path;
}
