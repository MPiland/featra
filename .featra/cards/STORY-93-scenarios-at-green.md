---
id: STORY-93
type: story
title: Scenarios at green
status: Done
parent: FEAT-11
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-93-scenarios-at-green
pr: "131"
created: 2026-12-08T12:55:07Z
history:
  - at: 2026-12-08T12:55:07Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-08T13:10:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-08T13:56:40Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-08T16:46:23Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-08T16:46:23Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person accepting a feature, I want test scenarios written for me when the feature's last story is accepted, so
I can check the whole feature does what I asked before it reaches main.

## Acceptance criteria

- [ ] Project Settings has a UAT switch, off by default, saved as `uat` in `.featra/config.yaml`. With it off, nothing in this feature appears or changes how features are accepted.
- [ ] With UAT on, when a feature's last story is accepted, a Tester session starts and writes the feature's scenarios. Each scenario has a title, the steps to follow and the expected result, and names the story it comes from.
- [ ] The Tester works from the feature's and stories' descriptions and acceptance criteria, not the code. Its prompt is a built-in, editable role preset like the others.
- [ ] The scenarios are saved in the project's `.featra` folder, so they're kept with the repo and survive a restart.
- [ ] A UAT view in the sidebar lists features waiting for UAT. The feature's card shows its UAT status ("Writing scenarios", "Ready to test") and links to the run, and the run links back.
- [ ] The Inbox says when a feature is ready to test.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] The setting and the Tester preset
- [x] Starting the Tester at the last story's acceptance, and the scenario file
- [x] The UAT view, the card's status and link, and the Inbox item
- [x] Tests: the trigger and scenario format (unit), and an e2e journey from accepting a feature's last story to its scenarios showing in the UAT view

## Notes

- With UAT on, a feature waits at UAT instead of asking for the merge to main. STORY-94 adds the run that accepts it.
