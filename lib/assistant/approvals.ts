import type { PendingApproval } from "./agent";

/**
 * Holds a tool call that is waiting for the owner's decision.
 *
 * The state is small and short-lived: an approval that is not answered within
 * a few minutes is dropped, and each entry can be used exactly once. It lives
 * in this server process only — no part of a pending action is written to a
 * database or sent to the browser beyond the request the owner is answering.
 */
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 20;

interface Entry {
  pending: PendingApproval;
  createdAt: number;
}

const store = new Map<string, Entry>();

function prune(now: number): void {
  for (const [id, entry] of store) {
    if (now - entry.createdAt > TTL_MS) store.delete(id);
  }
}

export function rememberApproval(pending: PendingApproval, now = Date.now()): void {
  prune(now);

  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }

  store.set(pending.request.id, { pending, createdAt: now });
}

/** Reads and consumes one approval. A second attempt returns null. */
export function takeApproval(id: string, now = Date.now()): PendingApproval | null {
  prune(now);
  const entry = store.get(id);
  if (!entry) return null;
  store.delete(id);
  return entry.pending;
}

/** Test helper: forget everything that is waiting. */
export function clearApprovals(): void {
  store.clear();
}
