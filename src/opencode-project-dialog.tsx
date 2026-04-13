import { For, Show, type JSX } from "solid-js";
import { Button, Icon, basename, type DirectorySearchResult } from "./web-shared";

export function OpenCodeProjectDialog(props: {
  query: string;
  pending: boolean;
  recentWorkspaces: DirectorySearchResult[];
  results: DirectorySearchResult[];
  onQueryChange: (value: string) => void;
  onSearch: () => void;
  onClose: () => void;
  onOpenWorkspace: (path: string) => void;
  renderRuntimeBadge: (item: DirectorySearchResult) => JSX.Element;
}) {
  const renderResult = (item: DirectorySearchResult, className?: string) => (
    <button type="button" class={`oc-project-result${className ? ` ${className}` : ""}`} onClick={() => props.onOpenWorkspace(item.path)}>
      <span class="oc-project-result-icon"><Icon name="folder" /></span>
      <span class="oc-project-result-body">
        <span class="oc-project-result-name-row">
          <span class="oc-project-result-name">{basename(item.path) || item.path}</span>
          {props.renderRuntimeBadge(item)}
        </span>
        <span class="oc-project-result-path">{item.path}</span>
      </span>
    </button>
  );

  return (
    <>
      <div class="oc-project-dialog-backdrop" onClick={props.onClose} />
      <div class="oc-project-dialog-shell">
        <div class="oc-project-dialog">
          <div class="oc-project-dialog-header">
            <div>
              <div class="oc-project-dialog-title">Open folder</div>
              <div class="oc-project-dialog-copy">Search a workspace or paste a full path to start a new session there.</div>
            </div>
            <Button variant="ghost" size="normal" onClick={props.onClose}>Close</Button>
          </div>
          <div class="oc-project-search-shell">
            <input
              class="oc-project-search-input"
              value={props.query}
              placeholder="Search folders or paste a path"
              onInput={(event) => props.onQueryChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  props.onOpenWorkspace(props.query);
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
            <div class="oc-project-section">
              <div class="oc-project-section-title">Recent</div>
              <div class="oc-project-results compact oc-project-results-recent">
                <For each={props.recentWorkspaces}>{(item) => renderResult(item)}</For>
              </div>
            </div>
            <div class="oc-project-section">
              <div class="oc-project-section-title">Search Results</div>
              <Show when={!props.pending} fallback={<div class="oc-empty-state">Searching folders...</div>}>
                <Show when={props.results.length > 0} fallback={<div class="oc-empty-state">No folders matched. Press Enter to open the typed path directly.</div>}>
                  <div class="oc-project-results">
                    <For each={props.results}>{(item) => renderResult(item)}</For>
                  </div>
                </Show>
              </Show>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
