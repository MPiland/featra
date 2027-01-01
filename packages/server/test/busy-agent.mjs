// Stands in for `claude` in agent-process.test.ts: writes its process id to AGENT_PID_FILE, then works on, whatever
// becomes of its input, as an agent in the middle of a turn does. Only a signal ends it.
import { renameSync, writeFileSync } from "node:fs";

const file = process.env.AGENT_PID_FILE;
process.stdin.resume();
process.stdout.on("error", () => {});
setInterval(() => {}, 1000);
writeFileSync(`${file}.new`, String(process.pid));
renameSync(`${file}.new`, file);
