import { For, Show, batch, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import {
  type ActivityItem,
  type DirectorySearchResult,
  type DrawerKind,
  type Message,
  type Snapshot,
  type SoundPreset,
  type Turn,
  type WorkspaceChange,
  type WorkspaceFile,
  type WorkspaceLineComment,
  type WorkspacePromptContextItem,
  type WorkspaceState,
  type WorkspaceTreeEntry,
  type WorkspaceTab,
  DESKTOP_TURNS,
  MOBILE_TURNS,
  TURN_STEP,
  SOUND_ENABLED_KEY,
  SOUND_STORAGE_KEY,
  Button,
  Icon,
  IconButton,
  basename,
  collectContentText,
  cx,
  dirname,
  fetchJson,
  formatCurrency,
  formatDuration,
  formatModel,
  formatWhen,
  normalizeTimestamp,
  normalizeStreamingMessage,
  playCompletionSound,
  postJson,
  resolveBrowserUrl,
  summarizeArgs,
  toolLabel,
  truncate,
  type SessionSummary,
} from "./web-shared";
import { OpenCodeDialogSelectFile } from "./opencode-dialog-select-file";
import { OpenCodeProjectDialog } from "./opencode-project-dialog";
import { OpenCodePromptInput } from "./opencode-prompt-input";
import { OpenCodeResourcesDialog } from "./opencode-resources-dialog";
import {
  DEFAULT_CODE_FONT,
  DEFAULT_UI_FONT,
  SETTINGS_PANELS,
  type ColorSchemePreference,
  type SettingsView,
  OpenCodeSettingsDialog,
  groupSettingsPanels,
} from "./opencode-settings-dialog";
import { OpenCodeSessionHeader } from "./opencode-session-header";
import { OpenCodeSessionNav } from "./opencode-session-nav";
import { OpenCodeSessionRow } from "./opencode-session-row";
import { OpenCodeTranscriptPane } from "./opencode-transcript-pane";
import { OpenCodeTitlebar } from "./opencode-titlebar";
import type { FileTreeMode, WorkspaceChangeMark } from "./opencode-workspace-types";
import { OpenCodeWorkspacePanel } from "./opencode-workspace-panel";

type BootstrapPayload = {
  state: Snapshot;
  sessions: SessionSummary[];
  workspace: WorkspaceState;
};

type StatePayload = {
  state: Snapshot;
};

type WorkspaceOpenPayload = {
  ok: boolean;
  cwd: string;
  state: Snapshot;
  sessions?: SessionSummary[];
  workspace?: WorkspaceState;
};

type SessionSwitchPayload = {
  cancelled: boolean;
  alreadyCurrent?: boolean;
  live?: boolean;
  state: Snapshot;
};

type NewSessionPayload = {
  cancelled: boolean;
  state: Snapshot;
  session?: SessionSummary;
};

type DirectorySearchPayload = {
  cwd: string;
  results: DirectorySearchResult[];
};

type RuntimeBadgeInfo = {
  runtimeBusy?: boolean;
  runtimeLabel?: string;
  runtimeActive?: boolean;
  runtimeState?: SessionSummary["runtimeState"];
};

type PendingPromptSubmission = {
  sessionPath?: string;
  timestamp: number;
  text: string;
  message: Message;
};

type FileSearchPayload = {
  query: string;
  results: string[];
};

type WorkspaceTreePayload = {
  path: string;
  entries: WorkspaceTreeEntry[];
};

type AppDrawer = DrawerKind | "project";

const FILE_COMMENTS_STORAGE_PREFIX = "pi-web-file-comments:";
const FILE_PROMPT_CONTEXT_STORAGE_PREFIX = "pi-web-file-prompt-context:";
const SESSION_DRAFT_STORAGE_PREFIX = "pi-web-session-draft:";
const SESSION_PROMPT_HISTORY_STORAGE_PREFIX = "pi-web-session-prompt-history:";
const HIDDEN_WORKSPACES_STORAGE_KEY = "pi-web-hidden-workspaces";
const SIDEBAR_WIDTH_STORAGE_KEY = "pi-web-sidebar-width";
const WORKSPACE_PANEL_WIDTH_STORAGE_KEY = "pi-web-workspace-panel-width";
const FILE_TREE_WIDTH_STORAGE_KEY = "pi-web-file-tree-width";
const REVIEW_PANEL_OPEN_STORAGE_KEY = "pi-web-review-panel-open";
const FILE_TREE_OPEN_STORAGE_KEY = "pi-web-file-tree-open";
const MIN_FILE_EDITOR_WIDTH = 160;

function readStoredJson<T>(key: string, fallback: T) {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStoredJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function formatPromptContextForMessage(items: WorkspacePromptContextItem[]) {
  if (!items.length) return "";
  return items.map((item) => {
    const lines = item.selection ? ` lines ${item.selection.startLine}-${item.selection.endLine}` : "";
    const preview = item.preview?.trim() ? `\nExcerpt:\n${item.preview.trim()}` : "";
    const comment = item.comment?.trim() ? `\nComment: ${item.comment.trim()}` : "";
    return `File context: ${item.path}${lines}${comment}${preview}`;
  }).join("\n\n");
}

type RuntimePhase = {
  label: string;
  detail?: string;
};

const UI_SETTINGS_KEY = "pi-web-ui-settings";
const SHELL_TOOL_NAMES = new Set(["bash", "shell"]);
const EDIT_TOOL_NAMES = new Set(["edit", "write", "apply_patch"]);

type StoredUiSettings = {
  colorScheme?: ColorSchemePreference;
  uiFont?: string;
  codeFont?: string;
  showReasoningSummaries?: boolean;
  shellToolPartsExpanded?: boolean;
  editToolPartsExpanded?: boolean;
  notificationsAgent?: boolean;
  notificationsErrors?: boolean;
  completionSoundEnabled?: boolean;
  completionSoundPreset?: SoundPreset;
  errorSoundEnabled?: boolean;
  errorSoundPreset?: SoundPreset;
};

function buildWorkspaceChangeMarks(changes: WorkspaceChange[]) {
  const marks: Record<string, WorkspaceChangeMark> = {};
  const mergeMark = (current: WorkspaceChangeMark | undefined, next: WorkspaceChangeMark): WorkspaceChangeMark => {
    if (!current || current === next) return next;
    return "modified";
  };

  for (const change of changes) {
    const normalizedPath = change.file.replaceAll("\\", "/").trim();
    if (!normalizedPath) continue;
    const status = change.status.includes("A") || change.status.includes("??")
      ? "added"
      : change.status.includes("D")
        ? "deleted"
        : "modified";
    marks[normalizedPath] = mergeMark(marks[normalizedPath], status);

    const parts = normalizedPath.split("/").filter(Boolean);
    let current = "";
    for (const part of parts.slice(0, -1)) {
      current = current ? `${current}/${part}` : part;
      marks[current] = mergeMark(marks[current], status);
    }
  }

  return marks;
}

function isShellToolName(name?: string) {
  return Boolean(name && SHELL_TOOL_NAMES.has(name));
}

function isEditToolName(name?: string) {
  return Boolean(name && EDIT_TOOL_NAMES.has(name));
}

function groupSessionsByWorkspace(items: SessionSummary[]) {
  const sessionModifiedAt = (session: SessionSummary) => normalizeTimestamp(session.modified) ?? 0;
  const compareSessions = (left: SessionSummary, right: SessionSummary) => {
    const leftBusy = left.runtimeBusy ? 1 : 0;
    const rightBusy = right.runtimeBusy ? 1 : 0;
    if (leftBusy !== rightBusy) return rightBusy - leftBusy;
    const leftActive = left.runtimeActive ? 1 : 0;
    const rightActive = right.runtimeActive ? 1 : 0;
    if (leftActive !== rightActive) return rightActive - leftActive;
    const leftModified = sessionModifiedAt(left);
    const rightModified = sessionModifiedAt(right);
    if (leftModified !== rightModified) return rightModified - leftModified;
    return (left.name || left.firstMessage || left.path).localeCompare(right.name || right.firstMessage || right.path, undefined, { sensitivity: "base" });
  };

  const groups = new Map<string, SessionSummary[]>();
  for (const session of items) {
    const workspaceKey = session.cwd || dirname(session.path) || "Workspace";
    if (!groups.has(workspaceKey)) groups.set(workspaceKey, []);
    groups.get(workspaceKey)?.push(session);
  }
  return [...groups.entries()].map(([workspaceKey, sessions]) => [workspaceKey, [...sessions].sort(compareSessions)] as [string, SessionSummary[]]).sort((left, right) => {
    const leftBusy = left[1].some((session) => session.runtimeBusy) ? 1 : 0;
    const rightBusy = right[1].some((session) => session.runtimeBusy) ? 1 : 0;
    if (leftBusy !== rightBusy) return rightBusy - leftBusy;
    const leftModified = Math.max(...left[1].map((session) => sessionModifiedAt(session)));
    const rightModified = Math.max(...right[1].map((session) => sessionModifiedAt(session)));
    return rightModified - leftModified;
  });
}

function sameSessionSummary(left: SessionSummary | undefined, right: SessionSummary) {
  return Boolean(
    left
      && left.path === right.path
      && left.cwd === right.cwd
      && left.name === right.name
      && left.firstMessage === right.firstMessage
      && left.lastUserMessage === right.lastUserMessage
      && left.modified === right.modified
      && left.messageCount === right.messageCount
      && left.archivedAt === right.archivedAt
      && left.runtimeBusy === right.runtimeBusy
      && left.runtimeLabel === right.runtimeLabel
      && left.runtimeActive === right.runtimeActive
      && left.runtimeState === right.runtimeState,
  );
}

function mergeSessionSummaries(current: SessionSummary[], incoming: SessionSummary[]) {
  if (!current.length) return incoming;
  const currentByPath = new Map(current.map((item) => [item.path, item] as const));
  let changed = current.length !== incoming.length;
  const merged = incoming.map((item, index) => {
    const existing = currentByPath.get(item.path);
    if (sameSessionSummary(existing, item)) return existing!;
    if (!changed && current[index] !== existing) changed = true;
    return existing ? { ...existing, ...item } : item;
  });
  if (!changed && merged.every((item, index) => item === current[index])) return current;
  return merged;
}

function stripSnapshotMessages(state: Snapshot): Snapshot {
  if (!Object.prototype.hasOwnProperty.call(state, "messages")) return state;
  const nextState = { ...state };
  delete nextState.messages;
  return nextState;
}

function sameSnapshotShape(left: Snapshot | null, right: Snapshot | null) {
  if (left === right) return true;
  if (!left || !right) return false;
  const leftKeys = Object.keys(left).filter((key) => key !== "messages");
  const rightKeys = Object.keys(right).filter((key) => key !== "messages");
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of rightKeys) {
    if ((left as Record<string, unknown>)[key] !== (right as Record<string, unknown>)[key]) {
      return false;
    }
  }
  return true;
}

function mergeSnapshotState(current: Snapshot | null, incoming: Snapshot, options?: { full?: boolean; replace?: boolean }) {
  const sanitizedIncoming = stripSnapshotMessages(incoming);
  if (options?.replace || !current) return sanitizedIncoming;
  const sessionChanged = current.sessionFile !== incoming.sessionFile || current.cwd !== incoming.cwd;
  if (options?.full || sessionChanged) return sanitizedIncoming;
  const merged = { ...current, ...sanitizedIncoming };
  return sameSnapshotShape(current, merged) ? current : merged;
}

function isWorkspaceMutationTool(name?: string) {
  return isShellToolName(name) || isEditToolName(name);
}

function syncSessionDraftPresence(current: Record<string, boolean>, items: SessionSummary[]) {
  const next: Record<string, boolean> = {};
  for (const session of items) {
    if (Object.prototype.hasOwnProperty.call(current, session.path)) {
      next[session.path] = current[session.path];
      continue;
    }
    next[session.path] = Boolean(readStoredJson<string>(`${SESSION_DRAFT_STORAGE_PREFIX}${session.path}`, "").trim());
  }
  return next;
}

function buildVisibleTurns(messages: Message[], limit: number) {
  if (messages.length === 0) {
    return {
      turns: [] as Turn[],
      hiddenTurns: 0,
      totalTurns: 0,
    };
  }

  let totalTurns = 0;
  for (const message of messages) {
    if (message.role === "user") totalTurns += 1;
  }
  if (messages[0]?.role !== "user") {
    totalTurns += 1;
  }

  const maxTurns = Math.max(0, Math.min(limit, totalTurns));
  if (maxTurns === 0) {
    return {
      turns: [] as Turn[],
      hiddenTurns: totalTurns,
      totalTurns,
    };
  }

  const reversedTurns: Turn[] = [];
  let trailingItems: Message[] = [];

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "user") {
      reversedTurns.push({
        id: `turn-${message.timestamp ?? "no-ts"}-${index}`,
        prompt: message,
        items: [...trailingItems].reverse(),
      });
      trailingItems = [];
      if (reversedTurns.length >= maxTurns) break;
      continue;
    }
    trailingItems.push(message);
  }

  if (reversedTurns.length < maxTurns && trailingItems.length > 0) {
    reversedTurns.push({
      id: "turn-orphan-0",
      prompt: null,
      items: [...trailingItems].reverse(),
    });
  }

  const turns = reversedTurns.reverse();
  return {
    turns,
    hiddenTurns: Math.max(0, totalTurns - turns.length),
    totalTurns,
  };
}

