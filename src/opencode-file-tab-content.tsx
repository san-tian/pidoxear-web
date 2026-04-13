import { Show, createEffect, onCleanup } from "solid-js";
import { OpenCodeFileEditRuntime } from "./opencode-file-edit-runtime";
import type { FileSearchHandle } from "./opencode-file-viewer";
import { OpenCodeFileMedia } from "./opencode-file-media";
import { OpenCodeFileReviewRuntime } from "./opencode-file-review-runtime";
import { Button, IconButton, formatBytes, type WorkspaceFile, type WorkspaceLineComment, type WorkspacePromptContextItem } from "./web-shared";

type ScrollPos = { x: number; y: number };
type SelectionPos = { start: number; end: number };

export function OpenCodeFileTabContent(props: {
  tab: string;
  isActive: boolean;
  openTabs: string[];
  buffers: Record<string, string>;
  previews: Record<string, WorkspaceFile>;
  loadingPath: string;
  savingPath: string;
  sessionKey: string;
  comments: Record<string, WorkspaceLineComment[]>;
  promptItems: WorkspacePromptContextItem[];
  buffer: string;
  preview?: WorkspaceFile;
  editing: boolean;
  canRenderTextSurface: boolean;
  tabDirty: boolean;
  findOpen: boolean;
  findQuery: string;
  findIndex: number;
  findMatches: Array<{ start: number; end: number }>;
  reviewScrollState: Record<string, ScrollPos>;
  editScrollState: Record<string, ScrollPos>;
  editSelectionState: Record<string, SelectionPos>;
  onToggleEdit: () => void;
  onSetFindOpen: (open: boolean) => void;
  onSetFindQuery: (value: string) => void;
  onMoveFindMatch: (direction: 1 | -1) => void;
  onFocusPreviewFind: () => void;
  onLoadFile: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => Promise<void> | void;
  onRefreshFile: (path: string) => void;
  onSave: (path: string) => void;
  onDraftChange: (path: string, value: string) => void;
  onRegisterFindHandle: (handle: FileSearchHandle | null) => void;
  onSetReviewScrollState: (updater: (current: Record<string, ScrollPos>) => Record<string, ScrollPos>) => void;
  onSetEditScrollState: (updater: (current: Record<string, ScrollPos>) => Record<string, ScrollPos>) => void;
  onSetEditSelectionState: (updater: (current: Record<string, SelectionPos>) => Record<string, SelectionPos>) => void;
  onSetComments: (updater: (current: Record<string, WorkspaceLineComment[]>) => Record<string, WorkspaceLineComment[]>) => void;
  onSetPromptItems: (updater: (current: WorkspacePromptContextItem[]) => WorkspacePromptContextItem[]) => void;
  onSearchFiles: (query: string) => Promise<string[]>;
}) {
  let findInputRef: HTMLInputElement | undefined;

  createEffect(() => {
    if (!props.findOpen || !props.isActive) return;
    requestAnimationFrame(() => {
      findInputRef?.focus();
      findInputRef?.select();
    });
  });

  createEffect(() => {
    if (typeof window === "undefined") return;

    const canToggleEdit = () => props.canRenderTextSurface && props.preview?.editable !== false;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!props.isActive) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === "f" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();

        if (props.editing) {
          props.onSetFindOpen(true);
          return;
        }

        props.onFocusPreviewFind();
        return;
      }

      if (key === "s" && !event.shiftKey && props.editing && props.tabDirty && props.preview?.editable !== false) {
        event.preventDefault();
        event.stopPropagation();
        props.onSave(props.tab);
        return;
      }

      if (key === "e" && !event.shiftKey && canToggleEdit()) {
        event.preventDefault();
        event.stopPropagation();
        props.onToggleEdit();
        return;
      }

      if (key === "g" && props.editing && props.findOpen && props.findMatches.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        props.onMoveFindMatch(event.shiftKey ? -1 : 1);
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    onCleanup(() => window.removeEventListener("keydown", onKeyDown, { capture: true }));
  });

  return (
    <div class="oc-file-stage">
      <div class="oc-file-stage-head">
        <div class="oc-file-stage-meta">
          <div class="oc-file-stage-path">{props.tab}</div>
          <div class="oc-file-stage-subtitle">
            <Show when={props.preview?.size}><span>{formatBytes(props.preview?.size)}</span></Show>
            <Show when={props.preview?.tooLarge}><span>Too large for inline editing</span></Show>
            <Show when={!props.preview?.tooLarge && props.preview?.editable === false}><span>Read only</span></Show>
            <Show when={!props.preview?.tooLarge && props.tabDirty}><span>Unsaved changes</span></Show>
            <Show when={!props.preview?.tooLarge && !props.tabDirty && props.preview?.exists}><span>Saved</span></Show>
          </div>
        </div>
        <div class="oc-file-stage-actions">
          <Show when={props.canRenderTextSurface && props.preview?.editable !== false}>
            <Button variant="ghost" size="normal" onClick={props.onToggleEdit}>
              {props.editing ? "Preview" : "Edit"}
            </Button>
          </Show>
          <Show when={props.findOpen && props.editing}>
            <div class="oc-file-find-shell">
              <input
                ref={findInputRef}
                class="oc-file-find-input"
                value={props.findQuery}
                placeholder="Find in file"
                onInput={(event) => props.onSetFindQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    props.onMoveFindMatch(event.shiftKey ? -1 : 1);
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    props.onSetFindOpen(false);
                    props.onSetFindQuery("");
                  }
                }}
              />
              <span class="oc-file-find-count">{props.findMatches.length ? `${props.findIndex + 1}/${props.findMatches.length}` : "0"}</span>
              <Button variant="ghost" size="normal" onClick={() => props.onMoveFindMatch(-1)}>Prev</Button>
              <Button variant="ghost" size="normal" onClick={() => props.onMoveFindMatch(1)}>Next</Button>
              <IconButton icon="close" label="Close find" class="oc-file-find-close" onClick={() => { props.onSetFindOpen(false); props.onSetFindQuery(""); }} />
            </div>
          </Show>
          <Show when={!props.findOpen || !props.editing}>
            <Button variant="ghost" size="normal" onClick={() => {
              if (props.editing) {
                props.onSetFindOpen(true);
                return;
              }
              props.onFocusPreviewFind();
            }}>
              Find
            </Button>
          </Show>
          <Button variant="ghost" size="normal" onClick={() => props.onRefreshFile(props.tab)}>Reload</Button>
          <Button variant="secondary" size="normal" disabled={!props.tabDirty || props.savingPath === props.tab || props.preview?.editable === false} onClick={() => props.onSave(props.tab)}>
            {props.savingPath === props.tab ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>

      <div class="oc-file-stage-body">
        <Show when={props.loadingPath !== props.tab} fallback={<div class="px-6 py-4 text-text-weak">Loading...</div>}>
          <Show when={props.preview?.exists} fallback={<div class="px-6 py-4 text-text-weak">This file is unavailable or no longer exists.</div>}>
            <Show
              when={!props.preview?.binary}
              fallback={
                <div class="oc-file-media-shell">
                  <div class="oc-file-media-header">
                    <span>{props.preview?.mimeType ?? "Binary file"}</span>
                    <Show when={props.preview?.contentUrl}>
                      <a class="oc-file-media-link" href={props.preview?.contentUrl} target="_blank" rel="noreferrer">
                        Open raw file
                      </a>
                    </Show>
                  </div>
                  <OpenCodeFileMedia
                    path={props.tab}
                    file={props.preview}
                    fallback={() => <div class="px-6 py-4 text-text-weak">Binary file content cannot be displayed inline yet.</div>}
                  />
                </div>
              }
            >
              <Show when={!props.preview?.tooLarge} fallback={<div class="px-6 py-4 text-text-weak">This file is too large to edit inline right now. Open it from the workspace directly for a full editor.</div>}>
                <Show
                  when={props.editing}
                  fallback={
                    <div class="relative pt-2 flex-1 min-h-0 overflow-hidden">
                      <OpenCodeFileReviewRuntime
                        sessionKey={props.sessionKey}
                        tab={props.tab}
                        activeTab={props.tab}
                        openTabs={props.openTabs}
                        previews={props.previews}
                        buffers={props.buffers}
                        loadingPath={props.loadingPath}
                        scrollState={props.reviewScrollState}
                        comments={props.comments}
                        promptItems={props.promptItems}
                        onRegisterFindHandle={props.onRegisterFindHandle}
                        onEnterEdit={props.onToggleEdit}
                        onSetScrollState={props.onSetReviewScrollState}
                        onSetComments={props.onSetComments}
                        onSetPromptItems={props.onSetPromptItems}
                        onLoadFile={props.onLoadFile}
                        onSearchFiles={props.onSearchFiles}
                      />
                    </div>
                  }
                >
                  <OpenCodeFileEditRuntime
                    tab={props.tab}
                    active={props.isActive}
                    buffer={props.buffer}
                    findOpen={props.findOpen}
                    findIndex={props.findIndex}
                    findMatches={props.findMatches}
                    scrollState={props.editScrollState}
                    selectionState={props.editSelectionState}
                    onSetFindOpen={props.onSetFindOpen}
                    onSave={props.onSave}
                    onDraftChange={props.onDraftChange}
                    onToggleEdit={props.onToggleEdit}
                    onSetScrollState={props.onSetEditScrollState}
                    onSetSelectionState={props.onSetEditSelectionState}
                  />
                </Show>
              </Show>
            </Show>
          </Show>
        </Show>
      </div>
    </div>
  );
}
