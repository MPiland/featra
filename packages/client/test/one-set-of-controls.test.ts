/**
 * STORY-78 over the real source and stylesheets: one Button (AC1), no native select (AC3) and one field style (AC4).
 * The components' behaviour is proved by their own tests; this proves nothing in the app goes round them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROL_KINDS } from "../src/controls.ts";
import { declarations, readSheets } from "./styles-lint.ts";

const SRC = join(import.meta.dirname, "../src");
const BUTTON = "components/controls/Button.tsx";

interface Source {
  file: string;
  text: string;
}

function sources(dir = SRC): Source[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    if (!/\.tsx?$/.test(name)) return [];
    return [{ file: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }];
  });
}

/** Every JSX element `<name …>` in a source, as its opening tag's text, braces and strings read past. */
function tags(text: string, name: string): string[] {
  const out: string[] = [];
  const open = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (const m of text.matchAll(open)) {
    let depth = 0;
    let end = m.index;
    for (let i = m.index; i < text.length; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === '"' && depth === 0) i = text.indexOf('"', i + 1);
      else if (c === ">" && depth === 0) {
        end = i + 1;
        break;
      }
    }
    out.push(text.slice(m.index, end));
  }
  return out;
}

const all = sources();
const tsx = all.filter((s) => s.file.endsWith(".tsx"));

