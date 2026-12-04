/**
 * STORY-88: the changelog rule reaches the built-in Developer and Dev Lead presets through the real role registry, on
 * a real project folder, and never overwrites a preset the user has edited (AC4).
 */
import { afterEach, describe, expect, it } from "vitest";
import { DEV_LEAD_CHANGELOG_RULE, DEV_LEAD_ROLE, DEVELOPER_CHANGELOG_RULE } from "@featra/work-format";
import { roleWorld } from "./role-world.ts";

const worlds: Awaited<ReturnType<typeof roleWorld>>[] = [];
const world = async () => {
  const w = await roleWorld();
  worlds.push(w);
  return w;
};
afterEach(async () => {
  for (const w of worlds.splice(0)) await w.dispose();
});

describe("AC1, AC2: a project that hasn't edited the presets", () => {
  it("starts Developer and Dev Lead chats with the changelog rule, and writes nothing to the project", async () => {
    const w = await world();
    expect((await w.registry.get(w.dir, "developer"))?.prompt).toContain(DEVELOPER_CHANGELOG_RULE);
    expect((await w.registry.get(w.dir, DEV_LEAD_ROLE))?.prompt).toContain(DEV_LEAD_CHANGELOG_RULE);
    expect(await w.contents(w.dir)).toEqual({});
  });
});

describe("AC4: presets the user has edited are not overwritten", () => {
  it("an edited Developer prompt stays the user's own, and its file is left byte for byte", async () => {
    const w = await world();
    await w.registry.edit(w.dir, { action: "save", id: "developer", prompt: "Ship small.", model: "opus" });
    const before = await w.contents(w.dir);
    const developer = await w.registry.get(w.dir, "developer");
    expect(developer).toMatchObject({ prompt: "Ship small.", source: { kind: "built-in", edited: true } });
    expect(developer?.prompt).not.toContain(DEVELOPER_CHANGELOG_RULE);
    await w.registry.read(w.dir);
    expect(await w.contents(w.dir)).toEqual(before);
  });

  it("a hand-edited Dev Lead file keeps its prompt", async () => {
    const w = await world();
    const text = "---\neffort: max\n---\nReview hard.";
    await w.put(w.dir, ".featra/roles/dev-lead.md", text);
    expect(await w.registry.get(w.dir, DEV_LEAD_ROLE)).toMatchObject({ prompt: "Review hard.", effort: "max" });
    expect(await w.read(`${w.dir}/.featra/roles/dev-lead.md`)).toBe(text);
  });

  it("an edit that leaves the prompt alone keeps following the built-in's, rule included", async () => {
    const w = await world();
    await w.registry.edit(w.dir, { action: "save", id: "developer", model: "haiku" });
    expect(await w.registry.get(w.dir, "developer")).toMatchObject({
      model: "haiku",
      source: { kind: "built-in", edited: true },
    });
    expect((await w.registry.get(w.dir, "developer"))?.prompt).toContain(DEVELOPER_CHANGELOG_RULE);
  });
});
