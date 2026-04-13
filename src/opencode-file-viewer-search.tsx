import { Portal } from "solid-js/web";

export function FileSearchBar(props: {
  pos: () => { top: number; right: number };
  query: () => string;
  index: () => number;
  count: () => number;
  setInput: (el: HTMLInputElement) => void;
  onInput: (value: string) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <Portal>
      <div
        class="fixed z-50 flex h-8 items-center gap-2 rounded-md border border-[var(--border-weak-base)] bg-[var(--background-base)] px-3 shadow-md"
        style={{
          top: `${props.pos().top}px`,
          right: `${props.pos().right}px`,
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <input
          ref={props.setInput}
          placeholder="Find in file"
          value={props.query()}
          class="w-40 bg-transparent text-[12px] text-[var(--text-strong)] outline-none placeholder:text-[var(--text-weak)]"
          onInput={(event) => props.onInput(event.currentTarget.value)}
          onKeyDown={(event) => props.onKeyDown(event as KeyboardEvent)}
        />
        <div class="shrink-0 text-[11px] text-[var(--text-weak)] tabular-nums text-right" style={{ width: "10ch" }}>
          {props.count() ? `${props.index() + 1}/${props.count()}` : "0/0"}
        </div>
        <div class="flex items-center">
          <button
            type="button"
            class="grid size-6 place-items-center rounded text-[var(--text-weak)] hover:bg-[var(--surface-base-hover)] hover:text-[var(--text-strong)] disabled:pointer-events-none disabled:opacity-40"
            disabled={props.count() === 0}
            aria-label="Previous match"
            onClick={props.onPrev}
          >
            ↑
          </button>
          <button
            type="button"
            class="grid size-6 place-items-center rounded text-[var(--text-weak)] hover:bg-[var(--surface-base-hover)] hover:text-[var(--text-strong)] disabled:pointer-events-none disabled:opacity-40"
            disabled={props.count() === 0}
            aria-label="Next match"
            onClick={props.onNext}
          >
            ↓
          </button>
        </div>
        <button
          type="button"
          class="grid size-6 place-items-center rounded text-[var(--text-weak)] hover:bg-[var(--surface-base-hover)] hover:text-[var(--text-strong)]"
          aria-label="Close find"
          onClick={props.onClose}
        >
          ×
        </button>
      </div>
    </Portal>
  );
}
