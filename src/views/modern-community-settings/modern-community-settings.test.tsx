// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useCommunitySettingsStore from '../../stores/use-community-settings-store';
import useSignInModalStore from '../../stores/use-sign-in-modal-store';
import ModernCommunitySettings from './modern-community-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { author: { address: 'owner.bso' } } as Record<string, any>,
  exportFile: vi.fn(),
  directoryAvailable: true,
  community: {} as Record<string, any>,
  pathname: '/s/example.bso/settings',
  rpcState: 'connected',
  createdCommunity: undefined as { address: string } | undefined,
  lastEditOptions: undefined as Record<string, any> | undefined,
  lastCreateOptions: undefined as Record<string, any> | undefined,
  publishCommunityEdit: vi.fn().mockResolvedValue(undefined),
  createCommunity: vi.fn().mockResolvedValue(undefined),
  navigate: vi.fn(),
  subscribe: vi.fn(),
  // stable, as the real hook's state is between updates
  connectedRpc: {
    state: 'connected',
    pkcRpcSettings: {
      challenges: {
        'captcha-canvas-v3': { type: 'image', description: 'Image challenge', optionInputs: [{ option: 'difficulty', label: 'Difficulty', default: '2' }] },
        question: { type: 'text/plain', description: 'Question challenge', optionInputs: [] },
      },
    },
  },
  disconnectedRpc: { state: 'disconnected', pkcRpcSettings: undefined },
  createsOnDefaultHost: false,
  signedIn: true,
  defaultHostState: { status: 'off' } as Record<string, any>,
  hostedState: { status: 'off' } as Record<string, any>,
  hostCreate: vi.fn(),
  observedHost: vi.fn(),
  hostEdit: vi.fn().mockResolvedValue(undefined),
  hostRemove: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn() }));
vi.mock('../../lib/utils/file-export-utils', () => ({ exportFile: testState.exportFile }));
vi.mock('../../hooks/use-directory-registry', () => ({ useDirectoryRegistry: () => ({ codes: ['cats', 'dogs'] }) }));
vi.mock('../../hooks/use-directory-list', () => ({
  useDirectoryList: (code: string) => ({
    list: code && testState.directoryAvailable ? { rules: ['Show real ' + code, 'No spam'] } : null,
    error: !testState.directoryAvailable ? new Error('offline') : null,
  }),
}));

// the real module loads the hooks library's account store, which these mocked hooks leave uninitialized
vi.mock('../../hooks/use-sign-in', () => ({
  getActiveAccount: () => testState.account,
  useRequireSignIn: () => () => true,
  useSignIn: () => ({ available: testState.createsOnDefaultHost, signedIn: testState.signedIn }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteCommunity: vi.fn(),
  useAccount: () => testState.account,
  useCommunity: () => testState.community,
  usePkcRpcSettings: () => (testState.rpcState === 'connected' ? testState.connectedRpc : testState.disconnectedRpc),
  usePublishCommunityEdit: (options: Record<string, any>) => {
    testState.lastEditOptions = options;
    return { publishCommunityEdit: testState.publishCommunityEdit };
  },
  useCreateCommunity: (options: Record<string, any>) => {
    testState.lastCreateOptions = options;
    return { createCommunity: testState.createCommunity, createdCommunity: testState.createdCommunity };
  },
  useSubscribe: () => ({ subscribe: testState.subscribe }),
}));
vi.mock('../../hooks/use-forge-hosting', () => ({
  useCreatesOnDefaultHost: () => testState.createsOnDefaultHost,
  useForgeHosting: (enabled: boolean) => ({ state: enabled ? testState.defaultHostState : { status: 'off' }, createCommunity: testState.hostCreate }),
  useForgeCommunity: (address: string | undefined) => ({
    observed: testState.observedHost(address),
    state: address ? testState.hostedState : { status: 'off' },
    edit: testState.hostEdit,
    remove: testState.hostRemove,
  }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => createElement('a', { href: to, className }, children),
  useLocation: () => ({ pathname: testState.pathname, hash: '' }),
  useNavigate: () => testState.navigate,
  useParams: () => (testState.pathname.startsWith('/s/') ? { communityAddress: testState.pathname.split('/')[2] } : {}),
}));
vi.mock('../../hooks/use-resolved-community-route', () => ({
  default: () => ({ communityAddress: testState.pathname.startsWith('/s/') ? testState.pathname.split('/')[2] : undefined }),
}));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: false, offlineTitle: '' }) }));
vi.mock('../../hooks/use-state-string', () => ({ default: () => '' }));
vi.mock('../../components/community-reachability-alert', () => ({ default: () => null }));
vi.mock('../../components/markdown', () => ({ default: ({ content }: { content: string }) => createElement('div', null, content) }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: {},
}));

let container: HTMLDivElement;
let root: Root;

const render = () => act(async () => root.render(createElement(ModernCommunitySettings)));

const getByLabel = (label: string) => {
  const element = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!element) throw new Error(`No element labelled ${label}`);
  return element;
};

