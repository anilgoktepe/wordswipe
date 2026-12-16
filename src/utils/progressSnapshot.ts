// ─── Copies of the saved progress taken before a reset (and before an undo) ───
//
// Storage is injected (AsyncStorage in the app, a map in scripts/srs-test.ts).
// Only keys of the form SNAPSHOT_KEY_PREFIX + <epoch ms> (+ "_restore") are
// ever written or removed here; @wordswipe_state, its migration backup and anything else are
// never touched.  A copy is restored with RESTORE_PROGRESS, which runs it
// through the same migration as a cold start.

import { t } from '../i18n/strings';

export const SNAPSHOT_KEY_PREFIX = '@wordswipe_state_prereset_';
export const MAX_SNAPSHOTS = 3;

export interface SnapshotStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

/** Why a copy was taken: before a reset, or before another copy was restored. */
export type SnapshotOrigin = 'reset' | 'restore';

export interface SnapshotInfo {
  key: string;
  savedAt: number;
  /** XP in the copy, or null when it holds no usable number. */
  xp: number | null;
  origin: SnapshotOrigin;
}

// Copies written before origins were recorded have no suffix and were all
// taken before a reset.
const KEY_PATTERN = /^@wordswipe_state_prereset_(\d+)(_restore)?$/;

/** Snapshot keys, newest first. */
async function snapshotKeys(storage: SnapshotStorage): Promise<{ key: string; savedAt: number; origin: SnapshotOrigin }[]> {
  const keys = await storage.getAllKeys();
  return keys
    .map(key => ({ key, m: KEY_PATTERN.exec(key) }))
    .filter((k): k is { key: string; m: RegExpExecArray } => k.m !== null)
    .map(({ key, m }) => ({ key, savedAt: Number(m[1]), origin: (m[2] ? 'restore' : 'reset') as SnapshotOrigin }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

const xpOf = (snap: Record<string, unknown> | null): number | null =>
  snap && typeof snap.xp === 'number' && Number.isFinite(snap.xp) && snap.xp >= 0 ? snap.xp : null;

/**
 * Saves `persisted` as a new copy, then runs `apply`.  If the copy cannot be
 * written and read back, `apply` does not run and the result is false.  When
 * `persisted` is exactly the newest copy, no second copy is written.
 * Afterwards only the MAX_SNAPSHOTS newest copies are kept, plus the one with
 * the most XP if it is older — a reset followed by more resets or restores
 * must never push the real progress out.  A failure while pruning is ignored.
 */
export async function snapshotThen(
  storage: SnapshotStorage,
  persisted: object,
  now: number,
  apply: () => void,
  origin: SnapshotOrigin = 'reset',
): Promise<boolean> {
  const key = `${SNAPSHOT_KEY_PREFIX}${now}${origin === 'restore' ? '_restore' : ''}`;
  const json = JSON.stringify(persisted);
  try {
    const newest = (await snapshotKeys(storage))[0];
    const same = newest !== undefined && (await storage.getItem(newest.key)) === json;
    if (!same) {
      await storage.setItem(key, json);
      if ((await storage.getItem(key)) !== json) return false;
    }
  } catch {
    return false;
  }
  apply();
  try {
    const keys = await snapshotKeys(storage);
    const older = keys.slice(MAX_SNAPSHOTS);
    let keep: string | null = null;
    let best = -1;
    for (const k of keys) {
      const xp = xpOf(await readSnapshot(storage, k.key)) ?? -1;
      if (xp > best) { best = xp; keep = k.key; }
    }
    for (const old of older) if (old.key !== keep) await storage.removeItem(old.key);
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

/** Every readable copy, newest first. */
export async function listSnapshots(storage: SnapshotStorage): Promise<SnapshotInfo[]> {
  let keys: { key: string; savedAt: number; origin: SnapshotOrigin }[];
  try { keys = await snapshotKeys(storage); } catch { return []; }
  const out: SnapshotInfo[] = [];
  for (const k of keys) {
    const snap = await readSnapshot(storage, k.key);
    if (snap) out.push({ ...k, xp: xpOf(snap) });
  }
  return out;
}

/** The newest readable copy, or null when there is none. */
export async function latestSnapshot(storage: SnapshotStorage): Promise<SnapshotInfo | null> {
  return (await listSnapshots(storage))[0] ?? null;
}

/** Settings row copy: what the copy holds and when / why it was taken. */
export function describeSnapshot(info: SnapshotInfo, savedAtText: string): { title: string; subtitle: string } {
  return {
    title: info.xp !== null ? t('snapshot.titleXp', { xp: info.xp }) : t('snapshot.title'),
    subtitle: t(info.origin === 'restore' ? 'snapshot.subRestore' : 'snapshot.subReset', { when: savedAtText }),
  };
}
