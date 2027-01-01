import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STATUS_TONES, TONE_COLOURS } from "@featra/work-format/status-tones";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-79 AC5 over the shipped CSS: each status tone means one thing across the app. tones.css sets each tone's colour
 * to the token work-format's tone map names, no two tones resolve to one colour in either theme, active work isn't the
 * warning colour, every tone's text meets 4.5:1 on the surfaces a row or the card pane can have, and no other client
 * stylesheet names a status token but for the listed exceptions, each with its reason.
 */
const tones = readFileSync(join(STYLES, "tones.css"), "utf8");
/** Every client stylesheet but tones.css, by file name. */
const files = readdirSync(STYLES).filter((f) => f.endsWith(".css") && f !== "tones.css" && f !== "tokens.css");
const sheets = files.map((f) => readFileSync(join(STYLES, f), "utf8"));
/** A sheet's rules, comments left out: each selector list (split on the commas outside parentheses) and its body. */
const rules = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel = "", body = ""]) => ({
    selectors: sel.split(/,(?![^()]*\))/).map((s) => s.trim()),
    body,
  }));
/** The token tones.css gives a tone: the --tone of the rule whose selector list holds `.tone-<tone>`. */
const tokenOf = (tone: string) =>
  rules(tones)
    .find((r) => r.selectors.includes(`.tone-${tone}`))
    ?.body.match(/--tone:\s*var\((--[a-z0-9-]+)\)/)?.[1];
/** The status tokens: every tone's colour but idle's, which is the app's tertiary text colour too. */
const STATUS_TOKENS = new RegExp(
  `var\\((${Object.values(TONE_COLOURS)
    .filter((t) => t !== TONE_COLOURS.idle)
    .join("|")})\\)`,
);

/**
 * The uses of a status token outside tones.css that aren't a status, by sheet and selector: an error message, a form's
 * validation or a destructive action is drawn in the failed colour, but says nothing about a card, a PR or a run.
 */
const EXCEPTIONS: Record<string, string> = {
  "annotate.css .annotation-details .annotation-errors": "an error message",
  'button.css .button:where([data-variant="danger"])': "a destructive action",
  'button.css .button:where([data-variant="danger"]):hover:not(:disabled, [aria-disabled="true"])':
    "a destructive action, hovered",
  'menus.css .mi[data-variant="danger"]:not([aria-disabled="true"])': "a destructive menu item",
  "card-pane.css .card-error": "an error message",
  "card-pane.css .inline-refusal": "a refused edit's message",
  "changes.css .changes-error": "an error message",
  "chat-list.css .chat-error": "an error message",
  "controls.css .field-error": "a form's validation: why a Settings field's save was refused (STORY-80)",
  "dialog.css .dialog .form-error": "a form's validation",
  'fields.css .text-field[aria-invalid="true"]': "a form's validation",
  'fields.css .dropdown-button[aria-invalid="true"]': "a form's validation",
  "settings.css .setting-error": "an error message",
  "setup.css .setup-error": "an error message",
  "work.css .work-error": "an error message",
  "work.css .stale-error": "an error message",
  "uat.css .uat-error": "an error message: why a UAT result wasn't saved",
};

describe("the tone map in the stylesheets", () => {
  it.each(STATUS_TONES)("draws %s in the token the map names", (tone) => {
    expect(tokenOf(tone)).toBe(TONE_COLOURS[tone]);
  });

  it("names a status token in no other client stylesheet, but for its listed exceptions", () => {
    const found = files.flatMap((file, i) =>
      rules(sheets[i] ?? "")
        .filter((r) => STATUS_TOKENS.test(r.body))
        .flatMap((r) => r.selectors.map((s) => `${file} ${s}`)),
    );
    expect(found.filter((use) => !(use in EXCEPTIONS))).toEqual([]);
    expect(Object.keys(EXCEPTIONS).filter((use) => !found.includes(use))).toEqual([]);
  });

  it("draws each element tones.css lists under a tone with that tone, never a colour of its own", () => {
    const listed = rules(tones).flatMap((r) =>
      r.selectors.filter((s) => !s.startsWith(".tone-") && /--tone:/.test(r.body)),
    );
    expect(listed).toContain(".badge-review");
    const css = sheets.join("\n");
    for (const s of listed)
      expect(css, s).toMatch(new RegExp(`${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^{]*\\{[^}]*var\\(--tone\\)`));
  });

  it("sets a tone's colour in tones.css only", () => {
    for (const css of sheets) expect(css).not.toMatch(/\.tone-[a-z]+\s*\{[^}]*--tone:/);
  });

  it("no longer draws a stage's label, a merged PR or a check in a colour of its own", () => {
    for (const css of sheets) {
      expect(css).not.toMatch(/\.st\.tone-review/);
      expect(css).not.toMatch(/\.pr-merged/);
      expect(css).not.toMatch(/\.checks-(passing|failing|pending)/);
    }
  });

  it.each(Object.entries(THEMES))("gives no two tones one colour in the %s theme", (_theme, t) => {
    const hex = STATUS_TONES.map((tone) => t[TONE_COLOURS[tone].slice(2)]?.join(","));
    expect(hex.every(Boolean)).toBe(true);
    expect(new Set(hex).size).toBe(hex.length);
    expect(t[TONE_COLOURS.active.slice(2)]).not.toEqual(t["warn"]);
  });

  it.each(Object.entries(THEMES))(
    "meets 4.5:1 for every tone on every row and pane surface in the %s theme",
    (_t, t) => {
      for (const tone of STATUS_TONES) {
        const colour = t[TONE_COLOURS[tone].slice(2)] as Rgba;
        for (const surface of ["bg", "side", "row"])
          expect(contrast(colour, t[surface] as Rgba), `${tone} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
