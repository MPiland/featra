/**
 * A plain-language changelog (FEAT-23, ADR 0060), in Keep a Changelog's shape: `## [Unreleased]`, then one
 * `## [<version>] - <date>` section per release, each grouped under `### Added`, `### Changed`, `### Fixed` and
 * `### Removed`. Featra's own CHANGELOG.md is kept this way and its release notes are built from it (STORY-87); new
 * projects get one in the same format (STORY-88). Pure text in, text out, with no imports, so the release tooling runs
 * it with plain `node`.
 */

/** The groups a section's entries go under, in the order they are written. */
export const CHANGE_GROUPS = ["Added", "Changed", "Fixed", "Removed"] as const;
export type ChangeGroup = (typeof CHANGE_GROUPS)[number];

/** A section's entries by group, each entry's text without its `- `. */
export type Changes = Record<ChangeGroup, string[]>;

export interface ChangelogSection {
  /** The release's version, or null for the Unreleased section. */
  version: string | null;
  /** The release's date, `YYYY-MM-DD`; null for Unreleased. */
  date: string | null;
  changes: Changes;
}

export interface Changelog {
  /** Everything before the first section (the title and its note), as written. */
  preamble: string;
  sections: ChangelogSection[];
}

/** One problem with a changelog's text, by its 1-based line. */
export interface ChangelogProblem {
  line: number;
  message: string;
}

/** The title and note a changelog starts with. */
export const CHANGELOG_PREAMBLE = [
  "# Changelog",
  "",
  "What changed in each release, in plain words. New changes go under Unreleased until the next release.",
].join("\n");

/** Why a release with nothing under Unreleased fails, instead of publishing empty notes. */
export const NO_ENTRIES =
  "The changelog needs entries: add a plain-language line for each change under Unreleased in CHANGELOG.md.";

export const noChanges = (): Changes => ({ Added: [], Changed: [], Fixed: [], Removed: [] });

export const hasChanges = (changes: Changes): boolean => CHANGE_GROUPS.some((group) => changes[group].length > 0);

const UNRELEASED = "Unreleased";
const SECTION = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/;
const GROUP = /^### (.+?)\s*$/;
const ENTRY = /^- (.*)$/;
/** A wrapped entry's next line, indented under it. */
const CONTINUATION = /^\s+(\S.*)$/;
/** A card id (`STORY-87`) or a pull request number (`#114`, `PR 114`, `pull request 114`). */
const CARD_ID = /\b(?:EPIC|FEAT|STORY|BUG)-\d+\b/i;
const PR_NUMBER = /(?<![\w&])#\d+\b|\bPR\s*#?\d+\b|\bpull request\s*#?\d+\b/i;

const isGroup = (name: string): name is ChangeGroup => (CHANGE_GROUPS as readonly string[]).includes(name);
const groupList = `${CHANGE_GROUPS.slice(0, -1).join(", ")} or ${CHANGE_GROUPS.at(-1)}`;

interface Parsed {
  changelog: Changelog;
  /** The format's problems: headings and lines it can't read. */
  problems: ChangelogProblem[];
  /** Each entry's first line and its whole text, wrapped lines joined. */
  entries: { line: number; text: string }[];
}

function parse(text: string): Parsed {
  const problems: ChangelogProblem[] = [];
  const preamble: string[] = [];
  const sections: ChangelogSection[] = [];
  const entries: Parsed["entries"] = [];
  let section: ChangelogSection | null = null;
  let group: ChangeGroup | null = null;
  /** The entry a wrapped line continues: its list and the index in `entries`. */
  let open: { list: string[]; entry: number } | null = null;
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  for (const [i, line] of lines.entries()) {
    const at = i + 1;
    const more = open ? CONTINUATION.exec(line) : null;
    if (open && more) {
      const entry = entries[open.entry];
      if (entry) entry.text = `${entry.text} ${more[1]}`;
      open.list[open.list.length - 1] = entry?.text ?? "";
      continue;
    }
    open = null;
    const heading = SECTION.exec(line);
    if (heading) {
      const name = heading[1] ?? "";
      const version = name === UNRELEASED ? null : name;
      const date = version === null ? null : (heading[2] ?? null);
      if (version !== null && date === null) {
        problems.push({ line: at, message: `"${line}" needs a date: ## [${name}] - YYYY-MM-DD.` });
      }
      section = { version, date, changes: noChanges() };
      sections.push(section);
      group = null;
      continue;
    }
    if (!section) {
      if (line.startsWith("## ")) {
        problems.push({ line: at, message: `"${line}" isn't a section: ## [Unreleased] or ## [<version>] - <date>.` });
      }
      preamble.push(line);
      continue;
    }
    const groupHeading = GROUP.exec(line);
    const entry = ENTRY.exec(line);
    if (groupHeading) {
      const name = groupHeading[1] ?? "";
      group = isGroup(name) ? name : null;
      if (!group) problems.push({ line: at, message: `"${name}" isn't a group: use ${groupList}.` });
    } else if (entry && group) {
      const list = section.changes[group];
      list.push((entry[1] ?? "").trim());
      entries.push({ line: at, text: (entry[1] ?? "").trim() });
      open = { list, entry: entries.length - 1 };
    } else if (entry) {
      problems.push({ line: at, message: `This entry isn't under a group: put it under ${groupList}.` });
    } else if (line.trim() !== "") {
      problems.push({ line: at, message: `"${line.trim()}" isn't an entry: start it with "- ", under a group.` });
    }
  }
  return { changelog: { preamble: preamble.join("\n").trimEnd(), sections }, problems, entries };
}

