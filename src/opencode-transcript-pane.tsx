import { For, Show } from "solid-js";
import {
  type Message,
  type Turn,
  Button,
  Icon,
  collectContentText,
  countTextLines,
  cx,
  formatDuration,
  formatWhen,
  inlineCodeParts,
  normalizeTimestamp,
  splitRichText,
  summarizeText,
  toolCallPreview,
  toolLabel,
  turnDurationMs,
} from "./web-shared";

type RuntimePhase = {
  label: string;
  detail?: string;
};

const SHELL_TOOL_NAMES = new Set(["bash", "shell"]);
const EDIT_TOOL_NAMES = new Set(["edit", "write", "apply_patch"]);

function isShellToolName(name?: string) {
  return Boolean(name && SHELL_TOOL_NAMES.has(name));
}

function isEditToolName(name?: string) {
  return Boolean(name && EDIT_TOOL_NAMES.has(name));
}

function InlineText(props: { text: string }) {
  const parts = inlineCodeParts(props.text);
  return (
    <>
      {parts.map((part) =>
        part.startsWith("`") && part.endsWith("`") ? <code>{part.slice(1, -1)}</code> : part,
      )}
    </>
  );
}

function RichText(props: { text: string }) {
  return (
    <div class="oc-rich-text">
      <For each={splitRichText(props.text)}>{(segment) => {
        if (segment.type === "code") {
          return (
            <div class="oc-code-block">
              <Show when={segment.language}>
                <div class="oc-code-label">{segment.language}</div>
              </Show>
              <pre><code>{segment.value}</code></pre>
            </div>
          );
        }
        return (
          <For each={segment.value.split(/\n\n+/).filter(Boolean)}>{(paragraph) => (
            <p>
              {paragraph.split("\n").map((line, index, lines) => (
                <>
                  <InlineText text={line} />
                  <Show when={index < lines.length - 1}><br /></Show>
                </>
              ))}
            </p>
          )}</For>
        );
      }}</For>
    </div>
  );
}

function AssistantMeta(props: { text: string; meta?: string; copiedKey: string; copiedKeyState: string; onCopy: (text: string, key: string) => void }) {
  return (
    <div data-slot="text-part-copy-wrapper">
      <button class="oc-inline-copy" type="button" onClick={() => props.onCopy(props.text, props.copiedKey)}>
        <Icon name="copy" />
        <span>{props.copiedKeyState === props.copiedKey ? "Copied" : "Copy"}</span>
      </button>
      <Show when={props.meta}>
        <span data-slot="text-part-meta">{props.meta}</span>
      </Show>
    </div>
  );
}

function UserMessage(props: { message: Message }) {
  return (
    <article data-component="user-message">
      <div data-slot="user-message-body">
        <div data-slot="user-message-text">
          <RichText text={collectContentText(props.message.content)} />
        </div>
        <div data-slot="user-message-copy-wrapper">
          <span data-slot="user-message-meta">{formatWhen(props.message.timestamp)}</span>
        </div>
      </div>
    </article>
  );
}