const getButton = (text: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Button ${text} not found`);
  return button;
};

// React tracks a controlled field's value, so a typed value goes through the native setter.
const type = async (element: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const configureDesktopOwner = (accepted: boolean) => {
  const rpc = 'ws://localhost:9138';
  const pkcOptions = { pkcRpcClientsOptions: [rpc] };
  const entry = { publicKey: 'key', address: 'example.bso' };
  vi.stubGlobal('defaultPkcOptions', pkcOptions);
  vi.stubGlobal('electronApi', { isElectron: true });
  const confirm = vi.fn(() => accepted);
  vi.stubGlobal('confirm', confirm);
  testState.account = {
    ...testState.account,
    id: 'alice',
    pkcOptions,
    pkc: { clients: { pkcRpcClients: { [rpc]: {} } }, communities: [entry] },
  };
  testState.community.publicKey = entry.publicKey;

  return { entry, confirm };
};

describe('ModernCommunitySettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.pathname = '/s/example.bso/settings';
    testState.rpcState = 'connected';
    testState.createdCommunity = undefined;
    testState.createsOnDefaultHost = false;
    testState.signedIn = true;
    testState.account = { author: { address: 'owner.bso' } };
    testState.directoryAvailable = true;
    useSignInModalStore.getState().close();
    vi.stubEnv('VITE_FORGE_RPC_URL', 'wss://rpc.example.com');
    testState.defaultHostState = { status: 'off' };
    testState.hostedState = { status: 'off' };
    testState.community = {
      address: 'example.bso',
      createdAt: 1,
      title: 'Original title',
      description: 'Original description',
      rules: ['Be kind'],
      roles: { 'owner.bso': { role: 'owner' } },
      settings: {
        challenges: [
          { name: 'captcha-canvas-v3', options: { difficulty: '3' } },
          { name: 'question', exclude: [{ challenges: [0] }, { roles: ['moderator'] }] },
        ],
      },
    };
    useCommunitySettingsStore.getState().resetCommunitySettingsStore();
    vi.stubGlobal('scrollTo', vi.fn());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('lets accepted fields follow the node even if the owner edited another field before verification', async () => {
    testState.community.suggested = { bannerUrl: 'https://art.test/a' };
    await render();
    const banner = container.querySelector<HTMLInputElement>('#community-bannerUrl')!;
    const primary = container.querySelector<HTMLInputElement>('#community-primaryColor')!;
    await type(banner, '');
    await act(async () => container.querySelector('form')!.requestSubmit());
    const verifyEarlier = testState.lastEditOptions?.onChallengeVerification;
    await type(primary, '#345678');
    await act(async () => verifyEarlier({ challengeSuccess: true }));
    testState.community.suggested = {};
    await render();
    testState.community.suggested = { bannerUrl: 'https://art.test/new', language: 'ja' };
    await render();
    expect(banner.value).toBe('https://art.test/new');
    expect(primary.value).toBe('#345678');
    expect(testState.lastEditOptions?.suggested).toEqual({ bannerUrl: 'https://art.test/new', language: 'ja', primaryColor: '#345678' });
  });

  it('keeps unsaved clears and selections through matching records until an edit is accepted', async () => {
    testState.community.suggested = { bannerUrl: 'https://art.test/a', primaryColor: '#006622' };
    await render();
    const banner = container.querySelector<HTMLInputElement>('#community-bannerUrl')!;
    const primary = container.querySelector<HTMLInputElement>('#community-primaryColor')!;
    await type(banner, '');
    await type(primary, '#000000');

    // Another edit matches both fields temporarily and then restores a different banner and color.
    testState.community.suggested = { primaryColor: '#000000' };
    await render();
    testState.community.suggested = { bannerUrl: 'https://art.test/b', primaryColor: '#123456', language: 'ja' };
    await render();
    expect(banner.value).toBe('');
    expect(primary.value).toBe('#000000');
    expect(testState.lastEditOptions?.suggested).toEqual({ primaryColor: '#000000', language: 'ja' });

    await act(async () => container.querySelector('form')!.requestSubmit());
    await act(async () => testState.lastEditOptions?.onChallengeVerification({ challengeSuccess: false }));
    testState.community.suggested = { primaryColor: '#000000', language: 'it' };
    await render();
    testState.community.suggested = { bannerUrl: 'https://art.test/c', language: 'it' };
    await render();
    expect(banner.value).toBe('');
    expect(primary.value).toBe('#000000');

    await act(async () => container.querySelector('form')!.requestSubmit());
    await act(async () => testState.lastEditOptions?.onChallengeVerification({ challengeSuccess: true }));
    testState.community.suggested = { primaryColor: '#000000', language: 'it' };
    await render();
    testState.community.suggested = { bannerUrl: 'https://art.test/d', primaryColor: '#654321' };
    await render();
    expect(banner.value).toBe('https://art.test/d');
    expect(primary.value).toBe('#654321');
  });

  it('does not release a newer clear when a delayed verification accepts the earlier draft', async () => {
    testState.community.suggested = { bannerUrl: 'https://art.test/a' };
    await render();
    const banner = container.querySelector<HTMLInputElement>('#community-bannerUrl')!;
    await type(banner, 'https://art.test/b');
    await act(async () => container.querySelector('form')!.requestSubmit());
    const verifyEarlier = testState.lastEditOptions?.onChallengeVerification;
    await type(banner, '');
    await act(async () => verifyEarlier({ challengeSuccess: true }));
    testState.community.suggested = {};
    await render();
    testState.community.suggested = { bannerUrl: 'https://art.test/b' };
    await render();
    expect(banner.value).toBe('');
    expect(testState.lastEditOptions?.suggested).toEqual({});
  });

  it('keeps re-entered settings after another owner removes all suggestions', async () => {
    testState.community.suggested = { primaryColor: '#006622', bannerUrl: 'https://art.test/cover' };
    await render();
    const field = container.querySelector<HTMLInputElement>('#community-primaryColor')!;
    await type(field, '#400000');
    testState.community.suggested = undefined;
    await render();
    expect(testState.lastEditOptions?.suggested).toEqual({ primaryColor: '#400000' });
    await type(field, '#006622');
    testState.community.title = 'Newer record';
    await render();
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.lastEditOptions?.suggested).toEqual({ primaryColor: '#006622' });
    expect(field.value).toBe('#006622');
  });

  it('offers black and white as explicit choices for unset colors and keeps the selected color editable', async () => {
    await render();
    const primary = container.querySelector<HTMLInputElement>('#community-primaryColor')!;
    const secondary = container.querySelector<HTMLInputElement>('#community-secondaryColor')!;
    expect(container.querySelector('input[type="color"]')).toBeNull();
    for (const [field, hex] of [
      [primary, '#000000'],
      [secondary, '#ffffff'],
    ] as const) {
      expect(field.value).toBe('');
      const select = field.parentElement!.querySelector('button')!;
      expect(select.textContent).toContain(hex);
      await act(async () => select.click());
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(hex);
      expect(field.parentElement!.querySelector<HTMLInputElement>('input[type="color"]')?.value).toBe(hex);
    }

    expect(testState.lastEditOptions?.suggested).toEqual({ primaryColor: '#000000', secondaryColor: '#ffffff' });
    await type(primary, '');
    expect(primary.parentElement!.querySelector('button')?.textContent).toContain('#000000');
    expect(testState.lastEditOptions?.suggested).toEqual({ secondaryColor: '#ffffff' });
  });

  it('keeps new suggestions from the node while the owner edits a color and removes a banner', async () => {
    const initial = { language: 'ja', bannerUrl: 'https://art.test/cover', primaryColor: '#006622', stale: 'remove' };
    testState.community.suggested = initial;
    await render();
    const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    await type(field('primaryColor'), '#8a151a');
    await type(field('bannerUrl'), '');

    testState.community.suggested = {
      language: 'it',
      primaryColor: initial.primaryColor,
      bannerUrl: initial.bannerUrl,
      backgroundUrl: 'https://art.test/sky',
      other: { keep: true },
    };
    await render();
    await act(async () => container.querySelector('form')!.requestSubmit());
    const saved = { primaryColor: '#8a151a', language: 'it', backgroundUrl: 'https://art.test/sky', other: { keep: true } };
    expect(testState.lastEditOptions?.suggested).toEqual(saved);
    expect(field('backgroundUrl').value).toBe('https://art.test/sky');
    expect(field('bannerUrl').value).toBe('');

    // Once the saved record arrives, the owner can still restore the original color.
    testState.community.suggested = saved;
    await render();
    await type(field('primaryColor'), initial.primaryColor);
    expect(testState.lastEditOptions?.suggested).toEqual({ ...saved, primaryColor: initial.primaryColor });
  });

  it('changes and clears only the selected community appearance fields', async () => {
    const suggested = { language: 'ja', avatarUrl: 'https://art.test/icon', other: { keep: true } };
    testState.community.suggested = suggested;
    await render();
    const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    expect(field('avatarUrl')?.value).toBe('https://art.test/icon');
    await type(field('primaryColor'), '#8a151a');
    await type(field('secondaryColor'), '#ffeeee');
    await type(field('bannerUrl'), 'https://art.test/cover');
    await type(field('backgroundUrl'), 'https://art.test/sky');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(testState.lastEditOptions?.suggested).toEqual({
      ...suggested,
      primaryColor: '#8a151a',
      secondaryColor: '#ffeeee',
      bannerUrl: 'https://art.test/cover',
      backgroundUrl: 'https://art.test/sky',
    });
    await type(field('bannerUrl'), '');
    await type(field('secondaryColor'), '');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.lastEditOptions?.suggested).toEqual({ ...suggested, primaryColor: '#8a151a', backgroundUrl: 'https://art.test/sky' });
  });

  it('saves an edited title with the rest of the settings, and says so until the next edit', async () => {
    await render();
    const title = container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!;
    expect(title.value).toBe('Original title');

    await type(title, 'Edited title');
    expect(testState.lastEditOptions).toMatchObject({
      communityAddress: 'example.bso',
      title: 'Edited title',
      rules: ['Be kind'],
      settings: testState.community.settings,
    });

    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('settings_saved');

    await type(title, 'Edited again');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('locks the whole editor during a save and restores the draft after failure', async () => {
    const pending = Promise.withResolvers<void>();
    testState.publishCommunityEdit.mockReturnValueOnce(pending.promise);
    await render();
    const fields = Array.from(container.querySelectorAll('input, textarea, select'));
    expect(fields.length).toBeGreaterThan(2);
    const title = container.querySelector<HTMLInputElement>('input[value="Original title"]')!;
    await type(title, 'My draft');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(fields.every((field) => field.matches(':disabled'))).toBe(true);
    expect(title.closest('[inert]')).not.toBeNull();
    expect(getButton('save_options').disabled).toBe(true);
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    await act(async () => pending.reject(new Error('save failed')));
    expect(title.matches(':disabled')).toBe(false);
    expect(title.closest('[inert]')).toBeNull();
    expect(title.value).toBe('My draft');
    expect(getButton('save_options').disabled).toBe(false);
  });

  it('shows the permission notice and no save action to a remote reader', async () => {
    testState.community = { ...testState.community, settings: undefined, roles: { 'someone-else.bso': { role: 'owner' } } };
    await render();
    expect(container.textContent).toContain('owner_settings_notice');
    expect(container.textContent).not.toContain('json_settings');
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'save_options')).toBe(false);
    testState.community = { ...testState.community, roles: { 'owner.bso': { role: 'admin' } } };
    await render();
    expect(container.textContent).not.toContain('owner_settings_notice');
    expect(getButton('save_options').disabled).toBe(false);
  });

  it('keeps a changed name unsaved when the owner declines the address change', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await render();
    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="address-title"]')!, 'renamed.bso');

    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(confirm).toHaveBeenCalledExactlyOnceWith('change_address_confirm');
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');

    confirm.mockReturnValue(true);
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('settings_saved');
  });

  it('sets the post gallery limit within what Seedit shows, keeping the other features, and clears it to turn galleries off', async () => {
    testState.community = { ...testState.community, features: { noSpoilers: true, maxPostGalleryItems: 4 } };
    await render();
    const limit = container.querySelector<HTMLInputElement>('input[aria-labelledby="gallery-title"]')!;
    expect(limit.value).toBe('4');

    await type(limit, '30');
    expect(limit.value).toBe('20');
    expect(testState.lastEditOptions?.features).toEqual({ noSpoilers: true, maxPostGalleryItems: 20 });

    await type(limit, '');
    expect(limit.value).toBe('');
    expect(testState.lastEditOptions?.features).toEqual({ noSpoilers: true });

    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
  });

  it('saves other settings of a community whose gallery limit is above what Seedit offers, keeping that limit', async () => {
    testState.community = { ...testState.community, features: { maxPostGalleryItems: 25 } };
    await render();
    const limit = container.querySelector<HTMLInputElement>('input[aria-labelledby="gallery-title"]')!;
    expect(limit.value).toBe('25');
    expect(limit.checkValidity()).toBe(true);

    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'Edited title');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(testState.lastEditOptions).not.toHaveProperty('features');
  });

  it('shows that requiring media also requires a link and preserves unrelated feature changes', async () => {
    await render();
    const requireLink = container.querySelector<HTMLInputElement>('input[name="requirePostLink"]');
    const requireMedia = container.querySelector<HTMLInputElement>('input[name="requirePostLinkIsMedia"]');
    expect(requireMedia?.checked).toBe(false);
    await act(async () => requireMedia!.click());
    expect(requireLink?.checked).toBe(true);
    expect(requireLink?.disabled).toBe(true);
    testState.community = { ...testState.community, features: { maxPostGalleryItems: 4 } };
    await render();
    expect(testState.lastEditOptions?.features).toEqual({ requirePostLink: true, requirePostLinkIsMedia: true, maxPostGalleryItems: 4 });
    await act(async () => requireMedia!.click());
    expect(requireLink?.disabled).toBe(false);
    expect(requireLink?.checked).toBe(false);
    expect(testState.lastEditOptions?.features).toEqual({ maxPostGalleryItems: 4 });
  });

  it("sends a changed gallery limit with the community's current features, and leaves them alone otherwise", async () => {
    await render();
    // a newer record arrives after the draft started
    testState.community = { ...testState.community, features: { requirePostLink: true } };
    await render();

    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'Edited title');
    expect(testState.lastEditOptions).not.toHaveProperty('features');

    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="gallery-title"]')!, '3');
    expect(testState.lastEditOptions?.features).toEqual({ requirePostLink: true, maxPostGalleryItems: 3 });
  });

  it('saves a community without features without adding them until a gallery limit is set', async () => {
    await render();
    expect(testState.lastEditOptions).not.toHaveProperty('features');

    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="gallery-title"]')!, '6');
    expect(testState.lastEditOptions?.features).toEqual({ maxPostGalleryItems: 6 });
  });

  it('shows the profile picture editor only for authors, and preserves sibling metadata when setting or clearing it', async () => {
    await render();
    expect(container.querySelector('#profile-avatar-url')).toBeNull();
    useCommunitySettingsStore.getState().resetCommunitySettingsStore();
    testState.community.suggested = { uiType: 'author', avatarUrl: 'https://example.com/old.png', bannerUrl: 'https://example.com/banner.png', primaryColor: '#123456' };
    await render();
    expect(container.querySelector('[name="primaryColor"]')).toBeNull();
    const input = container.querySelector<HTMLInputElement>('#profile-avatar-url')!;
    expect(input.value).toBe('https://example.com/old.png');
    await type(input, 'https://example.com/new.png');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.lastEditOptions?.suggested).toEqual({ ...testState.community.suggested, avatarUrl: 'https://example.com/new.png' });
    await act(async () => container.querySelector<HTMLButtonElement>('#avatar-url button')!.click());
    expect(input.value).toBe('');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.lastEditOptions?.suggested).toEqual({ uiType: 'author', bannerUrl: 'https://example.com/banner.png', primaryColor: '#123456' });
    expect(testState.lastEditOptions?.settings).toEqual(testState.community.settings);
  });

  it('only offers thumbnail requests on the desktop RPC that runs this community', async () => {
    const rpc = 'ws://localhost:9138';
    const pkcOptions = { pkcRpcClientsOptions: [rpc] };
    const pkc = { clients: { pkcRpcClients: { [rpc]: {} } }, communities: [{ publicKey: 'key', address: 'example.bso' }] };
    const owner = { ...testState.account, id: 'alice', pkcOptions, pkc };
    testState.account = owner;
    testState.community = { ...testState.community, publicKey: 'key', settings: { ...testState.community.settings, fetchThumbnailUrls: true } };
    const option = () => container.querySelector<HTMLInputElement>('[name="fetchThumbnailUrls"]');
    vi.stubGlobal('defaultPkcOptions', pkcOptions);
    await render();
    expect(option()).toBeNull();
    vi.stubGlobal('electronApi', { isElectron: true });
    for (const change of [
      { pkcOptions: { pkcRpcClientsOptions: [rpc, 'wss://remote.example'] } },
      { pkcOptions: { pkcRpcClientsOptions: ['ws://localhost:9138@remote.example'] } },
      { pkc: { ...pkc, clients: { pkcRpcClients: { 'wss://remote.example': {} } } } },
      { pkc: { ...pkc, communities: [{ address: 'elsewhere.bso', publicKey: 'key' }] } },
      { pkc: { ...pkc, communities: [{ address: 'example.bso', publicKey: 'another' }] } },
      { author: { address: 'reader.bso' } },
    ]) {
      testState.account = { ...owner, ...change };
      await render();
      expect(option()).toBeNull();
    }
    testState.account = owner;
    await render();
    expect(option()?.checked).toBe(true);
    // Saving an unrelated field must not forward the existing enabled setting onto a different client.
    testState.account = { ...owner, pkc: { ...pkc, clients: { pkcRpcClients: { 'wss://remote.example': {} } } } };
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    testState.account = owner;
    await render();
    await act(async () => option()!.click());
    expect(testState.lastEditOptions?.settings.fetchThumbnailUrls).toBe(false);
    testState.rpcState = 'disconnected';
    await render();
    expect(option()).toBeNull();
  });

  it('routes a named desktop community opened by public key through its local address only', async () => {
    const { entry, confirm } = configureDesktopOwner(true);
    const option = () => container.querySelector<HTMLInputElement>('[name="fetchThumbnailUrls"]');
    for (const route of ['other', 'stale.bso']) {
      testState.pathname = `/s/${route}/settings`;
      await render();
      expect(option()).toBeNull();
    }

    testState.pathname = '/s/key/settings';
    await render();
    expect(option()?.checked).toBe(false);
    await act(async () => option()!.click());
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(confirm).toHaveBeenCalledWith('community_thumbnail_warning');
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(1);
    expect(testState.lastEditOptions).toMatchObject({ communityAddress: 'example.bso', settings: { fetchThumbnailUrls: true } });
    expect(testState.lastEditOptions).not.toHaveProperty('address');
    expect(useCommunitySettingsStore.getState().communityAddress).toBe('key');

    entry.publicKey = 'different';
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('community_thumbnail_local_only');
  });

  it('asks before dropping a proxy while fetching stays on, but not when fetching ends', async () => {
    const { confirm } = configureDesktopOwner(false);
    testState.community.settings = { fetchThumbnailUrls: true, fetchThumbnailUrlsProxyUrl: 'https://proxy.example' };
    await render();
    await act(async () => useCommunitySettingsStore.getState().setCommunitySettingsStore({ settings: { fetchThumbnailUrls: true } }));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(confirm).toHaveBeenCalledWith('community_thumbnail_warning');
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();

    await act(async () => useCommunitySettingsStore.getState().setCommunitySettingsStore({ settings: {} }));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(testState.lastEditOptions?.settings).toEqual({});
  });

  it('refuses to enable a thumbnail draft after a silent account change or a switch to Forge', async () => {
    configureDesktopOwner(true);
    await render();
    const option = container.querySelector<HTMLInputElement>('[name="fetchThumbnailUrls"]');
    expect(option?.checked).toBe(false);
    await act(async () => option!.click());
    testState.account = { ...testState.account, id: 'bob' };
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    expect(container.textContent).toContain('community_thumbnail_local_only');
    testState.hostedState = { status: 'connected', community: { ...testState.community }, challenges: testState.connectedRpc.pkcRpcSettings.challenges };
    await render();
    expect(container.querySelector('[name="fetchThumbnailUrls"]')).toBeNull();
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.hostEdit).not.toHaveBeenCalled();
    expect(container.textContent).toContain('community_thumbnail_local_only');
  });

  it('sets and clears the hosted author profile picture through the existing Forge save flow', async () => {
    testState.rpcState = 'disconnected';
    const suggested = { uiType: 'author', avatarUrl: 'https://example.com/old.png', bannerUrl: 'https://example.com/banner.png' };
    const hosted: Record<string, any> = { ...testState.community, suggested };
    testState.hostedState = { status: 'connected', community: hosted, challenges: testState.connectedRpc.pkcRpcSettings.challenges };
    testState.community = { ...testState.community, suggested: undefined, settings: undefined };
    await render();
    const input = container.querySelector<HTMLInputElement>('#profile-avatar-url')!;
    await type(input, 'https://example.com/new.png');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.hostEdit.mock.calls[0][0]).toMatchObject({ suggested: { ...suggested, avatarUrl: 'https://example.com/new.png' }, settings: hosted.settings });
    await act(async () => container.querySelector<HTMLButtonElement>('#avatar-url button')!.click());
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.hostEdit.mock.calls[1][0].suggested).toEqual({ uiType: 'author', bannerUrl: 'https://example.com/banner.png' });
    expect(testState.hostEdit.mock.calls[1][0]).not.toHaveProperty('communityAddress');
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
  });

  it('renumbers the challenges exclude groups name when one is removed', async () => {
    await render();
    await act(async () => getByLabel('Remove challenge 1').click());
    expect(testState.lastEditOptions?.settings.challenges).toEqual([{ name: 'question', exclude: [{}, { roles: ['moderator'] }] }]);
  });

  it('links to the Bitsocial name registry and shows the community key after a name edit', async () => {
    const publicKey = '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy';
    testState.community.publicKey = publicKey;
    await render();
    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="address-title"]')!, 'new-name.bso');

    const help = Array.from(container.querySelectorAll('details')).find((details) => details.querySelector('summary')?.textContent === 'bso_address_help_title');
    expect(help?.querySelector('a')?.href).toBe('https://chain.bitsocial.net/names/');
    expect(help?.querySelector('code')?.textContent).toBe(publicKey);
    expect(help?.textContent).toContain('bso_community_address_finish');
  });

  it('loads the approval switch per challenge and changes only the requested one', async () => {
    const [first, second] = testState.community.settings.challenges;
    testState.community.settings.challenges = [{ ...first, pendingApproval: true }, second];
    await render();
    const approval = container.querySelector<HTMLInputElement>('#community-challenge-0-approval');
    expect(approval?.checked).toBe(true);
    expect(container.querySelector<HTMLInputElement>('#community-challenge-1-approval')?.checked).toBe(false);
    await act(async () => approval!.click());
    expect(testState.lastEditOptions?.settings.challenges).toEqual([{ ...first, pendingApproval: false }, second]);
  });

  it('writes exclude groups in the fields pkc-js reads', async () => {
    await render();
    const groupRoles = container.querySelector('[aria-labelledby="community-challenge-0-group-0-roles"]');
    expect(groupRoles).toBeNull();

    await act(async () => getButton('Add a group').click());
    const adminChip = Array.from(container.querySelectorAll('[aria-labelledby="community-challenge-0-group-0-roles"] label')).find(
      (label) => label.textContent === 'admin',
    );
    await act(async () => adminChip!.querySelector('input')!.click());
    const field = container.querySelector<HTMLInputElement>('#community-challenge-0-group-0-addresses')!;
    const hint = () => document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(field.labels?.[0]?.textContent).toBe('challenge_authors_label');
    await type(field, '12D3KooWKey');
    expect(hint()).toBe('challenge_authors_help');
    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ roles: ['admin'], publicKeys: ['12D3KooWKey'] }]);
    await type(field, 'alice.bso, 12D3KooWKey');
    expect(hint()).toBe('challenge_authors_both');

    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ roles: ['admin'], names: ['alice.bso'], publicKeys: ['12D3KooWKey'] }]);
  });

  it('shows visitors what the community publishes, without editing controls', async () => {
    testState.account = { author: { address: 'visitor.bso' } };
    testState.community = {
      ...testState.community,
      settings: undefined,
      features: { requirePostLinkIsMedia: true },
      challenges: [
        {
          type: 'text/plain',
          description: 'Question challenge',
          pendingApproval: true,
          caseInsensitive: true,
          exclude: [{ challenges: [1] }, { roles: ['owner', 'admin'] }, { names: ['alice.bso', 'bob.bso'], publicKeys: ['12D3KooWKey'] }],
        },
      ],
    };
    await render();
    expect(container.querySelector('#community-challenge-0-approval')).toBeNull();
    expect(container.textContent).toContain('pending_approval');
    expect(container.textContent).toContain('challenge_case_insensitive');

    expect(container.textContent).toContain('owner_settings_notice');
    expect(container.querySelector('button[type="submit"]')).toBeNull();
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).toContain('post_requires_media');
    expect(container.textContent).toContain('author passed challenge 2');
    expect(container.textContent).toContain("author's role is owner or admin");
    expect(container.textContent).toContain('name matches (alice.bso or bob.bso) and public key matches (12D3KooWKey)');
    testState.account = { author: { address: 'owner.bso' } };
  });

  it('points to the desktop app when there is no full node to create a community on', async () => {
    testState.pathname = '/communities/create';
    testState.rpcState = 'disconnected';
    testState.community = {};
    await render();

    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('a[href*="github.com/bitsocialnet/seedit/releases"]')).not.toBeNull();
  });

  it('creates a community owned by the account with the default challenge, then opens it', async () => {
    testState.pathname = '/communities/create';
    testState.community = {};
    await render();

    expect(testState.lastCreateOptions).toMatchObject({
      roles: { 'owner.bso': { role: 'owner' } },
      settings: { challenges: [{ name: 'captcha-canvas-v3', options: { difficulty: '2' } }] },
    });
    await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'New community');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(testState.createCommunity).toHaveBeenCalledOnce();
    expect(testState.lastCreateOptions?.title).toBe('New community');

    testState.createdCommunity = { address: 'new.bso' };
    await render();
    expect(testState.subscribe).toHaveBeenCalledOnce();
    expect(testState.navigate).toHaveBeenCalledWith('/s/new.bso');
    expect(useCommunitySettingsStore.getState().title).toBeUndefined();
  });

  describe('on the default host', () => {
    const spamBlocker = '@bitsocial/spam-blocker-challenge';
    const hostChallenges = {
      [spamBlocker]: { type: 'url/iframe', description: 'Spam Blocker' },
      question: { type: 'text/plain', description: 'Question challenge', optionInputs: [{ option: 'answer', label: 'Answer', default: '' }] },
    };

    it('offers authentication instead of a failing connection and starts a fresh draft with the signed-in owner', async () => {
      testState.pathname = '/communities/create';
      testState.createsOnDefaultHost = true;
      testState.signedIn = false;
      testState.defaultHostState = { status: 'failed', error: 'missing credential' };
      useCommunitySettingsStore.getState().setCommunitySettingsStore({ createDraftOwner: 'former.bso', title: 'Former draft', proposedDirectory: 'dogs' });
      await render();
      expect(container.textContent).not.toContain('community_host_failed');
      expect(container.querySelector('form')).toBeNull();
      await act(async () => getButton('log_in').click());
      expect(useSignInModalStore.getState().mode).toBe('login');
      testState.signedIn = true;
      testState.defaultHostState = { status: 'connected', challenges: hostChallenges };
      await render();
      expect(testState.lastCreateOptions?.roles).toEqual({ 'owner.bso': { role: 'owner' } });
      expect(testState.lastCreateOptions?.title).toBeUndefined();
      expect(container.querySelector<HTMLSelectElement>('#community-directory')?.value).toBe('');
      expect(container.textContent).toContain('create_default_communities_notice');
      expect(container.querySelector('a[href="https://rpc.example.com/dashboard?account=app#billing"]')).toBeNull();
      expect(container.textContent).toContain('community_host_plan');
    });

    it('uses only selected directory rules, preserves custom rules and proposes the created address after explicit creation', async () => {
      testState.pathname = '/communities/create';
      testState.createsOnDefaultHost = true;
      testState.defaultHostState = { status: 'connected', challenges: hostChallenges };
      const address = '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy';
      testState.hostCreate.mockResolvedValue({ address, start: vi.fn().mockResolvedValue(undefined) });
      await render();
      const select = container.querySelector<HTMLSelectElement>('#community-directory')!;
      const change = async (code: string) =>
        act(async () => {
          select.value = code;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
      expect(select.value).toBe('');
      await act(async () => useCommunitySettingsStore.getState().setCommunitySettingsStore({ rules: ['My rule'] }));
      await change('cats');
      expect(testState.lastCreateOptions?.rules).toEqual(['Show real cats', 'No spam', 'My rule']);
      expect(container.textContent).toContain('Show real cats');
      expect(container.querySelector('a[href*="issues/new"]')).toBeNull();
      await change('');
      expect(testState.lastCreateOptions?.rules).toEqual(['My rule']);
      testState.directoryAvailable = false;
      await change('dogs');
      expect(container.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
      testState.directoryAvailable = true;
      await render();
      await act(async () => container.querySelector('form')!.requestSubmit());
      expect(testState.hostCreate).toHaveBeenCalledWith(expect.objectContaining({ rules: ['Show real dogs', 'No spam', 'My rule'] }));
      expect(testState.hostCreate.mock.calls[0][0]).not.toHaveProperty('proposedDirectory');
      expect(testState.subscribe).toHaveBeenCalledOnce();
      expect(testState.navigate).not.toHaveBeenCalled();
      expect(container.querySelector('a[href="/s/' + address + '"]')).not.toBeNull();
      const proposal = new URL(container.querySelector<HTMLAnchorElement>('a[href*="issues/new"]')!.href);
      expect(proposal.searchParams.get('title')).toContain('s/dogs: ' + address);
      expect(proposal.searchParams.get('body')).toContain('Address: ' + address);
      expect(container.querySelector('form')).toBeNull();
    });

    it('keeps the created address and offers the dashboard when start failed', async () => {
      testState.pathname = '/communities/create';
      testState.createsOnDefaultHost = true;
      testState.defaultHostState = { status: 'connected', challenges: hostChallenges };
      testState.account.forgeHosting = { communities: { 'new.bso': { forgeRpcUrl: 'wss://rpc.example.com' } } };
      testState.hostCreate.mockResolvedValue({ address: 'new.bso', start: vi.fn().mockRejectedValue(new Error('start failed')) });
      await render();
      await act(async () => container.querySelector('form')!.requestSubmit());
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('start failed');
      expect(container.querySelector('a[href="/s/new.bso"]')).not.toBeNull();
      expect(container.querySelector('a[href="https://rpc.example.com/dashboard?account=app#community/new.bso"]')).not.toBeNull();
      expect(container.querySelector('form')).toBeNull();
    });

    it('uses the stable key for a named hosted community and its backup', async () => {
      const publicKey = '12D3KooWCommunity';
      testState.community.publicKey = publicKey;
      testState.account.forgeHosting = { communities: { [publicKey]: { forgeRpcUrl: 'wss://rpc.example.com', anchorPrivateKey: 'saved-key' } } };
      await render();
      expect(testState.observedHost).toHaveBeenLastCalledWith(publicKey);
      expect(container.querySelector(`a[href="https://rpc.example.com/dashboard?account=app#community/${publicKey}"]`)).not.toBeNull();
      await act(async () => getButton('community_backup').click());
      expect(JSON.parse(testState.exportFile.mock.calls[0][0].content)).toEqual({ address: publicKey, anchorPrivateKey: 'saved-key' });
    });

    it('exports only the local anchor and links to the community on Forge without credentials', async () => {
      const metadata = { forgeRpcUrl: 'wss://rpc.example.com', anchorPrivateKey: 'local-key' };
      testState.account.forgeHosting = { authKeys: { 'wss://rpc.example.com': 'private-auth-token' }, communities: { 'example.bso': metadata } };
      await render();
      expect(container.innerHTML).not.toContain('private-auth-token');
      expect(container.innerHTML).not.toContain('local-key');
      expect(container.querySelector('a[href="https://rpc.example.com/dashboard?account=app#community/example.bso"]')).not.toBeNull();
      await act(async () => getButton('community_backup').click());
      expect(JSON.parse(testState.exportFile.mock.calls[0][0].content)).toEqual({ address: 'example.bso', anchorPrivateKey: 'local-key' });
    });

    it('points to the original device when login restored the community without its anchor', async () => {
      testState.account.forgeHosting = { communities: { 'example.bso': { forgeRpcUrl: 'wss://rpc.example.com' } } };
      await render();
      expect(container.textContent).toContain('community_key_on_other_device');
      expect(container.querySelector('input[type="file"][accept=".json"]')).not.toBeNull();
      expect(container.textContent).not.toContain('community_backup');
    });

    it('validates a new community’s artwork in advanced options before sending it to the host', async () => {
      testState.pathname = '/communities/create';
      testState.rpcState = 'disconnected';
      testState.community = {};
      testState.createsOnDefaultHost = true;
      testState.defaultHostState = { status: 'connected', challenges: hostChallenges };
      testState.hostCreate.mockResolvedValue({ address: 'new.bso', start: vi.fn().mockResolvedValue(undefined) });
      await render();
      await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'New community');
      const banner = container.querySelector<HTMLInputElement>('#community-bannerUrl')!;
      await act(async () => banner.closest('details')!.querySelector('summary')!.click());
      await type(banner, 'http://art.test/cover');
      await act(async () => container.querySelector('form')!.requestSubmit());
      expect(testState.hostCreate).not.toHaveBeenCalled();
      expect(container.textContent).toContain('community_appearance_format');

      await type(banner, 'https://art.test/cover');
      await type(container.querySelector<HTMLInputElement>('#community-primaryColor')!, '#1555aa');
      await act(async () => container.querySelector('form')!.requestSubmit());
      expect(testState.hostCreate).toHaveBeenCalledOnce();
      expect(testState.hostCreate.mock.calls[0][0].suggested).toEqual({ primaryColor: '#1555aa', bannerUrl: 'https://art.test/cover' });
    });

    it('creates a community there when the account runs no node, guarded by Spam Blocker, then opens it', async () => {
      testState.pathname = '/communities/create';
      testState.rpcState = 'disconnected';
      testState.community = {};
      testState.createsOnDefaultHost = true;
      testState.defaultHostState = { status: 'connected', challenges: hostChallenges };
      const start = vi.fn().mockResolvedValue(undefined);
      testState.hostCreate.mockResolvedValue({ address: '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy', start });
      await render();

      await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'New community');
      await act(async () => container.querySelector('form')!.requestSubmit());

      expect(testState.createCommunity).not.toHaveBeenCalled();
      expect(testState.hostCreate).toHaveBeenCalledOnce();
      const createOptions = testState.hostCreate.mock.calls[0][0];
      expect(createOptions).toMatchObject({
        title: 'New community',
        roles: { 'owner.bso': { role: 'owner' } },
        settings: { challenges: [{ name: spamBlocker, options: {} }] },
      });
      expect(createOptions).not.toHaveProperty('address');
      expect(createOptions).not.toHaveProperty('communityAddress');
      expect(start).toHaveBeenCalledOnce();
      expect(testState.subscribe).toHaveBeenCalledOnce();
      expect(testState.navigate).toHaveBeenCalledWith('/s/12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy');
    });

    it('waits for the default host, and says when it cannot be reached', async () => {
      testState.pathname = '/communities/create';
      testState.rpcState = 'disconnected';
      testState.community = {};
      testState.createsOnDefaultHost = true;
      testState.defaultHostState = { status: 'connecting' };
      await render();
      expect(container.querySelector('form')).toBeNull();
      expect(container.querySelector('[role="status"]')?.textContent).toBe('loading…');

      testState.defaultHostState = { status: 'failed', error: 'timed out' };
      await render();
      expect(container.querySelector('form')).toBeNull();
      expect(container.querySelector('[role="status"]')?.textContent).toBe('community_host_failed');
    });

    it('edits a community it runs for the account there, challenges included', async () => {
      testState.rpcState = 'disconnected';
      const hostedCommunity = { ...testState.community, settings: { challenges: [{ name: spamBlocker }] } };
      testState.community = { ...testState.community, settings: undefined };
      testState.hostedState = { status: 'connected', community: hostedCommunity, challenges: hostChallenges };
      await render();

      await act(async () => getButton('add_a_challenge').click());
      await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="title-title"]')!, 'Edited title');
      await act(async () => container.querySelector('form')!.requestSubmit());

      expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
      expect(testState.hostEdit).toHaveBeenCalledOnce();
      const edit = testState.hostEdit.mock.calls[0][0];
      expect(edit).toMatchObject({ title: 'Edited title', settings: { challenges: [{ name: spamBlocker }, { name: spamBlocker, options: {} }] } });
      expect(edit).not.toHaveProperty('address');
      expect(edit).not.toHaveProperty('communityAddress');
      expect(container.querySelector('[role="status"]')?.textContent).toBe('settings_saved');
    });

    it('sends a change back to the name the page was opened under, after the host has a newer name', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      testState.hostedState = { status: 'connected', community: { ...testState.community, address: 'renamed.bso' }, challenges: hostChallenges };
      testState.hostEdit.mockResolvedValueOnce({ address: 'example.bso' });
      await render();
      await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="address-title"]')!, 'example.bso');
      await act(async () => container.querySelector('form')!.requestSubmit());

      expect(confirm).toHaveBeenCalledOnce();
      expect(testState.hostEdit.mock.calls[0][0]).toMatchObject({ address: 'example.bso' });
      expect(container.querySelector('[role="status"]')?.textContent).toBe('settings_saved');
    });

    it('reports an address change the host ignored instead of a saved one', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      testState.hostedState = { status: 'connected', community: { ...testState.community }, challenges: hostChallenges };
      testState.hostEdit.mockResolvedValueOnce({ address: 'example.bso' });
      await render();
      await type(container.querySelector<HTMLInputElement>('input[aria-labelledby="address-title"]')!, 'renamed.bso');
      await act(async () => container.querySelector('form')!.requestSubmit());

      expect(testState.hostEdit.mock.calls[0][0]).toMatchObject({ address: 'renamed.bso' });
      expect(container.querySelector('[role="status"]')?.textContent).not.toBe('settings_saved');
      expect(container.textContent).toContain('address_change_ignored');
    });

    it('waits for the community it runs before starting the draft', async () => {
      testState.rpcState = 'disconnected';
      testState.hostedState = { status: 'connecting' };
      await render();
      expect(container.querySelector('form')).toBeNull();
    });
  });
});
