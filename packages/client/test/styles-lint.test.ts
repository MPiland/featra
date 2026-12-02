/** STORY-77 AC1, AC2, AC6: every stylesheet takes its spacing, type, corners, white and focus ring from tokens.css. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { declarations, OUTLINE_OFF, readSheets, STYLES_DIR, tokenProblems, type Sheet } from "./styles-lint.ts";

const sheets = readSheets();
const tokens = new Map(
  declarations(sheets.find((s) => s.file === "tokens.css")!)
    .filter((d) => d.prop.startsWith("--"))
    .map((d) => [d.prop, d.value]),
);
const sheet = (css: string): Sheet[] => [{ file: "a.css", css }];

describe("the app's stylesheets", () => {
  it("reads every stylesheet index.css imports", () => {
    const index = readFileSync(join(STYLES_DIR, "index.css"), "utf8");
    const imported = [...index.matchAll(/@import\s+"\.\/([\w-]+\.css)"/g)].map((m) => m[1]);
    expect(imported.length).toBeGreaterThan(10);
    expect(sheets.map((s) => s.file)).toEqual(expect.arrayContaining(imported));
  });

  it("use only tokens for spacing, type, corners, white and outlines, and name only defined properties", () => {
    expect(tokenProblems(sheets)).toEqual([]);
  });

  it("define spacing, type size, line height, weight and radius scales and an on-accent colour", () => {
    for (const name of ["--space-1", "--space-2", "--space-4", "--space-8"]) expect(tokens.get(name)).toMatch(/px$/);
    for (const name of ["--text-xs", "--text-sm", "--text-base", "--text-md", "--text-lg"]) {
      expect(tokens.get(name)).toMatch(/px$/);
    }
    for (const name of ["--leading-tight", "--leading-normal", "--leading-relaxed"]) {
      expect(tokens.get(name)).toMatch(/^\d(\.\d+)?$/);
    }
    expect([tokens.get("--weight-regular"), tokens.get("--weight-medium"), tokens.get("--weight-semibold")]).toEqual([
      "400",
      "500",
      "600",
    ]);
    for (const name of ["--radius-sm", "--radius-md", "--radius-lg"]) expect(tokens.get(name)).toMatch(/px$/);
    expect(tokens.get("--on-acc")).toBe("#ffffff");
  });

  it("set the body in the bundled UI font first", () => {
    expect(tokens.get("--font-ui")).toMatch(/^"Inter Variable",/);
    const base = declarations(sheets.find((s) => s.file === "base.css")!);
    expect(base.find((d) => d.prop === "font")?.value).toContain("var(--font-ui)");
    const main = readFileSync(join(STYLES_DIR, "../main.tsx"), "utf8");
    expect(main).toMatch(/import "@fontsource-variable\/inter\/index\.css";\s*import "\.\/styles\/index\.css";/);
  });

  it("give every focusable control the accent focus ring", () => {
    expect(tokens.get("--focus-ring")).toBe("2px solid var(--acc)");
    const base = sheets.find((s) => s.file === "base.css")!.css;
    expect(base).toMatch(/(?:^|\n):focus-visible\s*\{\s*outline:\s*var\(--focus-ring\);/);
  });
});

describe("the token rules", () => {
  it("flag a raw px font size, padding, gap, margin and radius", () => {
    const css = `.a { font-size: 13px; padding: 4px 0; gap: 6px; margin-top: -2px; border-radius: 3px;
      font: 600 12px/1 sans-serif; border-top-left-radius: 2px; }`;
    expect(tokenProblems(sheet(css)).map((p) => p.split(" ")[1])).toEqual([
      "font-size:",
      "padding:",
      "gap:",
      "margin-top:",
      "border-radius:",
      "font:",
      "border-top-left-radius:",
    ]);
  });

  it("allow px in widths, borders and tokens, and zero spacing", () => {
    expect(tokenProblems(sheet(".a { width: 300px; border: 1px solid red; padding: 0; margin: 0 auto; }"))).toEqual([]);
    expect(tokenProblems([{ file: "tokens.css", css: ":root { --space-1: 4px; }" }])).toEqual([]);
  });

  it("flag a raw white in any spelling, outside the colour tokens", () => {
    const css = ".a { color: #fff; background: #FFFFFF; fill: white; border-color: rgb(255, 255, 255); }";
    expect(tokenProblems(sheet(css))).toHaveLength(4);
    expect(tokenProblems(sheet(".a { --x: #fff; }"))).toHaveLength(1);
    expect(tokenProblems([{ file: "tokens.css", css: ":root { --on-acc: #ffffff; }" }])).toEqual([]);
    expect(tokenProblems(sheet(".a { white-space: nowrap; color: #fffe; }"))).toHaveLength(1);
    const more =
      ".a { color: rgb(255 255 255); fill: hsl(0 0% 100%); stroke: #ffffffcc; background: hsla(0deg, 0%, 100%, .5); }";
    expect(tokenProblems(sheet(more))).toHaveLength(4);
    expect(tokenProblems(sheet(".a { color: #fffa00; background: #ffe; }"))).toEqual([]);
  });

  it("flag a raw rem or em on a spacing, type or corner property", () => {
    const css = ".a { padding: 0.5rem; font-size: 1.1em; margin-right: .3em; border-radius: 1REM; }";
    expect(tokenProblems(sheet(css))).toEqual([
      "a.css:1 padding: 0.5rem (raw rem: use a token)",
      "a.css:1 font-size: 1.1em (raw em: use a token)",
      "a.css:1 margin-right: .3em (raw em: use a token)",
      "a.css:1 border-radius: 1REM (raw rem: use a token)",
    ]);
    expect(tokenProblems(sheet(".a { width: 40em; max-width: 60rem; }"))).toEqual([]);
  });

  it("flag a raw length held in a custom property outside tokens.css, but for the listed grid", () => {
    expect(tokenProblems(sheet(".a { --pad: 7px; padding: var(--pad); }"))).toEqual([
      "a.css:1 --pad: 7px (raw px in a custom property)",
    ]);
    expect(tokenProblems(sheet(".a { --pad: 1.5rem; }"))).toHaveLength(1);
    expect(tokenProblems(sheet(".a { --work-grid: 14px minmax(0, 1fr) 116px; --key: var(--work-grid); }"))).toEqual([]);
  });

  it("read a rule's last declaration with no semicolon, and a property in capitals", () => {
    expect(tokenProblems(sheet(".a { color: red; padding: 4px }"))).toEqual([
      "a.css:1 padding: 4px (raw px: use a token)",
    ]);
    expect(tokenProblems(sheet(".a { PADDING: 4px; Font-Weight: 600 }"))).toEqual([
      "a.css:1 padding: 4px (raw px: use a token)",
      "a.css:1 font-weight: 600 (raw weight)",
    ]);
  });

  it("flag a weight and a unitless line height inside the font shorthand", () => {
    const tokensCss = ":root { --text-sm: 12px; --font-ui: x; --leading-normal: 1.4; --weight-medium: 500; }";
    const font = (v: string) =>
      tokenProblems([
        { file: "tokens.css", css: tokensCss },
        { file: "a.css", css: `.a { font: ${v}; }` },
      ]);
    expect(font("600 var(--text-sm) var(--font-ui)")).toEqual([
      "a.css:1 font: 600 var(--text-sm) var(--font-ui) (raw weight)",
    ]);
    expect(font("bold var(--text-sm) var(--font-ui)")).toHaveLength(1);
    expect(font("var(--text-sm)/1.4 var(--font-ui)")).toEqual([
      "a.css:1 font: var(--text-sm)/1.4 var(--font-ui) (raw line height)",
    ]);
    expect(font("var(--weight-medium) var(--text-sm)/var(--leading-normal) var(--font-ui)")).toEqual([]);
  });

  it("flag an outline switched off, or any outline longhand, but on the listed rules", () => {
    const css = `.a:focus { outline: none; } .b:focus-visible { outline-style: none; } .c { outline-width: 0; }
      .d { outline-color: transparent; }`;
    expect(tokenProblems(sheet(css)).map((p) => p.split(" ")[1])).toEqual([
      "outline:",
      "outline-style:",
      "outline-width:",
      "outline-color:",
    ]);
    for (const selector of Object.keys(OUTLINE_OFF)) {
      expect(tokenProblems(sheet(`${selector} { outline: none; }`))).toEqual([]);
    }
    expect(Object.values(OUTLINE_OFF).every((why) => why.length > 0)).toBe(true);
    expect(
      tokenProblems(sheet(":root { --focus-inset: -2px; } .a:focus-visible { outline-offset: var(--focus-inset); }")),
    ).toEqual(["a.css:1 --focus-inset: -2px (raw px in a custom property)"]);
  });

  it("flag a var() no stylesheet defines, in any sheet, and accept one another sheet defines", () => {
    expect(tokenProblems(sheet(".a { color: var(--muted); }"))).toEqual([
      "a.css:1 color: var(--muted) (--muted isn't defined)",
    ]);
    expect(tokenProblems(sheet(".a { color: var(--nope, red); }"))).toHaveLength(1);
    const two = [...sheet(".a { color: var(--x); }"), { file: "b.css", css: ".b { --x: red; }" }];
    expect(tokenProblems(two)).toEqual([]);
  });

  it("flag a raw weight, a unitless line height and an outline that isn't the ring", () => {
    const css = ".a { font-weight: 600; line-height: 1.5; outline: 2px solid blue; }";
    expect(tokenProblems(sheet(css))).toHaveLength(3);
    const ok = ".a { font-weight: var(--weight-medium); line-height: 18px; outline: var(--focus-ring); }";
    const tokensCss = ":root { --weight-medium: 500; --focus-ring: 2px solid red; }";
    expect(tokenProblems([{ file: "tokens.css", css: tokensCss }, ...sheet(ok)])).toEqual([]);
  });

  it("ignore comments and report the line a declaration starts on", () => {
    expect(tokenProblems(sheet("/* padding: 4px; */\n.a {\n  gap: 6px;\n}"))).toEqual([
      "a.css:3 gap: 6px (raw px: use a token)",
    ]);
  });
});
