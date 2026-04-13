import { For, Match, Show, Switch, createEffect, createMemo } from "solid-js";
import { Icon, type WorkspaceTreeEntry } from "./web-shared";

type Kind = "add" | "del" | "mix";

type Filter = {
  files: Set<string>;
  dirs: Set<string>;
};

const MAX_DEPTH = 128;

export function dirsToExpand(input: {
  level: number;
  filter?: { dirs: Set<string> };
  expanded: (dir: string) => boolean;
}) {
  if (input.level !== 0) return [];
  if (!input.filter) return [];
  return [...input.filter.dirs].filter((dir) => !input.expanded(dir));
}

const kindLabel = (kind: Kind) => {
  if (kind === "add") return "A";
  if (kind === "del") return "D";
  return "M";
};

const kindTextColor = (kind: Kind) => {
  if (kind === "add") return "color: var(--icon-diff-add-base)";
  if (kind === "del") return "color: var(--icon-diff-delete-base)";
  return "color: var(--icon-diff-modified-base)";
};

const kindDotColor = (kind: Kind) => {
  if (kind === "add") return "background-color: var(--icon-diff-add-base)";
  if (kind === "del") return "background-color: var(--icon-diff-delete-base)";
  return "background-color: var(--icon-diff-modified-base)";
};

const visibleKind = (node: WorkspaceTreeEntry, kinds?: ReadonlyMap<string, Kind>, marks?: Set<string>) => {
  const kind = kinds?.get(node.path);
  if (!kind) return;
  if (!marks?.has(node.path)) return;
  return kind;
};

function FileTreeNode(props: {
  node: WorkspaceTreeEntry;
  level: number;
  active?: string;
  expanded?: boolean;
  kinds?: ReadonlyMap<string, Kind>;
  marks?: Set<string>;
  onToggleDirectory?: (path: string) => void;
  onFileClick?: (entry: WorkspaceTreeEntry) => void;
}) {
  const kind = () => visibleKind(props.node, props.kinds, props.marks);
  const isSelected = () => props.node.path === props.active;
  const paddingLeft = () => `${Math.max(0, 8 + props.level * 12 - (props.node.kind === "file" ? 24 : 4))}px`;

  return (
    <button
      type="button"
      class="group/filetree w-full min-w-0 h-6 flex items-center justify-start gap-x-1.5 rounded-md px-1.5 py-0 text-left hover:bg-surface-raised-base-hover active:bg-surface-base-active transition-colors cursor-pointer"
      classList={{ "bg-surface-base-active": isSelected() }}
      style={{ "padding-left": paddingLeft() }}
      onClick={() => props.node.kind === "directory" ? props.onToggleDirectory?.(props.node.path) : props.onFileClick?.(props.node)}
    >
      <Show when={props.node.kind === "directory"} fallback={<div class="w-4 shrink-0" />}>
        <div class="size-4 flex items-center justify-center text-icon-weak">
          <Icon name={props.expanded ? "chevron-down" : "chevron-right"} class="size-4" />
        </div>
      </Show>
      <Icon name={props.node.kind === "directory" ? "folder" : "file"} class="size-4 shrink-0" />
      <span
        class="flex-1 min-w-0 text-12-medium whitespace-nowrap truncate"
        classList={{
          "text-text-weak": !isSelected() && !kind(),
          "text-text-strong": isSelected(),
        }}
        style={kind() ? kindTextColor(kind()!) : undefined}
      >
        {props.node.name}
      </span>
      {(() => {
        const value = kind();
        if (!value) return null;
        if (props.node.kind === "file") {
          return <span class="shrink-0 w-4 text-center text-12-medium" style={kindTextColor(value)}>{kindLabel(value)}</span>;
        }
        return <div class="shrink-0 size-1.5 mr-1.5 rounded-full" style={kindDotColor(value)} />;
      })()}
    </button>
  );
}

