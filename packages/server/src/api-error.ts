/**
 * A request the server refuses: its message goes back to the client as the response's `error`. `detail`, when given,
 * is what only the log needs, such as git's own words behind "Git is busy" (BUG-34). `forAgent` says it to an agent, for
 * one whose message gives the user a step that isn't the agent's to take (BUG-104).
 */
export class ApiError extends Error {
  readonly detail: string | undefined;
  readonly forAgent: string | null = null;
  constructor(message?: string, detail?: string) {
    super(message);
    this.detail = detail;
  }
}

/**
 * The project's cards can't be read (work-watch's `read`), so what needs them wasn't done. An action that had done
 * part of its work by then says that first (BUG-115).
 */
export class ProjectUnread extends ApiError {
  after(done: string): ProjectUnread {
    return new ProjectUnread(`${done} ${this.message}`, this.detail);
  }
}

/** One card's file can't be read, as while it is broken or being saved (BUG-24), so nothing is decided on it. */
export class CardUnread extends ApiError {}

/** `work`, which reads the project again once an action has `done` something: refused there, it says so first. */
export async function havingDone<T>(done: string | null, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    throw err instanceof ProjectUnread && done ? err.after(done) : err;
  }
}
