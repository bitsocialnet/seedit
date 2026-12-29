// @vitest-environment jsdom

import '../test-utils/jsdom-storage';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isVisitTrackingEnabled, recordVisit, setVisitTracking } from './comment-visits';
import { retireCommunityPreferences } from './community-preferences';

const history = 'seedit:comment-visits:alice';
const read = () => JSON.parse(localStorage.getItem(history) ?? '[]');

describe('optional thread visit history', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('stores nothing before opt-in and clears only this account on opt-out', () => {
    expect(isVisitTrackingEnabled('alice')).toBe(false);
    expect(recordVisit('alice', 'post', 1)).toEqual([]);
    expect(localStorage.length).toBe(0);
    setVisitTracking('alice', true);
    setVisitTracking('bob', true);
    expect(recordVisit('alice', 'post', 2)).toEqual([]);
    expect(recordVisit('bob', 'post', 3)).toEqual([]);
    expect(recordVisit('alice', 'post', 64)).toEqual([2]);
    setVisitTracking('alice', false);
    expect(localStorage.getItem(history)).toBeNull();
    expect(recordVisit('bob', 'post', 65)).toEqual([3]);
  });

  it('retains three distinct times per thread and evicts the least recently visited of 100 threads', () => {
    setVisitTracking('alice', true);
    for (let i = 1; i <= 100; i++) recordVisit('alice', 'post' + i, i);
    expect(recordVisit('alice', 'post1', 101)).toEqual([1]);
    recordVisit('alice', 'post1', 101);
    recordVisit('alice', 'post1', 161);
    expect(recordVisit('alice', 'post1', 221)).toEqual([161, 101, 1]);
    recordVisit('alice', 'last', 222);
    const rows = read();
    expect(rows).toHaveLength(100);
    expect(rows.slice(0, 2)).toEqual([
      ['last', 222],
      ['post1', 221, 161, 101],
    ]);
    expect(rows).not.toContainEqual(['post2', 2]);
  });

  it('rejects malformed, future and duplicate visit times', () => {
    setVisitTracking('alice', true);
    localStorage.setItem(history, JSON.stringify([null, 'bogus', ['post', 1, -1, 0, '10', 300, 1, 6], ['post', 4]]));
    expect(recordVisit('alice', 'post', 100)).toEqual([6, 1]);
    expect(read()).toEqual([['post', 100, 6, 1]]);
  });

  it('forgets visit history and refuses stale records when the account is retired', () => {
    setVisitTracking('alice', true);
    recordVisit('alice', 'post', 2);
    const finish = retireCommunityPreferences('alice');
    expect(localStorage.getItem(history)).toBeNull();
    finish?.(false);
    expect(setVisitTracking('alice', true)).toBe(false);
    recordVisit('alice', 'post', 3);
    expect(localStorage.getItem(history)).toBeNull();
  });

  it('discards a write if another tab disables highlighting just before that write lands', () => {
    setVisitTracking('alice', true);
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce((key, value) => {
      setVisitTracking('alice', false);
      original.call(localStorage, key, value);
    });
    recordVisit('alice', 'post', 100);
    expect(isVisitTrackingEnabled('alice')).toBe(false);
    expect(localStorage.getItem(history)).toBeNull();
  });

  it('does not reintroduce a previous history when another tab opts out then back in during a visit', () => {
    setVisitTracking('alice', true);
    recordVisit('alice', 'old', 10);
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce((key, value) => {
      setVisitTracking('alice', false);
      setVisitTracking('alice', true);
      original.call(localStorage, key, value);
    });
    expect(recordVisit('alice', 'old', 71)).toEqual([]);
    expect(isVisitTrackingEnabled('alice')).toBe(true);
    expect(read()).toEqual([]);
    expect(recordVisit('alice', 'old', 72)).toEqual([]);
    expect(read()).toEqual([['old', 72]]);
  });

  it('reports failure when storage is entirely unavailable during opt-out', () => {
    setVisitTracking('alice', true);
    recordVisit('alice', 'post', 10);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(setVisitTracking('alice', false)).toBe(false);
  });

  it('reports an unsuccessful clear and does not restore stale visits after opting in again', () => {
    setVisitTracking('alice', true);
    recordVisit('alice', 'post', 10);
    const remove = Storage.prototype.removeItem;
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => {
      if (key === history) throw new Error('removal blocked');
      remove.call(localStorage, key);
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
      if (key === history) throw new Error('write blocked');
      set.call(localStorage, key, value);
    });
    expect(setVisitTracking('alice', false)).toBe(false);
    vi.restoreAllMocks();
    expect(setVisitTracking('alice', true)).toBe(true);
    expect(recordVisit('alice', 'post', 12)).toEqual([]);
  });
});
