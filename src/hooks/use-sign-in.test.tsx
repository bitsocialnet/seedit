// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type TestAccount = Record<string, any>;

const testState = vi.hoisted(() => ({
  accounts: {} as Record<string, TestAccount>,
  activeAccountId: undefined as string | undefined,
  rejectWriteTo: undefined as string | undefined,
  discoverAccountService: vi.fn(),
  exportFile: vi.fn(),
  forget: vi.fn(),
  changeForgeCredentials: vi.fn(),
  deleteForgeAccount: vi.fn(),
  verifyForgeAccount: vi.fn(),
  signUpOnForge: vi.fn(),
  logInOnForge: vi.fn(),
  logOutOnForge: vi.fn(),
  createProfileOnForge: vi.fn(),
  connectToForge: vi.fn(),
  openForgeCommunity: vi.fn(),
  getTurnstileToken: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => (testState.activeAccountId ? testState.accounts[testState.activeAccountId] : undefined),
  setAccount: vi.fn(async (account: TestAccount) => {
    if (account.id === testState.rejectWriteTo) throw new Error('write failed');
    testState.accounts[account.id] = account;
  }),
  getEthWalletFromPkcPrivateKey: vi.fn(async () => ({ address: '0xrestored' })),
  importAccount: vi.fn(async (json: string) => {
    const id = `account-${Object.keys(testState.accounts).length + 1}`;
    testState.accounts[id] = { ...JSON.parse(json).account, id };
  }),
  createAccount: vi.fn(async () => {
    const id = `account-${Object.keys(testState.accounts).length + 1}`;
    testState.accounts[id] = { id, name: `Account ${id}`, signer: { address: `12D3KooW${id}`, privateKey: `${id}-key` }, author: { address: `12D3KooW${id}` } };
  }),
  setActiveAccount: vi.fn(async (name: string) => {
    testState.activeAccountId = Object.values(testState.accounts).find((account) => account.name === name)?.id;
  }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ accounts: testState.accounts, activeAccountId: testState.activeAccountId }) },
}));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn() }));
vi.mock('../lib/forge-account', async () => ({
  ...(await vi.importActual<typeof import('../lib/forge-account')>('../lib/forge-account')),
  discoverAccountService: testState.discoverAccountService,
  changeForgeCredentials: testState.changeForgeCredentials,
  deleteForgeAccount: testState.deleteForgeAccount,
  verifyForgeAccount: testState.verifyForgeAccount,
  signUpOnForge: testState.signUpOnForge,
  logInOnForge: testState.logInOnForge,
  logOutOnForge: testState.logOutOnForge,
}));
vi.mock('../lib/forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('../lib/forge-hosting')>('../lib/forge-hosting')),
  getForgeRpcUrl: () => 'wss://host.example',
  connectToForge: testState.connectToForge,
  openForgeCommunity: testState.openForgeCommunity,
}));
vi.mock('../lib/utils/starter-account-persistence', () => ({ deleteAccountAfterStarterWrites: testState.forget }));
vi.mock('../lib/utils/file-export-utils', () => ({ exportFile: testState.exportFile }));
vi.mock('../lib/media-hosting', () => ({ getTurnstileToken: testState.getTurnstileToken }));
vi.mock('./use-forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('./use-forge-hosting')>('./use-forge-hosting')),
  createProfileOnForge: testState.createProfileOnForge,
}));

import { getGoldHolderAddress, isLegacyWalletAccount } from '../lib/gold-holder';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import {
  changeCredentials,
  continueWithoutEmail,
  downloadAccountKey,
  forgetLocalAccount,
  importAccountKey,
  KeyConflict,
  logIn,
  logOut,
  removeServiceAccount,
  signUp,
  useRequireSignIn,
  useSignIn,
} from './use-sign-in';

const HOST = 'wss://host.example';
const service = { host: 'host.example', api: 'https://host.example/bitsocial-account/v1', node: HOST };
const signedInHosting = { authKeys: { [HOST]: 'fk_app' }, communities: {}, signedIn: { service, email: 'me@example.com', signedInAt: 1 } };

const hiddenAccount = (id: string, extra: TestAccount = {}): TestAccount => ({
  id,
  name: `Account ${id}`,
  signer: { address: `12D3KooW${id}`, privateKey: `${id}-key` },
  author: { address: `12D3KooW${id}` },
  ...extra,
});

beforeEach(() => {
  for (const mock of Object.values(testState)) if (typeof mock === 'function' && 'mockReset' in mock) mock.mockReset();
  testState.discoverAccountService.mockResolvedValue(service);
  testState.logOutOnForge.mockResolvedValue(undefined);
  testState.accounts = { 'account-1': hiddenAccount('account-1') };
  testState.activeAccountId = 'account-1';
  testState.rejectWriteTo = undefined;
  useSignInModalStore.setState({ mode: undefined });
});

