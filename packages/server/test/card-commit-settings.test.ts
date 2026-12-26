/**
 * BUG-99: the user's hooks, signing, line endings and identity on a commit Featra builds itself in their checkout, as
 * `git commit` applies them. Real git and hooks (card-commit-world.ts); only the signing programs are stand-ins.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { serializeCard, setStatus } from "@featra/work-format";
import { cardIndexesRemoved } from "../src/card-commit.ts";
import { CHECKOUT_MESSAGES } from "../src/checkout-read.ts";
import { HOOKS_NEED_GIT } from "../src/git-hooks.ts";
import { runGit } from "../src/git-run.ts";
import { onOwnCommit } from "../src/own-commits.ts";
import { BRANCH, commitWorld, MESSAGE, PATH } from "./card-commit-world.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

withoutInheritedGitConfig();

const w = commitWorld();
const { git, tip, status, file, read, write, refusedAsItWas, hook, committed } = w;
/** A git older than 2.36, which has no `git hook`. */
const oldGit: typeof runGit = async (command, dir, args, options) => {
  if (args[0] === "version") return { code: 0, stdout: "git version 2.35.1.windows.2\n", stderr: "" };
  if (args[0] === "hook")
    return { code: 1, stdout: "", stderr: "git: 'hook' is not a git command. See 'git --help'.\n" };
  return runGit(command, dir, args, options);
};

/** A git whose settings can't be read. */
const unread: typeof runGit = async (command, dir, args, options) =>
  args[0] === "config"
    ? { code: 3, stdout: "", stderr: "fatal: bad config line 1 in file config\n" }
    : runGit(command, dir, args, options);

/** Whether the git in use runs hooks from its settings (2.54). */
const [, MAJOR = 0, MINOR = 0] = (
  /(\d+)\.(\d+)/.exec(execFileSync("git", ["version"], { encoding: "utf8" })) ?? []
).map(Number);
const CONFIG_HOOKS = MAJOR > 2 || (MAJOR === 2 && MINOR >= 54);

