import { For, Match, Show, Switch, createMemo } from "solid-js";
import { Button, Icon, basename, cx } from "./web-shared";

type EntryType = "file";

type Entry = {
  id: string;
  type: EntryType;
  title: string;
  category: string;
  path?: string;
};

const uniqueEntries = (items: Entry[]) => {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
};

const createFileEntry = (path: string, category: string): Entry => ({
  id: `file:${path}`,
  type: "file",
  title: path,
  category,
  path,
});

function getDirectory(path: string) {
  const normalized = path.replaceAll("\\", "/");
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "" : normalized.slice(0, index + 1);
}

function getFilename(path: string) {
  return basename(path);
}

export function OpenCodeDialogSelectFile(props: {
  query: string;
  pending: boolean;
  results: string[];
  recentFiles: string[];
  onQueryChange: (value: string) => void;
  onSearch: () => void;
  onClose: () => void;
  onOpenFile: (path: string) => void;
}) {
  const recentEntries = createMemo(() => {
    const category = "Recent";
    return uniqueEntries(props.recentFiles.map((path) => createFileEntry(path, category))).slice(0, 12);
  });

  const resultEntries = createMemo(() => {
    const category = "Search Results";
    return uniqueEntries(props.results.map((path) => createFileEntry(path, category)));
  });

  return (
    <>
      <div class="oc-project-dialog-backdrop" onClick={props.onClose} />
      <div class="oc-project-dialog-shell">
        <div class="oc-project-dialog oc-file-search-dialog">
          <div class="oc-project-dialog-header">
            <div>
              <div class="oc-project-dialog-title">Open file</div>
              <div class="oc-project-dialog-copy">Search the current workspace and open a file into the editor tabs.</div>
            </div>
            <Button variant="ghost" size="normal" onClick={props.onClose}>Close</Button>
          </div>
          <div class="oc-project-search-shell">
            <input
              class="oc-project-search-input"
              value={props.query}
              autofocus
              placeholder="Search files"
              onInput={(event) => props.onQueryChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const first = resultEntries()[0]?.path || recentEntries()[0]?.path;
                  if (first) props.onOpenFile(first);
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  props.onClose();
                }
              }}
            />
            <Button variant="secondary" size="normal" onClick={props.onSearch}>Search</Button>
          </div>
          <div class="oc-project-dialog-body">
            <Show when={!props.query.trim()}>
              <div class="oc-project-section">
                <div class="oc-project-section-title">Recent</div>
                <Show when={recentEntries().length > 0} fallback={<div class="oc-empty-state">Open a file or type a query to search this workspace.</div>}>
                  <div class="oc-project-results compact">
                    <For each={recentEntries()}>{(item) => (
                      <button type="button" class="oc-project-result" onClick={() => item.path && props.onOpenFile(item.path)}>
                        <span class="oc-project-result-icon"><Icon name="file" /></span>
                        <span class="oc-project-result-body">
                          <span class="oc-project-result-name">{getFilename(item.title)}</span>
                          <span class="oc-project-result-path">{item.title}</span>
                        </span>
                      </button>
                    )}</For>
                  </div>
                </Show>
              </div>
            </Show>
            <Show when={props.query.trim()}>
              <div class="oc-project-section">
                <div class="oc-project-section-title">Search results</div>
                <Show when={!props.pending} fallback={<div class="oc-empty-state">Searching files...</div>}>
                  <Show when={resultEntries().length > 0} fallback={<div class="oc-empty-state">No files matched this search.</div>}>
                    <div class="oc-project-results">
                      <For each={resultEntries()}>{(item) => (
                        <Switch>
                          <Match when={item.type === "file"}>
                            <button type="button" class="oc-project-result" onClick={() => item.path && props.onOpenFile(item.path)}>
                              <span class="oc-project-result-icon"><Icon name="file" /></span>
                              <span class="oc-project-result-body">
                                <span class="oc-project-result-name">{getFilename(item.title)}</span>
                                <span class="oc-project-result-path">
                                  <span class={cx("oc-project-result-dir", !getDirectory(item.title) && "is-empty")}>{getDirectory(item.title)}</span>
                                  <span>{getFilename(item.title)}</span>
                                </span>
                              </span>
                            </button>
                          </Match>
                        </Switch>
                      )}</For>
                    </div>
                  </Show>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </div>
    </>
  );
}
