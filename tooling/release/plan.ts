/**
 * The release workflow's first job (STORY-65): `node tooling/release/plan.ts`, run at the checkout's root, reads the
 * app's version and the run from GitHub's environment, fails when a pushed tag doesn't match the version, or when
 * CHANGELOG.md has nothing for the release to say (STORY-87), and writes the plan to the job's outputs (`version`, `tag`, `prerelease`, `publish`)
 * for the jobs after it.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHANGELOG_FILE, releaseChanges, REPO_ROOT } from "./changes.ts";
import { planRelease, type ReleasePlan } from "./version.ts";

/** apps/desktop/package.json: the one place the app's version is kept (ADR 0040). */
export const APP_MANIFEST = join(REPO_ROOT, "apps", "desktop", "package.json");

export function appVersion(manifest = APP_MANIFEST): string {
  const parsed: unknown = JSON.parse(readFileSync(manifest, "utf8"));
  const version = typeof parsed === "object" && parsed !== null && "version" in parsed ? parsed.version : undefined;
  if (typeof version !== "string") throw new Error(`${manifest} has no version.`);
  return version;
}

/** The plan as `key=value` lines, the form GITHUB_OUTPUT takes. */
export const planOutputs = (plan: ReleasePlan): string =>
  [`version=${plan.version}`, `tag=${plan.tag}`, `prerelease=${plan.prerelease}`, `publish=${plan.publish}`, ""].join(
    "\n",
  );

/**
 * The run's plan, from the app's version and CHANGELOG.md in `repo`. Fails before anything is built when the tag
 * doesn't match the version, and when the release's changelog has nothing to say, wasn't cut or has a bad entry.
 */
export function planJob(env: NodeJS.ProcessEnv, repo: string): ReleasePlan {
  const plan = planRelease(
    { event: env.GITHUB_EVENT_NAME ?? "", refType: env.GITHUB_REF_TYPE ?? "", refName: env.GITHUB_REF_NAME ?? "" },
    appVersion(join(repo, "apps", "desktop", "package.json")),
  );
  releaseChanges(readFileSync(join(repo, CHANGELOG_FILE), "utf8"), plan.version, plan.publish);
  return plan;
}

function main(): void {
  const env = process.env;
  try {
    // The job runs at the checkout's root.
    const plan = planJob(env, process.cwd());
    process.stdout.write(planOutputs(plan));
    process.stdout.write(
      plan.publish
        ? `Publishing ${plan.tag}${plan.prerelease ? " as a pre-release" : ""} once every installer passes.\n`
        : `Dry run: builds and tests ${plan.tag}'s installers, and publishes nothing.\n`,
    );
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, planOutputs(plan));
  } catch (error) {
    // An annotation on the run's summary, as well as the log.
    // GitHub reads an annotation's further lines from %0A.
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(`::error::${message.replaceAll("\n", "%0A")}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
