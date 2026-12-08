# 0064 — UAT failures go back to the Dev Lead, and a follow-up run holds only what to run again

Date: 2026-12-08 · Status: proposed

## Context

ADR 0063 records a Pass or Fail per scenario on the feature's card (STORY-94), with room for a Fail's note. STORY-95
makes a Fail mean something: the user says what went wrong, the failures reach the feature's Dev Lead, who puts each
on the story it belongs to (or files a bug when it fits none), and once the fixes are done the user runs only what
needs running again. Feedback that isn't a failure goes to the Dev Lead too, without holding the feature back.

Five questions: when the failures are sent and how, how the Dev Lead says where each went, what a reopened story is,
how the follow-up run is picked and kept beside the first run's results, and where feedback lives.

## Decision

- **A Fail needs a note** (`feature.uatResult { …, result: "failed", note, stop? }`): the run's Fail opens a form asking
  what went wrong, and won't save without one; it is kept as the scenario's `Note:` line. The server takes a Fail
  without a note (an agent or an older client), keeping any note the scenario had.
- **The failures go in one message, when the run is over** (`uat-back.ts` `send`): the click that leaves no scenario
  of the run unrun, with any failed, sends every failure of the run to the feature's Dev Lead chat, quoting each
  scenario, the story it came from and the note. "Send now and stop" on the Fail form sends the failures so far and
  ends the run there. The feature's UAT status becomes `sent`; the run is closed to clicks until a follow-up run.
- **Send, then record** (`send-then-record.ts`, as the Dev Lead's other messages): the chat must take the message
  before `sent` is written. When the feature has no Dev Lead chat, or it can't take the message, the result is still
  saved and the run says
  "The run is over. Send its failures to the Dev Lead." with a button that tries again (`feature.uatSend`).
- **The Dev Lead says where each failure went with `route_failure`** (Featra MCP, UAT tools): `to` is a story of the
  feature, which is reopened, or `bug` with a title, which files a bug under the feature (bug-filing.ts). The scenario
  keeps a `Sent to:` line with the card's id, which the run shows as "Sent to STORY-n" (or "Waiting for the Dev
  Lead"). Only the feature's Dev Lead may route (`mustLead`); a failure is routed once.
- **A reopened story** (`reopenedStory`) gets a `reopened` history event saying which scenario and why, and the failure
  as an open task. A finished story goes back to the first stage, its Accept withdrawn and its checks no longer
  counted, so it is built, checked and accepted again like any story. Its card is written on the feature's branch,
  where a finished story's card lives.
- **The follow-up run is the Tester's to pick** (`needsTester` includes `failuresRouted`): once every failure went
  somewhere and the feature waits at UAT again (its stories done), the UAT service starts a Tester with what failed,
  the cards that fixed it, and the passed scenarios. It calls `mark_affected` with the passed scenarios the fixes may
  have changed (`withFollowUp`). The failed and affected scenarios start again with a `Run: n` line and no result; the
  others keep their Pass. The run shows only the current run's scenarios (`inRun`) and says "Run n".
- **Feedback is a `## UAT feedback` section on the feature's card** (`uat-feedback.ts`), numbered, sent to the Dev Lead
  as it is left. The Dev Lead makes it a draft card or a roadmap entry and says which with `route_feedback`; the run
  shows "Drafted as X" or "Added to the roadmap". Nothing that decides whether the feature waits or merges reads it.
- **The agents' answers are idempotent to parse**: the MCP checks its input with the same parsers the server uses,
  then sends the parsed value, so each parser reads its own output as itself.

## Consequences

- A story reopened after the feature was `ready` now gets its scenarios looked at again: a follow-up Tester starts
  once its failure was routed and it is done again. That closes STORY-93's note that no new Tester ran.
- A run's history stays on the card: each scenario says which run it was last in, its result and note, and where its
  failure went. A follow-up run's failures go back the same way, as run n.
- The Dev Lead chat must be open in the project for failures and feedback to reach it; without one the user is told
  and can send again.
- Feedback never blocks: the user's last Pass accepts the feature whatever feedback is waiting.
- UAT reads the feature's branch through git every time (`WorkWatches.scan` with `git`), not git's answer reused
  from the last scan (ADR 0016): its own commits onto an unchecked-out branch move only a ref, which a watcher may
  hear late, and the Dev Lead's route comes a moment after the send. Each UAT action runs git once more.

## Alternatives considered

- **Sending each failure as it is clicked.** It interrupts the Dev Lead per click, and a later failure may explain an
  earlier one. One message at the run's end, with a way to stop early, was the spec.
- **Featra deciding which story a failure belongs to.** A scenario names the story it came from, but the cause may be
  elsewhere; the Dev Lead decides, and a bug is the fallback.
- **Rerunning every scenario after the fixes.** It throws away the user's Passes; the Tester picks the affected ones
  instead, with an empty list when the fixes touch none.
- **A new scenario set for the follow-up run.** It loses the first run's results; a `Run:` line on the scenarios
  keeps both in one list.
