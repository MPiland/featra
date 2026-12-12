import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AppInfo,
  type AppSettings,
  type FeatraBridge,
  type ProjectsSnapshot,
  type SettingsSnapshot,
  type UiState,
} from "./bridge.ts";
import { CHAT_COPY, type ChatRoleRef } from "./chats.ts";
import { ChatList, useChats } from "./components/chat/ChatList.tsx";
import { ChatPane } from "./components/chat/ChatPane.tsx";
import { NewChatDialog } from "./components/chat/NewChatDialog.tsx";
import { usePendingQuestions } from "./components/chat/usePendingQuestions.ts";
import { InboxView } from "./components/inbox/InboxView.tsx";
import { useInboxApp } from "./components/inbox/useInboxApp.ts";
import { AppDialogs } from "./components/AppDialogs.tsx";
import { ProjectSwitcher } from "./components/ProjectSwitcher.tsx";
import { SettingsView } from "./components/settings/SettingsView.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { TitleBar } from "./components/TitleBar.tsx";
import { UatNavContext, useUatApp } from "./components/uat/uat-nav.tsx";
import { UatView } from "./components/uat/UatView.tsx";
import { useProjects } from "./components/useProjects.tsx";
import { useRestartToUpdate } from "./components/useRestartToUpdate.ts";
import { usePrFocus } from "./components/usePrFocus.ts";
import { useProjectSetup } from "./components/useProjectSetup.tsx";
import { useMenuActions } from "./components/useMenuActions.ts";
import { useShortcuts } from "./components/useShortcuts.tsx";
import { useWindowSync } from "./components/useWindowSync.ts";
import { ViewPlaceholder } from "./components/ViewPlaceholder.tsx";
import { WorkView } from "./components/WorkView.tsx";
import { HostProviders } from "./components/HostProviders.tsx";
import { useBrowserHostValue } from "./components/browser/browser-context.tsx";
import { sameDevicesByProject } from "./browser-devices.ts";
import { buildAppMenu, listShortcuts } from "./menu.ts";
import { canGoBack, canGoForward, currentView, entryChat, entryView, initialNav, leaveChats } from "./navigation.ts";
import { useAppNav } from "./use-app-nav.ts";
import { firstSettingsPage, type SettingsPage } from "./settings-pages.ts";
import { placeTips } from "./tip-placement.ts";
import { viewDef } from "./views.ts";
import { sameBoardProjects, withWorkLayout, workLayoutOf, type WorkLayout } from "./work-layout.ts";

export interface AppProps {
  bridge: FeatraBridge;
  initialUiState: UiState;
  initialSettings: SettingsSnapshot;
  initialProjects: ProjectsSnapshot;
}

type OpenDialog = "about" | "resetAppData" | "checkForUpdates" | "restartToUpdate" | "newChat" | null;

const sameUiState = (a: UiState, b: UiState) =>
  a.sidebarCollapsed === b.sidebarCollapsed &&
  a.zoomFactor === b.zoomFactor &&
  a.cardPaneWidth === b.cardPaneWidth &&
  a.browserPaneWidth === b.browserPaneWidth &&
  sameBoardProjects(a, b) &&
  sameDevicesByProject(a, b);