afterEach(() => vi.unstubAllEnvs());

describe('signUp', () => {
  it("adopts this device's account key, keeps the credential, sets the display name and creates the profile", async () => {
    testState.accounts['account-1'].signerSeedExposed = false;
    const challengedService = { ...service, antispam: { type: 'turnstile', sitekey: 'site-key' } };
    testState.discoverAccountService.mockResolvedValue(challengedService);
    testState.getTurnstileToken.mockResolvedValue('turnstile-token');
    testState.signUpOnForge.mockResolvedValue({ authKey: 'fk_app' });
    testState.createProfileOnForge.mockResolvedValue(undefined);

    await expect(signUp({ email: ' Me@Example.com', password: 'correct horse', displayName: 'Me' })).resolves.toEqual({});

    expect(testState.getTurnstileToken).toHaveBeenCalledWith('site-key', 'signup');
    expect(testState.signUpOnForge).toHaveBeenCalledWith({
      service: challengedService,
      email: 'me@example.com',
      password: 'correct horse',
      accountPrivateKey: 'account-1-key',
      turnstileToken: 'turnstile-token',
    });
    const account = testState.accounts['account-1'];
    expect(account.forgeHosting).toMatchObject({ authKeys: { [HOST]: 'fk_app' }, signedIn: { service, email: 'me@example.com' } });
    expect(account.signerSeedExposed).toBe(false);
    expect(account.author.displayName).toBe('Me');
    expect(testState.createProfileOnForge).toHaveBeenCalledWith(HOST, 'account-1', 'Me');
  });

  it('stays signed up when the profile could not be created, and says why', async () => {
    testState.signUpOnForge.mockResolvedValue({ authKey: 'fk_app' });
    testState.createProfileOnForge.mockRejectedValue(new Error('Community limit reached'));

    await expect(signUp({ email: 'me@example.com', password: 'correct horse', displayName: 'Me' })).resolves.toEqual({ profileError: 'Community limit reached' });
    expect(testState.getTurnstileToken).not.toHaveBeenCalled();
    expect(testState.accounts['account-1'].forgeHosting.signedIn).toMatchObject({ email: 'me@example.com' });
  });

  it('refuses a second sign-up from a signed-in account', async () => {
    testState.accounts['account-1'].forgeHosting = signedInHosting;
    await expect(signUp({ email: 'me@example.com', password: 'correct horse', displayName: 'Me' })).rejects.toThrow('already logged in');
    expect(testState.signUpOnForge).not.toHaveBeenCalled();
  });
});

describe('continueWithoutEmail', () => {
  it("names this device's account and lets it post without contacting a service", async () => {
    testState.accounts['account-1'].forgeHosting = { browsingGuest: true };
    await continueWithoutEmail('Me');
    const account = testState.accounts['account-1'];
    expect(account.author.displayName).toBe('Me');
    expect(account.signer.privateKey).toBe('account-1-key');
    expect(account.forgeHosting).toMatchObject({ deviceOnly: true });
    // Not a restored key: signing up later has to create its profile.
    expect(account.forgeHosting.imported).toBeUndefined();
    expect(account.forgeHosting.browsingGuest).toBeUndefined();
    expect(testState.discoverAccountService).not.toHaveBeenCalled();
  });

  it('creates the profile when its owner signs up later', async () => {
    await continueWithoutEmail('Me');
    testState.signUpOnForge.mockResolvedValue({ authKey: 'fk_app' });
    await signUp({ email: 'me@example.com', password: 'correct horse battery', displayName: 'Me' });
    expect(testState.createProfileOnForge).toHaveBeenCalledWith(HOST, 'account-1', 'Me');
    expect(testState.accounts['account-1'].forgeHosting.deviceOnly).toBeUndefined();
  });

  it('is the identity to go back to after logging out of another account', async () => {
    await continueWithoutEmail('Me');
    testState.accounts.other = hiddenAccount('other', { forgeHosting: signedInHosting });
    testState.activeAccountId = 'other';
    await logOut();
    expect(testState.activeAccountId).toBe('account-1');
    expect(testState.accounts['account-1'].forgeHosting).toMatchObject({ deviceOnly: true });
  });

  it('leaves a restored key that log-out can still switch away from', async () => {
    testState.accounts['account-1'].forgeHosting = { imported: true };
    testState.accounts.guest = hiddenAccount('guest', { forgeHosting: { browsingGuest: true } });
    await continueWithoutEmail('Me');
    expect(testState.accounts['account-1'].forgeHosting).toMatchObject({ imported: true });
    expect(testState.accounts['account-1'].forgeHosting.deviceOnly).toBeUndefined();
    await logOut();
    expect(testState.activeAccountId).toBe('guest');
  });

  it('refuses a signed-in account', async () => {
    testState.accounts['account-1'].forgeHosting = signedInHosting;
    await expect(continueWithoutEmail('Me')).rejects.toThrow('already logged in');
    expect(testState.accounts['account-1'].forgeHosting).toBe(signedInHosting);
  });
});