/** A program that signs as `gpg` or `ssh-keygen` does for git, as far as git reads it; it counts its runs. */
function signer(body: string) {
  const program = join(w.repo.root, "signer.sh");
  writeFileSync(program, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return program.replaceAll("\\", "/");
}

describe("the repository's hooks", () => {
  it("commits the files a hook stages too, and the checkout's index and status agree", async () => {
    hook("pre-commit", "echo built > built.txt\necho more >> other.txt\ngit add built.txt other.txt");
    expect(await write()).toBeNull();
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n")).toEqual([PATH, "built.txt", "other.txt"]);
    expect(status()).toBe("");
  });

  it("keeps what the user has staged of a file a hook stages too", async () => {
    writeFileSync(join(w.side, "other.txt"), "mine\n");
    git("add", "other.txt");
    hook("pre-commit", "echo hooked > other.txt\ngit add other.txt");
    expect(await write()).toBeNull();
    expect(git("show", "HEAD:other.txt")).toBe("hooked");
    expect(git("show", ":other.txt")).toBe("mine");
  });

  it("commits a hook's formatting of the card, which is still the same card", async () => {
    hook("pre-commit", `printf '\\n\\n' >> ${PATH}\ngit add ${PATH}`);
    expect(await write()).toBeNull();
    expect(committed()).toBe(`${w.text}\n\n`);
    expect(status()).toBe("");
    expect(w.logged).toEqual([]);
  });

  it("never commits a hook's other card as Featra's: it stays on disk, and the log says so", async () => {
    hook("pre-commit", `sed 's/title: FEAT-1/title: Hooked/' ${PATH} > t && mv t ${PATH}\ngit add ${PATH}`);
    expect(await write()).toBeNull();
    expect(committed()).toBe(w.text);
    expect(readFileSync(file(), "utf8")).toContain("title: Hooked");
    expect(status()).toBe(`M ${PATH}`);
    expect(w.logged).toEqual([expect.stringContaining(`${PATH} in ${w.look.root ?? ""} was changed by a git hook`)]);
  });

  it("gives the message to its hooks: one changes it, one refuses it", async () => {
    hook("prepare-commit-msg", '[ "$2" = message ] && echo "Signed-off-by: Test" >> "$1"');
    hook("commit-msg", 'grep -q "Signed-off-by" "$1" || exit 1\necho "Checked: yes" >> "$1"');
    expect(await write()).toBeNull();
    expect(git("log", "-1", "--format=%B")).toBe(`${MESSAGE}\nSigned-off-by: Test\nChecked: yes`);
    await read();
    hook("commit-msg", "echo 'bad message' >&2\nexit 1");
    w.text = serializeCard(setStatus(w.look.card, "done", "developer", "2026-12-26T11:00:00Z"));
    expect(await refusedAsItWas()).toContain("bad message");
  });

  it("runs them from core.hooksPath, once each, with post-commit seeing the commit", async () => {
    const hooks = join(w.repo.root, "hooks");
    mkdirSync(hooks);
    const ran = join(w.repo.root, "ran").replaceAll("\\", "/");
    for (const name of ["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit"])
      writeFileSync(join(hooks, name), `#!/bin/sh\necho "${name} $(git rev-parse HEAD)" >> "${ran}"\n`, {
        mode: 0o755,
      });
    git("config", "core.hooksPath", hooks);
    expect(await write()).toBeNull();
    const said = readFileSync(ran, "utf8").trim().split("\n");
    expect(said).toEqual([
      `pre-commit ${w.old}`,
      `prepare-commit-msg ${w.old}`,
      `commit-msg ${w.old}`,
      `post-commit ${tip()}`,
    ]);
  });

  it("refuses the write when a hook leaves no message", async () => {
    hook("commit-msg", ': > "$1"');
    expect(await refusedAsItWas()).toBe(CHECKOUT_MESSAGES.noMessage);
  });

  it("has saved the card whatever post-commit answers, as git has", async () => {
    hook("post-commit", "echo 'too late' >&2\nexit 1");
    expect(await write()).toBeNull();
    expect(committed()).toBe(w.text);
    expect(status()).toBe("");
  });

  it.runIf(CONFIG_HOOKS)("runs those that are only in the settings", async () => {
    git("config", "hook.check.event", "pre-commit");
    git("config", "hook.check.command", "echo 'settings say no' >&2; exit 1");
    expect(await refusedAsItWas()).toContain("settings say no");
  });

  it.runIf(process.platform === "win32")("runs one that is a program on Windows, pre-commit.exe", async () => {
    hook("post-commit", "exit 0");
    // Without arguments this answers 2, so the commit is refused.
    const where = join(process.env["SystemRoot"] ?? "C:/Windows", "System32", "where.exe");
    copyFileSync(where, join(w.repo.main, ".git", "hooks", "pre-commit.exe"));
    expect(await refusedAsItWas()).not.toBeNull();
  });

  it("refuses the write on a git older than 2.36 that has a hook to run, and says which git it needs", async () => {
    hook("pre-commit", "exit 0");
    expect(await refusedAsItWas(() => write(oldGit))).toContain(HOOKS_NEED_GIT);
  });

  it("commits on such a git where there is no hook to run", async () => {
    git("config", "core.hooksPath", join(w.repo.root, "none"));
    hook("pre-commit", "exit 1");
    expect(await write(oldGit)).toBeNull();
    expect(committed()).toBe(w.text);
  });
});

describe("the user's git settings", () => {
  const GPG = `cat >/dev/null
echo '[GNUPG:] BEGIN_SIGNING' >&2
echo '[GNUPG:] SIG_CREATED D 1 8 00 1 A' >&2
printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nstand-in\\n-----END PGP SIGNATURE-----\\n'`;
  const SSH = `for last; do :; done
printf -- '-----BEGIN SSH SIGNATURE-----\\nstand-in\\n-----END SSH SIGNATURE-----\\n' > "$last.sig"`;

  it.each([
    ["openpgp", "gpg.program", GPG, "PGP"],
    ["x509", "gpg.x509.program", GPG.replaceAll("PGP SIGNATURE", "SIGNED MESSAGE"), "SIGNED MESSAGE"],
    ["ssh", "gpg.ssh.program", SSH, "SSH"],
  ])("signs the commit as they say, with %s", async (format, key, body, mark) => {
    git("config", "commit.gpgsign", "true");
    git("config", "gpg.format", format);
    git("config", key, signer(body));
    writeFileSync(join(w.repo.root, "key.pub"), "ssh-ed25519 AAAA test\n");
    git("config", "user.signingkey", format === "ssh" ? join(w.repo.root, "key.pub") : "test");
    expect(await write()).toBeNull();
    expect(git("cat-file", "commit", "HEAD")).toMatch(new RegExp(`^gpgsig -----BEGIN ${mark}`, "m"));
    expect(committed()).toBe(w.text);
  });

  it("refuses the write when they can't be read, as it might need signing", async () => {
    expect(await refusedAsItWas(() => write(unread))).toContain("bad config line 1");
  });

  it("refuses the write when signing fails", async () => {
    git("config", "commit.gpgsign", "true");
    git("config", "gpg.program", signer("echo 'no secret key' >&2\nexit 1"));
    git("config", "user.signingkey", "test");
    expect(await refusedAsItWas()).toContain("no secret key");
  });

  it.each([
    ["core.autocrlf", () => void git("config", "core.autocrlf", "true")],
    [".gitattributes", () => writeFileSync(join(w.side, ".gitattributes"), "*.md text eol=crlf\n")],
  ])("commits the card with the line endings %s asks for, and leaves it clean", async (_name, ask) => {
    ask();
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "settings");
    rmSync(file());
    git("checkout", "--", PATH);
    expect(readFileSync(file(), "utf8")).toContain("\r\n");
    await read();
    expect(await write()).toBeNull();
    expect(git("cat-file", "blob", `HEAD:${PATH}`)).toBe(w.text.trim());
    expect(status()).toBe("");
  });

  it("commits as the user, dated now, and says it in the checkout's own reflog; a watch hears it", async () => {
    const heard: (string | null)[] = [];
    const stop = onOwnCommit((common) => heard.push(common));
    const from = Math.floor(Date.now() / 1000);
    expect(await write()).toBeNull();
    stop();
    const [name, author, committer] = git("log", "-1", "--format=%an <%ae>%n%at%n%ct").split("\n");
    expect(name).toBe("Test <test@example.invalid>");
    for (const at of [author, committer]) expect(Number(at)).toBeGreaterThanOrEqual(from);
    for (const ref of ["HEAD", BRANCH]) expect(git("reflog", "-1", "--format=%gs", ref)).toBe(`commit: ${MESSAGE}`);
    expect(heard).toEqual([resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"))]);
  });

  it("leaves no index of its own behind", async () => {
    expect(await write()).toBeNull();
    await cardIndexesRemoved();
    expect(readdirSync(git("rev-parse", "--absolute-git-dir")).filter((n) => n.startsWith("featra-"))).toEqual([]);
  });
});
