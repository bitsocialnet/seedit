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

  it('names no directory for an address its block added that the account has unblocked since', () => {
    const next = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    expect(getBlockingDirectoryCode({ ...next, blockedAddresses: {} }, 'news-posting.bso')).toBeUndefined();
  });

  it("forgets a former recommendation the account unblocked on its own, so blocking it again is the account's own", () => {
    const blocked = reconcileBlockedDirectoryAccount(blockDirectoryAccount(account(), 'news', 'news-posting.bso'), 'news', 'news-daily.bso');
    const unblockedFormer = { ...blocked, blockedAddresses: { 'news-daily.bso': true } };
    const reconciled = reconcileBlockedDirectoryAccount(unblockedFormer, 'news', 'news-daily.bso');
    expect(reconciled.seeditBlockedDirectories).toEqual({ news: { addedAddresses: ['news-daily.bso'] } });
    const reblocked = { ...reconciled, blockedAddresses: { ...reconciled.blockedAddresses, 'news-posting.bso': true } };
    expect(unblockDirectoryAccount(reblocked, 'news').blockedAddresses).toEqual({ 'news-posting.bso': true });
  });

  it('forgets an address the account unblocked without knowing the current recommendation', () => {
    const blocked = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    const unblocked = reconcileBlockedDirectoryAccount({ ...blocked, blockedAddresses: {} }, 'news', undefined);
    expect(unblocked.seeditBlockedDirectories).toEqual({ news: { addedAddresses: [] } });
    const reblocked = { ...unblocked, blockedAddresses: { 'news-posting.bso': true } };
    expect(unblockDirectoryAccount(reblocked, 'news').blockedAddresses).toEqual({ 'news-posting.bso': true });
  });

  it('keeps a winner two blocked directories share blocked until both are unblocked', () => {
    const news = blockDirectoryAccount(account(), 'news', 'shared.bso');
    const both = blockDirectoryAccount(news, 'funny', 'shared.bso');
    expect(both.seeditBlockedDirectories).toEqual({ news: { addedAddresses: ['shared.bso'] }, funny: { addedAddresses: ['shared.bso'] } });
    const funnyOnly = unblockDirectoryAccount(both, 'news');
    expect(funnyOnly.blockedAddresses).toEqual({ 'shared.bso': true });
    expect(unblockDirectoryAccount(funnyOnly, 'funny').blockedAddresses).toEqual({});
  });

  it('leaves a winner the account blocked on its own out of the block', () => {
    const blocked = blockDirectoryAccount(account({ blockedAddresses: { 'mine.bso': true } }), 'news', 'mine.bso');
    expect(blocked.seeditBlockedDirectories).toEqual({ news: { addedAddresses: [] } });
    expect(unblockDirectoryAccount(blocked, 'news').blockedAddresses).toEqual({ 'mine.bso': true });
  });

  it('changes nothing while the recommendation is blocked and every address the block added still is', () => {
    const blocked = blockDirectoryAccount(account(), 'news', 'news-posting.bso');
    expect(reconcileBlockedDirectoryAccount(blocked, 'news', 'news-posting.bso')).toBe(blocked);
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
