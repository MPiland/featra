import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempUserData } from "../app.ts";
import { test } from "../fixtures.ts";

/**
 * Fails a step at once with its app still open, then removes its profile in `finally`, as most specs do (BUG-38): the
 * spec closes its app at the end of `try`, so the evidence fixture closes it after `finally` has run.
 */
test("fails a step with its app open, then removes its profile", async () => {
  const profile = await tempUserData();
  try {
    const { app } = await launch(profile.dir);
    await test.step("read a file the app never wrote", () => readFile(join(profile.dir, "BUG-38-not-there.json")));
    await app.close();
  } finally {
    await profile.dispose();
  }
});
