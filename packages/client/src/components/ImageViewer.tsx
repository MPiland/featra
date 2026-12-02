import { createPortal } from "react-dom";
import { Dialog } from "./Dialog.tsx";

/**
 * An image at full size over the app (STORY-72's evidence, STORY-84's attachments), in the shared Dialog: Escape or
 * Close shuts it, and focus goes back to the thumbnail that opened it (the Dialog's own focus return).
 */
export function ImageViewer(props: {
  title: string;
  src: string;
  alt: string;
  onClose: () => void;
  closeLabel?: string;
}) {
  const { title, src, alt, onClose, closeLabel } = props;
  return createPortal(
    <div className="image-viewer">
      <Dialog title={title} onClose={onClose} closeLabel={closeLabel}>
        <img className="image-full" src={src} alt={alt} />
      </Dialog>
    </div>,
    document.body,
  );
}
