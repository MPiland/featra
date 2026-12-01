import type { ReactNode, Ref } from "react";

export interface PageProps {
  /** On the page itself, the part that scrolls: an area's own class and its `data-view`. */
  className?: string;
  /** On the page's content, after its list of pages: what tests and an area's rules find it by. */
  mainClassName?: string;
  /** Names the content: the id of its header's title, or a label. */
  labelledBy?: string;
  label?: string;
  busy?: boolean;
  /** A list of the area's own pages (Settings'), in the column before the header and content. */
  nav?: ReactNode;
  children: ReactNode;
  [data: `data-${string}`]: string | undefined;
}

/**
 * A document page (STORY-80, ADR 0055): Setup, Settings, a feature's Review and the Inbox. One centred column with
 * a token max width (`--page-w`), so every page starts at the same left edge; the page itself scrolls. Work and the
 * board are data views and stay full width, so they never use it.
 */
export function Page({ className, mainClassName, labelledBy, label, busy, nav, children, ...data }: PageProps) {
  return (
    <div className={["page", nav ? "has-nav" : "", className ?? ""].filter(Boolean).join(" ")} {...data}>
      <div className="page-column">
        {nav && <div className="page-nav">{nav}</div>}
        <section
          className={["page-main", mainClassName ?? ""].filter(Boolean).join(" ")}
          aria-labelledby={labelledBy}
          aria-label={label}
          aria-busy={busy}
        >
          {children}
        </section>
      </div>
    </div>
  );
}

export interface PageHeaderProps {
  /** The title's id, which names the page's content. */
  id: string;
  title: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  /** On the right: what belongs to the whole page (a picker, a button). */
  actions?: ReactNode;
  /** A page that takes focus when it opens puts it on its title. */
  headingRef?: Ref<HTMLHeadingElement>;
}

/** A page's one header: its title, an optional description and optional actions on the right. */
export function PageHeader({ id, title, description, actions, headingRef }: PageHeaderProps) {
  // A div, not a <header>: inside the page a header would be a second banner landmark.
  return (
    <div className="page-header">
      <div className="page-heading">
        <h2 id={id} className="page-title" ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
          {title}
        </h2>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
