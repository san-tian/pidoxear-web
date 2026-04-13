import type { JSX } from "solid-js";

export type FileMediaOptions = {
  mode?: "auto" | "off";
  path?: string;
  current?: unknown;
  before?: unknown;
  after?: unknown;
  onLoad?: () => void;
  onError?: (ctx: { kind: "image" | "audio" | "svg" }) => void;
};

export function FileMedia(props: { media?: FileMediaOptions; fallback: () => JSX.Element }) {
  return props.fallback();
}
