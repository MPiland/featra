---
id: STORY-84
type: story
title: Attach images and files
status: Done
parent: FEAT-22
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-84-attach-images-and-files
pr: https://github.com/MPiland/featra/pull/111
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T15:39:24Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-02T18:00:00Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-03T00:43:44Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T00:43:44Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As a builder, I attach a screenshot or a file to my message with +, by pasting, or by dropping it on the composer, and the agent receives it with my message.

## Acceptance criteria

- [x] + at the left inside the composer box opens the system file picker. Pasting an image and dropping files on the composer attach them too - packages/client/test/components/attach-files.test.tsx::AC1: + at the left inside the box opens the system picker; paste and drop attach too > shows + in the box's left slot, an icon button with its name as its tooltip - packages/client/test/components/attach-files.test.tsx::AC1: + at the left inside the box opens the system picker; paste and drop attach too > opens the picker and attaches the files chosen; a cancelled picker attaches none - packages/client/test/components/attach-files.test.tsx::AC1: + at the left inside the box opens the system picker; paste and drop attach too > attaches an image pasted into the text, and leaves a paste with no files to the text - packages/client/test/components/attach-files.test.tsx::AC1: + at the left inside the box opens the system picker; paste and drop attach too > attaches files dropped on the composer, in order - packages/client/test/components/attach-files.test.tsx::AC1: + at the left inside the box opens the system picker; paste and drop attach too > offers no + where the host can't save files, and leaves paste and drop alone - packages/client/test/attachments-bridge.test.ts::attachRequests > asks by path for a dropped file on disk, and by bytes for a pasted one - apps/desktop/test/attachment-save.test.ts::saveAttachments > copies a picked file and saves pasted bytes, each into a folder of its own under the attachments - apps/desktop/test/attachment-save.test.ts::readAttachRequests: the window's requests, untrusted > refuses a list that isn't one, or is longer than a message takes - apps/desktop/test/attachment-save.test.ts::readAttachRequests: the window's requests, untrusted > refuses each bad request on its own, with why, and keeps the rest - apps/desktop/test/attachment-save-batch.test.ts::saveAttachments: a batch > refuses a bad request on its own and saves the rest - packages/client/test/components/attach-files-edges.test.tsx::attaching > keeps the files of two attaches that finish together - apps/desktop/e2e/attach-files.spec.ts::attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them
- [x] Each attachment shows as a chip above the text, with a thumbnail for images, its name, and a remove button - packages/client/test/components/attach-files.test.tsx::AC2: each attachment is a chip above the text: a thumbnail for an image, its name, and Remove > lists the chips first in the box, then the text - packages/client/test/components/attach-files.test.tsx::AC2: each attachment is a chip above the text: a thumbnail for an image, its name, and Remove > shows an image's thumbnail as saved, and a file icon for any other file - packages/client/test/components/attach-files.test.tsx::AC2: each attachment is a chip above the text: a thumbnail for an image, its name, and Remove > removes a file with its chip's Remove, and the list goes once it is empty - packages/client/test/components/attach-files-edges.test.tsx::an attached image that can't be read (the host's reader gives nothing) > shows in the composer as a file, by its name, and in the sent message too - packages/client/test/components/attach-files-edges.test.tsx::the draft's files where nothing more can be attached > still shows each, with Remove, so what Send sends is never hidden - packages/client/test/attachments-layout.test.ts::AC2: attachment chips in the composer > lays the chips out in a row that wraps, as a plain list - packages/client/test/attachments-layout.test.ts::AC2: attachment chips in the composer > cuts a long name with an ellipsis inside a chip of bounded width, its icon kept - apps/desktop/e2e/attach-files.spec.ts::attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them
- [x] On Send, images reach the agent as images and other files as files the agent can read, through the provider's own message format; nothing is sent to a model by Featra itself - packages/client/test/components/attach-files.test.tsx::AC3: Send sends the attached files with the message > turns Send on with files alone, sends their saved paths, and empties the box - packages/client/test/components/attach-files.test.tsx::AC3: Send sends the attached files with the message > puts the files back when the message is refused - packages/server/test/ws-chat-attachments.test.ts::chat.send with attached files > sends images as images and names every file for the agent to read, and the thread shows them - packages/server/test/ws-chat-attachments.test.ts::chat.send with attached files > keeps the attached files read-only in Accept edits: an edit there is refused, one in the project goes by the mode - packages/server/test/chat-files.test.ts::readFiles: an attached image too large for the agent > sends the copy scaled down to fit, named by the original's path, and the block says it went - packages/server/test/chat-files.test.ts::readFiles: an attached image too large for the agent > sends it by path alone when it has no scaled copy, or the agent takes no images - packages/server/test/chat-files.test.ts::readFiles: an attached image too large for the agent > reads whole only the images that go, sizing the rest from their start - packages/server/test/chat-files.test.ts::readFiles: the files' folders > refuses a file the sweep removed, by its name - packages/server/test/chat-files.test.ts::readFiles: the files' folders > marks each file's folder as used, so the sweep of week-old folders spares it - apps/desktop/test/image-shrink.test.ts::shrinkImage > brings the longest side down to the limit, wide or tall, keeping its shape - apps/desktop/test/image-shrink.test.ts::shrinkImage > scales it further until it fits the bytes too - apps/desktop/test/attachment-save-batch.test.ts::saveAttachments: an image larger than the agent takes > saves the original as it is and, beside it, a copy scaled down to fit, picked or pasted - packages/client/test/components/attach-files-edges.test.tsx::attaching > tells the host how large an image the chat's agent takes - packages/work-format/test/attachment-files.test.ts::the attachments block: what the agent is told of the files (AC3) > names each file, its path and whether it went as an image, after a header saying to read the rest - packages/work-format/test/attachment-files.test.ts::chat.send's params and the user event carry the files (AC3, AC4) > takes the files' paths, which may go without text - apps/desktop/e2e/attach-files.spec.ts::attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them
- [x] The sent message in the transcript shows its attachments, and an image opens larger on click - packages/client/test/components/attach-files.test.tsx::AC4: the sent message shows its attachments, and an image opens larger > lists the files under the text, and opens an image in a dialog that Escape closes - packages/server/test/ws-chat-attachments.test.ts::chat.send with attached files > shows an attached JPEG in the thread - packages/server/test/claude-transcript.test.ts::claudeHistory: a session file read back as chat events > gives a prompt sent with files as its text and its files, with annotations too, never the block as text (STORY-84) - packages/client/test/components/image-viewer.test.tsx::ImageViewer > makes the app behind it inert while open, and gives it back, focus on the thumbnail, once closed - packages/client/test/attachments-layout.test.ts::AC4: attachments in the thread > shows an image as a fixed thumbnail that says it opens larger - packages/client/test/attachments-layout.test.ts::AC4: attachments in the thread > keeps the bubble of a message with files as wide as one without, the files lined up under it - packages/client/test/attachments-layout.test.ts::AC4: attachments in the thread > fits the larger image to the window, whole - apps/desktop/e2e/attach-files.spec.ts::attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them
- [x] A file that is too large or of a kind the provider can't take is refused with a short reason, before Send - packages/client/test/components/attach-files.test.tsx::AC5: a file the provider can't take is refused with a short reason, before Send > refuses a kind it can't read, and a file over its size, and attaches the rest - packages/client/test/components/attach-files.test.tsx::AC5: a file the provider can't take is refused with a short reason, before Send > says when the host couldn't save a file - packages/client/test/components/attach-files.test.tsx::AC5: a file the provider can't take is refused with a short reason, before Send > takes no more files than a message carries - packages/work-format/test/attachment-files.test.ts::attachmentRefusal: why a provider refuses a file, before Send (AC5) > refuses a kind it doesn't list, and anything not an image, PDF or text - packages/work-format/test/attachment-files.test.ts::attachmentRefusal: why a provider refuses a file, before Send (AC5) > refuses a file over its size, saying the most it takes - packages/server/test/ws-chat-attachments.test.ts::chat.send with attached files > refuses a kind Claude can't read, and a file Featra didn't save, and sends nothing - packages/client/test/components/attach-files-edges.test.tsx::attaching > shows each refusal, even two that say the same thing - packages/work-format/test/attachment-files.test.ts::the rules, sizes and saved files as they cross the socket > keeps a name Windows reserves for a device from being one, whatever its case or extension - packages/work-format/test/attachment-files.test.ts::the rules, sizes and saved files as they cross the socket > drops format characters, so a right-to-left override can't disguise a name - packages/client/test/attachments-bridge.test.ts::attachRequests > sends only the size and start of a file larger than any provider takes - apps/desktop/test/attachment-save.test.ts::saveAttachments > doesn't save a file no provider takes, or one only sized as too large, and says which - apps/desktop/e2e/attach-files.spec.ts::attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them

