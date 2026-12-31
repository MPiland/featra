/**
 * Whether a commit of a base has a feature's work, told by the lines the feature added and took out (BUG-138, ADR 0037).
 * Merging the work once more can't tell when the base changed a line right beside them, as it does in a changelog. Lines
 * that are gone say nothing by themselves: later work also moves, indents and rewrites them, so the commit that took
 * them has the last word.
 */
import { createHash } from "node:crypto";
import { CARDS_DIR } from "@featra/work-format";
import { remembering } from "./remembering.ts";

/** A feature's work: what changed in its `files` from commit `without` to `work`; the base had `before` ahead of it. */
export interface Work {
  before: string;
  without: string;
  work: string;
  files: string[];
}

/** How often each line is there. */
type Lines = Map<string, number>;

/** What one file got and lost. */
interface Edit {
  created: boolean;
  added: Lines;
  gone: Lines;
}

/** Git's letter for what happened to a file, and its patch. */
interface Patch {
  status: string;
  text: string;
}
type Patches = Map<string, Patch>;

export interface LinesDeps {
  must: (top: string, args: string[]) => Promise<string>;
  /** The files outside the cards that differ between two commits. */
  changed: (top: string, from: string, to: string) => Promise<string[]>;
  /** How many commits that changed the work's files are looked at for the one that took its lines. */
  looks: number;
}

