import { createMemo, type Accessor } from "solid-js";
import { createSimpleContext } from "./opencode-context-helper";
import type { WorkspaceFile, WorkspaceSelectedLineRange } from "./web-shared";

type FileContentState = {
  type: "text" | "binary";
  content: string;
  mimeType?: string;
  contentUrl?: string;
};

type FileState = {
  path: string;
  name: string;
  loaded: boolean;
  loading: boolean;
  error?: string;
  content?: FileContentState;
};

function normalizePath(path: string) {
  return path.replaceAll("\\", "/").trim();
}

export function selectionFromLines(selection: WorkspaceSelectedLineRange) {
  const startLine = Math.min(selection.start, selection.end);
  const endLine = Math.max(selection.start, selection.end);
  return { startLine, endLine };
}

export const { use: useFile, provider: OpenCodeFileProvider } = createSimpleContext({
  name: "File",
  gate: false,
  init: (props: {
    previews: Accessor<Record<string, WorkspaceFile>>;
    buffers: Accessor<Record<string, string>>;
    loadingPath: Accessor<string>;
    selectedLines: Accessor<Record<string, WorkspaceSelectedLineRange | null>>;
    setSelectedLinesState: (
      updater: (current: Record<string, WorkspaceSelectedLineRange | null>) => Record<string, WorkspaceSelectedLineRange | null>,
    ) => void;
    onLoad: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => Promise<void> | void;
    onSearchFiles: (query: string) => Promise<string[]>;
  }) => {
    const getState = (input: string): FileState | undefined => {
      const path = normalizePath(input);
      if (!path) return undefined;
      const preview = props.previews()[path];
      const buffer = props.buffers()[path] ?? preview?.content ?? "";
      if (!preview) {
        return {
          path,
          name: path.split("/").at(-1) ?? path,
          loaded: false,
          loading: props.loadingPath() === path,
        };
      }
      return {
        path,
        name: path.split("/").at(-1) ?? path,
        loaded: Boolean(preview.exists),
        loading: props.loadingPath() === path,
        error: preview.exists ? undefined : "This file is unavailable or no longer exists.",
        content: preview.binary
          ? {
              type: "binary",
              content: "",
              mimeType: preview.mimeType,
              contentUrl: preview.contentUrl,
            }
          : {
              type: "text",
              content: buffer,
              mimeType: preview.mimeType,
              contentUrl: preview.contentUrl,
            },
      };
    };

    return {
      ready: () => true,
      normalize: normalizePath,
      tab: (path: string) => normalizePath(path),
      pathFromTab: (tab: string) => normalizePath(tab),
      get: (path: string) => getState(path),
      load: (path: string, options?: { force?: boolean; preserveDraft?: boolean }) => props.onLoad(normalizePath(path), options),
      selectedLines: (path: string) => props.selectedLines()[normalizePath(path)] ?? null,
      setSelectedLines: (path: string, range: WorkspaceSelectedLineRange | null) => {
        const normalized = normalizePath(path);
        props.setSelectedLinesState((current) => ({ ...current, [normalized]: range ? { ...range } : null }));
      },
      searchFiles: (query: string) => props.onSearchFiles(query),
      searchFilesAndDirectories: (query: string) => props.onSearchFiles(query),
    };
  },
});

export type { FileState };
