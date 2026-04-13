import { Match, Show, Switch, createEffect, createMemo, createSignal, on } from "solid-js";
import type { FileSearchHandle } from "./opencode-file-viewer";
import { File as OpenCodeFileViewer } from "./opencode-file-viewer";
import { sampledChecksum } from "./opencode-encode";
import { createInlineCommentRuntime } from "./opencode-inline-comments";
import { OpenCodeCommentsProvider, useComments } from "./opencode-comments-context";
import { OpenCodeFileProvider, selectionFromLines, useFile } from "./opencode-file-context";
import { createOpenCodeFileScrollSync, type OpenCodeFileScrollPos } from "./opencode-file-scroll-sync";
import { OpenCodePromptProvider, usePrompt } from "./opencode-prompt-context";
import { OpenCodeScrollView } from "./opencode-scroll-view";
import { getOpenCodeSessionHandoff, setOpenCodeSessionHandoff } from "./opencode-session-handoff";
import { createOpenCodeSessionTabs } from "./opencode-session-tabs";
import { OpenCodeSessionLayoutProvider, useSessionLayout } from "./opencode-session-layout";
import { Button, type WorkspaceFile, type WorkspaceLineComment, type WorkspacePromptContextItem, type WorkspaceSelectedLineRange } from "./web-shared";

type ScrollPos = OpenCodeFileScrollPos;

function previewSelectedLines(source: string, range: WorkspaceSelectedLineRange) {
  const start = Math.max(1, Math.min(range.start, range.end));
  const end = Math.max(range.start, range.end);
  return source.split("\n").slice(start - 1, end).slice(0, 6).join("\n");
}

function formatSelection(range: WorkspaceSelectedLineRange) {
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  return start === end ? `Line ${start}` : `Lines ${start}-${end}`;
}

function buildContextItem(input: {
  path: string;
  selection: WorkspaceSelectedLineRange;
  preview: string;
  comment?: string;
  commentID?: string;
  commentOrigin?: "review" | "file";
}): WorkspacePromptContextItem {
  const selection = selectionFromLines(input.selection);
  return {
    key: `file:${input.path}:${selection.startLine}:${selection.endLine}:${input.commentID ?? input.comment ?? ""}`,
    type: "file",
    path: input.path,
    selection,
    comment: input.comment,
    commentID: input.commentID,
    commentOrigin: input.commentOrigin,
    preview: input.preview,
  };
}

