/**
 * A plain-language changelog (FEAT-23, ADR 0060), in Keep a Changelog's shape: `## [Unreleased]`, then one
 * `## [<version>] - <date>` section per release, each grouped under `### Added`, `### Changed`, `### Fixed` and
 * `### Removed`, one line per entry. Featra's own CHANGELOG.md is kept this way and its release notes are built from it
 * (STORY-87); new projects get one in the same format (STORY-88). Pure text in, text out, with no imports, so the
 * release tooling runs it with plain `node`.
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

/** Where a project keeps its changelog, from the project's folder. */
export const CHANGELOG_FILE = "CHANGELOG.md";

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

/** Several sections' entries combined under each group, in the order given. */
export function mergeChanges(list: readonly Changes[]): Changes {
  const merged = noChanges();
  for (const changes of list) for (const group of CHANGE_GROUPS) merged[group].push(...changes[group]);
  return merged;
}

const UNRELEASED = "Unreleased";
const SECTION = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/;
const GROUP = /^### (.+?)\s*$/;
/** An entry: `- ` and its text, all on one line. `-` alone is an empty one. */
const ENTRY = /^-(?:\s(.*))?$/;
const INDENTED = /^\s+(\S.*)$/;
const NESTED_LIST = /^[-*+]\s/;
/**
 * A card id: `STORY-87`, `story_87`, or `STORY 87` in capitals (so "a bug 2 people hit" passes). A pull request or
 * issue number: `#114` (not `#000000`, a colour, or `C#`), `PR 114`, `PR #115`, `PR-115`, `GH-115`, `/pull/115`, or
 * `pull request 9`.
 */
const CARD_ID = /\b(?:EPIC|FEAT|STORY|BUG)[-_]\d+\b|\b(?:EPIC|FEAT|STORY|BUG) \d+\b/;
const CARD_ID_ANY_CASE = /\b(?:EPIC|FEAT|STORY|BUG)[-_]\d+\b/i;
const PR_NUMBER = /(?<![\w&/])#[1-9]\d*\b|\b(?:PR|GH)[\s_-]*#?\d+\b|\/(?:pull|issues)\/\d+\b|\bpull request\s*#?\d+\b/i;

const isGroup = (name: string): name is ChangeGroup => (CHANGE_GROUPS as readonly string[]).includes(name);
/** The groups in words: "Added, Changed, Fixed or Removed". */
export const CHANGE_GROUP_LIST = `${CHANGE_GROUPS.slice(0, -1).join(", ")} or ${CHANGE_GROUPS.at(-1)}`;
const notSection = (line: string) => `"${line}" isn't a section: ## [Unreleased] or ## [<version>] - <date>.`;

interface Parsed {
  changelog: Changelog;
  /** The format's problems: headings and lines it can't read. */
  problems: ChangelogProblem[];
  /** Each entry's line and text. */
  entries: ChangelogProblem[];
  /** Each section heading's line, in the order of `changelog.sections`. */
  headings: number[];
}

/** What is wrong with an indented line: entries, lists and headings each start at the beginning of their line. */
function indentedProblem(text: string, afterEntry: boolean): string {
  if (NESTED_LIST.test(text)) return `"${text}" is a nested list: make each change its own entry.`;
  if (text.startsWith("#")) return `"${text}" is indented: start headings at the beginning of the line.`;
  if (afterEntry) return `Each entry is one line: join "${text}" to the entry above.`;
  return `"${text}" isn't an entry: start it with "- ", under a group.`;
}

