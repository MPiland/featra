# 0058 — Attachments in the composer

Date: 2026-12-02 · Status: proposed

Builds on ADR 0049 (annotation screenshots saved in the data folder), ADR 0052 (the standard composer and its slots)
and ADR 0053 (one set of controls).

## Context

STORY-84 lets the user attach images and files to a chat message: with + at the left inside the composer box, by
pasting, or by dropping files on the composer. The agent must get an image as an image and any other file as a file it
can read, in its provider's own message format. Featra never sends anything to a model itself. A file the provider
can't take is refused before Send, with a short reason.

The window is not trusted with paths or with the disk. Attachments must never be written into the user's repo or its
`.featra` folder. Featra must never read anything outside the files the user gave it.

## Decision

- **Stored in the data folder, as screenshots are.** The desktop saves each attached file into
  `<userData>/attachments/<uuid>/<safe name>`: one folder per file, under its own name, cleaned by `safeFileName`. This
  is the folder ADR 0049's screenshots use, so its 7-day sweep applies. Nothing is written into a project. A picked or
  dropped file is copied, never moved.
- **The window never names a path.** + asks main to open the system file picker (`attachments:pick`). A dropped
  file's path is read by preload from the File itself (`webUtils.getPathForFile`). A pasted file has no path, so its
  bytes are sent instead. A file larger than Featra keeps sends only its size and first bytes, so it can be refused
  with a reason without being read whole. Main checks every request (`readAttachRequests`) and answers only Featra's
  own windows (`fromOurWindow`). A bad request is refused on its own, by its name, and the rest are saved. A picked
  path is opened only once `stat` says it is a regular file. The week-old folders are swept once for each batch.
- **Kinds come from the file's first bytes.** `sniffKind` reads PNG, JPEG, GIF, WebP, PDF, and text (no NUL in the
  first 8 KB). Anything else is `other`. The desktop doesn't save a kind no provider reads, or a file over 32 MB
  (`savable`). The composer then refuses it with its provider's reason. 32 MB is Featra's own bound on a file it keeps
  (`FEATRA_FILE_MAX_BYTES`), not any provider's; each provider's limit for each kind comes from its rules.
- **Limits are the provider's, declared by its adapter.** A provider states what it takes
  (`AttachmentRules`: a byte limit for each kind it reads). The chat's controls carry those rules to the composer,
  which checks each file before Send. The server checks again at Send. Claude's rules (`CLAUDE_ATTACHMENTS`):
  - image, PDF and text, each up to 32 MB. 32 MB is the Messages API's request limit. Claude Code's Read tool reads
    PDFs in page ranges and text in line ranges, so no smaller limit applies.
  - nothing else. Read takes only those kinds.
  - images go as image blocks within `CLAUDE_IMAGES` (ADR 0049's API limits: 3.75 MB saved, 5 MB as base64, 2000 px a
    side once a request carries more than 20 images, 20 images a message). The rules carry that fit (`image`:
    2000 px a side, 3.75 MB) so a larger image can be scaled down for it.
  - a message takes up to 50 files (`ATTACHMENT_LIMITS.count`), Featra's own bound on one request.
- **A larger image is scaled down on the user's machine (the user's decision, 2026-12-02).** The composer passes its
  chat's image fit with each pick or add. When an image is over it, on either side or in bytes, the desktop saves a
  copy scaled down to fit beside the original, in `<uuid>/scaled/<same name>` (`shrinkImage`). The longest side comes
  down to the fit's; the copy is a PNG when that fits the bytes, else a JPEG at quality 85 or 70, and it is scaled a
  further quarter at a time until it fits. It uses Electron's own codec (`nativeImage`), so there is no new dependency,
  no network and no tokens. The server sends the scaled copy as the image, named by the original's path. The thread
  and the attachments block keep the original's path, so the user sees what they attached. An image the codec can't
  read, or can't bring within the fit, is still read at its path. The server sizes an image from its first 256 KB and
  reads whole only the images it sends.
- **Sent in the provider's own format, through a provider-neutral seam.** `chat.send` takes the attached paths. The
  server reads only files inside the attachments folder, by real path (`openInside`). The provider gets the images it
  takes and one text block (`ImageAttachment[]` plus text, as for annotations). That text block holds the attachments
  block, then the annotations' details block. The attachments block (`ATTACHMENTS_BLOCK_HEADER` plus fenced JSON)
  names each file, its path, its kind and whether it went as an image. The agent reads every other file at its path
  with its own tools. The session may read the attachments folder, and never change it (`SessionOptions.readable`).
  For Claude this is a PreToolUse hook, not `additionalDirectories`, which would also let the agent write there in
  Accept edits: Read, Glob and Grep inside the folder are allowed, and Write, Edit, MultiEdit and NotebookEdit there
  are denied with a short reason (`attachmentsHooks`). Anything else asks as usual.
- **A file the sweep may take is kept while it is used.** Send touches each sent file's folder, so a draft or a
  queued turn's files aren't swept a week after they were attached. A file already swept is refused at Send by its
  name: "notes.md is no longer available. Remove it and attach it again."
- **The thread shows them, now and after a restart.** The user event carries the files (`attachments`). A resumed
  session reads them back from the attachments block in Claude's own history, never as text. An image is a thumbnail
  that opens larger in the shared Dialog (`ImageViewer`, also used by evidence). Escape closes it and focus returns to
  the thumbnail.
- **Composer.** + is a ghost Button in the box's start slot. Chips sit above the text, inside the box. Each shows a
  thumbnail or a file icon, the name with an ellipsis, and Remove. Refusals show as a short alert above the box until
  the next attach or Send. The draft keeps its files, in the window's drafts store, as it keeps its text. Its chips
  show even where no more can be attached. An image whose thumbnail can't be read shows a file icon instead.
- **Thread.** A message's images sit on a row of their own, above its other files, both at the message's end. The
  bubble keeps the width a message without files has: the files never size it. An image that can't be read any more shows as a file chip by its name. While the image viewer is open, the app behind
  it is inert.

## Consequences

- A larger image goes as a scaled copy, so the agent sees less detail than the original has. It can still read the
  original at its path.
- Each scaled image is saved twice for its week.
- A provider added later declares its own rules. A provider with no rules gets no + (`chat.controls` carries none),
  and the server refuses attachments for it.
- An attached file lives for a week. A chat older than that shows the file's name, but its thumbnail is gone.
- The attachments folder is readable, never writable, by every agent Featra runs. It holds only files the user attached
  and the screenshots they sent.
