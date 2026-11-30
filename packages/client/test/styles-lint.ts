/**
 * The stylesheets' token rules (STORY-77 AC1), as a test reads them: spacing, type and corners come from tokens.css,
 * white is a token, and every var() names a custom property some stylesheet declares. A test helper: the product has no
 * CSS checks of its own.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const STYLES_DIR = join(import.meta.dirname, "../src/styles");
/** The one stylesheet whose custom properties may hold raw values: the tokens themselves. */
export const TOKENS_FILE = "tokens.css";

export interface Sheet {
  file: string;
  css: string;
}

/** Every stylesheet the app loads. */
export const readSheets = (dir = STYLES_DIR): Sheet[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".css"))
    .toSorted()
    .map((file) => ({ file, css: readFileSync(join(dir, file), "utf8") }));

interface Declaration {
  file: string;
  line: number;
  prop: string;
  value: string;
}

/** A sheet's declarations, comments left out; `line` is where each starts. */
export function declarations({ file, css }: Sheet): Declaration[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const out: Declaration[] = [];
  for (const m of plain.matchAll(/(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+);/g)) {
    const line = plain.slice(0, m.index).split("\n").length;
    out.push({ file, line, prop: m[1]!, value: m[2]!.trim().replace(/\s+/g, " ") });
  }
  return out;
}

/** Properties that take a spacing, type size or corner: none may hold a raw px value. */
const SCALED =
  /^(?:(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|(?:row-|column-)?gap|font|font-size|border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius)$/;
const RAW_PX = /(?<!\w)\d*\.?\d+px\b/;
const RAW_WHITE = /#fff(?:fff)?\b|(?<![\w-])white(?![\w-])|rgba?\(\s*255\s*,\s*255\s*,\s*255\b/i;
const BARE_NUMBER = /^\d*\.?\d+$/;

/** Every break of the token rules across `sheets`, one line each: `file:line prop: value (why)`. */
export function tokenProblems(sheets: readonly Sheet[]): string[] {
  const all = sheets.flatMap(declarations);
  const declared = new Set(all.filter((d) => d.prop.startsWith("--")).map((d) => d.prop));
  const problems: string[] = [];
  const flag = (d: Declaration, why: string) => problems.push(`${d.file}:${d.line} ${d.prop}: ${d.value} (${why})`);
  for (const d of all) {
    const custom = d.prop.startsWith("--");
    const token = custom && d.file === TOKENS_FILE;
    if (SCALED.test(d.prop) && RAW_PX.test(d.value)) flag(d, "raw px: use a token");
    if (d.prop === "font-weight" && !/^(?:var\(--weight-[\w-]+\)|inherit)$/.test(d.value)) flag(d, "raw weight");
    if (d.prop === "line-height" && BARE_NUMBER.test(d.value)) flag(d, "raw line height");
    if (!token && RAW_WHITE.test(d.value)) flag(d, "raw white: use --on-acc or a colour token");
    if (d.prop === "outline" && !/^(?:var\(--focus-ring\)|none)$/.test(d.value))
      flag(d, "raw outline: use --focus-ring");
    for (const [, name] of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!declared.has(name!)) flag(d, `${name} isn't defined`);
    }
  }
  return problems;
}