function ReviewSurface(props: {
  tab: string;
  onEnterEdit: () => void;
  onRegisterFindHandle?: (handle: FileSearchHandle | null) => void;
}) {
  const file = useFile();
  const comments = useComments();
  const prompt = usePrompt();
  const layout = useSessionLayout();
  const sessionTabs = createOpenCodeSessionTabs({
    active: () => layout.tabs().active() ?? "",
    all: () => layout.tabs().all(),
    pathFromTab: file.pathFromTab,
    normalizeTab: (tab) => (tab.startsWith("file://") ? file.tab(tab) : tab),
  });
  const [findHandle, setFindHandle] = createSignal<FileSearchHandle | null>(null);
  const scrollSync = createOpenCodeFileScrollSync<HTMLDivElement>({
    tab: () => props.tab,
    getPosition: (tab) => layout.view().scroll(tab),
    setPosition: (tab, pos) => layout.view().setScroll(tab, pos),
    getCodeElements: (viewport) => {
      const host = viewport.querySelector("diffs-container");
      if (!(host instanceof HTMLElement)) return [];

      const root = host.shadowRoot;
      if (!root) return [];

      return Array.from(root.querySelectorAll("[data-code]")).filter(
        (node): node is HTMLElement => node instanceof HTMLElement && node.clientWidth > 0,
      );
    },
  });

  const search = {
    register: (handle: FileSearchHandle | null) => setFindHandle(() => handle),
  };

  createEffect(() => {
    props.onRegisterFindHandle?.(findHandle());
  });

  const activeTab = createMemo(() => sessionTabs.activeFileTab() ?? props.tab);
  const path = createMemo(() => file.pathFromTab(activeTab()));
  const state = createMemo(() => {
    const current = path();
    return current ? file.get(current) : undefined;
  });
  const content = createMemo(() => state()?.content?.content ?? "");
  const selectedRange = createMemo(() => {
    const current = path();
    if (!current) return null;
    return file.selectedLines(current) ?? getOpenCodeSessionHandoff(layout.sessionKey())?.files[current] ?? null;
  });
  const fileComments = createMemo(() => {
    const current = path();
    return current ? comments.list(current) : [];
  });
  const commentedLines = createMemo(() => fileComments().map((item) => item.selection));
  const selectionPreview = createMemo(() => {
    const range = selectedRange();
    if (!range) return "";
    return previewSelectedLines(content(), range);
  });
  const hasSelection = createMemo(() => Boolean(selectedRange()));

  createEffect(() => {
    const focus = comments.focus();
    const currentPath = path();
    if (!focus || !currentPath || focus.file !== currentPath) return;
    const match = comments.list(currentPath).find((item) => item.id === focus.id);
    if (!match) return;
    file.setSelectedLines(currentPath, { ...match.selection });
    comments.clearFocus();
  });

  const inlineComments = createInlineCommentRuntime({
    comments: fileComments,
    label: "Comment on selection",
    onSubmit: ({ comment, selection }) => {
      const currentPath = path();
      if (!currentPath) return;
      const saved = comments.add({ file: currentPath, selection, comment });
      prompt.context.add(
        buildContextItem({
          path: currentPath,
          selection,
          preview: previewSelectedLines(content(), selection),
          comment,
          commentID: saved.id,
          commentOrigin: "file",
        }),
      );
    },
    onUpdate: ({ id, comment, selection }) => {
      const currentPath = path();
      if (!currentPath) return;
      comments.update(currentPath, id, comment);
      prompt.context.updateComment(currentPath, id, {
        comment,
        preview: previewSelectedLines(content(), selection),
      });
    },
    onDelete: (comment) => {
      comments.remove(comment.file, comment.id);
      prompt.context.removeComment(comment.file, comment.id);
    },
    onSelectRange: (range) => {
      const currentPath = path();
      if (!currentPath) return;
      file.setSelectedLines(currentPath, range);
    },
    selectedRange,
  });

  createEffect(
    on(
      path,
      () => {
        inlineComments.reset();
      },
      { defer: true },
    ),
  );

  const clearSelection = () => {
    const currentPath = path();
    if (!currentPath) return;
    file.setSelectedLines(currentPath, null);
    inlineComments.cancelDraft();
  };

  let prev = {
    loaded: false,
    ready: false,
    active: false,
  };

  createEffect(() => {
    const loaded = !!state()?.loaded;
    const ready = file.ready();
    const active = activeTab() === props.tab;
    const restore = (loaded && !prev.loaded) || (ready && !prev.ready) || (active && loaded && !prev.active);
    prev = { loaded, ready, active };
    if (!restore) return;
    scrollSync.queueRestore();
  });

  const addSelectionToPrompt = () => {
    const currentPath = path();
    const range = selectedRange();
    if (!currentPath || !range) return;
    prompt.context.add(
      buildContextItem({
        path: currentPath,
        selection: range,
        preview: selectionPreview(),
        commentOrigin: "file",
      }),
    );
  };

  return (
    <div class="oc-file-review-shell">
      <OpenCodeScrollView
        class="h-full"
        viewportRef={scrollSync.bind}
        onScroll={scrollSync.handleScroll as never}
      >
        <Switch>
          <Match when={state()?.loaded}>
            <div class="relative overflow-hidden pb-32" onDblClick={props.onEnterEdit}>
              <OpenCodeFileViewer
                mode="text"
                file={{
                  name: path() ?? props.tab,
                  contents: content(),
                  cacheKey: sampledChecksum(content()) ?? (path() ?? props.tab),
                }}
                search={search}
                class="oc-opencode-file-viewer select-text"
                enableLineSelection
                enableHoverUtility
                selectedLines={selectedRange() ?? undefined}
                commentedLines={commentedLines()}
                annotations={inlineComments.annotations()}
                renderAnnotation={inlineComments.renderAnnotation}
                renderHoverUtility={inlineComments.renderHoverUtility}
                onRendered={() => scrollSync.queueRestore()}
                onLineSelected={(range) => inlineComments.onLineSelected(range as WorkspaceSelectedLineRange | null)}
                onLineSelectionEnd={(range) => inlineComments.onLineSelectionEnd(range as WorkspaceSelectedLineRange | null)}
                onLineNumberSelectionEnd={(range) => inlineComments.onLineNumberSelectionEnd(range as WorkspaceSelectedLineRange | null)}
              />
            </div>
          </Match>
          <Match when={state()?.loading}>
            <div class="px-6 py-4 text-text-weak">Loading...</div>
          </Match>
          <Match when={state()?.error}>{(error) => <div class="px-6 py-4 text-text-weak">{error()}</div>}</Match>
        </Switch>
      </OpenCodeScrollView>

      <Show when={hasSelection()}>
        <div class="oc-file-selection-dock">
          <div class="oc-file-selection-copy">
            <strong>{selectedRange() ? formatSelection(selectedRange()!) : "Selection"}</strong>
            <Show when={selectionPreview()}><span>{selectionPreview()}</span></Show>
          </div>
          <div class="oc-file-selection-actions">
            <Button variant="ghost" size="normal" onClick={clearSelection}>Clear</Button>
            <Button variant="ghost" size="normal" onClick={() => inlineComments.startDraft(selectedRange())}>Comment</Button>
            <Button variant="secondary" size="normal" onClick={addSelectionToPrompt}>Add to prompt</Button>
          </div>
        </div>
      </Show>
    </div>
  );
}

