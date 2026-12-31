type Store = Pick<Storage, 'getItem' | 'setItem'>;

function saved(store: Store, key: string) {
  try { return JSON.parse(store.getItem(key) ?? 'null') as { epoch?: string } | null; } catch { return null; }
}

// The epoch lives inside the saved rotation, so clearing the rotation also starts new IDs.
// It is stored before any coins are added, so a retry after a crash reuses the same ID.
export function challengeRewardId(store: Store, key: string, rotation: object, challengeId: string, newId = () => crypto.randomUUID() as string) {
  const previous = saved(store, key);
  const epoch = previous?.epoch ?? newId();
  store.setItem(key, JSON.stringify({ ...rotation, ...previous, epoch }));
  return `challenge:${epoch}:${challengeId}`;
}

export function withEpoch(store: Store, key: string, rotation: object) {
  const epoch = saved(store, key)?.epoch;
  return JSON.stringify(epoch ? { ...rotation, epoch } : rotation);
}
