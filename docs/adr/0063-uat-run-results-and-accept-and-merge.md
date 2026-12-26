# 0063 — UAT run: results on the feature's card, the last Pass accepts, and the feature merges once CI passes

Date: 2026-12-08 · Status: proposed

## Context

ADR 0062 put a feature's UAT scenarios and status on its card (STORY-93). STORY-94 lets the user run them: a Pass or
Fail per scenario, saved on click and kept across leaving the run and a restart; the run's progress; and, once every
scenario passed, the feature accepted by the user and merged to main once CI on its PR is green, reusing FEAT-9's
feature acceptance and merge rather than a second one. A Fail is only recorded here; STORY-95 adds its note and its
routing, so the data must have room for them.

Four questions: where a result is kept and how a click names its scenario, when and where the Accept is recorded,
what merges the feature, and how the run learns that CI failed.

## Decision

- **A result is a `Result:` line on its scenario, in the card's `## Scenarios` section** (`packages/work-format/src/uat.ts`),
  after `Expected:`: `Result: passed` or `Result: failed`, and for a Fail an optional `Note:` line, STORY-95's note
  (`Scenario.note`). It is written to the card's owner copy in the card lane like the scenarios, so it survives leaving
  the run and a restart, and travels with the feature's branch. A Pass drops a note; a new set of scenarios from the
  Tester starts with no results.
- **A result is a commit on the feature's branch, also when the branch is checked out** (`commitFeature`). Where
  `writeFeature` would leave the card uncommitted in the checkout (ADR 0002), the result, and with the last Pass the
  Accept, is committed there, path-limited to the card. An uncommitted card would block switching that checkout back to
  main after the merge, and would leave the Accept out of the commit the PR merges. When the commit fails (a hook says
  no), the card is put back and the click says why: nothing is saved. The PR's URL, recorded on a UAT-accepted
  feature's card, is committed the same way. Since ADR 0075 Featra builds that commit from its own text.
- **A click names its scenario by place and title** (`feature.uatResult { dir, id, scenario, title, result }`). Scenarios
  have no id; the title guards the place, so a click made before the Tester rewrote the scenarios is refused
  ("The scenarios changed. Open the run again.") rather than saved on the wrong one.
- **The run resumes at the first scenario not run** (`resumeAt`); after a click it goes to the next one not run after
  it (`nextScenario`). Nothing about where the user was is stored: the results say it.
- **The click that makes every scenario passed records the user's Accept in the same write**
  (`withUatResult` → `withFeatureAccepted(card, "user", at)`), as any accepted card records it. Only the user's click
  can make the last Pass, so the Accept is the user's. From then on the feature is no longer at UAT: results and the
  Tester's save are refused (`atUat`).
- **The merge is FEAT-9's auto-merge, in `feature-refresh.ts`**: for a feature whose card is accepted with every
  scenario passed (`uatMerges`), the refresh opens its PR even when `openFeaturePrs` is off, and, once the feature's
  facts are mergeable (`mergeStateOf`, the same rule Approve uses), calls `merges.merge(dir, id)`, the same merge that
  re-checks the facts and merges by `gh` or git. No second merge path: the UAT run's Accept stands in for Approve.
- **The run reads the merge from the Work list** (`FeatureUat.merge`, `withUatChecks`): `merging` (with what it waits
  on, from `featureMergeBlock`), `failed` when the checks failed, and `merged` once the merge made the card done. The
  watch decorates each list with the feature's last-read facts, so a CI result read on poll or focus reaches the run
  with the next list. While CI fails, the run says so and the card stays active; when CI passes, the merge goes on.
- **The card pane reads the same merge** (`uatWithRead`): the watch decorates the card's view with the same last read
  (`FeatureEnd.uatRead`) as the Work list, so the card never says merging while the run says the checks failed.
- **The last read keeps two notes besides the facts** (`UatNote` in `feature-refresh.ts`): why the last try to merge
  failed, said as the merge's reason while it waits (as Approve shows its error), until a read no longer tries; and that
  it merged with what stays to do. A merge that leaves the feature's branch checked out keeps its card there In
  Progress (ADR 0002), so without the note the run would say merging for good; it says merged, with the merge's own
  checked-out note (`MERGE_NOTES.checkedOut`), until the branch is no longer checked out.

## Consequences

- A user can't Approve a UAT feature by hand while its scenarios run; the run's last Pass is its Accept. Undoing an
  Accept made by mistake is the card's own history, as for any card.
- STORY-95 adds the Fail's note and routing on the same `Scenario.note` field and `feature.uatResult` call, with no
  change to the format.
- A merged feature leaves the UAT list; its run still opens from its card and says it merged.
- With `openFeaturePrs` on, the feature's PR is open while the scenarios run, so each Pass or Fail commit is pushed with
  the branch and runs the PR's CI again. The last run, on the last Pass's commit, is the one the merge waits on.
- The notes are kept in memory: after a restart, a failed try is tried again on the first read, and a checked-out
  merged feature's note is read again from its branch being in the base's history.

## Alternatives considered

- **Results in a file of their own, or in the card's history.** A file needs its own ownership; history events per
  click would grow the card without saying the result at a glance. The scenario's own line reads as Markdown.
- **The client deciding when all passed and calling Approve.** It would duplicate the rule on two sides and leave the
  Accept to a second call that can fail half-way; the server records it in the result's own write.
- **A merge path of its own for UAT.** Rejected: FEAT-9's merge already re-checks the facts, handles `gh` and git, and
  marks the card done on main.
