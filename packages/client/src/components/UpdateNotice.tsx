import { UPDATE_COPY, type UpdateOut } from "../updates.ts";
import { ExternalLink } from "./ExternalLink.tsx";

/**
 * Download, for a newer release Featra doesn't install itself (macOS until it is signed, STORY-92): opens the release's
 * page in the OS browser. Its name says which release.
 */
export const DownloadLink = ({ update }: { update: UpdateOut }) => (
  <ExternalLink url={update.page} label={UPDATE_COPY.download} name={UPDATE_COPY.downloadLabel(update.version)} />
);

/** The title bar's notice that a newer release is out, with its Download link (STORY-92). */
export const UpdateNotice = ({ update }: { update: UpdateOut }) => (
  <span className="tb-update tb-update-out" data-actions="update">
    <span className="tb-update-note">{UPDATE_COPY.out(update.version)}</span>
    <DownloadLink update={update} />
  </span>
);
