/**
 * SemVer 2.0 versions, as Featra's releases are numbered (ADR 0040): parsed and ordered. Shared by the release tooling
 * (tooling/release/version.ts) and the app's updates (updates.ts), so both read a version the same way.
 */

/** major.minor.patch, with an optional pre-release part (`0.1.0-rc.1`). Build metadata isn't used. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;

export interface Version {
  major: number;
  minor: number;
  patch: number;
  /** The pre-release identifiers, `["rc", "1"]` for `-rc.1`; empty for a normal version. */
  pre: string[];
}

/** A SemVer version, or null when the text isn't one. */
export function parseVersion(text: string): Version | null {
  const m = SEMVER.exec(text);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4]?.split(".") ?? [] };
}

/** The version a release tag names: `v0.1.0` is 0.1.0. Null when the tag isn't `v` and a version. */
export const tagVersion = (tag: string): string | null =>
  tag.startsWith("v") && parseVersion(tag.slice(1)) ? tag.slice(1) : null;

const compareIds = (a: string, b: string): number => {
  const an = /^\d+$/.test(a);
  const bn = /^\d+$/.test(b);
  if (an && bn) return Number(a) - Number(b);
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** SemVer precedence: negative when `a` comes before `b`. A pre-release comes before its normal version. */
export function compareVersions(a: Version, b: Version): number {
  const core = a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  if (core !== 0) return core;
  if (a.pre.length === 0 || b.pre.length === 0) return b.pre.length - a.pre.length;
  for (const [i, id] of a.pre.entries()) {
    const other = b.pre[i];
    if (other === undefined) break;
    const c = compareIds(id, other);
    if (c !== 0) return c;
  }
  return a.pre.length - b.pre.length;
}
