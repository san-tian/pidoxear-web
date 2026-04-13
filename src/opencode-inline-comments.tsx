import { createEffect, createMemo, createSignal, onCleanup, type Accessor, type JSX } from "solid-js";
import { render as renderSolid } from "solid-js/web";
import type { WorkspaceLineComment, WorkspaceSelectedLineRange } from "./web-shared";

type HoverCommentLine = {
  lineNumber: number;
  side?: "additions" | "deletions";
};

type AnnotationMeta =
  | { kind: "comment"; key: string; comment: WorkspaceLineComment }
  | { kind: "draft"; key: string; range: WorkspaceSelectedLineRange };

type Annotation = {
  lineNumber: number;
  side?: "additions" | "deletions";
  metadata: AnnotationMeta;
};

function cloneRange(range: WorkspaceSelectedLineRange | null) {
  return range ? { ...range } : null;
}

function selectionLabel(range: WorkspaceSelectedLineRange) {
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  return start === end ? `Line ${start}` : `Lines ${start}-${end}`;
}

function lineInSelectedRange(range: WorkspaceSelectedLineRange | null | undefined, line: number, side?: HoverCommentLine["side"]) {
  if (!range) return false;
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  if (line < start || line > end) return false;
  if (!side) return true;
  const first = range.side;
  const last = range.endSide ?? first;
  if (!first && !last) return true;
  if (!first || !last) return (first ?? last) === side;
  if (first === last) return first === side;
  if (line === start) return first === side;
  if (line === end) return last === side;
  return true;
}

function createHoverCommentUtility(props: {
  label: string;
  getHoveredLine: () => HoverCommentLine | undefined;
  onSelect: (line: HoverCommentLine) => void;
}) {
  if (typeof document === "undefined") return;

  const button = document.createElement("button");
  button.type = "button";
  button.ariaLabel = props.label;
  button.textContent = "+";
  button.style.width = "20px";
  button.style.height = "20px";
  button.style.display = "flex";
  button.style.alignItems = "center";
  button.style.justifyContent = "center";
  button.style.border = "none";
  button.style.borderRadius = "var(--radius-md)";
  button.style.background = "var(--icon-interactive-base)";
  button.style.color = "var(--white)";
  button.style.boxShadow = "var(--shadow-xs)";
  button.style.fontSize = "14px";
  button.style.lineHeight = "1";
  button.style.cursor = "pointer";
  button.style.position = "relative";
  button.style.left = "30px";
  button.style.top = "calc((var(--diffs-line-height, 24px) - 20px) / 2)";

  let line: HoverCommentLine | undefined;

  const sync = () => {
    const next = props.getHoveredLine();
    if (!next) return;
    line = next;
  };

  const loop = () => {
    if (!button.isConnected) return;
    sync();
    requestAnimationFrame(loop);
  };

  const open = () => {
    const next = props.getHoveredLine() ?? line;
    if (!next) return;
    props.onSelect(next);
  };

  requestAnimationFrame(loop);
  button.addEventListener("mouseenter", sync);
  button.addEventListener("mousemove", sync);
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    sync();
  });
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    sync();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    open();
  });

  return button;
}

function createAnnotationRenderer(props: {
  renderComment: (comment: WorkspaceLineComment) => JSX.Element;
  renderDraft: (range: WorkspaceSelectedLineRange) => JSX.Element;
}) {
  const nodes = new Map<string, { host: HTMLDivElement; dispose: VoidFunction; setMeta: (meta: AnnotationMeta) => void }>();

  const mount = (meta: AnnotationMeta) => {
    if (typeof document === "undefined") return;
    const host = document.createElement("div");
    host.setAttribute("data-prevent-autofocus", "");
    const [current, setCurrent] = createSignal(meta);

    const dispose = renderSolid(() => {
      const next = current();
      return next.kind === "comment" ? props.renderComment(next.comment) : props.renderDraft(next.range);
    }, host);

    const node = { host, dispose, setMeta: setCurrent };
    nodes.set(meta.key, node);
    return node;
  };

  const render = (annotation: Annotation) => {
    const meta = annotation.metadata;
    const node = nodes.get(meta.key) ?? mount(meta);
    if (!node) return;
    node.setMeta(meta);
    return node.host;
  };

  const reconcile = (annotations: Annotation[]) => {
    const nextKeys = new Set(annotations.map((annotation) => annotation.metadata.key));
    for (const [key, node] of nodes) {
      if (nextKeys.has(key)) continue;
      node.dispose();
      nodes.delete(key);
    }
  };

  const cleanup = () => {
    for (const [, node] of nodes) node.dispose();
    nodes.clear();
  };

  return { render, reconcile, cleanup };
}

