import { expect, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { sizeTo } from "./size.ts";
import { atReviewSize } from "./ux-shot.ts";

/** Where `part` is in the window. It must be shown. */
export async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("This part of the window isn't shown.");
  return box;
}

/** All of `message` can be read: it wraps in its row's name cell instead of running past the edge (BUG-93). */
export async function fits(message: Locator, row: Locator) {
  const [shown, cell] = [await boxOf(message), await boxOf(row.getByRole("cell").first())];
  expect(shown.x + shown.width).toBeLessThanOrEqual(cell.x + cell.width);
}

/**
 * Why Start or Resume was refused can be read in the story's row, and `button` beside it has the size it had `before`:
 * at the review size, and in the smallest window, where the reason takes more than one line (BUG-96). It leaves the
 * window at the review size.
 */
export async function refusalFits(
  { app, page }: { app: ElectronApplication; page: Page },
  row: Locator,
  button: Locator,
  before: Awaited<ReturnType<typeof boxOf>>,
) {
  const refusal = row.getByRole("alert");
  const check = async () => {
    await fits(refusal, row);
    const now = await boxOf(button);
    expect(now.width).toBeCloseTo(before.width, 1);
    expect(now.height).toBeCloseTo(before.height, 1);
  };
  await check();
  await sizeTo(app, page, 720, 480);
  await check();
  expect((await boxOf(refusal)).height).toBeGreaterThan(before.height);
  await atReviewSize(app, page);
}