## Tasks

- [x] work-format: kinds sniffed from first bytes, image sizes, the provider's rules and refusals, the attachments block, `chat.send` attachments and the user event's files
- [x] Desktop: save picked, pasted and dropped files into the data folder's attachments (one folder each, 7-day sweep); the system picker over IPC; preload reads a dropped file's path; every request checked
- [x] Server: read only saved files by real path, check the provider's rules at Send, images as image blocks and the attachments block; the agent may read the attachments folder; history reads the files back
- [x] Client: + in the box's start slot, paste and drop, chips with thumbnail, name and Remove, refusals before Send; the thread's files and the shared ImageViewer (evidence uses it too)
- [x] Unit, layout, server and e2e tests; the fake agent reads listed files at their paths; spec-changed STORY-82 e2e updated
- [x] ADR 0058, the ADR index and decisions.md
- [x] PR #111 review: images over Claude's limits scaled down in desktop main (original kept and shown, the copy sent); the attachments folder read-only through a PreToolUse hook; a thumbnail that can't be read falls back to the file chip; images sized from their start unless they go; folders touched on Send, a swept file refused by name, one sweep a batch; chips always shown; attaches merged in the updater; refusals keyed; reserved and format-character names; per-file request refusals, stat before open; images on their own row in the thread; ImageViewer makes the app inert; `api.ts`, `protocol.ts` and `chat-manager.ts` split; `fromOurWindow` shared

