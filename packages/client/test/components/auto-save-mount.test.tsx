/**
 * A field typed into the moment it appears keeps the edit (BUG-60; field-save-refused.test.tsx failed on CI with
 * "http://localhost:5173nope" for "nope"). React commits the field and runs its effects later, so an edit can land in
 * between: the mount's effect then ran with the text from before the edit and put the stored value back over it.
 *
 * The real AutoSaveText. The edit is made by a sibling's layout effect, which React always runs in the commit, before
 * any passive effect (`useEffect`), so the edit lands in that gap on every run, not by a race with React's scheduler.
 */
import { fireEvent, render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { expect, it } from "vitest";
import { AutoSaveText } from "../../src/components/controls/AutoSaveText.tsx";

/** Types `text` into the field as the browser does, from inside the commit that shows it. */
function EditOnAppear({ text }: { text: string }) {
  useLayoutEffect(() => {
    const input = document.getElementById("field") as HTMLInputElement;
    fireEvent.input(input, { target: { value: text } });
  }, [text]);
  return null;
}

it("keeps an edit made after the field appears and before its effects run", () => {
  const view = render(
    <>
      <AutoSaveText
        id="field"
        value="http://localhost:5173"
        aria={{ labelledBy: "label", describedBy: undefined }}
        onSave={async () => null}
      />
      <EditOnAppear text="" />
    </>,
  );
  try {
    const input = document.getElementById("field") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.input(input, { target: { value: "nope" } });
    expect(input.value).toBe("nope");
  } finally {
    view.unmount();
  }
});
