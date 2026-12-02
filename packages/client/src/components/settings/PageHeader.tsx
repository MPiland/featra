import type { ReactNode } from "react";
import { PageHeader as Header } from "../Page.tsx";

/** The id of a Settings page's title, which names the page's content. */
export const SETTINGS_TITLE_ID = "settings-page-title";

/** A Settings page's header: the shared page header (ADR 0055), with what belongs beside the title on the right. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return <Header id={SETTINGS_TITLE_ID} title={title} description={description} actions={children} />;
}
