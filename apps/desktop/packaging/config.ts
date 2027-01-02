import { join } from "node:path";
import type { Configuration } from "electron-builder";
import { APP_ID, APP_NAME, UPDATE_REPO } from "../src/app-name.ts";

/**
 * electron-builder's config for Featra's installers (ADR 0040, STORY-64): a Windows x64 NSIS per-user installer, a
 * universal macOS DMG and zip, ad-hoc signed, and a Linux x64 AppImage. It packages the staged app folder
 * (`stage.ts`) as it is: no asar archive, no dependency install and no native rebuild.
 */

export const PRODUCT_NAME = APP_NAME;
export { APP_ID };

/** What Featra is, in the installed app's package.json and Linux's app menus. */
export const DESCRIPTION = "Run your AI coding agents like a product team";

export type InstallerPlatform = "win32" | "darwin" | "linux";

export const isInstallerPlatform = (platform: string): platform is InstallerPlatform =>
  platform === "win32" || platform === "darwin" || platform === "linux";

/** The installers `pnpm package` builds on each platform, named with the app's version and architecture. */
export function installerFiles(platform: InstallerPlatform, version: string): string[] {
  switch (platform) {
    case "win32":
      return [`${PRODUCT_NAME}-${version}-x64-setup.exe`];
    case "darwin":
      return [`${PRODUCT_NAME}-${version}-universal.dmg`, `${PRODUCT_NAME}-${version}-universal.zip`];
    case "linux":
      return [`${PRODUCT_NAME}-${version}-x64.AppImage`];
    default:
      return platform satisfies never;
  }
}

export { UPDATE_REPO };

/** The platforms whose installed app updates itself (STORY-89); an unsigned Mac app can't (STORY-92). */
export const UPDATING_PLATFORMS = ["win32", "linux"] as const satisfies readonly InstallerPlatform[];

/**
 * The update files `pnpm package` writes beside the installers, which a release publishes with them (STORY-89): the
 * feed an installed app reads (`latest.yml`, `latest-linux.yml`), and the NSIS installer's block map, so an update
 * downloads only the blocks that changed. The AppImage carries its block map inside it. macOS publishes none yet.
 */
export function updateFiles(platform: InstallerPlatform, version: string): string[] {
  switch (platform) {
    case "win32":
      return ["latest.yml", `${PRODUCT_NAME}-${version}-x64-setup.exe.blockmap`];
    case "linux":
      return ["latest-linux.yml"];
    case "darwin":
      return [];
    default:
      return platform satisfies never;
  }
}

/** The icons the installers, the app bundle and the executables carry: the app's own (tooling/icon). */
export const icons = (assets: string) => ({
  win: join(assets, "icon.ico"),
  mac: join(assets, "icon.icns"),
  linux: join(assets, "icon.png"),
});

export interface ConfigInput {
  /** The staged app folder (`stage.ts`). */
  app: string;
  /** Where the installers are written. */
  output: string;
  /** apps/desktop/assets. */
  assets: string;
  /** The Electron version the app is built and tested with. */
  electronVersion: string;
}

// electron-builder fills these macros in; they aren't template strings.
const NAMED = "${productName}-${version}-${arch}";

export function builderConfig({ app, output, assets, electronVersion }: ConfigInput): Configuration {
  const icon = icons(assets);
  return {
    appId: APP_ID,
    productName: PRODUCT_NAME,
    copyright: "Copyright © 2026 Mark Piland and Featra contributors",
    electronVersion,
    directories: { app, output },
    // The server and the MCP run as their own processes from `dist/`, and the Agent SDK is imported from
    // `node_modules` and spawns `claude`, and node-pty loads its binaries from there: all would have to be unpacked,
    // leaving only the client in an archive.
    asar: false,
    npmRebuild: false,
    nodeGypRebuild: false,
    // The staged folder is the app; its node_modules (the packages in runtime-packages.ts and what they need) is copied
    // as it is.
    files: ["**/*", { from: "node_modules", to: "node_modules", filter: ["**/*"] }],
    // The update feed (STORY-89, ADR 0061): with a publisher named, electron-builder writes `latest*.yml`, the block
    // maps and the app's `app-update.yml`. `pnpm package` uploads nothing (publish: "never"); the release workflow
    // publishes the files. The feed is always `latest`: a pre-release's channel isn't read from its version.
    publish: { provider: "github", ...UPDATE_REPO },
    detectUpdateChannel: false,
    win: { target: [{ target: "nsis", arch: ["x64"] }], icon: icon.win },
    nsis: {
      oneClick: true,
      perMachine: false,
      artifactName: `${NAMED}-setup.\${ext}`,
      installerIcon: icon.win,
      uninstallerIcon: icon.win,
      shortcutName: PRODUCT_NAME,
      uninstallDisplayName: PRODUCT_NAME,
    },
    mac: {
      target: [
        { target: "dmg", arch: ["universal"] },
        { target: "zip", arch: ["universal"] },
      ],
      icon: icon.mac,
      category: "public.app-category.developer-tools",
      // Ad-hoc signed, so Apple silicon runs it; no Developer ID yet (decisions.md, 2026-11-17). An ad-hoc signature
      // has no team, so the hardened runtime's library validation would refuse Electron's own framework.
      identity: "-",
      hardenedRuntime: false,
      gatekeeperAssess: false,
      // node-pty carries both processors' binaries in both builds, each in its own folder and chosen at run time, so
      // they are the same in the two and are kept as they are, not joined (ADR 0077).
      x64ArchFiles: "**/node_modules/node-pty/prebuilds/darwin-*/*",
      notarize: false,
      // The zip's name; the DMG has its own.
      artifactName: `${NAMED}.\${ext}`,
    },
    // The DMG's volume icon, shown when it is opened: the app's.
    dmg: { artifactName: `${NAMED}.\${ext}`, icon: icon.mac },
    linux: {
      target: [{ target: "AppImage", arch: ["x64"] }],
      icon: icon.linux,
      category: "Development",
      executableName: "featra",
      synopsis: DESCRIPTION,
    },
    // electron-builder names x64 AppImages x86_64; the one Linux build is x64, named like the others.
    appImage: { artifactName: `\${productName}-\${version}-x64.\${ext}` },
  };
}
