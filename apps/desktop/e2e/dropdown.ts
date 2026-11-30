/**
 * Featra's Dropdown (STORY-78) as a user works it: a button that opens a list box beside it. There is no native select
 * in the app, so a spec chooses as the user does, by clicking or by keys, and reads the choice the button shows.
 */
import type { Locator, Page } from "@playwright/test";

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A Dropdown's button by its name: a compact one is named "Device: Fit", a form's field its label and then its choice
 * ("Place it Project bugs").
 */
export const dropdown = (scope: Page | Locator, name: string) =>
  scope.getByRole("button", { name: new RegExp(`^${escaped(name)}(: | |$)`) });

/** A Dropdown's open list. */
export const listOf = (button: Locator) => button.locator("xpath=..").getByRole("listbox");

/** One choice in a Dropdown's open list, by its label or its value. */
export const optionIn = (button: Locator, choice: { label: string } | { value: string }) =>
  "label" in choice
    ? listOf(button).getByRole("option", { name: choice.label, exact: true })
    : listOf(button).locator(`[role="option"][data-value="${choice.value}"]`);

/** Opens the list and clicks a choice, as `selectOption` took a label or a value. */
export async function choose(button: Locator, choice: { label: string } | { value: string }): Promise<void> {
  await button.click();
  await optionIn(button, choice).click();
}

/** The choices a Dropdown offers, read with its list open, then closed again with Escape. */
export async function optionsOf(button: Locator): Promise<{ value: string; label: string }[]> {
  await button.click();
  const options = listOf(button).getByRole("option");
  const found = await options.evaluateAll((all) =>
    all.map((o) => ({ value: o.getAttribute("data-value") ?? "", label: o.textContent ?? "" })),
  );
  await button.page().keyboard.press("Escape");
  return found;
}
