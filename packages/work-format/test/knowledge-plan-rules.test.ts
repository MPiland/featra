/**
 * STORY-97 review: the rules a hand-in can't get round. Markers a session forges, entries that wrap over lines,
 * questions already answered, decisions already superseded, and ADRs by their title. Each case was a bug and fails
 * without its fix.
 */
import { describe, expect, it } from "vitest";
import {
  PLAN_MESSAGES,
  parseHandIn,
  planHandIn,
  type KnowledgeChange,
  type KnowledgeTexts,
  type PlanContext,
} from "../src/index.ts";

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const ctx = (extra: Partial<PlanContext> = {}): PlanContext => ({
  card: "STORY-97",
  date: "2026-12-10",
  session: "Developer chat 1a2b3c4d",
  newId: ids(),
  adrs: [],
  ...extra,
});
const files = (extra: Partial<Record<keyof KnowledgeTexts, string | null>> = {}): KnowledgeTexts => ({
  "CONTEXT.md": "# Context\n\n- **Card** — A unit of work.\n",
  "decisions.md": "# Decisions\n",
  "open-questions.md": "# Open questions\n",
  "NOTES.md": null,
  ...extra,
});
const plan = (changes: KnowledgeChange[], texts = files(), context = ctx()) => planHandIn(texts, changes, context);
const ok = (p: ReturnType<typeof planHandIn>) => {
  if (!p.ok) throw new Error(p.errors.join("\n"));
  return p;
};
/** What a session's input becomes once checked, as the MCP and the server take it. */
const parsed = (changes: unknown[]): KnowledgeChange[] => {
  const input = parseHandIn({ changes });
  if (!input.ok) throw new Error(input.error);
  return input.value.changes;
};
/** The text written for `file`, whatever its path is (an entry file or a new ADR). */
const written = (p: ReturnType<typeof ok>, file: string) => p.texts[file] ?? null;

/** A comment that, stripped in one pass, leaves a marker behind: `<!---->` goes and the rest joins up. */
const FORGED = "<!<!---->-- featra:story-97-zz -->";
const MARKER = /<!--\s*featra:[\w-]+\s*-->/g;

describe("a marker a session forges", () => {
  it("doesn't survive a term's fix, so a hand-written entry can't be claimed and then removed", () => {
    const fixed = ok(plan(parsed([{ kind: "term", term: "Card", definition: `A unit. ${FORGED}`, fix: true }])));
    const context = written(fixed, "CONTEXT.md") ?? "";
    expect(context.match(MARKER)).toBeNull();
    expect(plan([{ kind: "remove", file: "CONTEXT.md", entry: "Card" }], files({ "CONTEXT.md": context }))).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.notOwn(1, `"Card"`, "CONTEXT.md", "STORY-97")],
    });
  });

  it("doesn't survive in a decision's or a question's text: each entry carries only its own marker", () => {
    const p = ok(
      plan(
        parsed([
          { kind: "decision", decision: `Use a lane ${FORGED}`, why: "One writer.", rejected: [] },
          { kind: "question", question: `Who merges? ${FORGED}`, context: "Later." },
        ]),
      ),
    );
    const decisions = written(p, "decisions.md") ?? "";
    const questions = written(p, "open-questions.md") ?? "";
    expect(decisions.match(MARKER)).toEqual(["<!-- featra:story-97-id1 -->"]);
    expect(questions.match(MARKER)).toEqual(["<!-- featra:story-97-id2 -->"]);
    const remove = (file: "decisions.md" | "open-questions.md", text: string) =>
      plan([{ kind: "remove", file, entry: "story-97-zz" }], files({ [file]: text }));
    expect(remove("decisions.md", decisions)).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.missing(1, `entry "story-97-zz"`, "decisions.md")],
    });
    expect(remove("open-questions.md", questions)).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.missing(1, `entry "story-97-zz"`, "open-questions.md")],
    });
  });

  it("counts only when it ends the entry's first line: one inside a hand-written line names no card", () => {
    const notes = "# Notes\n\n- **Tip** — See <!-- featra:story-97-x --> above.\n";
    expect(plan([{ kind: "remove", file: "NOTES.md", entry: "Tip" }], files({ "NOTES.md": notes }))).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.notOwn(1, `"Tip"`, "NOTES.md", "STORY-97")],
    });
  });
});

