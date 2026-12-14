const MIN_ECHO_LENGTH = 40;

export function collapseReplyEchoes(text: string): string {
  if (!text.includes("\n") || /```|~~~|^(?: {4}|\t)/m.test(text)) return text;

  const positions = new Map<string, number>();
  const repeatedLengths = new Set<number>();
  let result = text;
  let cursor = 0;
  while (cursor + MIN_ECHO_LENGTH <= result.length) {
    const key = result.slice(cursor, cursor + MIN_ECHO_LENGTH);
    const previous = positions.get(key);
    if (previous !== undefined && cursor - previous >= MIN_ECHO_LENGTH) {
      const block = result.slice(previous, cursor);
      if (result.startsWith(block, cursor)) {
        repeatedLengths.add(block.length);
        result = result.slice(0, cursor) + result.slice(cursor + block.length);
        continue;
      }
    }
    positions.set(key, cursor);
    cursor++;
  }
  if (repeatedLengths.size < 2) return text;

  const lastLine = result.slice(result.lastIndexOf("\n") + 1);
  if (lastLine.length >= MIN_ECHO_LENGTH) {
    const before = result.slice(0, -lastLine.length).replace(/\\?\r?\n$/, "");
    if (before.endsWith(lastLine)) return before;
  }
  return result;
}
