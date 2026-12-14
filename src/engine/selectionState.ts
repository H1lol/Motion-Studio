/**
 * Keep a selected object ID attached to the current document collection.
 * If history/import removes it, fall back to the first valid item or no
 * selection; this is pure so recovery behavior can be regression-tested.
 */
export function reconcileSelectedId<T extends { id: string }>(
  selectedId: string | null,
  items: readonly T[],
): string | null {
  if (selectedId && items.some((item) => item.id === selectedId)) return selectedId;
  return items[0]?.id ?? null;
}
