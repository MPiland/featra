/**
 * STORY-89: a release publishes the update files installed Featras read (the feed and block maps) beside its
 * installers. Real files in a temporary folder stand in for the installers the package jobs upload.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publishSteps } from "../../release/publish.ts";
import { checkUpdateFiles, installerFolderFiles, releaseUpdateFiles } from "../../release/update-files.ts";
import { REPO } from "../run.ts";

const VERSION = "0.2.0-alpha.1";
const INSTALLERS = [
  `Featra-${VERSION}-x64-setup.exe`,
  `Featra-${VERSION}-x64.AppImage`,
  `Featra-${VERSION}-universal.dmg`,
];
const UPDATE_FILES = ["latest.yml", `Featra-${VERSION}-x64-setup.exe.blockmap`, "latest-linux.yml"];

let root: string;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "featra-update-files-")));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function folder(names: readonly string[]) {
  const dir = join(root, "installers");
  await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dir, name), "x");
  return dir;
}

describe("the update files a release publishes (STORY-89)", () => {
  it("are the Windows feed and installer block map, and the Linux feed", () => {
    expect(releaseUpdateFiles(VERSION)).toEqual(UPDATE_FILES);
  });

  it("are uploaded with the installers: the publish job gives gh every one of them", async () => {
    const dir = await folder([...INSTALLERS, ...UPDATE_FILES]);
    const files = installerFolderFiles(dir, VERSION);
    const steps = publishSteps({
      tag: `v${VERSION}`,
      version: VERSION,
      repo: "o/r",
      notesFile: "release/notes.md",
      files: [...files, "release/SHA256SUMS.txt"],
      existing: "none",
    });
    for (const name of [...INSTALLERS, ...UPDATE_FILES]) expect(steps[0], name).toContain(join(dir, name));
    // A re-run that finishes a draft uploads them again too.
    const rerun = publishSteps({
      tag: `v${VERSION}`,
      version: VERSION,
      repo: "o/r",
      notesFile: "release/notes.md",
      files,
      existing: "draft",
    });
    for (const name of UPDATE_FILES) expect(rerun[0], name).toContain(join(dir, name));
  });

  it("must all be there, or nothing is published, naming the missing ones", async () => {
    const dir = await folder([...INSTALLERS, "latest.yml"]);
    expect(() => installerFolderFiles(dir, VERSION)).toThrow(
      `The release has no Featra-${VERSION}-x64-setup.exe.blockmap, latest-linux.yml, so installed Featras couldn't ` +
        "update to it. Nothing was published.",
    );
    expect(() => checkUpdateFiles([...INSTALLERS, ...UPDATE_FILES], VERSION)).not.toThrow();
    // Another version's feed files don't count.
    expect(() =>
      checkUpdateFiles(["latest.yml", "Featra-0.1.0-x64-setup.exe.blockmap", "latest-linux.yml"], VERSION),
    ).toThrow(/no Featra-0\.2\.0-alpha\.1-x64-setup\.exe\.blockmap,/);
  });

  it("fail the notes job, a dry run too, when the installers came without them", async () => {
    const dir = await folder(INSTALLERS);
    const run = spawnSync(process.execPath, [join(REPO, "tooling", "release", "prepare.ts")], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        INSTALLERS: dir,
        OUT: join(root, "release"),
        TAG: `v${VERSION}`,
        VERSION,
        PUBLISH: "false",
      },
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("The release has no latest.yml,");
  });
});
