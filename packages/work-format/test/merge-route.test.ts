/** BUG-92: the one rule for how a story or a feature may merge, by what GitHub answered (ADR 0074). */
import { describe, expect, it } from "vitest";
import {
  GITHUB_COPY,
  GITHUB_NEEDS,
  githubUse,
  mergeRoute,
  needPasses,
  type ChecksWhere,
  type GithubDetection,
} from "../src/index.ts";

const PR = "https://github.com/acme/app/pull/1";
const usable = githubUse({ remote: true, gh: true, signedIn: true });
const signedOut = githubUse({ remote: true, gh: true, signedIn: false });
const noGh = githubUse({ remote: true, gh: false, signedIn: null });
const noRemote = githubUse({ remote: false, gh: null, signedIn: null });
const unknown = githubUse({ remote: true, gh: true, signedIn: null });
const none = (need: string) => ({ via: "none", need });
const local = { via: "local" };

const onGithub = (found: Partial<GithubDetection> = {}): GithubDetection => ({
  remote: true,
  workflows: false,
  public: null,
  ...found,
});
const nowhere: GithubDetection = { remote: false, workflows: false, public: null };

describe("whether GitHub is usable (BUG-92)", () => {
  it("is unknown, not local mode, when the first thing not known to be there couldn't be told", () => {
    expect(unknown).toEqual({ usable: false, unknown: true, missing: GITHUB_COPY.unchecked });
    expect(githubUse({ remote: null, gh: true, signedIn: true })).toEqual(unknown);
    expect(githubUse({ remote: true, gh: null, signedIn: null })).toEqual(unknown);
    expect(noRemote).toEqual({ usable: false, missing: GITHUB_COPY.noRemote });
    expect(noGh).toEqual({ usable: false, missing: GITHUB_COPY.noGh });
  });
});

describe("how an item may merge (BUG-92)", () => {
  it("merges nothing, by any setting, while it can't tell whether GitHub is usable", () => {
    for (const chosen of ["ci", "local", null] as (ChecksWhere | null)[])
      for (const pr of [PR, null]) {
        expect(mergeRoute({ use: unknown, found: onGithub() }, chosen, pr)).toEqual(none("unchecked"));
        expect(mergeRoute({ use: noRemote, found: { ...nowhere, unknown: true } }, chosen, pr)).toEqual(
          none("unchecked"),
        );
      }
  });

  it("merges on GitHub where it is usable, by the checks the project chose or has by default", () => {
    const route = (chosen: ChecksWhere | null, found = onGithub()) => mergeRoute({ use: usable, found }, chosen, PR);
    expect(route("ci")).toEqual({ via: "github", checks: "ci" });
    expect(route("local")).toEqual({ via: "github", checks: "local" });
    expect(route(null)).toEqual({ via: "github", checks: "local" });
    expect(route(null, onGithub({ workflows: true, public: true }))).toEqual({ via: "github", checks: "ci" });
    expect(route(null, onGithub({ workflows: true, public: false }))).toEqual({ via: "github", checks: "local" });
    expect(route(null, onGithub({ workflows: true }))).toEqual(none("visibility"));
    expect(route("ci", onGithub({ workflows: true }))).toEqual({ via: "github", checks: "ci" });
  });

  it("goes by neither answer when GitHub is usable but no remote was found", () => {
    for (const pr of [PR, null])
      expect(mergeRoute({ use: usable, found: nowhere }, "local", pr)).toEqual(none("unchecked"));
  });

  it("merges here only an item with no PR whose checks run here", () => {
    expect(mergeRoute({ use: noRemote, found: nowhere }, null, null)).toEqual(local);
    expect(mergeRoute({ use: noRemote, found: nowhere }, "local", null)).toEqual(local);
    expect(mergeRoute({ use: signedOut, found: onGithub() }, "local", null)).toEqual(local);
    expect(mergeRoute({ use: noGh, found: onGithub() }, null, null)).toEqual(local);
  });

  it("needs GitHub for a PR or for checks on CI, and says what is missing", () => {
    const needs = [
      [signedOut, onGithub(), "signIn"],
      [noGh, onGithub(), "install"],
    ] as const;
    for (const [use, found, need] of needs) {
      expect(mergeRoute({ use, found }, "local", PR)).toEqual(none(need));
      expect(mergeRoute({ use, found }, "ci", null)).toEqual(none(need));
    }
    expect(mergeRoute({ use: noRemote, found: nowhere }, "local", PR)).toEqual(none("remoteForPr"));
    expect(mergeRoute({ use: noRemote, found: nowhere }, "ci", null)).toEqual(none("remoteForCi"));
  });

  it("offers choosing where checks run only when that would do", () => {
    const found = onGithub({ workflows: true });
    expect(mergeRoute({ use: signedOut, found }, null, null)).toEqual(none("signInOrChoose"));
    expect(mergeRoute({ use: noGh, found }, null, null)).toEqual(none("installOrChoose"));
    expect(mergeRoute({ use: signedOut, found }, null, PR)).toEqual(none("signIn"));
  });

  it("says it tries again only while waiting may help, in one short line each", () => {
    for (const [need, { waiting, click }] of Object.entries(GITHUB_NEEDS)) {
      const passes = needPasses(need as keyof typeof GITHUB_NEEDS);
      expect(waiting.includes("Trying again.")).toBe(passes);
      expect(click.includes("Try again")).toBe(passes);
      for (const line of [waiting, click]) {
        expect(line).not.toContain("\n");
        expect(line.length).toBeLessThan(90);
      }
    }
  });
});
