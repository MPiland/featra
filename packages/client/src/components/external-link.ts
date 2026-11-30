import { createContext } from "react";

/** Opens a link in the OS browser (the host's `app.openExternal`); App provides it. Default: nothing opens. */
export const ExternalLinkContext = createContext<(url: string) => void>(() => {});
