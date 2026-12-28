/**
 * BUG-97: what a story's card says when git or GitHub refuses to take its branch or its PR: what is wrong and what to
 * do, in plain words, with what the tool printed in the log only. The real PR opening and git, its hooks included; only
 * `gh`, the remote and the clock are stood in for. What git prints when it can't reach GitHub is given as text.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPr, pushStory } from "../src/github-prs.ts";
import { PRINTED_AT_MOST, REFUSED_COPY } from "../src/remote-refusal.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { pushHook } from "./push-hook.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH } from "./story-prs-world.ts";

// The repository's own pre-push hook must run, also under the pre-commit hook's `-c core.hooksPath`.
withoutInheritedGitConfig();
const w = prWorld();
const note = () => w.prs.prState(w.repo.main, "STORY-1")?.note;
const PUSH = "Couldn't send the story's branch to GitHub.";
const OPEN = "Couldn't open the PR.";

describe("a story whose PR gh refuses to open", () => {
  it.each([
    ["gh: Bad credentials (HTTP 401)", "signIn"],
    ["To get started with GitHub CLI, please run:  gh auth login", "signIn"],
    ["gh: Resource not accessible by personal access token (HTTP 403)", "permission"],
    ["gh: Not Found (HTTP 404)", "notFound"],
    ["error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com", "offline"],
    ["gh: API rate limit exceeded for user ID 1. (HTTP 403)", "limit"],
    ["gh: You have exceeded a secondary rate limit. (HTTP 403)", "limit"],
    ["gh: Validation Failed (HTTP 422)", "other"],
  ] as const)("says what to do for %j", async (said, kind) => {
    await w.start({ gh: { createFails: said } });
    await w.move("In Review");
    expect(note()).toBe(`${OPEN} ${REFUSED_COPY[kind]}`);
    const line = said.split("\n")[0] ?? "";
    expect(w.logs).toContain(`Couldn't open the PR (${STORY_BRANCH}): ${line}`);
  });

  it("logs what GitHub says is wrong with the PR, which gh prints apart from its message", async () => {
    const createAnswer = {
      message: "Validation Failed",
      errors: [
        {
          resource: "PullRequest",
          code: "custom",
          message: `No commits between ${FEATURE_BRANCH} and ${STORY_BRANCH}`,
        },
        { resource: "PullRequest", field: "base", code: "invalid" },
      ],
      documentation_url: "https://docs.github.com/rest/pulls/pulls#create-a-pull-request",
      status: "422",
    };
    await w.start({ gh: { createFails: "gh: Validation Failed (HTTP 422)", createAnswer } });
    await w.move("In Review");
    expect(note()).toBe(`${OPEN} ${REFUSED_COPY.other}`);
    expect(w.logs).toContain(
      `Couldn't open the PR (${STORY_BRANCH}), all it printed:\n` +
        `No commits between ${FEATURE_BRANCH} and ${STORY_BRANCH}\nbase invalid\ngh: Validation Failed (HTTP 422)`,
    );
  });
});

describe("a story whose branch can't be sent", () => {
  it("says that the project's own hook stopped it, whatever the hook printed", async () => {
    await w.start();
    pushHook(w, { body: "echo 'fatal: Could not resolve host: api.test, HTTP 401' >&2; exit 1" });
    await w.move("In Review");
    expect(note()).toBe(`${PUSH} ${REFUSED_COPY.hook}`);
  });

  it("says that a rule on GitHub refused it", async () => {
    await w.start();
    writeFileSync(join(w.remote, "hooks", "pre-receive"), "#!/bin/sh\necho 'GH013: rule violations' >&2\nexit 1\n", {
      mode: 0o755,
    });
    // The remote is GitHub's here, so its hooks aren't where the project's are.
    w.repo.git(w.remote, "config", "core.hooksPath", join(w.remote, "hooks").replaceAll("\\", "/"));
    await w.move("In Review");
    expect(note()).toBe(`${PUSH} ${REFUSED_COPY.rule}`);
    expect(w.logs).toContainEqual(expect.stringMatching(/^Couldn't send the story's branch to GitHub \(.+\): error: /));
    // Which rule it was: git's own line says only that some refs weren't pushed.
    expect(w.logs).toContainEqual(expect.stringContaining("GH013: rule violations"));
  });

  it("says that the branch on GitHub has other commits", async () => {
    await w.start();
    await w.repo.commitOn(FEATURE_BRANCH, async () => {}, "elsewhere");
    w.repo.git(w.repo.main, "push", "-q", "origin", `${FEATURE_BRANCH}:${STORY_BRANCH}`);
    await w.move("In Review");
    expect(note()).toBe(`${PUSH} ${REFUSED_COPY.newer}`);
  });
});

const URL = "https://github.com/acme/app.git";
const REJECTED = " ! [remote rejected] story -> story";
const FAILED = `error: failed to push some refs to '${URL}'`;

/** The note of a branch git can't send, saying `stderr`. */
const sent = (stderr: string, logs: string[] = []) =>
  pushStory(
    "/repo",
    { name: "origin", repo: "acme/app" },
    "main",
    "story",
    { log: (m) => logs.push(m) },
    {
      remotely: async () => ({ code: 128, stdout: "", stderr }),
    },
  );

