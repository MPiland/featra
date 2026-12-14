/**
 * The ADRs a hand-in writes (STORY-97, ADR 0067): numbered after the project's own, in the shape they take, with a row
 * in the ADR index; and an ADR already there is the one with exactly its title.
 */
import type { KnowledgeChange } from "./knowledge-change.ts";

/** An ADR file of the project: its name in `docs/adr/`, and its title as its heading has it. */
export interface AdrFile {
  name: string;
  title: string | null;
}

/** The ADR index, in `docs/adr/`. */
export const ADR_INDEX = "README.md";

/** An ADR's title, as its heading names it (`# 0067 — Title`), or null when it has none. */
export function adrTitle(text: string): string | null {
  const heading = /^#[ \t]+(.+)$/m.exec(text)?.[1] ?? "";
  const title = heading.replace(/^\d{1,5}\s*[—–:.-]\s*/, "").trim();
  return title || null;
}

const adrSlug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "") || "decision";

/** A new ADR's file name, numbered after `names`, from its title. */
export function adrName(title: string, names: readonly string[]): string {
  const top = Math.max(0, ...names.map((n) => Number(/^(\d{4})-/.exec(n)?.[1] ?? 0)));
  return `${String(top + 1).padStart(4, "0")}-${adrSlug(title)}.md`;
}

/** An ADR in the shape the project's own take: a numbered title, its date and status, then its three sections. */
export function formatAdr(name: string, change: Extract<KnowledgeChange, { kind: "adr" }>, date: string): string {
  const number = name.slice(0, 4);
  return [
    `# ${number} — ${change.title}`,
    "",
    `Date: ${date} · Status: proposed`,
    "",
    "## Context",
    "",
    change.context,
    "",
    "## Decision",
    "",
    change.decision,
    "",
    "## Consequences",
    "",
    change.consequences,
    "",
  ].join("\n");
}

/**
 * The ADR index with a row for the new ADR after its last row, in the file's own line ending; null when the index has
 * no table to add it to.
 */
export function withAdrRow(index: string, name: string, title: string): string | null {
  const lines = index.split(/(?<=\n)/);
  const last = lines.findLastIndex((l) => /^\|\s*\[\d{4}\]/.test(l));
  if (last < 0) return null;
  const eol = (lines[last] ?? "").endsWith("\r\n") ? "\r\n" : "\n";
  const row = `| [${name.slice(0, 4)}](${name}) | ${title.replaceAll("|", "\\|")} | proposed |`;
  const after = lines[last]?.endsWith("\n") ? "" : eol;
  lines.splice(last + 1, 0, `${after}${row}${after ? "" : eol}`);
  return lines.join("");
}
