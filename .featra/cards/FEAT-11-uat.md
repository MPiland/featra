---
id: FEAT-11
type: feature
title: UAT
status: done
parent: EPIC-2
order: 11
origin: planned
created: 2026-11-04T23:00:00Z
history:
  - at: 2026-11-04T23:00:00Z
    field: status
    from: null
    to: draft
    by: user
  - at: 2026-12-08T12:55:07Z
    field: status
    from: draft
    to: approved
    by: user
  - at: 2026-12-08T12:55:07Z
    field: status
    from: approved
    to: active
    by: dev-lead
  - at: 2026-12-10T19:12:09Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-10T19:12:09Z
    field: status
    from: active
    to: done
    by: user
---

## Description

Today a feature is accepted on the strength of its stories' reviews and CI. With UAT turned on, you try the finished
feature yourself before it reaches main, and your verdict is the acceptance.

- UAT is a per-project setting, off by default, kept in `.featra/config.yaml` (`uat`).
- When a feature's last story is accepted, a Tester session writes scenarios from the stories' acceptance criteria. It
  works from what was asked for, not from the code.
- A new UAT view in the sidebar lists features waiting for you. A run opens full-width: the scenarios with their steps
  and Pass/Fail on one side, and the project's preview (web apps) or a plain checklist (any other app) on the other.
  The feature's card shows its UAT status and links to the run, and the run links back.
- Each Pass or Fail is saved when you click it, so a run picks up where you left off.
- Passing every scenario accepts the feature and merges it to main.
- A failure goes to the Dev Lead, either at the end of the run or right away if you choose to stop there. The Dev Lead
  reopens the story it belongs to or files a bug. Only the failed scenarios, and those the Tester marks as affected by
  the fix, come back for the next run.
- Feedback that isn't a failure (a UX idea, say) also goes to the Dev Lead, who decides whether it becomes a draft
  card or a roadmap entry. It doesn't hold the feature back.

Stories, in order: STORY-93 Scenarios at green; STORY-94 Run UAT to accept; STORY-95 A failure goes back; STORY-96
Test web apps in the preview. Each builds on the one before it.

## Depends on

- FEAT-9 Approval screen
- FEAT-10 In-app browser and annotations
- FEAT-8 Auto-merge (the merge to main)
