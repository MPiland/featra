import { expect, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { sizeTo } from "./size.ts";
import { atReviewSize } from "./ux-shot.ts";

/** Where `part` is in the window. It must be shown. */
export async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("This part of the window isn't shown.");
  return box;
}

/**
 * A name for a project's folder that is one word, wider than a story's name cell at both sizes `refusalFits` checks, as
 * a real path can be. A message that names a file in it can't be read unless it breaks inside the word.
 * Digits, so no button's name can be part of it (BUG-71).
 */
export const LONG_FOLDER = "0123456789".repeat(6);

/** The cell of a story's Work row that holds its name, its actions and what they say. */
export const nameCell = (row: Locator) => row.getByRole("cell").first();

/**
 * All of `message` can be read: it wraps in the part of the window `around` it instead of running past the edge
 * (BUG-93). That goes for its box and for the text in it, which can spill out of a box that fits.
 */
export async function fits(message: Locator, around: Locator) {
  const [shown, outer] = [await boxOf(message), await boxOf(around)];
  expect(shown.x + shown.width).toBeLessThanOrEqual(outer.x + outer.width);
  const { text, room } = await message.evaluate((el) => ({ text: el.scrollWidth, room: el.clientWidth }));
  expect(text).toBeLessThanOrEqual(room);
}

/**
 * Why Start or Resume was refused can be read in the part of the window `around` it, a story's name cell or its
 * session's header, and `button` beside it has the size it had `before`: at the review size, and in the smallest
 * window, where the reason takes more than one line (BUG-96). It leaves the window at the review size.
 */
export async function refusalFits(
  { app, page }: { app: ElectronApplication; page: Page },
  around: Locator,
  button: Locator,
  before: Awaited<ReturnType<typeof boxOf>>,
) {
  const refusal = around.getByRole("alert");
  const check = async () => {
    await fits(refusal, around);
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
