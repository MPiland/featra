/**
 * STORY-89, ADR 0061: a release publishes the update files installed Featras read beside its installers: the feed
 * (`latest.yml`, `latest-linux.yml`) and the block maps. The notes job checks they are all there, in a dry run too, and
 * the publish job checks again before it uploads every file in the installers folder.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { UPDATING_PLATFORMS, updateFiles } from "../../apps/desktop/packaging/config.ts";

/** The update files a release of `version` must carry, for every platform whose installed app updates itself. */
export const releaseUpdateFiles = (version: string): string[] =>
  UPDATING_PLATFORMS.flatMap((platform) => updateFiles(platform, version));

/** Fails, naming each one, when an update file is missing from the release's files. */
export function checkUpdateFiles(files: readonly string[], version: string): void {
  const missing = releaseUpdateFiles(version).filter((file) => !files.includes(file));
  if (missing.length > 0) {
    throw new Error(
      `The release has no ${missing.join(", ")}, so installed Featras couldn't update to it. Nothing was published.`,
    );
  }
}

/** The files in the installers folder, as paths: checked to hold every update file first. */
export function installerFolderFiles(installers: string, version: string): string[] {
  const names = readdirSync(installers, { withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.name);
  checkUpdateFiles(names, version);
  return names.map((name) => join(installers, name));
}