export function OpenCodeFileReviewRuntime(props: {
  sessionKey: string;
  tab: string;
  activeTab: string;
  openTabs: string[];
  previews: Record<string, WorkspaceFile>;
  buffers: Record<string, string>;
  loadingPath: string;
  scrollState: Record<string, ScrollPos>;
  comments: Record<string, WorkspaceLineComment[]>;
  promptItems: WorkspacePromptContextItem[];
  onRegisterFindHandle?: (handle: FileSearchHandle | null) => void;
  onEnterEdit: () => void;
  onSetScrollState: (updater: (current: Record<string, ScrollPos>) => Record<string, ScrollPos>) => void;
  onSetComments: (updater: (current: Record<string, WorkspaceLineComment[]>) => Record<string, WorkspaceLineComment[]>) => void;
  onSetPromptItems: (updater: (current: WorkspacePromptContextItem[]) => WorkspacePromptContextItem[]) => void;
  onLoadFile: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => Promise<void> | void;
  onSearchFiles: (query: string) => Promise<string[]>;
}) {
  const [selectedLines, setSelectedLines] = createSignal<Record<string, WorkspaceSelectedLineRange | null>>(
    getOpenCodeSessionHandoff(props.sessionKey)?.files ?? {},
  );

  createEffect(() => {
    setOpenCodeSessionHandoff(props.sessionKey, { files: selectedLines() });
  });

  return (
    <OpenCodeSessionLayoutProvider
      sessionKey={() => props.sessionKey}
      activeTab={() => props.activeTab}
      openTabs={() => props.openTabs}
      scrollState={() => props.scrollState}
      setScrollState={props.onSetScrollState}
    >
      <OpenCodePromptProvider items={() => props.promptItems} setItems={props.onSetPromptItems}>
        <OpenCodeCommentsProvider comments={() => props.comments} setComments={props.onSetComments}>
          <OpenCodeFileProvider
            previews={() => props.previews}
            buffers={() => props.buffers}
            loadingPath={() => props.loadingPath}
            selectedLines={() => selectedLines()}
            setSelectedLinesState={(updater) => setSelectedLines((current) => updater(current))}
            onLoad={props.onLoadFile}
            onSearchFiles={props.onSearchFiles}
          >
            <ReviewSurface
              tab={props.tab}
              onEnterEdit={props.onEnterEdit}
              onRegisterFindHandle={props.onRegisterFindHandle}
            />
          </OpenCodeFileProvider>
        </OpenCodeCommentsProvider>
      </OpenCodePromptProvider>
    </OpenCodeSessionLayoutProvider>
  );
}
