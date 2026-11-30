# 0049 — Send annotations: attachments on the message, screenshots as saved files, images per provider

Date: 2026-11-28 · Status: proposed (revised 2026-11-28, after the user sent STORY-76 back)

## Context

STORY-76 sends the Browser pane's annotations (ADR 0048) to a chat: by default the one tied to what the pane
previews (a story's session, or the Dev Lead's chat for a feature), or any other chat in the project the user picks.
The user checks the message before it goes. Each annotation carries a comment, captured details (address, viewport,
selector, DOM snippet, key styles, console errors, source hint) and a screenshot. Everything captured from the page is
untrusted: the page wrote it. Some agents take images and some don't, and Featra stays provider-neutral.

The first build put a text draft in the composer: a header, then each annotation's comment and a fenced block of its
details, with the screenshots as thumbnails. The user sent it back: like Codex, the annotations should be attachments
that carry the information, with nothing put in the prompt. That draft format is superseded by the one below.

The options for getting the screenshots to the agent were:

- Data URLs in the message text. They would bloat every message and transcript, and no agent reads an image that way.
- The window sends the PNG bytes over the socket. The screenshots are already in the main process, the bytes would
  cross the socket twice, and the server would have to trust bytes from the window as images.
- The main process saves each screenshot as a file when Send takes the annotations, and the message names those
  files. The server reads only files inside its own attachments folder, and each provider decides what it can take.

## Decision

**Take.** Send calls `browser:annotations-take` with the pane's key and the number its first annotation gets. The main
process runs `BrowserHandle.annotations.take()` (the list, emptied at once, so the page's markers clear as Send takes
them) and saves each screenshot with its marker drawn in, the outline and number as the page showed them, to
`<userData>/attachments/<uuid>/annotation-N.png` (`annotation-files.ts`, `screenshot-marker.ts`). It returns the list,
each screenshot the marked one, and the files in order (`null` where there is none). A key that isn't the window's own
pane takes nothing. Each take first sweeps the folders older than seven days.

**Draft.** The composer holds the user's text and, apart from it, the annotations Send put there: one chip,
"Annotations · N", in the app's chip style, with a ✕ that removes them all. Hovering or focusing the chip opens a card
(a menu surface) with a row per annotation: its screenshot thumbnail, the element's kind (heading, button, link…) as a
tag, its text, muted and shown as text, and the comment, with Edit and Delete. The chip and the card's rows work by
keyboard, and Escape closes the card. The text box stays empty for the user's words. A second Send adds to the
same chip, numbered on from the highest number in it, so no two screenshots share a name; deleting one doesn't
renumber the rest, as their screenshots already show their numbers. The window-wide store (`composer-drafts.ts`) keeps
each chat's draft until it is sent or discarded. A story session's composer is draft-only: it shows only while it holds
a draft, with Discard and no Stop. Nothing is sent until the user sends it; a refused send keeps the draft.

**Target.** `sendTarget` ties a story's preview to its latest session (from its card, else the chat list) and a
feature's to the Dev Lead chat that drafted it, else the one its stories' sessions nest under. The picker
(`sendChoices`) offers every chat in the project but subagents. It is a native `<select>`: the page's view covers any
list drawn in the window's DOM.

