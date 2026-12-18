export function indexUnique<Item>(items: readonly Item[], key: (item: Item) => string) {
  const index = new Map<string, Item | null>();
  for (const item of items) {
    const name = key(item);
    index.set(name, index.has(name) ? null : item);
  }
  return index;
}
