/** BUG-99: the app's log says so when Featra commits its own card and leaves a git hook's version uncommitted. */
import { expect, it } from "vitest";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import { createServices } from "../src/services.ts";
import { clock, draftFixture, input } from "./draft-review-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { untimedLog } from "./untimed-log.ts";

const f = draftFixture();
const connection: Connection = { push: () => {}, keep: () => {}, unwatch: () => false };

withoutInheritedGitConfig();

/** A draft in chat `chat`, one of whose stories a pre-commit hook then changes: the feature, and that story's path. */
async function draftAHookChanges(chat: string) {
  const made = await f.writer.draft(f.repo.main, chat, input);
  const name = (await f.files()).find((n) => n.startsWith(`${made.stories[0] ?? ""}-`)) ?? "";
  const path = `.featra/cards/${name}`;
  f.hook(`sed 's/^title:.*/title: Hooked/' ${path} > t && mv t ${path}\ngit add ${path}`);
  return { feature: made.feature, path };
}

it("logs the card a hook changed while a draft was approved, until the server closes", async () => {
  const logged: string[] = [];
  const allowed = createAllowedProjects();
  allowed.set([f.repo.main]);
  const services = createServices({ allowed, log: untimedLog(logged), now: () => clock });
  const { feature, path } = await draftAHookChanges("chat-1");
  await services.api("draft.approve", { dir: f.repo.main, id: feature }, 1, connection);
  const said = `${path} in ${f.repo.main} was changed by a git hook or another program while Featra saved it. Featra committed its own version; the other one is left uncommitted.`;
  expect(logged).toEqual([said]);

  await services.close();
  const again = await draftAHookChanges("chat-2");
  await f.review.approve(f.repo.main, again.feature);
  expect(f.status()).toContain(` M ${again.path}`);
  expect(logged).toEqual([said]);
});