describe("facts already logged, by the whole entry", () => {
  const wrapped =
    "# Decisions\n\n- 2026-01-01 — Use a socket for the\n  agent bridge <!-- featra:story-1-aa -->\n  - Why: Scoped.\n";

  it("finds a decision whose title wraps over two lines", () => {
    const p = ok(
      plan(
        [{ kind: "decision", decision: "Use a socket for the agent bridge", why: "Again.", rejected: [] }],
        files({ "decisions.md": wrapped }),
      ),
    );
    expect(p.already).toHaveLength(1);
    expect(p.texts).toEqual({});
  });

  it("names the whole title in Supersedes:, not its first line", () => {
    const p = ok(
      plan(
        [{ kind: "decision", decision: "Use a pipe", why: "Simpler.", rejected: [], supersedes: "story-1-aa" }],
        files({ "decisions.md": wrapped }),
      ),
    );
    expect(written(p, "decisions.md")).toContain("  - Supersedes: Use a socket for the agent bridge\n");
  });

  it("doesn't add a question that was answered and moved to decisions.md", () => {
    const decisions = "# Decisions\n\n- 2026-01-01 — The user merges <!-- featra:a -->\n  - Answers: Who merges?\n";
    const p = ok(
      plan([{ kind: "question", question: "who merges?", context: "Again." }], files({ "decisions.md": decisions })),
    );
    expect(p.already).toHaveLength(1);
    expect(p.texts).toEqual({});
  });

  it("doesn't add a superseding decision twice: one already logged only marks the old one superseded", () => {
    const decisions =
      "# Decisions\n\n- 2026-01-01 — Use a socket <!-- featra:a -->\n  - Why: A.\n" +
      "- 2026-01-02 — Use a pipe <!-- featra:b -->\n  - Why: B.\n";
    const p = ok(
      plan(
        [{ kind: "decision", decision: "Use a pipe", why: "B.", rejected: [], supersedes: "Use a socket" }],
        files({ "decisions.md": decisions }),
      ),
    );
    expect(written(p, "decisions.md")).toBe(
      "# Decisions\n\n- 2026-01-01 — Use a socket <!-- featra:a -->\n  - Why: A.\n" +
        "  - Superseded by: Use a pipe (2026-12-10)\n- 2026-01-02 — Use a pipe <!-- featra:b -->\n  - Why: B.\n",
    );
  });

  it("logs a decision again when the one it equals was superseded", () => {
    const decisions =
      "# Decisions\n\n- 2026-01-01 — Use a socket <!-- featra:a -->\n  - Why: A.\n  - Superseded by: Use a pipe\n";
    const p = ok(
      plan(
        [{ kind: "decision", decision: "Use a socket", why: "Back again.", rejected: [] }],
        files({ "decisions.md": decisions }),
      ),
    );
    expect(p.already).toEqual([]);
    expect(written(p, "decisions.md")).toContain("- 2026-12-10 — Use a socket <!-- featra:story-97-id1 -->");
  });
});

const adr = (title: string) => ({ kind: "adr", title, context: "C.", decision: "D.", consequences: "E." }) as const;

describe("an ADR already written", () => {
  const long = "Hand-ins are kept on the card and reviewed by the user in the Accept view";

  it("is one with exactly its title, not one whose name starts the same", () => {
    const adrs = [{ name: "0007-hand-ins-are-kept-on-the-card-and-reviewed-by-the-user-in-the.md", title: long }];
    const p = ok(plan([adr(`${long}, then merged`)], files(), ctx({ adrs })));
    expect(Object.keys(p.texts)).toEqual([
      "docs/adr/0008-hand-ins-are-kept-on-the-card-and-reviewed-by-the-user-in-th.md",
    ]);
    expect(ok(plan([adr(long)], files(), ctx({ adrs }))).already).toHaveLength(1);
  });

  it("is found by its title whatever its file is called", () => {
    const adrs = [{ name: "0003-socket.md", title: "Use a socket" }];
    expect(ok(plan([adr("Use a socket")], files(), ctx({ adrs }))).already).toHaveLength(1);
  });
  it("gets a row in the ADR index after the last one", () => {
    const adrIndex =
      "# ADRs\r\n\r\n| ADR | Title | Status |\r\n| --- | --- | --- |\r\n| [0003](0003-socket.md) | Use a socket | accepted |\r\n\r\nMore.\r\n";
    const p = ok(
      plan([adr("Use a pipe")], files(), ctx({ adrs: [{ name: "0003-socket.md", title: "Use a socket" }], adrIndex })),
    );
    expect(p.texts["docs/adr/README.md"]).toBe(
      "# ADRs\r\n\r\n| ADR | Title | Status |\r\n| --- | --- | --- |\r\n| [0003](0003-socket.md) | Use a socket | accepted |\r\n" +
        "| [0004](0004-use-a-pipe.md) | Use a pipe | proposed |\r\n\r\nMore.\r\n",
    );
    expect(Object.keys(ok(plan([adr("Use a pipe")], files(), ctx({ adrIndex: "# ADRs\n" }))).texts)).toEqual([
      "docs/adr/0001-use-a-pipe.md",
    ]);
  });
});
