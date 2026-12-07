import { describe, expect, it } from "vitest";
import {
  feedReleases,
  isReleasePage,
  maturityOf,
  offered,
  pickUpdate,
  RELEASES_SITE,
  releasePage,
} from "../src/updates.ts";
import { parseVersion } from "../src/versions.ts";

const v = (text: string) => parseVersion(text)!;
const releases = (...versions: string[]) => versions.map((version) => ({ tag: `v${version}`, version }));

describe("the maturity rule: which releases an install is offered (STORY-89)", () => {
  it("reads a version's maturity from its pre-release name: alpha, beta, rc, or stable without one", () => {
    expect(maturityOf(v("0.2.0-alpha.1"))).toBe("alpha");
    expect(maturityOf(v("0.2.0-beta"))).toBe("beta");
    expect(maturityOf(v("1.0.0-rc.2"))).toBe("rc");
    expect(maturityOf(v("0.2.0"))).toBe("stable");
    expect(maturityOf(v("1.0.0-nightly.3"))).toBeNull();
    expect(maturityOf(v("1.0.0-stable"))).toBeNull();
  });

  it("offers an alpha install a newer alpha, beta, rc or stable release", () => {
    const alpha = v("0.2.0-alpha.1");
    for (const newer of ["0.2.0-alpha.2", "0.2.0-beta.1", "0.2.0-rc.1", "0.2.0", "0.3.0-alpha.1"])
      expect(offered(alpha, v(newer)), newer).toBe(true);
  });

  it("offers a stable install only a newer stable release", () => {
    const stable = v("0.2.0");
    expect(offered(stable, v("0.2.1"))).toBe(true);
    expect(offered(stable, v("1.0.0"))).toBe(true);
    for (const pre of ["0.3.0-alpha.1", "0.3.0-beta.1", "0.3.0-rc.1"]) expect(offered(stable, v(pre)), pre).toBe(false);
  });

  it("ranks rc between beta and stable", () => {
    expect(offered(v("0.2.0-beta.1"), v("0.2.0-rc.1"))).toBe(true);
    expect(offered(v("0.2.0-rc.1"), v("0.3.0-beta.1"))).toBe(false);
    expect(offered(v("0.2.0-rc.1"), v("0.3.0-alpha.1"))).toBe(false);
    expect(offered(v("0.2.0-rc.1"), v("0.2.0-rc.2"))).toBe(true);
    expect(offered(v("0.2.0-rc.1"), v("0.2.0"))).toBe(true);
    expect(offered(v("0.2.0-beta.2"), v("0.3.0-alpha.1"))).toBe(false);
  });

  it("never offers an older or the same version, nor a pre-release name Featra doesn't use", () => {
    expect(offered(v("0.2.0-alpha.2"), v("0.2.0-alpha.1"))).toBe(false);
    expect(offered(v("0.2.0"), v("0.2.0"))).toBe(false);
    expect(offered(v("0.3.0"), v("0.2.9"))).toBe(false);
    expect(offered(v("0.2.0-alpha.1"), v("0.3.0-nightly.1"))).toBe(false);
  });

  it("picks the newest release an install is offered, whatever order the feed lists them in", () => {
    const feed = releases("0.3.0-alpha.1", "0.2.1", "0.2.0", "0.2.2-beta.1", "0.1.0");
    expect(pickUpdate("0.2.0", feed)).toEqual({ tag: "v0.2.1", version: "0.2.1" });
    expect(pickUpdate("0.2.0-alpha.1", feed)).toEqual({ tag: "v0.3.0-alpha.1", version: "0.3.0-alpha.1" });
    expect(pickUpdate("0.2.1", feed)).toBeNull();
    expect(pickUpdate("0.2.0", [])).toBeNull();
    expect(pickUpdate("dev", feed)).toBeNull();
  });
});

/** A releases.atom entry, as GitHub writes one. */
const entry = (tag: string) =>
  `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>` +
  `<link rel="alternate" type="text/html" href="https://github.com/o/r/releases/tag/${tag}"/>` +
  `<title>Featra ${tag}</title></entry>`;

describe("the releases GitHub's releases.atom feed lists (STORY-89)", () => {
  it("lists each entry's tag and version, in the feed's order", () => {
    const atom = `<?xml version="1.0"?><feed><title>Release notes</title>${entry("v0.2.0")}${entry("v0.2.0-rc.1")}</feed>`;
    expect(feedReleases(atom)).toEqual([
      { tag: "v0.2.0", version: "0.2.0" },
      { tag: "v0.2.0-rc.1", version: "0.2.0-rc.1" },
    ]);
  });

  it("skips tags that aren't v and a version, entries without a release link, and repeats", () => {
    const atom = `<feed>${entry("nightly")}${entry("v0.2")}<entry><title>x</title></entry>${entry("v0.1.0")}${entry("v0.1.0")}</feed>`;
    expect(feedReleases(atom)).toEqual([{ tag: "v0.1.0", version: "0.1.0" }]);
    expect(feedReleases("")).toEqual([]);
    expect(feedReleases("<html>rate limited</html>")).toEqual([]);
  });

  it("skips an entry whose link has a malformed escape, keeping the rest (review of PR #121)", () => {
    const atom = `<feed>${entry("v0.2.0%E0%A4%A")}${entry("v0.1.0")}</feed>`;
    expect(feedReleases(atom)).toEqual([{ tag: "v0.1.0", version: "0.1.0" }]);
  });
});

describe("a release's page on the public repo (STORY-92)", () => {
  it("is the release's tag page on the public repo", () => {
    expect(RELEASES_SITE).toBe("https://github.com/MPiland/featra");
    expect(releasePage("v0.2.1")).toBe("https://github.com/MPiland/featra/releases/tag/v0.2.1");
    expect(releasePage("v0.3.0-rc.1")).toBe("https://github.com/MPiland/featra/releases/tag/v0.3.0-rc.1");
  });

  it("is only ever one of the public repo's release pages", () => {
    expect(isReleasePage(releasePage("v0.2.1"))).toBe(true);
    for (const bad of [
      "https://github.com/MPiland/featra/releases/tag/",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1/../../../evil",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1?x=1",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1#x",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1\n",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1\\..",
      "https://github.com/MPiland/featra/releases/tag/%2e%2e",
      "https://github.com/MPiland/featra/releases/tag/%2F",
      "https://github.com/MPiland/featra/releases/tag/v0.2.1%2F..%2F",
      "https://github.com/MPiland/featra/releases/tag/latest",
      "https://github.com/other/featra/releases/tag/v0.2.1",
      "https://github.com.evil.example/MPiland/featra/releases/tag/v0.2.1",
      "http://github.com/MPiland/featra/releases/tag/v0.2.1",
      "https://github.com/MPiland/featra/pull/1",
      "javascript:alert(1)",
      "",
      null,
      42,
    ])
      expect(isReleasePage(bad), String(bad)).toBe(false);
  });
});
