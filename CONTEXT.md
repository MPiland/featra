# Featra domain language

Terms used across the code, cards and docs. Keep definitions short; link ADRs for the reasoning.

## Work hierarchy

- **Card** — one markdown file in `.featra/` describing a unit of work. Frontmatter holds fields; the body holds
  description, acceptance criteria, tasks and handoff notes.
- **Epic** — a group of related features. Shown as a collapsible header on the home view.
- **Feature** — a user-facing capability. Gets its own git branch while active.
- **Story** — a vertical slice of a feature that delivers one user-visible behavior, written as a user story
  ("As a builder, I…"). Built in its own worktree off the feature branch. Called a PBI (product backlog item) in
  Scrum and Azure DevOps; Featra says "story" because its users are often not engineers.
- **Task** — a checklist item inside a story card's body.
- **AC** (acceptance criterion) — a checklist item on a story that links the test proving it.
- **Bug** — a card for something that broke in already-merged work. A regression caused by the in-progress feature
  lives under that feature; a bug with no in-progress cause lives in the project bug list. A problem inside a story that
  is still being worked is a _task_, not a bug.

## Ownership and history

- **Owner** (owning location) — the single branch or worktree whose copy of a card is authoritative at a given time.
  Drafts/backlog → main; active feature → its feature branch; active story → its worktree; merged story → feature branch;
  merged feature → main. See [ADR 0002](docs/adr/0002-single-card-ownership.md).
- **Card pane** — the full-height pane docked beside the Work list that shows one card from its owner copy and edits
  it a field at a time. Every save goes to the owner copy, and is refused if the owner's value changed meanwhile
  (ADR 0017).
- **Stale copy** — any non-owner copy of a card. Never displayed; an uncommitted edit to it is flagged, to apply to
  the owner or discard (ADR 0016).
