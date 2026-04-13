import { createMemo } from "solid-js";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type MessageBlock = {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  arguments?: JsonValue;
};

export type Message = {
  role?: string;
  timestamp?: number;
  content?: string | MessageBlock[] | JsonValue;
  output?: string;
  toolName?: string;
  isError?: boolean;
  customType?: string;
  display?: boolean;
  details?: JsonValue;
};

export type SessionSummary = {
  path: string;
  cwd?: string;
  name?: string;
  firstMessage?: string;
  lastUserMessage?: string;
  modified?: number | string;
  messageCount: number;
  archivedAt?: number;
  runtimeBusy?: boolean;
  runtimeLabel?: string;
  runtimeActive?: boolean;
  runtimeState?: "idle" | "running" | "bash" | "compacting" | "retrying" | "stale";
};

export type Model = {
  provider: string;
  id: string;
};

export type ToolInfo = {
  name: string;
  description?: string;
  sourceInfo?: {
    source?: string;
    path?: string;
  };
};

export type ExtensionStatus = {
  key: string;
  text: string;
};

export type ExtensionNotice = {
  id: string;
  level: "info" | "warning" | "error";
  message: string;
  timestamp: number;
};

export type LoadedRuntimeResource = {
  name: string;
  path: string;
  description?: string;
  source?: string;
  meta?: string;
};

export type LoadedRuntimeResources = {
  extensions?: LoadedRuntimeResource[];
  skills?: LoadedRuntimeResource[];
  promptTemplates?: LoadedRuntimeResource[];
  agentsFiles?: LoadedRuntimeResource[];
};

export type Snapshot = {
  cwd?: string;
  sessionFile?: string;
  sessionName?: string;
  loadingSession?: boolean;
  passiveView?: boolean;
  backgroundBusy?: boolean;
  backgroundSessionFile?: string;
  backgroundSessionName?: string;
  isStreaming?: boolean;
  isCompacting?: boolean;
  isRetrying?: boolean;
  isBashRunning?: boolean;
  steeringMode?: string;
  followUpMode?: string;
  thinkingLevel?: string;
  availableThinkingLevels?: string[];
  supportsThinking?: boolean;
  model?: Model | null;
  messages?: Message[];
  pendingMessages?: {
    steering?: string[];
    followUp?: string[];
  };
  activeTools?: string[];
  tools?: ToolInfo[];
  availableModels?: Model[];
  contextUsage?: { percent?: number } | null;
  stats?: {
    totalMessages?: number;
    toolCalls?: number;
    cost?: number;
  };
  resources?: LoadedRuntimeResources;
  extensionStatuses?: ExtensionStatus[];
  extensionNotices?: ExtensionNotice[];
};

export type ActivityItem = {
  id: string;
  tone: "neutral" | "success" | "error";
  title: string;
  body: string;
  when: string;
};

export type WorkspaceChange = {
  file: string;
  status: string;
  additions: number;
  deletions: number;
  diff: string;
  truncated?: boolean;
};

export type WorkspaceState = {
  branch?: string;
  clean: boolean;
  changes: WorkspaceChange[];
};

export type WorkspaceTreeEntry = {
  name: string;
  path: string;
  kind: "file" | "directory";
};

export type DirectorySearchResult = {
  path: string;
  runtimeBusy?: boolean;
  runtimeLabel?: string;
  runtimeActive?: boolean;
  runtimeState?: "idle" | "running" | "bash" | "compacting" | "retrying" | "stale";
};

export type WorkspaceFile = {
  exists: boolean;
  path: string;
  content: string;
  editable?: boolean;
  tooLarge?: boolean;
  binary?: boolean;
  mimeType?: string;
  contentUrl?: string;
  size?: number;
  truncated?: boolean;
};

export type WorkspaceSelectedLineRange = {
  start: number;
  end: number;
  side?: "additions" | "deletions";
  endSide?: "additions" | "deletions";
};

export type WorkspaceFileSelection = {
  startLine: number;
  endLine: number;
};

