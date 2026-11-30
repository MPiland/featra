import { memo, useContext, type MouseEvent, type ReactNode } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { httpsLink } from "@featra/work-format/prs";
import { ExternalLinkContext } from "../work/PrChip.tsx";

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
 * never widens the column. Raw HTML in the text shows as text (react-markdown never renders it), ADR 0051.
 */
const COMPONENTS: Components = {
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

/** An agent's reply as formatted text (STORY-77): headings, lists, code, links and tables, never raw markdown. */
export const AgentReply = memo(function AgentReply({ text }: { text: string }) {
  return (
    <div className="chat-msg agent md">
      <Markdown remarkPlugins={PLUGINS} components={COMPONENTS}>
        {text}
      </Markdown>
    </div>
  );
});
