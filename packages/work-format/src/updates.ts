/**
 * Which release an installed Featra updates to (STORY-89, ADR 0061). Releases come from the public repo's GitHub
 * Releases feed (`releases.atom`), so no token is needed, and their versions are SemVer (ADR 0040).
 *
 * The maturity rule: an install is offered only a newer release at its own maturity or higher. Maturity is the
 * version's pre-release name: alpha < beta < rc < stable (no pre-release part). So an alpha install is offered a newer
 * alpha, beta, rc or stable release, and a stable install only a newer stable one. A pre-release with any other name
 * is never offered, and an older or equal version never is.
 */
import { compareVersions, parseVersion, tagVersion, type Version } from "./versions.ts";

/** The maturities, least mature first. */
export const MATURITIES = ["alpha", "beta", "rc", "stable"] as const;
export type Maturity = (typeof MATURITIES)[number];

/** A version's maturity: its pre-release name, or stable without one; null for a pre-release name Featra doesn't use. */
export function maturityOf(version: Version): Maturity | null {
  const name = version.pre[0];
  if (name === undefined) return "stable";
  return MATURITIES.find((m) => m === name && m !== "stable") ?? null;
}

const rank = (m: Maturity) => MATURITIES.indexOf(m);

/** Whether an install at `current` is offered `candidate`: newer, and at the same maturity or higher. */
export function offered(current: Version, candidate: Version): boolean {
  const from = maturityOf(current);
  const to = maturityOf(candidate);
  if (to === null || compareVersions(candidate, current) <= 0) return false;
  // An install with a pre-release name Featra doesn't use (a hand-made build) counts as the least mature.
  return rank(to) >= (from === null ? 0 : rank(from));
}

/** A release the feed lists: its tag and version. */
export interface Release {
  tag: string;
  version: string;
}

/**
 * The newest release an install at `current` is offered, from the feed's releases; null when there is none or
 * `current` isn't a version.
 */
export function pickUpdate(current: string, releases: readonly Release[]): Release | null {
  const from = parseVersion(current);
  if (!from) return null;
  let best: { release: Release; version: Version } | null = null;
  for (const release of releases) {
    const version = parseVersion(release.version);
    if (!version || !offered(from, version)) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { release, version };
  }
  return best?.release ?? null;
}

/** The public repo installs update from (ADR 0061): its `releases.atom` feed, downloads and release pages. */
export const RELEASES_SITE = "https://github.com/MPiland/featra";

/** A release's page on the public repo, where macOS's update notice links (STORY-92). */
export const releasePage = (tag: string) => `${RELEASES_SITE}/releases/tag/${encodeURIComponent(tag)}`;

/**
 * Whether `url` is one of the public repo's release pages, exactly as written (no query, fragment or `..`), and so
 * the only link the notice opens.
 */
export function isReleasePage(url: unknown): url is string {
  const prefix = `${RELEASES_SITE}/releases/tag/`;
  if (typeof url !== "string" || !url.startsWith(prefix) || /[?#]/.test(url)) return false;
  const tag = url.slice(prefix.length);
  try {
    return tag !== "" && !tag.includes("/") && new URL(url).href === url;
  } catch {
    return false;
  }
}

/** A link's tag with its escapes undone; null when an escape is malformed. */
function decoded(href: string): string | null {
  try {
    return decodeURIComponent(href);
  } catch {
    return null;
  }
}

/**
 * The releases a GitHub `releases.atom` feed lists, newest first as the feed has them: each entry's link to
 * `/releases/tag/<tag>`, keeping tags that are `v` and a version. Drafts aren't in the feed.
 */
export function feedReleases(atom: string): Release[] {
  const releases: Release[] = [];
  for (const [entry] of atom.matchAll(/<entry>[\s\S]*?<\/entry>/g)) {
    const href = /<link\b[^>]*\bhref="[^"]*\/releases\/tag\/([^"/?#]+)"/.exec(entry)?.[1];
    if (!href) continue;
    const tag = decoded(href);
    if (tag === null) continue;
    const version = tagVersion(tag);
    if (version !== null && !releases.some((r) => r.tag === tag)) releases.push({ tag, version });
  }
  return releases;
}
