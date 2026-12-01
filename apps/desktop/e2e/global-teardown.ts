import { harnessLeftoversAfter } from "./leftovers.ts";
import { screensMissingDark } from "./ux-shot.ts";

/**
 * Fails the run if a process the harness started outlived it (BUG-4): every Featra launch and PowerShell helper
 * must end with its test, timed-out ones included. A few seconds' grace covers a helper still noticing its worker
 * is gone. It also fails if a light screen for the design review was saved without its dark twin (STORY-80).
 */
export default async function globalTeardown() {
  const left = await harnessLeftoversAfter(10_000);
  if (left.length > 0) {
    throw new Error(`e2e: harness processes outlived the run (a teardown leak):\n  ${left.join("\n  ")}`);
  }
  const lone = await screensMissingDark();
  if (lone.length > 0) {
    throw new Error(`e2e: design-review screens saved without their dark twin:\n  ${lone.join("\n  ")}`);
  }
}
