/**
 * The computed styles an annotation keeps (STORY-76, ADR 0049), each only as the tokens a browser computes: numbers with
 * their units, hex colours, colour and calc functions of numbers, and the keywords listed for its property. A page can
 * set a style to anything it likes, so a value with any other word in it is dropped whole, never cleaned.
 */

/**
 * The computed styles an annotation keeps, and the only ones: the page script that measures them and every reader
 * (`readElement`) use this list.
 */
export const MEASURED_CSS = [
  "display",
  "position",
  "width",
  "height",
  "margin",
  "padding",
  "color",
  "background-color",
  "font-size",
  "font-weight",
  "line-height",
  "border",
  "border-radius",
  "box-shadow",
  "opacity",
  "gap",
  "flex-direction",
  "justify-content",
  "align-items",
  "z-index",
  "overflow",
] as const;

type Measured = (typeof MEASURED_CSS)[number];

const words = (s: string) => s.split(" ");
const COLOURS = words(
  "transparent currentcolor black white gray grey silver red maroon orange yellow olive lime green teal aqua cyan blue navy purple fuchsia magenta",
);
const LINE = words("none hidden dotted dashed solid double groove ridge inset outset thin medium thick");
const ALIGN = words("normal stretch center start end flex-start flex-end self-start self-end left right safe unsafe");
const SIZE = words("auto min-content max-content fit-content");

/** The keywords each property's computed value may hold, besides numbers and colours. */
const KEYWORDS: Record<Measured, readonly string[]> = {
  display: words(
    "none block inline inline-block flex inline-flex grid inline-grid flow flow-root table inline-table table-row table-cell table-caption table-column table-row-group table-column-group table-header-group table-footer-group list-item contents ruby",
  ),
  position: words("static relative absolute fixed sticky"),
  width: SIZE,
  height: SIZE,
  margin: ["auto"],
  padding: [],
  color: COLOURS,
  "background-color": COLOURS,
  "font-size": words("xx-small x-small small medium large x-large xx-large smaller larger"),
  "font-weight": words("normal bold bolder lighter"),
  "line-height": ["normal"],
  border: [...LINE, ...COLOURS],
  "border-radius": [],
  "box-shadow": ["none", "inset", ...COLOURS],
  opacity: [],
  gap: ["normal"],
  "flex-direction": words("row row-reverse column column-reverse"),
  "justify-content": [...ALIGN, ...words("space-between space-around space-evenly")],
  "align-items": [...ALIGN, ...words("baseline first last")],
  "z-index": ["auto"],
  overflow: words("visible hidden clip scroll auto"),
};
const GLOBAL = words("inherit initial unset revert");

const UNITS =
  "px|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|cm|mm|q|in|pt|pc|deg|grad|rad|turn|s|ms|fr|x|dppx|cqw|cqh|%";
const NUMBER = new RegExp(`^[+-]?(\\d+(\\.\\d+)?|\\.\\d+)(e[+-]?\\d+)?(${UNITS})?$`);
const HEX = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/;
/** The functions a number, length or colour is computed with; a bare bracket is calc()'s grouping. */
const FUNCTIONS = new Set(["", "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "calc"]);
/** What a function may hold besides numbers: calc()'s operators, a colour's alpha slash, `none`, color()'s spaces. */
const IN_FUNCTION = new Set(
  words("+ - * / none srgb srgb-linear display-p3 a98-rgb prophoto-rgb rec2020 xyz xyz-d50 xyz-d65"),
);
/** A function holding no other function: its name and what it holds. */
const INNERMOST = /([a-z-]*)\(([^()]*)\)/;
/** What stands for a function once its arguments are checked. */
const CHECKED = "0";

const tokens = (s: string) => s.split(/[\s,]+/).filter(Boolean);

/** The value with each function in it checked and replaced by a number; null when one holds anything else. */
function withoutFunctions(value: string): string | null {
  let rest = value;
  for (let m = INNERMOST.exec(rest); m; m = INNERMOST.exec(rest)) {
    const [whole, name = "", args = ""] = m;
    if (!FUNCTIONS.has(name) || !tokens(args).every((t) => NUMBER.test(t) || IN_FUNCTION.has(t))) return null;
    rest = `${rest.slice(0, m.index)} ${CHECKED} ${rest.slice(m.index + whole.length)}`;
  }
  return /[()]/.test(rest) ? null : rest;
}

const isMeasured = (property: string): property is Measured => (MEASURED_CSS as readonly string[]).includes(property);

/**
 * A computed style as kept: its value when the property is on the list and every token in it is a number, a hex
 * colour, a colour or calc function of numbers, or one of the property's keywords; null otherwise.
 */
export function measuredStyle(property: string, value: string, max = 200): string | null {
  if (!isMeasured(property) || value.length > max) return null;
  const keywords = KEYWORDS[property];
  const rest = withoutFunctions(value.toLowerCase());
  if (rest === null) return null;
  const kept = tokens(rest).every(
    (t) => t === "/" || NUMBER.test(t) || HEX.test(t) || keywords.includes(t) || GLOBAL.includes(t),
  );
  return kept ? value : null;
}
