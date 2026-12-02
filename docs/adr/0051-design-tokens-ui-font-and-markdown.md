# 0051 — Design tokens, a bundled UI font and rendered markdown in the chat

Date: 2026-11-30 · Status: proposed

## Context

STORY-77 (FEAT-21, from the design critique's P0 1, P0 2 and P2 7). The stylesheets used raw pixel values for spacing,
type and corners (about 30 font sizes and as many paddings), raw white, and a few `var()`s that were never defined
(`--muted`). The UI font was whatever the OS had, so text looked different on Windows, macOS and Linux. An agent's reply
showed its markdown as raw symbols (`##`, `**`, pipes), the transcript ran the full width of the window, and a story
session opened with its whole brief, the card and the Dev Lead's notes, as one long message.

## Decision

**Tokens.** `packages/client/src/styles/tokens.css` defines the scales after the colour palettes: spacing
(`--space-*`, a 4 px grid with 1, 2, 6, 10 and 14 px steps; 14 px is the Work grid's gap, which `work-columns.ts` also
counts), type size (`--text-xs` 11 px to `--text-xl` 20 px), line height (`--leading-*`), weight (`--weight-*`),
radius (`--radius-*`), and `--on-acc` for text on a filled colour. Every other stylesheet takes its padding, margin,
gap, font size, radius, weight and white from them. A pixel line height that sizes a box (a 28 px row) stays a length.
`packages/client/test/styles-lint.test.ts` reads the real stylesheets and fails on a raw px in those properties, a raw
white outside the colour tokens, a numeric weight or unitless line height, an outline that isn't the focus ring, and a
`var()` that no stylesheet declares.

**Focus.** One rule in `base.css` gives every focusable control `:focus-visible { outline: var(--focus-ring) }`, 2 px in
the accent. A control that draws its ring elsewhere (a segment's label, a board card's `::after`) uses the same token.

**Font.** The UI font is Inter (variable), from `@fontsource-variable/inter`, imported by `main.tsx`. Vite bundles its
woff2 files with the app, so nothing is fetched (the CSP is `default-src 'self'`) and every OS shows the same face. Inter
is under the SIL Open Font License 1.1; the licence ships in the package and is recorded here and in decisions.md. The
stack falls back to the OS font only if the bundled one fails to load. Code uses the OS monospace stack (`--font-mono`).

**Markdown.** An agent's reply renders with `react-markdown` (10) and `remark-gfm` (4), maintained, CommonMark and GFM
(tables, task lists, strikethrough), building React elements, not HTML strings. Raw HTML in the text is never rendered:
it shows as text (no `rehype-raw`). Images are not fetched; their alt text stands in. A link is a link only when it is
https (`httpsLink`, as PR chips use), and it opens in the OS browser through the host's `openExternal`, as every link in
the app does; any other link shows as its text. Single tildes are not strikethrough (`singleTilde: false`), so a path
such as `RUNNER~1` stays as written. The user's own messages stay plain text.

**Reading column.** The transcript's messages sit in one centred column of at most `--read-w` (760 px), and the composer
is the same width, so the user's messages end at the column's right edge. The log keeps a stable scrollbar gutter on
both sides so the column stays centred.

**Brief.** A story session's first message is known by the line `storyFirstMessage` starts it with
(`briefOpening` / `storyBrief` in work-format, one definition for both). The chat shows it collapsed to "Brief: STORY-N
Title" (a `<details>`), with the full text one click away.

Amended by STORY-82: the composer's box, its focus ring and the menus under it are in ADR 0052.

## Consequences

- A new style takes a token; the lint test names the file, line and property of a raw value.
- Sizes moved to the nearest step (3 → 4 px radius, 15 → 16 px type, 18 → 16 px spacing); screens changed slightly.
- The app carries about 160 kB of font files and about 100 kB of markdown code.
- A link the agent writes that isn't https can't be followed from the chat.
- The client bundle's licences (Inter, React, the markdown libraries) are not yet listed in the app's third-party
  notices, which cover the desktop's runtime packages only; that is on the roadmap.
