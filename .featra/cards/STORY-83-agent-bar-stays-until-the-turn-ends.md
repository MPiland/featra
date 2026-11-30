---
id: STORY-83
type: story
title: The agent bar stays until the turn ends
status: Done
parent: FEAT-10
order: 5
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-83-agent-bar-until-turn-ends
pr: https://github.com/MPiland/featra/pull/101
created: 2026-11-30T15:00:00Z
history:
  - at: 2026-11-30T15:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T15:00:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-11-30T15:00:00Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-11-30T17:28:27Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-11-30T17:28:27Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder watching an agent use the Browser pane, I see "Agent is using the browser" for the whole of the agent's turn, not flickering on and off between its actions, so I always know who has the pane.

## Acceptance criteria

- [x] The bar shows from the agent's first browser call in a turn and stays between its calls until that turn ends - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the bar lasts the turn (STORY-83) > shows from the turn's first call and stays between its calls, until the turn ends` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the bar lasts the turn (STORY-83) > shows again from the next turn's first call` - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells the host once the turn that called the tools ends, not after each call` - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells it nothing when a turn that never called the tools ends` - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells it again for the next turn that calls them` - `packages/server/test/browser-turn.test.ts::a call still in flight when its turn ends (STORY-83, review of PR #101) > the host is told only once the call has ended, so the bar doesn't stay up after it` - `packages/server/test/browser-turn.test.ts::a call still in flight when its turn ends (STORY-83, review of PR #101) > a call after its turn ended (a background subagent's) holds no other chat's bar once it ends` - `apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host`
- [x] The bar clears when the turn ends, when the chat is stopped, when its browser tools are switched off, and when its session ends or its server restarts - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells it when the chat is stopped` - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells it when the chat's session ends mid-turn, its project closed` - `packages/server/test/browser-turn.test.ts::the agent bar lasts the turn: the host is told when it ends (STORY-83) > tells it when the agent crashes mid-turn` - `packages/server/test/browser-turn.test.ts::the host is told over the channel (STORY-83) > as browserDone with the project, which survives the channel; a malformed one is dropped` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the bar lasts the turn (STORY-83) > ending while a call is under way, keeps the guards up until the call ends, then clears` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the bar lasts the turn (STORY-83) > leaves another project's pane as it is` - `apps/desktop/test/agent-browser-guard.test.ts::agent browser: switched off, and closed panes > switching a project's tools off tells its pane the agent stopped` - `packages/server/test/browser-turn.test.ts::a call still in flight when its turn ends (STORY-83, review of PR #101) > after Stop, too: a call still waiting on the host holds the done until it ends` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: switched off mid-turn while the user holds the pane (STORY-83) > clears the bar at once: off means off, and the pane is just the user's` - `apps/desktop/test/agent-browser-cancel.test.ts::agent browser: switched off > clears a pane the user holds at once: the bar goes, and Hand back has nothing to give back` - `apps/desktop/test/agent-browser-cancel.test.ts::agent browser: switched off > a pane the user takes during a call, switched off, shows the agent off once the call ends` - `packages/server/test/host-send.test.ts::sending to the host once it is gone > sends nothing, so a turn's end told to the host raises no closed-channel error` - `apps/desktop/test/server-process-browse.test.ts::the agent bar across a server restart (STORY-83) > passes on the turns that drove a project's pane ending` - `apps/desktop/test/server-process-browse.test.ts::the agent bar across a server restart (STORY-83) > clears the bar of each project a server drove when it exits, as its turns end with it` - `apps/desktop/test/server-process-browse.test.ts::the agent bar across a server restart (STORY-83) > clears no bar for a server that drove no pane` - `apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host`
- [x] Input from the user in the pane while the bar shows, between calls too, pauses the agent as today: the bar says "You have the browser. The agent is paused." with Hand back - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the user takes the pane between calls (STORY-83) > input between the turn's calls pauses the agent, and its next call answers paused` - `apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host`
- [x] A paused pane stays paused after the turn ends, until the user hands it back or the agent's tools are switched off - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the user takes the pane between calls (STORY-83) > a paused pane stays paused after the turn ends, and Hand back then clears the bar` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the user takes the pane between calls (STORY-83) > a paused pane whose turn ended clears when its tools are switched off` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the user takes the pane between calls (STORY-83) > switched on again after its turn ended, Hand back still clears the bar` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: the user takes the pane between calls (STORY-83) > a new turn's call while paused answers paused, and Hand back gives the pane to that turn` - `packages/server/test/browser-turn.test.ts::switched off, then on again, across a turn's end (STORY-83) > after the turn ended, switching back on doesn't give the pane back to the agent` - `apps/desktop/test/agent-browser-turn.test.ts::agent browser: switched off mid-turn while the user holds the pane (STORY-83) > then its turn ends and the tools come back: the next turn's Hand back gives the pane to that turn` - `apps/desktop/test/agent-browser-cancel.test.ts::agent browser: switched off > switched on again after it cleared a pane the user held, the agent's next call drives it` - `apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host`
- [x] Another chat's turn ending never clears the bar of the chat still driving the pane - `packages/server/test/browser-turn.test.ts::two chats on one project's pane (STORY-83) > another chat's turn ending leaves the bar of the chat still driving the pane` - `packages/server/test/browser-turn.test.ts::two chats on one project's pane (STORY-83) > a chat whose turn never called the tools ending leaves the bar too`

## Tasks

- [x] Session manager: `onTurnEnd` on turn end and session end
- [x] Server: track per chat the project its turn drove; send `browserDone { dir }` when the last such turn on it ends
- [x] Host: `done(dir)` clears a free pane; a busy or paused one clears once free or on Hand back; clear on server exit
- [x] E2E: a turn with two browser calls and a question between them; driving and paused shots retaken mid-turn
- [x] ADR 0050 and decisions.md
- [x] Review of PR #101: off clears a paused pane at once (user's decision); done waits for calls in flight; a call clears `stopped`; one bar height; send-guard regression test; docs on when the guards run

## Notes

- Added 2026-11-30 from the user's STORY-40 answer: the bar clears when the agent's turn ends. STORY-40 clears it after each call.
- The guards that stop the page navigating to a host the user didn't allow run while the bar says the agent drives: from the turn's first call until it ends, its waits between calls included (ADR 0050).
- Finding: before this story the bar didn't clear after each call; it stayed until the tools were switched off or the pane closed. The change the user sees is the bar clearing at turn end.
- Spec change: the STORY-40 journey no longer expects the bar after the agent's turn ends; it checks it during a turn waiting between two calls, and hidden after.
- Spec change (the user's decision, review of PR #101): switching tools off clears the bar at once, a paused pane included, mid-turn too: off means off. STORY-40's tests that kept a paused pane paused on off are rewritten to it.
- Spec change: the paused bar is the driving bar's height (a compact Hand back), so the page doesn't move when the user takes the pane.
