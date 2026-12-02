import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, type Rgba } from "../e2e/contrast.ts";
import { STYLES, THEMES } from "./token-colours.ts";

/**
 * STORY-77 AC6: the composer's frame is the --field-line token, which meets 3:1 (WCAG 1.4.11) on the surfaces a field
 * sits on, in both themes. Reads the shipped CSS; e2e/readable-chat.spec.ts measures the rendered frame.
 * STORY-82 moved the frame from the text area to the box round it (spec change): the box is framed, the text isn't;
 * the composer's rules are in composer.css.
 */
const chat = readFileSync(join(STYLES, "composer.css"), "utf8");
const rule = (selector: string) =>
  new RegExp(`(?:^|\\n)${selector.replaceAll(".", "\\.")}\\s*\\{[^}]*\\}`).exec(chat)?.[0] ?? "";
const box = rule(".composer-box");
const textarea = rule(".composer-box textarea");

describe("the composer's frame", () => {
  it("is the --field-line token", () => {
    expect(box).toContain("border: 1px solid var(--field-line)");
    expect(textarea).toContain("border: 0;");
  });

  it.each(Object.entries(THEMES))("meets 3:1 on the window and sidebar in the %s theme", (_theme, t) => {
    const line = t["field-line"] as Rgba;
    for (const surface of ["bg", "side"]) {
      expect(contrast(line, t[surface] as Rgba), surface).toBeGreaterThanOrEqual(3);
    }
  });
});
