import { EVIDENCE_COPY } from "@featra/work-format/evidence-link";
import { ImageViewer } from "../ImageViewer.tsx";

/** A screenshot at full size (STORY-72), over the app, in the shared image viewer. */
export function EvidenceViewer({ name, src, onClose }: { name: string; src: string; onClose: () => void }) {
  return (
    <ImageViewer
      title={EVIDENCE_COPY.viewer(name)}
      src={src}
      alt={name}
      onClose={onClose}
      closeLabel={EVIDENCE_COPY.close}
    />
  );
}
