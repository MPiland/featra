/**
 * STORY-84: a message with attached files, as the fake agent takes it. Featra names every file in a fenced JSON block
 * after the user's text ({ files: [{ name, path, kind, attached }] }); an image marked attached is in the message as an
 * image block, and the agent reads every other file at its path, as Claude's Read tool would: only inside a folder it
 * was given (`options.additionalDirectories`), so a file Featra didn't put there can't be read. The reply names what
 * it got: "Got N images. Read <name>, <name>."
 */
import { readFileSync } from "node:fs";
import { relative, isAbsolute } from "node:path";

/** The files listed in a message's text blocks, or null when it lists none. */
export function listedFiles(text) {
  for (const m of text.matchAll(/^(`{3,})json\n([\s\S]*?)\n\1$/gm)) {
    try {
      const json = JSON.parse(m[2] ?? "");
      if (Array.isArray(json?.files)) return json.files;
    } catch {
      // Another block, not the files.
    }
  }
  return null;
}

const inside = (dirs, path) =>
  (dirs ?? []).some((dir) => {
    const rel = relative(dir, path);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  });

/**
 * What the agent was given with a message's files: the media type of each image block, and each other file as read at
 * its path (a PDF's first line, a text file's whole text), or `refused` when it is outside the folders it may read.
 */
export function readListed(content, files, options) {
  const media = content.filter((b) => b.type === "image").map((b) => b.source?.media_type);
  const read = files
    .filter((f) => !f.attached)
    .map((f) => {
      if (!inside(options.additionalDirectories, f.path)) return { name: f.name, kind: f.kind, refused: true };
      const text = readFileSync(f.path, "utf8");
      return { name: f.name, kind: f.kind, text: f.kind === "pdf" ? text.split("\n")[0] : text };
    });
  return { media, read };
}

/** The reply to a message with files. */
export function* filesTurn(helpers, given) {
  const names = given.read.filter((r) => !r.refused).map((r) => r.name);
  const reply = `Got ${given.media.length} images. Read ${names.join(", ") || "nothing"}.`;
  yield* helpers.say(reply);
  yield helpers.success(reply);
}
