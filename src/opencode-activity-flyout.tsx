import { For, Show } from "solid-js";
import { cx, formatWhen, type ActivityItem } from "./web-shared";

export function OpenCodeActivityFlyout(props: {
  queueCount: number;
  steering: string[];
  followUp: string[];
  activity: ActivityItem[];
  onClose: () => void;
}) {
  return (
    <>
      <div class="oc-rail-flyout-backdrop" onClick={props.onClose} />
      <div class="oc-rail-flyout">
        <div class="oc-flyout-header">
          <div>
            <div class="oc-flyout-title">Queue & activity</div>
            <div class="oc-flyout-copy">Keep queued prompts and runtime events off the transcript.</div>
          </div>
          <span>{props.queueCount} queued</span>
        </div>
        <div class="oc-flyout-body">
          <div class="oc-flyout-section-title">Queued prompts</div>
          <Show when={props.queueCount > 0} fallback={<div class="oc-empty-state">No queued prompts.</div>}>
            <For each={props.steering}>{(item) => <div class="oc-side-card"><strong>Steer</strong><span>{item}</span></div>}</For>
            <For each={props.followUp}>{(item) => <div class="oc-side-card"><strong>Follow up</strong><span>{item}</span></div>}</For>
          </Show>
          <div class="oc-flyout-section-title">Recent activity</div>
          <Show when={props.activity.length > 0} fallback={<div class="oc-empty-state">No recent activity yet.</div>}>
            <For each={props.activity}>{(item) => <div class={cx("oc-side-card", `tone-${item.tone}`)}><strong>{item.title}</strong><span>{item.body}</span><small>{formatWhen(item.when)}</small></div>}</For>
          </Show>
        </div>
      </div>
    </>
  );
}