export function createInlineCommentRuntime(props: {
  comments: Accessor<WorkspaceLineComment[]>;
  label: string;
  onSubmit: (input: { comment: string; selection: WorkspaceSelectedLineRange }) => void;
  onUpdate: (input: { id: string; comment: string; selection: WorkspaceSelectedLineRange }) => void;
  onDelete: (comment: WorkspaceLineComment) => void;
  onSelectRange: (range: WorkspaceSelectedLineRange | null) => void;
  selectedRange: Accessor<WorkspaceSelectedLineRange | null>;
}) {
  const [openedCommentId, setOpenedCommentId] = createSignal("");
  const [editingCommentId, setEditingCommentId] = createSignal("");
  const [draftRange, setDraftRange] = createSignal<WorkspaceSelectedLineRange | null>(null);
  const [draftText, setDraftText] = createSignal("");

  const annotations = createMemo<Annotation[]>(() => {
    const list = props.comments().map((comment) => ({
      lineNumber: Math.max(comment.selection.start, comment.selection.end),
      side: comment.selection.side,
      metadata: {
        kind: "comment" as const,
        key: `comment:${comment.id}`,
        comment,
      },
    }));

    const range = draftRange();
    if (!range) return list;
    return [
      ...list,
      {
        lineNumber: Math.max(range.start, range.end),
        side: range.side,
        metadata: {
          kind: "draft" as const,
          key: "draft:active",
          range,
        },
      },
    ];
  });

  const cancelDraft = () => {
    setDraftText("");
    setDraftRange(null);
    setEditingCommentId("");
  };

  const reset = () => {
    setOpenedCommentId("");
    cancelDraft();
  };

  const startDraft = (range?: WorkspaceSelectedLineRange | null) => {
    const next = range ? cloneRange(range) : cloneRange(props.selectedRange());
    if (!next) return;
    props.onSelectRange(next);
    setDraftRange(next);
    setDraftText("");
    setOpenedCommentId("");
    setEditingCommentId("");
  };

  const renderer = createAnnotationRenderer({
    renderComment: (comment) => {
      const isOpen = () => openedCommentId() === comment.id || editingCommentId() === comment.id;
      const isEditing = () => editingCommentId() === comment.id;
      return (
        <div data-component="line-comment" data-inline="" data-open={isOpen() ? "" : undefined}>
          <div data-slot="line-comment-popover" data-inline-body="">
            {isEditing() ? (
              <div data-slot="line-comment-editor">
                <textarea
                  data-slot="line-comment-textarea"
                  rows={3}
                  value={draftText()}
                  onInput={(event) => setDraftText(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Escape") {
                      event.preventDefault();
                      cancelDraft();
                      return;
                    }
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      const next = draftText().trim();
                      if (!next) return;
                      props.onUpdate({ id: comment.id, comment: next, selection: { ...comment.selection } });
                      cancelDraft();
                    }
                  }}
                />
                <div data-slot="line-comment-actions">
                  <div data-slot="line-comment-editor-label">{selectionLabel(comment.selection)}</div>
                  <button type="button" data-slot="line-comment-action" data-variant="ghost" onClick={cancelDraft}>Cancel</button>
                  <button
                    type="button"
                    data-slot="line-comment-action"
                    data-variant="primary"
                    disabled={draftText().trim().length === 0}
                    onClick={() => {
                      const next = draftText().trim();
                      if (!next) return;
                      props.onUpdate({ id: comment.id, comment: next, selection: { ...comment.selection } });
                      cancelDraft();
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div data-slot="line-comment-content">
                <div data-slot="line-comment-head">
                  <div data-slot="line-comment-text">{comment.comment}</div>
                  <div data-slot="line-comment-tools">
                    <button
                      type="button"
                      data-slot="line-comment-action"
                      data-variant="ghost"
                      onClick={() => {
                        props.onSelectRange({ ...comment.selection });
                        setDraftText(comment.comment);
                        setEditingCommentId(comment.id);
                        setDraftRange(null);
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" data-slot="line-comment-action" data-variant="ghost" onClick={() => props.onDelete(comment)}>
                      Delete
                    </button>
                  </div>
                </div>
                <div data-slot="line-comment-label">{selectionLabel(comment.selection)}</div>
              </div>
            )}
          </div>
        </div>
      );
    },
    renderDraft: (range) => (
      <div data-component="line-comment" data-inline="" data-open="">
        <div data-slot="line-comment-popover" data-inline-body="">
          <div data-slot="line-comment-editor">
            <textarea
              data-slot="line-comment-textarea"
              rows={3}
              value={draftText()}
              placeholder="Add a comment for this selection"
              onInput={(event) => setDraftText(event.currentTarget.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelDraft();
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  const next = draftText().trim();
                  if (!next) return;
                  props.onSubmit({ comment: next, selection: { ...range } });
                  cancelDraft();
                }
              }}
            />
            <div data-slot="line-comment-actions">
              <div data-slot="line-comment-editor-label">{selectionLabel(range)}</div>
              <button type="button" data-slot="line-comment-action" data-variant="ghost" onClick={cancelDraft}>Cancel</button>
              <button
                type="button"
                data-slot="line-comment-action"
                data-variant="primary"
                disabled={draftText().trim().length === 0}
                onClick={() => {
                  const next = draftText().trim();
                  if (!next) return;
                  props.onSubmit({ comment: next, selection: { ...range } });
                  cancelDraft();
                }}
              >
                Comment
              </button>
            </div>
          </div>
        </div>
      </div>
    ),
  });

  createEffect(() => {
    renderer.reconcile(annotations());
  });

  onCleanup(() => renderer.cleanup());

  const renderHoverUtility = (getHoveredLine: () => HoverCommentLine | undefined) =>
    createHoverCommentUtility({
      label: props.label,
      getHoveredLine,
      onSelect: (hovered) => {
        const current = props.selectedRange();
        if (current && lineInSelectedRange(current, hovered.lineNumber, hovered.side)) {
          startDraft(current);
          return;
        }
        const range: WorkspaceSelectedLineRange = { start: hovered.lineNumber, end: hovered.lineNumber };
        if (hovered.side) range.side = hovered.side;
        startDraft(range);
      },
    });

  return {
    annotations,
    renderAnnotation: renderer.render,
    renderHoverUtility,
    onLineSelected: (range: WorkspaceSelectedLineRange | null) => {
      props.onSelectRange(cloneRange(range));
      if (!range) {
        reset();
      }
    },
    onLineSelectionEnd: (range: WorkspaceSelectedLineRange | null) => {
      props.onSelectRange(cloneRange(range));
      if (!range) {
        reset();
      }
    },
    onLineNumberSelectionEnd: (range: WorkspaceSelectedLineRange | null) => {
      if (!range) return;
      startDraft(range);
    },
    openComment: (id: string, range: WorkspaceSelectedLineRange) => {
      setOpenedCommentId((current) => (current === id ? "" : id));
      props.onSelectRange({ ...range });
      setDraftRange(null);
      setEditingCommentId("");
    },
    startDraft,
    cancelDraft,
    reset,
  };
}
