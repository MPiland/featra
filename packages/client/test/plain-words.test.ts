/**
 * STORY-81 AC3: the words the app shows use the product's words (merge into the feature, send back), never git
 * commands. Every copy table in client, work-format and server (each `*_COPY`, `*_MESSAGES`, `*_NOTES` and `*_LABELS`)
 * is found in the source, imported, its functions called with sample values, and each string checked. A table the
 * user never reads, written for an agent, is named in AGENT_TABLES with the reason.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { PRS_PAGE_COPY } from "../src/checks-bridge.ts";

/** Git's own commands and words, which the user shouldn't need to know. */
const GIT_WORDS =
  /\b(check(?:ed|ing)?(?: it)? out|checkouts?|push(?:ed|es|ing)?|pull(?:ed|s|ing)?(?!\s+requests?)|rebase[ds]?|worktrees?|detached|uncommitted|origin\/|git (?:add|commit|push|pull|checkout|rebase|stash|reset|fetch))\b|\bHEAD\b/i;

/** Tables written for an agent, never shown to the user, by `file:name`. */
const AGENT_TABLES: Readonly<Record<string, string>> = {
  "server/src/agent-messages.ts:AGENT_MESSAGES": "what an agent is told when its Featra MCP call is refused",
  "server/src/card-report.ts:REPORT_MESSAGES":
    "an agent's update_card refusals, which tell it to write in its own folder",
};

const ROOT = join(import.meta.dirname, "../../");
const TABLE = /^(export\s+)?const\s+([A-Z][A-Z0-9_]*_(?:COPY|MESSAGES|NOTES|LABELS|REFUSALS))\b/gm;

interface Table {
  key: string;
  file: string;
  name: string;
  exported: boolean;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

const TABLES: Table[] = ["client/src", "work-format/src", "server/src"].flatMap((root) =>
  sources(join(ROOT, root)).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(TABLE)].map((m) => {
      const name = m[2] ?? "";
      const key = `${relative(ROOT, file).replace(/\\/g, "/")}:${name}`;
      return { key, file, name, exported: m[1] !== undefined };
    }),
  ),
);

/** Sample values a copy function is called with, tried in turn until one doesn't throw. */
const SAMPLES: readonly unknown[][] = [["STORY-1"], [2], [["a.ts"]], [{}]];

function strings(value: unknown, path: string, out: [string, string][]): void {
  if (typeof value === "string") out.push([path, value]);
  else if (typeof value === "function") {
    for (const sample of SAMPLES) {
      try {
        const args = Array.from({ length: Math.max(value.length, 1) }, () => sample[0]);
        strings((value as (...a: unknown[]) => unknown)(...args), path, out);
        return;
      } catch {
        // Not this kind of value: try the next.
      }
    }
  } else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    // A `key` is an identifier the app reads, never shown.
    for (const [k, v] of Object.entries(value)) if (k !== "key") strings(v, `${path}.${k}`, out);
  }
}

describe("AC3: UI copy uses the product's words, not git commands", () => {
  it("finds every copy table, the setup page's and the card's among them, and each is exported so it is read", () => {
    const keys = TABLES.map((t) => t.key);
    for (const key of [
      "client/src/setup-page.ts:ROW_COPY",
      "work-format/src/browser-agent.ts:BROWSER_AGENT_COPY",
      "work-format/src/annotation-details.ts:DETAILS_COPY",
      "work-format/src/card-view-types.ts:CONTAINER_STATUS_LABELS",
      "server/src/github-prs.ts:PR_NOTES",
    ]) {
      expect(keys).toContain(key);
    }
    expect(TABLES.filter((t) => !t.exported).map((t) => t.key)).toEqual([]);
    expect(Object.keys(AGENT_TABLES).filter((k) => !keys.includes(k))).toEqual([]);
  });

  it("has no git command or git word in any string the app shows", async () => {
    const all: [string, string][] = [];
    for (const table of TABLES.filter((t) => !Object.hasOwn(AGENT_TABLES, t.key))) {
      const module = (await import(/* @vite-ignore */ table.file)) as Record<string, unknown>;
      expect(module[table.name], table.key).toBeDefined();
      strings(module[table.name], table.key, all);
    }
    expect(all.length).toBeGreaterThan(600);
    expect(all.some(([p]) => p.startsWith("client/src/checks-bridge.ts:PRS_PAGE_COPY."))).toBe(true);
    expect(all.filter(([, text]) => GIT_WORDS.test(text))).toEqual([]);
  });

  it("says merge into the feature where a PR is opened", () => {
    expect(PRS_PAGE_COPY.openHint).toContain("merge into the feature");
  });
});