export type WorkspaceLineComment = {
  id: string;
  file: string;
  selection: WorkspaceSelectedLineRange;
  comment: string;
  time: number;
};

export type WorkspacePromptContextItem = {
  key: string;
  type: "file";
  path: string;
  selection?: WorkspaceFileSelection;
  comment?: string;
  commentID?: string;
  commentOrigin?: "review" | "file";
  preview?: string;
};

export type Turn = {
  id: string;
  prompt: Message | null;
  items: Message[];
};

export type DrawerKind = "settings" | "activity" | null;
export type WorkspaceTab = "changes" | "files";
export type SoundPreset = "none" | "gentle" | "glass" | "success";
export type IconName =
  | "plus"
  | "arrow-up"
  | "refresh"
  | "settings"
  | "bell"
  | "panel"
  | "review"
  | "review-active"
  | "file-tree"
  | "file-tree-active"
  | "menu"
  | "chevron-down"
  | "chevron-right"
  | "copy"
  | "activity"
  | "list"
  | "spark"
  | "folder"
  | "arrow-down-to-line"
  | "file"
  | "open-file"
  | "git-branch"
  | "volume-2"
  | "volume-off"
  | "clock"
  | "edit"
  | "archive"
  | "close";

export const DESKTOP_TURNS = 10;
export const MOBILE_TURNS = 4;
export const TURN_STEP = 8;
export const SOUND_STORAGE_KEY = "pi-web-sound-preset";
export const SOUND_ENABLED_KEY = "pi-web-sound-enabled";

export function cx(...items: Array<string | false | null | undefined>) {
  return items.filter(Boolean).join(" ");
}

