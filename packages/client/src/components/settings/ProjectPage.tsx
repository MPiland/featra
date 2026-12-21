import { useEffect, useRef, useState } from "react";
import type { FeatraBridge } from "../../bridge.ts";
import type { ProjectsSnapshot } from "../../projects.ts";
import type { ProjectSettings, SettingsSnapshot, WorkSettingKey, WorkSettings } from "../../settings.ts";
import { SETUP_PAGE_COPY } from "../../setup-page.ts";
import { Dropdown } from "../controls/Dropdown.tsx";
import { PageHeader } from "./PageHeader.tsx";
import { ProjectChecks } from "./ProjectChecks.tsx";
import { ProjectPrs } from "./ProjectPrs.tsx";
import { ProjectProof } from "./ProjectProof.tsx";
import { ProjectUat } from "./ProjectUat.tsx";
import { ProjectWorkGroups } from "./ProjectWorkGroups.tsx";
import { SaveError, useSaves } from "./use-saves.tsx";
import { Button } from "../controls/Button.tsx";

export interface ProjectPageProps {
  bridge: FeatraBridge;
  snapshot: SettingsSnapshot;
  /** The picker lists every known project and starts on the current one. */
  projects: ProjectsSnapshot;
  title: string;
  /** Reopens the project setup page for a project (STORY-42); absent where there are no folders. */
  onSetUp?: (dir: string) => void;
}

/** The Project scope's Workflow page: one project's work settings, each either the app default or an override. */
export function ProjectPage({ bridge, snapshot, projects, title, onSetUp }: ProjectPageProps) {
  const [dir, setDir] = useState(projects.current?.dir ?? projects.projects[0]?.dir ?? null);
  // Settings are kept with the folder they were read from, so switching folders shows nothing until the new one loads.
  const [loaded, setLoaded] = useState<{ dir: string; settings: ProjectSettings } | null>(null);
  const project = loaded && loaded.dir === dir ? loaded.settings : null;
  const page = useRef<HTMLDivElement>(null);
  // Each change saves one key, so a failure that answers after a later change still says so.
  const saves = useSaves({ sticky: true });

  useEffect(() => {
    let live = true;
    if (dir) {
      void bridge.settings.loadProject(dir).then((settings) => {
        if (live) setLoaded({ dir, settings });
      });
    }
    return () => {
      live = false;
    };
  }, [bridge, dir]);

  if (!dir) {
    return (
      <>
        <PageHeader title={title} />
        <p className="settings-intro">No project is open.</p>
      </>
    );
  }
  const defaults = snapshot.app.work;
  const overrides = project?.overrides ?? {};
  // Show the change at once; what the file then holds replaces it, and a save that failed says why (BUG-32).
  const set = (key: WorkSettingKey, value: WorkSettings[WorkSettingKey] | null) =>
    saves.save({
      show: () =>
        setLoaded((l) => {
          if (l?.dir !== dir) return l;
          const { [key]: _old, ...rest } = l.settings.overrides;
          return { dir, settings: { ...l.settings, overrides: value === null ? rest : { ...rest, [key]: value } } };
        }),
      saving: () => bridge.settings.setProjectValue(dir, key, value),
      stored: (settings) => setLoaded({ dir, settings }),
      why: (settings) => settings.saveError,
      reload: () => bridge.settings.loadProject(dir),
    });
  const reset = async (key: WorkSettingKey) => {
    await set(key, null);
    // The Reset button goes away with the override: keep keyboard focus on the setting instead of losing it.
    page.current?.querySelector<HTMLElement>(`#project-${key}, #project-${key}-${String(defaults[key])}`)?.focus();
  };

  return (
    <div ref={page} aria-busy={!project}>
      <PageHeader
        title={title}
        description={
          <span title="Stored in the project's .featra/config.yaml">Saved in the project, shared through git.</span>
        }
      >
        <Dropdown
          name="Project"
          value={dir}
          options={projects.projects.map((p) => ({ value: p.dir, label: p.name }))}
          onChange={(next) => {
            // Saves to the project left behind answer for it, not for this one.
            saves.restart();
            setDir(next);
          }}
        />
        {onSetUp && <Button onClick={() => onSetUp(dir)}>{SETUP_PAGE_COPY.reopen}</Button>}
      </PageHeader>
      {project?.error && (
        <p role="alert" className="setting-error">
          Can't read project settings: {project.error}
        </p>
      )}
      <SaveError error={saves.error} />
      <ProjectWorkGroups
        defaults={defaults}
        overrides={overrides}
        disabled={!project || project.error !== null}
        onSet={(key, value) => void (value === null ? reset(key) : set(key, value))}
      />
      <ProjectChecks checks={bridge.checks} dir={dir} />
      <ProjectPrs checks={bridge.checks} dir={dir} />
      <ProjectUat checks={bridge.checks} dir={dir} />
      <ProjectProof checks={bridge.checks} dir={dir} />
    </div>
  );
}
