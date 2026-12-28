import { preferenceKey, readPreference, readStoredPreference, writePreference } from './community-preferences';

const maxPosts = 100;
const maxVisits = 3;
type Visit = [string, ...number[]];

// An opt-out followed immediately by a new opt-in must invalidate both saved and in-flight visits.
export const visitSession = (id: string) => {
  const [state, session] = readPreference('highlight-comments', id);
  return state === 'enabled' ? (session ?? state) : undefined;
};
export const isVisitTrackingEnabled = (id: string) => Boolean(visitSession(id));

/** Serialize the read and write across tabs, including changes to the setting itself. */
export const withVisitLock = async (id: string, work: () => void | Promise<void>) =>
  globalThis.navigator?.locks?.request(preferenceKey('comment-visits', id), work) ?? work();

export const setVisitTracking = (id: string, enabled: boolean) => {
  if (enabled && isVisitTrackingEnabled(id)) return true;
  // Disable recording first. Never reuse history left behind by a failed clear when opting in again.
  const disabled = enabled || writePreference('highlight-comments', id, []) === true;
  if (writePreference('comment-visits', id, []) !== true || !disabled || readStoredPreference('comment-visits', id).length) return false;
  if (enabled) {
    const session = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
    if (writePreference('highlight-comments', id, ['enabled', session]) !== true) return false;
  }
  return isVisitTrackingEnabled(id) === enabled;
};

const readVisits = (id: string, now: number) => {
  const rows = new Map<string, number[]>();
  for (const row of readStoredPreference('comment-visits', id)) {
    if (!Array.isArray(row)) continue;
    const [post, ...visits] = row;
    if (typeof post !== 'string' || !post || rows.has(post)) continue;
    const times = visits.filter((v): v is number => Number.isSafeInteger(v) && v > 0 && v <= now);
    if (times.length) rows.set(post, [...new Set(times)].sort((a, b) => b - a).slice(0, maxVisits));
    if (rows.size === maxPosts) break;
  }
  return rows;
};

/** Only opt-in, visible, full threads reach here. Keep prior visits separate from this viewing. */
export const recordVisit = (id: string, cid: string, now = Math.floor(Date.now() / 1000)): number[] => {
  const session = visitSession(id);
  if (!cid || !session) return [];
  const rows = readVisits(id, now);
  const previous = rows.get(cid) ?? [];
  // All times under a minute display as “now”. A quick permalink round trip or refresh
  // should preserve the last comparison instead of filling the picker with identical visits.
  if (previous.length && now - previous[0] < 60) return previous.slice(1);
  rows.delete(cid);
  const current: Visit = [cid, ...[...new Set([now, ...previous])].slice(0, maxVisits)];
  const next = [current, ...Array.from(rows, ([post, times]) => [post, ...times])].slice(0, maxPosts);
  if (visitSession(id) !== session) return [];
  writePreference('comment-visits', id, next);
  if (visitSession(id) !== session) {
    writePreference('comment-visits', id, []);
    return [];
  }
  return previous;
};
