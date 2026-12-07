/**
 * A field typed into the moment it appears keeps the edit (field-save-refused.test.tsx failed on CI with
 * "http://localhost:5173nope" for "nope"). The real AutoSaveText, rendered by React as the app renders it, outside
 * `act`, so its effects run when React schedules them; only the host is a stand-in. React commits the field in one task
 * and runs its effects in a later one, so an edit can land in between: the mount's effect then ran with the text from
 * before the edit and put the stored value back over it.
 */
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AutoSaveText } from "../../src/components/controls/AutoSaveText.tsx";

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let was: boolean | undefined;
beforeEach(() => {
  was = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
});
afterEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = was;
  document.body.replaceChildren();
});

/** Types `text` into `input` as the browser does: its value changes, then it fires `input`. */
function typeInto(input: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Resolves once React has finished the work it scheduled (its tasks run on setImmediate or a timer in Node). */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

it("keeps an edit made after the field appears and before its effects run", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const appeared = new Promise<HTMLInputElement>((resolve) => {
    // Runs as a microtask right after React's commit, before the task that runs the commit's effects.
    const watch = new MutationObserver(() => {
      const input = container.querySelector("input");
      if (!input) return;
      watch.disconnect();
      typeInto(input, "");
      resolve(input);
    });
    watch.observe(container, { childList: true, subtree: true });
  });
  root.render(
    <AutoSaveText
      id="field"
      value="http://localhost:5173"
      aria={{ labelledBy: "label", describedBy: undefined }}
      onSave={async () => null}
    />,
  );
  const input = await appeared;
  await settled();
  expect(input.value).toBe("");
  typeInto(input, "nope");
  await settled();
  expect(input.value).toBe("nope");
  flushSync(() => root.unmount());
});
