---
id: STORY-40
type: story
title: Agents drive the in-app browser
status: In Review
parent: FEAT-10
order: 4
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: claude/story-40-agents-drive-the-browser
pr: https://github.com/MPiland/featra/pull/99
created: 2026-11-05T23:42:12Z
history:
  - at: 2026-11-05T23:42:12Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T03:06:15Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-11-30T04:57:31Z
    field: status
    from: In Progress
    to: In Review
    by: developer
---

## Description

As a builder, I let an agent open, read and use the same in-app browser pane I see, so it can check its own UI work, and I can watch or take over.

## Acceptance criteria

- [x] Featra exposes browser tools over MCP (open a URL, read page text and the accessibility tree, click, type, screenshot, console messages), usable by any MCP-capable agent (test: packages/mcp/test/browser-tools.test.ts::browser tools: calls > opens the project's dev server without asking, and says where the page is; packages/mcp/test/browser-tools.test.ts::browser tools: calls > returns what the page says fenced and labelled as untrusted page content; packages/mcp/test/browser-tools.test.ts::browser tools: calls > gives a screenshot as an image; packages/mcp/test/browser-tools.test.ts::browser tools: calls > refuses an element given both ways, and an address with a user name in it, before the pane is asked; packages/work-format/test/browser-agent.test.ts::parseBrowserCall > reads each action as an agent gives it; packages/work-format/test/browser-agent.test.ts::parseBrowserCall > refuses what it can't act on; packages/work-format/test/browser-agent.test.ts::what the agent is told > fences page content under the untrusted label, with a fence the page can't close; packages/server/test/host-browser.test.ts::asking the host to drive the pane > numbers each ask, and settles each with the host's own answer; apps/desktop/test/agent-page.test.ts::agent browser: reading > reads the page's text in Featra's own world, never the page's; apps/desktop/test/agent-page.test.ts::agent browser: reading > reads the accessibility tree, whose refs the next click uses; apps/desktop/test/agent-page.test.ts::agent browser: reading > refuses a ref the last tree didn't give, or one from a document since replaced; apps/desktop/test/agent-page.test.ts::agent browser: reading > answers changed when the page loads another document while it reads; apps/desktop/test/agent-page.test.ts::agent browser: typing, the console and screenshots > types into the element, replacing what it held, and presses Enter when asked to submit; apps/desktop/test/agent-page.test.ts::agent browser: typing, the console and screenshots > keeps the console messages since the page loaded, the last ones, with their levels; apps/desktop/test/agent-page.test.ts::agent browser: typing, the console and screenshots > gives a screenshot of what the pane shows; apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host)
- [x] The tools are off by default and switched on per project or per chat, so they cost no context tokens unless enabled (test: packages/mcp/test/browser-tools.test.ts::browser tools: on and off > lists none of them while they are off, and refuses a call to one; packages/mcp/test/browser-tools.test.ts::browser tools: on and off > lists them when the project has them on; packages/mcp/test/browser-tools.test.ts::browser tools: on and off > switched on for the chat, tells the agent its tools changed and lists them; switched off, drops them; packages/mcp/test/browser-tools.test.ts::browser tools: on and off > a chat switched off stays off when its project has them on; packages/client/test/components/browser-agent.test.tsx::AC2: browser tools are off by default, and switch on per project > is off by default, and on for the project writes `browserTools: true` to its config; packages/client/test/components/browser-agent.test.tsx::AC2: and per chat, from its header > starts as the project's setting says, and switching it holds for the chat; packages/client/test/components/browser-agent.test.tsx::AC2: and per chat, from its header > is pressed in a project that has them on; packages/client/test/components/browser-agent.test.tsx::AC2: and per chat, from its header > says why when the switch fails, and stays as it was; apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host)
- [x] The agent drives the browser pane the user sees; the user can watch, and any user input in the pane pauses the agent until the user hands it back (test: apps/desktop/test/agent-browser.test.ts::agent browser: which pane > drives the project's open pane, and tells the window the agent is using it; apps/desktop/test/agent-browser.test.ts::agent browser: which pane > won't drive another project's pane; apps/desktop/test/agent-browser.test.ts::agent browser: which pane > with no pane open, asks the window to open one on the chat's story, and drives it once it opens; apps/desktop/test/agent-browser.test.ts::agent browser: which pane > with no pane open and no story to open it on, says so; apps/desktop/test/agent-browser.test.ts::agent browser: which pane > says the pane isn't open when the window doesn't open it in time; apps/desktop/test/agent-browser.test.ts::agent browser: the user takes the pane > a click, key, wheel or touch in the page pauses the agent; moving the mouse doesn't; apps/desktop/test/agent-browser.test.ts::agent browser: the user takes the pane > while paused, a call answers paused and does nothing; handed back, the agent goes on; apps/desktop/test/agent-browser.test.ts::agent browser: the user takes the pane > the address bar, back, forward or reload pause it too; before the agent drives, nothing pauses; apps/desktop/test/agent-browser.test.ts::agent browser: the user takes the pane > the agent's own clicks and keys don't pause it; packages/mcp/test/browser-tools.test.ts::browser tools: calls > while the user has the pane, says it is paused, not an error; packages/client/test/components/browser-agent.test.tsx::AC3: the pane shows the agent driving it > says the agent is using the browser while it drives, and nothing once it stops; packages/client/test/components/browser-agent.test.tsx::AC3: the pane shows the agent driving it > says the agent is paused once the user has the pane, and Hand back gives it back; packages/client/test/components/browser-agent.test.tsx::AC3: the pane shows the agent driving it > an agent's page is its own: the dev server coming up doesn't navigate away from it; packages/client/test/components/browser-agent.test.tsx::AC3: the pane's own controls take it from the agent > the address bar, back, forward and reload each tell the host the user took the pane first; packages/client/test/components/browser-agent.test.tsx::AC3: opening a URL with the pane closed opens it > opens the project's pane on the story the agent asks for; packages/client/test/components/browser-agent.test.tsx::AC3: opening a URL with the pane closed opens it > leaves a pane already open as it is; apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host)
- [x] Only local hosts and hosts the user allowed are opened; other sites ask the user first (test: packages/work-format/test/browser-hosts.test.ts::webHost > is the host the URL parser reads, lower case, with a port only when it isn't the scheme's default; packages/work-format/test/browser-hosts.test.ts::webHost > is null for an address an agent may never open: another scheme, a user or password, or no address; packages/work-format/test/browser-hosts.test.ts::agentMayOpen > opens the user's own dev server, on any port and loopback form, without asking; packages/work-format/test/browser-hosts.test.ts::agentMayOpen > treats look-alikes as other hosts; packages/work-format/test/browser-hosts.test.ts::agentMayOpen > opens a host the user allowed, with that port only; packages/work-format/test/browser-hosts.test.ts::the allow-host question > asks about the host with three answers; packages/work-format/test/browser-hosts.test.ts::the allow-host question > reads the answer, and no for anything else; packages/mcp/test/browser-tools.test.ts::browser tools: hosts the user allows > asks before another host; Don't allow tells the agent no and the pane isn't asked; packages/mcp/test/browser-tools.test.ts::browser tools: hosts the user allows > Allow once lets this call go there, and the next call asks again; packages/mcp/test/browser-tools.test.ts::browser tools: hosts the user allows > Always allow keeps the host for the project, with its port, so it isn't asked again; packages/mcp/test/browser-tools.test.ts::browser tools: hosts the user allows > a redirect to a host not allowed is asked about, and the pane goes only if the user allows it; packages/mcp/test/browser-tools.test.ts::browser tools: hosts the user allows > a redirect the user doesn't allow leaves the pane where it was and tells the agent no; apps/desktop/test/agent-browser.test.ts::agent browser: where the page may go > opens only what the server allowed, by the address itself; apps/desktop/test/agent-browser.test.ts::agent browser: where the page may go > stops a redirect to a host not allowed and answers it as blocked; apps/desktop/test/agent-browser.test.ts::agent browser: where the page may go > stops a link the page follows to a host not allowed, and says so with the click's answer; apps/desktop/test/agent-browser.test.ts::agent browser: where the page may go > leaves a subframe's navigation, and the user's own while the agent is paused, to the pane; apps/desktop/e2e/agent-browser.spec.ts::Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host)

## Tasks

- [x] Browser calls, outcomes, the untrusted fence and the host rule in work-format (`browser-agent.ts`, `browser-hosts.ts`)
- [x] Six browser tools on the Featra MCP, listed only when on, with `tools/list_changed`
- [x] Server: the per-project and per-chat switches and allowed hosts in `<dataDir>/browser-agent.json`; the allow-host question; the host IPC (`browser` / `browsed`)
- [x] Desktop: the driver over CDP in an isolated world, refs by backend node id, the navigation guard, pause on user input
- [x] Client: the agent bar with Hand back, the pane's own controls take it, an agent's open opens the pane; Settings and the chat header switch
- [x] E2E journey and screenshots: feat10-agent-switch, feat10-agent-driving, feat10-agent-paused, feat10-agent-allow-host
- [x] ADR 0050, decisions.md, CONTEXT.md

## Notes

- ADR 0050 records the design. Host rule: `isOwnDevPage` plus hosts allowed with their port; redirects and links a click follows are stopped in the desktop (`will-navigate`, `will-redirect`) and asked about.
- Spec change: the MCP's default tool list (`packages/mcp/test/stdio.test.ts`) no longer has the browser tools, as they are off by default.