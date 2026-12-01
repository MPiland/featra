import { within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** The value a Featra Dropdown's button shows (Dropdown.tsx sets it as data-value). */
export const dropdownValue = (button: HTMLElement) => button.getAttribute("data-value");

/** The open list of a Dropdown's button. */
export function listOf(button: HTMLElement): HTMLElement {
  const list = button.parentElement?.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error("the dropdown's list isn't open");
  return list;
}

/** The labels of a Dropdown's choices, read with its list open, then closed again with Escape. */
export async function optionsOf(user: UserEvent, button: HTMLElement): Promise<string[]> {
  await user.click(button);
  const labels = within(listOf(button))
    .getAllByRole("option")
    .map((o) => o.textContent ?? "");
  await user.keyboard("{Escape}");
  return labels;
}

/** Chooses from a Dropdown as a user does, by the choice's value or its label (as `selectOptions` takes either). */
export async function choose(user: UserEvent, button: HTMLElement, choice: string): Promise<void> {
  await user.click(button);
  const option = within(listOf(button))
    .getAllByRole("option")
    .find((o) => o.getAttribute("data-value") === choice || o.textContent === choice);
  if (!option) throw new Error(`no choice ${choice}`);
  await user.click(option);
}
