/**
 * Stand-ins and readers shared by the browser tools' tests over the real MCP process (STORY-40): the desktop host that
 * drives the pane, and the user who answers host questions.
 */
import { BROWSER_AGENT_COPY, type Answers, type BrowserOutcome } from "@featra/work-format";
import type { DriveRequest } from "@featra/server";
import type { BrowserHarness, Harness } from "./stdio-harness.ts";

export const BROWSER = [
  "browser_open",
  "browser_read",
  "browser_click",
  "browser_type",
  "browser_screenshot",
  "browser_console",
];

/** A pane that answers each call with the next outcome, and remembers what it was asked. */
export function pane(...outcomes: BrowserOutcome[]) {
  const asked: DriveRequest[] = [];
  const drive = (request: DriveRequest): Promise<BrowserOutcome> => {
    asked.push(request);
    return Promise.resolve(outcomes.shift() ?? { kind: "done", url: "http://localhost:5173/" });
  };
  return { asked, drive };
}

export const nothing = () => {};

/** A pane that never answers: it keeps what it was asked and the signal each call was given. */
export function hungPane() {
  const asked: DriveRequest[] = [];
  const signals: AbortSignal[] = [];
  let reached = nothing;
  const driving = new Promise<void>((resolve) => (reached = resolve));
  const drive = (request: DriveRequest, signal?: AbortSignal): Promise<BrowserOutcome> => {
    asked.push(request);
    if (signal) signals.push(signal);
    reached();
    return new Promise<never>(() => {});
  };
  return { asked, signals, driving, drive };
}

/** The user answers each host question with `label`, and the questions are kept. */
export function user(...labels: string[]) {
  const questions: string[] = [];
  const answer: BrowserHarness["answer"] = (request) => {
    const [question] = request.questions;
    questions.push(question?.question ?? "");
    const label = labels.shift();
    return Promise.resolve(label && question ? ({ [question.question]: [label] } satisfies Answers) : null);
  };
  return { questions, answer };
}

/** A page's address in a reply: fenced as the untrusted page content it is. */
const FENCE = "```";
export const at = (url: string) => `${BROWSER_AGENT_COPY.untrusted}\n\n${FENCE}text\nURL: ${url}\n${FENCE}`;
export const content = (result: unknown) =>
  (result as { content: { type: string; text?: string; data?: string }[] }).content;
export const text = (result: unknown) => content(result)[0]?.text ?? "";
export const names = async (client: Awaited<ReturnType<Harness["connect"]>>) =>
  (await client.listTools()).tools.map((t) => t.name);

/** A call to open `url`. */
export const open = (url: string) => ({ name: "browser_open", arguments: { url } });
