import { describe, expect, it } from "vitest";
import {
  libraryUpdater,
  recordingUpdater,
  RELEASES_SITE,
  updateMode,
  updateSource,
  type UpdaterLibrary,
  type UpdaterParts,
} from "../src/updater.ts";
import { UPDATE_REPO } from "../src/app-name.ts";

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

  it("never a build from source, a dev run, or an unpacked Linux build", () => {
    expect(updateSource({ env: {}, packaged: false, platform: "win32" })).toBeNull();
    expect(updateSource({ env: { APPIMAGE: "/x.AppImage" }, packaged: false, platform: "linux" })).toBeNull();
    expect(updateSource({ env: {}, packaged: true, platform: "linux" })).toBeNull();
    expect(updateSource({ env: {}, packaged: false, platform: "darwin" })).toBeNull();
  });

  it("the installed Mac app too, from the same releases (STORY-92)", () => {
    expect(updateSource({ env: {}, packaged: true, platform: "darwin" })).toEqual(github);
  });

  it("the releases are the public repo's, the one the installers publish to", () => {
    expect(RELEASES_SITE).toBe(`https://github.com/${UPDATE_REPO.owner}/${UPDATE_REPO.repo}`);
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

/** An e2e run's env, setting FEATRA_UPDATE_MODE to `mode`. */
const e2e = (mode: string) => ({ FEATRA_E2E: "1", FEATRA_UPDATE_MODE: mode });

describe("how a run takes a newer release: installs it, or says it is out (STORY-92)", () => {
  it("installs on Windows and Linux, and only says it is out on macOS, which can't install unsigned", () => {
    expect(updateMode({ env: {}, platform: "win32" })).toBe("install");
    expect(updateMode({ env: {}, platform: "linux" })).toBe("install");
    expect(updateMode({ env: {}, platform: "darwin" })).toBe("notify");
  });

  it("is set by an e2e run's FEATRA_UPDATE_MODE, so each OS can run each journey", () => {
    expect(updateMode({ env: e2e("notify"), platform: "win32" })).toBe("notify");
    expect(updateMode({ env: e2e("install"), platform: "darwin" })).toBe("install");
    // Anything else, or the hook outside an e2e run, leaves the platform's rule.
    expect(updateMode({ env: e2e("download"), platform: "darwin" })).toBe("notify");
    expect(updateMode({ env: { FEATRA_UPDATE_MODE: "install" }, platform: "darwin" })).toBe("notify");
    expect(updateMode({ env: { FEATRA_UPDATE_MODE: "notify" }, platform: "win32" })).toBe("install");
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

/** electron-updater's parts, for a test with one updater: it, and tokens that cancel nothing. */
const only = (lib: UpdaterLibrary): UpdaterParts => ({
  library: () => lib,
  cancellation: () => ({ cancel: () => {} }),
});

describe("the updater over electron-updater (STORY-89)", () => {
  it("downloads only when told, and never installs on quit", () => {
    const { lib } = fakeLibrary(null);
    libraryUpdater(only(lib), () => {});
    expect(lib.autoDownload).toBe(false);
    expect(lib.autoInstallOnAppQuit).toBe(false);
    // Its errors come back as rejections; an emitted error with no listener would throw in main.
    expect(lib.errorListeners).toBe(1);
  });

  it("downloads the picked release from its folder", async () => {
    const { lib, calls } = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.1" } });
    await libraryUpdater(only(lib), () => {}).download(release, FOLDER);
    expect(calls).toEqual([`feed:${FOLDER}`, "check", "download"]);
  });

  it("fails, downloading nothing, when the folder doesn't offer that release", async () => {
    const none = fakeLibrary({ isUpdateAvailable: false, updateInfo: { version: "0.2.1" } });
    await expect(libraryUpdater(only(none.lib), () => {}).download(release, FOLDER)).rejects.toThrow(
      `${FOLDER} doesn't offer Featra 0.2.1 to this install`,
    );
    const other = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.0" } });
    await expect(libraryUpdater(only(other.lib), () => {}).download(release, FOLDER)).rejects.toThrow(
      `${FOLDER} offers Featra 0.2.0, not 0.2.1`,
    );
    for (const { calls } of [none, other]) expect(calls).not.toContain("download");
  });

  it("installs silently and reopens Featra on the new version", () => {
    const { lib, calls } = fakeLibrary(null);
    libraryUpdater(only(lib), () => {}).install();
    expect(calls).toEqual(["quitAndInstall:true:true"]);
  });

  it("writes electron-updater's own lines to Featra's log", () => {
    const { lib } = fakeLibrary(null);
    const log: string[] = [];
    libraryUpdater(only(lib), (m) => void log.push(m));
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
    await libraryUpdater(only(lib), () => {}).download(release, FOLDER);
    expect(feeds).toEqual([{ provider: "generic", url: FOLDER, useMultipleRangeRequest: false }]);
  });

  it("logs an error electron-updater emits, instead of dropping it (review of PR #121)", () => {
    const { lib, emitError } = fakeLibrary(null);
    const log: string[] = [];
    libraryUpdater(only(lib), (m) => void log.push(m));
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
    await libraryUpdater(only(fake.lib), () => {}).download(release, FOLDER, (p) => void heard.push(p));
    fake.emitProgress(50);
    expect(heard).toEqual([12.5, 100]);
  });

  it("cancels a download the check gave up on, and downloads the next time with a new updater (BUG-57)", async () => {
    const { stuck, next, tokens, updater, log } = stuckThenNext();
    const abort = new AbortController();
    const first = updater.download(release, FOLDER, undefined, abort.signal);
    await stuck.downloading;
    abort.abort(new Error("the download stopped"));
    await expect(first).rejects.toThrow("cancelled");
    expect(tokens[0]!.cancelled).toBe(true);
    expect(log).toEqual(["Update: dropped a stalled download"]);

    await updater.download(release, FOLDER);
    expect(next.calls).toEqual([`feed:${FOLDER}`, "check", "download"]);
    expect(next.lib.autoDownload).toBe(false);
    updater.install();
    expect(next.calls.at(-1)).toBe("quitAndInstall:true:true");
    expect(stuck.calls).not.toContain("quitAndInstall:true:true");
  });

  it("doesn't pass a dropped download's late progress to the next download (BUG-57 review)", async () => {
    const { stuck, next, updater } = stuckThenNext();
    const abort = new AbortController();
    const first = updater.download(release, FOLDER, undefined, abort.signal);
    await stuck.downloading;
    abort.abort(new Error("the download stopped"));
    await expect(first).rejects.toThrow("cancelled");

    next.lib.downloadUpdate = async () => {
      stuck.emitProgress(90);
      next.emitProgress(30);
    };
    const heard: number[] = [];
    await updater.download(release, FOLDER, (p) => void heard.push(p));
    expect(heard).toEqual([30]);
  });

  it("asks nothing of electron-updater when the check already gave up (BUG-57 review)", async () => {
    const fake = fakeLibrary({ isUpdateAvailable: true, updateInfo: { version: "0.2.1" } });
    const abort = new AbortController();
    abort.abort(new Error("the check gave up"));
    await expect(
      libraryUpdater(only(fake.lib), () => {}).download(release, FOLDER, undefined, abort.signal),
    ).rejects.toThrow("the check gave up");
    expect(fake.calls).toEqual([]);
  });
});

/**
 * Two electron-updater updaters, made in turn: the first one's download never answers until its token is cancelled
 * (`downloading` resolves once it starts); the second works.
 */
function stuckThenNext() {
  const offered = { isUpdateAvailable: true, updateInfo: { version: "0.2.1" } };
  const stuckLib = fakeLibrary(offered);
  const next = fakeLibrary(offered);
  const libs = [stuckLib.lib, next.lib];
  /** electron-updater's CancellationToken: cancelling it rejects the download it was given to. */
  const tokens: { cancelled: boolean; onCancel: () => void; cancel: () => void }[] = [];
  const cancellation = () => {
    const token = {
      cancelled: false,
      onCancel: () => {},
      cancel: () => {
        token.cancelled = true;
        token.onCancel();
      },
    };
    tokens.push(token);
    return token;
  };
  let reached: (() => void) | undefined;
  const downloading = new Promise<void>((r) => (reached = r));
  stuckLib.lib.downloadUpdate = () => {
    reached?.();
    return new Promise((_, reject) => (tokens.at(-1)!.onCancel = () => reject(new Error("cancelled"))));
  };
  const log: string[] = [];
  const updater = libraryUpdater({ library: () => libs.shift()!, cancellation }, (m) => void log.push(m));
  return { stuck: { ...stuckLib, downloading }, next, tokens, updater, log };
}