describe('logIn', () => {
  it("switches to the account's own key, saved as a new hidden account, and restores the display name from the profile", async () => {
    const signer = { address: '12D3KooWOther', privateKey: 'other-key', type: 'ed25519' };
    testState.accounts['account-1'].pkc = { createSigner: vi.fn(async () => signer) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_app', privateKey: 'other-key' });
    const destroy = vi.fn(async () => {});
    const pkc = { destroy, communities: [{ publicKey: signer.address }, { publicKey: 'another-board' }] };
    testState.connectToForge.mockResolvedValue({ pkc, challenges: {} });
    testState.openForgeCommunity.mockResolvedValue({
      title: ' Other ',
      address: signer.address,
      anchor: { publicKey: signer.address },
      signer: { address: 'minter' },
      roles: { [signer.address]: { role: 'owner' } },
      suggested: { uiType: 'author' },
      started: true,
      publishAnchorRecord: vi.fn(),
    });

    await logIn({ email: 'Me@Example.com', password: 'correct horse' });

    expect(testState.accounts['account-1'].pkc.createSigner).toHaveBeenCalledWith({ privateKey: 'other-key', type: 'ed25519' });
    expect(testState.activeAccountId).toBe('account-2');
    const account = testState.accounts['account-2'];
    expect(account.signer).toEqual(signer);
    expect(account.author.wallets.eth.address).toBe('0xrestored');
    expect(account).toMatchObject({ ethWalletDerivation: 'hkdf-v1', signerSeedExposed: true });
    await vi.waitFor(() => expect(testState.accounts['account-2'].author.displayName).toBe('Other'));
    expect(testState.accounts['account-2'].forgeHosting.communities).toEqual({ 'another-board': { forgeRpcUrl: HOST } });
    expect(account.author.address).toBe('12D3KooWOther');
    expect(testState.accounts['account-2'].forgeHosting).toMatchObject({
      authKeys: { [HOST]: 'fk_app' },
      signedIn: { service, email: 'me@example.com' },
      profile: { forgeRpcUrl: HOST, address: '12D3KooWOther' },
    });
    // the device's earlier account is untouched
    expect(testState.accounts['account-1'].forgeHosting).toEqual({ authKeys: {}, communities: {}, earlierIdentity: true });
    expect(testState.connectToForge).toHaveBeenCalledWith(HOST, 'fk_app');
    expect(testState.openForgeCommunity).toHaveBeenCalledWith(pkc, '12D3KooWOther');
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce());
  });

  it('returns to the account that logged out on this device, keeping its profile and name', async () => {
    const profile = { forgeRpcUrl: HOST, address: '12D3KooWaccount-2', createdAt: 1 };
    testState.accounts['account-2'] = hiddenAccount('account-2', {
      author: { address: '12D3KooWaccount-2', displayName: 'Me' },
      forgeHosting: { authKeys: {}, communities: {}, profile },
    });
    testState.accounts['account-1'].pkc = { createSigner: vi.fn(async () => ({ address: '12D3KooWaccount-2', privateKey: 'account-2-key' })) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_new', privateKey: 'account-2-key' });

    await logIn({ email: 'me@example.com', password: 'correct horse' });

    expect(Object.keys(testState.accounts)).toEqual(['account-1', 'account-2']);
    expect(testState.activeAccountId).toBe('account-2');
    expect(testState.accounts['account-2'].forgeHosting).toMatchObject({ authKeys: { [HOST]: 'fk_new' }, profile });
    expect(testState.connectToForge).toHaveBeenCalledWith(HOST, 'fk_new');
  });

  it.each([
    { ethWalletDerivation: 'legacy', signerSeedExposed: true, address: '0xlegacy' },
    { ethWalletDerivation: 'hkdf-v1', signerSeedExposed: true, address: '0xrotated' },
    { ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false, address: '0xexternal' },
  ])('keeps the saved wallet $address when logging in with an existing key', async ({ ethWalletDerivation, signerSeedExposed, address }) => {
    const author = { address: '12D3KooWaccount-2', displayName: 'Me', wallets: { eth: { address, signature: { signature: 'existing-proof' } } } };
    const target = hiddenAccount('account-2', { author, ethWalletDerivation, signerSeedExposed });
    testState.accounts[target.id] = target;
    testState.accounts['account-1'].pkc = { createSigner: async () => target.signer };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_app', privateKey: target.signer.privateKey });

    await logIn({ email: 'me@example.com', password: 'correct horse' });

    expect(testState.accounts[target.id]).toMatchObject({ author, ethWalletDerivation, signerSeedExposed: true });
    expect(testState.accounts['account-1'].signerSeedExposed).toBeUndefined();
  });

  it('clears a stopped profile marker after confirming its state so the owner can restart it', async () => {
    const address = '12D3KooWaccount-1';
    const account = testState.accounts['account-1'];
    account.pkc = { createSigner: async () => account.signer };
    account.forgeHosting = { authKeys: {}, communities: {}, profile: { address, forgeRpcUrl: HOST, createdAt: 1 } };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_returning', privateKey: account.signer.privateKey });
    const destroy = vi.fn(async () => {});
    testState.connectToForge.mockResolvedValue({ pkc: { destroy, communities: [] } });
    testState.openForgeCommunity.mockResolvedValue({
      address,
      started: false,
      anchor: { publicKey: address },
      suggested: { uiType: 'author' },
      roles: { [address]: { role: 'owner' } },
      signer: { address: 'minter' },
      publishAnchorRecord: vi.fn(),
    });
    await logIn({ email: 'me@example.com', password: 'correct horse' });
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce());
    expect(testState.accounts['account-1'].forgeHosting.profile).toBeUndefined();
  });

  it('does not invent a profile after a failed signup or sign someone into a different community', async () => {
    testState.accounts['account-1'].pkc = { createSigner: async () => ({ address: '12D3KooWOther', privateKey: 'other-key' }) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_other', privateKey: 'other-key' });
    const destroy = vi.fn(async () => {});
    testState.connectToForge.mockResolvedValue({ pkc: { destroy, communities: [] } });
    testState.openForgeCommunity.mockResolvedValue({ address: '12D3KooWOther', title: 'Untrusted' });
    await logIn({ email: 'me@example.com', password: 'correct horse' });
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce());
    expect(testState.accounts['account-2'].forgeHosting.profile).toBeUndefined();
    expect(testState.accounts['account-2'].author.displayName).toBeUndefined();
  });
});

