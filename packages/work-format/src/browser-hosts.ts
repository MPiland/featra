/**
 * Where an agent may take the Browser pane (STORY-40, ADR 0050): the user's own dev server, as `isOwnDevPage` judges it
 * (the one classifier, shared with STORY-76), and hosts the user allowed. Decided from the address the pane is asked to
 * go to and each address it is redirected to, read whole by the URL parser, never from anything a page says.
 */
import { isOwnDevPage } from "./annotation-sources.ts";
import type { Question } from "./questions.ts";

/**
 * The host an address names as the URL parser reads it, lower case, with its port unless it is the scheme's default:
 * `example.com`, `example.com:8080`, `[::1]:3000`. Null for an address an agent may never open: one that isn't http or
 * https, or has a user or password in it (`http://localhost@example.com` is example.com wearing a mask).
 */
export function webHost(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || !u.hostname) return null;
  return u.host.toLowerCase();
}

/**
 * Whether an agent may go to `url`: a page of the user's own dev server, or one on a host in `allowed` (as `webHost`
 * gives them, so a port is part of the host). Look-alikes (`localhost.example.com`, `127.0.0.1.nip.io`) are other hosts.
 */
export function agentMayOpen(url: string, allowed: readonly string[]): boolean {
  if (isOwnDevPage(url)) return true;
  const host = webHost(url);
  return host !== null && allowed.includes(host);
}

/** A list of hosts as stored or sent: each one `webHost` would give, once, at most `max`. */
export function readHosts(raw: unknown, max = 200): string[] {
  if (!Array.isArray(raw)) return [];
  const hosts = raw.filter(
    (h): h is string => typeof h === "string" && h.length <= 300 && webHost(`http://${h}/`) === h,
  );
  return [...new Set(hosts)].slice(0, max);
}

/** How the user answered the allow-host question. */
export type HostAnswer = "once" | "always" | "no";

const ANSWER_LABELS = { once: "Allow once", always: "Always allow", no: "Don't allow" } as const;

/** The question card asked before an agent opens a host that isn't allowed: the app asks, so it costs no tokens. */
export const hostQuestion = (host: string): Question => ({
  question: `Let the agent open ${host}?`,
  header: "Browser",
  multiSelect: false,
  options: [
    { label: ANSWER_LABELS.once, description: "Only this time." },
    { label: ANSWER_LABELS.always, description: "Any time, in this project." },
    { label: ANSWER_LABELS.no, description: "The agent is told no." },
  ],
});

/** The answer the user chose; no for anything else, an answer that never came included. */
export function hostAnswer(chosen: readonly string[] | undefined): HostAnswer {
  const [label] = chosen?.length === 1 ? chosen : [];
  if (label === ANSWER_LABELS.once) return "once";
  if (label === ANSWER_LABELS.always) return "always";
  return "no";
}
