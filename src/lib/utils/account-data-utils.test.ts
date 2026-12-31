import { describe, expect, it } from 'vitest';
import { applyAccountEdits, getAccountBackupData, getEditableAccountData } from './account-data-utils';

describe('getEditableAccountData', () => {
  it('omits runtime-only account and author fields without mutating the source', () => {
    const avatar = { url: 'https://example.com/avatar.png' };
    const account = {
      name: 'Account 1',
      author: { address: '12D3KooWExample', shortAddress: '12D3...mple', avatar },
      pkc: { state: 'ready' },
      pkcReactOptions: { cache: true },
      karma: { postScore: 2, replyScore: 3 },
      unreadNotificationCount: 4,
      pkcOptions: { httpRoutersOptions: ['https://routing.example'] },
    };

    expect(getEditableAccountData(account)).toEqual({
      name: 'Account 1',
      author: { address: '12D3KooWExample', shortAddress: '12D3...mple' },
      pkcOptions: { httpRoutersOptions: ['https://routing.example'] },
    });
    expect(account.author.avatar).toBe(avatar);
  });

  it('omits calculated karma from backups, editor drafts and saves across communities', () => {
    const account = {
      id: 'active',
      karma: { postScore: 2, replyScore: -1 },
      karmaByCommunity: { 'one.bso': { postScore: 2 }, 'two.bso': { replyScore: -1 } },
      ethWalletDerivation: 'hkdf-v1',
    };
    const editable = { id: account.id, ethWalletDerivation: 'hkdf-v1' };
    expect(getEditableAccountData(account)).toEqual(editable);
    expect(getAccountBackupData(account)).toEqual(editable);
    expect(applyAccountEdits(account, { ...account, karma: { postScore: 100 } })).toEqual(editable);
  });

  it('returns empty editable data when no account is loaded', () => {
    expect(getEditableAccountData(undefined)).toEqual({});
  });
});

it('keeps community recovery keys without exporting a live provider session', () => {
  const communities = { board: { forgeRpcUrl: 'wss://hosting.example', anchorPrivateKey: 'board-key' } };
  const forgeHosting = { communities, authKeys: { 'wss://hosting.example': 'active-token' }, signedIn: { email: 'private@example.org' } };
  const portable = getAccountBackupData({ forgeHosting });
  expect(getEditableAccountData({ forgeHosting })).not.toHaveProperty('forgeHosting');
  expect(portable.forgeHosting).toEqual({ communities });
  expect(forgeHosting.authKeys['wss://hosting.example']).toBe('active-token');
});

it('preserves session state at save time and rejects session injection or identity changes', () => {
  const current = { id: 'active', signer: { address: 'key', privateKey: 'local' }, forgeHosting: { authKeys: { host: 'new-token' } } };
  const draft = { ...getEditableAccountData(current), name: 'New name', forgeHosting: { authKeys: { host: 'injected' } } };
  expect(applyAccountEdits(current, draft)).toEqual({ ...current, name: 'New name' });
  expect(applyAccountEdits({ ...current, forgeHosting: undefined }, draft)).not.toHaveProperty('forgeHosting');
  expect(() => applyAccountEdits(current, { ...draft, id: 'other' })).toThrow();
  expect(() => applyAccountEdits(current, { ...draft, signer: { address: 'key', privateKey: 'other' } })).toThrow();
});

it('keeps a local device bound to its original signer when account JSON is edited', () => {
  const signer = { type: 'ed25519', address: 'original', publicKey: 'public', privateKey: 'local' };
  const current = { id: 'active', signer };
  expect(applyAccountEdits(current, { ...current, name: 'Updated' })).toEqual({ ...current, name: 'Updated' });
  for (const field of Object.keys(signer)) {
    expect(() => applyAccountEdits(current, { ...current, signer: { ...signer, [field]: 'other' } })).toThrow('Use the account key import');
  }
  expect(() => applyAccountEdits(current, { id: current.id })).toThrow('Use the account key import');
});
