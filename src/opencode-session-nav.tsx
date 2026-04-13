import { For, Show, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { Icon, IconButton, basename, cx, type SessionSummary } from "./web-shared";

const WORKSPACE_COLLAPSE_STORAGE_KEY = "pi-web-workspace-collapse";
const WORKSPACE_SHOW_ALL_STORAGE_KEY = "pi-web-workspace-show-all";
const DEFAULT_SESSION_PREVIEW_LIMIT = 10;
const DEFAULT_SESSION_PREVIEW_LIMIT_ACTIVE = 18;
const AUTO_EXPAND_WORKSPACE_SESSION_COUNT = 8;

function readStoredMap(key: string) {
  if (typeof window === "undefined") return {} as Record<string, boolean>;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function OpenCodeSessionNav(props: {
  groupedSessions: Array<[string, SessionSummary[]]>;
  currentWorkspace?: string;
  loading?: boolean;
  onNewSessionInWorkspace: (path: string, isCurrentWorkspace: boolean) => void;
  onOpenWorkspace: (path: string) => void;
  onHideWorkspace: (path: string) => void;
  onArchiveWorkspace: (path: string) => void;
  renderSessionRow: (session: SessionSummary) => JSX.Element;
}) {
  const [query, setQuery] = createSignal("");
  const [collapsedWorkspaces, setCollapsedWorkspaces] = createSignal<Record<string, boolean>>(readStoredMap(WORKSPACE_COLLAPSE_STORAGE_KEY));
  const [showAllWorkspaces, setShowAllWorkspaces] = createSignal<Record<string, boolean>>(readStoredMap(WORKSPACE_SHOW_ALL_STORAGE_KEY));

  const runtimePriority = (item: SessionSummary) => {
    if (!item.runtimeBusy) {
      if (item.runtimeState === "stale") return item.runtimeActive ? 2 : 1;
      return item.runtimeActive ? 1 : 0;
    }
    const value = (item.runtimeLabel || "").toLowerCase();
    if (value.includes("shell")) return 5;
    if (value.includes("running")) return 4;
    if (value.includes("retry")) return 3;
    if (value.includes("compact")) return 2;
    return 2;
  };

  const runtimeInfo = (items: SessionSummary[]) => {
    const ranked = [...items].sort((left, right) => runtimePriority(right) - runtimePriority(left));
    return ranked.find((item) => item.runtimeBusy) ?? ranked.find((item) => item.runtimeState === "stale") ?? ranked.find((item) => item.runtimeActive);
  };

  const runtimeClass = (label?: string) => {
    const value = (label || "").toLowerCase();
    if (value.includes("stale")) return "is-stale";
    if (value.includes("shell")) return "is-shell";
    if (value.includes("retry")) return "is-retrying";
    if (value.includes("compact")) return "is-compacting";
    return value ? "is-running" : "";
  };

  const normalizedQuery = createMemo(() => query().trim().toLowerCase());

  createEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(WORKSPACE_COLLAPSE_STORAGE_KEY, JSON.stringify(collapsedWorkspaces()));
      window.localStorage.setItem(WORKSPACE_SHOW_ALL_STORAGE_KEY, JSON.stringify(showAllWorkspaces()));
    } catch {
      // ignore localStorage errors in the sidebar
    }
  });

  const sessionMatchesQuery = (session: SessionSummary, value: string) => {
    if (!value) return true;
    return [
      session.name,
      session.firstMessage,
      session.lastUserMessage,
      session.path,
      session.cwd,
    ].some((part) => String(part || "").toLowerCase().includes(value));
  };

  const filteredGroups = createMemo(() => {
    const value = normalizedQuery();
    if (!value) return props.groupedSessions;
    return props.groupedSessions
      .map(([workspaceKey, items]) => {
        const workspaceMatch = workspaceKey.toLowerCase().includes(value) || basename(workspaceKey).toLowerCase().includes(value);
        const matchedItems = items.filter((item) => sessionMatchesQuery(item, value));
        if (!workspaceMatch && matchedItems.length === 0) return null;
        return [workspaceKey, matchedItems.length > 0 ? matchedItems : items.slice(0, Math.min(items.length, DEFAULT_SESSION_PREVIEW_LIMIT))] as [string, SessionSummary[]];
      })
      .filter((item): item is [string, SessionSummary[]] => Boolean(item));
  });

  const isWorkspaceCollapsed = (workspaceKey: string, items: SessionSummary[], runtimeBusy: boolean) => {
    if (normalizedQuery()) return false;
    const stored = collapsedWorkspaces();
    if (Object.prototype.hasOwnProperty.call(stored, workspaceKey)) {
      return Boolean(stored[workspaceKey]);
    }
    if (workspaceKey === props.currentWorkspace) return false;
    if (runtimeBusy) return false;
    return items.length > AUTO_EXPAND_WORKSPACE_SESSION_COUNT;
  };

  const toggleWorkspaceCollapsed = (workspaceKey: string, items: SessionSummary[], runtimeBusy: boolean) => {
    const nextCollapsed = !isWorkspaceCollapsed(workspaceKey, items, runtimeBusy);
    setCollapsedWorkspaces((current) => ({ ...current, [workspaceKey]: nextCollapsed }));
  };

  const isWorkspaceShowingAll = (workspaceKey: string) => {
    if (normalizedQuery()) return true;
    return Boolean(showAllWorkspaces()[workspaceKey]);
  };

  const toggleWorkspaceShowAll = (workspaceKey: string) => {
    setShowAllWorkspaces((current) => ({ ...current, [workspaceKey]: !current[workspaceKey] }));
  };

  const renderWorkspaceCard = (workspaceKey: string, items: SessionSummary[]) => {
    const runtime = runtimeInfo(items);
    const isCurrentWorkspace = workspaceKey === props.currentWorkspace;
    const collapsed = createMemo(() => isWorkspaceCollapsed(workspaceKey, items, Boolean(runtime?.runtimeBusy)));
    const visibleItems = createMemo(() => {
      if (collapsed()) return [] as SessionSummary[];
      if (isWorkspaceShowingAll(workspaceKey)) return items;
      const limit = isCurrentWorkspace || runtime?.runtimeBusy ? DEFAULT_SESSION_PREVIEW_LIMIT_ACTIVE : DEFAULT_SESSION_PREVIEW_LIMIT;
      return items.slice(0, limit);
    });
    const hiddenCount = createMemo(() => Math.max(0, items.length - visibleItems().length));
    return (
      <section class={cx("oc-workspace-card", isCurrentWorkspace && "is-current", runtime?.runtimeBusy && "is-running")}>
        <div class="oc-workspace-card-header">
          <button
            type="button"
            class="oc-workspace-card-main"
            title={workspaceKey}
            aria-expanded={!collapsed()}
            onClick={() => toggleWorkspaceCollapsed(workspaceKey, items, Boolean(runtime?.runtimeBusy))}
          >
            <span class="oc-workspace-card-toggle">
              <Icon name={collapsed() ? "chevron-right" : "chevron-down"} />
            </span>
            <span class="oc-workspace-card-icon"><Icon name="folder-open" /></span>
            <span class="oc-workspace-card-copy">
              <span class="oc-workspace-card-name-row">
                <span class="oc-workspace-card-name">{basename(workspaceKey) || workspaceKey}</span>
                <span class="oc-session-group-count">{items.length}</span>
                <Show when={runtime?.runtimeBusy || runtime?.runtimeState === "stale"}>
                  <span class={cx("oc-project-runtime-pill", runtimeClass(runtime?.runtimeLabel), runtime?.runtimeActive && "is-active")}>
                    {runtime?.runtimeLabel || (runtime?.runtimeState === "stale" ? "Stale" : "Running")}
                  </span>
                </Show>
              </span>
              <span class="oc-workspace-card-path">{workspaceKey}</span>
            </span>
          </button>
          <div class="oc-workspace-card-actions">
            <IconButton
              icon="plus"
              label={isCurrentWorkspace ? "Start a new chat in the current workspace" : "Start a new chat in this workspace"}
              class="oc-session-row-action"
              onClick={() => props.onNewSessionInWorkspace(workspaceKey, isCurrentWorkspace)}
            />
            <Show when={isCurrentWorkspace}>
              <IconButton
                icon="archive"
                label="Archive all sessions in this workspace"
                class="oc-session-row-action"
                onClick={() => props.onArchiveWorkspace(workspaceKey)}
              />
            </Show>
            <IconButton
              icon="folder"
              label="Open workspace"
              class="oc-session-row-action"
              onClick={() => props.onOpenWorkspace(workspaceKey)}
            />
            <IconButton
              icon="close"
              label={isCurrentWorkspace ? "Current workspace can't be hidden" : "Hide workspace"}
              class="oc-session-row-action"
              disabled={isCurrentWorkspace}
              onClick={() => props.onHideWorkspace(workspaceKey)}
            />
          </div>
        </div>
        <Show when={!collapsed()}>
          <div class="oc-workspace-card-body">
            <div class="oc-session-list">
              <For each={visibleItems()}>{(item) => props.renderSessionRow(item)}</For>
            </div>
            <Show when={hiddenCount() > 0}>
              <button
                type="button"
                class="oc-workspace-card-more"
                onClick={() => toggleWorkspaceShowAll(workspaceKey)}
              >
                {isWorkspaceShowingAll(workspaceKey) ? "Show less" : `Show ${hiddenCount()} more`}
              </button>
            </Show>
          </div>
        </Show>
      </section>
    );
  };

  return (
    <div class="oc-sidebar-scroll">
      <div class="oc-sidebar-search-shell">
        <input
          class="oc-sidebar-search-input"
          type="search"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          placeholder="Filter workspaces and sessions"
          aria-label="Filter workspaces and sessions"
        />
      </div>

      <Show when={props.loading}>
        <div class="oc-sidebar-loading">
          <For each={[1, 2, 3]}>{() => (
            <section class="oc-workspace-card oc-workspace-card-skeleton" aria-hidden="true">
              <div class="oc-workspace-card-header">
                <div class="oc-workspace-card-main">
                  <span class="oc-workspace-card-toggle"><Icon name="chevron-down" /></span>
                  <span class="oc-workspace-card-icon" />
                  <span class="oc-workspace-card-copy">
                    <span class="oc-workspace-card-name-row">
                      <span class="oc-skeleton-line oc-skeleton-title" />
                      <span class="oc-skeleton-pill" />
                    </span>
                    <span class="oc-skeleton-line oc-skeleton-subtitle" />
                  </span>
                </div>
              </div>
              <div class="oc-workspace-card-body">
                <For each={[1, 2]}>{() => (
                  <div class="oc-session-row oc-session-row-skeleton">
                    <div class="oc-session-row-trigger">
                      <div class="oc-session-row-main oc-session-row-main-compact">
                        <div class="oc-session-row-copy">
                          <div class="oc-session-row-title-row oc-session-row-title-row-compact">
                            <span class="oc-skeleton-line oc-skeleton-title" />
                          </div>
                          <span class="oc-skeleton-line oc-skeleton-subtitle" />
                          <span class="oc-skeleton-line oc-skeleton-meta" />
                        </div>
                      </div>
                    </div>
                  </div>
                )}</For>
              </div>
            </section>
          )}</For>
        </div>
      </Show>

      <Show when={!props.loading}>
        <For each={filteredGroups()}>{([workspaceKey, items]) => (
          renderWorkspaceCard(workspaceKey, items)
        )}</For>

        <Show when={filteredGroups().length === 0}>
          <div class="oc-empty-state oc-sidebar-empty-state">No visible workspaces. Open another folder or restore archived sessions from Settings.</div>
        </Show>
      </Show>

    </div>
  );
}