describe("what git prints when it can't send a branch", () => {
  it.each([
    [`fatal: could not read Username for 'https://github.com': terminal prompts disabled`, "signIn"],
    [`remote: Invalid username or token.\nfatal: Authentication failed for '${URL}/'`, "signIn"],
    ["git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.", "signIn"],
    [
      `remote: Permission to acme/app.git denied to sam.\nfatal: unable to access '${URL}/': The requested URL returned error: 403`,
      "permission",
    ],
    ["ERROR: Permission to acme/app.git denied to sam.\nfatal: Could not read from remote repository.", "permission"],
    [`remote: Repository not found.\nfatal: repository '${URL}/' not found`, "notFound"],
    ["ERROR: Repository not found.\nfatal: Could not read from remote repository.", "notFound"],
    [`fatal: unable to access '${URL}/': Could not resolve host: github.com`, "offline"],
    [`fatal: unable to access '${URL}/': Failed to connect to github.com port 443 after 21 ms`, "offline"],
    ["ssh: connect to host github.com port 22: Connection timed out", "offline"],
    [
      `send-pack: unexpected disconnect while reading sideband packet\nerror: failed to push some refs to '${URL}'`,
      "offline",
    ],
    [`fatal: unable to access '${URL}/': The requested URL returned error: 429`, "limit"],
    [
      `${REJECTED} (refusing to allow an OAuth App to create or update workflow \`.github/workflows/ci.yml\` without \`workflow\` scope)\nerror: failed to push some refs to '${URL}'`,
      "workflow",
    ],
    [`${REJECTED} (protected branch hook declined)\nerror: failed to push some refs to '${URL}'`, "rule"],
    [`${REJECTED} (push declined due to repository rule violations)\n${FAILED}`, "rule"],
    [`${REJECTED} (Internal Server Error)\n${FAILED}`, "other"],
    [`${REJECTED} (cannot lock ref 'refs/heads/story': reference already exists)\n${FAILED}`, "other"],
    [` ! [remote failure] story -> story (remote failed to report status)\n${FAILED}`, "other"],
    [`error: src refspec story does not match any\n${FAILED}`, "other"],
    [`fatal: unable to access '${URL}/': Recv failure: Connection was reset`, "offline"],
    [`fatal: unable to access '${URL}/': The requested URL returned error: 502`, "offline"],
    ["gh: Service Unavailable (HTTP 503)", "offline"],
    [`Post "https://api.github.com/repos/acme/app/pulls": net/http: TLS handshake timeout`, "offline"],
    [`Post "https://api.github.com/repos/acme/app/pulls": context deadline exceeded`, "offline"],
    ["read tcp 10.0.0.2: wsarecv: An existing connection was forcibly closed by the remote host.", "offline"],
    [
      `remote: This repository was archived so it is read-only.\nfatal: unable to access '${URL}/': The requested URL returned error: 403`,
      "archived",
    ],
    ["gh: Repository was archived so is read-only. (HTTP 403)", "archived"],
    [
      `remote: The 'acme' organization has enabled or enforced SAML SSO.\nfatal: unable to access '${URL}/': The requested URL returned error: 403`,
      "singleSignOn",
    ],
    [
      "gh: Resource protected by organization SAML enforcement. You must grant your OAuth token access to this organization. (HTTP 403)",
      "singleSignOn",
    ],
    ["fatal: something nobody has seen", "other"],
  ] as const)("reads %j", async (said, kind) => {
    expect(await sent(said)).toBe(`${PUSH} ${REFUSED_COPY[kind]}`);
  });

  it("logs git's own line without a sign-in in the remote's address", async () => {
    const logs: string[] = [];
    await sent("fatal: unable to access 'https://sam:secret@github.com/acme/app.git/': odd", logs);
    expect(logs).toEqual([
      "Couldn't send the story's branch to GitHub (story): fatal: unable to access 'https://github.com/acme/app.git/': odd",
    ]);
  });
});

describe("the log of what git printed when it can't send a branch", () => {
  const HEAD = "Couldn't send the story's branch to GitHub (story), all it printed:\n";

  it("has every line, not only the one that says it failed", async () => {
    const logs: string[] = [];
    const said = "Host key verification failed.\nfatal: Could not read from remote repository.";
    expect(await sent(said, logs)).toBe(`${PUSH} ${REFUSED_COPY.other}`);
    expect(logs[1]).toBe(`${HEAD}${said}`);
  });

  it("has the end of a long one, without a sign-in cut in half", async () => {
    const logs: string[] = [];
    // The cut falls inside the password.
    const tail = `@github.com/acme/app.git ${"x".repeat(PRINTED_AT_MOST - 40)}`;
    await sent(`first\nhttps://sam:${"secret".repeat(20)}${tail}`, logs);
    expect(logs[1]?.length).toBeLessThan(PRINTED_AT_MOST + HEAD.length + 10);
    expect(logs[1]).toContain("xxx");
    expect(logs[1]).not.toContain("secret");
  });

  it.each([
    ["https://sam:p@ss@github.com/acme/app.git", "https://github.com/acme/app.git"],
    ["https://example.com/a?token=abc&page=2", "https://example.com/a?token=***&page=2"],
    ["https://example.com/a?page=2&access_token=abc", "https://example.com/a?page=2&access_token=***"],
    ["Authorization: Bearer abc", "Authorization: Bearer ***"],
    [`using ghp_${"a1".repeat(18)} now`, "using *** now"],
    ["https://github.com/acme/app/pull/1 by sam@example.com", "https://github.com/acme/app/pull/1 by sam@example.com"],
  ])("shows %j as %j", async (printed, shown) => {
    const logs: string[] = [];
    await sent(`fatal: odd\n${printed}`, logs);
    expect(logs[1]).toBe(`${HEAD}fatal: odd\n${shown}`);
  });
});

it("says that gh didn't answer in time", async () => {
  await w.start();
  const pr = { base: "main", head: "story", title: "T", body: "" };
  expect(await createPr(w.repo.main, pr, { ghCommand: w.gh.command, ghTimeoutMs: 1 })).toBe(
    `${OPEN} ${REFUSED_COPY.noAnswer}`,
  );
});
