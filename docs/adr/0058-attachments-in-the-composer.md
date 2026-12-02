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
  bytes are sent instead. A file larger than any provider takes sends only its size and first bytes, so it can be
  refused with a reason without being read whole. Main checks every request (`readAttachRequests`) and answers only
  Featra's own windows.
- **Kinds come from the file's first bytes.** `sniffKind` reads PNG, JPEG, GIF, WebP, PDF, and text (no NUL in the
  first 8 KB). Anything else is `other`. The desktop doesn't save a kind no provider reads, or a file over 32 MB
  (`savable`). The composer then refuses it with its provider's reason.
- **Limits are the provider's, declared by its adapter.** A provider states what it takes
  (`AttachmentRules`: a byte limit for each kind it reads). The chat's controls carry those rules to the composer,
  which checks each file before Send. The server checks again at Send. Claude's rules (`CLAUDE_ATTACHMENTS`):
  - image, PDF and text, each up to 32 MB. 32 MB is the Messages API's request limit. Claude Code's Read tool reads
    PDFs in page ranges and text in line ranges, so no smaller limit applies.
  - nothing else. Read takes only those kinds.
  - images go as image blocks within `CLAUDE_IMAGES` (ADR 0049's API limits: 3.75 MB saved, 5 MB as base64, 2000 px a
    side once a request carries more than 20 images, 20 images a message). A larger image is read at its path instead.
  - a message takes up to 50 files (`ATTACHMENT_LIMITS.count`), Featra's own bound on one request.
- **Sent in the provider's own format, through a provider-neutral seam.** `chat.send` takes the attached paths. The
  server reads only files inside the attachments folder, by real path (`openInside`). The provider gets the images it
  takes and one text block (`ImageAttachment[]` plus text, as for annotations). That text block holds the attachments
  block, then the annotations' details block. The attachments block (`ATTACHMENTS_BLOCK_HEADER` plus fenced JSON)
  names each file, its path, its kind and whether it went as an image. The agent reads every other file at its path
  with its own tools. The session may read the attachments folder (`SessionOptions.readable`, Claude's
  `additionalDirectories`), named by its real path as the files are.
- **The thread shows them, now and after a restart.** The user event carries the files (`attachments`). A resumed
  session reads them back from the attachments block in Claude's own history, never as text. An image is a thumbnail
  that opens larger in the shared Dialog (`ImageViewer`, also used by evidence). Escape closes it and focus returns to
  the thumbnail.
- **Composer.** + is a ghost Button in the box's start slot. Chips sit above the text, inside the box. Each shows a
  thumbnail or a file icon, the name with an ellipsis, and Remove. Refusals show as a short alert above the box until
  the next attach or Send. The draft keeps its files, in the window's drafts store, as it keeps its text.

## Consequences

- A larger image is read by the agent at its path instead of being downscaled. Downscaling would need an image
  library in the desktop. Whether to add one is an open question for the Dev Lead.
- A provider added later declares its own rules. A provider with no rules gets no + (`chat.controls` carries none),
  and the server refuses attachments for it.
- An attached file lives for a week. A chat older than that shows the file's name, but its thumbnail is gone.
- The attachments folder is readable by every agent Featra runs. It holds only files the user attached and the
  screenshots they sent.
