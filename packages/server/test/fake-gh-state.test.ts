/**
 * The fake GitHub's state file, read by each `gh` call while a test changes it (BUG-65): every call sees the old state
 * or the new one, never a file half written. A call that read it half written failed, and a poller's read with it.
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FAKE_GH_SCRIPT, fakeGh, type FakeGh } from "./fake-gh.ts";

const run = promisify(execFile);
let gh: FakeGh;
// A state large enough that writing it takes a while.
const prs = Array.from({ length: 4000 }, (_, n) => ({
  number: n + 1,
  url: `https://github.com/acme/app/pull/${n + 1}`,
  head: `story-${n + 1}`,
  state: "OPEN" as const,
}));

beforeAll(async () => {
  gh = await fakeGh({ prs });
});
afterAll(() => gh.dispose());

it("is read whole by every call while the test changes it", async () => {
  const writer = { on: true };
  const writes = (async () => {
    for (let n = 0; writer.on; n++) await gh.change((s) => void (s.next = n));
  })();
  const env = { ...process.env, FAKE_GH_STATE: join(gh.bin, "gh-state.json") };
  const failures: string[] = [];
  // Calls a few at a time, as the services' pollers make them, and the test's own reads of the state beside them.
  const call = () =>
    run(process.execPath, [FAKE_GH_SCRIPT, "auth", "status"], { env }).catch((err: Error & { stderr?: string }) =>
      failures.push(err.stderr ?? err.message),
    );
  const load = () => gh.load().catch((err: Error) => failures.push(err.message));
  for (let n = 0; n < 10; n++) await Promise.all([call(), call(), call(), call(), load(), load()]);
  writer.on = false;
  await writes;
  expect(failures).toEqual([]);
});
