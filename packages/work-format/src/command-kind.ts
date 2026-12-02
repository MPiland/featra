/**
 * What a shell command is for, by the program that runs (STORY-81 review M2, ADR 0056): tests, an install, checks or a
 * build. Only the first command counts, after any `cd … &&` and environment prefix, and only its program and the
 * script it runs: `rm -rf test-results` removes files, it doesn't run tests. Anything else is "a command".
 */
export type CommandKind = "tests" | "install" | "checks" | "build" | "command";

const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
/** Runners that run their next word as a program: `npx vitest`, `pnpm exec tsc`, `uv run pytest`. */
const PASS_THROUGH = new Set(["npx", "pnpx", "bunx"]);
const PASS_THROUGH_VERBS = new Set(["exec", "dlx", "x", "run"]);
const INSTALL_VERBS = new Set(["install", "i", "add", "ci", "sync"]);

const TOOLS: Readonly<Record<string, CommandKind>> = {
  vitest: "tests",
  jest: "tests",
  pytest: "tests",
  playwright: "tests",
  mocha: "tests",
  oxlint: "checks",
  eslint: "checks",
  tsc: "checks",
  oxfmt: "checks",
  prettier: "checks",
  biome: "checks",
};

/** Subcommands of a language's own tool: `cargo test`, `go build`, `pip install`. */
const SUBCOMMANDS: Readonly<Record<string, Readonly<Record<string, CommandKind>>>> = {
  cargo: { test: "tests", build: "build", check: "checks", clippy: "checks", fmt: "checks", add: "install" },
  go: { test: "tests", build: "build", vet: "checks" },
  pip: { install: "install" },
  pip3: { install: "install" },
  uv: { sync: "install", add: "install", pip: "install" },
};

/** A package script's name: `test`, `test:e2e`, `lint`, `build:app`. */
function scriptKind(script: string): CommandKind {
  const name = script.split(":")[0] ?? "";
  if (name === "test" || name === "e2e") return "tests";
  if (["lint", "typecheck", "format", "check"].includes(name)) return "checks";
  if (["build", "compile", "package"].includes(name)) return "build";
  return "command";
}

/** A program's own name: no folders, extension or quotes. */
const program = (word: string) =>
  (word.replace(/["']/g, "").split(/[\\/]/).pop() ?? "").replace(/\.(?:exe|cmd|bat|ps1)$/i, "").toLowerCase();

function wordsKind(words: readonly string[]): CommandKind {
  const [first = "", ...args] = words;
  const name = program(first);
  if (PASS_THROUGH.has(name)) return wordsKind(args);
  if (PACKAGE_MANAGERS.has(name)) {
    const [verb = "", ...rest] = args;
    if (INSTALL_VERBS.has(verb)) return "install";
    if (verb === "run") return scriptKind(rest[0] ?? "");
    if (PASS_THROUGH_VERBS.has(verb)) return wordsKind(rest);
    return scriptKind(verb);
  }
  if ((name === "python" || name === "python3") && args[0] === "-m") return wordsKind(args.slice(1));
  if (name === "uv" && args[0] === "run") return wordsKind(args.slice(1));
  const sub = SUBCOMMANDS[name];
  if (sub && Object.hasOwn(sub, args[0] ?? "")) return sub[args[0] ?? ""] ?? "command";
  return Object.hasOwn(TOOLS, name) ? (TOOLS[name] ?? "command") : "command";
}

/** The first command that does the work: not a `cd`, without `VAR=value` or `env` before it. */
function firstCommand(command: string): string[] {
  for (const part of command.split(/&&|\|\||;|\||\n/)) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    while (words.length > 0 && (/^\w+=/.test(words[0] ?? "") || words[0] === "env")) words.shift();
    const name = program(words[0] ?? "");
    if (name && name !== "cd" && name !== "pushd" && name !== "set-location") return words;
  }
  return [];
}

/** What `command` is for. */
export const commandKind = (command: string): CommandKind => wordsKind(firstCommand(command));
