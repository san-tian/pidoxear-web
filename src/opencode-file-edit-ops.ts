export type OpenCodeTextSelection = {
  start: number;
  end: number;
};

export type OpenCodeEditOperationResult = {
  value: string;
  selection: OpenCodeTextSelection;
};

function clampOffset(value: string, offset: number) {
  return Math.max(0, Math.min(value.length, offset));
}

function normalizeSelection(value: string, selection: OpenCodeTextSelection): OpenCodeTextSelection {
  const start = clampOffset(value, selection.start);
  const end = clampOffset(value, selection.end);
  return start <= end ? { start, end } : { start: end, end: start };
}

function findLineStart(value: string, offset: number) {
  return value.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
}

function findLineEnd(value: string, offset: number) {
  const found = value.indexOf("\n", offset);
  return found === -1 ? value.length : found;
}

function removedBeforeBoundary(lineStart: number, lineOffsets: number[], removals: number[], boundary: number) {
  return removals.reduce((count, removal, index) => {
    if (removal === 0) return count;
    const column = Math.max(0, boundary - (lineStart + lineOffsets[index]));
    return count + Math.min(removal, column);
  }, 0);
}

function replaceSelection(value: string, selection: OpenCodeTextSelection, next: string): OpenCodeEditOperationResult {
  const range = normalizeSelection(value, selection);
  const output = `${value.slice(0, range.start)}${next}${value.slice(range.end)}`;
  const cursor = range.start + next.length;
  return {
    value: output,
    selection: { start: cursor, end: cursor },
  };
}

export function insertSoftTab(value: string, selection: OpenCodeTextSelection): OpenCodeEditOperationResult {
  return replaceSelection(value, selection, "\t");
}

export function insertIndentedNewline(value: string, selection: OpenCodeTextSelection): OpenCodeEditOperationResult {
  const range = normalizeSelection(value, selection);
  const lineStart = findLineStart(value, range.start);
  const beforeCursor = value.slice(lineStart, range.start);
  const indent = beforeCursor.match(/^[\t ]*/)?.[0] ?? "";
  return replaceSelection(value, range, `\n${indent}`);
}

export function indentSelection(value: string, selection: OpenCodeTextSelection): OpenCodeEditOperationResult {
  const range = normalizeSelection(value, selection);
  if (range.start === range.end) {
    return insertSoftTab(value, range);
  }

  const lineStart = findLineStart(value, range.start);
  const lineEnd = findLineEnd(value, range.end);
  const block = value.slice(lineStart, lineEnd);
  const indented = block
    .split("\n")
    .map((line) => `\t${line}`)
    .join("\n");

  return {
    value: `${value.slice(0, lineStart)}${indented}${value.slice(lineEnd)}`,
    selection: {
      start: range.start + 1,
      end: range.end + block.split("\n").length,
    },
  };
}

export function outdentSelection(value: string, selection: OpenCodeTextSelection): OpenCodeEditOperationResult {
  const range = normalizeSelection(value, selection);
  const lineStart = findLineStart(value, range.start);
  const lineEnd = findLineEnd(value, range.end);
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const lineOffsets = lines.map((_, index) => {
    let offset = 0;
    for (let cursor = 0; cursor < index; cursor += 1) offset += lines[cursor].length + 1;
    return offset;
  });
  const removals = lines.map((line) => {
    if (line.startsWith("\t")) return 1;
    if (line.startsWith("  ")) return 2;
    if (line.startsWith(" ")) return 1;
    return 0;
  });
  const trimmed = lines.map((line, index) => line.slice(removals[index]));
  const nextValue = `${value.slice(0, lineStart)}${trimmed.join("\n")}${value.slice(lineEnd)}`;
  const removedBeforeStart = removedBeforeBoundary(lineStart, lineOffsets, removals, range.start);
  const removedBeforeEnd = removedBeforeBoundary(lineStart, lineOffsets, removals, range.end);

  return {
    value: nextValue,
    selection: {
      start: Math.max(lineStart, range.start - removedBeforeStart),
      end: Math.max(lineStart, range.end - removedBeforeEnd),
    },
  };
}

export function backspaceIndent(value: string, selection: OpenCodeTextSelection): OpenCodeEditOperationResult | null {
  const range = normalizeSelection(value, selection);
  if (range.start !== range.end || range.start === 0) return null;

  const lineStart = findLineStart(value, range.start);
  const beforeCursor = value.slice(lineStart, range.start);
  if (!/^[\t ]+$/.test(beforeCursor)) return null;

  const removeCount = beforeCursor.endsWith("\t") ? 1 : beforeCursor.endsWith("  ") ? 2 : 1;
  const nextStart = Math.max(lineStart, range.start - removeCount);

  return {
    value: `${value.slice(0, nextStart)}${value.slice(range.start)}`,
    selection: { start: nextStart, end: nextStart },
  };
}