describe('logOut', () => {
  it('revokes the credential, forgets it, and browses on with an account nobody is signed in to', async () => {
    testState.accounts['account-1'].forgeHosting = { ...signedInHosting, authKeys: { ...signedInHosting.authKeys, 'wss://other.example': 'other-key' } };
    testState.accounts['account-2'] = hiddenAccount('account-2');
    testState.logOutOnForge.mockResolvedValue(undefined);

    await logOut();

    expect(testState.logOutOnForge).toHaveBeenCalledWith(service, 'fk_app');
    expect(testState.accounts['account-1'].forgeHosting).toEqual({ authKeys: { 'wss://other.example': 'other-key' }, communities: {} });
    expect(testState.activeAccountId).toBe('account-3');
  });

  it('reuses a marked browsing account without selecting a previously registered key', async () => {
    testState.accounts['account-1'].forgeHosting = signedInHosting;
    testState.accounts['account-2'] = hiddenAccount('account-2');
    testState.logOutOnForge.mockResolvedValue(undefined);
    await logOut();
    expect(testState.activeAccountId).toBe('account-3');
    testState.activeAccountId = 'account-1';
    testState.accounts['account-1'].forgeHosting = signedInHosting;
    await logOut();
    expect(testState.activeAccountId).toBe('account-3');
    expect(Object.keys(testState.accounts)).toHaveLength(3);
  });

  it('goes back to the identity this device used before, which still has to sign up before posting', async () => {
    testState.accounts['account-1'].author.displayName = 'Before accounts';
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_app', privateKey: 'restored-key' });
    testState.accounts['account-1'].pkc = { createSigner: async () => ({ address: '12D3KooWrestored', privateKey: 'restored-key' }) };
    await logIn({ email: 'me@example.com', password: 'correct horse' });
    expect(testState.activeAccountId).toBe('account-2');

    await logOut();

    expect(testState.activeAccountId).toBe('account-1');
    expect(testState.accounts['account-1'].author.displayName).toBe('Before accounts');
    expect(testState.accounts['account-1'].forgeHosting.deviceOnly).toBeUndefined();
    expect(Object.keys(testState.accounts)).toHaveLength(2);
  });

  it('does not go back to an earlier identity once it has signed up and logged out itself', async () => {
    testState.accounts['account-1'].pkc = { createSigner: async () => ({ address: '12D3KooWrestored', privateKey: 'restored-key' }) };
    await importAccountKey('A'.repeat(43));
    await logOut();
    expect(testState.activeAccountId).toBe('account-1');
    testState.signUpOnForge.mockResolvedValue({ authKey: 'fk_app' });
    await signUp({ email: 'me@example.com', password: 'correct horse', displayName: 'Me' });
    await logOut();
    const guest = testState.activeAccountId;
    expect(guest).not.toBe('account-1');
    testState.accounts[guest as string].pkc = testState.accounts['account-1'].pkc;
    await importAccountKey('A'.repeat(43));
    await logOut();
    expect(testState.activeAccountId).toBe(guest);
  });

  it('logs out even when the host cannot be reached, creating a fresh hidden account if there is no other', async () => {
    testState.accounts['account-1'].forgeHosting = signedInHosting;
    testState.logOutOnForge.mockRejectedValue(new Error('offline'));

    await logOut();

    expect(testState.accounts['account-1'].forgeHosting.signedIn).toBeUndefined();
    expect(testState.activeAccountId).toBe('account-2');
  });
});

