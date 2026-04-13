import type {
  WorkspaceChange,
  WorkspaceFile,
  WorkspaceLineComment,
  WorkspacePromptContextItem,
  WorkspaceTreeEntry,
} from "./web-shared";

export type WorkspaceChangeMark = "added" | "modified" | "deleted";
export type FileTreeMode = "changes" | "all";

export type OpenCodeWorkspaceFilesProps = {
  changes: WorkspaceChange[];
  directories: Record<string, WorkspaceTreeEntry[]>;
  expandedDirectories: Record<string, boolean>;
  loadingDirectories: Record<string, boolean>;
  treeMode: FileTreeMode;
  changedFiles: string[];
  changeMarks: Record<string, WorkspaceChangeMark>;
  filter: string;
  openTabs: string[];
  activeTab: string;
  buffers: Record<string, string>;
  savedBuffers: Record<string, string>;
  previews: Record<string, WorkspaceFile>;
  loadingPath: string;
  savingPath: string;
  sessionKey: string;
  comments: Record<string, WorkspaceLineComment[]>;
  promptItems: WorkspacePromptContextItem[];
  onOpenFilePicker: () => void;
  onTreeModeChange: (mode: FileTreeMode) => void;
  onFilterChange: (value: string) => void;
  onToggleDirectory: (path: string) => void;
  onSelect: (file: string) => void;
  onActivateTab: (file: string) => void;
  onCloseTab: (file: string) => void;
  onDraftChange: (path: string, value: string) => void;
  onSetComments: (updater: (current: Record<string, WorkspaceLineComment[]>) => Record<string, WorkspaceLineComment[]>) => void;
  onSetPromptItems: (updater: (current: WorkspacePromptContextItem[]) => WorkspacePromptContextItem[]) => void;
  onSearchFiles: (query: string) => Promise<string[]>;
  onLoadFile: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => Promise<void> | void;
  onRefreshTree: () => void;
  onRefreshFile: (path: string) => void;
  onSave: (path: string) => void;
};
