import { basename, cx, IconButton } from "./web-shared";

export function OpenCodeTitlebar(props: {
  connected: boolean;
  cwd?: string;
  resourcesOpen: boolean;
  reviewPanelOpen: boolean;
  fileTreeOpen: boolean;
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
  onOpenResources: () => void;
  onOpenWorkspace: () => void;
  onToggleReviewPanel: () => void;
  onToggleFileTree: () => void;
}) {
  return (
    <header class="oc-app-titlebar">
      <div class="oc-app-titlebar-left">
        <IconButton icon="menu" label="Open sidebar" class="oc-mobile-only" onClick={props.onOpenSidebar} />
      </div>
      <div class="oc-app-titlebar-center">
        <button type="button" class="oc-app-search" onClick={props.onOpenSearch}>
          <span class="oc-app-search-copy">Search files in {basename(props.cwd || "") || "workspace"}</span>
          <span class="oc-app-search-key">Cmd/Ctrl+P</span>
        </button>
      </div>
      <div class="oc-app-titlebar-right">
        <div class="oc-panel-toggle-group" aria-label="Workspace panel visibility">
          <IconButton
            icon="list"
            label={props.resourcesOpen ? "Hide loaded context" : "Show loaded context"}
            class={cx("oc-panel-toggle-button", props.resourcesOpen && "is-active")}
            onClick={props.onOpenResources}
          />
          <IconButton
            icon={props.reviewPanelOpen ? "review-active" : "review"}
            label={props.reviewPanelOpen ? "Hide review and file tabs" : "Show review and file tabs"}
            class={cx("oc-panel-toggle-button", props.reviewPanelOpen && "is-active")}
            ariaControls="review-panel"
            ariaExpanded={props.reviewPanelOpen}
            onClick={props.onToggleReviewPanel}
          />
          <IconButton
            icon={props.fileTreeOpen ? "file-tree-active" : "file-tree"}
            label={props.fileTreeOpen ? "Hide file tree" : "Show file tree"}
            class={cx("oc-panel-toggle-button", props.fileTreeOpen && "is-active")}
            ariaControls="file-tree-panel"
            ariaExpanded={props.fileTreeOpen}
            onClick={props.onToggleFileTree}
          />
        </div>
        <span class={cx("oc-status-chip", props.connected ? "is-connected" : "is-disconnected")}>{props.connected ? "Connected" : "Reconnecting"}</span>
        <IconButton icon="panel" label="Open workspace" class="oc-mobile-only" onClick={props.onOpenWorkspace} />
      </div>
    </header>
  );
}
