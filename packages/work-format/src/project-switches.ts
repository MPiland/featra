/**
 * The defaults of a project's settings that its config can't set (ADR 0050): its user switches them on this computer,
 * so a cloned repository, or an agent editing the config, can't. Each is also an app-wide default.
 */
export const DEFAULT_PROJECT_SWITCHES: { browserTools: boolean } = { browserTools: false };
