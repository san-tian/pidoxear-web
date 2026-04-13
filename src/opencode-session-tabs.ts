import { createMemo, type Accessor } from "solid-js";

type SessionTabsInput = {
  active: Accessor<string>;
  all: Accessor<string[]>;
  pathFromTab: (tab: string) => string | undefined;
  normalizeTab: (tab: string) => string;
  review?: Accessor<boolean>;
  hasReview?: Accessor<boolean>;
};

const EMPTY_TABS: string[] = [];

// Local adaptation of OpenCode's session tab normalization helper.
export function createOpenCodeSessionTabs(input: SessionTabsInput) {
  const review = input.review ?? (() => false);
  const hasReview = input.hasReview ?? (() => false);

  const contextOpen = createMemo(() => input.active() === "context" || input.all().includes("context"));
  const openedTabs = createMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const tab of input.all()) {
      if (tab === "context" || tab === "review") continue;
      const value = input.pathFromTab(tab) ? input.normalizeTab(tab) : tab;
      if (seen.has(value)) continue;
      seen.add(value);
      result.push(value);
    }

    return result;
  }, EMPTY_TABS);

  const activeTab = createMemo(() => {
    const active = input.active();
    if (active === "context") return active;
    if (active === "review" && review()) return active;
    if (active && input.pathFromTab(active)) return input.normalizeTab(active);

    const first = openedTabs()[0];
    if (first) return first;
    if (contextOpen()) return "context";
    if (review() && hasReview()) return "review";
    return "empty";
  });

  const activeFileTab = createMemo(() => {
    const active = activeTab();
    if (!openedTabs().includes(active)) return undefined;
    return active;
  });

  const closableTab = createMemo(() => {
    const active = activeTab();
    if (active === "context") return active;
    if (!openedTabs().includes(active)) return undefined;
    return active;
  });

  return {
    contextOpen,
    openedTabs,
    activeTab,
    activeFileTab,
    closableTab,
  };
}