export function normalizeTimestamp(value?: number | string) {
  if (value == null) return undefined;
  const parsed = typeof value === "number" ? value : new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function formatWhen(value?: number | string) {
  const timestamp = normalizeTimestamp(value);
  if (!timestamp) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function formatRelativeWhen(value?: number | string) {
  const timestamp = normalizeTimestamp(value);
  if (!timestamp) return "";
  const deltaMs = Date.now() - timestamp;
  if (!Number.isFinite(deltaMs)) return formatWhen(timestamp);
  if (deltaMs < 60_000) return "Just now";
  if (deltaMs < 3_600_000) return `${Math.max(1, Math.floor(deltaMs / 60_000))}m ago`;
  if (deltaMs < 86_400_000) return `${Math.max(1, Math.floor(deltaMs / 3_600_000))}h ago`;
  if (deltaMs < 172_800_000) return "1d ago";
  return formatWhen(timestamp);
}

export function formatDuration(value?: number) {
  if (!value || !Number.isFinite(value) || value <= 0) return "";
  if (value < 1000) return `${Math.round(value)}ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function basename(value?: string) {
  if (!value) return "";
  const normalized = String(value).replaceAll("\\", "/");
  return normalized.split("/").filter(Boolean).at(-1) ?? normalized;
}

export function dirname(value?: string) {
  if (!value) return "";
  const normalized = String(value).replaceAll("\\", "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 1) return normalized.startsWith("/") ? "/" : "";
  return `${normalized.startsWith("/") ? "/" : ""}${parts.slice(0, -1).join("/")}`;
}

export function truncate(value: unknown, length = 120) {
  const text = String(value ?? "").trim();
  if (text.length <= length) return text;
  return `${text.slice(0, length - 1)}...`;
}

export function summarizeText(value: unknown, length = 140) {
  return truncate(String(value ?? "").replace(/\s+/g, " "), length);
}

export function summarizeArgs(args: unknown) {
  if (args === undefined) return "No arguments";
  if (typeof args === "string") return truncate(args, 96);
  try {
    return truncate(JSON.stringify(args), 96);
  } catch {
    return "Arguments unavailable";
  }
}

export function countTextLines(value: unknown) {
  const text = String(value ?? "").trim();
  return text ? text.split(/\r?\n/).length : 0;
}

export function formatCurrency(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric) || numeric === 0) return "$0.00";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: numeric >= 1 ? 2 : 4,
  }).format(numeric);
}

export function formatBytes(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return "0 B";
  if (numeric < 1024) return `${Math.round(numeric)} B`;
  if (numeric < 1024 * 1024) return `${(numeric / 1024).toFixed(numeric >= 10 * 1024 ? 0 : 1)} KB`;
  return `${(numeric / (1024 * 1024)).toFixed(numeric >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function formatModel(model?: Model | null) {
  if (!model) return "No model selected";
  return `${model.provider}/${model.id}`;
}

export function toolLabel(name?: string) {
  if (!name) return "Tool";
  return String(name)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function toolCallPreview(name?: string, args?: unknown) {
  if (!name || !args || typeof args !== "object") return summarizeArgs(args);
  const input = args as Record<string, unknown>;
  if (name === "read") return String(input.path || input.filePath || summarizeArgs(args));
  if (name === "bash") return String(input.command || summarizeArgs(args));
  if (name === "write" || name === "edit" || name === "apply_patch") {
    return String(input.path || input.filePath || summarizeArgs(args));
  }
  return summarizeArgs(args);
}

export function collectContentText(content: Message["content"]) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) {
    try {
      return content == null ? "" : JSON.stringify(content, null, 2);
    } catch {
      return "";
    }
  }
  return content
    .filter((block) => block && typeof block === "object" && block.type === "text" && block.text)
    .map((block) => block.text || "")
    .join("\n\n");
}

export function splitRichText(text: string) {
  const segments: Array<{ type: "text"; value: string } | { type: "code"; value: string; language?: string }> = [];
  const pattern = /```([\w-]+)?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) {
      const value = text.slice(lastIndex, match.index).trim();
      if (value) segments.push({ type: "text", value });
    }
    segments.push({ type: "code", value: match[2].replace(/\n$/, ""), language: match[1] || undefined });
    lastIndex = pattern.lastIndex;
  }
  const tail = text.slice(lastIndex).trim();
  if (tail) segments.push({ type: "text", value: tail });
  return segments.length ? segments : [{ type: "text", value: text }];
}

export function inlineCodeParts(text: string) {
  return text.split(/(`[^`]+`)/g).filter(Boolean);
}

function stableStringify(value: unknown) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function blockSignature(block: MessageBlock) {
  return stableStringify({
    type: block.type,
    text: block.text,
    thinking: block.thinking,
    name: block.name,
    arguments: block.arguments,
  });
}

export function normalizeStreamingMessage(message: Message | null | undefined) {
  if (!message || !Array.isArray(message.content) || message.role !== "assistant") return message ?? null;
  const deduped: MessageBlock[] = [];
  let previousSignature = "";
  for (const block of message.content) {
    if (!block || typeof block !== "object") continue;
    const signature = blockSignature(block);
    if (signature === previousSignature) continue;
    deduped.push(block);
    previousSignature = signature;
  }
  return deduped.length === message.content.length ? message : { ...message, content: deduped };
}

export function mergeMessagesWithStreaming(base: Message[], stream: Message | null | undefined) {
  const normalizedStream = normalizeStreamingMessage(stream);
  if (!normalizedStream) return base;

  const streamTimestamp = normalizeTimestamp(normalizedStream.timestamp);
  if (streamTimestamp != null) {
    for (let index = base.length - 1; index >= 0; index -= 1) {
      if (base[index]?.role !== normalizedStream.role) continue;
      if (normalizeTimestamp(base[index]?.timestamp) === streamTimestamp) {
        return [...base.slice(0, index), normalizedStream, ...base.slice(index + 1)];
      }
    }
  }

  if (normalizedStream.role === "assistant") {
    for (let index = base.length - 1; index >= 0; index -= 1) {
      if (base[index]?.role === "user") break;
      if (base[index]?.role === "assistant") {
        return [...base.slice(0, index), normalizedStream, ...base.slice(index + 1)];
      }
    }
  }

  return [...base, normalizedStream];
}

export function groupTurns(messages: Message[]) {
  const turns: Turn[] = [];
  let current: Turn | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      if (current) turns.push(current);
      current = { id: `turn-${message.timestamp ?? Date.now()}-${turns.length}`, prompt: message, items: [] };
      continue;
    }
    if (!current) current = { id: `turn-orphan-${turns.length}`, prompt: null, items: [] };
    current.items.push(message);
  }
  if (current) turns.push(current);
  return turns;
}

export function turnDurationMs(turn: Turn) {
  const startedAt = normalizeTimestamp(turn.prompt?.timestamp);
  const latest = [turn.prompt?.timestamp, ...turn.items.map((item) => item.timestamp)]
    .map((value) => normalizeTimestamp(value))
    .filter((value): value is number => value != null)
    .reduce((result, value) => Math.max(result, value), 0);
  if (!startedAt || latest <= startedAt) return undefined;
  return latest - startedAt;
}

export function uniquePaths(paths: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const path of paths) {
    const normalized = String(path || "").replaceAll("\\", "/").trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export function extractPathsFromPatch(patch: string) {
  const matches = patch.matchAll(/^\*\*\* (?:Add|Delete|Update) File: (.+)$/gm);
  return [...matches].map((match) => match[1]?.trim()).filter((value): value is string => Boolean(value));
}

export function extractRecentFilePaths(messages: Message[]) {
  const paths: string[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (!block || block.type !== "toolCall") continue;
      const args = typeof block.arguments === "object" && block.arguments !== null ? (block.arguments as Record<string, unknown>) : undefined;
      if (!args) continue;
      if (typeof args.path === "string") paths.unshift(args.path);
      if (typeof args.filePath === "string") paths.unshift(args.filePath);
      if (block.name === "apply_patch" && typeof args.patch === "string") {
        for (const file of extractPathsFromPatch(args.patch)) paths.unshift(file);
      }
    }
  }
  return uniquePaths(paths).slice(0, 32);
}

export function formatGitStatus(status: string) {
  if (status.includes("??")) return "Untracked";
  if (status.includes("M")) return "Modified";
  if (status.includes("A")) return "Added";
  if (status.includes("D")) return "Deleted";
  if (status.includes("R")) return "Renamed";
  return status.trim() || "Changed";
}

export function resolveBrowserUrl(url: string) {
  if (typeof window === "undefined") return url;
  try {
    return new URL(url, window.location.origin).toString();
  } catch {
    return url;
  }
}

export async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(resolveBrowserUrl(url));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? `Request failed: ${response.status}`);
  return data as T;
}

