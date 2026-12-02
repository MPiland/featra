/**
 * STORY-81 AC4: each evidence word explains itself. The ladder's steps and the Held, Merged and Reported marks carry
 * their one definition, from work-format's EVIDENCE_WORDS, in the shared tooltip (`data-tip`).
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mergedStory, type Card } from "@featra/work-format";
import { EVIDENCE_WORDS, evidenceLadder, evidenceMeaning, LADDER_LABELS } from "@featra/work-format/evidence-ladder";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import { PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { LadderStepper } from "../../src/components/work/EvidenceLadder.tsx";
import { EvidenceWord } from "../../src/components/work/EvidenceWord.tsx";

afterEach(cleanup);

const row = () => screen.getByRole("row", { name: /Spawn five/ });

describe("AC4: evidence words explain themselves in a tooltip", () => {
  it("gives each step of the ladder its definition", () => {
    const marks = { reported: true, verified: true, proven: false, accepted: false };
    render(<LadderStepper ladder={evidenceLadder(marks, ["passed", "none"])} />);
    for (const word of ["Reported", "Verified", "Proven", "Accepted"] as const) {
      const step = screen.getByText(word).closest("li") as HTMLElement;
      expect(step.getAttribute("data-tip")).toBe(EVIDENCE_WORDS[word]);
      expect(step.classList.contains("evidence-word")).toBe(true);
    }
  });

  it("gives Held and Merged their definitions, with the text read before them in the same mark", () => {
    render(
      <>
        <EvidenceWord word={MERGE_COPY.held} className="meta card-held" />
        <EvidenceWord word={MERGE_COPY.merged} before="· " className="meta" />
      </>,
    );
    const held = screen.getByText(MERGE_COPY.held);
    expect(held.getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Held);
    expect(held.className).toBe("evidence-word meta card-held");
    const merged = screen.getByText(`· ${MERGE_COPY.merged}`);
    expect(merged.getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Merged);
  });

  it("leaves any other word plain, with no tooltip", () => {
    render(<EvidenceWord word="Draft" className="meta" />);
    const word = screen.getByText("Draft");
    expect(word.getAttribute("data-tip")).toBeNull();
    expect(word.className).toBe("meta");
  });

  // Review L3: the marks above are wired where the user meets them, on the Work row and the card, through the real App.
  it("explains Held and Merged on the Work row, and Held and the ladder on the card, in the running app", async () => {
    const app = renderApp({
      cards: {
        [PROJECT.dir]: [
          cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
          cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "New", title: "Spawn five", acs: [0, 1] }),
        ],
      },
    });
    await screen.findByRole("region", { name: "Work list" });
    await app.user.click(screen.getByRole("button", { name: "Delegation" }));
    await app.user.click(await screen.findByRole("button", { name: "Start STORY-5" }));
    await app.user.click(await within(row()).findByRole("button", { name: MERGE_COPY.holdOf("STORY-5") }));
    const held = await within(row()).findByText(`· ${MERGE_COPY.held}`);
    expect(held.getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Held);

    await app.user.click(within(row()).getByRole("button", { name: "Spawn five" }));
    const pane = await screen.findByRole("complementary", { name: "STORY-5 card" });
    const mark = within(pane).getByText(MERGE_COPY.held, { selector: ".card-held" });
    expect(mark.getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Held);
    for (const word of Object.values(LADDER_LABELS)) {
      const step = within(pane).getByText(word, { selector: ".ladder-label" }).closest("li") as HTMLElement;
      expect(step.getAttribute("data-tip")).toBe(EVIDENCE_WORDS[word as keyof typeof EVIDENCE_WORDS]);
    }

    const story = app.cardsIn(PROJECT.dir).find((c) => c.id === "STORY-5") as Card;
    app.pushCard(PROJECT.dir, mergedStory(story, "feature/2-delegation", "system", "2026-11-12T10:00:00Z"));
    const merged = await within(row()).findByText(`· ${MERGE_COPY.merged}`);
    expect(merged.getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Merged);
  });

  it("defines every ladder label and only the evidence words", () => {
    for (const label of Object.values(LADDER_LABELS))
      expect(evidenceMeaning(label)).toBe(EVIDENCE_WORDS[label as keyof typeof EVIDENCE_WORDS]);
    expect(evidenceMeaning(MERGE_COPY.held)).toBe(EVIDENCE_WORDS.Held);
    expect(evidenceMeaning("constructor")).toBeNull();
    expect(evidenceMeaning("Done")).toBeNull();
  });
});
