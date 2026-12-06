import { describe, expect, it } from "vitest";
import { libraryUpdater, recordingUpdater, RELEASES_SITE, updateSource, type UpdaterLibrary } from "../src/updater.ts";

/** STORY-89: which runs check for updates, and the updater over electron-updater (faked: it is the platform). */
const release = { tag: "v0.2.1", version: "0.2.1" };
const FOLDER = `${RELEASES_SITE}/releases/download/v0.2.1/`;

describe("which runs check for updates (STORY-89)", () => {
  const github = { kind: "github", repo: "https://github.com/MPiland/featra" };

  it("an installed Featra: the Windows app, or the Linux AppImage, from the public repo's releases", () => {
    expect(updateSource({ env: {}, packaged: true, platform: "win32" })).toEqual(github);
    expect(updateSource({ env: { APPIMAGE: "/home/me/Featra.AppImage" }, packaged: true, platform: "linux" })).toEqual(
      github,
    );
  });

  it("never a build from source, a dev run, an unpacked Linux build, or macOS (it waits for signing)", () => {
    expect(updateSource({ env: {}, packaged: false, platform: "win32" })).toBeNull();
    expect(updateSource({ env: { APPIMAGE: "/x.AppImage" }, packaged: false, platform: "linux" })).toBeNull();
    expect(updateSource({ env: {}, packaged: true, platform: "linux" })).toBeNull();
    expect(updateSource({ env: {}, packaged: true, platform: "darwin" })).toBeNull();
  });

  it("never a test run, unless the test points it at a local feed", () => {
    expect(updateSource({ env: { FEATRA_E2E: "1" }, packaged: true, platform: "win32" })).toBeNull();
    const env = { FEATRA_E2E: "1", FEATRA_UPDATE_FEED: "http://127.0.0.1:4100/o/r/" };
    expect(updateSource({ env, packaged: false, platform: "win32" })).toEqual({
      kind: "test",
      repo: "http://127.0.0.1:4100/o/r",
    });
    for (const feed of ["https://github.com/o/r", "http://example.com/o/r", "file:///tmp/feed", "nonsense"])
      expect(
        updateSource({ env: { FEATRA_E2E: "1", FEATRA_UPDATE_FEED: feed }, packaged: false, platform: "win32" }),
        feed,
      ).toBeNull();
    // Outside an e2e run the hook means nothing.
    expect(
      updateSource({ env: { FEATRA_UPDATE_FEED: "http://127.0.0.1:4100/o/r" }, packaged: false, platform: "win32" }),
    ).toBeNull();
  });
});

/** electron-updater's updater as Featra drives it: what it was set to and called with. */
function fakeLibrary(found: { isUpdateAvailable: boolean; updateInfo: { version: string } } | null) {
  const calls: string[] = [];
  /** The feed options it was given, and its error and download-progress listeners. */
  const feeds: unknown[] = [];
  const onError: ((e: Error) => void)[] = [];
  const onProgress: ((info: { percent: number }) => void)[] = [];
  const lib: UpdaterLibrary & { errorListeners: number } = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    logger: null,
    errorListeners: 0,
    setFeedURL: (options) => {
      feeds.push(options);
      calls.push(`feed:${typeof options === "string" ? options : options.url}`);
    },
    checkForUpdates: async () => {
      calls.push("check");
      return found;
    },
    downloadUpdate: async () => void calls.push("download"),
    quitAndInstall: (silent, runAfter) => void calls.push(`quitAndInstall:${silent}:${runAfter}`),
    on: (event: "error" | "download-progress", listener: (value: never) => void) => {
      if (event === "error") {
        lib.errorListeners += 1;
        onError.push(listener as (e: Error) => void);
      } else onProgress.push(listener as (info: { percent: number }) => void);
    },
  };
  return {
    lib,
    calls,
    feeds,
    emitError: (e: Error) => onError.forEach((l) => l(e)),
    emitProgress: (percent: number) => onProgress.forEach((l) => l({ percent })),
  };
}

describe("the updater over electron-updater (STORY-89)", () => {
  it("downloads only when told, and never installs on quit", () => {
    const { lib } = fakeLibrary(null);
    libraryUpdater(lib, () => {});
    expect(lib.autoDownload).toBe(false);
    expect(lib.autoInstallOnAppQuit).toBe(false);
    // Its errors come back as rejections; an emitted error with no listener would throw in main.
    expect(lib.errorListeners).toBe(1);
  });

  it("downloads the picked release from its folder", async () => {
    const { lib, calls } = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.1" } });
    await libraryUpdater(lib, () => {}).download(release, FOLDER);
    expect(calls).toEqual([`feed:${FOLDER}`, "check", "download"]);
  });

  it("fails, downloading nothing, when the folder doesn't offer that release", async () => {
    const none = fakeLibrary({ isUpdateAvailable: false, updateInfo: { version: "0.2.1" } });
    await expect(libraryUpdater(none.lib, () => {}).download(release, FOLDER)).rejects.toThrow(
      `${FOLDER} doesn't offer Featra 0.2.1 to this install`,
    );
    const other = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.0" } });
    await expect(libraryUpdater(other.lib, () => {}).download(release, FOLDER)).rejects.toThrow(
      `${FOLDER} offers Featra 0.2.0, not 0.2.1`,
    );
    for (const { calls } of [none, other]) expect(calls).not.toContain("download");
  });

  it("installs silently and reopens Featra on the new version", () => {
    const { lib, calls } = fakeLibrary(null);
    libraryUpdater(lib, () => {}).install();
    expect(calls).toEqual(["quitAndInstall:true:true"]);
  });

  it("writes electron-updater's own lines to Featra's log", () => {
    const { lib } = fakeLibrary(null);
    const log: string[] = [];
    libraryUpdater(lib, (m) => void log.push(m));
    lib.logger?.info("Checking for update");
    lib.logger?.error("Error: net::ERR_INTERNET_DISCONNECTED");
    expect(log).toEqual(["Updater: Checking for update", "Updater: Error: net::ERR_INTERNET_DISCONNECTED"]);
  });

  it("in an e2e run, records the download and the install instead of making them", async () => {
    const record = { downloaded: [] as string[], installs: 0 };
    const updater = recordingUpdater(record);
    await updater.download(release, FOLDER);
    updater.install();
    expect(record).toEqual({ downloaded: [FOLDER], installs: 1 });
  });

  it("asks GitHub for one block range at a time, as its CDN won't serve several in one request (review of PR #121)", async () => {
    const { lib, feeds } = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.1" } });
    await libraryUpdater(lib, () => {}).download(release, FOLDER);
    expect(feeds).toEqual([{ provider: "generic", url: FOLDER, useMultipleRangeRequest: false }]);
  });

  it("logs an error electron-updater emits, instead of dropping it (review of PR #121)", () => {
    const { lib, emitError } = fakeLibrary(null);
    const log: string[] = [];
    libraryUpdater(lib, (m) => void log.push(m));
    emitError(new Error("No update filepath provided"));
    expect(log).toEqual(["Updater error: No update filepath provided"]);
  });

  it("passes electron-updater's download progress to the download under way, and to nothing after it (STORY-90)", async () => {
    const fake = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.1" } });
    fake.lib.downloadUpdate = async () => {
      fake.emitProgress(12.5);
      fake.emitProgress(100);
    };
    const heard: number[] = [];
    await libraryUpdater(fake.lib, () => {}).download(release, FOLDER, (p) => void heard.push(p));
    fake.emitProgress(50);
    expect(heard).toEqual([12.5, 100]);
  });
});