## Notes

Added 2026-11-30 at the user's request ("Where's our + button to add attachments?").

- Storage (ADR 0058): `<userData>/attachments/<uuid>/<name>`, the folder annotation screenshots use. Never in a project or its `.featra`.
- Limits are Claude's, declared by its adapter (`CLAUDE_ATTACHMENTS`): image, PDF and text up to 32 MB each, the Messages API's request limit; images within ADR 0049's image limits go as images, the rest are read at their path. 50 files a message is Featra's own bound.
- Spec-changed test (no assertion weakened): `apps/desktop/e2e/standard-composer.spec.ts` (STORY-82) said Send is the only button in the box and that Tab from the text reaches Send. + now fills the left slot STORY-82 kept for it: the box has two buttons, + in the start slot, and Tab reaches + before Send.
- Screenshots: `feat22-attach-composer`, `feat22-attach-thread` and `feat22-attach-image`, each with `-dark`, in the ux-screens artifacts.
- Decided (Dev Lead, PR #111): an image over Claude's limits (2000 px a side, 3.75 MB) is scaled down locally with nativeImage at save time into `<uuid>/scaled/<name>`; the original is kept and shown, the copy is sent (ADR 0058).
- Spec-changed tests from the review (no assertion weakened): `ws-chat-attachments.test.ts` expected the attachments folder in `additionalDirectories`; it is now read-only through a hook, so the test checks the hook instead. `attachment-save.test.ts` `refuses anything else` expected a null list for one bad request; each is now refused on its own, so it is split into a list-level and a per-file test. `attach-files.test.tsx` AC4 expected one list of files in the thread; images now have their own row above the rest. `attach-files.spec.ts` now pastes an image over 2000 px and expects its scaled copy beside it, and the images row above the files.
- Screenshot review S2: the bubble of a message with files wrapped short text, sized by the box that held it; the box now spans the column (regression test in `attachments-layout.test.ts`, one-line check in the e2e).
- Composer chips stay in one mixed row: every chip is one height, so a separate image row there would only add a line.
