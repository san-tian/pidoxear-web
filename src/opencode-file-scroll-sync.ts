import { createEffect, createSignal, onCleanup } from "solid-js";

export type OpenCodeFileScrollPos = { x: number; y: number };

export function createOpenCodeFileScrollSync<T extends HTMLElement>(input: {
  tab: () => string;
  getPosition: (tab: string) => OpenCodeFileScrollPos | undefined;
  setPosition: (tab: string, pos: OpenCodeFileScrollPos) => void;
  getCodeElements?: (viewport: T) => HTMLElement[];
}) {
  let viewport: T | undefined;
  let scrollFrame: number | undefined;
  let restoreFrame: number | undefined;
  let pending: OpenCodeFileScrollPos | undefined;
  const [code, setCode] = createSignal<HTMLElement[]>([]);

  const syncCode = () => {
    if (!viewport || !input.getCodeElements) {
      if (code().length > 0) setCode([]);
      return;
    }

    const next = input.getCodeElements(viewport);
    const current = code();
    if (next.length === current.length && next.every((el, index) => el === current[index])) return;
    setCode(next);
  };

  const save = (pos: OpenCodeFileScrollPos) => {
    pending = pos;
    if (scrollFrame !== undefined) return;

    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      const next = pending;
      pending = undefined;
      const tab = input.tab();
      if (!next || !tab) return;
      input.setPosition(tab, next);
    });
  };

  const restore = () => {
    const tab = input.tab();
    if (!viewport || !tab) return;

    const pos = input.getPosition(tab);
    if (!pos) return;

    syncCode();

    if (code().length > 0) {
      for (const item of code()) {
        if (item.scrollLeft !== pos.x) item.scrollLeft = pos.x;
      }
    }

    if (viewport.scrollTop !== pos.y) viewport.scrollTop = pos.y;
    if (code().length > 0) return;
    if (viewport.scrollLeft !== pos.x) viewport.scrollLeft = pos.x;
  };

  const queueRestore = () => {
    if (restoreFrame !== undefined) return;

    restoreFrame = requestAnimationFrame(() => {
      restoreFrame = undefined;
      restore();
    });
  };

  const handleCodeScroll = (event: Event) => {
    const target = event.currentTarget;
    if (!viewport || !(target instanceof HTMLElement)) return;
    save({ x: target.scrollLeft, y: viewport.scrollTop });
  };

  const handleScroll = (event: Event & { currentTarget: T }) => {
    if (code().length === 0) syncCode();
    save({
      x: code()[0]?.scrollLeft ?? event.currentTarget.scrollLeft,
      y: event.currentTarget.scrollTop,
    });
  };

  createEffect(() => {
    const elements = code();
    const cleanups = elements.map((item) => {
      item.addEventListener("scroll", handleCodeScroll);
      return () => item.removeEventListener("scroll", handleCodeScroll);
    });
    onCleanup(() => {
      for (const cleanup of cleanups) cleanup();
    });
  });

  createEffect(() => {
    input.tab();
    queueRestore();
  });

  onCleanup(() => {
    if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
    if (restoreFrame !== undefined) cancelAnimationFrame(restoreFrame);
  });

  return {
    bind: (el: T | undefined) => {
      viewport = el;
      syncCode();
      restore();
    },
    code,
    handleScroll,
    queueRestore,
    restore,
    save,
    syncCode,
  };
}
