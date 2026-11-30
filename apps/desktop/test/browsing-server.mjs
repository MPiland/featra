/**
 * A server process that asks main to drive the Browser pane (server-process-browse.test.ts). The test steers it
 * through the project list: `["browse"]` asks call 1, `["cancel"]` cancels call 1, `["on"]` says the
 * project's browser tools are on again, `["done"]` that the turns that drove its pane ended (STORY-83). Each list is acknowledged after
 * the ask it carries, so main has handled the ask by the time the test's `setProjects` resolves. A list is acted on
 * once: main sends a new server the last list as it starts, then the test's own list again.
 */
const ask = {
  browse: {
    type: "browser",
    seq: 1,
    dir: "D:/p",
    story: null,
    call: { action: "screenshot" },
    allowed: [],
    once: [],
    own: [],
  },
  cancel: { type: "browserCancel", seq: 1 },
  on: { type: "browserOn", dir: "D:/p" },
  done: { type: "browserDone", dir: "D:/p" },
};

let last;
process.on("message", (message) => {
  if (message?.type === "start") process.send?.({ type: "listening", port: 1 });
  if (message?.type !== "projects") return;
  const asked = message.dirs[0] === last ? undefined : ask[message.dirs[0]];
  last = message.dirs[0];
  if (asked) process.send?.(asked);
  process.send?.({ type: "projects-ack", seq: message.seq });
});