describe('useSignIn and useRequireSignIn', () => {
  let root: Root;
  let container: HTMLDivElement;
  let latest: { signIn: ReturnType<typeof useSignIn>; requireSignIn: ReturnType<typeof useRequireSignIn> };
  const Probe = () => {
    latest = { signIn: useSignIn(), requireSignIn: useRequireSignIn() };
    return null;
  };

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('opens sign-up instead of letting a signed-out account publish', async () => {
    await act(async () => root.render(createElement(Probe)));
    expect(latest.signIn).toMatchObject({ available: true, signedIn: false });
    expect(latest.requireSignIn()).toBe(false);
    expect(useSignInModalStore.getState().mode).toBe('signup');
  });

  it('lets a signed-in account publish and names its profile', async () => {
    testState.accounts['account-1'].forgeHosting = { ...signedInHosting, profile: { forgeRpcUrl: HOST, address: '12D3KooWaccount-1', createdAt: 1 } };
    await act(async () => root.render(createElement(Probe)));
    expect(latest.signIn).toMatchObject({ available: true, signedIn: true, email: 'me@example.com', profileAddress: '12D3KooWaccount-1' });
    expect(latest.requireSignIn()).toBe(true);
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('does not gate publishing for someone using their own node', async () => {
    testState.accounts['account-1'].pkcOptions = { pkcRpcClientsOptions: ['ws://127.0.0.1:9138'] };
    await act(async () => root.render(createElement(Probe)));
    expect(latest.signIn.available).toBe(false);
    expect(latest.requireSignIn()).toBe(true);
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });
});

describe('BSIP-26 services', () => {
  it('forgets the local data only after switching away, with no account deletion at the service', async () => {
    const account = testState.accounts['account-1'];
    account.forgeHosting = signedInHosting;
    testState.forget.mockImplementation(async () => expect(testState.activeAccountId).not.toBe(account.id));
    await forgetLocalAccount();
    expect(testState.forget).toHaveBeenCalledWith(account.name);
    expect(testState.logOutOnForge).toHaveBeenCalledWith(service, 'fk_app');
    expect(testState.deleteForgeAccount).not.toHaveBeenCalled();
  });
  const request = { email: 'me@example.com', password: 'eight chars' };
  it('supports a service without hosting and keeps its token away from RPC', async () => {
    const custom = { host: 'custom.org', api: 'https://api.custom.org/accounts' };
    testState.discoverAccountService.mockResolvedValue(custom);
    testState.signUpOnForge.mockResolvedValue({ authKey: 'no-rpc' });
    await signUp({ ...request, host: 'custom.org', displayName: 'Me' });
    expect(testState.discoverAccountService).toHaveBeenCalledWith('custom.org');
    expect(testState.createProfileOnForge).not.toHaveBeenCalled();
    expect(testState.accounts['account-1'].forgeHosting.signedIn.service).toEqual(custom);
    testState.discoverAccountService.mockResolvedValue(service);
    await logOut();
    expect(testState.logOutOnForge).toHaveBeenCalledWith(custom, 'no-rpc');
  });
  it('cleans up a deleted provider account on retry but never on an authentication failure', async () => {
    const account = testState.accounts['account-1'];
    account.forgeHosting = { ...signedInHosting, bindings: [{ host: service.host, email: request.email }] };
    testState.deleteForgeAccount.mockRejectedValueOnce({ code: 'invalid_mfa' }).mockRejectedValueOnce({ code: 'no_account' });
    await expect(removeServiceAccount('000000')).rejects.toMatchObject({ code: 'invalid_mfa' });
    expect(testState.accounts[account.id].forgeHosting.signedIn).toBeDefined();
    await removeServiceAccount();
    const saved = testState.accounts[account.id];
    expect(saved.forgeHosting.signedIn).toBeUndefined();
    expect(saved.forgeHosting.authKeys[HOST]).toBeUndefined();
    expect(saved.forgeHosting.bindings).toEqual([]);
    expect(saved.signer).toEqual(account.signer);
  });
  it('changes credentials only after verification and deletes only the bound service account', async () => {
    const account = testState.accounts['account-1'];
    account.forgeHosting = signedInHosting;
    testState.changeForgeCredentials.mockRejectedValue({ code: 'email_unverified' });
    testState.verifyForgeAccount.mockResolvedValue({ authKey: 'new-token' });
    const next = { email: 'new@example.com', password: 'new password' };
    const { verify } = await changeCredentials({ ...next, host: 'other.example', mfaCode: '001234' });
    expect(testState.changeForgeCredentials).toHaveBeenCalledWith({ ...next, service, mfaCode: '001234', accountPrivateKey: account.signer.privateKey });
    expect(testState.accounts['account-1'].forgeHosting).toEqual(signedInHosting);
    await verify?.('Ab01cdEF');
    expect(testState.verifyForgeAccount).toHaveBeenCalledWith({ ...next, service, accountPrivateKey: account.signer.privateKey, code: 'Ab01cdEF' });
    expect(testState.accounts['account-1'].forgeHosting).toMatchObject({ signedIn: { email: next.email, service }, authKeys: { [HOST]: 'new-token' } });
    expect(JSON.stringify(testState.accounts['account-1'].forgeHosting)).not.toContain('001234');
    await removeServiceAccount('abcd-4321');
    expect(testState.deleteForgeAccount).toHaveBeenCalledWith(service, account.signer.privateKey, 'abcd-4321');
    expect(testState.accounts['account-1'].forgeHosting.authKeys).toEqual({});
    expect(testState.accounts['account-1'].signer).toEqual(account.signer);
  });
  it('does not automatically move a profile or publish at sequence zero on signup with an imported key', async () => {
    testState.accounts['account-1'].forgeHosting = { imported: true };
    testState.signUpOnForge.mockResolvedValue({ authKey: 'verified' });
    await signUp({ ...request, displayName: 'Reader' });
    expect(testState.accounts['account-1'].forgeHosting.signedIn.email).toBe(request.email);
    expect(testState.createProfileOnForge).not.toHaveBeenCalled();
  });
  it('allows a fresh signup after another guest abandoned verification, retaining that guest key', async () => {
    testState.accounts.abandoned = hiddenAccount('abandoned', { forgeHosting: { pending: { host: service.host, email: request.email } } });
    testState.signUpOnForge.mockResolvedValue({ authKey: 'verified' });
    await signUp({ ...request, displayName: 'Reader' });
    expect(testState.signUpOnForge).toHaveBeenCalledWith(expect.objectContaining({ accountPrivateKey: 'account-1-key' }));
    expect(testState.accounts.abandoned.signer.privateKey).toBe('abandoned-key');
    expect(testState.accounts.abandoned.forgeHosting.pending).toBeUndefined();
  });
  it('still protects a confirmed binding on a different account', async () => {
    testState.accounts.registered = hiddenAccount('registered', { forgeHosting: { bindings: [{ host: service.host, email: request.email }] } });
    await expect(signUp({ ...request, displayName: 'Reader' })).rejects.toMatchObject({ code: 'email_taken' });
    expect(testState.signUpOnForge).not.toHaveBeenCalled();
  });
  it('resends and verifies a signup using the original signer and password', async () => {
    testState.signUpOnForge.mockRejectedValue({ code: 'email_unverified' });
    testState.verifyForgeAccount.mockRejectedValueOnce({ code: 'invalid_code' }).mockResolvedValueOnce({ authKey: 'verified' });
    const registration = { ...request, displayName: 'Reader' };
    await signUp(registration);
    const { verify } = await signUp(registration);
    for (const [args] of testState.signUpOnForge.mock.calls) expect(args.accountPrivateKey).toBe('account-1-key');
    await expect(verify?.('wrong001')).rejects.toMatchObject({ code: 'invalid_code' });
    await verify?.('valid002');
    expect(testState.verifyForgeAccount).toHaveBeenLastCalledWith({ ...request, service, accountPrivateKey: 'account-1-key', code: 'valid002' });
    expect(testState.accounts['account-1'].forgeHosting.pending).toBeUndefined();
    expect(testState.accounts['account-1'].signer.privateKey).toBe('account-1-key');
  });
  it('persists no session or secrets before signup verification and rejects a changed active account', async () => {
    testState.signUpOnForge.mockRejectedValue({ code: 'email_unverified' });
    const { verify } = await signUp({ ...request, displayName: 'Test' });
    expect(testState.accounts['account-1'].forgeHosting).toEqual({ authKeys: {}, communities: {}, pending: { host: service.host, email: request.email } });
    expect(testState.createProfileOnForge).not.toHaveBeenCalled();
    testState.activeAccountId = undefined;
    await expect(verify?.('Ab01cdEF')).rejects.toThrow('changed');
    expect(testState.verifyForgeAccount).not.toHaveBeenCalled();
  });
  it('preserves the prior binding when the replacement session cannot be saved', async () => {
    const old = testState.accounts['account-1'];
    const binding = { host: service.host, email: request.email };
    old.forgeHosting = { bindings: [binding] };
    old.pkc = { createSigner: async () => ({ address: 'other', privateKey: 'other-key' }) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'new-session', privateKey: 'other-key' });
    testState.rejectWriteTo = 'account-2';
    await expect(logIn({ ...request, acceptedKeyChange: new KeyConflict(old.id, 'other', service.host, request.email) })).rejects.toThrow('write failed');
    expect(testState.activeAccountId).toBe(old.id);
    expect(testState.accounts[old.id].forgeHosting.bindings).toEqual([binding]);
    expect(testState.logOutOnForge).toHaveBeenCalledWith(service, 'new-session');
  });

  it('keeps the saved session valid when cleaning up the stale binding fails', async () => {
    const old = testState.accounts['account-1'];
    old.forgeHosting = { bindings: [{ host: service.host, email: request.email }] };
    old.pkc = { createSigner: async () => ({ address: 'other', privateKey: 'other-key' }) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'new-session', privateKey: 'other-key' });
    testState.rejectWriteTo = old.id;
    await logIn({ ...request, acceptedKeyChange: new KeyConflict(old.id, 'other', service.host, request.email) });
    expect(testState.activeAccountId).toBe('account-2');
    expect(testState.accounts['account-2'].forgeHosting.authKeys[HOST]).toBe('new-session');
    expect(testState.logOutOnForge).not.toHaveBeenCalled();
  });

  it('keeps the old key exportable on conflict and revokes the unaccepted login', async () => {
    const old = testState.accounts['account-1'];
    const key = 'A'.repeat(43);
    old.signer.privateKey = key + '=';
    const binding = { host: service.host, email: request.email };
    const otherHost = { host: 'second.example', email: request.email };
    old.forgeHosting = { bindings: [binding, otherHost] };
    old.pkc = { createSigner: async () => ({ address: 'other', privateKey: 'other-key' }) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'unaccepted', privateKey: 'other-key' });
    await expect(logIn(request)).rejects.toBeInstanceOf(KeyConflict);
    expect(testState.activeAccountId).toBe(old.id);
    expect(testState.logOutOnForge).toHaveBeenCalledWith(service, 'unaccepted');
    old.pkc = { createSigner: async () => ({ address: 'unexpected', privateKey: 'unexpected-key' }) };
    await expect(logIn({ ...request, acceptedKeyChange: new KeyConflict(old.id, 'other', service.host, request.email) })).rejects.toBeInstanceOf(KeyConflict);
    expect(testState.activeAccountId).toBe(old.id);
    old.pkc = { createSigner: async () => ({ address: 'other', privateKey: 'other-key' }) };
    await downloadAccountKey(old.id);
    expect(testState.exportFile).toHaveBeenCalledWith(expect.objectContaining({ content: key }));
    await logIn({ ...request, acceptedKeyChange: new KeyConflict(old.id, 'other', service.host, request.email) });
    expect(testState.accounts[old.id].signer.privateKey).toBe(key + '=');
    const replacement = testState.activeAccountId;
    expect(replacement).not.toBe(old.id);
    await logOut();
    testState.accounts[testState.activeAccountId!].pkc = old.pkc;
    await logIn(request);
    expect(testState.activeAccountId).toBe(replacement);
    expect(testState.accounts[old.id].forgeHosting.bindings).toEqual([otherHost]);
  });
  it('marks a reused bare key without replacing its wallet or profile', async () => {
    const key = 'A'.repeat(43);
    const signer = { address: 'restored', privateKey: key + '=' };
    const author = { wallets: { eth: { address: '0xexternal' } } };
    const profile = { address: signer.address, forgeRpcUrl: HOST, createdAt: 1 };
    const target = hiddenAccount('account-2', { signer, author, ethWalletDerivation: 'hkdf-v1', signerSeedExposed: false, forgeHosting: { profile } });
    testState.accounts[target.id] = target;
    testState.accounts['account-1'].pkc = { createSigner: async () => signer };
    await importAccountKey(key);
    expect(testState.accounts[target.id]).toMatchObject({
      author,
      ethWalletDerivation: 'hkdf-v1',
      signerSeedExposed: true,
      forgeHosting: { imported: true, profile },
    });
    expect(testState.discoverAccountService).not.toHaveBeenCalled();
  });
  it('updates old routers when key recovery copies a personal node without modifying the source account', async () => {
    const key = 'A'.repeat(43);
    const active = testState.accounts['account-1'];
    const node = ['wss://mine.example/my-node-auth-key'];
    const old = ['https://peers.pleb.bot', 'https://routing.lol', 'https://peers.forumindex.com', 'https://peers.plebpubsub.xyz'];
    active.pkcOptions = { pkcRpcClientsOptions: node, httpRoutersOptions: [...old] };
    active.pkc = { createSigner: async () => ({ address: 'restored', privateKey: key + '=' }) };
    await importAccountKey(key);
    expect(testState.accounts['account-2'].pkcOptions).toEqual({
      pkcRpcClientsOptions: node,
      httpRoutersOptions: ['https://peers.pleb.bot', 'https://routing.lol', 'https://routerofbitsocial.xyz', 'https://bsotracker.online'],
    });
    expect(active.pkcOptions.httpRoutersOptions).toEqual(old);
  });
  it('imports a bare key without contacting a service and uses it for recovery without sending the token to a personal RPC', async () => {
    const key = 'A'.repeat(43);
    const active = testState.accounts['account-1'];
    active.forgeHosting = { pending: { host: service.host, email: request.email } };
    active.pkcOptions = { pkcRpcClientsOptions: ['wss://mine.example/my-node-auth-key'] };
    active.pkc = { createSigner: async () => ({ address: 'restored', privateKey: key + '=' }) };
    await importAccountKey(key);
    expect(testState.accounts['account-2']).toMatchObject({ ethWalletDerivation: 'hkdf-v1', signerSeedExposed: true });
    expect(testState.discoverAccountService).not.toHaveBeenCalled();
    expect(testState.accounts['account-2'].pkcOptions).toEqual(active.pkcOptions);
    testState.changeForgeCredentials.mockResolvedValue({ authKey: 'new-token' });
    await changeCredentials(request);
    expect(testState.changeForgeCredentials).toHaveBeenCalledWith({ ...request, service, accountPrivateKey: key + '=' });
    expect(testState.accounts[active.id].forgeHosting.pending).toBeUndefined();
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });
});

