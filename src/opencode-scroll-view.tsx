import { createResizeObserver } from "@solid-primitives/resize-observer";
import { Show, mergeProps, onMount, splitProps, type ComponentProps } from "solid-js";
import { createStore } from "solid-js/store";

export interface OpenCodeScrollViewProps extends ComponentProps<"div"> {
  viewportRef?: (el: HTMLDivElement) => void;
  orientation?: "vertical" | "horizontal";
}

export function OpenCodeScrollView(props: OpenCodeScrollViewProps) {
  const merged = mergeProps({ orientation: "vertical" }, props);
  const [local, events, rest] = splitProps(
    merged,
    ["class", "children", "viewportRef", "orientation", "style"],
    [
      "onScroll",
      "onWheel",
      "onTouchStart",
      "onTouchMove",
      "onTouchEnd",
      "onTouchCancel",
      "onPointerDown",
      "onClick",
      "onKeyDown",
    ],
  );

  let viewportRef!: HTMLDivElement;
  let thumbRef!: HTMLDivElement;

  const [state, setState] = createStore({
    isHovered: false,
    isDragging: false,
    thumbHeight: 0,
    thumbTop: 0,
    showThumb: false,
  });

  const updateThumb = () => {
    if (!viewportRef) return;
    const { scrollTop, scrollHeight, clientHeight } = viewportRef;
    if (scrollHeight <= clientHeight || scrollHeight === 0) {
      setState("showThumb", false);
      return;
    }

    setState("showThumb", true);
    const trackPadding = 8;
    const trackHeight = clientHeight - trackPadding * 2;
    const minThumbHeight = 32;
    const height = Math.max((clientHeight / scrollHeight) * trackHeight, minThumbHeight);
    const maxScrollTop = scrollHeight - clientHeight;
    const maxThumbTop = trackHeight - height;
    const top = maxScrollTop > 0 ? (scrollTop / maxScrollTop) * maxThumbTop : 0;

    setState("thumbHeight", height);
    setState("thumbTop", trackPadding + Math.max(0, Math.min(top, maxThumbTop)));
  };

  onMount(() => {
    local.viewportRef?.(viewportRef);
    createResizeObserver([viewportRef, viewportRef.firstElementChild], updateThumb);
    updateThumb();
  });

  let startY = 0;
  let startScrollTop = 0;

  const onThumbPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setState("isDragging", true);
    startY = event.clientY;
    startScrollTop = viewportRef.scrollTop;
    thumbRef.setPointerCapture(event.pointerId);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaY = moveEvent.clientY - startY;
      const { scrollHeight, clientHeight } = viewportRef;
      const maxScrollTop = scrollHeight - clientHeight;
      const maxThumbTop = clientHeight - state.thumbHeight;
      if (maxThumbTop <= 0) return;
      viewportRef.scrollTop = startScrollTop + deltaY * (maxScrollTop / maxThumbTop);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      setState("isDragging", false);
      thumbRef.releasePointerCapture(upEvent.pointerId);
      thumbRef.removeEventListener("pointermove", onPointerMove);
      thumbRef.removeEventListener("pointerup", onPointerUp);
    };

    thumbRef.addEventListener("pointermove", onPointerMove);
    thumbRef.addEventListener("pointerup", onPointerUp);
  };

  return (
    <div
      {...rest}
      class={`scroll-view ${local.class ?? ""}`}
      style={local.style}
      onPointerEnter={() => setState("isHovered", true)}
      onPointerLeave={() => setState("isHovered", false)}
    >
      <div
        ref={viewportRef}
        class="scroll-view__viewport"
        tabIndex={0}
        role="region"
        aria-label="Scrollable content"
        onScroll={(event) => {
          updateThumb();
          if (typeof events.onScroll === "function") events.onScroll(event as never);
        }}
        onWheel={events.onWheel as never}
        onTouchStart={events.onTouchStart as never}
        onTouchMove={events.onTouchMove as never}
        onTouchEnd={events.onTouchEnd as never}
        onTouchCancel={events.onTouchCancel as never}
        onPointerDown={events.onPointerDown as never}
        onClick={events.onClick as never}
        onKeyDown={events.onKeyDown as never}
      >
        {local.children}
      </div>

      <Show when={state.showThumb}>
        <div
          ref={thumbRef}
          class="scroll-view__thumb"
          data-visible={state.isHovered || state.isDragging ? "true" : undefined}
          data-dragging={state.isDragging ? "true" : undefined}
          style={{
            height: `${state.thumbHeight}px`,
            transform: `translateY(${state.thumbTop}px)`,
            "z-index": 100,
          }}
          onPointerDown={onThumbPointerDown}
        />
      </Show>
    </div>
  );
}
