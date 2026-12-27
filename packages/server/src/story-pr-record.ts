/** Recording a story's PR on its owner copy (STORY-11), by `system`, read fresh in the card lane. */
import { isMerged, serializeCard, setPr, toIso } from "@featra/work-format";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import type { EvidenceDeps } from "./check-evidence.ts";

/**
 * Records `url` as story `id`'s PR, unless someone set another `pr` there than `replaces` meanwhile: theirs stands.
 * Nothing is recorded on a story merged or abandoned meanwhile (BUG-97).
 */
export const recordPr = ({ scan, lane, now }: EvidenceDeps, dir: string, id: string, url: string, replaces?: string) =>
  lane.exclusive(async () => {
    const found = ownedIn(await scan(dir), id);
    if (!found?.root || found.owned.owner.kind !== "worktree") return;
    const { card } = found.owned;
    if (isMerged(card) || (card.pr && card.pr !== url && card.pr !== replaces)) return;
    const next = setPr(card, url, "system", toIso(now()));
    if (next !== card) await writeAtomic(fileIn(found.root, found.owned.path), serializeCard(next));
  });
