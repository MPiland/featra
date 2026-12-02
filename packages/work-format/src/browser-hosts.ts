/**
 * Where an agent may take the Browser pane (STORY-40, ADR 0050): the user's own dev server, as `isOwnDevPage` judges it
 * (the one classifier, shared with STORY-76), and hosts the user allowed. Decided from the address the pane is asked to
 * go to and each address it is redirected to, read whole by the URL parser, never from anything a page says.
 */
import { isOwnDevPage } from "./annotation-sources.ts";
import type { Question } from "./questions.ts";

/**
 * A web address as the URL parser reads it: http or https, with a host and no user or password in it
 * (`http://localhost@example.com` is example.com wearing a mask). Null for anything else. The Browser pane loads only
 * these, and an agent opens only these.
 */
function webAddress(url: unknown): URL | null {
  if (typeof url !== "string") return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || !u.hostname) return null;
  return u;
}

/** The address whole, as the parser writes it, when it is a web address; null otherwise. */
export const webUrl = (url: unknown): string | null => webAddress(url)?.href ?? null;

/**
 * The host an address names as the URL parser reads it, lower case, with its port unless it is the scheme's default:
 * `example.com`, `example.com:8080`, `[::1]:3000`. Null for an address an agent may never open (`webAddress`).
 */
export const webHost = (url: unknown): string | null => webAddress(url)?.host.toLowerCase() ?? null;

/** The port a host names, the default for http when it names none, as `webHost` leaves it out. */
const portOf = (host: string) => new URL(`http://${host}/`).port || "80";
/** The port an address goes to: the one it names, else its scheme's default. */
const portTo = (url: string) => {
  const u = new URL(url);
  return u.port || (u.protocol === "https:" ? "443" : "80");
};

/**
 * Whether an agent may go to `url` (ADR 0050): a page of one of the project's own dev servers (`own`, hosts as
 * `webHost` gives them), on any loopback name for its port, or one on a host in `allowed`, so a port is part of the
 * host. Any other port on this computer (another project's server, Jupyter, a printer's page) is asked about like any
 * other host. Look-alikes (`localhost.example.com`, `127.0.0.1.nip.io`) are other hosts.
 */
export function agentMayOpen(url: string, allowed: readonly string[], own: readonly string[] = []): boolean {
  const host = webHost(url);
  if (host === null) return false;
  if (allowed.includes(host) || own.includes(host)) return true;
  const port = portTo(url);
  return isOwnDevPage(url) && own.some((o) => isOwnDevPage(`http://${o}/`) && portOf(o) === port);
}

/** The most hosts a project always allows. */
export const MAX_HOSTS = 200;

/** A list of hosts as stored or sent: each one `webHost` would give, once, at most `max`. */
export function readHosts(raw: unknown, max = MAX_HOSTS): string[] {
  if (!Array.isArray(raw)) return [];
  const hosts = raw.filter(
    (h): h is string => typeof h === "string" && h.length <= 300 && webHost(`http://${h}/`) === h,
  );
  return [...new Set(hosts)].slice(0, max);
}

/** How the user answered the allow-host question. */
export type HostAnswer = "once" | "always" | "no";

export const ANSWER_LABELS = { once: "Allow once", always: "Always allow", no: "Don't allow" } as const;

/**
 * The question card asked before an agent opens a host that isn't allowed: the app asks, so it costs no tokens. When
 * the project already always allows `MAX_HOSTS`, Always allow isn't offered, and the question says why.
 */
export const hostQuestion = (host: string, full = false): Question => ({
  question: full
    ? `Let the agent open ${host}? This project allows ${MAX_HOSTS} hosts, the most it keeps.`
    : `Let the agent open ${host}?`,
  header: "Browser",
  multiSelect: false,
  optionsOnly: true,
  options: [
    { label: ANSWER_LABELS.once, description: "Only for this call." },
    ...(full ? [] : [{ label: ANSWER_LABELS.always, description: "Any time, in this project." }]),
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
