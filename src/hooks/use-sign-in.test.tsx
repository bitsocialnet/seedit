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
    testState.accounts[account.id] = account;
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
vi.mock('../lib/media-hosting', () => ({ getTurnstileToken: testState.getTurnstileToken }));
vi.mock('./use-forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('./use-forge-hosting')>('./use-forge-hosting')),
  createProfileOnForge: testState.createProfileOnForge,
}));

import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { logIn, logOut, signUp, useRequireSignIn, useSignIn } from './use-sign-in';

const HOST = 'wss://host.example';
const signedInHosting = { authKeys: { [HOST]: 'fk_app' }, communities: {}, signedIn: { forgeRpcUrl: HOST, email: 'me@example.com', signedInAt: 1 } };

const hiddenAccount = (id: string, extra: TestAccount = {}): TestAccount => ({
  id,
  name: `Account ${id}`,
  signer: { address: `12D3KooW${id}`, privateKey: `${id}-key` },
  author: { address: `12D3KooW${id}` },
  ...extra,
});

beforeEach(() => {
  for (const mock of Object.values(testState)) if (typeof mock === 'function' && 'mockReset' in mock) mock.mockReset();
  testState.accounts = { 'account-1': hiddenAccount('account-1') };
  testState.activeAccountId = 'account-1';
  useSignInModalStore.setState({ mode: undefined });
});

afterEach(() => vi.unstubAllEnvs());

describe('signUp', () => {
  it("adopts this device's account key, keeps the credential, sets the display name and creates the profile", async () => {
    vi.stubEnv('VITE_FORGE_RPC_TURNSTILE_SITEKEY', 'site-key');
    testState.getTurnstileToken.mockResolvedValue('turnstile-token');
    testState.signUpOnForge.mockResolvedValue({ authKey: 'fk_app', credentialId: 'cred-1' });
    testState.createProfileOnForge.mockResolvedValue(undefined);

    await expect(signUp({ email: ' Me@Example.com', password: 'correct horse', displayName: 'Me' })).resolves.toEqual({});

    expect(testState.signUpOnForge).toHaveBeenCalledWith({
      forgeRpcUrl: HOST,
      email: ' Me@Example.com',
      password: 'correct horse',
      accountPrivateKey: 'account-1-key',
      displayName: 'Me',
      turnstileToken: 'turnstile-token',
    });
    const account = testState.accounts['account-1'];
    expect(account.forgeHosting).toMatchObject({ authKeys: { [HOST]: 'fk_app' }, signedIn: { forgeRpcUrl: HOST, email: 'me@example.com', credentialId: 'cred-1' } });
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

describe('logIn', () => {
  it("switches to the account's own key, saved as a new hidden account, and restores the display name from the profile", async () => {
    const signer = { address: '12D3KooWOther', privateKey: 'other-key', type: 'ed25519' };
    testState.accounts['account-1'].pkc = { createSigner: vi.fn(async () => signer) };
    testState.logInOnForge.mockResolvedValue({ authKey: 'fk_app', credentialId: 'cred-2', privateKey: 'other-key' });
    const destroy = vi.fn(async () => {});
    testState.connectToForge.mockResolvedValue({ pkc: { destroy }, challenges: {} });
    testState.openForgeCommunity.mockResolvedValue({ title: ' Other ' });

    await logIn({ email: 'Me@Example.com', password: 'correct horse' });

    expect(testState.accounts['account-1'].pkc.createSigner).toHaveBeenCalledWith({ privateKey: 'other-key', type: 'ed25519' });
    expect(testState.activeAccountId).toBe('account-2');
    const account = testState.accounts['account-2'];
    expect(account.signer).toBe(signer);
    expect(account.author.address).toBe('12D3KooWOther');
    expect(account.forgeHosting).toMatchObject({
      authKeys: { [HOST]: 'fk_app' },
      signedIn: { forgeRpcUrl: HOST, email: 'me@example.com', credentialId: 'cred-2' },
      profile: { forgeRpcUrl: HOST, address: '12D3KooWOther' },
    });
    // the device's earlier account is untouched
    expect(testState.accounts['account-1'].forgeHosting).toBeUndefined();
    await vi.waitFor(() => expect(testState.accounts['account-2'].author.displayName).toBe('Other'));
    expect(testState.connectToForge).toHaveBeenCalledWith(HOST, 'fk_app');
    expect(testState.openForgeCommunity).toHaveBeenCalledWith({ destroy }, '12D3KooWOther');
    expect(destroy).toHaveBeenCalledOnce();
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
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });
});

describe('logOut', () => {
  it('revokes the credential, forgets it, and browses on with an account nobody is signed in to', async () => {
    testState.accounts['account-1'].forgeHosting = { ...signedInHosting, authKeys: { ...signedInHosting.authKeys, 'wss://other.example': 'other-key' } };
    testState.accounts['account-2'] = hiddenAccount('account-2');
    testState.logOutOnForge.mockResolvedValue(undefined);

    await logOut();

    expect(testState.logOutOnForge).toHaveBeenCalledWith(HOST, 'fk_app');
    expect(testState.accounts['account-1'].forgeHosting).toEqual({ authKeys: { 'wss://other.example': 'other-key' }, communities: {} });
    expect(testState.activeAccountId).toBe('account-2');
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
