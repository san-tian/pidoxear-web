import { createMemo, Match, Switch, type JSX } from "solid-js";
import type { WorkspaceFile } from "./web-shared";

type MediaKind = "image" | "audio" | "svg";

const imageExtensions = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "tif", "tiff", "heic"]);
const audioExtensions = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"]);

function fileExtension(path: string | undefined) {
  if (!path) return "";
  const idx = path.lastIndexOf(".");
  if (idx === -1) return "";
  return path.slice(idx + 1).toLowerCase();
}

function mediaKindFromPath(path: string | undefined): MediaKind | undefined {
  const ext = fileExtension(path);
  if (ext === "svg") return "svg";
  if (imageExtensions.has(ext)) return "image";
  if (audioExtensions.has(ext)) return "audio";
}

function normalizeMimeType(type: string | undefined) {
  if (!type) return "";
  return type.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export function OpenCodeFileMedia(props: {
  path: string;
  file?: WorkspaceFile;
  fallback: () => JSX.Element;
}) {
  const kind = createMemo(() => mediaKindFromPath(props.path));
  const mimeType = createMemo(() => normalizeMimeType(props.file?.mimeType));
  const source = createMemo(() => props.file?.contentUrl);

  return (
    <Switch>
      <Match when={kind() === "image" && source()}>
        {(value) => (
          <div class="oc-file-media-surface">
            <img class="oc-file-media-preview" src={value()} alt={props.path} />
          </div>
        )}
      </Match>
      <Match when={kind() === "audio" && source()}>
        {(value) => (
          <div class="oc-file-media-surface">
            <audio class="oc-file-media-audio" controls preload="metadata">
              <source src={value()} type={mimeType() || undefined} />
            </audio>
          </div>
        )}
      </Match>
      <Match when={mimeType().startsWith("video/") && source()}>
        {(value) => (
          <div class="oc-file-media-surface">
            <video class="oc-file-media-video" src={value()} controls preload="metadata" />
          </div>
        )}
      </Match>
      <Match when={mimeType() === "application/pdf" && source()}>
        {(value) => <iframe class="oc-file-media-frame" src={value()} title={props.path} />}
      </Match>
      <Match when={props.file?.binary}>
        <div class="oc-file-media-empty">
          <div class="oc-file-media-empty-title">{props.path.split("/").pop() ?? "Binary file"}</div>
          <div class="oc-file-media-empty-copy">Binary file content cannot be displayed inline yet.</div>
        </div>
      </Match>
      <Match when={true}>{props.fallback()}</Match>
    </Switch>
  );
}
