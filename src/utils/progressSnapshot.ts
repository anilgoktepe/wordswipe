// ─── Copies of the saved progress taken before a reset (and before an undo) ───
//
// Storage is injected (AsyncStorage in the app, a map in scripts/srs-test.ts).
// Only keys of the form SNAPSHOT_KEY_PREFIX + <epoch ms> are ever written or
// removed here; @wordswipe_state, its migration backup and anything else are
// never touched.  A copy is restored with RESTORE_PROGRESS, which runs it
// through the same migration as a cold start.

export const SNAPSHOT_KEY_PREFIX = '@wordswipe_state_prereset_';
export const MAX_SNAPSHOTS = 3;

export interface SnapshotStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

export interface SnapshotInfo {
  key: string;
  savedAt: number;
  /** XP in the copy, or null when it holds no usable number. */
  xp: number | null;
}

const KEY_PATTERN = /^@wordswipe_state_prereset_(\d+)$/;

/** Snapshot keys, newest first. */
async function snapshotKeys(storage: SnapshotStorage): Promise<{ key: string; savedAt: number }[]> {
  const keys = await storage.getAllKeys();
  return keys
    .map(key => ({ key, m: KEY_PATTERN.exec(key) }))
    .filter((k): k is { key: string; m: RegExpExecArray } => k.m !== null)
    .map(({ key, m }) => ({ key, savedAt: Number(m[1]) }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Saves `persisted` as a new copy, then runs `apply`.  If the copy cannot be
 * written and read back, `apply` does not run and the result is false.
 * Copies beyond the MAX_SNAPSHOTS newest are removed afterwards; a failure
 * there is ignored.
 */
export async function snapshotThen(
  storage: SnapshotStorage,
  persisted: object,
  now: number,
  apply: () => void,
): Promise<boolean> {
  const key = `${SNAPSHOT_KEY_PREFIX}${now}`;
  const json = JSON.stringify(persisted);
  try {
    await storage.setItem(key, json);
    if ((await storage.getItem(key)) !== json) return false;
  } catch {
    return false;
  }
  apply();
  try {
    for (const old of (await snapshotKeys(storage)).slice(MAX_SNAPSHOTS)) await storage.removeItem(old.key);
  } catch {}
  return true;
}

/** The copy as a plain object, or null when it is missing or unreadable. */
export async function readSnapshot(storage: SnapshotStorage, key: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** The newest readable copy, or null when there is none. */
export async function latestSnapshot(storage: SnapshotStorage): Promise<SnapshotInfo | null> {
  let keys: { key: string; savedAt: number }[];
  try { keys = await snapshotKeys(storage); } catch { return null; }
  for (const k of keys) {
    const snap = await readSnapshot(storage, k.key);
    if (!snap) continue;
    const xp = typeof snap.xp === 'number' && Number.isFinite(snap.xp) && snap.xp >= 0 ? snap.xp : null;
    return { ...k, xp };
  }
  return null;
}
