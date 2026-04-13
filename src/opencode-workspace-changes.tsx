import { For, Show, createEffect, createSignal } from "solid-js";
import { Icon, basename, cx, dirname, type WorkspaceChange } from "./web-shared";

export type OpenCodeWorkspaceChangesProps = {
  changes: WorkspaceChange[];
  selected: string;
  onSelect: (file: string) => void;
};

type ParsedDiffLine = {
  kind: "meta" | "hunk" | "context" | "add" | "remove";
  text: string;
  beforeLine?: number;
  afterLine?: number;
};

function parseUnifiedDiff(diff: string): ParsedDiffLine[] {
  const lines = diff.split("\n");
  const parsed: ParsedDiffLine[] = [];
  let beforeLine = 0;
  let afterLine = 0;

  for (const line of lines) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      beforeLine = Number(hunk[1]);
      afterLine = Number(hunk[2]);
      parsed.push({ kind: "hunk", text: line });
      continue;
    }

    if (line.startsWith("diff --git") || line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ ")) {
      parsed.push({ kind: "meta", text: line });
      continue;
    }

    if (line.startsWith("+")) {
      parsed.push({ kind: "add", text: line, afterLine });
      afterLine += 1;
      continue;
    }

    if (line.startsWith("-")) {
      parsed.push({ kind: "remove", text: line, beforeLine });
      beforeLine += 1;
      continue;
    }

    parsed.push({ kind: "context", text: line, beforeLine, afterLine });
    beforeLine += 1;
    afterLine += 1;
  }

  return parsed;
}

export function OpenCodeWorkspaceChanges(props: OpenCodeWorkspaceChangesProps) {
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({});

  createEffect(() => {
    const selected = props.selected;
    if (!selected) return;
    setExpanded((current) => (current[selected] ? current : { ...current, [selected]: true }));
  });

  const expandedCount = () => Object.values(expanded()).filter(Boolean).length;
  const toggleExpanded = (file: string) => {
    setExpanded((current) => ({
      ...current,
      [file]: !current[file],
    }));
  };

  const setAllExpanded = (next: boolean) => {
    if (!next) {
      setExpanded({});
      return;
    }
    setExpanded(Object.fromEntries(props.changes.map((change) => [change.file, true])));
  };

  return (
    <div data-component="session-review" class="oc-session-review-lite">
      <div data-slot="session-review-header" class="oc-session-review-lite-header">
        <div data-slot="session-review-title" class="oc-session-review-lite-title">Review</div>
        <Show when={props.changes.length > 0}>
          <button
            type="button"
            data-slot="session-review-toggle-all"
            class="oc-session-review-lite-toggle"
            onClick={() => setAllExpanded(expandedCount() !== props.changes.length)}
          >
            {expandedCount() > 0 ? "Collapse all" : "Expand all"}
          </button>
        </Show>
      </div>

      <div data-slot="session-review-scroll" class="oc-session-review-lite-scroll">
        <div data-slot="session-review-container" class="oc-session-review-lite-container">
          <Show when={props.changes.length > 0} fallback={<div class="oc-empty-state">No git changes in the current workspace.</div>}>
        <For each={props.changes}>{(change) => (
          <div
            data-slot="session-review-accordion-item"
            data-selected={props.selected === change.file ? "" : undefined}
            data-expanded={expanded()[change.file] ? "" : undefined}
            class={cx("oc-session-review-item", props.selected === change.file && "is-selected", expanded()[change.file] && "is-expanded")}
          >
            <button type="button" data-slot="accordion-trigger" class="oc-session-review-trigger" onClick={() => toggleExpanded(change.file)}>
              <div data-slot="session-review-trigger-content" class="oc-session-review-trigger-content">
                <div data-slot="session-review-file-info" class="oc-session-review-file-info">
                  <Icon name="file" class="oc-session-review-file-icon" />
                  <div data-slot="session-review-file-name-container" class="oc-session-review-file-name-container">
                    <Show when={dirname(change.file)}>
                      <span data-slot="session-review-directory" class="oc-session-review-directory">{dirname(change.file)}</span>
                    </Show>
                    <span data-slot="session-review-filename" class="oc-session-review-filename">{basename(change.file)}</span>
                  </div>
                </div>

                <div data-slot="session-review-trigger-actions" class="oc-session-review-trigger-actions">
                  <div data-slot="session-review-change-group" class="oc-session-review-change-group">
                    <span data-slot="session-review-change" class="oc-session-review-change" data-type={change.status.includes("A") || change.status.includes("??") ? "added" : change.status.includes("D") ? "removed" : "modified"}>
                      {change.status.includes("A") || change.status.includes("??") ? "Added" : change.status.includes("D") ? "Removed" : "Modified"}
                    </span>
                    <div class="oc-change-meta">
                      <span class="oc-diff-add">+{change.additions}</span>
                      <span class="oc-diff-del">-{change.deletions}</span>
                    </div>
                  </div>
                  <span data-slot="session-review-diff-chevron" class="oc-session-review-diff-chevron">
                    <Icon name="chevron-down" />
                  </span>
                </div>
              </div>
            </button>
            <button
              type="button"
              data-slot="session-review-view-button"
              class="oc-session-review-view-button"
              aria-label={`Open ${change.file}`}
              onClick={() => props.onSelect(change.file)}
            >
              <Icon name="open-file" />
            </button>
            <Show when={expanded()[change.file]}>
              <div data-slot="session-review-accordion-content">
                <div data-slot="session-review-diff-wrapper" class="oc-change-preview">
                  <Show when={change.diff} fallback={<pre>No diff preview available.</pre>}>
                    <div class="oc-review-diff-shell">
                      <For each={parseUnifiedDiff(change.diff)}>{(line) => (
                        <div class={cx("oc-review-diff-line", `is-${line.kind}`)}>
                          <span class="oc-review-diff-gutter">{line.beforeLine ?? ""}</span>
                          <span class="oc-review-diff-gutter">{line.afterLine ?? ""}</span>
                          <code class="oc-review-diff-code">{line.text || " "}</code>
                        </div>
                      )}</For>
                      <Show when={change.truncated}>
                        <div class="oc-review-diff-truncated">Diff preview truncated.</div>
                      </Show>
                    </div>
                  </Show>
                </div>
              </div>
            </Show>
          </div>
        )}</For>
          </Show>
        </div>
      </div>
    </div>
  );
}
