import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./Dialog.tsx";

/**
 * An image at full size over the app (STORY-72's evidence, STORY-84's attachments), in the shared Dialog: Escape or
 * Close shuts it, and focus goes back to the thumbnail that opened it (the Dialog's own focus return). While it is
 * open the app behind it is inert, as for the app's other dialogs: out of the tab order and hidden from assistive tech.
 */
export function ImageViewer(props: {
  title: string;
  src: string;
  alt: string;
  onClose: () => void;
  closeLabel?: string;
}) {
  const { title, src, alt, onClose, closeLabel } = props;
  const own = useRef<HTMLDivElement>(null);
  const made = useRef<Element[]>([]);
  // After the Dialog's own effect has noted what had focus and moved it in: what is behind goes inert, all but what
  // was already.
  useEffect(() => {
    const mine = own.current;
    made.current = [...document.body.children].filter((el) => el !== mine && !el.hasAttribute("inert"));
    for (const el of made.current) el.setAttribute("inert", "");
  }, []);
  // And comes back before the Dialog's cleanup gives focus back to what opened it, which an inert app would refuse.
  useLayoutEffect(() => {
    const list = made;
    return () => {
      for (const el of list.current) el.removeAttribute("inert");
      list.current = [];
    };
  }, []);
  return createPortal(
    <div ref={own} className="image-viewer">
      <Dialog title={title} onClose={onClose} closeLabel={closeLabel}>
        <img className="image-full" src={src} alt={alt} />
      </Dialog>
    </div>,
    document.body,
  );
}
