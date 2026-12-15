import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getShortTimeAgo } from './time-utils';

describe('getShortTimeAgo', () => {
  const now = 1_800_000_000;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now * 1000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts in the locale's short form, as reddit.com shows it", () => {
    expect(getShortTimeAgo(now - 10, 'en')).toBe('now');
    expect(getShortTimeAgo(now - 30 * 60, 'en')).toBe('30 min. ago');
    expect(getShortTimeAgo(now - 9 * 3600, 'en')).toBe('9 hr. ago');
    // counted, never "yesterday" or "last month"
    expect(getShortTimeAgo(now - 86400, 'en')).toBe('1 day ago');
    expect(getShortTimeAgo(now - 5 * 86400, 'en')).toBe('5 days ago');
    expect(getShortTimeAgo(now - 40 * 86400, 'en')).toBe('1 mo. ago');
    expect(getShortTimeAgo(now - 2 * 31104000, 'en')).toBe('2 yr. ago');
  });

  it('says nothing for a missing time', () => {
    expect(getShortTimeAgo(undefined, 'en')).toBe('-');
  });
});
