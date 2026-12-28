import { readPreference, readStoredPreference, writePreference } from './community-preferences';

const maxPosts = 100;
const maxVisits = 3;
type Visit = [string, ...number[]];

export const isVisitTrackingEnabled = (id: string) => readPreference('highlight-comments', id)[0] === 'enabled';

export const setVisitTracking = (id: string, enabled: boolean) => {
  if (enabled && isVisitTrackingEnabled(id)) return true;
  // Disable recording first. Never reuse history left behind by a failed clear when opting in again.
  if (!enabled) writePreference('highlight-comments', id, []);
  writePreference('comment-visits', id, []);
  if (readStoredPreference('comment-visits', id).length) return false;
  if (enabled) writePreference('highlight-comments', id, ['enabled']);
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
  if (!cid || !isVisitTrackingEnabled(id)) return [];
  const rows = readVisits(id, now);
  const previous = rows.get(cid) ?? [];
  rows.delete(cid);
  const current: Visit = [cid, ...[...new Set([now, ...previous])].slice(0, maxVisits)];
  const next = [current, ...Array.from(rows, ([post, times]) => [post, ...times])].slice(0, maxPosts);
  if (!isVisitTrackingEnabled(id)) return [];
  writePreference('comment-visits', id, next);
  if (!isVisitTrackingEnabled(id)) {
    writePreference('comment-visits', id, []);
    return [];
  }
  return previous;
};
