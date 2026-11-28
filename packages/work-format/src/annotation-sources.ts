/**
 * Where each part of an annotation came from (STORY-76, ADR 0049), decided by its source and never by its content: no
 * model is asked and no text is judged. Featra measures the element's selector, tag, role and box, the viewport, the
 * page's address, and its computed styles from one fixed list; those always reach the agent, each kept only in the
 * shape a measurement has. The page writes its text, markup, console messages and source hint; those reach the agent
 * only when the page is the user's own dev server, on this computer, judged from the address the pane navigated to.
 */
import { isDevServerUrl } from "./proof-types.ts";

export { MEASURED_CSS, measuredStyle } from "./annotation-css.ts";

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
 * Whether a page is the user's own dev server: a preview Featra starts (`isDevServerUrl`), or http or https on a
 * loopback host (localhost, a name under .localhost, 127.x.x.x or [::1]), with no user in the address. Any other host
 * is external, look-alikes too (localhost.example.com, 127.0.0.1.nip.io): the host is read as the URL parser reads it,
 * whole.
 */
export function isOwnDevPage(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return false;
  if (isDevServerUrl(`${u.protocol}//${u.host}`)) return true;
  const host = u.hostname.toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
}

const TOKEN = "[\\w-]{1,80}";
/** A selector step made only of tokens: a tag, its :nth-of-type, an id, or a test id. */
const SAFE_STEP = new RegExp(
  `^(#${TOKEN}|[a-z][a-z0-9-]{0,39}(:nth-of-type\\(\\d{1,4}\\)|\\[data-testid="${TOKEN}"\\])?)$`,
);

/**
 * A selector as an external page's annotation keeps it: only its steps made of tokens. A step holding anything a page
 * could write as free text (a test id of words, say) is dropped, so the selector may no longer find the element.
 */
export const measuredSelector = (selector: string): string =>
  selector
    .split(" > ")
    .filter((step) => SAFE_STEP.test(step))
    .join(" > ");
