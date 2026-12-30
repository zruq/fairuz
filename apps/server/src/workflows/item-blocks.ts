/** Iterates lines with a flag for whether each sits inside a fenced code block. */
export function* linesWithFence(text: string): Generator<{ line: string; inFence: boolean }> {
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const [, marker = '', info = ''] = /^\s*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    const isBegin = marker !== '' && fence === null;
    // One of the same kind, at least as long, with nothing behind it.
    const isEnd = fence !== null && marker.startsWith(fence) && !info.trim();
    if (isBegin) fence = marker;
    else if (isEnd) fence = null;
    yield { line, inFence: isBegin || isEnd || fence !== null };
  }
}

/** Whatever word is behind the fence: models write `markdown`, `text` and others there. */
const WRAPPED = /^(`{3,}|~{3,})[\w-]*[ \t]*\r?\n([\s\S]*)\n\1[ \t]*$/;

/** Without the fence that a model can put around all of its reply. */
function unwrapped(reply: string): string {
  const text = reply.trim();
  const inside = WRAPPED.exec(text)?.[2];
  if (inside === undefined) return text;
  // The first and the last fence can also be those of two blocks. Then one is left open between them.
  const last = [...linesWithFence(`${inside}\n`)].at(-1);
  return last?.inFence ? text : inside;
}

/**
 * The lines of each `## Item <id>` block in a grader's reply, for the items that are wanted. An item
 * can have several.
 */
export function itemBlocks(
  raw: string,
  itemIds: readonly string[],
): Array<{ id: string; lines: string[] }> {
  const wanted = new Map(itemIds.map((id) => [id.toLowerCase(), id]));
  const blocks: Array<{ id: string; lines: string[] }> = [];
  let current: string[] | null = null;
  for (const { line, inFence } of linesWithFence(unwrapped(raw))) {
    const heading = inFence ? null : /^##\s+Item\s+(\S+)\s*$/i.exec(line.trim());
    if (heading?.[1]) {
      const id = wanted.get(heading[1].replace(/[:.]$/, '').toLowerCase());
      current = id ? [] : null;
      if (id) blocks.push({ id, lines: current! });
      continue;
    }
    current?.push(line);
  }
  return blocks;
}
