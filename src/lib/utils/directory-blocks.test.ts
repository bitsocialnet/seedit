import { describe, expect, it } from 'vitest';
import { blockDirectoryAccount, getBlockingDirectoryCode, isDirectoryBlocked, reconcileBlockedDirectoryAccount, unblockDirectoryAccount } from './directory-blocks';
import { hasStarterAccountStateChanged, type StarterAccount } from './starter-account';

const account = (fields: Partial<StarterAccount> = {}): StarterAccount => ({ id: 'account', subscriptions: [], ...fields });

describe('directory blocks', () => {
  it('blocks the directory and the community it recommends now', () => {
    const next = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    expect(isDirectoryBlocked(next, 'news')).toBe(true);
    expect(next.blockedAddresses).toEqual({ 'news-posting.bso': true });
    expect(next.seeditBlockedDirectories).toEqual({ news: { addedAddresses: ['news-posting.bso'] } });
  });

  it('names the blocked directory that blocked an address, and none for an address blocked on its own', () => {
    const next = blockDirectoryAccount(account({ blockedAddresses: { 'mine.bso': true } }), 'news', 'news-posting.bso');
    expect(getBlockingDirectoryCode(next, 'news-posting.bso')).toBe('news');
    expect(getBlockingDirectoryCode(next, 'mine.bso')).toBeUndefined();
    expect(getBlockingDirectoryCode(unblockDirectoryAccount(next, 'news'), 'news-posting.bso')).toBeUndefined();
  });

  it('blocks a directory whose recommendation is not known yet', () => {
    const next = blockDirectoryAccount(account(), 'news', undefined);
    expect(isDirectoryBlocked(next, 'news')).toBe(true);
    expect(next.blockedAddresses).toBeUndefined();
  });

  it('blocks each community the directory recommends later', () => {
    const blocked = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    const next = reconcileBlockedDirectoryAccount(blocked, 'news', 'news-daily.bso');
    expect(next.blockedAddresses).toEqual({ 'news-posting.bso': true, 'news-daily.bso': true });
    expect(next.seeditBlockedDirectories?.news?.addedAddresses).toEqual(['news-posting.bso', 'news-daily.bso']);
  });

  it('leaves a directory that is not blocked alone', () => {
    const current = account();
    expect(reconcileBlockedDirectoryAccount(current, 'news', 'news-posting.bso')).toBe(current);
  });

  it('blocks a recommendation unblocked elsewhere again without listing it twice', () => {
    const blocked = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    const unblockedElsewhere = { ...blocked, blockedAddresses: {} };
    const next = reconcileBlockedDirectoryAccount(unblockedElsewhere, 'news', 'news-posting.bso');
    expect(next.blockedAddresses).toEqual({ 'news-posting.bso': true });
    expect(next.seeditBlockedDirectories?.news?.addedAddresses).toEqual(['news-posting.bso']);
  });

  it('unblocks only the communities the directory block added', () => {
    const ownBlock = account({ blockedAddresses: { 'news-posting.bso': true, 'spam.bso': true } });
    const blocked = reconcileBlockedDirectoryAccount(blockDirectoryAccount(ownBlock, 'news', 'news-posting.bso'), 'news', 'news-daily.bso');
    const next = unblockDirectoryAccount(blocked, 'news');
    expect(isDirectoryBlocked(next, 'news')).toBe(false);
    expect(next.blockedAddresses).toEqual({ 'news-posting.bso': true, 'spam.bso': true });
  });

  it('counts as an account change, so the write is saved', () => {
    const current = account();
    expect(hasStarterAccountStateChanged(current, blockDirectoryAccount(current, 'news', 'news-posting.bso'))).toBe(true);
    expect(hasStarterAccountStateChanged(current, blockDirectoryAccount(current, 'news', undefined))).toBe(true);
    expect(hasStarterAccountStateChanged(current, { ...current, blockedAddresses: {} })).toBe(false);
  });
});
