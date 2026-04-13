import { createSignal } from "solid-js";
import { createSimpleContext } from "./opencode-context-helper";
import type { WorkspaceLineComment } from "./web-shared";

export const { use: useComments, provider: OpenCodeCommentsProvider } = createSimpleContext({
  name: "Comments",
  gate: false,
  init: (props: {
    comments: () => Record<string, WorkspaceLineComment[]>;
    setComments: (
      updater: (current: Record<string, WorkspaceLineComment[]>) => Record<string, WorkspaceLineComment[]>,
    ) => void;
  }) => {
    const [focus, setFocus] = createSignal<{ file: string; id: string } | null>(null);
    const [active, setActive] = createSignal<{ file: string; id: string } | null>(null);

    const list = (file: string) => props.comments()[file] ?? [];

    return {
      ready: () => true,
      list,
      all: () => Object.values(props.comments()).flat().sort((a, b) => a.time - b.time),
      add: (input: Omit<WorkspaceLineComment, "id" | "time">) => {
        const next: WorkspaceLineComment = {
          ...input,
          id: crypto.randomUUID(),
          time: Date.now(),
        };
        props.setComments((current) => ({
          ...current,
          [input.file]: [...(current[input.file] ?? []), next],
        }));
        setFocus({ file: input.file, id: next.id });
        return next;
      },
      remove: (file: string, id: string) => {
        props.setComments((current) => ({
          ...current,
          [file]: (current[file] ?? []).filter((item) => item.id !== id),
        }));
        if (focus()?.file === file && focus()?.id === id) setFocus(null);
        if (active()?.file === file && active()?.id === id) setActive(null);
      },
      update: (file: string, id: string, comment: string) => {
        props.setComments((current) => ({
          ...current,
          [file]: (current[file] ?? []).map((item) => (item.id === id ? { ...item, comment } : item)),
        }));
      },
      replace: (comments: WorkspaceLineComment[]) => {
        props.setComments(() =>
          comments.reduce<Record<string, WorkspaceLineComment[]>>((acc, comment) => {
            acc[comment.file] = [...(acc[comment.file] ?? []), comment];
            return acc;
          }, {}),
        );
      },
      clear: () => props.setComments(() => ({})),
      focus,
      setFocus,
      clearFocus: () => {
        setFocus(null);
      },
      active,
      setActive,
      clearActive: () => {
        setActive(null);
      },
    };
  },
});
