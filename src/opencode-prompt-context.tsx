import { createSimpleContext } from "./opencode-context-helper";
import type { WorkspacePromptContextItem } from "./web-shared";

export const { use: usePrompt, provider: OpenCodePromptProvider } = createSimpleContext({
  name: "Prompt",
  gate: false,
  init: (props: {
    items: () => WorkspacePromptContextItem[];
    setItems: (updater: (current: WorkspacePromptContextItem[]) => WorkspacePromptContextItem[]) => void;
  }) => ({
    ready: () => true,
    current: () => [],
    cursor: () => undefined,
    dirty: () => props.items().length > 0,
    context: {
      items: () => props.items(),
      add: (item: Omit<WorkspacePromptContextItem, "key"> & { key?: string }) => {
        const key = item.key ?? `${item.type}:${item.path}:${item.selection?.startLine ?? 0}:${item.selection?.endLine ?? 0}:${item.commentID ?? item.comment ?? ""}`;
        props.setItems((current) => (current.some((existing) => existing.key === key) ? current : [...current, { ...item, key }]));
      },
      remove: (key: string) => props.setItems((current) => current.filter((item) => item.key !== key)),
      removeComment: (path: string, commentID: string) =>
        props.setItems((current) => current.filter((item) => !(item.path === path && item.commentID === commentID))),
      updateComment: (path: string, commentID: string, next: Partial<WorkspacePromptContextItem>) =>
        props.setItems((current) =>
          current.map((item) => {
            if (item.path !== path || item.commentID !== commentID) return item;
            const merged = { ...item, ...next };
            return {
              ...merged,
              key: `${merged.type}:${merged.path}:${merged.selection?.startLine ?? 0}:${merged.selection?.endLine ?? 0}:${merged.commentID ?? merged.comment ?? ""}`,
            };
          }),
        ),
      replaceComments: (items: WorkspacePromptContextItem[]) =>
        props.setItems((current) => [...current.filter((item) => !item.commentID), ...items]),
    },
    set: () => {},
    reset: () => props.setItems(() => []),
  }),
});
