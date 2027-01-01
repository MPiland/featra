/**
 * STORY-26: the fake agent changing its folder, as an agent's Write tool would: "write_file <path> <lines> [<above>]"
 * writes a file of that many numbered lines ("line 1", ...), below <above> lines of its own ("new 1", ...), in the folder
 * the session works in. Nothing is committed. The reply says the file's name.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const numbered = (word, n) => Array.from({ length: Number(n) }, (_, i) => `${word} ${i + 1}\n`).join("");

export function* writeFileTurn(helpers, options, said) {
  const [, path, lines, above = 0] = said.split(" ");
  writeFileSync(join(options.cwd, path), numbered("new", above) + numbered("line", lines));
  yield* helpers.say(`Wrote ${path}.`);
  yield helpers.success(`Wrote ${path}.`);
}
