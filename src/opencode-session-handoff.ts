import type { WorkspaceSelectedLineRange } from "./web-shared";

type OpenCodeSessionHandoff = {
  files: Record<string, WorkspaceSelectedLineRange | null>;
};

const MAX = 40;
const sessions = new Map<string, OpenCodeSessionHandoff>();

function touch<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX) {
    const first = map.keys().next().value;
    if (first === undefined) return;
    map.delete(first);
  }
}

export function getOpenCodeSessionHandoff(key: string) {
  return sessions.get(key);
}

export function setOpenCodeSessionHandoff(key: string, patch: Partial<OpenCodeSessionHandoff>) {
  const prev = sessions.get(key) ?? { files: {} };
  touch(sessions, key, { ...prev, ...patch });
}
