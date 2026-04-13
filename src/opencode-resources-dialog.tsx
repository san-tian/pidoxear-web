import { For, Show } from "solid-js";
import { type Snapshot, IconButton, basename } from "./web-shared";

function ResourcesSection(props: {
  title: string;
  count: number;
  items: Array<{ name: string; path: string; description?: string; source?: string; meta?: string }>;
}) {
  return (
    <Show when={props.count > 0}>
      <section class="oc-resources-section">
        <div class="oc-resources-section-header">
          <strong>{props.title}</strong>
          <span>{props.count}</span>
        </div>
        <div class="oc-settings-list">
          <For each={props.items}>{(item) => (
            <div class="oc-settings-row">
              <div class="oc-settings-row-copy">
                <strong>{item.name || basename(item.path) || item.path}</strong>
                <span>{[item.description, item.meta, item.path].filter(Boolean).join(" · ")}</span>
              </div>
              <Show when={item.source}>
                <div class="oc-settings-row-controls">
                  <span class="oc-settings-status">{item.source}</span>
                </div>
              </Show>
            </div>
          )}</For>
        </div>
      </section>
    </Show>
  );
}

export function OpenCodeResourcesDialog(props: {
  snapshot?: Snapshot;
  onClose: () => void;
}) {
  const resources = () => props.snapshot?.resources;
  const total = () =>
    (resources()?.extensions?.length ?? 0) +
    (resources()?.skills?.length ?? 0) +
    (resources()?.promptTemplates?.length ?? 0) +
    (resources()?.agentsFiles?.length ?? 0);

  return (
    <>
      <div class="oc-resources-dialog-backdrop" onClick={props.onClose} />
      <div class="oc-resources-dialog-shell">
        <div class="oc-resources-dialog" role="dialog" aria-modal="true" aria-labelledby="oc-resources-dialog-title">
          <div class="oc-resources-dialog-header">
            <div>
              <div id="oc-resources-dialog-title" class="oc-resources-dialog-title">Loaded context</div>
              <div class="oc-resources-dialog-copy">Current session runtime context.</div>
            </div>
            <IconButton icon="close" label="Close loaded context" onClick={props.onClose} />
          </div>
          <div class="oc-resources-dialog-body">
            <Show
              when={total() > 0}
              fallback={<div class="oc-empty-state">No runtime context reported yet. Restart the web server once if this stays empty.</div>}
            >
              <ResourcesSection title="Extensions" count={resources()?.extensions?.length ?? 0} items={resources()?.extensions ?? []} />
              <ResourcesSection title="Skills" count={resources()?.skills?.length ?? 0} items={resources()?.skills ?? []} />
              <ResourcesSection title="Prompt templates" count={resources()?.promptTemplates?.length ?? 0} items={resources()?.promptTemplates ?? []} />
              <ResourcesSection title="AGENTS / CLAUDE" count={resources()?.agentsFiles?.length ?? 0} items={resources()?.agentsFiles ?? []} />
            </Show>
          </div>
        </div>
      </div>
    </>
  );
}
