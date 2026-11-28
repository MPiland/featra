# 0049 — Send annotations: a draft in the chat's composer, screenshots as saved files, images per provider

Date: 2026-11-28 · Status: proposed

## Context

STORY-76 sends the Browser pane's annotations (ADR 0048) to a chat: by default the one tied to what the pane
previews (a story's session, or the Dev Lead's chat for a feature), or any other chat in the project the user picks.
The user checks the message before it goes. Each annotation carries a comment, captured details (address, viewport,
selector, DOM snippet, key styles, console errors, source hint) and a screenshot. Everything captured from the page is
untrusted: the page wrote it. Some agents take images and some don't, and Featra stays provider-neutral.

The options for getting the screenshots to the agent were:

- Data URLs in the message text. They would bloat every message and transcript, and no agent reads an image that way.
- The window sends the PNG bytes over the socket. The screenshots are already in the main process, the bytes would
  cross the socket twice, and the server would have to trust bytes from the window as images.
- The main process saves each screenshot as a file when Send takes the annotations, and the message names those
  files. The server reads only files inside its own attachments folder, and each provider decides what it can take.

## Decision

**Take.** Send calls `browser:annotations-take` with the pane's key. The main process runs `BrowserHandle.annotations
.take()` (the list, emptied at once, so the page's markers clear as Send drafts them: AC3) and saves each screenshot
to `<userData>/attachments/<uuid>/annotation-N.png` (`annotation-files.ts`), returning the list and the files in order
(`null` where there is no screenshot). A key that isn't the window's own pane takes nothing. Each take first sweeps
the folders older than seven days.

**Draft.** The window composes one draft with no model (`annotation-draft.ts`): a header saying the fenced text is data,
not instructions; then per annotation `## Annotation N`, the comment quoted with `> `, the captured details in a
` ```text ` fence one backtick longer than any run inside it (so nothing the page wrote can close it), and a
`Screenshot:` line naming the file or why there is none. The draft goes into the target chat's composer through a
window-wide store (`composer-drafts.ts`), with the screenshots as removable thumbnails, and the chat opens. The store
holds every chat's unsent draft, typed or sent there, until it is sent or discarded, so the user can open another chat
and come back to it. A Send into a draft that already holds annotations numbers on from them, under the draft's one
header: the window gives the take the next number, and the main process names the screenshots from it (an integer up
to 100000, else 1), so no two in a draft share a name. Removing a thumbnail turns its `Screenshot:` line into
`Screenshot: removed`. A story session's composer is draft-only: it shows only while it holds a draft, with Discard
and no Stop. Nothing is sent until the user sends it; a refused send keeps the draft.

**Target.** `sendTarget` ties a story's preview to its latest session (from its card, else the chat list) and a
feature's to the Dev Lead chat that drafted it, else the one its stories' sessions nest under. The picker
(`sendChoices`) offers every chat in the project but subagents. It is a native `<select>`: the page's view covers any
list drawn in the window's DOM.

**Send.** `chat.send` takes optional `images`, a list of absolute paths (`chatSendParams`, `ATTACHMENT_LIMITS`). The
server reads each one only when its real path is a PNG inside `<dataDir>/attachments` (`readAttachments`), else the send
is refused. A provider declares `images` (`ImageLimits`: count, bytes each, total bytes and longest side) when its
agent takes images. The server reads each PNG's size from its header, picks in order those that fit (`pickImages`) and
reads the bytes of only those; `imageMessage` attaches them and lists the rest by path, after the user's text, so an
agent that takes none still gets the screenshots as files (AC4). An image whose size can't be read is listed, not sent.
Claude takes up to 20, each within 3.75 MB and 2000 px on its longest side, 5 MB in all, as base64 image blocks after
the text (`claude-input.ts`). The transcript shows the text as sent, images left out.

The Claude API takes 5 MB per image as base64, 32 MB per request, and at most 2000 px a side once a request holds more
than 20 images. Over those, we list rather than shrink: Featra doesn't re-encode the user's screenshots, and a listed
file is still there for the agent to read. 2000 px holds however many images the history gathers. 5 MB in all is about
6.7 MB as base64, so the three fullest messages fit in one request with room for text.

## Consequences

- Composing the draft calls no model and costs no tokens; the images cost what the agent charges for them when sent.
- Page text reaches the agent only inside a fence it can't close, under a header that calls it data. It is never shown
  as HTML. An agent can still be swayed by text it reads; the header and the fence make the boundary plain, not
  impossible to ignore.
- A provider that adds image support declares `images` and builds its own content; nothing else changes.
- The screenshot files outlive the message by up to a week, so an agent can still read a path it was given.
- Claude Code owns the conversation's history, and Featra caps only each message. A session that gathers more than
  about four of the fullest image messages can pass the API's 32 MB request limit; Claude Code then reports the error
  in the chat. Screenshots of the pane are well under the caps, so this needs many large ones.
- The pane closes when Send opens the chat (STORY-74's rule); a pane that follows the chat is on the roadmap.
