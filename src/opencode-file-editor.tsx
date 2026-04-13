import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from "solid-js";
import { IconButton, type WorkspaceChange, type WorkspaceFile, type WorkspaceLineComment, type WorkspacePromptContextItem } from "./web-shared";
import { createFileTabListSync } from "./opencode-file-tab-scroll";
import { OpenCodeFileTabContent } from "./opencode-file-tab-content";
import { OpenCodeFileVisual } from "./opencode-file-visual";
import { OpenCodeTabs } from "./opencode-tabs";
import type { FileSearchHandle } from "./opencode-file-viewer";

type ScrollPos = { x: number; y: number };

type SelectionPos = { start: number; end: number };

type FindState = {
  open: boolean;
  query: string;
  index: number;
};

const DEFAULT_FIND_STATE: FindState = {
  open: false,
  query: "",
  index: 0,
};

export function OpenCodeFileEditor(props: {
  reviewSelected?: boolean;
  reviewCount?: number;
  reviewPanel?: () => JSX.Element;
  onSelectReview?: () => void;
  openTabs: string[];
  activeTab: string;
  buffers: Record<string, string>;
  savedBuffers: Record<string, string>;
  previews: Record<string, WorkspaceFile>;
  changes: WorkspaceChange[];
  loadingPath: string;
  savingPath: string;
  sessionKey: string;
  comments: Record<string, WorkspaceLineComment[]>;
  promptItems: WorkspacePromptContextItem[];
  onOpenFilePicker: () => void;
  onActivateTab: (file: string) => void;
  onCloseTab: (file: string) => void;
  onDraftChange: (path: string, value: string) => void;
  onSetComments: (updater: (current: Record<string, WorkspaceLineComment[]>) => Record<string, WorkspaceLineComment[]>) => void;
  onSetPromptItems: (updater: (current: WorkspacePromptContextItem[]) => WorkspacePromptContextItem[]) => void;
  onSearchFiles: (query: string) => Promise<string[]>;
  onLoadFile: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => Promise<void> | void;
  onRefreshFile: (path: string) => void;
  onSave: (path: string) => void;
}) {
  const [editingTabs, setEditingTabs] = createSignal<Record<string, boolean>>({});
  const [findStateByTab, setFindStateByTab] = createSignal<Record<string, FindState>>({});
  const [fileSearchHandle, setFileSearchHandle] = createSignal<FileSearchHandle | null>(null);
  const [reviewScrollState, setReviewScrollState] = createSignal<Record<string, ScrollPos>>({});
  const [editScrollState, setEditScrollState] = createSignal<Record<string, ScrollPos>>({});
  const [editSelectionState, setEditSelectionState] = createSignal<Record<string, SelectionPos>>({});
  let tabStripRef: HTMLDivElement | undefined;
  const normalizedOpenTabs = createMemo(() => props.openTabs.map((tab) => tab.replaceAll("\\", "/").trim()).filter(Boolean));
  const normalizedActiveTab = createMemo(() => props.activeTab.replaceAll("\\", "/").trim());
  const renderedTabs = createMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const tab of normalizedOpenTabs()) {
      if (!tab || seen.has(tab)) continue;
      seen.add(tab);
      result.push(tab);
    }
    return result;
  });
  const resolvedActiveTab = createMemo(() => {
    const active = normalizedActiveTab();
    if (active && renderedTabs().includes(active)) return active;
    return renderedTabs()[0] ?? "";
  });
  const hasReviewPanel = createMemo(() => Boolean(props.reviewPanel));
  createEffect(() => {
    const next = resolvedActiveTab();
    if (!next || props.activeTab === next) return;
    props.onActivateTab(next);
  });

  const activeValue = createMemo(() => {
    const active = normalizedActiveTab();
    if (active && renderedTabs().includes(active)) return active;

    const activeFile = resolvedActiveTab();
    if (activeFile) return activeFile;
    if (props.reviewSelected && hasReviewPanel()) return "review";
    return "empty";
  });
  const tabDirty = (path: string) => props.buffers[path] !== props.savedBuffers[path];
  const changeMarks = createMemo(() => {
    const marks = new Map<string, "added" | "modified" | "deleted">();
    for (const change of props.changes) {
      const path = change.file.replaceAll("\\", "/").trim();
      if (!path) continue;
      if (change.status.includes("A") || change.status.includes("??")) marks.set(path, "added");
      else if (change.status.includes("D")) marks.set(path, "deleted");
      else marks.set(path, "modified");
    }
    return marks;
  });
  const getFindState = (path: string) => findStateByTab()[path] ?? DEFAULT_FIND_STATE;
  const setFindState = (path: string, updater: (current: FindState) => FindState) => {
    setFindStateByTab((current) => ({
      ...current,
      [path]: updater(current[path] ?? DEFAULT_FIND_STATE),
    }));
  };
  const setFindOpen = (path: string, open: boolean) => {
    setFindState(path, (current) => ({
      ...current,
      open,
      query: open ? current.query : "",
      index: 0,
    }));
  };
  const setFindQuery = (path: string, query: string) => {
    setFindState(path, (current) => ({
      ...current,
      query,
      index: 0,
    }));
  };
  const moveFindMatch = (path: string, direction: 1 | -1) => {
    const total = findMatchesFor(path).length;
    if (!total) return;
    setFindState(path, (current) => ({
      ...current,
      index: (current.index + direction + total) % total,
    }));
  };
  const findMatchesFor = (path: string) => {
    const query = getFindState(path).query.trim().toLowerCase();
    if (!query) return [] as Array<{ start: number; end: number }>;
    const text = (props.buffers[path] ?? "").toLowerCase();
    const matches: Array<{ start: number; end: number }> = [];
    let offset = 0;
    while (offset <= text.length) {
      const foundAt = text.indexOf(query, offset);
      if (foundAt === -1) break;
      matches.push({ start: foundAt, end: foundAt + query.length });
      offset = foundAt + Math.max(query.length, 1);
      if (matches.length >= 2000) break;
    }
    return matches;
  };

  const setTabEditing = (path: string, editing: boolean) => {
    if (!editing) setFindOpen(path, false);
    setEditingTabs((current) => ({ ...current, [path]: editing }));
  };

  createEffect(() => {
    const openTabs = new Set(renderedTabs());
    const prune = <T,>(current: Record<string, T>) => Object.fromEntries(Object.entries(current).filter(([path]) => openTabs.has(path)));
    setEditingTabs((current) => prune(current));
    setFindStateByTab((current) => prune(current));
    setReviewScrollState((current) => prune(current));
    setEditScrollState((current) => prune(current));
    setEditSelectionState((current) => prune(current));
  });

  createEffect(() => {
    const active = resolvedActiveTab();
    if (!active) return;
    setEditingTabs((current) => {
      if (active in current) return current;
      return { ...current, [active]: true };
    });
  });

  createEffect(() => {
    if (!tabStripRef) return;
    const stop = createFileTabListSync({ el: tabStripRef, contextOpen: () => false });
    onCleanup(stop);
  });

  createEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === "p") {
        event.preventDefault();
        event.stopPropagation();
        props.onOpenFilePicker();
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    onCleanup(() => window.removeEventListener("keydown", onKeyDown, { capture: true }));
  });

  return (
    <div class="oc-file-editor-pane">
      <Show when={renderedTabs().length > 0 || hasReviewPanel()} fallback={<div class="oc-file-empty-state">Choose a file from the tree to inspect or edit it.</div>}>
        <OpenCodeTabs
          value={activeValue()}
          onChange={(value) => {
            if (value === "review") {
              props.onSelectReview?.();
              return;
            }
            if (value === "empty") return;
            props.onActivateTab(value);
          }}
          variant="normal"
          class="h-full oc-file-editor-tabs"
        >
          <div class="sticky top-0 shrink-0 flex">
            <OpenCodeTabs.List ref={tabStripRef}>
              <Show when={hasReviewPanel()}>
                <OpenCodeTabs.Trigger value="review">
                  <div class="oc-file-review-tab-label">
                    <span class="oc-file-review-tab-title">Review</span>
                    <Show when={props.reviewCount}><span class="oc-file-review-tab-count">{props.reviewCount}</span></Show>
                  </div>
                </OpenCodeTabs.Trigger>
              </Show>
              <For each={renderedTabs()}>{(path) => (
                <OpenCodeTabs.Trigger
                  value={path}
                  onMiddleClick={() => props.onCloseTab(path)}
                  hideCloseButton
                  closeButton={
                    <IconButton
                      icon="close"
                      label={`Close ${path}`}
                      size="small"
                      class="oc-file-tab-close"
                      onClick={() => props.onCloseTab(path)}
                    />
                  }
                >
                  <OpenCodeFileVisual path={path} dirty={tabDirty(path)} changeMark={changeMarks().get(path)} />
                </OpenCodeTabs.Trigger>
              )}</For>
              <div class="oc-file-tab-add-slot">
                <IconButton icon="plus" label="Open file" class="oc-file-tab-add" onClick={props.onOpenFilePicker} />
              </div>
            </OpenCodeTabs.List>
          </div>

          <Show when={hasReviewPanel()}>
            <OpenCodeTabs.Content value="review" class="flex flex-col h-full overflow-hidden contain-strict">
              <Show when={activeValue() === "review"}>{props.reviewPanel?.()}</Show>
            </OpenCodeTabs.Content>
          </Show>

          <OpenCodeTabs.Content value="empty" class="flex flex-col h-full overflow-hidden contain-strict">
            <div class="oc-file-empty-state">Choose a file from the tree to inspect or edit it.</div>
          </OpenCodeTabs.Content>

          <For each={renderedTabs()}>{(path) => {
            const preview = () => props.previews[path];
            const editing = () => editingTabs()[path] ?? false;
            const canRenderTextSurface = () => Boolean(preview()?.exists && !preview()?.binary && !preview()?.tooLarge);

            return (
              <OpenCodeTabs.Content value={path} class="flex flex-col h-full overflow-hidden contain-strict">
                <OpenCodeFileTabContent
                  tab={path}
                  isActive={resolvedActiveTab() === path || props.activeTab.replaceAll("\\", "/").trim() === path}
                  openTabs={renderedTabs()}
                  buffers={props.buffers}
                  previews={props.previews}
                  loadingPath={props.loadingPath}
                  savingPath={props.savingPath}
                  sessionKey={props.sessionKey}
                  comments={props.comments}
                  promptItems={props.promptItems}
                  buffer={props.buffers[path] ?? ""}
                  preview={preview()}
                  editing={editing()}
                  canRenderTextSurface={canRenderTextSurface()}
                  tabDirty={tabDirty(path)}
                  findOpen={getFindState(path).open}
                  findQuery={getFindState(path).query}
                  findIndex={getFindState(path).index}
                  findMatches={findMatchesFor(path)}
                  reviewScrollState={reviewScrollState()}
                  editScrollState={editScrollState()}
                  editSelectionState={editSelectionState()}
                  onToggleEdit={() => setTabEditing(path, !editing())}
                  onSetFindOpen={(open) => setFindOpen(path, open)}
                  onSetFindQuery={(query) => setFindQuery(path, query)}
                  onMoveFindMatch={(direction) => moveFindMatch(path, direction)}
                  onFocusPreviewFind={() => fileSearchHandle()?.focus()}
                  onLoadFile={props.onLoadFile}
                  onRefreshFile={props.onRefreshFile}
                  onSave={props.onSave}
                  onDraftChange={(tab, value) => {
                    setTabEditing(tab, true);
                    props.onDraftChange(tab, value);
                  }}
                  onRegisterFindHandle={(handle) => setFileSearchHandle(() => handle)}
                  onSetReviewScrollState={(updater) => setReviewScrollState((current) => updater(current))}
                  onSetEditScrollState={(updater) => setEditScrollState((current) => updater(current))}
                  onSetEditSelectionState={(updater) => setEditSelectionState((current) => updater(current))}
                  onSetComments={props.onSetComments}
                  onSetPromptItems={props.onSetPromptItems}
                  onSearchFiles={props.onSearchFiles}
                />
              </OpenCodeTabs.Content>
            );
          }}</For>
        </OpenCodeTabs>
      </Show>
    </div>
  );
}