/** The changelog in `text`. Lines it can't read are left out; `changelogProblems` names them. */
export const parseChangelog = (text: string): Changelog => parse(text).changelog;

/** The Unreleased section's entries; none when there is no such section. */
export const unreleasedChanges = (changelog: Changelog): Changes =>
  changelog.sections.find((s) => s.version === null)?.changes ?? noChanges();

/** A section's entries as Markdown lines: each group that has entries under `heading`, then its entries as a list. */
export function formatChanges(changes: Changes, heading = "###"): string[] {
  const lines: string[] = [];
  for (const group of CHANGE_GROUPS) {
    const entries = changes[group];
    if (entries.length === 0) continue;
    lines.push(`${heading} ${group}`, "");
    for (const entry of entries) lines.push(`- ${entry}`);
    lines.push("");
  }
  return lines;
}

const sectionHeading = (section: ChangelogSection): string =>
  section.version === null ? `## [${UNRELEASED}]` : `## [${section.version}] - ${section.date ?? ""}`;

/** The changelog's text, each section's empty groups left out, ending with one newline. */
export function formatChangelog(changelog: Changelog): string {
  const lines = [changelog.preamble, ""];
  for (const section of changelog.sections) lines.push(sectionHeading(section), "", ...formatChanges(section.changes));
  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * The changelog with the Unreleased entries moved under a new section for `version`, dated `date` (`YYYY-MM-DD`), and
 * an empty Unreleased section above it. Cutting a release does this in its version-bump pull request (ADR 0060).
 */
export function cutRelease(text: string, version: string, date: string): string {
  const changelog = parseChangelog(text);
  const unreleased = changelog.sections.find((s) => s.version === null);
  if (!unreleased || !hasChanges(unreleased.changes)) throw new Error(NO_ENTRIES);
  if (changelog.sections.some((s) => s.version === version)) {
    throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  }
  const others = changelog.sections.filter((s) => s !== unreleased);
  return formatChangelog({
    ...changelog,
    sections: [
      { version: null, date: null, changes: noChanges() },
      { version, date, changes: unreleased.changes },
      ...others,
    ],
  });
}

/** What is wrong with one entry's words: a card id or a pull request number. Null when it is fine. */
export function entryProblem(entry: string): string | null {
  const card = CARD_ID.exec(entry);
  if (card) return `"${entry}" names a card (${card[0]}). Say what changed in plain words instead.`;
  const pr = PR_NUMBER.exec(entry);
  if (pr) return `"${entry}" names a pull request (${pr[0]}). Say what changed in plain words instead.`;
  return null;
}

/**
 * Every problem with a changelog's text, by line: a heading or line out of the format, an entry naming a card or a
 * pull request, a missing Unreleased section and a section listed twice. None for a good changelog.
 */
export function changelogProblems(text: string): ChangelogProblem[] {
  const { changelog, problems, entries } = parse(text);
  for (const entry of entries) {
    const message = entryProblem(entry.text);
    if (message) problems.push({ line: entry.line, message });
  }
  if (!changelog.sections.some((s) => s.version === null)) {
    problems.push({ line: 1, message: "CHANGELOG.md has no ## [Unreleased] section." });
  }
  const seen = new Set<string>();
  for (const section of changelog.sections) {
    const key = section.version ?? UNRELEASED;
    if (seen.has(key)) problems.push({ line: 1, message: `CHANGELOG.md has more than one ${key} section.` });
    seen.add(key);
  }
  return problems.toSorted((a, b) => a.line - b.line);
}
