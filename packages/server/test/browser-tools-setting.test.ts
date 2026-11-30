/**
 * STORY-40, review of PR #99: whether a project's agents get the browser tools. The real settings reads over real files:
 * the app's settings and project switches in a data folder, and the project's config.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
