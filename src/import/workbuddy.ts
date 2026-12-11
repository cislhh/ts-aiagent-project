import {
  parseWorkBuddySession,
  scanWorkBuddySessions,
  type WorkBuddyScanOptions,
  type WorkBuddySessionRef,
} from "../adapters/workbuddy/index.js";
import type { StoredSession, Store } from "../store/index.js";

export type ImportWorkBuddyOptions = WorkBuddyScanOptions & {
  store: Store;
  /** Required: only import explicitly selected sessions (no silent full sync). */
  externalIds: string[];
  importedAt?: string;
};

export type ImportWorkBuddyResult = {
  imported: StoredSession[];
  skipped: string[];
};

export function listWorkBuddyCandidates(
  options: WorkBuddyScanOptions = {},
): WorkBuddySessionRef[] {
  return scanWorkBuddySessions(options);
}

export function importWorkBuddySessions(
  options: ImportWorkBuddyOptions,
): ImportWorkBuddyResult {
  const { store, externalIds, importedAt, ...scanOptions } = options;
  if (externalIds.length === 0) {
    return { imported: [], skipped: [] };
  }

  const refs = scanWorkBuddySessions(scanOptions);
  const wanted = refs.filter((ref) => externalIds.includes(ref.externalId));
  const found = new Set(wanted.map((r) => r.externalId));
  const skipped = externalIds.filter((id) => !found.has(id));

  const imported: StoredSession[] = [];
  for (const ref of wanted) {
    const normalized = parseWorkBuddySession(ref, {
      importedAt: importedAt ?? new Date().toISOString(),
    });
    imported.push(store.upsert(normalized));
  }

  return { imported, skipped };
}
