/** How many answers are remembered: the oldest goes first. */
const REMEMBERED = 500;

/** Asks for the answer to a key once, unless that fails; `know` gives it a better one. */
export function remembering<T>() {
  const known = new Map<string, { answer: T }>();
  function know(key: string, answer: T): T {
    const [oldest] = known.keys();
    if (known.size >= REMEMBERED && oldest !== undefined && !known.has(key)) known.delete(oldest);
    known.set(key, { answer });
    return answer;
  }
  const remembered = async (key: string, ask: () => Promise<T>): Promise<T> => {
    const was = known.get(key);
    return was ? was.answer : know(key, await ask());
  };
  return Object.assign(remembered, { know });
}
