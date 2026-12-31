/**
 * Why git or `gh` refused to send a branch or open a PR, in plain words for the card (BUG-97): what is wrong and what to
 * do, for the cases a user meets. Anything else gets one general sentence. What the tool printed goes to the log only.
 */
import { GITHUB_NEEDS } from "@featra/work-format";
import { TOOK_TOO_LONG } from "./git-remote.ts";
import { withoutSignIns } from "./without-sign-ins.ts";

export const REFUSED_COPY = {
  signIn: GITHUB_NEEDS.signIn.click,
  permission: "Your GitHub account isn't allowed to do this in the repository. Ask its owner for write access.",
  archived: "The repository is archived on GitHub, so it takes no changes. Unarchive it, then try again.",
  singleSignOn:
    "The repository's organization uses single sign-on. Authorize your sign-in for it on GitHub, then try again.",
  workflow: "GitHub needs your permission to change workflow files. Run gh auth refresh -s workflow, then try again.",
  notFound:
    "GitHub can't find the repository, or your account can't see it. Check the project's remote and your access.",
  offline: "Couldn't reach GitHub. Check your connection, then try again.",
  limit: "GitHub is limiting your requests for now. Try again later.",
  rule: "A rule on GitHub refused the branch. Check the repository's rules, then try again.",
  hook: "A git hook in the project stopped it. Run the hook yourself to see why.",
  newer: "The branch on GitHub has commits that the one here doesn't. Bring them in, then try again.",
  nothing: "There is nothing left to merge on its branch.",
  noAnswer: "The GitHub CLI (gh) didn't answer. Check your connection, then try again.",
  other: "Git or GitHub refused it. To see why, use Help > Troubleshooting > Show Logs.",
} as const;

/**
 * What each case prints, the first that matches standing. A push's own outcome comes first: a hook's output is in what
 * git printed too, and may say anything. Git says of a push its own hook stopped only that it failed, so what else ends
 * that way comes before it.
 */
const CASES: readonly (readonly [RegExp, keyof typeof REFUSED_COPY])[] = [
  [/^ ! \[remote rejected\].*without `workflow` scope/m, "workflow"],
  [/^ ! \[remote rejected\].*(?:hook declined|protected branch|rule violations)/m, "rule"],
  [/^ ! \[remote (?:rejected|failure)\]|^error: src refspec .* does not match any/m, "other"],
  [/^ ! \[rejected\]/m, "newer"],
  [/^(?:fatal: the remote end hung up|error: RPC failed|send-pack: unexpected disconnect)/m, "offline"],
  [/^error: failed to push some refs/m, "hook"],
  [/rate limit|HTTP 429|returned error: 429/i, "limit"],
  [/repository was archived/i, "archived"],
  [/SAML (?:SSO|enforcement)/i, "singleSignOn"],
  [
    /HTTP 401|returned error: 401|bad credentials|authentication failed|could not read (?:username|password)|invalid username or (?:token|password)|permission denied \(publickey|not logged in|gh auth login/i,
    "signIn",
  ],
  [/repository not found|repository '[^']+' not found|HTTP 404|could not resolve to a repository/i, "notFound"],
  [/HTTP 403|returned error: 403|permission to \S+ denied|correct permissions/i, "permission"],
  [
    /could not resolve host|error connecting to|failed to connect|couldn't connect|connection (?:was )?(?:timed out|refused|reset|closed)|forcibly closed by the remote host|operation timed out|TLS handshake timeout|context deadline exceeded|network is unreachable|no such host|i\/o timeout|dial tcp|(?:HTTP|returned error:) 50[234]/i,
    "offline",
  ],
];

const linesOf = (text: string) =>
  text
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);

/** The line that says why: git's `error:` or `fatal:` line when there is one, else the first. */
export function why(text: string): string {
  const lines = linesOf(text);
  return lines.find((l) => /^(error|fatal):/.test(l)) ?? lines[0] ?? "";
}

/** The most the log takes of what a tool printed, in characters: a project's hook may print a whole test run. */
export const PRINTED_AT_MOST = 4_000;

/** The end of `text`, where a push says how it went. Sign-ins go first, so that none is cut in half and missed. */
function forLog(text: string): string {
  const shown = withoutSignIns(text);
  return shown.length > PRINTED_AT_MOST ? `...${shown.slice(-PRINTED_AT_MOST)}` : shown;
}

/**
 * The note that `what` failed for `branch`, by what the tool `said`. Its own line goes to `log`, then all it printed,
 * with what it said elsewhere (`more`), when that is more than the line.
 */
export function refusedNote(
  what: string,
  said: string,
  branch: string,
  log?: (message: string) => void,
  more = "",
): string {
  const line = why(said);
  if (!line) return `${what}.`;
  // Featra's own words for its time limit are plain already.
  if (line.startsWith(TOOK_TOO_LONG)) return `${what}: ${line}`;
  log?.(`${what} (${branch}): ${forLog(line)}`);
  const printed = [...linesOf(more), ...linesOf(said)];
  if (printed.length > 1) log?.(`${what} (${branch}), all it printed:\n${forLog(printed.join("\n"))}`);
  const kind = CASES.find(([pattern]) => pattern.test(said))?.[1] ?? "other";
  return `${what}. ${REFUSED_COPY[kind]}`;
}
