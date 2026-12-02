import { memo, useContext, type MouseEvent, type ReactNode } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { shownText } from "@featra/work-format/hidden-detail";
import { httpsLink } from "@featra/work-format/prs";
import { ExternalLinkContext } from "../external-link.ts";
import { MoreDetails } from "../MoreDetails.tsx";

/** A link in a reply: an https one opens in the OS browser, as every link in the app does; any other is its text. */
function ReplyLink({ href, children }: { href?: string; children?: ReactNode }) {
  const openExternal = useContext(ExternalLinkContext);
  const link = httpsLink(href);
  if (!link) return <span>{children}</span>;
  const open = (e: MouseEvent) => {
    e.preventDefault();
    openExternal(link);
  };
  return (
    <a href={link} title={link} onClick={open}>
      {children}
    </a>
  );
}

/**
 * How a reply's parts show. Images are never fetched: the alt text stands in. A table scrolls on its own, so a wide one
 * never widens the column. Raw HTML in the text shows as text (react-markdown never renders it), ADR 0051. A reply's
 * headings sit under the page's own: # is an h3, and ###### and the levels above it are h6.
 */
const COMPONENTS: Components = {
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
  h6: ({ children }) => <h6>{children}</h6>,
  a: ({ href, children }) => <ReplyLink href={href}>{children}</ReplyLink>,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  ),
};

/** `~one~` is not strikethrough: agents write paths such as RUNNER~1, and only `~~two~~` is meant. */
const PLUGINS: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

/**
 * An agent's reply as formatted text (STORY-77): headings, lists, code, links and tables, never raw markdown. Front
 * matter, session ids and temp or worktree paths are left out of it, with the reply as written under Details (STORY-81).
 */
export const AgentReply = memo(function AgentReply({ text }: { text: string }) {
  const shown = shownText(text);
  return (
    <div className="chat-msg agent md">
      <Markdown remarkPlugins={PLUGINS} components={COMPONENTS}>
        {shown.text}
      </Markdown>
      {shown.hidden && <MoreDetails text={text} />}
    </div>
  );
});