// Seedit gold can never be moved, so an account that can buy it must get the same address back from its key.
describe('the seedit gold holder after a restore on another device', () => {
  const key = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
  const signer = { address: '12D3KooWowner', privateKey: key };

  const buyer = (wallet: TestAccount) => {
    testState.accounts = { 'account-1': hiddenAccount('account-1', { signer, ...wallet }) };
    testState.activeAccountId = 'account-1';
    return testState.accounts['account-1'];
  };
  const openNewDevice = () => {
    testState.accounts = { 'account-1': hiddenAccount('account-1') };
    testState.activeAccountId = 'account-1';
    // Like pkc-js, the signer keeps the private key it is given.
    testState.accounts['account-1'].pkc = {
      createSigner: async ({ privateKey }: { privateKey: string }) => ({ address: signer.address, privateKey, type: 'ed25519' }),
    };
  };
  const importDownloadedKey = async () => {
    await downloadAccountKey();
    const { content } = testState.exportFile.mock.calls[0][0];
    openNewDevice();
    await importAccountKey(content);
  };
  const logInOnNewDevice = async () => {
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_app', privateKey: key });
    testState.connectToForge.mockRejectedValue(new Error('offline'));
    openNewDevice();
    await logIn({ email: 'me@example.com', password: 'correct horse' });
  };
  const restores = [
    ['the downloaded key', importDownloadedKey],
    ['email log-in', logInOnNewDevice],
  ] as const;

  it.each(restores)('is the same address with %s, for an account that never had the legacy wallet and for one moved off it', async (_name, restore) => {
    for (const signerSeedExposed of [false, true]) {
      testState.exportFile.mockClear();
      const account = buyer({ ethWalletDerivation: 'hkdf-v1', signerSeedExposed });
      const holder = getGoldHolderAddress(account);
      expect(holder).toMatch(/^0x/);
      expect(isLegacyWalletAccount(account)).toBe(false);

      await restore();
      const restored = testState.accounts[testState.activeAccountId!];
      expect(restored.signer.address).toBe(signer.address);
      expect(getGoldHolderAddress(restored)).toBe(holder);
    }
  });

  it.each(restores)('is another address with %s for an account on the legacy wallet, which is why gold is not sold for it', async (_name, restore) => {
    const account = buyer({ ethWalletDerivation: 'legacy', signerSeedExposed: true });
    const holder = getGoldHolderAddress(account);
    expect(isLegacyWalletAccount(account)).toBe(true);

    await restore();
    const restored = testState.accounts[testState.activeAccountId!];
    expect(getGoldHolderAddress(restored)).not.toBe(holder);
    expect(isLegacyWalletAccount(restored)).toBe(false);
  });
});
