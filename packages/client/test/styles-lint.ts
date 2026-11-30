/**
 * The stylesheets' token rules (STORY-77 AC1, AC6), as a test reads them: spacing, type and corners come from
 * tokens.css, white is a token, focus shows the accent ring, and every var() names a custom property some stylesheet
 * declares. A test helper: the product has no CSS checks of its own.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const STYLES_DIR = join(import.meta.dirname, "../src/styles");
/** The one stylesheet whose custom properties may hold raw values: the tokens themselves. */
export const TOKENS_FILE = "tokens.css";

/** Custom properties outside tokens.css that may hold raw lengths, each with its reason. */
export const RAW_CUSTOM: Readonly<Record<string, string>> = {
  "--work-grid": "its tracks mirror WORK_GRID in work-columns.ts, which sets them on the list",
};

/** Rules that may switch the outline off, each with its reason. Every other focus shows the ring. */
export const OUTLINE_OFF: Readonly<Record<string, string>> = {
  ".bcard-open:focus-visible": "the ring is drawn on its ::after, round the whole card",
  ".card-pane:focus": "a container focused by script, never by Tab",
  ".composer-box textarea:focus-visible":
    "the ring is drawn round the composer's box (data-focus-frame), over its frame",
};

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

export interface Declaration {
  file: string;
  line: number;
  /** The rule's selector, whitespace collapsed; empty at the top level. */
  selector: string;
  prop: string;
  value: string;
}

const squash = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * A sheet's declarations, comments and strings read past; `line` is where each starts. A rule's last declaration may
 * leave out its `;`, and a property name is matched in any case.
 */
export function declarations({ file, css }: Sheet): Declaration[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const out: Declaration[] = [];
  const selectors: string[] = [];
  let start = 0;
  const lineAt = (i: number) => plain.slice(0, i).split("\n").length;
  const take = (end: number) => {
    const from = start;
    const raw = plain.slice(from, end);
    start = end + 1;
    const colon = raw.indexOf(":");
    if (colon < 0 || raw.trim().startsWith("@")) return;
    const name = raw.slice(0, colon).trim();
    if (!/^(?:--[\w-]+|-?[a-z][\w-]*)$/i.test(name)) return;
    const prop = name.startsWith("--") ? name : name.toLowerCase();
    const line = lineAt(from + raw.search(/\S/));
    const selector = selectors.findLast((s) => !s.startsWith("@")) ?? "";
    out.push({ file, line, selector, prop, value: squash(raw.slice(colon + 1)) });
  };
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i];
    if (c === '"' || c === "'") {
      const close = plain.indexOf(c, i + 1);
      i = close < 0 ? plain.length : close;
    } else if (c === "{") {
      selectors.push(squash(plain.slice(start, i)));
      start = i + 1;
    } else if (c === ";") {
      take(i);
    } else if (c === "}") {
      take(i);
      selectors.pop();
    }
  }
  return out;
}

/** Properties that take a spacing, type size or corner: none may hold a raw length. */
const SCALED =
  /^(?:(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|(?:row-|column-)?gap|font|font-size|border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius)$/;
const RAW_LENGTH = /(?<![\w.])\d*\.?\d+(px|rem|em)\b/i;
const RAW_WHITE =
  /#f{3}(?:[\da-f]|f{3}(?:[\da-f]{2})?)?\b|(?<![\w-])white(?![\w-])|rgba?\(\s*255[\s,]+255[\s,]+255\b|hsla?\(\s*0(?:deg)?[\s,]+0%[\s,]+100%/i;
const BARE_NUMBER = /^\d*\.?\d+$/;
const FONT_WEIGHT = /(?:^|\s)(?:[1-9]00|bold(?:er)?|lighter)(?=\s|$)/i;
const FONT_LEADING = /\/\s*\d*\.?\d+(?=\s|$)/;
const OUTLINE_LONGHAND = /^outline-(?:style|width|color)$/;

/** Why `d` breaks the token rules, if it does. */
function reasons(d: Declaration, declared: ReadonlySet<string>): string[] {
  const why: string[] = [];
  const custom = d.prop.startsWith("--");
  const length = RAW_LENGTH.exec(d.value)?.[1]?.toLowerCase();
  if (length && SCALED.test(d.prop)) why.push(`raw ${length}: use a token`);
  if (length && custom && d.file !== TOKENS_FILE && !(d.prop in RAW_CUSTOM))
    why.push(`raw ${length} in a custom property`);
  if (d.prop === "font-weight" && !/^(?:var\(--weight-[\w-]+\)|inherit)$/.test(d.value)) why.push("raw weight");
  if (d.prop === "font" && FONT_WEIGHT.test(d.value)) why.push("raw weight");
  if (d.prop === "line-height" && BARE_NUMBER.test(d.value)) why.push("raw line height");
  if (d.prop === "font" && FONT_LEADING.test(d.value)) why.push("raw line height");
  if (!(custom && d.file === TOKENS_FILE) && RAW_WHITE.test(d.value))
    why.push("raw white: use --on-acc or a colour token");
  const off = d.selector in OUTLINE_OFF;
  if (d.prop === "outline" && d.value !== "var(--focus-ring)" && !(off && /^(?:none|0)$/.test(d.value))) {
    why.push("raw outline: use --focus-ring");
  }
  if (OUTLINE_LONGHAND.test(d.prop) && !off) why.push("outline longhand: use outline: var(--focus-ring)");
  for (const [, name] of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
    if (!declared.has(name!)) why.push(`${name} isn't defined`);
  }
  return why;
}

/** Every break of the token rules across `sheets`, one line per declaration: `file:line prop: value (why; why)`. */
export function tokenProblems(sheets: readonly Sheet[]): string[] {
  const all = sheets.flatMap(declarations);
  const declared = new Set(all.filter((d) => d.prop.startsWith("--")).map((d) => d.prop));
  return all.flatMap((d) => {
    const why = reasons(d, declared);
    return why.length ? [`${d.file}:${d.line} ${d.prop}: ${d.value} (${why.join("; ")})`] : [];
  });
}
