import { Icon, basename } from "./web-shared";

export function OpenCodeFileVisual(props: {
  path: string;
  active?: boolean;
  dirty?: boolean;
  changeMark?: "added" | "modified" | "deleted";
}) {
  return (
    <div class="oc-file-tab-visual">
      <Icon name="file" class="oc-file-tab-icon" />
      <span class="oc-file-tab-name">{basename(props.path)}</span>
    </div>
  );
}
