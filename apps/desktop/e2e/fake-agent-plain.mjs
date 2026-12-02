/**
 * STORY-81: a turn whose tool activity and reply carry what the user shouldn't have to read. Three file reads in a row,
 * a Featra tool under its provider prefix, a tool Featra doesn't know and a code search; then a reply that opens with
 * front matter and names a session id, a temp path and a worktree path. The chat shows each call in words and leaves
 * the machine detail out, with Details to see it.
 */
export const PLAIN_SESSION = "3f2b9c1e-8a4d-4e2f-9b6a-1c2d3e4f5a6b";
export const PLAIN_REPLY = [
  "---",
  "id: STORY-12",
  "status: In Review",
  "---",
  `Done (session id: ${PLAIN_SESSION}): wrote /home/me/app/.claude/worktrees/story-12/src/app.ts and logged to /tmp/featra-run/out.log.`,
].join("\n");

export async function* plainTurn({ assistant, toolResult, say, success, next }) {
  const call = function* (name, input, output) {
    const id = `toolu_plain_${next()}`;
    yield assistant(`msg_${next()}`, [{ type: "tool_use", id, name, input }]);
    yield toolResult(id, output, false);
  };
  for (const file of ["README.md", "src/app.ts", "src/chat.ts"]) yield* call("Read", { file_path: file }, `# ${file}`);
  yield* call("mcp__featra__update_card", { card: "STORY-12", status: "In Review" }, "STORY-12 is In Review.");
  yield* call("mcp__linear__create_issue", { title: "Follow up" }, "Created LIN-7.");
  yield* call("Grep", { pattern: "toolLabel" }, "src/chat.ts");
  yield* say(PLAIN_REPLY);
  yield success(PLAIN_REPLY);
}
