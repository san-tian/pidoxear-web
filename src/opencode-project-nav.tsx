import { For, Show, createMemo } from "solid-js";
import { basename, cx, type DirectorySearchResult } from "./web-shared";

type ProjectNavItem = DirectorySearchResult & {
  kind: "current" | "running" | "recent";
};

function projectInitial(path: string) {
  const name = basename(path) || path;
  return name.slice(0, 1).toUpperCase();
}

function projectTone(path: string) {
  let hash = 0;
  for (let index = 0; index < path.length; index += 1) {
    hash = (hash * 31 + path.charCodeAt(index)) % 360;
  }
  const hue = hash % 360;
  return {
    background: `hsla(${hue}, 70%, 56%, 0.18)`,
    color: `hsl(${hue}, 58%, 52%)`,
    border: `hsla(${hue}, 60%, 48%, 0.24)`,
  };
}

export function OpenCodeProjectNav(props: {
  items: ProjectNavItem[];
  onBrowse: () => void;
  onOpen: (path: string) => void;
}) {
  const active = createMemo(() => props.items.find((item) => item.kind === "current") ?? props.items[0]);

  return (
    <section class="oc-project-nav" aria-label="Project navigation">
      <div class="oc-project-nav-header">
        <div class="oc-project-nav-copy">
          <div class="oc-project-nav-title">Projects</div>
          <div class="oc-project-nav-subtitle">Pinned to this machine</div>
        </div>
        <button type="button" class="oc-project-nav-browse" onClick={props.onBrowse}>Browse</button>
      </div>
      <div class="oc-project-nav-grid">
        <For each={props.items}>{(item) => {
          const tone = projectTone(item.path);
          return (
            <button
              type="button"
              class={cx("oc-project-nav-tile", item.kind === "current" && "is-active", item.kind === "running" && "is-running")}
              onClick={() => props.onOpen(item.path)}
              aria-label={`${basename(item.path) || item.path} ${item.kind}`}
            >
              <span class="oc-project-nav-avatar" style={{ background: tone.background, color: tone.color, border: `1px solid ${tone.border}` }}>
                {projectInitial(item.path)}
              </span>
              <Show when={item.runtimeBusy}>
                <span class="oc-project-nav-dot" aria-hidden="true" />
              </Show>
            </button>
          );
        }}</For>
      </div>
      <Show when={active()}>
        {(item) => (
          <div class="oc-project-nav-active">
            <div class="oc-project-nav-active-name">{basename(item().path) || item().path}</div>
            <div class="oc-project-nav-active-path">{item().path}</div>
          </div>
        )}
      </Show>
    </section>
  );
}
