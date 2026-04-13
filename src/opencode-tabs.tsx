import { Show, createContext, splitProps, useContext, type Accessor, type ComponentProps, type JSX, type ParentProps } from "solid-js";

type TabsContextValue = {
  value: Accessor<string>;
  setValue: (value: string) => void;
};

const TabsContext = createContext<TabsContextValue>();

function useTabsContext() {
  const value = useContext(TabsContext);
  if (!value) throw new Error("OpenCodeTabs components must be used inside OpenCodeTabs.");
  return value;
}

export interface OpenCodeTabsProps extends ComponentProps<"div"> {
  value: string;
  onChange: (value: string) => void;
  variant?: "normal" | "alt" | "pill" | "settings";
  orientation?: "horizontal" | "vertical";
}

function OpenCodeTabsRoot(props: ParentProps<OpenCodeTabsProps>) {
  const [local, rest] = splitProps(props, ["children", "class", "classList", "value", "onChange", "variant", "orientation"]);

  return (
    <TabsContext.Provider value={{ value: () => local.value, setValue: local.onChange }}>
      <div
        {...rest}
        data-component="tabs"
        data-variant={local.variant ?? "normal"}
        data-orientation={local.orientation ?? "horizontal"}
        class={local.class}
        classList={local.classList}
      >
        {local.children}
      </div>
    </TabsContext.Provider>
  );
}

function OpenCodeTabsList(props: ParentProps<ComponentProps<"div">>) {
  const [local, rest] = splitProps(props, ["children", "class", "classList"]);
  return (
    <div
      {...rest}
      data-slot="tabs-list"
      class={local.class}
      classList={local.classList}
    >
      {local.children}
    </div>
  );
}

function OpenCodeTabsTrigger(props: ParentProps<ComponentProps<"button"> & {
  value: string;
  classes?: { button?: string };
  hideCloseButton?: boolean;
  closeButton?: JSX.Element;
  onMiddleClick?: () => void;
}>) {
  const tabs = useTabsContext();
  const [local, rest] = splitProps(props, [
    "children",
    "class",
    "classList",
    "classes",
    "closeButton",
    "hideCloseButton",
    "onMiddleClick",
    "value",
    "onClick",
  ]);

  const selected = () => tabs.value() === local.value;

  return (
    <div
      data-slot="tabs-trigger-wrapper"
      data-value={local.value}
      class={local.class}
      classList={local.classList}
      onMouseDown={(event) => {
        if (event.button !== 1 || !local.onMiddleClick) return;
        event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || !local.onMiddleClick) return;
        event.preventDefault();
        local.onMiddleClick();
      }}
    >
      <button
        {...rest}
        type={rest.type ?? "button"}
        data-slot="tabs-trigger"
        data-value={local.value}
        data-selected={selected() ? "" : undefined}
        class={local.classes?.button}
        aria-selected={selected()}
        onClick={(event) => {
          tabs.setValue(local.value);
          local.onClick?.(event);
        }}
      >
        {local.children}
      </button>
      <Show when={local.closeButton}>
        {(closeButton) => (
          <div data-slot="tabs-trigger-close-button" data-hidden={local.hideCloseButton ? "" : undefined}>
            {closeButton()}
          </div>
        )}
      </Show>
    </div>
  );
}

function OpenCodeTabsContent(props: ParentProps<ComponentProps<"div"> & { value: string }>) {
  const tabs = useTabsContext();
  const [local, rest] = splitProps(props, ["children", "class", "classList", "value"]);
  return (
    <Show when={tabs.value() === local.value}>
      <div
        {...rest}
        data-slot="tabs-content"
        class={local.class}
        classList={local.classList}
      >
        {local.children}
      </div>
    </Show>
  );
}

function OpenCodeTabsSectionTitle(props: ParentProps) {
  return <div data-slot="tabs-section-title">{props.children}</div>;
}

export const OpenCodeTabs = Object.assign(OpenCodeTabsRoot, {
  List: OpenCodeTabsList,
  Trigger: OpenCodeTabsTrigger,
  Content: OpenCodeTabsContent,
  SectionTitle: OpenCodeTabsSectionTitle,
});
