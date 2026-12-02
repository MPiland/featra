/**
 * STORY-81 AC3: the words the app shows use the product's words (merge into the feature, send back), never git
 * commands. Every UI copy object is read here, its functions called with sample values, and each string checked.
 */
import { describe, expect, it } from "vitest";
import * as WF from "@featra/work-format";
import { EVIDENCE_WORDS, GAP_COPY, LADDER_LABELS } from "@featra/work-format/evidence-ladder";
import { HIDDEN_COPY } from "@featra/work-format/hidden-detail";
import { PR_STAGE_COPY } from "@featra/work-format/pr-stage";
import { SEND_COPY } from "../src/annotation-send.ts";
import { ANNOTATE_COPY } from "../src/annotations.ts";
import { BROWSER_COPY } from "../src/browser.ts";
import { EVIDENCE_COPY as CARD_EVIDENCE_COPY } from "../src/card-evidence.ts";
import { CARD_COPY, PR_COPY } from "../src/card-pane.ts";
import { CHAT_COPY } from "../src/chat-copy.ts";
import { CHECKS_PAGE_COPY, PRS_PAGE_COPY } from "../src/checks-bridge.ts";
import { AUTOSAVE_COPY } from "../src/components/controls/AutoSaveText.tsx";
import { DROPDOWN_COPY } from "../src/components/controls/Dropdown.tsx";
import { INBOX_COPY } from "../src/inbox.ts";
import { NEEDS_COPY } from "../src/needs.ts";
import { PROJECT_LABELS } from "../src/projects.ts";
import { PROOF_PAGE_COPY } from "../src/proof-bridge.ts";
import { ROLES_COPY } from "../src/roles-page.ts";
import { WORK_SETTINGS } from "../src/settings.ts";
import { SETUP_PAGE_COPY } from "../src/setup-page.ts";
import { BOARD_COPY, PROGRESS_COPY, WORK_COPY } from "../src/work-list.ts";

/** Git's own commands and words, which the user shouldn't need to know. */
const GIT_WORDS =
  /\b(check(?:ed)?(?: it)? out|checkout|push(?:ed)?|rebase|worktrees?|origin\/|git (?:add|commit|push|pull|checkout|rebase|stash|reset|fetch))\b|\bHEAD\b/i;

const COPY: Readonly<Record<string, unknown>> = {
  SEND_COPY,
  ANNOTATE_COPY,
  BROWSER_COPY,
  CARD_EVIDENCE_COPY,
  CARD_COPY,
  PR_COPY,
  CHAT_COPY,
  CHECKS_PAGE_COPY,
  PRS_PAGE_COPY,
  AUTOSAVE_COPY,
  DROPDOWN_COPY,
  INBOX_COPY,
  NEEDS_COPY,
  PROJECT_LABELS,
  PROOF_PAGE_COPY,
  ROLES_COPY,
  WORK_SETTINGS,
  SETUP_PAGE_COPY,
  WORK_COPY,
  PROGRESS_COPY,
  BOARD_COPY,
  ABANDON_COPY: WF.ABANDON_COPY,
  ACTION_COPY: WF.ACTION_COPY,
  BUG_COPY: WF.BUG_COPY,
  CHANGES_COPY: WF.CHANGES_COPY,
  CHECKS_COPY: WF.CHECKS_COPY,
  CI_PROOF_COPY: WF.CI_PROOF_COPY,
  DESIGN_REVIEW_COPY: WF.DESIGN_REVIEW_COPY,
  GAP_COPY,
  LADDER_LABELS,
  EVIDENCE_WORDS,
  EVIDENCE_COPY: WF.EVIDENCE_COPY,
  FEATURE_END_COPY: WF.FEATURE_END_COPY,
  HIDDEN_COPY,
  MERGE_COPY: WF.MERGE_COPY,
  PR_STAGE_COPY,
  PROOF_COPY: WF.PROOF_COPY,
  GITHUB_COPY: WF.GITHUB_COPY,
  REVIEW_COPY: WF.REVIEW_COPY,
};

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
  const all: [string, string][] = [];
  for (const [name, value] of Object.entries(COPY)) strings(value, name, all);

  it("reads every copy object", () => {
    expect(Object.entries(COPY).filter(([, v]) => v === undefined)).toEqual([]);
    expect(all.length).toBeGreaterThan(300);
    expect(all.some(([p]) => p.startsWith("PRS_PAGE_COPY."))).toBe(true);
  });

  it("has no git command or git word in any string the app shows", () => {
    expect(all.filter(([, text]) => GIT_WORDS.test(text))).toEqual([]);
  });

  it("says merge into the feature where a PR is opened", () => {
    expect(PRS_PAGE_COPY.openHint).toContain("merge into the feature");
  });
});