describe("one Button (AC1)", () => {
  it("every raw <button> outside Button is a control of its own, which says what it is", () => {
    // The scan reads the real tags: each control kind is found where it is drawn.
    const kinds = new Set(
      tsx.flatMap(({ text }) => tags(text, "button")).map((t) => /data-control="([^"]+)"/.exec(t)?.[1]),
    );
    expect([...CONTROL_KINDS].filter((k) => !kinds.has(k))).toEqual([]);
    const problems = tsx.flatMap(({ file, text }) =>
      file === BUTTON
        ? []
        : tags(text, "button").flatMap((tag) => {
            const kind = /data-control="([^"]+)"/.exec(tag)?.[1];
            if (kind && (CONTROL_KINDS as readonly string[]).includes(kind)) return [];
            return [`${file}: ${tag.slice(0, 80).replace(/\s+/g, " ")}`];
          }),
    );
    expect(problems).toEqual([]);
  });

  it("Button has a variant and a size on every button it draws", () => {
    const button = tsx.find((s) => s.file === BUTTON)!;
    const [tag] = tags(button.text, "button");
    expect(tag).toMatch(/data-variant=\{variant\}/);
    expect(tag).toMatch(/data-size=\{size\}/);
  });

  it("changes a Button's colours at once, so a theme switch or a new state never shows a colour half-way", () => {
    // A half-way colour fails contrast while it lasts: a light theme's icon colour on the dark title bar.
    const button = readSheets()
      .filter((s) => s.file === "button.css")
      .flatMap(declarations);
    expect(button.length).toBeGreaterThan(0);
    expect(button.filter((d) => d.prop.startsWith("transition")).map((d) => `${d.selector} { ${d.prop} }`)).toEqual([]);
  });

  it("no class of the old buttons is left, in the source or the stylesheets", () => {
    const inSource = tsx.filter(({ text }) => /className=\{?[`"][^`"]*\b(btn|review-draft)\b/.test(text));
    const inSheets = readSheets().filter(({ css }) => /\.(btn|review-draft)\b/.test(css));
    expect(inSource.map((s) => s.file)).toEqual([]);
    expect(inSheets.map((s) => s.file)).toEqual([]);
  });
});

/** Sources whose primary is drawn into a group another source marks, each with where. */
const PRIMARY_IN_CALLERS_GROUP: Readonly<Record<string, string>> = {
  "components/work/AcceptStory.tsx": "the row, the card pane and the story's session each mark its group",
};

describe("one primary per group (AC2)", () => {
  it("every source that draws a primary marks the action group it sits in", () => {
    const problems = tsx.flatMap(({ file, text }) => {
      const primaries = tags(text, "Button").filter((t) => /variant="primary"/.test(t));
      if (primaries.length === 0 || file in PRIMARY_IN_CALLERS_GROUP) return [];
      // A dialog's actions={…} sit in the dialog's own group (Dialog.tsx).
      if (/data-actions=/.test(text) || /actions=\{\s*<Button[^>]*variant="primary"/.test(text)) return [];
      return [file];
    });
    expect(problems).toEqual([]);
  });
});

describe("no native select (AC3)", () => {
  it("no source draws a <select> or an <option>", () => {
    const found = tsx.filter(({ text }) => tags(text, "select").length + tags(text, "option").length > 0);
    expect(found.map((s) => s.file)).toEqual([]);
  });

  it("no stylesheet styles one", () => {
    const rules = readSheets()
      .flatMap(declarations)
      .filter((d) => /(^|[\s,>+~(])select\b/.test(d.selector));
    expect(rules.map((d) => `${d.file}:${d.line} ${d.selector}`)).toEqual([]);
  });
});

/** A field's look: what only fields.css may set on one. */
const FRAME = /^(border|border-color|border-width|border-style|background|background-color|outline)$/;
/** A selector that names a field: the shared classes, or a native text input or text area. */
const FIELD = /\.text-field|\.dropdown-button|(^|[\s>+~(,])(input|textarea)\b/;
/** Fields with a frame of their own, each with its reason. */
export const OWN_FRAME: Readonly<Record<string, string>> = {
  "composer.css": "the composer's box draws the frame round its text area and its buttons",
  "controls.css": "the segmented control's radios are hidden; their labels are the segments",
};

describe("one field style (AC4)", () => {
  const fields = readSheets()
    .filter((s) => s.file === "fields.css")
    .flatMap(declarations);
  const shared = (state: string) =>
    [".text-field", ".dropdown-button"].map(
      (base) => fields.find((d) => d.selector.split(", ").some((s) => s.startsWith(base + state)))?.selector,
    );

  it.each([
    ["rest", ""],
    ["hover", ":hover"],
    ["focus", ":focus-visible"],
    ["disabled", ":disabled"],
    ["error", '[aria-invalid="true"]'],
  ])("a text field and a dropdown share one %s rule in fields.css", (_, state) => {
    const [field, dropdown] = shared(state);
    expect(field).toBeTruthy();
    expect(field).toBe(dropdown);
  });

  it("a text area is a text field: it takes the same rules", () => {
    expect(fields.some((d) => d.selector === "textarea.text-field" && d.prop === "height")).toBe(true);
  });

  it("no other stylesheet frames a field its own way", () => {
    const own = readSheets()
      .filter((s) => s.file !== "fields.css" && !(s.file in OWN_FRAME))
      .flatMap(declarations)
      .filter((d) => FIELD.test(d.selector) && FRAME.test(d.prop));
    expect(own.map((d) => `${d.file}:${d.line} ${d.selector} { ${d.prop} }`)).toEqual([]);
  });

  it("every text input and text area in the app is a text field, but the composer's", () => {
    const problems = tsx.flatMap(({ file, text }) =>
      [...tags(text, "input"), ...tags(text, "textarea")].flatMap((tag) => {
        if (/type=\{?["`]?(checkbox|radio)|type=\{q\.multiSelect/.test(tag)) return [];
        if (/className=\{?[`"][^`"]*\btext-field\b/.test(tag)) return [];
        // InlineText spreads one field's props, whose class is built with text-field.
        if (/\{\.\.\.field\}/.test(tag) && /className: `text-field /.test(text)) return [];
        if (file === "components/chat/Composer.tsx" && tag.startsWith("<textarea")) return [];
        return [`${file}: ${tag.slice(0, 80).replace(/\s+/g, " ")}`];
      }),
    );
    expect(problems).toEqual([]);
  });
});
