/** How many answers are remembered: the oldest goes first. */
const REMEMBERED = 500;

/** Asks for the answer to a key once, unless that fails. */
export function remembering<T>() {
  const known = new Map<string, { answer: T }>();
  return async (key: string, ask: () => Promise<T>): Promise<T> => {
    const was = known.get(key);
    if (was) return was.answer;
    const answer = await ask();
    const [oldest] = known.keys();
    if (known.size >= REMEMBERED && oldest !== undefined) known.delete(oldest);
    known.set(key, { answer });
    return answer;
  };
}
