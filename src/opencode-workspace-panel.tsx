import { Match, Show, Switch, createMemo } from "solid-js";
import { cx } from "./web-shared";
import { OpenCodeFileEditor } from "./opencode-file-editor";
import { OpenCodeFileTree } from "./opencode-file-tree";
import { OpenCodeTabs } from "./opencode-tabs";
import { OpenCodeWorkspaceChanges, type OpenCodeWorkspaceChangesProps } from "./opencode-workspace-changes";
import type { OpenCodeWorkspaceFilesProps } from "./opencode-workspace-types";
import type { WorkspaceTab } from "./web-shared";

function normalizePath(path: string) {
  return path.replaceAll("\\", "/").trim();
}

function changeLabel(count: number) {
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

export function OpenCodeWorkspacePanel(props: {
  workspaceOpen: boolean;
  reviewOpen: boolean;
  fileTreeOpen: boolean;
  workspaceTab: WorkspaceTab;
  panelWidth: number;
  fileTreeWidth: number;
  branch?: string;
  changesProps: OpenCodeWorkspaceChangesProps;
  filesProps: OpenCodeWorkspaceFilesProps;
  onResizeWidth: (width: number) => void;
  onResizeFileTreeWidth: (width: number) => void;
  onTabChange: (tab: WorkspaceTab) => void;
}) {
  const changedFileSet = createMemo(() => new Set(props.filesProps.changedFiles));
  const clampPanelWidth = (width: number) => Math.max(360, Math.min(960, Math.round(width)));
  const clampTreeWidth = (width: number) => Math.max(200, Math.min(480, Math.round(width)));
  const desktopOpen = () => props.reviewOpen || props.fileTreeOpen;
  const resolvedPanelWidth = () => {
    if (props.reviewOpen) return clampPanelWidth(props.panelWidth);
    if (props.fileTreeOpen) return clampTreeWidth(props.fileTreeWidth);
    return 0;
  };

  const startPanelResize = (event: MouseEvent | PointerEvent) => {
    if (typeof window === "undefined" || window.innerWidth <= 1080) return;
    if (event.button !== 0) return;

    event.preventDefault();
    const startX = event.clientX;
    const startWidth = clampPanelWidth(props.panelWidth);

    const handleMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      props.onResizeWidth(clampPanelWidth(startWidth + delta));
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp, { once: true });
  };

  const startTreeResize = (event: MouseEvent | PointerEvent) => {
    if (typeof window === "undefined" || window.innerWidth <= 1080) return;
    if (event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = clampTreeWidth(props.fileTreeWidth);

    const handleMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      props.onResizeFileTreeWidth(clampTreeWidth(startWidth + delta));
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp, { once: true });
  };

  const matchesFilter = (name: string, path: string) => {
    const query = props.filesProps.filter.trim().toLowerCase();
    if (!query) return true;
    return name.toLowerCase().includes(query) || path.toLowerCase().includes(query);
  };

  const matchesTreeMode = (path: string, kind: "file" | "directory") => {
    if (props.filesProps.treeMode === "all") return true;
    const changedFiles = changedFileSet();
    if (kind === "file") return changedFiles.has(path);
    const prefix = path ? `${path}/` : "";
    for (const file of changedFiles) {
      if (file.startsWith(prefix)) return true;
    }
    return false;
  };

  const rootEntries = createMemo(() => {
    const entries = props.filesProps.directories[""] ?? [];
    return entries.filter((entry) => {
      const path = normalizePath(entry.path);
      return matchesTreeMode(path, entry.kind) && matchesFilter(entry.name, path);
    });
  });

  const openFromTree = (path: string) => {
    const normalizedPath = normalizePath(path);
    props.onTabChange("files");
    props.filesProps.onActivateTab(normalizedPath);
    void props.filesProps.onSelect(normalizedPath);
  };

  return (
    <aside
      id="review-panel"
      class={cx("oc-session-side-panel", (props.workspaceOpen || desktopOpen()) && "is-open", !desktopOpen() && "is-collapsed")}
      style={{ "--oc-session-side-width": `${resolvedPanelWidth()}px`, width: `${resolvedPanelWidth()}px` }}
    >
      <Show when={props.reviewOpen}>
        <div
          class="oc-session-side-resize-hitbox"
          onMouseDown={startPanelResize}
          onPointerDown={startPanelResize}
          aria-label="Resize workspace panel"
          aria-orientation="vertical"
          title="Drag to resize"
          role="separator"
        >
          <div class="oc-session-side-resize-handle" />
        </div>
      </Show>

      <div class="oc-session-side-frame">
        <div
          class={cx("oc-session-side-main", !props.reviewOpen && "is-collapsed")}
          aria-hidden={!props.reviewOpen}
          style={props.reviewOpen ? undefined : { width: "0px", "min-width": "0px", flex: "0 0 0px" }}
        >
          <OpenCodeFileEditor
            reviewSelected={props.workspaceTab === "changes"}
            reviewCount={props.changesProps.changes.length}
            reviewPanel={() => (
              <div class="oc-session-review-panel">
                <OpenCodeWorkspaceChanges {...props.changesProps} />
              </div>
            )}
            onSelectReview={() => props.onTabChange("changes")}
            openTabs={props.filesProps.openTabs}
            activeTab={props.filesProps.activeTab}
            buffers={props.filesProps.buffers}
            savedBuffers={props.filesProps.savedBuffers}
            previews={props.filesProps.previews}
            changes={props.filesProps.changes}
            loadingPath={props.filesProps.loadingPath}
            savingPath={props.filesProps.savingPath}
            sessionKey={props.filesProps.sessionKey}
            comments={props.filesProps.comments}
            promptItems={props.filesProps.promptItems}
            onOpenFilePicker={props.filesProps.onOpenFilePicker}
            onActivateTab={(file) => {
              props.onTabChange("files");
              props.filesProps.onActivateTab(file);
            }}
            onCloseTab={props.filesProps.onCloseTab}
            onDraftChange={props.filesProps.onDraftChange}
            onSetComments={props.filesProps.onSetComments}
            onSetPromptItems={props.filesProps.onSetPromptItems}
            onSearchFiles={props.filesProps.onSearchFiles}
            onLoadFile={props.filesProps.onLoadFile}
            onRefreshFile={props.filesProps.onRefreshFile}
            onSave={props.filesProps.onSave}
          />
        </div>

        <div
          id="file-tree-panel"
          class={cx("oc-session-side-tree", !props.fileTreeOpen && "is-collapsed")}
          aria-hidden={!props.fileTreeOpen}
          style={{
            width: props.fileTreeOpen ? `${clampTreeWidth(props.fileTreeWidth)}px` : "0px",
            "min-width": props.fileTreeOpen ? `${clampTreeWidth(props.fileTreeWidth)}px` : "0px",
          }}
        >
          <Show when={props.fileTreeOpen}>
            <div
              class="oc-session-tree-resize-hitbox"
              onMouseDown={startTreeResize}
              onPointerDown={startTreeResize}
              aria-label="Resize file tree"
              aria-orientation="vertical"
              title="Drag to resize file tree"
              role="separator"
            >
              <div class="oc-session-tree-resize-handle" />
            </div>
          </Show>
          <div class="oc-session-side-tree-inner">
            <OpenCodeTabs
              value={props.filesProps.treeMode}
              onChange={(value) => props.filesProps.onTreeModeChange(value as OpenCodeWorkspaceFilesProps["treeMode"])}
              variant="pill"
              class="h-full"
              data-scope="filetree"
            >
              <OpenCodeTabs.List>
                <OpenCodeTabs.Trigger value="changes" class="flex-1" classes={{ button: "w-full" }}>
                  {changeLabel(props.changesProps.changes.length)}
                </OpenCodeTabs.Trigger>
                <OpenCodeTabs.Trigger value="all" class="flex-1" classes={{ button: "w-full" }}>
                  All files
                </OpenCodeTabs.Trigger>
              </OpenCodeTabs.List>

              <ForEachTreeContent
                mode="changes"
                rootEntries={rootEntries()}
                hasChanges={props.changesProps.changes.length > 0}
                filesProps={props.filesProps}
                onOpenFile={openFromTree}
              />
              <ForEachTreeContent
                mode="all"
                rootEntries={rootEntries()}
                hasChanges={props.changesProps.changes.length > 0}
                filesProps={props.filesProps}
                onOpenFile={openFromTree}
              />
            </OpenCodeTabs>
          </div>
        </div>
      </div>
    </aside>
  );
}

