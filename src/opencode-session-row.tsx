import { Show } from "solid-js";
import { IconButton, formatRelativeWhen, formatWhen, truncate, cx, type SessionSummary } from "./web-shared";

export function OpenCodeSessionRow(props: {
  item: SessionSummary;
  hasDraft: boolean;
  isCurrent: boolean;
  isEditing: boolean;
  sessionDraft: string;
  isBusy: boolean;
  onSwitch: () => void;
  onStartRename: () => void;
  onArchiveToggle: () => void;
  onSessionDraftChange: (value: string) => void;
  onRename: () => void;
  onCancelRename: () => void;
  inputRef: (el: HTMLInputElement | undefined) => void;
}) {
  const runtimeBadge = () => {
    if (!props.item.runtimeBusy && props.item.runtimeState !== "stale") return "";
    const label = (props.item.runtimeLabel || "").toLowerCase();
    if (label.includes("stale")) return "Stale";
    if (label.includes("shell")) return "Shell";
    if (label.includes("retry")) return "Retry";
    if (label.includes("compact")) return "Compact";
    return "Running";
  };
  const statusClass = () => {
    const label = runtimeBadge().toLowerCase();
    if (label.includes("stale")) return "is-stale";
    if (label.includes("shell")) return "is-shell";
    if (label.includes("retry")) return "is-retrying";
    if (label.includes("compact")) return "is-compacting";
    return "is-running";
  };
  const modifiedLabel = () => formatRelativeWhen(props.item.modified);
  const modifiedTitle = () => formatWhen(props.item.modified);
  const lastUserPreview = () => {
    const raw = (props.item.lastUserMessage || "").trim();
    if (!raw) return "";
    if (!props.item.name && raw === (props.item.firstMessage || "").trim()) return "";
    return truncate(raw, 64);
  };

  return (
    <div class={cx("oc-session-row", props.isCurrent && "is-active", props.item.archivedAt && "is-archived", props.item.runtimeBusy && "is-running", props.item.runtimeState === "stale" && "is-stale") }>
      <Show
        when={props.isEditing}
        fallback={
          <button type="button" class="oc-session-row-trigger" onClick={props.onSwitch}>
            <div class="oc-session-row-main oc-session-row-main-compact">
              <div class="oc-session-row-copy">
                <div class="oc-session-row-title-row oc-session-row-title-row-compact">
                <div class="oc-session-row-title">{truncate(props.item.name || props.item.firstMessage || "Untitled session", 56)}</div>
                <Show when={props.isCurrent}>
                  <span class="oc-current-pill">Current</span>
                </Show>
                <Show when={props.hasDraft}>
                  <span class="oc-session-draft-pill">Draft</span>
                </Show>
                </div>
                <Show when={lastUserPreview()}>
                  <div class="oc-session-row-meta" title={props.item.lastUserMessage || undefined}>{lastUserPreview()}</div>
                </Show>
                <Show when={modifiedLabel()}>
                  <div class="oc-session-row-submeta" title={modifiedTitle() ? `Last updated ${modifiedTitle()}` : undefined}>{modifiedLabel()}</div>
                </Show>
              </div>
            </div>
            <Show when={runtimeBadge()}>
              <span class={cx("oc-session-runtime-pill", statusClass(), props.item.runtimeActive && "is-active") }>
                <span class="oc-runtime-dot" aria-hidden="true" />
                {runtimeBadge()}
              </span>
            </Show>
          </button>
        }
      >
        <div class="oc-session-row-editor">
          <input
            ref={props.inputRef}
            value={props.sessionDraft}
            onInput={(event) => props.onSessionDraftChange(event.currentTarget.value)}
            onBlur={props.onRename}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                props.onRename();
              }
              if (event.key === "Escape") {
                event.preventDefault();
                props.onCancelRename();
              }
            }}
          />
        </div>
      </Show>
      <Show when={!props.isEditing}>
        <div class="oc-session-row-actions">
          <IconButton icon="edit" label="Rename session" class="oc-session-row-action" onClick={props.onStartRename} />
          <IconButton
            icon="archive"
            class="oc-session-row-action"
            label={props.item.archivedAt ? "Restore session" : "Archive session"}
            disabled={Boolean(props.isCurrent && props.isBusy)}
            onClick={props.onArchiveToggle}
          />
        </div>
      </Show>
    </div>
  );
}
