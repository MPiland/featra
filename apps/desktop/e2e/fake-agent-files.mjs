/**
 * STORY-84: a message with attached files, as the fake agent takes it. Featra names every file in a fenced JSON block
 * after the user's text ({ files: [{ name, path, kind, attached }] }); an image marked attached is in the message as an
 * image block, and the agent reads every other file at its path with Read, as Claude would, without asking only when
 * the session's PreToolUse hooks allow it (`options.hooks`, the folder Featra keeps read-only); this agent never asks,
 * so any other file is refused. The reply names what it got: "Got N images. Read <name>, <name>."
 */
import { readFileSync } from "node:fs";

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

/** Whether the session's PreToolUse hooks let Read open `path` without asking, as Claude runs them before its modes. */
async function readAllowed(options, path) {
  const input = {
    hook_event_name: "PreToolUse",
    tool_name: "Read",
    tool_input: { file_path: path },
    tool_use_id: "r1",
  };
  for (const matcher of options.hooks?.PreToolUse ?? []) {
    for (const hook of matcher.hooks) {
      const out = await hook(input, "r1", { signal: new AbortController().signal });
      if (out?.hookSpecificOutput?.permissionDecision === "allow") return true;
    }
  }
  return false;
}

/**
 * What the agent was given with a message's files: the media type of each image block, and each other file as read at
 * its path (a PDF's first line, a text file's whole text), or `refused` when Read there isn't allowed without asking.
 */
export async function readListed(content, files, options) {
  const media = content.filter((b) => b.type === "image").map((b) => b.source?.media_type);
  const read = [];
  for (const f of files.filter((file) => !file.attached)) {
    if (!(await readAllowed(options, f.path))) {
      read.push({ name: f.name, kind: f.kind, refused: true });
      continue;
    }
    const text = readFileSync(f.path, "utf8");
    read.push({ name: f.name, kind: f.kind, text: f.kind === "pdf" ? text.split("\n")[0] : text });
  }
  return { media, read };
}

/** The reply to a message with files. */
export function* filesTurn(helpers, given) {
  const names = given.read.filter((r) => !r.refused).map((r) => r.name);
  const reply = `Got ${given.media.length} images. Read ${names.join(", ") || "nothing"}.`;
  yield* helpers.say(reply);
  yield helpers.success(reply);
}
