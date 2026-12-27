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