function AssistantMessage(props: {
  text: string;
  meta?: string;
  copiedKey: string;
  copiedKeyState: string;
  onCopy: (text: string, key: string) => void;
}) {
  return (
    <article data-component="assistant-message">
      <div data-component="text-part">
        <div data-slot="text-part-body">
          <RichText text={props.text} />
        </div>
        <AssistantMeta {...props} />
      </div>
    </article>
  );
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getCustomDisplayText(message: Message): string {
  const rawText = collectContentText(message.content).trim();
  if (message.customType !== "claude-memory-ui-hint" || !isObjectRecord(message.details)) {
    return rawText;
  }

  const paths = Array.isArray(message.details.paths)
    ? message.details.paths.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  if (paths.length === 0) {
    return rawText;
  }

  const title = rawText.split(/\r?\n/).find((line) => line.trim().startsWith("## ")) || "## Memory Recall";
  return [title, "", `- Injected ${paths.length} memory file(s)`, "", ...paths.map((path) => `- ${path}`)].join("\n");
}

function getCustomDisplayPreview(message: Message, text: string): string {
  if (message.customType === "claude-memory-ui-hint" && isObjectRecord(message.details) && Array.isArray(message.details.paths)) {
    const count = message.details.paths.filter((value): value is string => typeof value === "string" && value.trim().length > 0).length;
    if (count > 0) {
      return `Injected ${count} memory file(s)`;
    }
  }
  return summarizeText(text) || `${countTextLines(text)} lines`;
}

function CustomDisplayMessage(props: {
  id: string;
  label: string;
  text: string;
  preview: string;
  when?: number | string;
  open: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <article class="oc-custom-note">
      <button type="button" class="oc-custom-note-trigger" aria-expanded={props.open} onClick={() => props.onToggle(props.id)}>
        <div class="oc-custom-note-main">
          <div class="oc-custom-note-top">
            <span class="oc-custom-note-label">{props.label}</span>
            <Show when={props.when}><span class="oc-custom-note-when">{formatWhen(props.when)}</span></Show>
          </div>
          <span class="oc-custom-note-preview">{props.preview}</span>
        </div>
        <span class={cx("oc-chevron", props.open && "is-open")}><Icon name="chevron-down" /></span>
      </button>
      <Show when={props.open}>
        <div class="oc-custom-note-body">
          <RichText text={props.text} />
        </div>
      </Show>
    </article>
  );
}

function InlineRuntimeStatus(props: { label: string; detail?: string }) {
  return (
    <article class="oc-inline-runtime-status" aria-live="polite">
      <div class="oc-inline-runtime-status-main">
        <span class="oc-live-dot" />
        <span>{props.label}</span>
      </div>
      <Show when={props.detail}>
        <div class="oc-inline-runtime-status-detail">{props.detail}</div>
      </Show>
    </article>
  );
}

function DetailSection(props: {
  id: string;
  label: string;
  preview: string;
  body: string;
  open: boolean;
  badge?: string;
  error?: boolean;
  variant?: "default" | "tool";
  onToggle: (id: string) => void;
}) {
  const showBadge = props.variant !== "tool" && props.badge;
  return (
    <div class={cx("oc-detail-card", props.variant === "tool" && "is-tool", props.error && "is-error")}>
      <button type="button" class="oc-detail-trigger" data-component="tool-trigger" aria-expanded={props.open} onClick={() => props.onToggle(props.id)}>
        <div data-slot="basic-tool-tool-trigger-content">
          <div data-slot="basic-tool-tool-info">
            <div data-slot="basic-tool-tool-info-structured">
              <div data-slot="basic-tool-tool-info-main">
                <span data-slot="basic-tool-tool-title">{props.label}</span>
                <span data-slot="basic-tool-tool-subtitle">{props.preview}</span>
              </div>
              <Show when={showBadge}><span class="oc-badge">{showBadge}</span></Show>
            </div>
          </div>
        </div>
        <span class={cx("oc-chevron", props.open && "is-open")}><Icon name="chevron-down" /></span>
      </button>
      <Show when={props.open}>
        <div class="oc-detail-body">
          <div class="oc-detail-scroll"><pre>{props.body}</pre></div>
        </div>
      </Show>
    </div>
  );
}

export function OpenCodeTranscriptPane(props: {
  turns: Turn[];
  hiddenTurns: number;
  totalTurns: number;
  loading?: boolean;
  optimisticPendingPrompt: Message | null;
  streamingPreviewMessage: Message | null;
  isBusy: boolean;
  runPhase: RuntimePhase;
  userScrolled: boolean;
  copiedKey: string;
  showReasoningSummaries: boolean;
  shellToolPartsExpanded: boolean;
  editToolPartsExpanded: boolean;
  sectionOpen: (id: string, fallback?: boolean) => boolean;
  onToggleSection: (id: string) => void;
  onCopy: (text: string, key: string) => void;
  onLoadEarlier: () => void;
  onJumpToBottom: () => void;
  onScroll: () => void;
  transcriptRef: (el: HTMLDivElement | undefined) => void;
}) {
  const renderTurn = (turn: Turn) => {
    const duration = turnDurationMs(turn);
    return (
      <section class="oc-turn-block">
        <Show when={turn.prompt}><UserMessage message={turn.prompt!} /></Show>
        <div data-slot="session-turn-assistant-content">
          <For each={turn.items}>{(item, index) => {
            if (item.role === "assistant") {
              const blocks = Array.isArray(item.content) ? item.content : [{ type: "text", text: collectContentText(item.content) }];
              const lastTextIndex = blocks.reduce((result, block, blockIndex) => (block?.type === "text" && block.text?.trim() ? blockIndex : result), -1);
              return (
                <For each={blocks}>{(block, blockIndex) => {
                  if (!block || typeof block !== "object") return null;
                  if (block.type === "text" && block.text?.trim()) {
                    const meta = [formatWhen(item.timestamp), duration ? formatDuration(duration) : ""].filter(Boolean).join(" · ");
                    return <AssistantMessage text={block.text} meta={blockIndex() === lastTextIndex ? meta : undefined} copiedKey={`${turn.id}:${index()}:${blockIndex()}`} copiedKeyState={props.copiedKey} onCopy={props.onCopy} />;
                  }
                  if (block.type === "thinking" && block.thinking?.trim()) {
                    const id = `${turn.id}:${index()}:thinking:${blockIndex()}`;
                    if (!props.showReasoningSummaries) return null;
                    return <DetailSection id={id} label="Reasoning" preview={summarizeText(block.thinking)} body={block.thinking} open={props.sectionOpen(id)} onToggle={props.onToggleSection} />;
                  }
                  if (block.type === "toolCall") {
                    const id = `${turn.id}:${index()}:tool:${blockIndex()}`;
                    const defaultOpen = isShellToolName(block.name) ? props.shellToolPartsExpanded : isEditToolName(block.name) ? props.editToolPartsExpanded : false;
                    return <DetailSection id={id} label={toolLabel(block.name)} preview={summarizeText(toolCallPreview(block.name, block.arguments))} badge={block.name} body={JSON.stringify(block.arguments ?? {}, null, 2)} open={props.sectionOpen(id, defaultOpen)} variant="tool" onToggle={props.onToggleSection} />;
                  }
                  return null;
                }}</For>
              );
            }
            if (item.role === "toolResult") {
              const id = `${turn.id}:${index()}:result`;
              const text = collectContentText(item.content) || JSON.stringify(item.content ?? {}, null, 2);
              const defaultOpen = isShellToolName(item.toolName) ? props.shellToolPartsExpanded : isEditToolName(item.toolName) ? props.editToolPartsExpanded : false;
              return <DetailSection id={id} label={item.toolName ? `${toolLabel(item.toolName)} result` : "Tool result"} preview={summarizeText(text) || `${countTextLines(text)} lines`} badge={item.toolName} body={text} error={Boolean(item.isError)} open={props.sectionOpen(id, defaultOpen)} variant="tool" onToggle={props.onToggleSection} />;
            }
            if (item.role === "bashExecution") {
              const id = `${turn.id}:${index()}:bash`;
              return <DetailSection id={id} label="Shell output" preview={summarizeText(item.output) || `${countTextLines(item.output)} lines`} body={String(item.output ?? "")} open={props.sectionOpen(id, props.shellToolPartsExpanded)} variant="tool" onToggle={props.onToggleSection} />;
            }
            if (item.role === "custom" && item.display) {
              const text = getCustomDisplayText(item);
              if (!text.trim()) return null;
              const id = `${turn.id}:${index()}:custom`;
              const defaultOpen = item.customType !== "claude-memory-ui-hint";
              return (
                <CustomDisplayMessage
                  id={id}
                  label={item.customType || "Extension"}
                  text={text}
                  preview={getCustomDisplayPreview(item, text)}
                  when={item.timestamp}
                  open={props.sectionOpen(id, defaultOpen)}
                  onToggle={props.onToggleSection}
                />
              );
            }
            return null;
          }}</For>
        </div>
      </section>
    );
  };

  return (
    <div class="oc-transcript-shell">
      <Show when={props.userScrolled}>
        <button class="oc-scroll-jump" type="button" onClick={props.onJumpToBottom}>
          <Icon name="arrow-down-to-line" />
        </button>
      </Show>
      <div ref={props.transcriptRef} class="oc-transcript-scroll" onScroll={props.onScroll}>
        <div class="oc-transcript-inner">
          <Show
            when={!props.loading}
            fallback={
              <div class="oc-transcript-loading" aria-hidden="true">
                <For each={[1, 2, 3]}>{(row) => (
                  <div class={cx("oc-transcript-skeleton-row", row % 2 === 0 && "is-user")}>
                    <div class="oc-skeleton-line oc-skeleton-title" />
                    <div class="oc-skeleton-line oc-skeleton-body" />
                    <div class="oc-skeleton-line oc-skeleton-meta" />
                  </div>
                )}</For>
              </div>
            }
          >
            <Show when={props.hiddenTurns > 0}>
              <Button variant="ghost" size="large" class="oc-load-earlier" onClick={props.onLoadEarlier}>
                Load earlier turns ({props.hiddenTurns})
              </Button>
            </Show>
            <For each={props.turns}>{(turn) => renderTurn(turn)}</For>
            <Show when={props.optimisticPendingPrompt}>
              {(message) => renderTurn({ id: `pending-${message().timestamp ?? "current"}`, prompt: message(), items: [] })}
            </Show>
            <Show when={props.streamingPreviewMessage}>
              {(message) => renderTurn({ id: `streaming-${message().timestamp ?? "current"}`, prompt: null, items: [message()] })}
            </Show>
            <Show when={props.isBusy}>
              <InlineRuntimeStatus label={props.runPhase.label} detail={props.runPhase.detail} />
            </Show>
          </Show>
        </div>
      </div>
    </div>
  );
}