export function OpenCodeFileTree(props: {
  path: string;
  directories: Record<string, WorkspaceTreeEntry[]>;
  expandedDirectories: Record<string, boolean>;
  loadingDirectories: Record<string, boolean>;
  active?: string;
  level?: number;
  searchQuery?: string;
  allowed?: readonly string[];
  modified?: readonly string[];
  changeMarks?: Record<string, "added" | "modified" | "deleted">;
  onToggleDirectory?: (path: string) => void;
  onFileClick?: (entry: WorkspaceTreeEntry) => void;
  _filter?: Filter;
  _marks?: Set<string>;
  _kinds?: ReadonlyMap<string, Kind>;
  _chain?: readonly string[];
}) {
  const level = props.level ?? 0;
  const chain = props._chain ? [...props._chain, props.path] : [props.path];

  const filter = createMemo(() => {
    if (props._filter) return props._filter;
    const allowed = props.allowed;
    if (!allowed) return;

    const files = new Set(allowed);
    const dirs = new Set<string>();

    for (const item of allowed) {
      const parts = item.split("/");
      const parents = parts.slice(0, -1);
      for (const [index] of parents.entries()) {
        const dir = parents.slice(0, index + 1).join("/");
        if (dir) dirs.add(dir);
      }
    }

    return { files, dirs } satisfies Filter;
  });

  const marks = createMemo(() => {
    if (props._marks) return props._marks;
    const out = new Set<string>();
    for (const item of props.modified ?? []) out.add(item);
    for (const item of Object.keys(props.changeMarks ?? {})) out.add(item);
    if (out.size === 0) return;
    return out;
  });

  const kinds = createMemo(() => {
    if (props._kinds) return props._kinds;
    return new Map<string, Kind>(
      Object.entries(props.changeMarks ?? {}).map(([path, kind]) => [path, kind === "added" ? "add" : kind === "deleted" ? "del" : "mix"]),
    );
  });

  const nodes = createMemo(() => {
    const children = props.directories[props.path] ?? [];
    const current = filter();
    const query = props.searchQuery?.trim().toLowerCase();
    const matchesQuery = (node: WorkspaceTreeEntry) => !query || node.name.toLowerCase().includes(query) || node.path.toLowerCase().includes(query);

    if (!current) return children.filter(matchesQuery);

    const parent = (path: string) => {
      const index = path.lastIndexOf("/");
      if (index === -1) return "";
      return path.slice(0, index);
    };

    const leaf = (path: string) => {
      const index = path.lastIndexOf("/");
      return index === -1 ? path : path.slice(index + 1);
    };

    const out = children.filter((node) => {
      if (node.kind === "file") return current.files.has(node.path);
      return current.dirs.has(node.path);
    });

    const seen = new Set(out.map((node) => node.path));

    for (const dir of current.dirs) {
      if (parent(dir) !== props.path || seen.has(dir)) continue;
      out.push({ name: leaf(dir), path: dir, kind: "directory" });
      seen.add(dir);
    }

    for (const file of current.files) {
      if (parent(file) !== props.path || seen.has(file)) continue;
      out.push({ name: leaf(file), path: file, kind: "file" });
      seen.add(file);
    }

    out.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === "directory" ? -1 : 1;
      return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
    });

    return out.filter(matchesQuery);
  });

  const autoExpand = createMemo(() => dirsToExpand({
    level,
    filter: filter(),
    expanded: (dir) => Boolean(props.expandedDirectories[dir]),
  }));

  createEffect(() => {
    for (const dir of autoExpand()) props.onToggleDirectory?.(dir);
  });

  return (
    <div data-component="filetree" class="flex flex-col gap-0.5">
      <For each={nodes()}>
        {(node) => {
          const expanded = () => Boolean(props.expandedDirectories[node.path]);
          return (
            <Switch>
              <Match when={node.kind === "directory"}>
                <div class="w-full">
                  <FileTreeNode
                    node={node}
                    level={level}
                    active={props.active}
                    expanded={expanded()}
                    kinds={kinds()}
                    marks={marks()}
                    onToggleDirectory={props.onToggleDirectory}
                    onFileClick={props.onFileClick}
                  />
                  <Show when={expanded()}>
                    <div class="relative pt-0.5">
                      <div class="absolute top-0 bottom-0 w-px pointer-events-none bg-border-weak-base opacity-50" style={{ left: `${Math.max(0, 8 + level * 12 - 4) + 8}px` }} />
                      <Show when={!props.loadingDirectories[node.path]} fallback={<div class="px-2 py-1 text-12-regular text-text-weak" style={{ "padding-left": `${16 + level * 12}px` }}>Loading...</div>}>
                        <Show when={level < MAX_DEPTH && !chain.includes(node.path)} fallback={<div class="px-2 py-1 text-12-regular text-text-weak">...</div>}>
                          <OpenCodeFileTree
                            path={node.path}
                            directories={props.directories}
                            expandedDirectories={props.expandedDirectories}
                            loadingDirectories={props.loadingDirectories}
                            active={props.active}
                            level={level + 1}
                            searchQuery={props.searchQuery}
                            allowed={props.allowed}
                            modified={props.modified}
                            changeMarks={props.changeMarks}
                            onToggleDirectory={props.onToggleDirectory}
                            onFileClick={props.onFileClick}
                            _filter={filter()}
                            _marks={marks()}
                            _kinds={kinds()}
                            _chain={chain}
                          />
                        </Show>
                      </Show>
                    </div>
                  </Show>
                </div>
              </Match>
              <Match when={node.kind === "file"}>
                <FileTreeNode
                  node={node}
                  level={level}
                  active={props.active}
                  kinds={kinds()}
                  marks={marks()}
                  onToggleDirectory={props.onToggleDirectory}
                  onFileClick={props.onFileClick}
                />
              </Match>
            </Switch>
          );
        }}
      </For>
    </div>
  );
}
