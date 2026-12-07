import { useContext, type MouseEvent } from "react";
import { ExternalLinkContext } from "./external-link.ts";

/** A link that opens in the OS browser (the host's `openExternal`), as a PR chip's does. */
export function ExternalLink({ url, label, name }: { url: string; label: string; name?: string }) {
  const openExternal = useContext(ExternalLinkContext);
  const open = (e: MouseEvent) => {
    e.preventDefault();
    openExternal(url);
  };
  return (
    <a href={url} title={url} aria-label={name} onClick={open}>
      {label}
    </a>
  );
}
