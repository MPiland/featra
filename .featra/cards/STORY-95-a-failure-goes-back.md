---
id: STORY-95
type: story
title: A failure goes back
status: Done
parent: FEAT-11
order: 3
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-95-a-failure-goes-back
pr: "133"
created: 2026-12-08T12:55:07Z
history:
  - at: 2026-12-08T12:55:07Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-08T21:10:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-08T23:05:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-09T00:44:20Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-09T00:44:20Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person testing a feature, I want to say what's wrong and have it fixed, and to pass on ideas that aren't
failures, without working out which story or card they belong to.

## Acceptance criteria

- [ ] Fail asks for a note saying what went wrong. A failed scenario keeps its note.
- [ ] Finishing the run sends every failure to the Dev Lead at once. You can also choose Send now and stop on a failure, which sends the failures so far and ends the run there.
- [ ] The Dev Lead reopens the story each failure belongs to, with your note, or files a bug under the feature when it fits no story. You see where each one went.
- [ ] When the fixes are accepted, the next run holds only the failed scenarios and those the Tester marks as affected by the fixes. Passed scenarios keep their results.
- [ ] During a run you can leave feedback that isn't a failure. It goes to the Dev Lead, who makes it a draft card or a roadmap entry and says which. It doesn't hold back the feature.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] Fail notes, Send now and stop, and sending at the end
- [x] The Dev Lead's routing and the follow-up run
- [x] Feedback that isn't a failure
- [x] Tests: the follow-up run's scenario set (unit), and an e2e journey that fails a scenario, sees its story reopened, and gets a follow-up run with only the failed and affected scenarios

## Notes

- Builds on STORY-94.
- A story reopened and finished again after the feature is `ready` must get its scenarios updated. Today no new Tester
  runs: STORY-93's UAT service starts a Tester only on a feature with no `uat` status yet (`needsTester`).
