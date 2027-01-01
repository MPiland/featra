/** Carries out the desktop host's asks about terminals (STORY-27): only in the projects open now. */
import { errorMessage } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import type { TerminalAsk, TerminalNews } from "./terminal-messages.ts";
import type { Terminals } from "./terminal.ts";

export interface TerminalHostDeps {
  terminals: Pick<Terminals, "has" | "open" | "write" | "resize" | "end">;
  allowed: Pick<AllowedProjects, "has">;
  send: (news: TerminalNews) => unknown;
}

export function createTerminalHost({ terminals, allowed, send }: TerminalHostDeps) {
  async function open({ id, dir, cols, rows }: Extract<TerminalAsk, { type: "terminalOpen" }>) {
    // Any answer would carry the number of the one that runs, and read as its end.
    if (terminals.has(id)) return;
    try {
      if (!allowed.has(dir)) throw new Error("Not an open project.");
      await terminals.open(
        id,
        dir,
        { cols, rows },
        {
          output: (data) => send({ type: "terminalOutput", id, data }),
          exit: () => send({ type: "terminalExit", id }),
        },
      );
    } catch (err) {
      send({ type: "terminalExit", id, error: errorMessage(err) });
    }
  }
  return (ask: TerminalAsk): void => {
    switch (ask.type) {
      case "terminalOpen":
        return void open(ask);
      case "terminalInput":
        return terminals.write(ask.id, ask.data);
      case "terminalResize":
        return terminals.resize(ask.id, ask);
      case "terminalClose":
        return void terminals.end(ask.id);
      default:
        return ask satisfies never;
    }
  };
}
