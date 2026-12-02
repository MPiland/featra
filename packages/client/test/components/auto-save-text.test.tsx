/**
 * STORY-80 AC4: the one way a Settings text field saves. The real AutoSaveText; only the save itself (the host) is a
 * stand-in that records what was sent and answers as told.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { AUTOSAVE_COPY, AutoSaveText } from "../../src/components/controls/AutoSaveText.tsx";

afterEach(cleanup);

/** The field's one note, always there for a screen reader to watch: "" until a save answers (review, Low 7). */
const note = () => screen.getByRole("status").textContent;
const saidSaved = () => waitFor(() => expect(note()).toBe(AUTOSAVE_COPY.saved));

/** A field over a stored value; a save that isn't refused stores what was sent, as the host does. */
function Field({
  start,
  sent,
  refuse,
  invalid,
}: {
  start: string;
  sent: (string | null)[];
  refuse?: string;
  invalid?: (text: string) => string | null;
}) {
  const [stored, setStored] = useState(start);
  return (
    <>
      <span id="label">Command</span>
      <AutoSaveText
        id="field"
        value={stored}
        aria={{ labelledBy: "label", describedBy: undefined }}
        invalid={invalid}
        onSave={async (text) => {
          sent.push(text);
          if (refuse) return refuse;
          setStored(text ?? "");
          return null;
        }}
      />
      <button type="button">Elsewhere</button>
    </>
  );
}

function setUp(props: Partial<Parameters<typeof Field>[0]> = {}) {
  const sent: (string | null)[] = [];
  const user = userEvent.setup();
  render(<Field start="pnpm test" sent={sent} {...props} />);
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Command" });
  return { sent, user, field };
}

describe("AC4: a Settings text field saves itself", () => {
  it("saves when it is left, not per keystroke, and says Saved quietly", async () => {
    const { sent, user, field } = setUp();
    await user.type(field, " --run");
    expect(sent).toEqual([]);
    expect(note()).toBe("");
    await user.tab();
    expect(sent).toEqual(["pnpm test --run"]);
    await saidSaved();
    expect(field.value).toBe("pnpm test --run");
  });

  it("saves on Enter, once, even when the field is then left", async () => {
    const { sent, user, field } = setUp();
    await user.type(field, " --run{Enter}");
    await saidSaved();
    await user.tab();
    expect(sent).toEqual(["pnpm test --run"]);
  });

  it("sends nothing when the text didn't change, trimmed", async () => {
    const { sent, user, field } = setUp();
    await user.type(field, "  {Enter}");
    await user.tab();
    expect(sent).toEqual([]);
    expect(note()).toBe("");
  });

  it("an emptied field saves null, which clears the setting", async () => {
    const { sent, user, field } = setUp();
    await user.clear(field);
    await user.tab();
    expect(sent).toEqual([null]);
  });

  it("Escape puts the stored value back and saves nothing", async () => {
    const { sent, user, field } = setUp();
    await user.type(field, " --run{Escape}");
    expect(field.value).toBe("pnpm test");
    await user.tab();
    expect(sent).toEqual([]);
  });

  it("a refused save shows why beside the field and keeps the typed text", async () => {
    const { sent, user, field } = setUp({ refuse: "checkCommand must be one line." });
    await user.type(field, " --run");
    await user.tab();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("checkCommand must be one line.");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe(alert.id);
    expect(field.value).toBe("pnpm test --run");
    expect(note()).toBe("");
    expect(sent).toEqual(["pnpm test --run"]);
  });

  it("text that isn't valid is never sent, and says why", async () => {
    const { sent, user, field } = setUp({ invalid: (t) => (t.includes("\t") ? null : "Use a tab.") });
    await user.type(field, "x");
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toBe("Use a tab.");
    expect(sent).toEqual([]);
  });

  it("typing again clears the Saved note", async () => {
    const { user, field } = setUp();
    await user.type(field, "!{Enter}");
    await saidSaved();
    await user.type(field, "!");
    expect(note()).toBe("");
  });
});
