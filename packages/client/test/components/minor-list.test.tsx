/**
 * STORY-81 AC5: the critique's minor list. A Work title cut short shows whole on hover; a feature with nothing to count
 * says so in words, with no empty bar; the review's heading names the feature once, under a quiet Back with its arrow;
 * and an open menu marks where you are once. The real App over a fake host, and the shipped stylesheets.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const LONG = "Spawn five agents that each report back in plain words when their story is done";
const cards = () => ({
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "In Progress", title: LONG }),
    cardOf({ id: "FEAT-3", type: "feature", status: "approved", title: "Burn-up" }),
  ],
});

async function work() {
  const app = renderApp({ cards: cards() });
  await screen.findByRole("region", { name: "Work list" });
  return app;
}

const css = (f: string) => readFileSync(join(import.meta.dirname, "../../src/styles", f), "utf8");

describe("AC5: the minor list", () => {
  it("shows a Work title cut short whole on hover", async () => {
    const app = await work();
    await app.user.click(screen.getByRole("button", { name: "Delegation" }));
    expect(screen.getByRole("button", { name: LONG }).getAttribute("title")).toBe(LONG);
    expect(screen.getByText("Delegation").getAttribute("title")).toBe("Delegation");
    const row = screen.getByRole("row", { name: new RegExp(LONG) });
    expect(row.querySelector(".st-label")?.getAttribute("title")).toBe("In Progress");
  });

  it("says a feature has no stories yet in words, with no empty bar, never 0 of 0", async () => {
    await work();
    const row = screen.getByRole("row", { name: /Burn-up/ });
    expect(row.textContent).toContain("No stories yet");
    expect(row.textContent).not.toMatch(/0 of 0/);
    expect(row.querySelector(".pbar")).toBeNull();
    const counted = screen.getByRole("row", { name: /Delegation/ });
    expect(counted.textContent).toContain("0 of 1 story done");
    expect(counted.querySelector(".pbar")).not.toBeNull();
  });

  it("names the feature once in the review's heading, under a quiet Back with its arrow", async () => {
    const app = await work();
    await app.user.click(await screen.findByRole("button", { name: "Review FEAT-2" }));
    const review = await screen.findByRole("region", { name: "Review FEAT-2" });
    const heading = await within(review).findByRole("heading", { name: "FEAT-2 Delegation" });
    expect(heading.textContent).not.toMatch(/Review/);
    const back = within(review).getByRole("button", { name: "Back" });
    expect(back.getAttribute("data-variant")).toBe("ghost");
    expect(back.getAttribute("data-size")).toBe("sm");
    expect(back.querySelector("svg.i")).not.toBeNull();
  });

  it("marks a menu's item reached from the keyboard with the focus ring alone, never a ring on a fill", () => {
    const menus = css("menus.css").replaceAll(/\/\*[\s\S]*?\*\//g, "");
    const filled = /(^|\n)([^{}]*)\{\s*background: var\(--menu-hover\);\s*\}/.exec(menus)?.[2] ?? "";
    expect(filled.split(",").map((s) => s.trim())).toEqual([".mi:hover", ".mi:focus:not(:focus-visible)"]);
    expect(menus).not.toMatch(/\.mi:focus\s*[,{]/);
  });
});