export function App({ bridge, initialUiState, initialSettings, initialProjects }: AppProps) {
  const [nav, setNav] = useState(() => initialNav());
  const [ui, setUi] = useState(initialUiState);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>(() => firstSettingsPage(initialSettings));
  const saved = useRef(initialUiState);
  const entry = currentView(nav);
  const chatId = entryChat(entry);
  const view = viewDef(entryView(entry) ?? "work");
  const collapsed = ui.sidebarCollapsed;
  const windowState = useWindowSync(bridge, ui.zoomFactor, settings.app.theme);
  // Restart to update, from the title bar or Check for Updates: asks first when agents are working (STORY-91).
  const restart = useRestartToUpdate(bridge.updates, bridge.chats, () => setDialog("restartToUpdate"));

  const toggleSidebar = useCallback(() => {
    // Collapsing makes the sidebar inert; move keyboard focus out first so it isn't stranded.
    if (document.getElementById("sidebar")?.contains(document.activeElement)) {
      document.querySelector<HTMLElement>("[aria-controls=sidebar]")?.focus();
    }
    setUi((s) => ({ ...s, sidebarCollapsed: !s.sidebarCollapsed }));
  }, []);
  const { reviewChat, openChat, reviewDraft, reviewed, open, back, forward } = useAppNav(setNav);
  const setZoom = useCallback((f: (z: number) => number) => setUi((s) => ({ ...s, zoomFactor: f(s.zoomFactor) })), []);
  const setPaneWidth = useCallback((w: number) => setUi((s) => ({ ...s, cardPaneWidth: w })), []);
  const setWorkLayout = useCallback(
    (dir: string, layout: WorkLayout) => setUi((s) => withWorkLayout(s, dir, layout)),
    [],
  );
  const browserHost = useBrowserHostValue(bridge.browser, ui, setUi);
  const showKeyboardShortcuts = useCallback(() => {
    setSettingsPage("shortcuts");
    open("settings");
  }, [open]);
  // Each Project Settings… opens the page afresh on the current project, even when Settings already shows another.
  const [projectSettingsOpened, setProjectSettingsOpened] = useState(0);
  const projectSettings = useCallback(() => {
    setSettingsPage("project");
    setProjectSettingsOpened((n) => n + 1);
    open("settings");
  }, [open]);
  const {
    projects,
    actions: projectActions,
    dialog: projectDialog,
  } = useProjects(bridge, initialProjects, projectSettings);
  const projectDir = projects.current?.dir ?? null;
  const { setupPage, openSetup } = useProjectSetup(bridge, projectDir, settings.app.work);
  const { list: chatList, chat, remember } = useChats(bridge.chats, projectDir, chatId, () => setNav(leaveChats));
  // Requests of every open project that have waited past the Inbox wait (STORY-7), and a notification for each as it
  // arrives. Opening one switches to its project first.
  const inbox = useInboxApp(bridge, settings.app.inboxWaitMinutes, projectDir, projectActions.switchTo, openChat);
  // The questions the project's chats wait on, answered from the chat list (STORY-86).
  const questions = usePendingQuestions(
    bridge.inbox,
    projectDir,
    chatList.chats.some((c) => c.waiting === "question"),
  );
  // UAT (STORY-93): the view while the project has it on, and the links between a feature's card and its run.
  const uat = useUatApp(bridge.work, projectDir, view.id, open, projectActions.switchTo);
  const startedChat = (id: string, role: ChatRoleRef) => {
    setDialog(null);
    remember(id, role);
    openChat(id);
  };
  const title = chatId === null ? view.title : (chat?.role.name ?? CHAT_COPY.transcript);
  const hasProject = projects.current !== null;
  // Project settings > Set up project: the page shows in Work, on that project.
  const reopenSetup = useCallback(
    (dir: string) => {
      if (projects.current?.dir !== dir) projectActions.switchTo(dir);
      openSetup(dir);
      open("work");
    },
    [projects, projectActions, openSetup, open],
  );
  // The host stores app settings and applies them at once (the close button too); the UI applies the theme.
  const changeAppSettings = useCallback(
    (app: AppSettings) => {
      setSettings((s) => ({ ...s, app }));
      void bridge.settings.saveApp(app);
    },
    [bridge],
  );

  const actions = useMenuActions(bridge, {
    projectActions,
    hasProject,
    open,
    showKeyboardShortcuts,
    toggleSidebar,
    setZoom,
    back,
    forward,
    setDialog,
  });
  const menu = useMemo(
    () =>
      buildAppMenu({
        platform: bridge.platform,
        sidebarShown: !collapsed,
        fullScreen: windowState.fullScreen,
        canGoBack: canGoBack(nav),
        canGoForward: canGoForward(nav),
        actions,
      }),
    [bridge.platform, collapsed, windowState.fullScreen, nav, actions],
  );
  const shortcuts = useMemo(() => listShortcuts(menu), [menu]);

  useEffect(() => {
    if (sameUiState(saved.current, ui)) return;
    saved.current = ui;
    void bridge.uiState.save(ui);
  }, [bridge, ui]);

  // About and Settings show the version (STORY-65).
  const showsInfo = dialog === "about" || view.id === "settings";
  useEffect(() => {
    if (showsInfo && !info) void bridge.app.info().then(setInfo);
  }, [bridge, showsInfo, info]);

  useShortcuts(bridge.platform, actions);

  usePrFocus(bridge.work);
  // Each tooltip stays inside the window and its scroll container (STORY-81 review S1).
  useEffect(() => placeTips(document), []);

  useEffect(() => {
    document.title = `Featra · ${title}`;
  }, [title]);

  return (
    <HostProviders app={bridge.app} browser={browserHost} dictation={bridge.dictation}>
      <UatNavContext value={uat.nav}>
        <div className="shell" inert={dialog !== null || projectDialog !== null}>
          <TitleBar
            bridge={bridge}
            title={title}
            project={projects.current?.name}
            sidebarCollapsed={collapsed}
            onToggleSidebar={toggleSidebar}
            canGoBack={canGoBack(nav)}
            canGoForward={canGoForward(nav)}
            onBack={back}
            onForward={forward}
            menu={menu}
            windowState={windowState}
            restart={restart}
          />
          <div className={collapsed ? "app collapsed" : "app"}>
            <Sidebar
              collapsed={collapsed}
              current={chatId === null ? view.id : null}
              onOpen={open}
              project={projects.current}
              platform={bridge.platform}
              onNewChat={() => setDialog("newChat")}
              chats={
                <ChatList
                  list={chatList}
                  current={chatId}
                  onOpen={openChat}
                  onArchive={(id) => void bridge.chats.archive(id)}
                  answering={{ questions, answer: bridge.chats.answer }}
                />
              }
              counts={{ inbox: inbox.items.length + inbox.ready.length + inbox.knowledge.length }}
              uat={uat.on}
              switcher={
                <ProjectSwitcher
                  projects={projects}
                  platform={bridge.platform}
                  actions={projectActions}
                  needs={inbox.needs}
                />
              }
            />
            <main aria-labelledby="view-title">
              {chatId !== null ? (
                <ChatPane
                  bridge={bridge}
                  paneWidth={{ chosen: ui.cardPaneWidth, choose: setPaneWidth }}
                  review={reviewChat === chatId ? reviewed : null}
                  chat={chat}
                  dir={projectDir ?? ""}
                  onStarted={startedChat}
                  chatList={chatList.chats}
                  onOpenChat={openChat}
                />
              ) : view.id === "settings" ? (
                <SettingsView
                  bridge={bridge}
                  snapshot={settings}
                  projects={projects}
                  projectKey={`${projects.current?.dir ?? ""}:${projectSettingsOpened}`}
                  page={settingsPage}
                  onPage={setSettingsPage}
                  onAppChange={changeAppSettings}
                  shortcuts={shortcuts}
                  onSetUp={reopenSetup}
                  version={info?.version}
                />
              ) : view.id === "work" ? (
                <WorkView
                  projects={projects}
                  platform={bridge.platform}
                  actions={projectActions}
                  work={bridge.work}
                  paneWidth={{ chosen: ui.cardPaneWidth, choose: setPaneWidth }}
                  layout={{ of: (dir) => workLayoutOf(ui, dir), choose: setWorkLayout }}
                  onReviewDraft={reviewDraft}
                  hasChat={(id) => chatList.chats.some((c) => c.id === id)}
                  chats={chatList.chats}
                  onOpenChat={openChat}
                  setupPage={setupPage}
                  openCard={{ id: uat.card, opened: uat.cardOpened }}
                />
              ) : view.id === "inbox" ? (
                <InboxView
                  items={inbox.items}
                  projects={projects.projects}
                  chats={bridge.chats}
                  onOpenChat={inbox.openChatIn}
                  ready={inbox.ready}
                  onOpenRun={uat.openRunIn}
                  knowledge={inbox.knowledge}
                  knowledgeActions={bridge.inbox}
                />
              ) : view.id === "uat" ? (
                <UatView list={uat.list} dir={projectDir} run={uat.run} onRun={uat.setRun} />
              ) : (
                <ViewPlaceholder view={view} />
              )}
            </main>
          </div>
        </div>
      </UatNavContext>
      {projectDialog}
      {dialog === "newChat" && projects.current && (
        <NewChatDialog
          chats={bridge.chats}
          dir={projects.current.dir}
          onClose={() => setDialog(null)}
          onStarted={startedChat}
        />
      )}
      <AppDialogs
        dialog={dialog}
        info={info}
        updates={bridge.updates}
        restart={restart}
        onClose={() => setDialog(null)}
        onReset={() => bridge.app.resetAppData()}
      />
    </HostProviders>
  );
}
