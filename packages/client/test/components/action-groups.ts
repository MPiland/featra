/**
 * STORY-78 AC2: a button belongs to the action group ([data-actions]) closest round it. Each group has at most one
 * primary button, and every primary button is in a group. Returns what breaks that, as readable lines.
 */
export function actionGroupProblems(root: ParentNode = document): string[] {
  const problems: string[] = [];
  const primaries = [...root.querySelectorAll<HTMLElement>('.button[data-variant="primary"]')];
  const byGroup = new Map<Element, HTMLElement[]>();
  for (const button of primaries) {
    const group = button.closest("[data-actions]");
    if (!group) problems.push(`a primary in no group: ${button.textContent || button.getAttribute("aria-label")}`);
    else byGroup.set(group, [...(byGroup.get(group) ?? []), button]);
  }
  for (const [group, buttons] of byGroup) {
    if (buttons.length > 1) {
      const names = buttons.map((b) => b.textContent || b.getAttribute("aria-label")).join(", ");
      problems.push(`${buttons.length} primaries in ${group.getAttribute("data-actions")}: ${names}`);
    }
  }
  return problems;
}

/** A button's variant. */
export const variantOf = (button: HTMLElement | null) => button?.getAttribute("data-variant");

/** A button's variant and size, for a quiet action in text: ["ghost", "sm"]. */
export const quiet = (button: HTMLElement | undefined) => [
  button?.getAttribute("data-variant"),
  button?.getAttribute("data-size"),
];
