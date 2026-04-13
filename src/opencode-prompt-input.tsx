import { For, Show, createEffect } from "solid-js";
import { Button, Icon, IconButton, basename, truncate, type WorkspacePromptContextItem } from "./web-shared";

function moveCaretToEnd(el: HTMLElement) {
  if (typeof window === "undefined") return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function OpenCodePromptInput(props: {
  value: string;
  contextItems: WorkspacePromptContextItem[];
  modelLabel: string;
  thinkingLabel: string;
  toolsLabel: string;
  isBusy: boolean;
  historyBrowseIndex: number;
  onValueChange: (value: string) => void;
  onRemoveContext: (key: string) => void;
  onRecallHistory: (direction: "up" | "down") => void;
  onSubmit: (behavior?: "steer" | "followUp") => void;
  onAbort: () => void;
}) {
  let editorRef: HTMLDivElement | undefined;

  // Default busy submits to follow-up so Enter does not unexpectedly steer into an active run.
  const submitCurrent = () => props.onSubmit(props.isBusy ? "followUp" : undefined);

  createEffect(() => {
    const el = editorRef;
    if (!el) return;
    const next = props.value;
    const current = el.innerText.replace(/\r/g, "");
    if (current === next) return;
    const focused = document.activeElement === el;
    el.innerText = next;
    if (focused) moveCaretToEnd(el);
  });

  return (
    <div class="oc-composer-dock relative w-full flex flex-col gap-0">
      <form
        data-dock-surface="shell"
        class="oc-composer-shell oc-composer-shell-opencode group/prompt-input"
        onSubmit={(event) => {
          event.preventDefault();
          submitCurrent();
        }}
      >
        <Show when={props.contextItems.length > 0}>
          <div class="oc-composer-context-strip">
            <For each={props.contextItems}>{(item) => (
              <div class="oc-composer-context-chip">
                <div class="oc-composer-context-chip-copy">
                  <strong>{basename(item.path)}</strong>
                  <span>{item.selection ? `Lines ${item.selection.startLine}-${item.selection.endLine}` : item.path}</span>
                  <Show when={item.comment}><em>{truncate(item.comment!, 80)}</em></Show>
                </div>
                <IconButton
                  icon="close"
                  label={`Remove ${basename(item.path)} context`}
                  class="oc-composer-context-chip-close"
                  onClick={() => props.onRemoveContext(item.key)}
                />
              </div>
            )}</For>
          </div>
        </Show>

        <div
          class="oc-composer-editor-wrap"
          onMouseDown={(event) => {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;
            if (target.closest('[data-action="prompt-attach"], [data-action="prompt-submit"]')) return;
            editorRef?.focus();
          }}
        >
          <div class="oc-composer-scroll">
            <div
              ref={editorRef}
              data-component="prompt-input"
              role="textbox"
              aria-multiline="true"
              aria-label="Prompt input"
              contenteditable="true"
              autocapitalize="sentences"
              autocorrect="on"
              spellcheck
              inputMode="text"
              onInput={(event) => props.onValueChange(event.currentTarget.innerText.replace(/\r/g, ""))}
              onPaste={(event) => {
                event.preventDefault();
                const text = event.clipboardData?.getData("text/plain") ?? "";
                document.execCommand("insertText", false, text);
              }}
              onKeyDown={(event) => {
                const mod = event.metaKey || event.ctrlKey;
                if (event.key === "ArrowUp" && !mod && !event.shiftKey && (!props.value.trim() || props.historyBrowseIndex >= 0)) {
                  event.preventDefault();
                  props.onRecallHistory("up");
                  return;
                }
                if (event.key === "ArrowDown" && !mod && !event.shiftKey && props.historyBrowseIndex >= 0) {
                  event.preventDefault();
                  props.onRecallHistory("down");
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submitCurrent();
                  return;
                }
                if (mod && event.key === "Enter") {
                  event.preventDefault();
                  submitCurrent();
                }
              }}
              class="oc-composer-editor-text select-text w-full pl-3 pr-2 pt-2 text-14-regular text-text-strong focus:outline-none whitespace-pre-wrap"
            />
            <Show when={!props.value.trim()}>
              <div class="oc-composer-placeholder oc-composer-editor-text absolute top-0 inset-x-0 w-full pl-3 pr-2 pt-2 pointer-events-none whitespace-pre-wrap text-14-regular text-text-weak">
                Ask OpenCode for Pi to inspect code, edit files, explain behavior, or continue the task...
              </div>
            </Show>
          </div>

          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 bottom-0"
            style={{
              height: "36px",
              background: "linear-gradient(to top, var(--surface-raised-stronger-non-alpha) calc(100% - 20px), transparent)",
            }}
          />

          <div class="pointer-events-none absolute bottom-2 right-2 flex items-center gap-2">
            <div class="flex items-center gap-1 pointer-events-auto">
              <Show
                when={props.isBusy}
                fallback={
                  <IconButton
                    data-action="prompt-submit"
                    icon="arrow-up"
                    label="Send"
                    variant="primary"
                    class="size-8"
                    onClick={() => props.onSubmit()}
                  />
                }
              >
                <div class="oc-busy-actions">
                  <Button variant="ghost" size="large" onClick={props.onAbort}>Stop</Button>
                  <Button variant="primary" size="large" onClick={() => props.onSubmit("followUp")}>Queue follow-up</Button>
                  <Button variant="secondary" size="large" onClick={() => props.onSubmit("steer")}>Steer now</Button>
                </div>
              </Show>
            </div>
          </div>

          <div class="pointer-events-none absolute bottom-2 left-2">
            <div class="pointer-events-auto">
              <Button data-action="prompt-attach" type="button" variant="ghost" class="size-8 p-0" disabled>
                <Icon name="plus" class="size-4.5" />
              </Button>
            </div>
          </div>
        </div>
      </form>
      <div data-dock-surface="tray" data-dock-attach="top" class="oc-composer-tray">
        <div class="oc-composer-tray-item"><Icon name="spark" /><span>{props.modelLabel}</span></div>
        <div class="oc-composer-tray-item"><Icon name="list" /><span>{props.thinkingLabel}</span></div>
        <div class="oc-composer-tray-item"><Icon name="activity" /><span>{props.toolsLabel}</span></div>
      </div>
    </div>
  );
}