function ForEachTreeContent(props: {
  mode: "changes" | "all";
  rootEntries: OpenCodeWorkspaceFilesProps["directories"][string];
  hasChanges: boolean;
  filesProps: OpenCodeWorkspaceFilesProps;
  onOpenFile: (path: string) => void;
}) {
  const emptyMessage = () => (props.mode === "changes" ? "No changed files in this workspace." : "No files loaded for this workspace yet.");

  return (
    <OpenCodeTabs.Content value={props.mode} class="oc-session-side-tree-content">
      <div class="oc-session-side-tree-toolbar">
        <input
          class="oc-file-filter"
          value={props.filesProps.filter}
          placeholder="Filter files"
          onInput={(event) => props.filesProps.onFilterChange(event.currentTarget.value)}
        />
      </div>
      <div class="oc-session-side-tree-scroll">
        <Switch>
          <Match when={props.mode === "changes" && !props.hasChanges}>
            <div class="oc-empty-state">{emptyMessage()}</div>
          </Match>
          <Match when={props.rootEntries.length > 0}>
            <OpenCodeFileTree
              path=""
              directories={props.filesProps.directories}
              expandedDirectories={props.filesProps.expandedDirectories}
              loadingDirectories={props.filesProps.loadingDirectories}
              active={props.filesProps.activeTab}
              searchQuery={props.filesProps.filter}
              allowed={props.mode === "changes" ? props.filesProps.changedFiles : undefined}
              modified={props.filesProps.changedFiles}
              changeMarks={props.filesProps.changeMarks}
              onToggleDirectory={props.filesProps.onToggleDirectory}
              onFileClick={(entry) => props.onOpenFile(entry.path)}
            />
          </Match>
          <Match when={true}>
            <div class="oc-empty-state">{emptyMessage()}</div>
          </Match>
        </Switch>
      </div>
    </OpenCodeTabs.Content>
  );
}
