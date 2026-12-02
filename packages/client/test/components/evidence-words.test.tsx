/**
 * STORY-81 AC4: each evidence word explains itself. The ladder's steps and the Held, Merged and Reported marks carry
 * their one definition, from work-format's EVIDENCE_WORDS, in the shared tooltip (`data-tip`).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EVIDENCE_WORDS, evidenceLadder, evidenceMeaning, LADDER_LABELS } from "@featra/work-format/evidence-ladder";
import { MERGE_COPY } from "@featra/work-format/merge-copy";
import { LadderStepper } from "../../src/components/work/EvidenceLadder.tsx";
import { EvidenceWord } from "../../src/components/work/EvidenceWord.tsx";

afterEach(cleanup);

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

  it("defines every ladder label and only the evidence words", () => {
    for (const label of Object.values(LADDER_LABELS))
      expect(evidenceMeaning(label)).toBe(EVIDENCE_WORDS[label as keyof typeof EVIDENCE_WORDS]);
    expect(evidenceMeaning(MERGE_COPY.held)).toBe(EVIDENCE_WORDS.Held);
    expect(evidenceMeaning("constructor")).toBeNull();
    expect(evidenceMeaning("Done")).toBeNull();
  });
});