export async function postJson<T>(url: string, payload: unknown = {}): Promise<T> {
  const response = await fetch(resolveBrowserUrl(url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? `Request failed: ${response.status}`);
  return data as T;
}

export function playCompletionSound(preset: SoundPreset) {
  if (preset === "none" || typeof window === "undefined") return;
  const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return;
  const context = new AudioContextCtor();
  const startAt = context.currentTime + 0.02;
  const patterns: Record<Exclude<SoundPreset, "none">, Array<{ frequency: number; duration: number; gain: number }>> = {
    gentle: [
      { frequency: 660, duration: 0.08, gain: 0.05 },
      { frequency: 880, duration: 0.12, gain: 0.06 },
    ],
    glass: [
      { frequency: 740, duration: 0.06, gain: 0.05 },
      { frequency: 1110, duration: 0.14, gain: 0.05 },
      { frequency: 1480, duration: 0.12, gain: 0.04 },
    ],
    success: [
      { frequency: 523, duration: 0.09, gain: 0.05 },
      { frequency: 659, duration: 0.09, gain: 0.06 },
      { frequency: 784, duration: 0.16, gain: 0.07 },
    ],
  };
  patterns[preset].forEach((step, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const offset = startAt + index * 0.11;
    oscillator.type = preset === "glass" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(step.frequency, offset);
    gain.gain.setValueAtTime(0.0001, offset);
    gain.gain.exponentialRampToValueAtTime(step.gain, offset + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, offset + step.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(offset);
    oscillator.stop(offset + step.duration + 0.03);
  });
  window.setTimeout(() => void context.close(), 1200);
}

export function Icon(props: { name: IconName; class?: string }) {
  const path = createMemo(() => {
    switch (props.name) {
      case "plus":
        return <path d="M8 3.5v9M3.5 8h9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />;
      case "arrow-up":
        return <path d="M8 12V4m0 0L4.75 7.25M8 4l3.25 3.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "refresh":
        return <path d="M12 5.5V2.75M12 2.75H9.25M12 2.75A5.25 5.25 0 1 0 13 10.92" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "settings":
        return <path d="M8 3.25l.8 1.2 1.42.28.95 1.1-.3 1.4.62 1.3-.62 1.3.3 1.4-.95 1.1-1.42.28-.8 1.2-.8-1.2-1.42-.28-.95-1.1.3-1.4-.62-1.3.62-1.3-.3-1.4.95-1.1 1.42-.28.8-1.2Zm0 3a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />;
      case "bell":
        return <path d="M8 13a1.55 1.55 0 0 0 1.45-1h-2.9A1.55 1.55 0 0 0 8 13Zm3.75-2H4.25c.55-.6.95-1.55.95-2.75V7.1a2.8 2.8 0 1 1 5.6 0v1.15c0 1.2.4 2.15.95 2.75Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />;
      case "panel":
        return <path d="M2.5 3.25h11M2.5 7.75h11M2.5 12.25h6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />;
      case "review":
        return (
          <>
            <path d="M3 3.25h10v9.5H3z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
            <path d="M5.25 5.75h5.5M5.25 8h2.25M8 5.75v4.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
          </>
        );
      case "review-active":
        return (
          <>
            <path d="M3 3.25h10v9.5H3z" fill="currentColor" opacity="0.12" />
            <path d="M3 3.25h10v9.5H3z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
            <path d="M5.25 5.75h5.5M5.25 8h2.25M8 5.75v4.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
          </>
        );
      case "file-tree":
        return (
          <>
            <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h2.1l1.15 1.35h3.75a1.75 1.75 0 0 1 1.75 1.75v5A1.75 1.75 0 0 1 11.5 12.6h-7A1.75 1.75 0 0 1 2.75 10.85V4.5Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
            <path d="M6 4.1v8.5M6 8.2h7.25" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
          </>
        );
      case "file-tree-active":
        return (
          <>
            <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h2.1l1.15 1.35h3.75a1.75 1.75 0 0 1 1.75 1.75v5A1.75 1.75 0 0 1 11.5 12.6h-7A1.75 1.75 0 0 1 2.75 10.85V4.5Z" fill="currentColor" opacity="0.12" />
            <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h2.1l1.15 1.35h3.75a1.75 1.75 0 0 1 1.75 1.75v5A1.75 1.75 0 0 1 11.5 12.6h-7A1.75 1.75 0 0 1 2.75 10.85V4.5Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
            <path d="M6 4.1v8.5M6 8.2h7.25" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
          </>
        );
      case "menu":
        return <path d="M3 4.75h10M3 8h10M3 11.25h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />;
      case "chevron-down":
        return <path d="m4.5 6 3.5 3.5L11.5 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "chevron-right":
        return <path d="m6 4.5 3.5 3.5L6 11.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "copy":
        return <path d="M5.25 5.25V3.75A1.25 1.25 0 0 1 6.5 2.5h5A1.25 1.25 0 0 1 12.75 3.75v5A1.25 1.25 0 0 1 11.5 10h-1.5M4.5 5.75h5A1.25 1.25 0 0 1 10.75 7v5A1.25 1.25 0 0 1 9.5 13.25h-5A1.25 1.25 0 0 1 3.25 12v-5A1.25 1.25 0 0 1 4.5 5.75Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />;
      case "activity":
        return <path d="M2.5 8h2.2l1.2-3.2 2.2 6.4 1.4-3.2h3.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "list":
        return <path d="M4.25 4.25h7.5M4.25 8h7.5M4.25 11.75h7.5M2.5 4.25h.01M2.5 8h.01M2.5 11.75h.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />;
      case "spark":
        return <path d="M8 2.75 9.3 6.7 13.25 8 9.3 9.3 8 13.25 6.7 9.3 2.75 8 6.7 6.7 8 2.75Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />;
      case "folder":
        return <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h2.2l1.15 1.4h3.65A1.75 1.75 0 0 1 13.25 5.9v4.85A1.75 1.75 0 0 1 11.5 12.5h-7A1.75 1.75 0 0 1 2.75 10.75V4.5Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />;
      case "arrow-down-to-line":
        return <path d="M8 3.5v5.25m0 0 2.6-2.6M8 8.75 5.4 6.15M3.5 12.25h9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />;
      case "file":
        return <path d="M4 2.75h5.5l2.5 2.5v7A1.75 1.75 0 0 1 10.25 14h-6.5A1.75 1.75 0 0 1 2 12.25v-7.75A1.75 1.75 0 0 1 3.75 2.75ZM9.5 2.75v2.5H12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />;
      case "open-file":
        return <path d="M5 11 11 5M8 5h3v3M11 8.5v3A1.5 1.5 0 0 1 9.5 13h-5A1.5 1.5 0 0 1 3 11.5v-5A1.5 1.5 0 0 1 4.5 5h3" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />;
      case "git-branch":
        return <path d="M5 3.25a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Zm0 7a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Zm6-3.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5ZM5 5.75v4.5m0-4.5c2.5 0 2.5 2.25 6 2.25" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />;
      case "volume-2":
        return <path d="M3 9V7h2.2L8 4.5v7L5.2 9H3Zm7.5-2.75a2.5 2.5 0 0 1 0 3.5m1.7-5.2a5 5 0 0 1 0 6.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />;
      case "volume-off":
        return <path d="M3 9V7h2.2L8 4.5v7L5.2 9H3Zm7-1.75 3 3m0-3-3 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />;
      case "clock":
        return <path d="M8 3a5 5 0 1 1 0 10A5 5 0 0 1 8 3Zm0 2.1v3.2l2 1.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />;
      case "edit":
        return <path d="M10.9 2.85a1.2 1.2 0 0 1 1.7 1.7L6 11.15l-2.4.7.7-2.4 6.6-6.6ZM9.75 4l1.85 1.85" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />;
      case "archive":
        return <path d="M3 4.1h10v7.65A1.25 1.25 0 0 1 11.75 13h-7.5A1.25 1.25 0 0 1 3 11.75V4.1Zm-.35-1.85h10.7v1.85H2.65V2.25Zm3.35 4.2h4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />;
      case "close":
        return <path d="M4.25 4.25 11.75 11.75M11.75 4.25l-7.5 7.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />;
    }
  });

  return (
    <svg data-component="icon" data-slot="icon-svg" class={cx("oc-icon", props.class)} viewBox="0 0 16 16" aria-hidden="true">
      {path()}
    </svg>
  );
}

export function Button(props: {
  variant?: "primary" | "secondary" | "ghost";
  size?: "small" | "normal" | "large";
  class?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  children: unknown;
}) {
  return (
    <button
      type={props.type ?? "button"}
      data-component="button"
      data-variant={props.variant ?? "secondary"}
      data-size={props.size ?? "large"}
      class={props.class}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "small" | "normal" | "large";
  class?: string;
  ariaControls?: string;
  ariaExpanded?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      data-component="icon-button"
      data-variant={props.variant ?? "ghost"}
      data-size={props.size ?? "large"}
      class={props.class}
      aria-label={props.label}
      aria-controls={props.ariaControls}
      aria-expanded={props.ariaExpanded}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}
