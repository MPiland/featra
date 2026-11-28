/**
 * Where each part of an annotation came from (STORY-76, ADR 0049), decided by its source and never by its content: no
 * model is asked and no text is judged. Featra measures the element's selector, tag, role and box, the viewport, the
 * page's address and source hint, and its computed styles from one fixed list; those always reach the agent, each kept
 * only in the shape a measurement has. The page writes its text, markup and console messages; those reach the agent only
 * when the page is the user's own dev server, on this computer, judged from the address the pane navigated to.
 */

/**
 * The computed styles an annotation keeps, and the only ones: the page script that measures them and every reader
 * (`readElement`) use this list. None of them holds a string or an image by nature; `measuredStyle` drops any value
 * that does anyway.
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

const MEASURED = new Set<string>(MEASURED_CSS);
/** The CSS functions a number, length or colour is written with. */
const FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "calc"]);
const MEASURE_FORM = /^[\w\s#%.,()+\-/]*$/;

/**
 * A computed style as kept: its value when the property is on the list and the value is only numbers, lengths, colours
 * and keywords; null for any other property, and for any value with a quoted string, a `url()` or another function.
 */
export function measuredStyle(property: string, value: string, max = 200): string | null {
  if (!MEASURED.has(property) || value.length > max || !MEASURE_FORM.test(value)) return null;
  for (const call of value.matchAll(/([\w-]+)\s*\(/g)) {
    if (!FUNCTIONS.has((call[1] ?? "").toLowerCase())) return null;
  }
  return value;
}

/** A page's address without its query, fragment or user: its origin and path. Empty for an address that isn't a URL. */
export function addressOf(url: string): string {
  try {
    const u = new URL(url);
    u.search = "";
    u.hash = "";
    u.username = "";
    u.password = "";
    return u.href;
  } catch {
    return "";
  }
}

/**
 * Whether a page is the user's own dev server: http or https on a loopback host (localhost, a name under .localhost,
 * 127.x.x.x or [::1]), with no user in the address. The previews Featra starts are always there (`isDevServerUrl`). Any
 * other host is external, look-alikes too (localhost.example.com, 127.0.0.1.nip.io): the host is read as the URL
 * parser reads it, whole.
 */
export function isOwnDevPage(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
}
