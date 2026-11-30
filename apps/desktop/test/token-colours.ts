import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Rgba } from "../e2e/contrast.ts";

/** The client's shipped stylesheets, read as the app loads them. */
export const STYLES = join(import.meta.dirname, "../../../packages/client/src/styles");
const tokens = readFileSync(join(STYLES, "tokens.css"), "utf8");

/** The six-digit colour tokens of the first block that starts at `selector`. */
function block(selector: string): Record<string, Rgba> {
  const start = tokens.indexOf(`${selector} {`);
  const body = tokens.slice(start, tokens.indexOf("}", start));
  const found = [...body.matchAll(/--([a-z0-9-]+):\s*#([0-9a-f]{6});/gi)];
  return Object.fromEntries(
    found.map(([, name = "", hex = ""]) => [
      name,
      [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(1) as Rgba,
    ]),
  );
}

/** The light and dark palettes of tokens.css. */
export const THEMES = { light: block(":root"), dark: block(':root[data-theme="dark"]') };
