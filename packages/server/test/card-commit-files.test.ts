/**
 * BUG-81 review: a card commit with more files than are written at once, one at a path with a space and an accent,
 * lands every file with its own text. The index entries go to `update-index --index-info` on standard input, and the
 * blobs are written `HASH_AT_ONCE` at a time. Real git and the real `commitWithCard`; nothing is faked.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitWithCard, type Must } from "../src/card-commit.ts";
import { failed, runGit } from "../src/git-run.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { serializeCard } from "@featra/work-format";

const must: Must = async (root, args, options) => {
  const r = await runGit("git", root, args, options);
  if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
  return r;
};

let repo: CardRepo;

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("STORY-1", "story", null, "New"));
  repo.commit(repo.main, "STORY-1: drafted");
});

afterEach(() => repo.dispose());

describe("BUG-81: a card commit's files", () => {
  it("lands every file with its own text, past the blobs written at once and at a path with a space and an accent", async () => {
    const files = [
      ...Array.from({ length: 10 }, (_, i) => ({ path: `docs/note-${i}.md`, text: `note ${i}\n` })),
      { path: "docs/a b/é.md", text: "spaced and accented\n" },
    ];
    const text = serializeCard(card("STORY-1", "story", null, "In Progress"));
    const parent = repo.git(repo.main, "rev-parse", "main");
    const commit = await commitWithCard(must, repo.main, {
      tree: parent,
      parents: [parent],
      path: cardPath("STORY-1"),
      text,
      message: "STORY-1: handed in",
      files,
    });

    const paths = repo.git(repo.main, "-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", commit).split("\n");
    expect(paths.toSorted()).toEqual(
      [".featra/config.yaml", cardPath("STORY-1"), ...files.map((f) => f.path)].toSorted(),
    );
    for (const f of files) expect(repo.git(repo.main, "show", `${commit}:${f.path}`)).toBe(f.text.trim());
    expect(repo.git(repo.main, "show", `${commit}:${cardPath("STORY-1")}`)).toBe(text.trim());
    expect(repo.git(repo.main, "rev-parse", `${commit}^`)).toBe(parent);
  });
});
