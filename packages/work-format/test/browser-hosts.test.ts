import { describe, expect, it } from "vitest";
import { agentMayOpen, hostAnswer, hostQuestion, MAX_HOSTS, readHosts, webHost, webUrl } from "../src/browser-hosts.ts";

describe("webHost", () => {
  it("is the host the URL parser reads, lower case, with a port only when it isn't the scheme's default", () => {
    expect(webHost("https://Example.COM/a?b#c")).toBe("example.com");
    expect(webHost("http://example.com:80/")).toBe("example.com");
    expect(webHost("https://example.com:443/")).toBe("example.com");
    expect(webHost("http://example.com:8080/")).toBe("example.com:8080");
    expect(webHost("http://[::1]:3000/")).toBe("[::1]:3000");
    expect(webHost("http://[0:0:0:0:0:0:0:1]/")).toBe("[::1]");
  });

  it("is null for an address an agent may never open: another scheme, a user or password, or no address", () => {
    expect(webHost("file:///etc/passwd")).toBeNull();
    expect(webHost("javascript:alert(1)")).toBeNull();
    expect(webHost("data:text/html,hi")).toBeNull();
    expect(webHost("http://localhost@example.com/")).toBeNull();
    expect(webHost("http://user:pass@localhost:3000/")).toBeNull();
    expect(webHost("not a url")).toBeNull();
  });
});

describe("webUrl", () => {
  it("is the web address whole, as the parser writes it; null where webHost is", () => {
    expect(webUrl("HTTP://Example.com:80/a b")).toBe("http://example.com/a%20b");
    for (const url of ["file:///etc/passwd", "http://localhost@example.com/", "not a url", 4])
      expect(webUrl(url)).toBeNull();
  });
});

describe("agentMayOpen", () => {
  // Review of PR #99: the project's own dev servers, not any port on this computer.
  const own = ["localhost:5173", "localhost", "localhost:3000", "127.0.0.1:8080", "[::1]:4000"];

  it("opens the project's own dev servers, on any loopback form for their port, without asking", () => {
    for (const url of [
      "http://localhost:5173/",
      "https://localhost/",
      "http://app.localhost:3000/x",
      "http://127.0.0.1:8080/",
      "http://127.4.5.6/",
      "http://[::1]:4000/",
    ]) {
      expect(agentMayOpen(url, [], own), url).toBe(true);
    }
  });

  it("asks about any other port on this computer: another project's server, Jupyter, a printer's page", () => {
    for (const url of ["http://localhost:8888/", "http://127.0.0.1:631/", "http://[::1]:5174/"])
      expect(agentMayOpen(url, [], own), url).toBe(false);
    expect(agentMayOpen("http://localhost:5173/", [])).toBe(false);
    expect(agentMayOpen("http://localhost:8888/", ["localhost:8888"], own)).toBe(true);
  });

  it("treats look-alikes as other hosts", () => {
    for (const url of [
      "http://localhost.example.com/",
      "http://127.0.0.1.nip.io/",
      "http://localhost@example.com/",
      "http://example.com/?next=http://localhost/",
      "http://example.com/#localhost",
      "http://0x7f000001.example/",
    ]) {
      expect(agentMayOpen(url, [], own), url).toBe(false);
    }
  });

  it("opens a host the user allowed, with that port only", () => {
    const allowed = ["example.com", "docs.test:8080", "[::2]:9000"];
    expect(agentMayOpen("https://example.com/a", allowed)).toBe(true);
    expect(agentMayOpen("http://example.com:80/", allowed)).toBe(true);
    expect(agentMayOpen("http://example.com:81/", allowed)).toBe(false);
    expect(agentMayOpen("https://sub.example.com/", allowed)).toBe(false);
    expect(agentMayOpen("http://docs.test:8080/", allowed)).toBe(true);
    expect(agentMayOpen("http://docs.test/", allowed)).toBe(false);
    expect(agentMayOpen("http://[::2]:9000/", allowed)).toBe(true);
    expect(agentMayOpen("http://[::2]/", allowed)).toBe(false);
    expect(agentMayOpen("http://me@example.com/", allowed)).toBe(false);
  });

  // Re-review of PR #99: a default port is the scheme's, so localhost:80 isn't 127.0.0.1:443.
  it("compares the ports a loopback page is really on, a scheme's default included", () => {
    for (const url of ["https://127.0.0.1/", "https://127.0.0.1:443/", "https://[::1]/"])
      expect(agentMayOpen(url, [], ["localhost:80"]), url).toBe(false);
    expect(agentMayOpen("http://127.0.0.1/", [], ["localhost:80"])).toBe(true);
    expect(agentMayOpen("http://127.0.0.1:443/", [], ["localhost:443"])).toBe(true);
  });
});

describe("readHosts", () => {
  it("keeps each host once, as webHost gives it, and drops anything else", () => {
    expect(
      readHosts(["example.com", "example.com", "Example.com", "a.test:8080", "a b", "x/y", "u@h", 3, "[::1]:3000"]),
    ).toEqual(["example.com", "a.test:8080", "[::1]:3000"]);
    expect(readHosts("example.com")).toEqual([]);
    expect(readHosts(["a.test", "b.test", "c.test"], 2)).toEqual(["a.test", "b.test"]);
  });
});

describe("the allow-host question", () => {
  it("asks about the host with three answers", () => {
    const q = hostQuestion("example.com");
    expect(q.question).toBe("Let the agent open example.com?");
    expect(q.options.map((o) => o.label)).toEqual(["Allow once", "Always allow", "Don't allow"]);
    expect(q.multiSelect).toBe(false);
  });

  // Re-review of PR #99: the user's own words aren't an answer to it.
  it("takes only its own answers: the card offers no Other field", () => {
    expect(hostQuestion("example.com").optionsOnly).toBe(true);
    expect(hostQuestion("example.com", true).optionsOnly).toBe(true);
  });

  it("doesn't offer Always allow when the project already keeps the most hosts, and says why", () => {
    const q = hostQuestion("example.com", true);
    expect(q.question).toBe(
      `Let the agent open example.com? This project allows ${MAX_HOSTS} hosts, the most it keeps.`,
    );
    expect(q.options.map((o) => o.label)).toEqual(["Allow once", "Don't allow"]);
  });

  it("reads the answer, and no for anything else", () => {
    expect(hostAnswer(["Allow once"])).toBe("once");
    expect(hostAnswer(["Always allow"])).toBe("always");
    expect(hostAnswer(["Don't allow"])).toBe("no");
    expect(hostAnswer(undefined)).toBe("no");
    expect(hostAnswer([])).toBe("no");
    expect(hostAnswer(["Allow once", "Always allow"])).toBe("no");
    expect(hostAnswer(["Yes"])).toBe("no");
  });
});
