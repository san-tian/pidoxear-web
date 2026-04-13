import { createMemo, type Accessor } from "solid-js";
import { createSimpleContext } from "./opencode-context-helper";

type ScrollPos = { x: number; y: number };

export const { use: useSessionLayout, provider: OpenCodeSessionLayoutProvider } = createSimpleContext({
  name: "SessionLayout",
  gate: false,
  init: (props: {
    sessionKey: Accessor<string>;
    activeTab: Accessor<string>;
    openTabs: Accessor<string[]>;
    scrollState: Accessor<Record<string, ScrollPos>>;
    setScrollState: (updater: (current: Record<string, ScrollPos>) => Record<string, ScrollPos>) => void;
  }) => ({
    sessionKey: createMemo(() => props.sessionKey()),
    params: createMemo(() => ({ dir: props.sessionKey(), id: undefined })),
    tabs: createMemo(() => ({
      active: () => props.activeTab(),
      all: () => props.openTabs(),
    })),
    view: createMemo(() => ({
      scroll: (tab: string) => props.scrollState()[tab],
      setScroll: (tab: string, pos: ScrollPos) => {
        props.setScrollState((current) => ({ ...current, [tab]: pos }));
      },
    })),
  }),
});