const PATCH = ["-r", "-p", "--raw", "-z", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv"];
const LOG = ["log", "--first-parent", "--diff-merges=first-parent", "--full-diff", "--format=%x00%x00commit%x00%x00"];
/** How a commit starts in what that says: no name and no patch has it. */
const COMMIT = "\0\0commit\0\0";
/** More of the files' names than this is left out of a command, which then compares all files: Windows has a limit. */
const LONGEST = 16_000;

/** `lines` without one of `other` for each: a line that only moved is neither added nor gone. */
function minus(lines: Lines, other: Lines): Lines {
  const left = [...lines].map(([line, n]): [string, number] => [line, n - (other.get(line) ?? 0)]);
  return new Map(left.filter(([, n]) => n > 0));
}
const within = (some: Lines, all: Lines) => [...some].every(([line, n]) => (all.get(line) ?? 0) >= n);
const apart = (a: Lines, b: Lines) => [...a.keys()].every((line) => !b.has(line));
const linesOf = (edit: Edit) => edit.added.size + edit.gone.size > 0;

function count(lines: string[]): Lines {
  const counts: Lines = new Map();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

/** The lines each place of `patch` got and lost; blank ones and the space at a line's end don't count. */
const placesOf = ({ text }: Patch) =>
  text
    .split("\n@@ ")
    .slice(1)
    .map((place) => {
      const lines = place.split("\n").slice(1);
      const side = (sign: string) =>
        lines.flatMap((line) => (line.startsWith(sign) ? [line.slice(1).trimEnd()] : [])).filter(Boolean);
      return { added: side("+"), gone: side("-") };
    });

function editOf(patch: Patch): Edit {
  const places = placesOf(patch);
  const [added, gone] = [count(places.flatMap((p) => p.added)), count(places.flatMap((p) => p.gone))];
  return { created: patch.status === "A", added: minus(added, gone), gone: minus(gone, added) };
}
const editsOf = (patches: Patches) => new Map([...patches].map(([file, patch]) => [file, editOf(patch)]));

/** What git's raw list and patch, `out`, say of each file. */
function patchesIn(out: string): Patches {
  const end = out.indexOf("\0\0");
  if (end < 0) return new Map();
  const listed = out.slice(0, end).split("\0");
  const texts = `\n${out.slice(end + 2)}`.split("\ndiff --git ").slice(1);
  const patches: Patches = new Map();
  for (let i = 0; i + 1 < listed.length; i += 2) {
    const status = listed[i]?.split(" ").at(-1) ?? "";
    // A file that became a link, say, has a patch for each.
    const own = texts.splice(0, status === "T" ? 2 : 1);
    patches.set(listed[i + 1] ?? "", { status, text: status === "T" ? "" : (own[0] ?? "") });
  }
  return patches;
}

/** The lines `commit` put anywhere outside the cards, however indented, but for those that `own` had taken out there. */
const putBy = (commit: Patches, own: ReadonlyMap<string, Edit>): Lines =>
  count(
    [...commit].flatMap(([file, patch]) => {
      if (file.startsWith(`${CARDS_DIR}/`)) return [];
      const back = own.get(file)?.gone;
      return [...editOf(patch).added].flatMap(([line, n]) =>
        back?.has(line) ? [] : Array<string>(n).fill(line.trim()),
      );
    }),
  );

/**
 * Whether the work `own`, whose lines are gone, goes on in another form: of each file, the newest of the commits `later`
 * that took lines of it counts, and those put more of them elsewhere, or others in their place, than they only took out.
 */
function goesOn(own: ReadonlyMap<string, Edit>, later: Patches[]): boolean {
  const put = new Map<Patches, Lines>();
  let [kept, out] = [0, 0];
  for (const [file, mine] of own) {
    for (const commit of later) {
      const patch = commit.get(file);
      if (!patch) continue;
      const edit = editOf(patch);
      const took = (line: string) => edit.gone.has(line) && (patch.status === "D" || mine.added.has(line));
      const places = placesOf(patch).map(({ added, gone }) => ({
        taken: gone.filter(took),
        others: added.filter((line) => edit.added.has(line) && !mine.gone.has(line)).length,
      }));
      if (places.every((p) => p.taken.length === 0)) continue;
      const elsewhere = put.get(commit) ?? putBy(commit, own);
      put.set(commit, elsewhere);
      for (const { taken, others } of places) {
        const moved = taken.filter((line) => {
          const n = elsewhere.get(line.trim()) ?? 0;
          elsewhere.set(line.trim(), n - 1);
          return n > 0;
        }).length;
        const stays = Math.max(moved, Math.min(taken.length, others));
        kept += stays;
        out += taken.length - stays;
      }
      break;
    }
  }
  return kept > out;
}

/** What keeps a git command to `files`. */
function only(files: string[]): string[] {
  const paths = files.map((f) => `:(top,literal)${f}`);
  return paths.join(" ").length > LONGEST ? [] : ["--", ...paths];
}

export function createRevertLines({ must, changed, looks }: LinesDeps) {
  const edits = remembering<Map<string, Edit>>();
  const answers = remembering<boolean | null>();

  /** What changed in `files` from one commit to another. */
  const between = async (top: string, from: string, to: string, files: string[]) =>
    editsOf(patchesIn(await must(top, ["diff-tree", ...PATCH, from, to, ...only(files)])));

  /** All that each commit of the own line of `at` since `work` changed that changed one of `files`, the newest first. */
  async function since(top: string, work: string, at: string, files: string[]): Promise<Patches[]> {
    const out = await must(top, [...LOG, `--max-count=${looks}`, ...PATCH, `${work}..${at}`, ...only(files)]);
    const commits = out.split(COMMIT).slice(1);
    return commits.map((commit) => patchesIn(commit.slice(commit.indexOf(":"))));
  }

  /**
   * Whether commit `at` has the work, or lacks it; null in between. Its lines are gone when each file is as `before`, or,
   * where the file was there already, has none of the lines the feature added and all that it took out. The base then
   * lacks it, unless it goes on in another form. It has it too when none of its lines were taken out of a file since, and
   * none it took out are back.
   */
  return async (top: string, { before, without, work, files }: Work, at: string): Promise<boolean | null> => {
    const which = createHash("sha256").update(files.join("\0")).digest("hex");
    return answers([before, without, work, at, which].join(" "), async () => {
      if (files.length === 0) return null;
      const differ = new Set(await changed(top, before, at));
      const own = await edits(`${without} ${work} ${which}`, () => between(top, without, work, files));
      const asBefore = !files.some((f) => differ.has(f));
      const now = asBefore ? new Map<string, Edit>() : await between(top, work, at, files);
      const gone = (f: string) => {
        if (!differ.has(f)) return true;
        const [mine, then] = [own.get(f), now.get(f)];
        if (!mine || !then || mine.created || !linesOf(mine)) return false;
        return within(mine.added, then.gone) && within(mine.gone, then.added);
      };
      if (files.every(gone)) return goesOn(own, await since(top, work, at, files));
      const has = ([f, mine]: [string, Edit]) => {
        const then = now.get(f);
        return (
          !then || (linesOf(mine) && linesOf(then) && apart(mine.added, then.gone) && apart(mine.gone, then.added))
        );
      };
      return own.size > 0 && [...own].every(has) ? true : null;
    });
  };
}

export type RevertLines = ReturnType<typeof createRevertLines>;