**Send.** `chat.send` takes optional `annotations`: each one's number, comment, screenshot path and what the page gave
(`chatSendParams`, read with `ANNOTATION_LIMITS` in `annotation-page.ts`). Text may be empty when annotations go. The server reads
each screenshot only when its real path is a PNG inside `<dataDir>/attachments` (`readAttachments`), else the send is
refused. It gives the agent three parts, in order: the user's text as typed, the screenshots it can take, and one
details block (`detailsBlock`, `annotation-details.ts`). Its header says the comments are the user's and the rest
Featra measured; the annotations follow as JSON in a fence one backtick longer than any run inside it, each with its
screenshot's file, path and whether it was attached, then what the page wrote, as below. `ProviderSession.send(text, images,
details)` carries them apart; Claude sends a text block, the image blocks, then the details as a text block
(`claude-input.ts`). An adapter that can't carry blocks appends the details after the text.

**What reaches the agent, by source.** The details are split by where each part came from, never by what it says: no
model is asked and no text is judged (`annotation-sources.ts`). What Featra measured always goes: the selector, kept
only as steps of a fixed shape (an id, a tag with `:nth-of-type`, or a `data-testid`; `measuredSelector`), the tag
and role, each read only as a short token, the box, the viewport, the page's address with its query, fragment and user
dropped (`addressOf`), and computed styles from one fixed list (`MEASURED_CSS`), each value kept only when every word
of it is a token that property can take (a keyword, a number with a CSS unit, a hex colour, or a colour or `calc`
function of numbers; `measuredStyle`). What the page wrote (the element's text and markup, the source hint, which
the page's own framework writes into its markup, and console messages) goes only when the page is the user's own dev
server: http or https on a loopback host (localhost, a name under .localhost, 127.x.x.x, [::1]), or a dev server
address Featra recognizes, where its previews always run (`isOwnDevPage`). The desktop drops a pick when the page
navigated or its frame changed while it was captured, so a pick is never sent under another page's address. The server decides it from the address the
pane navigated to, read whole by the URL parser, so look-alikes (localhost.example.com, 127.0.0.1.nip.io) are external.
That text goes after the measured fields, in its own fence under its own label (`DETAILS_COPY.pageText`). For any other
page it is left out, and one plain line says so. The thread's card shows the element's text only where it was sent.

A provider declares `images` (`ImageLimits`: count, bytes each, total bytes and longest side) when its agent takes
images. The server reads each PNG's size from its header, picks in order those that fit (`pickImages`) and reads the
bytes of only those; the rest are in the block by path, so an agent that takes none still gets the screenshots as
files. Claude takes up to 20, each within 3.75 MB and 2000 px on its longest side, 5 MB in all. The Claude API takes
5 MB per image as base64, 32 MB per request, and at most 2000 px a side once a request holds more than 20 images. Over
those, we list rather than shrink: a listed file is still there for the agent to read. 2000 px holds however many
images the history gathers. 5 MB in all is about 6.7 MB as base64, so the three fullest messages fit in one request.

**Thread.** The `user` chat event carries the annotations' summary (number, comment, kind, text, screenshot path)
beside the text. The thread shows the user's text, the screenshots as thumbnails (read through `chat.image`, which
takes only the attachments folder's PNGs) and the same chip, whose card there is read-only and has no thumbnails. Read
back from Claude's session file, a prompt's details block becomes that summary again and is never shown as text.

## Consequences

- Drafting calls no model and costs no tokens; the images cost what the agent charges for them when sent.
- The user's prompt is only what they typed. Page text reaches the agent only from the user's own dev server, inside a
  fence it can't close, under a label that calls it data, and is never shown as HTML. An agent can still be swayed by text it reads; the header and
  the fence make the boundary plain, not impossible to ignore.
- Residual risk, kept on purpose: a screenshot can show the page's text, and the selector and box are shaped by the
  page's markup, so an external page can still put words before the agent. Splitting by source narrows what an external
  page can write into the message; it doesn't make page content safe. Still shaped by an external page: the address's
  path, and the tag, role, id and `data-testid` tokens, each a short word at most. On the user's own page, console
  messages from a cross-origin frame inside it count as the page's own text. The agent's tool approvals stay the
  backstop for anything an agent is swayed into doing.
- The pattern (attachments beside the prompt, a chip with a hover card) was informed by common ADE annotation flows,
  and the visuals use the Featra design system: its tokens, chip, tag and menu styles, and STORY-75's toolbar and
  markers.
- A provider that adds image support declares `images` and builds its own content; nothing else changes.
- The screenshot files outlive the message by up to a week, so an agent can still read a path it was given, and the
  thread's thumbnails show until then.
- Claude Code owns the conversation's history, and Featra caps only each message. A session that gathers more than
  about four of the fullest image messages can pass the API's 32 MB request limit; Claude Code then reports the error
  in the chat. Screenshots of the pane are well under the caps, so this needs many large ones.
- The pane closes when Send opens the chat (STORY-74's rule); a pane that follows the chat is on the roadmap.
