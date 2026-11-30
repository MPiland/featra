/**
 * STORY-40, review of PR #99: whether a project's agents get the browser tools. The real settings reads over real files:
 * the app's settings and project switches in a data folder, and the project's config.
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readBrowserTools } from "../src/mcp-enabled.ts";
import { createProjectSwitches } from "../src/project-switches.ts";

let root: string;
let data: string;
let project: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "featra-browser-tools-"));
  data = join(root, "data");
  project = join(root, "app");
  await mkdir(data);
  await mkdir(join(project, ".featra"), { recursive: true });
});
afterEach(() => rm(root, { recursive: true, force: true }));

const appDefault = (browserTools: boolean) =>
  writeFile(join(data, "settings.json"), JSON.stringify({ work: { browserTools } }));

describe("a project's browser tools", () => {
  it("are off by default, and with no data folder", async () => {
    expect(await readBrowserTools(data)(project)).toBe(false);
    expect(await readBrowserTools(undefined)(project)).toBe(false);
  });

  it("follow the app default when the project's user set none", async () => {
    await appDefault(true);
    expect(await readBrowserTools(data)(project)).toBe(true);
  });

  it("follow the project's own switch over the app default, read fresh each time", async () => {
    await appDefault(true);
    const read = readBrowserTools(data);
    await createProjectSwitches(data).write(project, "browserTools", false);
    expect(await read(project)).toBe(false);
    await createProjectSwitches(data).write(project, "browserTools", null);
    expect(await read(project)).toBe(true);
  });

  it("stay off when the project's config, which its repository and its agents can write, sets them on", async () => {
    await writeFile(join(project, ".featra", "config.yaml"), "version: 1\nbrowserTools: true\n");
    expect(await readBrowserTools(data)(project)).toBe(false);
  });

  it("are switched per project: another project's switch is its own", async () => {
    await createProjectSwitches(data).write(join(root, "other"), "browserTools", true);
    expect(await readBrowserTools(data)(project)).toBe(false);
    expect(await readBrowserTools(data)(join(root, "other"))).toBe(true);
  });
});

describe("a project's switches, re-review of PR #99", () => {
  it("quick switches land in order, none of them lost, though each is written through a new reader", async () => {
    const projects = Array.from({ length: 12 }, (_, i) => join(root, `p${i}`));
    await Promise.all(
      projects.flatMap((dir, i) => [
        createProjectSwitches(data).write(dir, "browserTools", i % 2 === 0),
        createProjectSwitches(data).write(dir, "browserTools", i % 2 !== 0),
      ]),
    );
    for (const [i, dir] of projects.entries()) expect(await readBrowserTools(data)(dir)).toBe(i % 2 !== 0);
  });

  it("keeps a file that isn't JSON as .bad before it writes again, and never writes over one it can't read", async () => {
    const file = join(data, "project-switches.json");
    await writeFile(file, "{ not json");
    await createProjectSwitches(data).write(project, "browserTools", true);
    expect(await readFile(`${file}.bad`, "utf8")).toBe("{ not json");
    expect(await readBrowserTools(data)(project)).toBe(true);
    // A file that can't be read (here a folder in its place) fails the write: nothing is saved over it.
    await rm(file);
    await mkdir(file);
    await expect(createProjectSwitches(data).write(project, "browserTools", false)).rejects.toMatchObject({
      code: "EISDIR",
    });
    expect((await stat(file)).isDirectory()).toBe(true);
  });

  // Regression (STORY-40 final check): a data folder spelt in another case got a store of its own, so its writes
  // didn't wait on the other's and one could save over the other.
  it("is one store for the data folder however its case is spelt, where the file system ignores case", () => {
    const caseless = process.platform === "win32" || process.platform === "darwin";
    expect(createProjectSwitches(data.toUpperCase()) === createProjectSwitches(data)).toBe(caseless);
  });
});
