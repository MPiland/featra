/** GitHub's releases.atom, as the update service tests serve it from a local server (STORY-89, BUG-57, STORY-92). */
const entry = (tag: string) =>
  `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>` +
  `<link rel="alternate" type="text/html" href="https://github.com/MPiland/featra/releases/tag/${tag}"/></entry>`;

/** A feed listing `tags`, newest first as GitHub lists them. */
export const atom = (...tags: string[]) => `<?xml version="1.0"?><feed>${tags.map(entry).join("")}</feed>`;
