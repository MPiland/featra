import { versionText } from "../../app-info.ts";
import type { FeatraBridge } from "../../bridge.ts";
import type { ShortcutEntry } from "../../menu.ts";
import type { ProjectsSnapshot } from "../../projects.ts";
import type { AppSettings, SettingsSnapshot } from "../../settings.ts";
import { SCOPE_TITLES, settingsPages, type SettingsPage, type SettingsScope } from "../../settings-pages.ts";
import { AppearancePage } from "./AppearancePage.tsx";
import { GeneralPage } from "./GeneralPage.tsx";
import { Page } from "../Page.tsx";
import { PageHeader, SETTINGS_TITLE_ID } from "./PageHeader.tsx";
import { RolesPage } from "./RolesPage.tsx";
import { ProjectPage } from "./ProjectPage.tsx";
import { ShortcutsPage } from "./ShortcutsPage.tsx";
import { SaveError, useSaves } from "./use-saves.tsx";
import { WorkDefaultsPage } from "./WorkDefaultsPage.tsx";

export interface SettingsViewProps {
  bridge: FeatraBridge;
  snapshot: SettingsSnapshot;
  projects: ProjectsSnapshot;
  /** Changes when the Project page should start over on the current project. */
  projectKey: string;
  page: SettingsPage;
  onPage: (page: SettingsPage) => void;
  /** Shows app settings: a change at once, then what the host stored (BUG-32). Settings saves them. */
  onAppChange: (settings: AppSettings) => void;
  shortcuts: readonly ShortcutEntry[];
  /** Reopens a project's setup page (STORY-42). */
  onSetUp?: (dir: string) => void;
  /** The app's version, under the page list once the host has said it (STORY-65). */
  version?: string | null;
}

const SCOPES: readonly SettingsScope[] = ["app", "project"];

/** Settings: the page list, by scope, and the chosen page. */
export function SettingsView(props: SettingsViewProps) {
  const { bridge, snapshot, projects, projectKey, page, onPage, onAppChange, shortcuts, onSetUp, version } = props;
  const pages = settingsPages(snapshot);
  const current = pages.find((p) => p.id === page) ?? pages[0];
  return (
    <Page
      nav={<SettingsNav pages={pages} current={current?.id} onPage={onPage} version={version} />}
      mainClassName="settings-page"
      labelledBy={SETTINGS_TITLE_ID}
    >
      {current?.id === "project" ? (
        <ProjectPage
          key={projectKey}
          bridge={bridge}
          snapshot={snapshot}
          projects={projects}
          title={current.title}
          onSetUp={onSetUp}
        />
      ) : current?.id === "roles" ? (
        <RolesPage key={projectKey} bridge={bridge} projects={projects} title={current.title} />
      ) : (
        current && (
          <>
            <PageHeader title={current.title} />
            <AppPage
              key={current.id}
              id={current.id}
              bridge={bridge}
              snapshot={snapshot}
              onAppChange={onAppChange}
              shortcuts={shortcuts}
            />
          </>
        )
      )}
    </Page>
  );
}

/** The list of Settings pages, by scope, in the page's column; the app's version under it. */
function SettingsNav({
  pages,
  current,
  onPage,
  version,
}: {
  pages: ReturnType<typeof settingsPages>;
  current: SettingsPage | undefined;
  onPage: (page: SettingsPage) => void;
  version?: string | null;
}) {
  return (
    <nav aria-label="Settings pages">
      {SCOPES.map((scope) => (
        <div key={scope} className="settings-scope">
          <p className="settings-scope-title" id={`settings-scope-${scope}`}>
            {SCOPE_TITLES[scope]}
          </p>
          <ul aria-labelledby={`settings-scope-${scope}`}>
            {pages
              .filter((p) => p.scope === scope)
              .map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={p.id === current ? "nav on" : "nav"}
                    data-control="nav"
                    aria-current={p.id === current ? "page" : undefined}
                    onClick={() => onPage(p.id)}
                  >
                    {p.title}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {version && <p className="settings-version">{versionText(version)}</p>}
    </nav>
  );
}
/** An App page: the user's own settings, and why a change to them wasn't saved. */
function AppPage(
  props: Pick<SettingsViewProps, "bridge" | "snapshot" | "onAppChange" | "shortcuts"> & { id: AppPageId },
) {
  const { bridge, onAppChange } = props;
  const { error, save } = useSaves();
  const setApp = (patch: Partial<AppSettings>) => {
    const next = { ...props.snapshot.app, ...patch };
    void save({
      show: () => onAppChange(next),
      saving: () => bridge.settings.saveApp(next),
      stored: (answer) => onAppChange(answer.app),
      why: (answer) => answer.error,
    });
  };
  return (
    <>
      <SaveError error={error} />
      <AppPageBody {...props} setApp={setApp} />
    </>
  );
}

type AppPageId = Exclude<SettingsPage, "project" | "roles">;

function AppPageBody({
  id,
  snapshot,
  shortcuts,
  setApp,
}: Pick<SettingsViewProps, "snapshot" | "shortcuts"> & {
  id: AppPageId;
  setApp: (patch: Partial<AppSettings>) => void;
}) {
  const app = snapshot.app;
  switch (id) {
    case "general":
      return (
        snapshot.closeToTray && (
          <GeneralPage
            app={app}
            support={snapshot.closeToTray}
            checksForUpdates={snapshot.checksForUpdates}
            onChange={setApp}
          />
        )
      );
    case "appearance":
      return <AppearancePage theme={app.theme} onTheme={(theme) => setApp({ theme })} />;
    case "workDefaults":
      return <WorkDefaultsPage work={app.work} onChange={(work) => setApp({ work })} />;
    case "shortcuts":
      return <ShortcutsPage shortcuts={shortcuts} />;
    default: {
      const unknown: never = id;
      return unknown;
    }
  }
}