function parse(text: string): Parsed {
  const problems: ChangelogProblem[] = [];
  const preamble: string[] = [];
  const sections: ChangelogSection[] = [];
  const entries: ChangelogProblem[] = [];
  const headings: number[] = [];
  let section: ChangelogSection | null = null;
  let group: ChangeGroup | null = null;
  let afterEntry = false;
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  for (const [i, line] of lines.entries()) {
    const at = i + 1;
    const wasEntry = afterEntry;
    afterEntry = false;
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
      headings.push(at);
      group = null;
      continue;
    }
    if (line.startsWith("## ")) problems.push({ line: at, message: notSection(line) });
    if (!section) {
      preamble.push(line);
      continue;
    }
    if (line.startsWith("## ")) continue;
    const groupHeading = GROUP.exec(line);
    const entry = ENTRY.exec(line);
    const indented = INDENTED.exec(line);
    if (groupHeading) {
      const name = groupHeading[1] ?? "";
      group = isGroup(name) ? name : null;
      if (!group) problems.push({ line: at, message: `"${name}" isn't a group: use ${CHANGE_GROUP_LIST}.` });
    } else if (entry) {
      const words = (entry[1] ?? "").trim();
      if (!group) {
        problems.push({ line: at, message: `This entry isn't under a group: put it under ${CHANGE_GROUP_LIST}.` });
      } else if (words === "") {
        problems.push({ line: at, message: "This entry is empty: say what changed, or remove the line." });
      } else {
        section.changes[group].push(words);
        entries.push({ line: at, message: words });
        afterEntry = true;
      }
    } else if (indented) {
      problems.push({ line: at, message: indentedProblem(indented[1] ?? "", wasEntry) });
    } else if (line.trim() !== "") {
      problems.push({ line: at, message: `"${line.trim()}" isn't an entry: start it with "- ", under a group.` });
    }
  }
  return { changelog: { preamble: preamble.join("\n").trimEnd(), sections }, problems, entries, headings };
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

/** The changelog a new project starts with (STORY-88): the title and note, and an empty Unreleased section. */
export const newChangelog = (): string =>
  formatChangelog({ preamble: CHANGELOG_PREAMBLE, sections: [{ version: null, date: null, changes: noChanges() }] });

/** What is wrong with one entry's words: a card id or a pull request or issue number. Null when it is fine. */
export function entryProblem(entry: string): string | null {
  const card = CARD_ID.exec(entry) ?? CARD_ID_ANY_CASE.exec(entry);
  if (card) return `"${entry}" names a card (${card[0]}). Say what changed in plain words instead.`;
  const pr = PR_NUMBER.exec(entry);
  if (pr) return `"${entry}" names a pull request or issue number (${pr[0]}). Say what changed in plain words instead.`;
  return null;
}

/**
 * Every problem with a changelog's text, by line: a heading or line out of the format, an entry naming a card or a
 * pull request, a missing Unreleased section and a section listed twice. None for a good changelog.
 */
export function changelogProblems(text: string): ChangelogProblem[] {
  const { changelog, problems, entries, headings } = parse(text);
  for (const entry of entries) {
    const message = entryProblem(entry.message);
    if (message) problems.push({ line: entry.line, message });
  }
  if (!changelog.sections.some((s) => s.version === null)) {
    problems.push({ line: 1, message: "CHANGELOG.md has no ## [Unreleased] section." });
  }
  const seen = new Set<string>();
  for (const [i, section] of changelog.sections.entries()) {
    const key = section.version ?? UNRELEASED;
    if (seen.has(key)) {
      problems.push({ line: headings[i] ?? 1, message: `CHANGELOG.md has more than one ${key} section.` });
    }
    seen.add(key);
  }
  return problems.toSorted((a, b) => a.line - b.line);
}

/** The problems as one message, a `CHANGELOG.md line N: …` line each. */
export const problemsMessage = (problems: readonly ChangelogProblem[]): string =>
  problems.map((p) => `CHANGELOG.md line ${p.line}: ${p.message}`).join("\n");

/**
 * The changelog with the Unreleased entries moved under a new section for `version`, dated `date` (`YYYY-MM-DD`), and
 * an empty Unreleased section above it. Cutting a release does this in its version-bump pull request (ADR 0060). It
 * refuses a changelog with any problem, since a line it can't read would be lost from the text it writes back.
 */
export function cutRelease(text: string, version: string, date: string): string {
  const changelog = parseChangelog(text);
  const unreleased = changelog.sections.find((s) => s.version === null);
  if (!unreleased || !hasChanges(unreleased.changes)) throw new Error(NO_ENTRIES);
  const problems = changelogProblems(text);
  if (problems.length > 0) {
    throw new Error(`Fix CHANGELOG.md before cutting a release, so no line is lost:\n${problemsMessage(problems)}`);
  }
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
