/**
 * Whether two texts of a card file are the same card, written differently (BUG-99): a formatter that a commit hook runs
 * may rewrite a card, and another program may change one, and only the second is a change.
 */
import { parseCard, serializeCard } from "@featra/work-format";

/** The card in `text` as Featra writes it, or null when it can't be read as one. */
function written(text: string): string | null {
  try {
    return serializeCard(parseCard(text));
  } catch {
    return null;
  }
}

/** `text` without what only formats it: how its lines end, and spaces or blank lines at an end. */
const plain = (text: string) => text.replace(/[ \t]*\r?\n/g, "\n").trimEnd();

/** Whether `a` and `b` read as the same card; where either isn't a card, whether only line ends and trailing spaces differ. */
export function sameCard(a: string, b: string): boolean {
  const [x, y] = [written(a), written(b)];
  return x !== null && y !== null ? x === y : plain(a) === plain(b);
}
