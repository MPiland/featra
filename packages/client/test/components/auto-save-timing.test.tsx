/**
 * STORY-80 AC4: a field that saves itself never loses an edit (PR #107 review, Medium 2 and 3, Low 6 and 7). The real
 * AutoSaveText; only the host is a stand-in, whose saves answer when the test says so.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { AUTOSAVE_COPY, AutoSaveText } from "../../src/components/controls/AutoSaveText.tsx";

afterEach(cleanup);

interface Host {
  sent: (string | null)[];
  /** Answers the oldest save still waiting: stored, or refused with why. */
  answer: (refused?: string) => Promise<void>;
  /** Changes the stored value from outside, as another window's save or git would. */
  outside: (value: string) => void;
}

/** A field whose saves wait for `answer`; a save that isn't refused stores what was sent, as the host does. */
function setUp(start = "pnpm test", opts: { useThis?: string } = {}) {
  const waiting: ((refused?: string) => void)[] = [];
  const host: Host = {
    sent: [],
    answer: async (refused) => {
      await act(async () => waiting.shift()?.(refused));
    },
    outside: () => {},
  };
  function Field() {
    const [stored, setStored] = useState(start);
    const [shown, setShown] = useState(true);
    host.outside = (value) => act(() => setStored(value));
    return (
      <>
        <span id="label">Command</span>
        {shown && (
          <AutoSaveText
            id="field"
            value={stored}
            aria={{ labelledBy: "label", describedBy: undefined }}
            onSave={(text) => {
              host.sent.push(text);
              return new Promise((resolve) => {
                waiting.push((refused) => {
                  if (!refused) setStored(text ?? "");
                  resolve(refused ?? null);
                });
              });
            }}
          >
            {(fill) =>
              opts.useThis && (
                <button type="button" onClick={() => fill(opts.useThis!)}>
                  Use this
                </button>
              )
            }
          </AutoSaveText>
        )}
        <button type="button" onClick={() => setShown(false)}>
          Leave
        </button>
      </>
    );
  }
  const user = userEvent.setup();
  render(<Field />);
  return { host, user, field: commandField };
}

const commandField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Command" });
const note = () => screen.getByRole("status").textContent;

describe("AC4: an edit made while a save is on its way", () => {
  it("is kept when that save answers, and saved after it once the field is left again", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run{Enter}");
    await user.type(field(), " --bail");
    await user.tab();
    expect(host.sent).toEqual(["pnpm test --run"]);
    await host.answer();
    expect(field().value).toBe("pnpm test --run --bail");
    await waitFor(() => expect(host.sent).toEqual(["pnpm test --run", "pnpm test --run --bail"]));
    await host.answer();
    expect(field().value).toBe("pnpm test --run --bail");
    await waitFor(() => expect(note()).toBe(AUTOSAVE_COPY.saved));
  });

  it("Use this while a save is on its way is kept, and saved when the field is left", async () => {
    const { host, user, field } = setUp("pnpm test", { useThis: "npx vitest" });
    await user.type(field(), " --run{Enter}");
    await user.click(screen.getByRole("button", { name: "Use this" }));
    await host.answer();
    expect(field().value).toBe("npx vitest");
    await user.tab();
    await waitFor(() => expect(host.sent).toEqual(["pnpm test --run", "npx vitest"]));
  });
});

describe("AC4: an edit is saved when the field goes away before it is left", () => {
  it("saves the typed text when the field is unmounted", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run");
    // Gone without a blur: a view change by shortcut, or Back.
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(host.sent).toEqual(["pnpm test --run"]);
  });

  it("saves the typed text when the window reloads or closes, once", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run");
    act(() => {
      window.dispatchEvent(new Event("beforeunload"));
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(host.sent).toEqual(["pnpm test --run"]);
  });

  it("saves nothing on leaving when nothing changed, or the change was put back", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run{Escape}");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(host.sent).toEqual([]);
  });
});

describe("AC4: a value from outside", () => {
  it("clears a refusal that no longer applies, and its invalid mark", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run");
    await user.tab();
    await host.answer("checkCommand must be one line.");
    expect(screen.getByRole("alert").textContent).toBe("checkCommand must be one line.");
    host.outside("pnpm ci");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(field().getAttribute("aria-invalid")).toBe("false");
    expect(field().value).toBe("pnpm ci");
  });

  it("doesn't overwrite text typed after the last save was sent", async () => {
    const { host, user, field } = setUp();
    await user.type(field(), " --run{Enter}");
    await user.type(field(), "!");
    host.outside("pnpm ci");
    expect(field().value).toBe("pnpm test --run!");
    await host.answer();
    expect(field().value).toBe("pnpm test --run!");
  });
});

describe("AC4: Saved is announced in a status that is always there", () => {
  it("keeps one empty status beside the field, and fills it when a save answers", async () => {
    const { host, user, field } = setUp();
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    await user.type(field(), "!");
    await user.tab();
    await host.answer();
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe(AUTOSAVE_COPY.saved);
  });
});