- **History event** — an append-only entry in a card's `history[]` (`at`, `from`, `to`, `by`) recording a status or
  scope change (`content` marks an edit to a card's text, with what changed in `to`). Burn-up charts are built from
  these.
- **Draft** — a feature an agent made with `draft_cards`: status `draft`, owned by main, uncommitted, with its stories. The user Approves it (its cards, and every story under it, are committed to main) or Rejects it (they are deleted).
  It names the chat that drafted it (`drafted-by`) and shows in Work with a **Review** badge until it is approved or
  rejected. A later call from that chat updates it in place (ADR 0021). It opens as a card pane docked in that chat,
  and the chat is named for it (ADR 0022).
- **Changes asked** — what the user asked the Dev Lead to change with "Not yet" on a feature's review screen, before
  approving it. Each reason is sent to the feature's Dev Lead chat and logged on the feature card (`changes-asked`); the
  round ends when the Dev Lead marks it handled with `mark_changes_handled` (its reply shows) or the user dismisses it.
  It never blocks Approve (ADR 0042).

## Progress

- **Stage** — a story's position in the project's workflow (default: New, Ready, In Progress, In Review, Acceptance,
  Done). Each stage maps to a **stage category**: not started, active, done.
- **Scope baseline** — the moment the feature goes in progress (Start feature), read from its history; never stored
  (ADR 0038). Items that join the feature after it are **added scope**; stories added before it are planned.
- **Origin** — why a card exists: `planned`, `added` (after the baseline) or `bug`.
- **Burn-up** — chart of a feature's total scope and done count over time, in its feature progress pane: from the
  scope baseline, one point per local day and a last point for now, counting stories (bugs as added scope) or tasks, as
  the progress setting says. Uncommitted changes count. Featra does not forecast (ADR 0039).
- **Feature progress pane** — one feature's progress docked on the right, from its row of the live Work list: counts
  and bar, added scope, open bugs, its branch, and each story's stage, criteria, tasks and PR. It opens from
  **Feature progress** in the header of a chat that leads the feature (its Dev Lead: the chat that drafted it, or that
  started one of its story sessions) and from the progress icon on the feature's row in Work. One pane is docked at a time:
  it and the card pane replace each other.
- **Stage board** — Work's other layout: one column per stage, New through Done, each with its count, holding the
  stories and bugs of all features or of one. Read-only: a card opens its card pane, and its stage changes only through
  agents, merges and the card pane. List or Board is remembered per project, for the user only.
- **Evidence file** — a file an agent attached to one criterion (a screenshot, a log), kept in the story's evidence
  folder `.featra/evidence/FEAT-N/STORY-M/` and linked from the criterion's line. The card pane and the review screen
  show it beside the criterion: a screenshot as a thumbnail, anything else as a link (ADR 0043). Not the same as a
  story's **evidence state**.
- **Proof** — how a project's stories show they work beside their tests: screenshots, Preview, both or neither. A
  project setting, asked once when its first feature is shaped and changed in Settings > Project (ADR 0044).
- **Dev server** — the project's own server for its pages, started by Featra in a story's worktree with the command
  the user confirmed. One per story, reused; it serves captured screenshots and **Preview**, the window that opens it.
- **Browser pane** — a pane docked in the main window beside a card or chat, showing a story's or feature's dev
  server, or any web address, as a device of the user's choice. Closing it stops the dev server it started.
- **Changes pane** — a pane beside a chat with the files its folder changed and a chosen file's lines: a story's since it
  left its feature's branch, or as merged; for any other chat, what isn't committed in the project folder (ADR 0078).
- **Line comment** — the user's comment on one or more lines in the Changes pane, kept with the code it was made on.
  Line comments collect in the chat's composer as one "Comments · N" chip and go with the user's message (ADR 0079).
- **Annotation** — a comment on an element, several elements or a region of the Browser pane's page, with what Annotate
  captured there: a screenshot, the viewport, the address, selectors, DOM snippets, styles, console errors and a source-file
  hint. Numbered on the page by a marker. Unsent ones last until the pane closes (ADR 0048).
- **Send** — the Browser pane's annotations put in a chat's composer as one "Annotations · N" chip, beside the user's
  text and never in it, by default in the chat tied to what the pane previews. Sent, they go as each marked screenshot
  (or, for an agent that takes no images, its file) and a details block: what Featra measured, and what the page wrote
  only when it is the user's own dev server (ADR 0049).
- **Browser tools** — the Featra MCP's tools by which an agent opens, reads, clicks, types in, screenshots and reads the
  console of the Browser pane the user sees. Off by default; on per project or per chat. The agent opens the user's dev
  server and hosts the user allowed; any other host is asked first (ADR 0050).
- **Hand back** — what gives the Browser pane back to the agent after the user's own input in it paused the agent.
- **Evidence state** — what is actually known about a story:
  - **Reported** — an agent said so (ticked a task, moved a stage).
  - **Verified** — the PR's CI checks passed.
  - **Proven** — the AC's linked test passed.
  - **Accepted** — the user signed off.
- **Evidence ladder** — the four evidence states in order, as a card shows them: a stepper under the card's title and
  pips before a story's title in Work. The level is the highest step marked, and the ladder is cumulative: every step up to it is held (ADR 0054).
- **Standing** — where one criterion stands: **proven** (its linked test passed), **reported** (ticked, with no
  passing test: a claim) or **open**.
- **Gap** — a step a story or bug in review doesn't hold yet: one sentence on what's missing, and the action that
  supplies it when there is one (Run checks, Create PR, Accept, Send back).
- **Status tone** — the one colour a kind of status is drawn in: done, review, active, attention, failed, idle or
  cancelled. Each tone means one thing and has its own colour, set only in `tones.css`.

## Projects

- **Project** — a folder Featra works in, normally holding `.featra/`. Featra keeps a list of known projects; one is
  current, and Work, the chat list and Project settings follow it.
- **Project switcher** — the control at the top of the sidebar that lists known projects and offers New Project…, Open
  Folder… and Project Settings….
- **Featra init** — setting a git repository up for Featra: creating `.featra/config.yaml`, `CONTEXT.md`, `docs/adr/`,
  `decisions.md` and `open-questions.md` where they are missing. It never overwrites a file and never creates or edits
  agent instructions.
- **Project setup** — the one screen in Work that sets a project up in one pass: `git init` if needed, Featra init, the
  knowledge files the user picks, a starter `.gitignore` when there is none, and the project's workflow settings.
  Shown for a project that isn't set up; reopened from Project settings.
- **Changelog** — `CHANGELOG.md`: what each release added, changed, fixed or removed, in plain words, with no card
  titles, ids or PR numbers. New changes go under **Unreleased**; cutting a release moves them under its version and
  date. Featra's release notes are built from it (ADR 0060).
- **Local server** — the Node process the app starts beside itself, on 127.0.0.1 only, that does the project work
  (git, files, later the index). The UI reaches it through `FeatraBridge` (ADRs 0012, 0015).

## Agents

- **Session** — one running agent conversation inside Featra (e.g. a Claude Code session via the Agent SDK).
- **Role preset** — an editable prompt template plus agent, model and reasoning choice: Researcher, Analyst/Refiner,
  Dev Lead, Developer, QA, Tester.
- **Role** — what a chat starts from: a prompt appended to the agent's own, a model, an effort and a permission mode.
  The six built-in roles are the role presets; all start in Ask.
- **UAT** — user acceptance testing, a project setting (`uat`). With it on, a feature whose stories are all finished
  **waits at UAT** instead of merging to main. A **Tester** chat writes its **scenarios** (title, steps, expected result,
  the story it comes from) from the feature's and stories' criteria, not the code; they are kept on the feature's card.
- **Chat** — a conversation with one agent, started from a role in a project. Its transcript is an event log; a
  **tool row** is one tool call in it, collapsed to the tool and a short summary. Featra keeps a chat's row and its
  provider **session** id in the app's data; the transcript stays in the provider's own session, so a **restored**
  chat reads it back when opened and goes on in the same session. A chat whose session is gone says so.
- **Ask** — the permission mode where every tool that needs approval asks first: the call waits in the chat until the
  user answers **Allow**, **Allow for this chat** or **Deny** (with an optional reason the agent is sent). Allow for
  this chat lasts while the chat's agent runs: a shell command by its exact command, any other tool by its name.
- **Composer controls** — Role, Model, Effort and Mode, picked from the composer. Each choice has a value, the
  provider's own name that a turn starts with, and a label the composer shows in sentence case ("Opus", "Ask"); the
  provider's adapter owns both, and a name with no label shows as it is. A change applies from the next turn. Full access
  is offered only to a chat that started in it. They sit in one small row under the composer's box: the **model menu**
  (the model and the effort level together, "Opus · High"), Mode, Role and the context meter (STORY-82).
- **Context meter** — the tokens a chat uses of its model's window, read from the session's own events (no extra
  tokens). Without a window from the provider it shows the tokens alone; hidden until the first turn reports usage.
- **Approval** — a tool request the chat waits on; the chat shows the waiting dot. One left unanswered (Stop, the chat
  closing, a restart) is cancelled, never denied.
- **Question** — the agent asks the user to choose in the middle of a turn (Claude's AskUserQuestion): a card on the
  call's row with each question's options (several at once where the agent allows it) and an **Other** field. The chat
  shows the waiting dot until it is answered; the answers go back as the tool's result and the same turn goes on. An
  answered card collapses to the chosen answers.
- **Stopped** — a story whose agent the user stopped: a mark on its Work row and its session, derived from the last
  `stopped` event in the card's history. Stop ends the running turn and keeps the story's stage and worktree; **Resume**
  goes on in the same session and clears the mark. A stopped session doesn't count toward the running-sessions cap.
- **Held** — a started story the user holds back from auto-merge with **Hold**, a toggle on its card pane and Work row shown
  while auto-merge is on. Derived from the last `held` event in the card's history. A held story never merges on its
  own; Merge by hand still works. Turning Hold off lets a Verified and Proven story merge on its own.
- **Story session view** — a story's session is read-only: the live transcript (with the agent's thinking, where the
  provider shows it) and no composer.
- **Subagent** — an agent a session spawns for itself (Claude's Agent tool). It shows as a read-only chat nested under
  that session, with its live transcript, and exists only while the session does. **Stop** ends just that subagent, only
  for a Claude background subagent; otherwise no Stop shows. What a subagent asks (a tool approval, a question) is
  answered in its session's chat, labelled with the subagent. Not a story session: Featra does not run it.
- **Notice** — a short message Featra writes into the Dev Lead's chat when a story session ends a turn, stops, fails or
  asks a question: written by the app (no model call), labelled as not from the user, and delivered together when the Dev
  Lead is busy. The **Dev Lead of a story** is the chat that spawned it; it answers with `message_session`, which is
  refused for a Stopped story.
- **Orchestrator** — a session using the Dev Lead role. Shapes features with the user, drafts cards, spawns story
  sessions, reviews and merges.
- **Agent instructions** — the user's own `CLAUDE.md` / `AGENTS.md`. Featra never edits them. Not the same as project
  knowledge (this file, ADRs, decisions).
