import { createContext, createMemo, Show, useContext, type Accessor, type ParentProps } from "solid-js";

export function createSimpleContext<T, Props extends Record<string, unknown>>(input: {
  name: string;
  init: ((props: Props) => T) | (() => T);
  gate?: boolean;
}) {
  const ctx = createContext<T>();

  return {
    provider: (props: ParentProps<Props>) => {
      const value = input.init(props as Props);
      const gate = input.gate ?? true;

      if (!gate) {
        return <ctx.Provider value={value}>{props.children}</ctx.Provider>;
      }

      const ready = createMemo(() => {
        const candidate = (value as { ready?: Accessor<boolean> | boolean }).ready;
        return candidate === undefined || (typeof candidate === "function" ? candidate() : candidate);
      });

      return <Show when={ready()}><ctx.Provider value={value}>{props.children}</ctx.Provider></Show>;
    },
    use() {
      const value = useContext(ctx);
      if (!value) throw new Error(`${input.name} context must be used inside its provider`);
      return value;
    },
  };
}
