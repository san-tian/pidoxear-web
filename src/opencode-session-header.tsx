import { Show } from "solid-js";
import { Button, Icon, IconButton, cx } from "./web-shared";

export type RuntimePhase = {
  label: string;
  detail?: string;
};

export function OpenCodeSessionHeader(props: {
  titleEditing: boolean;
  titleDraft: string;
  sessionName?: string;
  cwd?: string;
  modelLabel: string;
  isBusy: boolean;
  liveElapsed?: string;
  lastDuration?: string;
  runPhase: RuntimePhase;
  canArchive: boolean;
  canCompact: boolean;
  onStartRename: () => void;
  onArchive: () => void;
  onCompact: () => void;
  onTitleDraftChange: (value: string) => void;
  onRename: () => void;
  onCancelRename: () => void;
  titleInputRef: (el: HTMLInputElement | undefined) => void;
}) {
  return (
    <div class="oc-session-header-bar">
      <div class="oc-session-header-main">
        <Show
          when={props.titleEditing}
          fallback={
            <button class="oc-session-title-button" onDblClick={props.onStartRename}>
              <span class="oc-session-title-text">{props.sessionName || "Untitled session"}</span>
              <span class="oc-session-title-subtitle">{props.cwd || "Loading workspace..."}</span>
            </button>
          }
        >
          <div class="oc-title-editor">
            <input
              ref={props.titleInputRef}
              value={props.titleDraft}
              onInput={(event) => props.onTitleDraftChange(event.currentTarget.value)}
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
            <span class="oc-title-subtitle">{props.cwd || "Loading workspace..."}</span>
          </div>
        </Show>
      </div>
      <div class="oc-session-header-tools">
        <div class="oc-chip-row">
          <span class={cx("oc-status-chip", props.isBusy && "is-working")}>{props.runPhase.label}{props.isBusy && props.liveElapsed ? ` · ${props.liveElapsed}` : ""}</span>
          <Show when={!props.isBusy && props.lastDuration}><span class="oc-status-chip"><Icon name="clock" />{props.lastDuration}</span></Show>
          <span class="oc-status-chip">{props.modelLabel}</span>
        </div>
        <div class="oc-title-actions">
          <Button variant="secondary" size="normal" disabled={!props.canCompact} onClick={props.onCompact}>Compact</Button>
          <IconButton icon="edit" label="Rename session" onClick={props.onStartRename} />
          <IconButton icon="archive" label="Archive session" disabled={!props.canArchive} onClick={props.onArchive} />
        </div>
      </div>
    </div>
  );
}
