import { For, createEffect, onCleanup } from "solid-js";
import { backspaceIndent, indentSelection, insertIndentedNewline, outdentSelection, type OpenCodeTextSelection } from "./opencode-file-edit-ops";
import { createOpenCodeFileScrollSync, type OpenCodeFileScrollPos } from "./opencode-file-scroll-sync";

type ScrollPos = OpenCodeFileScrollPos;
type SelectionPos = OpenCodeTextSelection;

export function OpenCodeFileEditRuntime(props: {
  tab: string;
  active: boolean;
  buffer: string;
  findOpen: boolean;
  findIndex: number;
  findMatches: Array<{ start: number; end: number }>;
  scrollState: Record<string, ScrollPos>;
  selectionState: Record<string, SelectionPos>;
  onSetFindOpen: (open: boolean) => void;
  onSave: (path: string) => void;
  onDraftChange: (path: string, value: string) => void;
  onToggleEdit: () => void;
  onSetScrollState: (updater: (current: Record<string, ScrollPos>) => Record<string, ScrollPos>) => void;
  onSetSelectionState: (updater: (current: Record<string, SelectionPos>) => Record<string, SelectionPos>) => void;
}) {
  let editorRef: HTMLTextAreaElement | undefined;
  let gutterRef: HTMLDivElement | undefined;
  let selectionFrame: number | undefined;
  let focusFrame: number | undefined;
  const scrollSync = createOpenCodeFileScrollSync<HTMLTextAreaElement>({
    tab: () => props.tab,
    getPosition: (tab) => props.scrollState[tab],
    setPosition: (tab, pos) => props.onSetScrollState((current) => ({ ...current, [tab]: pos })),
  });

  const lineNumbers = () => Array.from({ length: Math.max(1, props.buffer.split("\n").length) }, (_, index) => index + 1);

  const updateSelectionState = (selection: SelectionPos) => {
    props.onSetSelectionState((current) => ({
      ...current,
      [props.tab]: selection,
    }));
  };

  const updateDraftAndSelection = (next: string, start: number, end = start) => {
    props.onDraftChange(props.tab, next);
    updateSelectionState({ start, end });
    if (selectionFrame !== undefined) cancelAnimationFrame(selectionFrame);
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = undefined;
      if (!editorRef?.isConnected) return;
      editorRef.focus();
      editorRef.setSelectionRange(start, end);
    });
  };

  const applyFindSelection = () => {
    const match = props.findMatches[props.findIndex];
    if (!editorRef || !match || !props.findOpen) return;
    editorRef.focus();
    editorRef.setSelectionRange(match.start, match.end);
    updateSelectionState({ start: match.start, end: match.end });
  };

  createEffect(() => {
    props.findOpen;
    props.findMatches;
    props.findIndex;
    props.tab;
    if (selectionFrame !== undefined) cancelAnimationFrame(selectionFrame);
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = undefined;
      applyFindSelection();
    });
  });

  createEffect(() => {
    if (!props.active || !editorRef) return;
    props.tab;
    props.findOpen;
    const selection = props.selectionState[props.tab];
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(() => {
      focusFrame = undefined;
      if (!editorRef?.isConnected || props.findOpen) return;
      editorRef.focus();
      if (!selection) return;
      const end = Math.min(selection.end, editorRef.value.length);
      const start = Math.min(selection.start, end);
      editorRef.setSelectionRange(start, end);
    });
  });

  onCleanup(() => {
    if (selectionFrame !== undefined) cancelAnimationFrame(selectionFrame);
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
  });

  return (
    <div class="oc-file-editor-body">
      <div ref={gutterRef} class="oc-file-editor-gutter" aria-hidden="true">
        <For each={lineNumbers()}>{(line) => <div class="oc-file-editor-line-number">{line}</div>}</For>
      </div>
      <textarea
        ref={(el) => {
          editorRef = el;
          scrollSync.bind(el);
          if (gutterRef) gutterRef.scrollTop = el.scrollTop;
        }}
        class="oc-file-editor-input"
        value={props.buffer}
        spellcheck={false}
        onInput={(event) => {
          props.onDraftChange(props.tab, event.currentTarget.value);
          updateSelectionState({
            start: event.currentTarget.selectionStart,
            end: event.currentTarget.selectionEnd,
          });
        }}
        onSelect={(event) => {
          updateSelectionState({
            start: event.currentTarget.selectionStart,
            end: event.currentTarget.selectionEnd,
          });
        }}
        onClick={(event) => {
          updateSelectionState({
            start: event.currentTarget.selectionStart,
            end: event.currentTarget.selectionEnd,
          });
        }}
        onScroll={(event) => {
          if (gutterRef) gutterRef.scrollTop = event.currentTarget.scrollTop;
          scrollSync.save({ x: event.currentTarget.scrollLeft, y: event.currentTarget.scrollTop });
        }}
        onKeyDown={(event) => {
          if (event.key === "Tab") {
            event.preventDefault();
            const next = event.shiftKey
              ? outdentSelection(event.currentTarget.value, {
                  start: event.currentTarget.selectionStart,
                  end: event.currentTarget.selectionEnd,
                })
              : indentSelection(event.currentTarget.value, {
                  start: event.currentTarget.selectionStart,
                  end: event.currentTarget.selectionEnd,
                });
            updateDraftAndSelection(next.value, next.selection.start, next.selection.end);
            return;
          }
          if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault();
            const next = insertIndentedNewline(event.currentTarget.value, {
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            });
            updateDraftAndSelection(next.value, next.selection.start, next.selection.end);
            return;
          }
          if (event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const next = backspaceIndent(event.currentTarget.value, {
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            });
            if (!next) return;
            event.preventDefault();
            updateDraftAndSelection(next.value, next.selection.start, next.selection.end);
            return;
          }
          if (event.key === "Escape" && props.findOpen) {
            event.preventDefault();
            props.onSetFindOpen(false);
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            props.onSave(props.tab);
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
            event.preventDefault();
            props.onSetFindOpen(true);
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "e") {
            event.preventDefault();
            props.onToggleEdit();
          }
        }}
      />
    </div>
  );
}
