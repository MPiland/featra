import { useState, type ReactNode } from "react";
import type { FeatraBridge } from "../bridge.ts";
import { BrowserHostContext, type BrowserHostValue } from "./browser/browser-context.tsx";
import { CopyTextContext } from "./chat/ActionRequestPrompt.tsx";
import { ComposerDraftsContext, createComposerDrafts } from "./chat/composer-drafts.ts";
import { OpenFileContext } from "./work/AcEvidence.tsx";
import { ExternalLinkContext } from "./external-link.ts";
import { OpenPreviewContext } from "./work/PreviewStory.tsx";

/**
 * What any view hands to the host deep in the tree, through context: a link to the OS browser, an evidence file's copy
 * to the OS (STORY-72), text to the clipboard (STORY-68), a story's dev server to a Preview window (STORY-25), the
 * Browser pane's host and remembered choices (STORY-74), and the drafts Send puts in a chat's composer (STORY-76).
 */
export function HostProviders(props: { app: FeatraBridge["app"]; browser: BrowserHostValue; children: ReactNode }) {
  const { app, browser, children } = props;
  const [drafts] = useState(createComposerDrafts);
  return (
    <ExternalLinkContext.Provider value={app.openExternal}>
      <OpenFileContext.Provider value={app.openEvidence}>
        <CopyTextContext.Provider value={app.copyText}>
          <OpenPreviewContext.Provider value={app.openPreview}>
            <BrowserHostContext.Provider value={browser}>
              <ComposerDraftsContext.Provider value={drafts}>{children}</ComposerDraftsContext.Provider>
            </BrowserHostContext.Provider>
          </OpenPreviewContext.Provider>
        </CopyTextContext.Provider>
      </OpenFileContext.Provider>
    </ExternalLinkContext.Provider>
  );
}