export function App() {
  const [connected, setConnected] = createSignal(false);
  const [snapshot, setSnapshot] = createSignal<Snapshot | null>(null);
  const [sessionMessages, setSessionMessages] = createSignal<Message[]>([]);
  const [sessions, setSessions] = createSignal<SessionSummary[]>([]);
  const [workspace, setWorkspace] = createSignal<WorkspaceState>({ clean: true, changes: [] });
  const [streamingMessage, setStreamingMessage] = createSignal<Message | null>(null);
  const [pendingPromptSubmission, setPendingPromptSubmission] = createSignal<PendingPromptSubmission | null>(null);
  const [draft, setDraft] = createSignal("");
  const [error, setError] = createSignal("");
  const [activity, setActivity] = createSignal<ActivityItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = createSignal(false);
  const [workspaceOpen, setWorkspaceOpen] = createSignal(false);
  const [resourcesOpen, setResourcesOpen] = createSignal(false);
  const [reviewPanelOpen, setReviewPanelOpen] = createSignal(true);
  const [fileTreeOpen, setFileTreeOpen] = createSignal(true);
  const [drawer, setDrawer] = createSignal<AppDrawer>(null);
  const [workspaceTab, setWorkspaceTab] = createSignal<WorkspaceTab>("changes");
  const [sidebarWidth, setSidebarWidth] = createSignal(360);
  const [workspacePanelWidth, setWorkspacePanelWidth] = createSignal(560);
  const [fileTreeWidth, setFileTreeWidth] = createSignal(244);
  const [visibleTurns, setVisibleTurns] = createSignal(DESKTOP_TURNS);
  const [copiedKey, setCopiedKey] = createSignal("");
  const [expandedSections, setExpandedSections] = createSignal<Record<string, boolean>>({});
  const [forceBottom, setForceBottom] = createSignal(false);
  const [userScrolled, setUserScrolled] = createSignal(false);
  const [titleEditing, setTitleEditing] = createSignal(false);
  const [titleDraft, setTitleDraft] = createSignal("");
  const [editingSessionPath, setEditingSessionPath] = createSignal("");
  const [sessionDraft, setSessionDraft] = createSignal("");
  const [selectedChange, setSelectedChange] = createSignal("");
  const [openFileTabs, setOpenFileTabs] = createSignal<string[]>([]);
  const [activeFileTab, setActiveFileTab] = createSignal("");
  const [filePreviews, setFilePreviews] = createSignal<Record<string, WorkspaceFile>>({});
  const [fileDirectories, setFileDirectories] = createSignal<Record<string, WorkspaceTreeEntry[]>>({});
  const [expandedDirectories, setExpandedDirectories] = createSignal<Record<string, boolean>>({ "": true });
  const [loadingDirectories, setLoadingDirectories] = createSignal<Record<string, boolean>>({});
  const [fileTreeMode, setFileTreeMode] = createSignal<FileTreeMode>("all");
  const [fileFilter, setFileFilter] = createSignal("");
  const [fileBuffers, setFileBuffers] = createSignal<Record<string, string>>({});
  const [savedFileBuffers, setSavedFileBuffers] = createSignal<Record<string, string>>({});
  const [fileLoadingPath, setFileLoadingPath] = createSignal("");
  const [fileSavingPath, setFileSavingPath] = createSignal("");
  const [fileComments, setFileComments] = createSignal<Record<string, WorkspaceLineComment[]>>({});
  const [filePromptContextItems, setFilePromptContextItems] = createSignal<WorkspacePromptContextItem[]>([]);
  const [sessionDraftPresence, setSessionDraftPresence] = createSignal<Record<string, boolean>>({});
  const [promptHistoryIndex, setPromptHistoryIndex] = createSignal(-1);
  const [promptHistoryBaseDraft, setPromptHistoryBaseDraft] = createSignal("");
  const [fileSearchOpen, setFileSearchOpen] = createSignal(false);
  const [fileSearchQuery, setFileSearchQuery] = createSignal("");
  const [fileSearchResults, setFileSearchResults] = createSignal<string[]>([]);
  const [fileSearchPending, setFileSearchPending] = createSignal(false);
  const [colorScheme, setColorScheme] = createSignal<ColorSchemePreference>("system");
  const [uiFont, setUIFont] = createSignal("");
  const [codeFont, setCodeFont] = createSignal("");
  const [showReasoningSummaries, setShowReasoningSummaries] = createSignal(true);
  const [shellToolPartsExpanded, setShellToolPartsExpanded] = createSignal(false);
  const [editToolPartsExpanded, setEditToolPartsExpanded] = createSignal(false);
  const [notificationsAgent, setNotificationsAgent] = createSignal(false);
  const [notificationsErrors, setNotificationsErrors] = createSignal(false);
  const [soundPreset, setSoundPreset] = createSignal<SoundPreset>("gentle");
  const [soundEnabled, setSoundEnabled] = createSignal(true);
  const [errorSoundPreset, setErrorSoundPreset] = createSignal<SoundPreset>("glass");
  const [errorSoundEnabled, setErrorSoundEnabled] = createSignal(false);
  const [runPhase, setRunPhase] = createSignal<RuntimePhase>({ label: "Idle" });
  const [runStartedAt, setRunStartedAt] = createSignal<number>();
  const [lastDurationMs, setLastDurationMs] = createSignal<number>();
  const [tick, setTick] = createSignal(Date.now());
  const [dismissedExtensionNoticeIds, setDismissedExtensionNoticeIds] = createSignal<string[]>([]);
  const [projectQuery, setProjectQuery] = createSignal("");
  const [projectResults, setProjectResults] = createSignal<DirectorySearchResult[]>([]);
  const [projectSearchPending, setProjectSearchPending] = createSignal(false);
  const [hiddenWorkspaces, setHiddenWorkspaces] = createSignal<string[]>([]);
  const [settingsView, setSettingsView] = createSignal<SettingsView>("general");
  const [bootstrapPending, setBootstrapPending] = createSignal(true);
  let transcriptRef: HTMLDivElement | undefined;
  let titleInputRef: HTMLInputElement | undefined;
  let sessionInputRef: HTMLInputElement | undefined;
  let settingsDialogRef: HTMLDivElement | undefined;
  let loadingSessionSyncVersion = 0;
  let workspaceRefreshTimer: number | undefined;
  let workspaceRefreshPending = false;
  let workspaceRefreshInFlight: Promise<void> | null = null;

  const sessionModifiedAt = (session: SessionSummary) => normalizeTimestamp(session.modified) ?? 0;
  const clampSidebarWidth = (width: number) => Math.max(320, Math.min(680, Math.round(width)));
  const clampWorkspacePanelWidth = (width: number) => Math.max(360, Math.min(960, Math.round(width)));
  const clampFileTreeWidth = (width: number, panelWidth = workspacePanelWidth()) => {
    const nextPanelWidth = clampWorkspacePanelWidth(panelWidth);
    const maxTreeWidth = Math.max(200, Math.min(480, nextPanelWidth - MIN_FILE_EDITOR_WIDTH));
    return Math.max(200, Math.min(maxTreeWidth, Math.round(width)));
  };
  const applyWorkspacePanelWidth = (width: number) => {
    const nextWidth = clampWorkspacePanelWidth(width);
    setWorkspacePanelWidth(nextWidth);
    setFileTreeWidth((current) => clampFileTreeWidth(current, nextWidth));
  };
  const applyFileTreeWidth = (width: number) => {
    setFileTreeWidth(clampFileTreeWidth(width, workspacePanelWidth()));
  };
  const desktopWorkspacePanelWidth = createMemo(() => {
    if (reviewPanelOpen()) return clampWorkspacePanelWidth(workspacePanelWidth());
    if (fileTreeOpen()) return clampFileTreeWidth(fileTreeWidth(), workspacePanelWidth());
    return 0;
  });

  const toggleReviewPanel = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 1080) {
      setWorkspaceOpen((current) => !current);
      return;
    }
    setReviewPanelOpen((current) => !current);
  };

  const toggleFileTreePanel = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 1080) {
      setWorkspaceOpen((current) => !current);
      return;
    }
    setFileTreeOpen((current) => !current);
  };

  const sortSessions = (items: SessionSummary[]) => {
    return [...items].sort((left, right) => {
      const leftBusy = left.runtimeBusy ? 1 : 0;
      const rightBusy = right.runtimeBusy ? 1 : 0;
      if (leftBusy !== rightBusy) return rightBusy - leftBusy;
      const leftActive = left.runtimeActive ? 1 : 0;
      const rightActive = right.runtimeActive ? 1 : 0;
      if (leftActive !== rightActive) return rightActive - leftActive;
      const leftModified = sessionModifiedAt(left);
      const rightModified = sessionModifiedAt(right);
      if (leftModified !== rightModified) return rightModified - leftModified;
      return (left.name || left.firstMessage || left.path).localeCompare(right.name || right.firstMessage || right.path, undefined, { sensitivity: "base" });
    });
  };

  const visibleTurnsState = createMemo(() => buildVisibleTurns(sessionMessages(), visibleTurns()));
  const visibleTurnsList = createMemo(() => visibleTurnsState().turns);
  const hiddenTurns = createMemo(() => visibleTurnsState().hiddenTurns);
  const totalTurns = createMemo(() => visibleTurnsState().totalTurns);
  const optimisticPendingPrompt = createMemo(() => {
    const pending = pendingPromptSubmission();
    if (!pending) return null;
    if (pending.sessionPath && snapshot()?.sessionFile && pending.sessionPath !== snapshot()?.sessionFile) {
      return null;
    }

    const latestUser = [...sessionMessages()].reverse().find((message) => message.role === "user");
    const latestUserText = latestUser ? collectContentText(latestUser.content).trim() : "";
    const latestUserTimestamp = normalizeTimestamp(latestUser?.timestamp);
    const persistedPending =
      latestUser != null
      && latestUserText === pending.text
      && latestUserTimestamp != null
      && latestUserTimestamp >= pending.timestamp;
    return persistedPending ? null : pending.message;
  });
  const streamingPreviewMessage = createMemo(() => normalizeStreamingMessage(streamingMessage()));
  const activeToolSet = createMemo(() => new Set(snapshot()?.activeTools ?? []));
  const queueCount = createMemo(() => (snapshot()?.pendingMessages?.steering?.length ?? 0) + (snapshot()?.pendingMessages?.followUp?.length ?? 0));
  const activeSessions = createMemo(() => sessions().filter((session) => !session.archivedAt));
  const archivedSessions = createMemo(() => sessions().filter((session) => Boolean(session.archivedAt)));
  const hiddenWorkspaceSet = createMemo(() => new Set(hiddenWorkspaces()));
  const visibleActiveSessions = createMemo(() => activeSessions().filter((session) => !hiddenWorkspaceSet().has(session.cwd || "")));
  const runningSessions = createMemo(() => sortSessions(activeSessions().filter((session) => session.runtimeBusy)));
  const groupedSessions = createMemo(() => groupSessionsByWorkspace(visibleActiveSessions()));
  const sidebarLoading = createMemo(() => bootstrapPending() && sessions().length === 0);
  const transcriptLoading = createMemo(() => bootstrapPending() && visibleTurnsList().length === 0 && !snapshot()?.loadingSession);
  const settingsArchivedSessionGroups = createMemo(() => groupSessionsByWorkspace(archivedSessions()));
  const currentSession = createMemo(() => sessions().find((session) => session.path === snapshot()?.sessionFile));
  const activeSettingsPanel = createMemo(() => SETTINGS_PANELS.find((item) => item.id === settingsView()) ?? SETTINGS_PANELS[0]);
  const groupedSettingsPanels = createMemo(() => groupSettingsPanels());
  const availableProviders = createMemo(() => {
    const counts = new Map<string, number>();
    for (const item of snapshot()?.availableModels ?? []) {
      counts.set(item.provider, (counts.get(item.provider) ?? 0) + 1);
    }
    return [...counts.entries()].map(([provider, count]) => ({
      provider,
      count,
      active: snapshot()?.model?.provider === provider,
    })).sort((a, b) => a.provider.localeCompare(b.provider));
  });
  const groupedModels = createMemo(() => {
    const groups = new Map<string, Array<{ id: string; active: boolean }>>();
    for (const item of snapshot()?.availableModels ?? []) {
      if (!groups.has(item.provider)) groups.set(item.provider, []);
      groups.get(item.provider)?.push({
        id: item.id,
        active: snapshot()?.model?.provider === item.provider && snapshot()?.model?.id === item.id,
      });
    }
    return [...groups.entries()].map(([provider, items]) => ({
      provider,
      active: snapshot()?.model?.provider === provider,
      items: items.sort((a, b) => a.id.localeCompare(b.id)),
    })).sort((a, b) => a.provider.localeCompare(b.provider));
  });
  const recentWorkspaces = createMemo(() => {
    const ranked = new Map<string, { modified: number; busy: number; active: number }>();
    const currentCwd = snapshot()?.cwd;
    if (currentCwd) {
      ranked.set(currentCwd, { modified: Date.now(), busy: isBusy() ? 1 : 0, active: 1 });
    }
    for (const session of sessions()) {
      if (!session.cwd) continue;
      const existing = ranked.get(session.cwd) ?? { modified: 0, busy: 0, active: 0 };
      existing.modified = Math.max(existing.modified, sessionModifiedAt(session));
      existing.busy = Math.max(existing.busy, session.runtimeBusy ? 1 : 0);
      existing.active = Math.max(existing.active, session.runtimeActive ? 1 : 0);
      ranked.set(session.cwd, existing);
    }
    return [...ranked.entries()]
      .sort((left, right) => {
        if (left[1].busy !== right[1].busy) return right[1].busy - left[1].busy;
        if (left[1].active !== right[1].active) return right[1].active - left[1].active;
        if (left[1].modified !== right[1].modified) return right[1].modified - left[1].modified;
        return left[0].localeCompare(right[0], undefined, { sensitivity: "base" });
      })
      .map(([path]) => path)
      .slice(0, 6);
  });
  const allWorkspacePaths = createMemo(() => {
    const ranked = new Map<string, { modified: number; busy: number; active: number }>();
    for (const session of sessions()) {
      if (!session.cwd) continue;
      const existing = ranked.get(session.cwd) ?? { modified: 0, busy: 0, active: 0 };
      existing.modified = Math.max(existing.modified, sessionModifiedAt(session));
      existing.busy = Math.max(existing.busy, session.runtimeBusy ? 1 : 0);
      existing.active = Math.max(existing.active, session.runtimeActive ? 1 : 0);
      ranked.set(session.cwd, existing);
    }
    return [...ranked.entries()]
      .sort((left, right) => {
        if (left[1].busy !== right[1].busy) return right[1].busy - left[1].busy;
        if (left[1].active !== right[1].active) return right[1].active - left[1].active;
        if (left[1].modified !== right[1].modified) return right[1].modified - left[1].modified;
        return left[0].localeCompare(right[0], undefined, { sensitivity: "base" });
      })
      .map(([path]) => path);
  });
  const workspaceRuntimeByPath = createMemo(() => {
    const byPath = new Map<string, { runtimeBusy?: boolean; runtimeLabel?: string; runtimeActive?: boolean; runtimeState?: SessionSummary["runtimeState"] }>();
    for (const session of sessions()) {
      if (!session.cwd) continue;
      const key = session.cwd;
      const existing = byPath.get(key) ?? {};
      if (session.runtimeBusy) {
        existing.runtimeBusy = true;
        existing.runtimeLabel = session.runtimeLabel || existing.runtimeLabel;
        existing.runtimeState = session.runtimeState || existing.runtimeState;
      } else if (session.runtimeState === "stale" && !existing.runtimeBusy) {
        existing.runtimeLabel = session.runtimeLabel || existing.runtimeLabel;
        existing.runtimeState = "stale";
      }
      if (session.runtimeActive) existing.runtimeActive = true;
      byPath.set(key, existing);
    }
    return byPath;
  });
  const recentWorkspaceItems = createMemo(() => {
    return recentWorkspaces()
      .map((path) => ({ path, ...workspaceRuntimeByPath().get(path) }))
      .sort((left, right) => {
        const leftBusy = left.runtimeBusy ? 1 : 0;
        const rightBusy = right.runtimeBusy ? 1 : 0;
        if (leftBusy !== rightBusy) return rightBusy - leftBusy;
        const leftActive = left.runtimeActive ? 1 : 0;
        const rightActive = right.runtimeActive ? 1 : 0;
        if (leftActive !== rightActive) return rightActive - leftActive;
        return left.path.localeCompare(right.path, undefined, { sensitivity: "base" });
      });
  });
  const currentWorkspaceItem = createMemo(() => {
    const path = snapshot()?.cwd;
    if (!path) return undefined;
    return { path, ...workspaceRuntimeByPath().get(path) };
  });
  const runningWorkspaceItems = createMemo(() => {
    const current = currentWorkspaceItem()?.path;
    return recentWorkspaceItems().filter((item) => item.runtimeBusy && item.path !== current);
  });
  const recentWorkspaceList = createMemo(() => {
    const current = currentWorkspaceItem()?.path;
    const running = new Set(runningWorkspaceItems().map((item) => item.path));
    return recentWorkspaceItems().filter((item) => item.path !== current && !running.has(item.path));
  });
  const projectStripItems = createMemo(() => {
    const items: Array<(RuntimeBadgeInfo & { kind: "current" | "running" | "recent" })> = [];
    const current = currentWorkspaceItem();
    if (current) items.push({ ...current, kind: "current" });
    for (const item of runningWorkspaceItems()) items.push({ ...item, kind: "running" });
    for (const item of recentWorkspaceList()) items.push({ ...item, kind: "recent" });
    return items;
  });
  const hiddenWorkspaceItems = createMemo(() => {
    const hidden = hiddenWorkspaceSet();
    return allWorkspacePaths()
      .filter((path) => hidden.has(path))
      .map((path) => ({ path, ...workspaceRuntimeByPath().get(path) }));
  });
  const workspaceItemClass = (item: RuntimeBadgeInfo) => {
    const label = (item.runtimeLabel || "").toLowerCase();
    if (label.includes("stale")) return "is-stale";
    if (label.includes("shell")) return "is-shell";
    if (label.includes("retry")) return "is-retrying";
    if (label.includes("compact")) return "is-compacting";
    return "is-running";
  };
  const runningSessionCount = createMemo(() => sessions().filter((session) => session.runtimeBusy).length);
  const workspaceChangeMarks = createMemo(() => buildWorkspaceChangeMarks(workspace().changes));
  const workspaceChangedFiles = createMemo(() => workspace().changes.map((change) => change.file.replaceAll("\\", "/").trim()).filter(Boolean));
  const recentFiles = createMemo(() => [...new Set([...openFileTabs(), ...workspaceChangedFiles()].filter(Boolean))]);
  const fileRuntimeSessionKey = createMemo(() => snapshot()?.sessionFile || snapshot()?.cwd || "workspace");
  const promptDraftSessionKey = createMemo(() => snapshot()?.sessionFile || snapshot()?.cwd || "workspace");
  const isBusy = createMemo(() => Boolean(snapshot()?.isStreaming || snapshot()?.isCompacting || snapshot()?.isRetrying || snapshot()?.isBashRunning));
  const passiveView = createMemo(() => Boolean(snapshot()?.passiveView));
  const backgroundBusy = createMemo(() => Boolean(snapshot()?.backgroundBusy));
  const extensionStatuses = createMemo(() => snapshot()?.extensionStatuses ?? []);
  const latestExtensionNotice = createMemo(() => {
    const current = snapshot()?.extensionNotices?.[0];
    if (!current) return undefined;
    const dismissed = new Set(dismissedExtensionNoticeIds());
    return dismissed.has(current.id) ? undefined : current;
  });
  const sessionNavigationDisabled = createMemo(() => Boolean(isBusy() || backgroundBusy()));
  const liveElapsed = createMemo(() => {
    tick();
    const startedAt = runStartedAt();
    return startedAt ? Date.now() - startedAt : undefined;
  });

  createEffect(() => {
    const key = fileRuntimeSessionKey();
    setFileComments(readStoredJson<Record<string, WorkspaceLineComment[]>>(`${FILE_COMMENTS_STORAGE_PREFIX}${key}`, {}));
    setFilePromptContextItems(readStoredJson<WorkspacePromptContextItem[]>(`${FILE_PROMPT_CONTEXT_STORAGE_PREFIX}${key}`, []));
  });

  createEffect(() => {
    const activeNoticeIds = new Set((snapshot()?.extensionNotices ?? []).map((notice) => notice.id));
    setDismissedExtensionNoticeIds((current) => current.filter((id) => activeNoticeIds.has(id)));
  });

  createEffect(() => {
    const key = promptDraftSessionKey();
    setDraft(readStoredJson<string>(`${SESSION_DRAFT_STORAGE_PREFIX}${key}`, ""));
    setPromptHistoryIndex(-1);
    setPromptHistoryBaseDraft("");
  });

  createEffect(() => {
    const pending = pendingPromptSubmission();
    if (!pending) return;
    if (pending.sessionPath && snapshot()?.sessionFile && pending.sessionPath !== snapshot()?.sessionFile) return;

    const latestUser = [...sessionMessages()].reverse().find((message) => message.role === "user");
    if (!latestUser) return;
    const latestUserText = collectContentText(latestUser.content).trim();
    const latestUserTimestamp = normalizeTimestamp(latestUser.timestamp);
    if (latestUserText === pending.text && latestUserTimestamp != null && latestUserTimestamp >= pending.timestamp) {
      setPendingPromptSubmission(null);
    }
  });

  createEffect(() => {
    setSessionDraftPresence((current) => syncSessionDraftPresence(current, sessions()));
  });

  createEffect(() => {
    writeStoredJson(`${FILE_COMMENTS_STORAGE_PREFIX}${fileRuntimeSessionKey()}`, fileComments());
  });

  createEffect(() => {
    writeStoredJson(`${FILE_PROMPT_CONTEXT_STORAGE_PREFIX}${fileRuntimeSessionKey()}`, filePromptContextItems());
  });

  createEffect(() => {
    const key = promptDraftSessionKey();
    const value = draft();
    writeStoredJson(`${SESSION_DRAFT_STORAGE_PREFIX}${key}`, value);
    setSessionDraftPresence((current) => ({ ...current, [key]: Boolean(value.trim()) }));
  });

  const moveSettingsView = (next: "first" | "last" | number) => {
    const focusSelectedTab = () => {
      requestAnimationFrame(() => {
        const activeTab = settingsDialogRef?.querySelector<HTMLButtonElement>(".oc-settings-dialog-nav[data-selected='true']");
        activeTab?.focus();
      });
    };

    const currentIndex = SETTINGS_PANELS.findIndex((item) => item.id === settingsView());
    if (next === "first") {
      setSettingsView(SETTINGS_PANELS[0].id);
      focusSelectedTab();
      return;
    }
    if (next === "last") {
      setSettingsView(SETTINGS_PANELS[SETTINGS_PANELS.length - 1].id);
      focusSelectedTab();
      return;
    }
    const resolved = currentIndex < 0 ? 0 : (currentIndex + next + SETTINGS_PANELS.length) % SETTINGS_PANELS.length;
    setSettingsView(SETTINGS_PANELS[resolved].id);
    focusSelectedTab();
  };

  const sectionOpen = (id: string, fallback = false) => {
    const overrides = expandedSections();
    if (Object.prototype.hasOwnProperty.call(overrides, id)) return Boolean(overrides[id]);
    return fallback;
  };

  const sendBrowserNotification = (title: string, body: string, tag: string) => {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    new Notification(title, { body, tag });
  };

  const applyColorSchemePreference = (value: ColorSchemePreference) => {
    if (typeof document === "undefined") return;
    if (value === "system") {
      delete document.documentElement.dataset.colorScheme;
      return;
    }
    document.documentElement.dataset.colorScheme = value;
  };

  const applyFontPreferences = (sans: string, mono: string) => {
    if (typeof document === "undefined") return;
    document.documentElement.style.setProperty("--font-family-sans", sans.trim() || DEFAULT_UI_FONT);
    document.documentElement.style.setProperty("--font-family-mono", mono.trim() || DEFAULT_CODE_FONT);
  };

  const updateNotificationPreference = async (kind: "agent" | "errors", checked: boolean) => {
    if (!checked) {
      if (kind === "agent") setNotificationsAgent(false);
      else setNotificationsErrors(false);
      return;
    }

    if (typeof Notification === "undefined") {
      setError("This browser does not support desktop notifications.");
      return;
    }

    const permission = Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();

    if (permission !== "granted") {
      setError("Desktop notification permission was not granted.");
      return;
    }

    if (kind === "agent") setNotificationsAgent(true);
    else setNotificationsErrors(true);
  };

  async function refreshWorkspace() {
    try {
      const next = await fetchJson<WorkspaceState>("/api/workspace");
      setWorkspace(next);
      if (!selectedChange() && next.changes[0]) setSelectedChange(next.changes[0].file);
    } catch {
      // Keep last known workspace snapshot when git metadata is unavailable.
    }
  }

  function scheduleWorkspaceRefresh(delayMs = 120) {
    if (typeof window === "undefined") return;
    workspaceRefreshPending = true;
    if (workspaceRefreshTimer != null || workspaceRefreshInFlight) {
      return;
    }
    workspaceRefreshTimer = window.setTimeout(() => {
      workspaceRefreshTimer = undefined;
      void flushWorkspaceRefresh();
    }, delayMs);
  }

  async function flushWorkspaceRefresh() {
    if (!workspaceRefreshPending || workspaceRefreshInFlight) {
      return;
    }
    workspaceRefreshPending = false;
    workspaceRefreshInFlight = refreshWorkspace().finally(() => {
      workspaceRefreshInFlight = null;
      if (workspaceRefreshPending) {
        scheduleWorkspaceRefresh(80);
      }
    });
    await workspaceRefreshInFlight;
  }

  function resetFileBrowser() {
    setFileDirectories({});
    setExpandedDirectories({ "": true });
    setLoadingDirectories({});
    setFileTreeMode("all");
    setOpenFileTabs([]);
    setActiveFileTab("");
    setFilePreviews({});
    setFileBuffers({});
    setSavedFileBuffers({});
    setFileLoadingPath("");
    setFileSavingPath("");
    setFileFilter("");
  }

  async function loadDirectory(path = "", options?: { force?: boolean }) {
    if (!options?.force && fileDirectories()[path]) return fileDirectories()[path];
    setLoadingDirectories((current) => ({ ...current, [path]: true }));
    try {
      const payload = await fetchJson<WorkspaceTreePayload>(`/api/files?path=${encodeURIComponent(path)}`);
      setFileDirectories((current) => ({ ...current, [path]: payload.entries }));
      return payload.entries;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return [];
    } finally {
      setLoadingDirectories((current) => ({ ...current, [path]: false }));
    }
  }

  function ensureParentDirectories(path: string) {
    const segments = path.split("/").filter(Boolean);
    let current = "";
    setExpandedDirectories((existing) => ({ ...existing, "": true }));
    for (const segment of segments.slice(0, -1)) {
      current = current ? `${current}/${segment}` : segment;
      setExpandedDirectories((existing) => ({ ...existing, [current]: true }));
      void loadDirectory(current);
    }
  }

  async function fetchWorkspaceFile(path: string, options?: { force?: boolean }) {
    if (!options?.force && filePreviews()[path]) return filePreviews()[path];
    const preview = await fetchJson<WorkspaceFile>(`/api/file?path=${encodeURIComponent(path)}&mode=edit`);
    setFilePreviews((current) => ({ ...current, [path]: preview }));
    return preview;
  }

  function isFileDirty(path: string) {
    return fileBuffers()[path] !== savedFileBuffers()[path];
  }

  function hasDirtyFileTabs() {
    return openFileTabs().some((path) => isFileDirty(path));
  }

  function closeFileTab(path: string) {
    if (!path) return;
    if (isFileDirty(path) && !window.confirm(`Discard unsaved changes in ${path}?`)) return;

    const tabs = openFileTabs();
    const index = tabs.indexOf(path);
    const nextTabs = tabs.filter((item) => item !== path);
    setOpenFileTabs(nextTabs);
    if (activeFileTab() === path) {
      const nextActive = nextTabs[index] ?? nextTabs[index - 1] ?? nextTabs[0] ?? "";
      setActiveFileTab(nextActive);
    }
  }

  async function openFile(path: string, options?: { force?: boolean; preserveDraft?: boolean }) {
    const normalizedPath = path.replaceAll("\\", "/").trim();
    if (!normalizedPath) return;
    try {
      setError("");
      setReviewPanelOpen(true);
      if (typeof window !== "undefined" && window.innerWidth <= 1080) {
        setWorkspaceOpen(true);
      }
      setFileLoadingPath(normalizedPath);
      setOpenFileTabs((current) => current.includes(normalizedPath) ? current : [...current, normalizedPath]);
      setActiveFileTab(normalizedPath);
      setWorkspaceTab("files");
      ensureParentDirectories(normalizedPath);

      if (!options?.force && filePreviews()[normalizedPath]) {
        if (!(normalizedPath in fileBuffers())) {
          const content = filePreviews()[normalizedPath]?.content ?? "";
          setFileBuffers((current) => ({ ...current, [normalizedPath]: content }));
          setSavedFileBuffers((current) => ({ ...current, [normalizedPath]: content }));
        }
        return;
      }

      const preview = await fetchWorkspaceFile(normalizedPath, options);

      if (!options?.preserveDraft || !(normalizedPath in fileBuffers())) {
        setFileBuffers((current) => ({ ...current, [normalizedPath]: preview.content }));
      }
      setSavedFileBuffers((current) => ({ ...current, [normalizedPath]: preview.content }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFileLoadingPath((current) => current === normalizedPath ? "" : current);
    }
  }

  async function saveFile(path = activeFileTab()) {
    if (!path || !isFileDirty(path) || filePreviews()[path]?.editable === false) return;
    try {
      setError("");
      setFileSavingPath(path);
      const preview = await postJson<WorkspaceFile>("/api/file", { path, content: fileBuffers()[path] ?? "" });
      setFilePreviews((current) => ({ ...current, [path]: preview }));
      setFileBuffers((current) => ({ ...current, [path]: preview.content }));
      setSavedFileBuffers((current) => ({ ...current, [path]: preview.content }));
      await refreshWorkspace();
      pushActivity("success", "File saved", path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFileSavingPath((current) => current === path ? "" : current);
    }
  }

  async function reloadSelectedFile(path = activeFileTab()) {
    if (!path) return;
    if (isFileDirty(path) && !window.confirm(`Discard unsaved changes in ${path}?`)) return;
    await openFile(path, { force: true, preserveDraft: false });
  }

  async function refreshFileTree() {
    const expanded = Object.entries(expandedDirectories())
      .filter(([, isOpen]) => isOpen)
      .map(([path]) => path);
    setFileDirectories({});
    await Promise.all(expanded.map((path) => loadDirectory(path, { force: true })));
  }

  function openFilePicker() {
    setFileSearchOpen(true);
    setFileSearchQuery("");
    setFileSearchResults([]);
  }

  function closeFilePicker() {
    setFileSearchOpen(false);
    setFileSearchPending(false);
  }

  async function searchWorkspaceFiles(query = fileSearchQuery()) {
    const nextQuery = query.trim();
    if (!nextQuery) {
      setFileSearchResults([]);
      return;
    }
    try {
      setFileSearchPending(true);
      const payload = await fetchJson<FileSearchPayload>(`/api/file-search?query=${encodeURIComponent(nextQuery)}`);
      setFileSearchResults(payload.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFileSearchPending(false);
    }
  }

  async function openFileFromPicker(path: string) {
    if (!path) return;
    setFileTreeMode("all");
    closeFilePicker();
    await openFile(path);
  }

  async function searchDirectories(query = projectQuery()) {
    try {
      setProjectSearchPending(true);
      const payload = await fetchJson<DirectorySearchPayload>(`/api/directories?query=${encodeURIComponent(query)}`);
      setProjectResults(payload.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProjectSearchPending(false);
    }
  }

  async function openWorkspace(cwd: string) {
    const nextCwd = cwd.trim();
    if (!nextCwd) return;
    try {
      if (hasDirtyFileTabs() && !window.confirm("Discard unsaved file edits before opening another workspace?")) {
        return;
      }

      const previousCwd = snapshot()?.cwd;
      setError("");
      setTitleEditing(false);
      setEditingSessionPath("");
      setDrawer(null);
      setSidebarOpen(false);
      setWorkspaceOpen(false);
      setForceBottom(true);
      setUserScrolled(false);
      setSelectedChange("");
      ensureWorkspaceVisible(nextCwd);
      setBusyLabel("Loading workspace");

      const payload = await postJson<WorkspaceOpenPayload>("/api/workspace/open", { cwd: nextCwd, createNewSession: true });
      applyStateSnapshot(payload.state, { replace: true });
      if (payload.sessions) {
        setSessions((current) => mergeSessionSummaries(current, payload.sessions));
      }
      if (payload.workspace) {
        setWorkspace(payload.workspace);
        setSelectedChange(payload.workspace.changes[0]?.file ?? "");
      } else if (payload.state.cwd !== previousCwd) {
        setWorkspace({ branch: undefined, clean: true, changes: [] });
      }
      setStreamingMessage(null);
      resetFileBrowser();
      if (payload.state.loadingSession) {
        setBusyLabel("Loading session");
        void syncLoadingSession(payload.state.sessionFile, { previousCwd: snapshot()?.cwd, expectedCwd: payload.state.cwd });
      }
      void refreshWorkspace();
      void loadDirectory("");
      pushActivity("success", "Workspace opened", nextCwd);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function pushActivity(tone: ActivityItem["tone"], title: string, body: string) {
    setActivity((items) => [
      { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, tone, title, body, when: new Date().toISOString() },
      ...items,
    ].slice(0, 24));
  }

  function syncRunPhaseFromSnapshotState(state: Snapshot) {
    if (state.loadingSession) {
      setBusyLabel("Loading session");
      return;
    }
    if (!state.isStreaming) setStreamingMessage(null);
    if (state.passiveView && state.backgroundBusy) {
      setBusyLabel(
        "Background run",
        state.backgroundSessionName ? `Still active in ${state.backgroundSessionName}` : "Another session continues running.",
      );
      return;
    }
    if (state.isCompacting) {
      setBusyLabel("Compacting session");
      return;
    }
    if (state.isRetrying) {
      setBusyLabel("Retrying response");
      return;
    }
    if (!state.isStreaming) {
      setBusyLabel("Idle");
    }
  }

  function applyStateSnapshot(nextState: Snapshot, options?: { full?: boolean; replace?: boolean }) {
    const hasMessages = Object.prototype.hasOwnProperty.call(nextState, "messages");
    if (hasMessages) {
      setSessionMessages(nextState.messages ?? []);
    } else if (options?.replace) {
      setSessionMessages([]);
    }
    const merged = mergeSnapshotState(snapshot(), nextState, options);
    setSnapshot(merged);
    setTitleDraft((current) => (titleEditing() ? current : merged.sessionName || ""));
    syncRunPhaseFromSnapshotState(merged);
    return merged;
  }

  function applyBootstrapPayload(payload: BootstrapPayload, options?: { syncFiles?: boolean }) {
    const previousCwd = snapshot()?.cwd;
    const cwdChanged = payload.state.cwd !== previousCwd;
    applyStateSnapshot(payload.state, { full: true, replace: true });
    setSessions((current) => mergeSessionSummaries(current, payload.sessions));
    setWorkspace(payload.workspace);
    if (cwdChanged) {
      setSelectedChange(payload.workspace.changes[0]?.file ?? "");
      if (options?.syncFiles !== false) {
        resetFileBrowser();
        void loadDirectory("");
      }
    } else if (!selectedChange() && payload.workspace.changes[0]) {
      setSelectedChange(payload.workspace.changes[0].file);
    }
  }

  async function syncLoadingSession(expectedSessionFile?: string, options?: { previousCwd?: string; expectedCwd?: string }) {
    const syncVersion = ++loadingSessionSyncVersion;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const payload = await fetchJson<StatePayload>("/api/state");
        if (syncVersion !== loadingSessionSyncVersion) return;
        const nextState = applyStateSnapshot(payload.state, { full: true });
        if (expectedSessionFile && payload.state.sessionFile && payload.state.sessionFile !== expectedSessionFile) return;
        if (!nextState.loadingSession) {
          if (options?.expectedCwd && options.expectedCwd !== options.previousCwd) {
            resetFileBrowser();
            void refreshWorkspace();
            void loadDirectory("");
          }
          return;
        }
      } catch {
        // Let the next retry resync if the gateway missed a state update.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 400));
    }
  }

  async function bootstrap() {
    const payload = await fetchJson<BootstrapPayload>("/api/bootstrap");
    setTitleEditing(false);
    setEditingSessionPath("");
    applyBootstrapPayload(payload, { syncFiles: false });
    resetFileBrowser();
    await loadDirectory("");
  }

  function syncVisibleTurns() {
    setVisibleTurns(window.innerWidth <= 900 ? MOBILE_TURNS : DESKTOP_TURNS);
  }

  function closeDrawers() {
    setDrawer(null);
  }

  function setBusyLabel(label: string, detail?: string) {
    setRunPhase({ label, detail });
  }

  function bindEvents() {
    const source = new EventSource(resolveBrowserUrl("/api/events"));
    source.onopen = () => {
      const wasConnected = connected();
      setConnected(true);
      if (!wasConnected) {
        void fetchJson<StatePayload>("/api/state")
          .then((payload) => applyStateSnapshot(payload.state, { full: true }))
          .catch(() => {});
        void fetchJson<{ sessions: SessionSummary[] }>("/api/sessions")
          .then((payload) => setSessions((current) => mergeSessionSummaries(current, payload.sessions)))
          .catch(() => {});
        void refreshWorkspace();
      }
    };
    source.onerror = () => setConnected(false);
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.type === "state") {
        const nextState = applyStateSnapshot(payload.state, { full: payload.full !== false });
        if (nextState.loadingSession) {
          void syncLoadingSession(nextState.sessionFile);
        }
        return;
      }
      if (payload.type === "sessions") {
        setSessions((current) => mergeSessionSummaries(current, payload.sessions));
        return;
      }
      if (payload.type === "streaming_message") {
        if (payload.sessionPath && payload.sessionPath !== snapshot()?.sessionFile) {
          return;
        }
        setStreamingMessage(payload.message);
        const assistantEvent = payload.assistantMessageEvent as { type?: string } | undefined;
        if (snapshot()?.isBashRunning) setBusyLabel("Running shell command");
        else if (assistantEvent?.type?.includes("text")) setBusyLabel("Writing reply");
        return;
      }
      if (payload.type === "extension_ui_notice") {
        const notice = payload.notice as { level?: "info" | "warning" | "error"; message?: string } | undefined;
        if (notice?.message) {
          pushActivity(notice.level === "error" ? "error" : "neutral", "Extension notice", notice.message);
        }
        return;
      }
      if (payload.type === "server_error" || payload.type === "extension_error") {
        setPendingPromptSubmission(null);
        const message = payload.error?.message ?? "Unknown error";
        setError(message);
        pushActivity("error", "Runtime error", message);
        if (errorSoundEnabled()) playCompletionSound(errorSoundPreset());
        if (notificationsErrors()) sendBrowserNotification("Pi runtime error", message, "pi-web-runtime-error");
        return;
      }
      if (payload.type === "session_event") {
        const activeSessionPath = snapshot()?.sessionFile;
        const eventSessionPath = typeof payload.sessionPath === "string" ? payload.sessionPath : undefined;
        if (eventSessionPath && activeSessionPath && eventSessionPath !== activeSessionPath) {
          return;
        }
        const sessionEvent = payload.event;
        if (sessionEvent.type === "agent_start") {
          setRunStartedAt(Date.now());
          setBusyLabel("Thinking", snapshot()?.thinkingLevel ? `Reasoning ${snapshot()?.thinkingLevel}` : undefined);
          pushActivity("neutral", "Run started", "Pi is working on the current turn.");
        }
        if (sessionEvent.type === "tool_execution_start") {
          setBusyLabel(sessionEvent.toolName === "bash" ? "Running shell command" : `Using ${toolLabel(sessionEvent.toolName)}`, summarizeArgs(sessionEvent.args));
          pushActivity("neutral", `Tool started · ${sessionEvent.toolName}`, summarizeArgs(sessionEvent.args));
        }
        if (sessionEvent.type === "tool_execution_end") {
          pushActivity(sessionEvent.isError ? "error" : "success", `Tool ${sessionEvent.isError ? "failed" : "finished"} · ${sessionEvent.toolName}`, sessionEvent.isError ? "Execution returned an error." : "Execution completed successfully.");
          if (isWorkspaceMutationTool(sessionEvent.toolName)) {
            scheduleWorkspaceRefresh();
          }
          if (snapshot()?.isStreaming) setBusyLabel("Thinking");
          if (sessionEvent.isError) {
            if (errorSoundEnabled()) playCompletionSound(errorSoundPreset());
            if (notificationsErrors()) sendBrowserNotification("Pi tool error", `${toolLabel(sessionEvent.toolName)} returned an error.`, `pi-web-tool-error-${sessionEvent.toolName}`);
          }
        }
        if (sessionEvent.type === "agent_end") {
          const duration = runStartedAt() ? Date.now() - runStartedAt()! : undefined;
          if (duration) setLastDurationMs(duration);
          setRunStartedAt(undefined);
          setBusyLabel("Idle");
          pushActivity("success", "Run finished", duration ? `Reply finished in ${formatDuration(duration)}.` : `${sessionEvent.messages.length} message(s) saved.`);
          if (soundEnabled()) playCompletionSound(soundPreset());
          if (notificationsAgent()) sendBrowserNotification("Pi finished a reply", duration ? `Reply finished in ${formatDuration(duration)}.` : "The active session saved new messages.", "pi-web-agent-finished");
          scheduleWorkspaceRefresh(40);
        }
      }
    };
    onCleanup(() => source.close());
  }

  onMount(() => {
    void bootstrap().then(() => {
      syncVisibleTurns();
      bindEvents();
      setProjectQuery(snapshot()?.cwd || "");
      void searchDirectories("");
    }).catch((err) => setError(err instanceof Error ? err.message : String(err))).finally(() => {
      setBootstrapPending(false);
    });
    const onResize = () => syncVisibleTurns();
    window.addEventListener("resize", onResize);
    onCleanup(() => window.removeEventListener("resize", onResize));
    try {
      const storedSettingsRaw = window.localStorage.getItem(UI_SETTINGS_KEY);
      if (storedSettingsRaw) {
        const storedSettings = JSON.parse(storedSettingsRaw) as StoredUiSettings;
        if (storedSettings.colorScheme) setColorScheme(storedSettings.colorScheme);
        if (typeof storedSettings.uiFont === "string") setUIFont(storedSettings.uiFont);
        if (typeof storedSettings.codeFont === "string") setCodeFont(storedSettings.codeFont);
        if (typeof storedSettings.showReasoningSummaries === "boolean") setShowReasoningSummaries(storedSettings.showReasoningSummaries);
        if (typeof storedSettings.shellToolPartsExpanded === "boolean") setShellToolPartsExpanded(storedSettings.shellToolPartsExpanded);
        if (typeof storedSettings.editToolPartsExpanded === "boolean") setEditToolPartsExpanded(storedSettings.editToolPartsExpanded);
        if (typeof storedSettings.notificationsAgent === "boolean") setNotificationsAgent(storedSettings.notificationsAgent);
        if (typeof storedSettings.notificationsErrors === "boolean") setNotificationsErrors(storedSettings.notificationsErrors);
        if (typeof storedSettings.completionSoundEnabled === "boolean") setSoundEnabled(storedSettings.completionSoundEnabled);
        if (storedSettings.completionSoundPreset) setSoundPreset(storedSettings.completionSoundPreset);
        if (typeof storedSettings.errorSoundEnabled === "boolean") setErrorSoundEnabled(storedSettings.errorSoundEnabled);
        if (storedSettings.errorSoundPreset) setErrorSoundPreset(storedSettings.errorSoundPreset);
      }
      const storedHiddenWorkspaces = window.localStorage.getItem(HIDDEN_WORKSPACES_STORAGE_KEY);
      if (storedHiddenWorkspaces) {
        const parsed = JSON.parse(storedHiddenWorkspaces);
        if (Array.isArray(parsed)) {
          setHiddenWorkspaces(parsed.filter((value): value is string => typeof value === "string"));
        }
      }
      const storedSidebarWidth = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (storedSidebarWidth) {
        const parsedWidth = Number.parseInt(storedSidebarWidth, 10);
        if (Number.isFinite(parsedWidth)) {
          setSidebarWidth(clampSidebarWidth(parsedWidth));
        }
      }
      let restoredWorkspacePanelWidth = workspacePanelWidth();
      const storedWorkspacePanelWidth = window.localStorage.getItem(WORKSPACE_PANEL_WIDTH_STORAGE_KEY);
      if (storedWorkspacePanelWidth) {
        const parsedWidth = Number.parseInt(storedWorkspacePanelWidth, 10);
        if (Number.isFinite(parsedWidth)) {
          restoredWorkspacePanelWidth = clampWorkspacePanelWidth(parsedWidth);
          setWorkspacePanelWidth(restoredWorkspacePanelWidth);
        }
      }
      const storedFileTreeWidth = window.localStorage.getItem(FILE_TREE_WIDTH_STORAGE_KEY);
      if (storedFileTreeWidth) {
        const parsedWidth = Number.parseInt(storedFileTreeWidth, 10);
        if (Number.isFinite(parsedWidth)) {
          setFileTreeWidth(clampFileTreeWidth(parsedWidth, restoredWorkspacePanelWidth));
        }
      }
      const storedReviewPanelOpen = window.localStorage.getItem(REVIEW_PANEL_OPEN_STORAGE_KEY);
      if (storedReviewPanelOpen != null) {
        setReviewPanelOpen(storedReviewPanelOpen === "true");
      }
      const storedFileTreeOpen = window.localStorage.getItem(FILE_TREE_OPEN_STORAGE_KEY);
      if (storedFileTreeOpen != null) {
        setFileTreeOpen(storedFileTreeOpen === "true");
      }
      const savedPreset = window.localStorage.getItem(SOUND_STORAGE_KEY) as SoundPreset | null;
      const savedEnabled = window.localStorage.getItem(SOUND_ENABLED_KEY);
      if (savedPreset) setSoundPreset(savedPreset);
      if (savedEnabled != null) setSoundEnabled(savedEnabled === "true");
    } catch {
      // ignore localStorage errors
    }
    applyColorSchemePreference(colorScheme());
    applyFontPreferences(uiFont(), codeFont());
  });

  createEffect(() => {
    const activeDrawer = drawer();
    if (activeDrawer !== "project") return;
    void searchDirectories(projectQuery());
  });

  createEffect(() => {
    if (!fileSearchOpen()) return;
    const query = fileSearchQuery().trim();
    if (!query) {
      setFileSearchResults([]);
      setFileSearchPending(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchWorkspaceFiles(query);
    }, 120);
    onCleanup(() => window.clearTimeout(timer));
  });

  createEffect(() => {
    if (drawer() !== "settings") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeDrawers();
    };

    window.addEventListener("keydown", handleKeyDown);
    requestAnimationFrame(() => settingsDialogRef?.focus());

    onCleanup(() => window.removeEventListener("keydown", handleKeyDown));
  });

  createEffect(() => {
    if (fileDirectories()[""]) return;
    void loadDirectory("");
  });

  createEffect(() => {
    if (!isBusy()) return;
    const timer = window.setInterval(() => setTick(Date.now()), 250);
    onCleanup(() => window.clearInterval(timer));
  });

  createEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "p") {
        event.preventDefault();
        openFilePicker();
        return;
      }
      if (key === "w" && activeFileTab()) {
        event.preventDefault();
        closeFileTab(activeFileTab());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  createEffect(() => {
    if (!transcriptRef) return;
    visibleTurnsList();
    if (!userScrolled() || forceBottom()) {
      requestAnimationFrame(() => {
        if (!transcriptRef) return;
        transcriptRef.scrollTop = transcriptRef.scrollHeight;
        setForceBottom(false);
      });
    }
  });

  createEffect(() => {
    if (!titleEditing()) return;
    requestAnimationFrame(() => {
      titleInputRef?.focus();
      titleInputRef?.select();
    });
  });

  createEffect(() => {
    if (!editingSessionPath()) return;
    requestAnimationFrame(() => {
      sessionInputRef?.focus();
      sessionInputRef?.select();
    });
  });

  createEffect(() => {
    const path = editingSessionPath();
    if (!path) return;
    if (!sessions().some((session) => session.path === path)) {
      setEditingSessionPath("");
      setSessionDraft("");
    }
  });

  createEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(UI_SETTINGS_KEY, JSON.stringify({
        colorScheme: colorScheme(),
        uiFont: uiFont(),
        codeFont: codeFont(),
        showReasoningSummaries: showReasoningSummaries(),
        shellToolPartsExpanded: shellToolPartsExpanded(),
        editToolPartsExpanded: editToolPartsExpanded(),
        notificationsAgent: notificationsAgent(),
        notificationsErrors: notificationsErrors(),
        completionSoundEnabled: soundEnabled(),
        completionSoundPreset: soundPreset(),
        errorSoundEnabled: errorSoundEnabled(),
        errorSoundPreset: errorSoundPreset(),
      } satisfies StoredUiSettings));
      window.localStorage.setItem(SOUND_STORAGE_KEY, soundPreset());
      window.localStorage.setItem(SOUND_ENABLED_KEY, String(soundEnabled()));
      window.localStorage.setItem(HIDDEN_WORKSPACES_STORAGE_KEY, JSON.stringify(hiddenWorkspaces()));
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth()));
      window.localStorage.setItem(WORKSPACE_PANEL_WIDTH_STORAGE_KEY, String(clampWorkspacePanelWidth(workspacePanelWidth())));
      window.localStorage.setItem(FILE_TREE_WIDTH_STORAGE_KEY, String(clampFileTreeWidth(fileTreeWidth(), workspacePanelWidth())));
      window.localStorage.setItem(REVIEW_PANEL_OPEN_STORAGE_KEY, String(reviewPanelOpen()));
      window.localStorage.setItem(FILE_TREE_OPEN_STORAGE_KEY, String(fileTreeOpen()));
    } catch {
      // ignore localStorage errors
    }
  });

  createEffect(() => applyColorSchemePreference(colorScheme()));

  createEffect(() => applyFontPreferences(uiFont(), codeFont()));

  const handleScroll = () => {
    if (!transcriptRef) return;
    const delta = transcriptRef.scrollHeight - transcriptRef.clientHeight - transcriptRef.scrollTop;
    setUserScrolled(delta > 12);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? "" : current)), 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const ensureInteractiveSession = async () => {
    const sessionPath = snapshot()?.sessionFile;
    const previousCwd = snapshot()?.cwd;
    if (!passiveView() || !sessionPath) return true;
    if (backgroundBusy()) {
      setError("Another session is still running. Let it finish, or switch back there to abort it.");
      pushActivity("neutral", "Background run continues", "You are viewing a saved session while another session keeps running.");
      return false;
    }

    const payload = await postJson<SessionSwitchPayload>("/api/session/switch", { sessionPath });
    applyStateSnapshot(payload.state, { replace: true });
    if (payload.state.loadingSession) {
      void syncLoadingSession(payload.state.sessionFile, { previousCwd, expectedCwd: payload.state.cwd });
    }
    return true;
  };

  const switchSession = async (session: SessionSummary) => {
    try {
      const previousCwd = snapshot()?.cwd;
      if (session.archivedAt) {
        await postJson("/api/session/archive", { sessionPath: session.path, archived: false });
      }
      setSidebarOpen(false);
      setForceBottom(true);
      setUserScrolled(false);
      setError("");
      setTitleEditing(false);
      setEditingSessionPath("");
      ensureWorkspaceVisible(session.cwd);
      const payload = await postJson<SessionSwitchPayload>("/api/session/switch", { sessionPath: session.path });
      applyStateSnapshot(payload.state, { replace: true });
      setStreamingMessage(null);
      if (payload.state.loadingSession) {
        setBusyLabel("Loading session");
        if (payload.state.cwd !== previousCwd) {
          resetFileBrowser();
        }
        void syncLoadingSession(payload.state.sessionFile, { previousCwd, expectedCwd: payload.state.cwd });
      } else if (payload.state.cwd !== previousCwd) {
        resetFileBrowser();
        void refreshWorkspace();
        void loadDirectory("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const newSession = async () => {
    try {
      const previousCwd = snapshot()?.cwd;
      setSidebarOpen(false);
      setForceBottom(true);
      setUserScrolled(false);
      setError("");
      setTitleEditing(false);
      setEditingSessionPath("");
      setPendingPromptSubmission(null);
      const payload = await postJson<NewSessionPayload>("/api/session/new");
      applyStateSnapshot(payload.state, { full: true, replace: true });
      setStreamingMessage(null);
      setRunStartedAt(undefined);
      setBusyLabel("Idle");
      if (payload.session) {
        setSessions((current) => sortSessions([payload.session!, ...current.filter((item) => item.path !== payload.session!.path)]));
      }
      if (payload.state.cwd !== previousCwd) {
        resetFileBrowser();
        void loadDirectory("");
      }
      void refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const startTitleRename = () => {
    setEditingSessionPath("");
    setTitleDraft(snapshot()?.sessionName || "");
    setTitleEditing(true);
  };

  const startSessionRename = (session: SessionSummary) => {
    setTitleEditing(false);
    setEditingSessionPath(session.path);
    setSessionDraft(session.name || session.firstMessage || "");
  };

  const cancelSessionRename = () => {
    setEditingSessionPath("");
    setSessionDraft("");
  };

  const renameSession = async () => {
    const next = titleDraft().trim();
    if (next === (snapshot()?.sessionName || "")) {
      setTitleEditing(false);
      return;
    }
    const previousSnapshot = snapshot();
    const previousSessions = sessions();
    const previousDraft = titleDraft();
    try {
      setError("");
      setSnapshot((current) => (current ? { ...current, sessionName: next } : current));
      if (snapshot()?.sessionFile) {
        updateSessionSummary(snapshot()!.sessionFile, (item) => ({ ...item, name: next }));
      }
      setTitleEditing(false);
      await postJson("/api/session/name", { name: next });
      pushActivity("success", "Session renamed", next || "Untitled session");
    } catch (err) {
      setSnapshot(previousSnapshot);
      setSessions(previousSessions);
      setTitleDraft(previousDraft);
      setTitleEditing(true);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const renameListedSession = async (sessionPath: string) => {
    if (editingSessionPath() !== sessionPath) return;
    const session = sessions().find((item) => item.path === sessionPath);
    const next = sessionDraft().trim();
    if (next === (session?.name || "")) {
      cancelSessionRename();
      return;
    }
    const previousSessions = sessions();
    const previousSnapshot = snapshot();
    const previousDraft = sessionDraft();
    try {
      setError("");
      updateSessionSummary(sessionPath, (item) => ({ ...item, name: next }));
      if (sessionPath === snapshot()?.sessionFile) {
        setSnapshot((current) => (current ? { ...current, sessionName: next } : current));
        setTitleDraft(next);
      }
      cancelSessionRename();
      await postJson("/api/session/name", { sessionPath, name: next });
      pushActivity("success", "Session renamed", next || "Untitled session");
    } catch (err) {
      setSessions(previousSessions);
      setSnapshot(previousSnapshot);
      setEditingSessionPath(sessionPath);
      setSessionDraft(previousDraft);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const archiveSession = async (session: SessionSummary, archived = true) => {
    const isCurrentSession = session.path === snapshot()?.sessionFile;
    const previousSessions = sessions();
    try {
      setError("");
      if (!isCurrentSession) {
        updateSessionSummary(session.path, (item) => ({
          ...item,
          archivedAt: archived ? Date.now() : undefined,
        }));
      }
      await postJson("/api/session/archive", { sessionPath: session.path, archived });
      if (editingSessionPath() === session.path) cancelSessionRename();
      if (!archived) {
        ensureWorkspaceVisible(session.cwd);
      }
      pushActivity(
        "success",
        archived ? "Session archived" : "Session restored",
        session.name || session.firstMessage || basename(session.path) || "Untitled session",
      );
    } catch (err) {
      setSessions(previousSessions);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const hideWorkspace = (workspacePath: string) => {
    if (!workspacePath || workspacePath === snapshot()?.cwd) {
      setError("You can't hide the workspace that is currently open.");
      return;
    }
    setHiddenWorkspaces((current) => current.includes(workspacePath) ? current : [...current, workspacePath]);
    pushActivity("neutral", "Workspace hidden", basename(workspacePath) || workspacePath);
  };

  const restoreWorkspace = (workspacePath: string) => {
    setHiddenWorkspaces((current) => current.filter((item) => item !== workspacePath));
    pushActivity("success", "Workspace restored", basename(workspacePath) || workspacePath);
  };

  const ensureWorkspaceVisible = (workspacePath?: string) => {
    if (!workspacePath) return;
    setHiddenWorkspaces((current) => current.filter((item) => item !== workspacePath));
  };

  const updateSessionSummary = (sessionPath: string, updater: (session: SessionSummary) => SessionSummary) => {
    setSessions((current) => current.map((item) => (item.path === sessionPath ? updater(item) : item)));
  };

  const updateWorkspaceSessions = (workspacePath: string, updater: (session: SessionSummary) => SessionSummary) => {
    setSessions((current) => current.map((item) => (item.cwd === workspacePath ? updater(item) : item)));
  };

  const archiveWorkspaceSessions = async (workspacePath: string) => {
    const label = basename(workspacePath) || workspacePath;
    if (!window.confirm(`Archive all sessions in ${label}? They will be hidden from the sidebar.`)) return;
    const previousSessions = sessions();
    const previousHidden = hiddenWorkspaces();
    try {
      setError("");
      const archivedAt = Date.now();
      batch(() => {
        updateWorkspaceSessions(workspacePath, (item) => ({ ...item, archivedAt }));
        setHiddenWorkspaces((current) => current.includes(workspacePath) ? current : [...current, workspacePath]);
      });
      const result = await postJson<{ ok: boolean; count: number }>("/api/workspace/archive-sessions", { cwd: workspacePath, archived: true });
      pushActivity("success", "Workspace archived", `${result.count} session(s) archived in ${label}.`);
    } catch (err) {
      batch(() => {
        setSessions(previousSessions);
        setHiddenWorkspaces(previousHidden);
      });
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const startSidebarResize = (event: PointerEvent) => {
    if (typeof window === "undefined" || window.innerWidth <= 900) return;
    if (event.button !== 0) return;

    event.preventDefault();
    const startX = event.clientX;
    const startWidth = clampSidebarWidth(sidebarWidth());

    const handleMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      setSidebarWidth(clampSidebarWidth(startWidth + delta));
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp, { once: true });
  };

  const submitPrompt = async (streamingBehavior?: "steer" | "followUp") => {
    const previousDraft = draft();
    const previousContextItems = filePromptContextItems();
    const previousSessions = sessions();
    const message = previousDraft.trim();
    const promptContext = formatPromptContextForMessage(previousContextItems);
    const combined = [promptContext, message].filter(Boolean).join("\n\n");
    if (!combined) return;
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      const timestamp = Date.now();
      const currentSessionPath = snapshot()?.sessionFile;
      if (!streamingBehavior) {
        setPendingPromptSubmission({
          sessionPath: currentSessionPath,
          timestamp,
          text: combined,
          message: {
            role: "user",
            timestamp,
            content: combined,
          },
        });
        if (currentSessionPath && message) {
          updateSessionSummary(currentSessionPath, (session) => ({
            ...session,
            lastUserMessage: message,
            modified: timestamp,
            messageCount: session.messageCount + 1,
          }));
        }
      }
      setDraft("");
      setPromptHistoryIndex(-1);
      setPromptHistoryBaseDraft("");
      setFilePromptContextItems([]);
      setForceBottom(true);
      setUserScrolled(false);
      if (!streamingBehavior && !isBusy()) {
        setBusyLabel("Sending");
      }
      await postJson("/api/prompt", streamingBehavior ? { message: combined, streamingBehavior } : { message: combined });
      if (message) {
        const historyKey = `${SESSION_PROMPT_HISTORY_STORAGE_PREFIX}${promptDraftSessionKey()}`;
        const nextHistory = [message, ...readStoredJson<string[]>(historyKey, []).filter((entry) => entry !== message)].slice(0, 20);
        writeStoredJson(historyKey, nextHistory);
      }
    } catch (err) {
      setPendingPromptSubmission(null);
      setSessions(previousSessions);
      setDraft(previousDraft);
      setFilePromptContextItems(previousContextItems);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const abortRun = async () => {
    try {
      setError("");
      await postJson("/api/abort");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const recallPromptHistory = (direction: "up" | "down") => {
    const history = readStoredJson<string[]>(`${SESSION_PROMPT_HISTORY_STORAGE_PREFIX}${promptDraftSessionKey()}`, []);
    if (history.length === 0) return;

    if (direction === "up") {
      if (promptHistoryIndex() < 0) {
        setPromptHistoryBaseDraft(draft());
        setPromptHistoryIndex(0);
        setDraft(history[0] ?? "");
        setForceBottom(true);
        return;
      }

      const nextIndex = Math.min(promptHistoryIndex() + 1, history.length - 1);
      setPromptHistoryIndex(nextIndex);
      setDraft(history[nextIndex] ?? "");
      setForceBottom(true);
      return;
    }

    if (promptHistoryIndex() < 0) return;
    if (promptHistoryIndex() === 0) {
      setPromptHistoryIndex(-1);
      setDraft(promptHistoryBaseDraft());
      setPromptHistoryBaseDraft("");
      return;
    }

    const nextIndex = promptHistoryIndex() - 1;
    setPromptHistoryIndex(nextIndex);
    setDraft(history[nextIndex] ?? "");
    setForceBottom(true);
  };

  const compactNow = async () => {
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      await postJson("/api/compact");
      pushActivity("success", "Compaction triggered", "Manual compaction request sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateModel = async (value: string) => {
    const [provider, ...rest] = value.split("/");
    const modelId = rest.join("/");
    if (!provider || !modelId) return;
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      await postJson("/api/model", { provider, modelId });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateThinking = async (level: string) => {
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      await postJson("/api/thinking", { level });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateModes = async (kind: "steeringMode" | "followUpMode", value: string) => {
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      await postJson("/api/modes", { [kind]: value });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleTool = async (name: string) => {
    const next = new Set(activeToolSet());
    if (next.has(name)) next.delete(name);
    else next.add(name);
    try {
      setError("");
      if (!(await ensureInteractiveSession())) return;
      await postJson("/api/tools", { toolNames: [...next] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleDirectory = async (path: string) => {
    const isOpen = Boolean(expandedDirectories()[path]);
    setExpandedDirectories((current) => ({ ...current, [path]: !isOpen }));
    if (!isOpen) await loadDirectory(path);
  };

  const toggleSection = (id: string) => {
    setExpandedSections((current) => ({ ...current, [id]: !current[id] }));
  };

  const renderSessionRow = (item: SessionSummary) => {
    const isCurrent = () => item.path === snapshot()?.sessionFile;
    const isEditing = () => editingSessionPath() === item.path;
    return (
      <OpenCodeSessionRow
        item={item}
        hasDraft={Boolean(sessionDraftPresence()[item.path])}
        isCurrent={isCurrent()}
        isEditing={isEditing()}
        sessionDraft={sessionDraft()}
        isBusy={isBusy()}
        onSwitch={() => void switchSession(item)}
        onStartRename={() => startSessionRename(item)}
        onArchiveToggle={() => void archiveSession(item, !item.archivedAt ? true : false)}
        onSessionDraftChange={setSessionDraft}
        onRename={() => editingSessionPath() === item.path && void renameListedSession(item.path)}
        onCancelRename={cancelSessionRename}
        inputRef={sessionInputRef}
      />
    );
  };

  const renderWorkspaceRuntimeBadge = (item: RuntimeBadgeInfo) => {
    if (!item.runtimeBusy && item.runtimeState !== "stale") return null;
    return (
      <span class={cx("oc-project-runtime-pill", workspaceItemClass(item), item.runtimeActive && "is-active")}>
        <span class="oc-runtime-dot" aria-hidden="true" />
        {item.runtimeLabel || (item.runtimeState === "stale" ? "Stale" : "Running")}
      </span>
    );
  };

  return (
    <div class="oc-app-shell">
      <div class={cx("oc-mobile-backdrop", (sidebarOpen() || workspaceOpen()) && "is-open")} onClick={() => { setSidebarOpen(false); setWorkspaceOpen(false); }} />

      <aside class={cx("oc-sidebar-shell", sidebarOpen() && "is-open")} style={{ "--oc-sidebar-width": `${sidebarWidth()}px` }}>
        <div
          class="oc-sidebar-resize-hitbox"
          onPointerDown={startSidebarResize}
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          title="Drag to resize"
          role="separator"
        >
          <div class="oc-sidebar-resize-handle" />
        </div>
        <div class="oc-sidebar-panel">
          <div class="oc-sidebar-header">
            <div class="oc-sidebar-toolbar">
              <IconButton icon="plus" label="Open folder" onClick={() => {
                setDrawer(drawer() === "project" ? null : "project");
                setProjectQuery("");
              }} />
              <IconButton icon="refresh" label="Refresh sessions" onClick={() => void bootstrap()} />
              <IconButton icon="settings" label="Settings" onClick={() => {
                const next = drawer() === "settings" ? null : "settings";
                setDrawer(next);
                if (next === "settings") setSettingsView("general");
              }} />
              <Button variant="ghost" size="normal" onClick={() => void newSession()}>New chat</Button>
            </div>
          </div>
          <OpenCodeSessionNav
            groupedSessions={groupedSessions()}
            currentWorkspace={snapshot()?.cwd}
            loading={sidebarLoading()}
            onNewSessionInWorkspace={(path, isCurrentWorkspace) => {
              if (isCurrentWorkspace) {
                void newSession();
                return;
              }
              void openWorkspace(path);
            }}
            onOpenWorkspace={(path) => void openWorkspace(path)}
            onHideWorkspace={hideWorkspace}
            onArchiveWorkspace={archiveWorkspaceSessions}
            renderSessionRow={renderSessionRow}
          />
        </div>

        <Show when={drawer()}>
          <Show when={drawer() === "project"}>
            <OpenCodeProjectDialog
              query={projectQuery()}
              pending={projectSearchPending()}
              recentWorkspaces={recentWorkspaceList()}
              results={projectResults()}
              onQueryChange={setProjectQuery}
              onSearch={() => void searchDirectories(projectQuery())}
              onClose={closeDrawers}
              onOpenWorkspace={(path) => void openWorkspace(path)}
              renderRuntimeBadge={renderWorkspaceRuntimeBadge}
            />
          </Show>
          <Show when={drawer() === "settings"}>
            <OpenCodeSettingsDialog
              dialogRef={(el) => {
                settingsDialogRef = el;
              }}
              settingsView={settingsView()}
              activePanel={activeSettingsPanel()}
              groupedPanels={groupedSettingsPanels()}
              snapshot={snapshot()}
              soundEnabled={soundEnabled()}
              soundPreset={soundPreset()}
              colorScheme={colorScheme()}
              uiFont={uiFont()}
              codeFont={codeFont()}
              showReasoningSummaries={showReasoningSummaries()}
              shellToolPartsExpanded={shellToolPartsExpanded()}
              editToolPartsExpanded={editToolPartsExpanded()}
              notificationsAgent={notificationsAgent()}
              notificationsErrors={notificationsErrors()}
              errorSoundEnabled={errorSoundEnabled()}
              errorSoundPreset={errorSoundPreset()}
              archivedSessionGroups={settingsArchivedSessionGroups()}
              hiddenWorkspaces={hiddenWorkspaceItems()}
              availableProviders={availableProviders()}
              groupedModels={groupedModels()}
              activeToolSet={activeToolSet()}
              onClose={closeDrawers}
              onSetSettingsView={setSettingsView}
              onMoveSettingsView={moveSettingsView}
              onSetShowReasoningSummaries={setShowReasoningSummaries}
              onSetShellToolPartsExpanded={setShellToolPartsExpanded}
              onSetEditToolPartsExpanded={setEditToolPartsExpanded}
              onSetColorScheme={setColorScheme}
              onSetUIFont={setUIFont}
              onSetCodeFont={setCodeFont}
              onUpdateNotificationPreference={(kind, value) => updateNotificationPreference(kind, value)}
              onSetSoundEnabled={setSoundEnabled}
              onSetSoundPreset={setSoundPreset}
              onSetErrorSoundEnabled={setErrorSoundEnabled}
              onSetErrorSoundPreset={setErrorSoundPreset}
              onPlaySound={playCompletionSound}
              sectionOpen={sectionOpen}
              onToggleSection={toggleSection}
              onUpdateModel={(value) => updateModel(value)}
              onUpdateThinking={(value) => updateThinking(value)}
              onUpdateModes={(key, value) => updateModes(key, value)}
              onCompactNow={compactNow}
              onToggleTool={(name) => toggleTool(name)}
              onRestoreArchivedSession={(session) => void archiveSession(session, false)}
              onRestoreWorkspace={restoreWorkspace}
            />
          </Show>
        </Show>
      </aside>

      <Show when={resourcesOpen()}>
        <OpenCodeResourcesDialog snapshot={snapshot() ?? undefined} onClose={() => setResourcesOpen(false)} />
      </Show>

      <div class="oc-main-shell">
        <OpenCodeTitlebar
          connected={connected()}
          cwd={snapshot()?.cwd}
          resourcesOpen={resourcesOpen()}
          reviewPanelOpen={reviewPanelOpen()}
          fileTreeOpen={fileTreeOpen()}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenSearch={openFilePicker}
          onOpenResources={() => setResourcesOpen((current) => !current)}
          onOpenWorkspace={() => setWorkspaceOpen(true)}
          onToggleReviewPanel={toggleReviewPanel}
          onToggleFileTree={toggleFileTreePanel}
        />

        <div class="oc-main-content" style={{ "--oc-workspace-width": `${desktopWorkspacePanelWidth()}px` }}>
          <section class="oc-conversation-shell">
            <OpenCodeSessionHeader
              titleEditing={titleEditing()}
              titleDraft={titleDraft()}
              sessionName={snapshot()?.sessionName}
              cwd={snapshot()?.cwd}
              modelLabel={formatModel(snapshot()?.model)}
              isBusy={isBusy()}
              liveElapsed={isBusy() && liveElapsed() ? formatDuration(liveElapsed()) : undefined}
              lastDuration={!isBusy() && lastDurationMs() ? formatDuration(lastDurationMs()) : undefined}
              runPhase={runPhase()}
              canArchive={Boolean(currentSession() && !isBusy())}
              canCompact={Boolean(snapshot()?.sessionFile && !isBusy())}
              onStartRename={startTitleRename}
              onArchive={() => currentSession() && void archiveSession(currentSession()!)}
              onCompact={() => void compactNow()}
              onTitleDraftChange={setTitleDraft}
              onRename={() => void renameSession()}
              onCancelRename={() => {
                setTitleDraft(snapshot()?.sessionName || "");
                setTitleEditing(false);
              }}
              titleInputRef={titleInputRef}
            />
            <div class="oc-meta-strip"><span>Messages {snapshot()?.stats?.totalMessages ?? 0}</span><span>Context {snapshot()?.contextUsage?.percent == null ? "-" : `${Math.round(snapshot()?.contextUsage?.percent ?? 0)}%`}</span><span>Tool calls {snapshot()?.stats?.toolCalls ?? 0}</span><span>Cost {formatCurrency(snapshot()?.stats?.cost ?? 0)}</span><Show when={lastDurationMs()}><span>Last reply {formatDuration(lastDurationMs())}</span></Show></div>
            <Show when={extensionStatuses().length > 0}>
              <div class="oc-extension-status-strip">
                <For each={extensionStatuses()}>{(status) => <span class="oc-status-chip oc-status-chip-extension" title={status.key}>{status.text}</span>}</For>
              </div>
            </Show>
            <Show when={passiveView() && backgroundBusy()}>
              <div class="oc-runtime-banner oc-runtime-banner-passive">
                <div class="oc-runtime-banner-main"><span class="oc-live-dot" />Background run continues</div>
                <div class="oc-runtime-banner-detail">{snapshot()?.backgroundSessionName ? `You are viewing a saved session while ${snapshot()?.backgroundSessionName} keeps running.` : "You are viewing a saved session while another session keeps running."}</div>
              </div>
            </Show>
            <Show when={snapshot()?.loadingSession}>
              <div class="oc-runtime-banner">
                <div class="oc-runtime-banner-main"><span class="oc-live-dot" />Loading session</div>
                <div class="oc-runtime-banner-detail">The transcript is loading in the background.</div>
              </div>
            </Show>
            <Show when={latestExtensionNotice()}>
              {(notice) => (
                <div class={cx("oc-extension-notice-banner", `tone-${notice().level}`)}>
                  <div class="oc-extension-notice-main">
                    <span class="oc-extension-notice-copy">{notice().message}</span>
                    <small>{formatWhen(notice().timestamp)}</small>
                  </div>
                  <button
                    type="button"
                    class="oc-extension-notice-close"
                    aria-label="Dismiss extension notice"
                    onClick={() => setDismissedExtensionNoticeIds((current) => [...current, notice().id])}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              )}
            </Show>
            <OpenCodeTranscriptPane
              turns={visibleTurnsList()}
              hiddenTurns={hiddenTurns()}
              totalTurns={totalTurns()}
              loading={transcriptLoading()}
              optimisticPendingPrompt={optimisticPendingPrompt()}
              streamingPreviewMessage={streamingPreviewMessage()}
              isBusy={isBusy()}
              runPhase={runPhase()}
              userScrolled={userScrolled()}
              copiedKey={copiedKey()}
              showReasoningSummaries={showReasoningSummaries()}
              shellToolPartsExpanded={shellToolPartsExpanded()}
              editToolPartsExpanded={editToolPartsExpanded()}
              sectionOpen={sectionOpen}
              onToggleSection={toggleSection}
              onCopy={handleCopy}
              onLoadEarlier={() => setVisibleTurns((current) => Math.min(totalTurns(), current + TURN_STEP))}
              onJumpToBottom={() => {
                setForceBottom(true);
                setUserScrolled(false);
              }}
              onScroll={handleScroll}
              transcriptRef={(el) => {
                transcriptRef = el;
              }}
            />
            <div class="oc-composer-region">
              <Show when={error()}><div class="oc-error-banner">{error()}</div></Show>
              <Show when={queueCount() > 0}><div data-dock-surface="tray" data-dock-attach="top" class="oc-queue-dock"><div class="oc-queue-dock-header"><span>Queued prompts</span><span>{queueCount()}</span></div><div class="oc-queue-dock-list"><For each={snapshot()?.pendingMessages?.steering ?? []}>{(item) => <div class="oc-queue-item">Steer · {truncate(item, 100)}</div>}</For><For each={snapshot()?.pendingMessages?.followUp ?? []}>{(item) => <div class="oc-queue-item">Follow up · {truncate(item, 100)}</div>}</For></div></div></Show>
              <OpenCodePromptInput
                value={draft()}
                contextItems={filePromptContextItems()}
                modelLabel={formatModel(snapshot()?.model)}
                thinkingLabel={snapshot()?.thinkingLevel || "Reasoning off"}
                toolsLabel={`${snapshot()?.activeTools?.length ?? 0} tools active`}
                isBusy={isBusy()}
                historyBrowseIndex={promptHistoryIndex()}
                onValueChange={(value) => {
                  setDraft(value);
                  setPromptHistoryIndex(-1);
                  setPromptHistoryBaseDraft("");
                }}
                onRemoveContext={(key) => setFilePromptContextItems((current) => current.filter((entry) => entry.key !== key))}
                onRecallHistory={recallPromptHistory}
                onSubmit={(behavior) => void submitPrompt(behavior)}
                onAbort={() => void abortRun()}
              />
            </div>
          </section>

          <OpenCodeWorkspacePanel
            workspaceOpen={workspaceOpen()}
            reviewOpen={reviewPanelOpen()}
            fileTreeOpen={fileTreeOpen()}
            workspaceTab={workspaceTab()}
            panelWidth={workspacePanelWidth()}
            fileTreeWidth={fileTreeWidth()}
            branch={workspace()?.branch}
            onResizeWidth={applyWorkspacePanelWidth}
            onResizeFileTreeWidth={applyFileTreeWidth}
            onTabChange={setWorkspaceTab}
            changesProps={{
              changes: workspace().changes,
              selected: selectedChange(),
              onSelect: (file) => {
                setSelectedChange(file);
                void openFile(file, { force: true, preserveDraft: true });
              },
            }}
            filesProps={{
              changes: workspace().changes,
              directories: fileDirectories(),
              expandedDirectories: expandedDirectories(),
              loadingDirectories: loadingDirectories(),
              treeMode: fileTreeMode(),
              changedFiles: workspaceChangedFiles(),
              changeMarks: workspaceChangeMarks(),
              filter: fileFilter(),
              openTabs: openFileTabs(),
              activeTab: activeFileTab(),
              buffers: fileBuffers(),
              savedBuffers: savedFileBuffers(),
              previews: filePreviews(),
              loadingPath: fileLoadingPath(),
              savingPath: fileSavingPath(),
              sessionKey: fileRuntimeSessionKey(),
              comments: fileComments(),
              promptItems: filePromptContextItems(),
              onOpenFilePicker: openFilePicker,
              onTreeModeChange: setFileTreeMode,
              onFilterChange: setFileFilter,
              onToggleDirectory: (path) => void toggleDirectory(path),
              onSelect: (file) => void openFile(file, { force: true, preserveDraft: true }),
              onActivateTab: (file) => setActiveFileTab(file.replaceAll("\\", "/").trim()),
              onCloseTab: closeFileTab,
              onDraftChange: (path, value) => setFileBuffers((current) => ({ ...current, [path]: value })),
              onSetComments: (updater) => setFileComments((current) => updater(current)),
              onSetPromptItems: (updater) => setFilePromptContextItems((current) => updater(current)),
              onSearchFiles: (query) => fetchJson<FileSearchPayload>(`/api/file-search?query=${encodeURIComponent(query)}`).then((payload) => payload.results),
              onLoadFile: openFile,
              onRefreshTree: () => void refreshFileTree(),
              onRefreshFile: (path) => void reloadSelectedFile(path),
              onSave: (path) => void saveFile(path),
            }}
          />
        </div>
      </div>

      <Show when={fileSearchOpen()}>
        <OpenCodeDialogSelectFile
          query={fileSearchQuery()}
          pending={fileSearchPending()}
          results={fileSearchResults()}
          recentFiles={recentFiles()}
          onQueryChange={setFileSearchQuery}
          onSearch={() => void searchWorkspaceFiles()}
          onClose={closeFilePicker}
          onOpenFile={(path) => void openFileFromPicker(path)}
        />
      </Show>
    </div>
  );
}
