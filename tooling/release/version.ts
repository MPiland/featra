/**
 * STORY-65, ADR 0040: which release a run of the release workflow makes. Pushing a `vX.Y.Z` tag publishes that
 * version, and the tag must match the app's version (apps/desktop/package.json). Any other run (a manual one, or a
 * pull request that changes the release workflow) is a dry run that builds and tests but publishes nothing.
 */

import { compareVersions, parseVersion, tagVersion, type Version } from "../../packages/work-format/src/versions.ts";

// One reading of a version for the release and the app's updates (STORY-89).
export { compareVersions, parseVersion, tagVersion, type Version };

/** 0.x releases are pre-releases (ADR 0040), and so is any version with a pre-release part (`1.0.0-rc.1`). */
export function isPrerelease(version: string): boolean {
  const v = parseVersion(version);
  if (!v) throw new Error(`The app's version ${version} isn't a SemVer version, like 0.1.0.`);
  return v.major === 0 || v.pre.length > 0;
}

/** Fails, naming both versions, when a pushed tag isn't the app's version. */
export function checkTag(tag: string, version: string): void {
  const named = tagVersion(tag);
  if (named === null) {
    throw new Error(`The tag ${tag} isn't a release tag. Release tags are v and the app's version, like v${version}.`);
  }
  if (named !== version) {
    throw new Error(
      `The tag ${tag} is version ${named}, but the app's version is ${version} (apps/desktop/package.json). ` +
        `Tag v${version}, or change the version in a pull request first.`,
    );
  }
}

/** The run that started the workflow, from GitHub's environment. */
export interface WorkflowRun {
  /** GITHUB_EVENT_NAME: `push`, `workflow_dispatch` or `pull_request`. */
  event: string;
  /** GITHUB_REF_TYPE: `tag` or `branch`. */
  refType: string;
  /** GITHUB_REF_NAME: the tag or branch. */
  refName: string;
}

export interface ReleasePlan {
  version: string;
  /** The release's tag: the pushed one, or the one a dry run would publish to. */
  tag: string;
  prerelease: boolean;
  /** Only a pushed tag publishes; every other run is a dry run. */
  publish: boolean;
}

/** What this run releases: checks the tag before anything is built, and decides whether it publishes. */
export function planRelease(run: WorkflowRun, version: string): ReleasePlan {
  const prerelease = isPrerelease(version);
  if (run.event === "push" && run.refType === "tag") {
    checkTag(run.refName, version);
    return { version, tag: run.refName, prerelease, publish: true };
  }
  return { version, tag: `v${version}`, prerelease, publish: false };
}
