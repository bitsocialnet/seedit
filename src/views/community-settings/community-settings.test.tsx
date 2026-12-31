// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useCommunitySettingsStore from '../../stores/use-community-settings-store';
import { useProfileStore } from '../../stores/use-profile-store';
import CommunitySettings from './community-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { author: { address: 'owner.bso' } } as Record<string, any>,
  stateString: '',
  community: {} as Record<string, any>,
  pathname: '/s/example.bso/settings',
  lastEditOptions: undefined as Record<string, any> | undefined,
  lastCreateOptions: undefined as Record<string, any> | undefined,
  publishCommunityEdit: vi.fn().mockResolvedValue(undefined),
  createCommunity: vi.fn().mockResolvedValue(undefined),
  deleteCommunity: vi.fn().mockResolvedValue(undefined),
  navigate: vi.fn(),
  subscribe: vi.fn(),
  t: vi.fn((key: string) => key),
  rpcSettings: {
    state: 'connected',
    pkcRpcSettings: {
      challenges: {
        'captcha-canvas-v3': {
          type: 'image',
          description: 'Image challenge',
          optionInputs: [{ option: 'difficulty', label: 'Difficulty', description: 'Challenge difficulty', placeholder: 'difficulty', default: '2' }],
        },
      },
    },
  },
}));

vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn() }));
vi.mock('../../hooks/use-directory-registry', () => ({ useDirectoryRegistry: () => ({ codes: ['cats'] }) }));
vi.mock('../../hooks/use-directory-list', () => ({ useDirectoryList: (code: string) => ({ list: code ? { rules: ['Only cats'] } : null }) }));

// the real module loads the hooks library's account store, which these mocked hooks leave uninitialized
vi.mock('../../hooks/use-sign-in', () => ({
  getActiveAccount: () => testState.account,
  useRequireSignIn: () => () => true,
  useSignIn: () => ({ available: false, signedIn: false }),
}));
vi.mock('../../hooks/use-forge-hosting', () => {
  const off = { status: 'off' };
  return {
    useCreatesOnDefaultHost: () => false,
    useForgeHosting: () => ({ state: off, createCommunity: vi.fn() }),
    useForgeCommunity: () => ({ state: off, edit: vi.fn(), remove: vi.fn() }),
  };
});
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteCommunity: (...args: unknown[]) => testState.deleteCommunity(...args),
  useAccount: () => testState.account,
  useCommunity: () => testState.community,
  usePkcRpcSettings: () => testState.rpcSettings,
  usePublishCommunityEdit: (options: Record<string, any>) => {
    testState.lastEditOptions = options;
    return { publishCommunityEdit: testState.publishCommunityEdit };
  },
  useCreateCommunity: (options: Record<string, any>) => {
    testState.lastCreateOptions = options;
    return { createCommunity: testState.createCommunity };
  },
  useSubscribe: () => ({ subscribe: testState.subscribe }),
}));

// A fresh `t` on every render stops the React Compiler from caching translations, so `t` calls keep tracking renders.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (...args: Parameters<typeof testState.t>) => testState.t(...args) }) }));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: testState.pathname }),
  useNavigate: () => testState.navigate,
  useParams: () => ({ communityAddress: 'example.bso' }),
}));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => ({ communityAddress: 'example.bso' }) }));
vi.mock('../../hooks/use-is-community-offline', () => ({ default: () => ({ isOffline: false, offlineTitle: '' }) }));
vi.mock('../../hooks/use-state-string', () => ({ default: () => testState.stateString }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error?: Error }) => (error ? createElement('span', null, `error: ${error.message}`) : null) }));
// a loading status is an attribute rather than text, so the text of the views stays unchanged
vi.mock('../../components/loading-ellipsis', () => ({ default: ({ string }: { string: string }) => createElement('span', { 'data-loading-status': string }) }));
vi.mock('../../components/sidebar', () => ({ default: () => null }));
vi.mock('../../components/markdown', () => ({ default: ({ content }: { content: string }) => createElement('div', { 'data-testid': 'preview' }, content) }));
vi.mock('../../components/reply-form', () => ({ FormattingHelpTable: () => null }));

const PUBLIC_KEY = '12D3KooWG3XbzoVyAE6Y9vHZKF64Yuuu4TjdgQKedk14iYmTEPWu';

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => root.render(createElement(CommunitySettings)));
};

const getInput = (value: string) => {
  const input = Array.from(container.querySelectorAll('input')).find((candidate) => candidate.value === value);
  if (!input) throw new Error(`Input with value ${value} not found`);
  return input;
};

const getButton = (text: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Button ${text} not found`);
  return button;
};

const changeInput = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('CommunitySettings field rendering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.publishCommunityEdit.mockReset().mockResolvedValue(undefined);
    testState.pathname = '/s/example.bso/settings';
    testState.stateString = '';
    testState.account = { author: { address: 'owner.bso' } };
    testState.lastEditOptions = undefined;
    testState.lastCreateOptions = undefined;
    testState.community = {
      address: 'example.bso',
      createdAt: 1,
      title: 'Original title',
      description: 'Original description',
      rules: ['Original rule'],
      roles: { 'owner.bso': { role: 'owner' } },
      settings: {
        challenges: [{ name: 'captcha-canvas-v3', options: { difficulty: '3' }, exclude: [{ publicationType: { post: true } }, { publicationType: { reply: true } }] }],
      },
    };
    useCommunitySettingsStore.getState().resetCommunitySettingsStore();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useCommunitySettingsStore.getState().resetCommunitySettingsStore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['/s/example.bso/settings', 'community_settings', 'Impostazioni della comunità'],
    ['/communities/create', 'create_community', 'Créer une communauté'],
  ])('keeps accents and word casing in the translated title of %s', async (pathname, titleKey, title) => {
    testState.pathname = pathname;
    await testState.t.withImplementation((key) => (key === titleKey ? title : key), render);
    expect(document.title).toBe(`${title} - Seedit`);
  });

  it('locks the whole editor during a save and restores the draft after failure', async () => {
    const pending = Promise.withResolvers<void>();
    testState.publishCommunityEdit.mockReturnValueOnce(pending.promise);
    await render();
    const fields = Array.from(container.querySelectorAll('input, textarea, select'));
    expect(fields.length).toBeGreaterThan(2);
    const title = container.querySelector<HTMLInputElement>('input[value="Original title"]')!;
    await changeInput(title, 'My draft');
    await act(async () => getButton('save_options').click());
    expect(fields.every((field) => field.matches(':disabled'))).toBe(true);
    expect(title.closest('[inert]')).not.toBeNull();
    expect(getButton('save_options').disabled).toBe(true);
    await act(async () => getButton('save_options').click());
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

  it('shows a community whose first load failed as failed, and why a retrying one has not loaded', async () => {
    const loadingStatus = () => container.querySelector('[data-loading-status]')?.getAttribute('data-loading-status') ?? undefined;
    testState.community = { state: 'failed', firstLoadFailed: true, error: new Error('No name resolver can handle this address') };
    await render();
    expect(container.textContent).toBe('error: No name resolver can handle this addressfailed');

    expect(loadingStatus()).toBeUndefined();

    testState.community = { state: 'fetching-ipns', firstLoadFailed: true, lastRetriableError: new Error('Domain resolver did not find the text record') };
    testState.stateString = 'Waiting retry';
    await render();
    expect(container.textContent).toBe('error: Domain resolver did not find the text record');
    expect(loadingStatus()).toBe('Waiting retry');
  });

  it('rejects invalid community art edits without discarding existing suggested fields', async () => {
    testState.community.suggested = { language: 'it', secondaryColor: 'old-value' };
    await render();
    const color = container.querySelector<HTMLInputElement>('[name="primaryColor"]')!;
    const background = container.querySelector<HTMLInputElement>('[name="backgroundUrl"]')!;
    expect(color).not.toBeNull();
    await changeInput(color, 'invalid');
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    await changeInput(color, '#98371d');
    await changeInput(background, 'http://art.test/sky');
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    await changeInput(background, 'https://art.test/sky');
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(testState.lastEditOptions?.suggested).toEqual({ ...testState.community.suggested, primaryColor: '#98371d', backgroundUrl: 'https://art.test/sky' });
  });

  it('lets the owner set and clear an author profile picture while leaving ordinary community settings unchanged', async () => {
    await render();
    expect(container.querySelector('#profile-avatar-url')).toBeNull();
    useCommunitySettingsStore.getState().resetCommunitySettingsStore();
    testState.community.suggested = { uiType: 'author', avatarUrl: 'https://example.com/old.png', bannerUrl: 'https://example.com/banner.png' };
    await render();
    expect(container.querySelector('[name="primaryColor"]')).toBeNull();
    const input = container.querySelector<HTMLInputElement>('#profile-avatar-url')!;
    expect(input.value).toBe('https://example.com/old.png');
    await changeInput(input, 'https://example.com/new.png');
    await act(async () => getButton('save_options').click());
    expect(testState.lastEditOptions?.suggested).toEqual({ ...testState.community.suggested, avatarUrl: 'https://example.com/new.png' });
    await changeInput(input, '');
    await act(async () => getButton('save_options').click());
    expect(testState.lastEditOptions?.suggested).toEqual({ uiType: 'author', bannerUrl: 'https://example.com/banner.png' });
    expect(testState.lastEditOptions?.settings).toEqual(testState.community.settings);
  });

  it('edits the title without rendering unrelated fields and keeps the complete latest save options', async () => {
    await render();
    const description = container.querySelector('textarea');
    expect(description?.value).toBe('Original description');
    await act(async () => getButton('formatting_help').click());
    expect(getButton('hide_help').getAttribute('aria-expanded')).toBe('true');
    await act(async () => getButton('preview').click());
    await act(async () => getButton('show_settings').click());
    testState.t.mockClear();

    await changeInput(getInput('Original title'), 'Edited title');

    expect(testState.t).toHaveBeenCalledWith('title');
    for (const field of ['description', 'address', 'rules', 'moderators', 'challenges', 'json_settings']) {
      expect(testState.t).not.toHaveBeenCalledWith(field);
    }
    expect(container.querySelector('[data-testid="preview"]')?.textContent).toBe('Original description');
    expect(getButton('hide_settings')).toBeDefined();
    expect(getInput('Original rule')).toBeDefined();
    expect(getInput('owner.bso')).toBeDefined();
    expect(getInput('3')).toBeDefined();
    expect(testState.lastEditOptions).toMatchObject({
      communityAddress: 'example.bso',
      title: 'Edited title',
      description: 'Original description',
      rules: ['Original rule'],
      roles: { 'owner.bso': { role: 'owner' } },
      settings: testState.community.settings,
    });

    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
  });

  it('asks before enabling node-side link requests and never needs consent to turn them off', async () => {
    const rpc = 'ws://localhost:9138';
    const pkcOptions = { pkcRpcClientsOptions: [rpc] };
    vi.stubGlobal('electronApi', { isElectron: true });
    vi.stubGlobal('defaultPkcOptions', pkcOptions);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    testState.account = {
      ...testState.account,
      id: 'alice',
      pkcOptions,
      pkc: { clients: { pkcRpcClients: { [rpc]: {} } }, communities: [{ publicKey: PUBLIC_KEY, address: 'example.bso' }] },
    };
    testState.community.publicKey = PUBLIC_KEY;
    testState.community.settings.fetchThumbnailUrlsProxyUrl = 'https://proxy.example';
    await render();
    await act(async () => getButton('show_settings').click());
    const option = container.querySelector<HTMLInputElement>('[name="fetchThumbnailUrls"]');
    expect(option?.checked).toBe(false);
    expect(document.getElementById(option!.getAttribute('aria-describedby')!)?.textContent).toBe('community_thumbnail_warning');
    await act(async () => option!.click());
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledWith('community_thumbnail_warning');
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(testState.lastEditOptions?.settings).toEqual({ ...testState.community.settings, fetchThumbnailUrls: true });
    await act(async () => option!.click());
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(2);
    expect(testState.lastEditOptions?.settings).toEqual({ ...testState.community.settings, fetchThumbnailUrls: false });
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('edits pending approval on the challenge itself without rewriting its plugin options or exemptions', async () => {
    await render();
    await act(async () => getButton('show_settings').click());
    const approval = container.querySelector<HTMLInputElement>('#community-challenge-0-approval');
    expect(approval?.checked).toBe(false);
    await act(async () => approval!.click());
    await changeInput(getInput('3'), '5');
    expect(testState.lastEditOptions?.settings.challenges[0]).toEqual({
      ...testState.community.settings.challenges[0],
      options: { difficulty: '5' },
      pendingApproval: true,
    });
    await act(async () => approval!.click());
    expect(testState.lastEditOptions?.settings.challenges[0].pendingApproval).toBe(false);
  });

  it('updates each field from its store subscription and keeps challenge option and exclusion edits live', async () => {
    await render();

    await act(async () => {
      useCommunitySettingsStore.getState().setCommunitySettingsStore({
        title: 'Updated title',
        description: 'Updated description',
        address: 'updated.bso',
        rules: ['Updated rule'],
        roles: { 'moderator.bso': { role: 'moderator' } },
      });
    });

    expect(getInput('Updated title')).toBeDefined();
    expect(container.querySelector('textarea')?.value).toBe('Updated description');
    expect(getInput('updated.bso')).toBeDefined();
    expect(getInput('Updated rule')).toBeDefined();
    expect(getInput('moderator.bso')).toBeDefined();

    await act(async () => getButton('show_settings').click());
    testState.t.mockClear();
    await changeInput(getInput('3'), '5');
    expect(testState.lastEditOptions?.settings.challenges[0].options.difficulty).toBe('5');
    expect(testState.t).toHaveBeenCalledWith('challenges');
    expect(testState.t).not.toHaveBeenCalledWith('title');

    await act(async () => (container.querySelector('[title="delete group"]') as HTMLElement).click());
    expect(container.querySelectorAll('[title="delete group"]')).toHaveLength(1);
    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ publicationType: { reply: true } }]);

    await act(async () => getButton('Add Group').click());
    expect(container.querySelectorAll('[title="delete group"]')).toHaveLength(2);
    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ publicationType: { reply: true } }, {}]);

    // pkc-js refuses the old `role` field, so the role checkboxes write `roles`
    const moderatorCheckbox = Array.from(container.querySelectorAll('label'))
      .find((label) => label.textContent === 'is moderator')
      ?.querySelector('input') as HTMLInputElement;
    await act(async () => moderatorCheckbox.click());
    const groups: Record<string, unknown>[] = testState.lastEditOptions?.settings.challenges[0].exclude;
    expect(groups.flatMap((group) => (group.roles as string[] | undefined) ?? [])).toEqual(['moderator']);
    expect(groups.some((group) => 'role' in group)).toBe(false);
  });

  it('keeps names, public keys and group controls attached to the right challenge exclusions', async () => {
    await render();
    await act(async () => getButton('show_settings').click());
    const addresses = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[id$="-addresses"]'));
    for (const button of Array.from(container.querySelectorAll('button')).filter((item) => item.textContent === 'Show Group Settings')) {
      await act(async () => button.click());
    }
    expect(addresses()).toHaveLength(2);
    const hint = (field: HTMLInputElement) => document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(addresses()[0].labels?.[0]?.textContent).toBe('challenge_authors_label');
    expect(hint(addresses()[0])).toBe('challenge_authors_help');
    await changeInput(addresses()[0], 'alice.bso, ');
    expect(addresses()[0].value).toBe('alice.bso, ');
    await changeInput(addresses()[1], 'bob.bso, 12D3KooWKey');
    expect(hint(addresses()[0])).toBe('challenge_authors_help');
    expect(hint(addresses()[1])).toBe('challenge_authors_both');
    await act(async () => (container.querySelector('[title="delete group"]') as HTMLElement).click());
    expect(addresses()[0].value).toBe('bob.bso, 12D3KooWKey');
    expect(hint(addresses()[0])).toBe('challenge_authors_both');
    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ publicationType: { reply: true }, names: ['bob.bso'], publicKeys: ['12D3KooWKey'] }]);
    await changeInput(addresses()[0], '');
    expect(testState.lastEditOptions?.settings.challenges[0].exclude).toEqual([{ publicationType: { reply: true } }]);
  });

  it('opens the new exclude group without expanding previously closed groups', async () => {
    await render();
    await act(async () => getButton('show_settings').click());
    await act(async () => getButton('Add Group').click());
    const controls = Array.from(container.querySelectorAll('button')).filter((button) => button.textContent?.endsWith('Group Settings'));
    expect(controls.map((button) => button.textContent)).toEqual(['Show Group Settings', 'Show Group Settings', 'Hide Group Settings']);
  });

  it('changes post link rules without dropping other current features', async () => {
    testState.community = { ...testState.community, features: { requirePostLink: true, maxPostGalleryItems: 3 } };
    await render();
    const requireLink = container.querySelector<HTMLInputElement>('input[name="requirePostLink"]');
    const requireMedia = container.querySelector<HTMLInputElement>('input[name="requirePostLinkIsMedia"]');
    expect(requireLink?.checked).toBe(true);
    expect(requireMedia?.checked).toBe(false);
    expect(testState.lastEditOptions).not.toHaveProperty('features');

    await act(async () => requireMedia!.click());
    await changeInput(container.querySelector<HTMLInputElement>('input[aria-label="gallery"]')!, '5');
    expect(testState.lastEditOptions?.features).toEqual({ requirePostLink: true, requirePostLinkIsMedia: true, maxPostGalleryItems: 5 });

    await act(async () => requireMedia!.click());
    await act(async () => requireLink!.click());
    expect(testState.lastEditOptions?.features).toEqual({ maxPostGalleryItems: 5 });
  });

  it('sets the post gallery limit with the community features it keeps', async () => {
    testState.community = { ...testState.community, features: { requirePostLink: true } };
    await render();
    const limit = container.querySelector<HTMLInputElement>('input[aria-label="gallery"]')!;
    expect(limit.value).toBe('');
    expect(testState.t).toHaveBeenCalledWith('gallery_setting_info', { max: 20 });

    await changeInput(limit, '5');
    expect(limit.value).toBe('5');
    expect(testState.lastEditOptions?.features).toEqual({ requirePostLink: true, maxPostGalleryItems: 5 });

    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
  });

  it('gives the registry the community public key even after an address edit', async () => {
    const publicKey = '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy';
    testState.community.publicKey = publicKey;
    await render();
    await changeInput(getInput('example.bso'), 'new-name.bso');

    const help = Array.from(container.querySelectorAll('span')).find((span) => span.textContent === '[?]');
    expect(help).toBeDefined();
    await act(async () => help!.click());
    expect(window.alert).toHaveBeenCalledExactlyOnceWith(
      `bso_address_registry_step\nhttps://chain.bitsocial.net/names/\nbso_address_record_step\n${publicKey}\nbso_community_address_finish`,
    );
  });

  it('initializes the create form default challenge and passes the edited draft to the create hook', async () => {
    testState.pathname = '/communities/create';
    testState.community = {};
    await render();

    expect(testState.lastCreateOptions?.settings.challenges).toEqual([{ name: 'captcha-canvas-v3', options: { difficulty: '2' } }]);
    await changeInput(getInput(''), 'New community');
    expect(testState.lastCreateOptions?.title).toBe('New community');
    expect(testState.lastCreateOptions?.settings.challenges[0].options.difficulty).toBe('2');

    await act(async () => getButton('create_community').click());
    expect(testState.createCommunity).toHaveBeenCalledOnce();
  });

  it('keeps directory proposals optional when creating locally in the old interface', async () => {
    testState.pathname = '/communities/create';
    testState.community = {};
    await render();
    const choice = container.querySelector<HTMLSelectElement>('#community-directory')!;
    expect(choice.value).toBe('');
    expect(container.textContent).toContain('create_default_communities_notice');
    expect(testState.lastCreateOptions?.rules).toEqual([]);
    await act(async () => {
      choice.value = 'cats';
      choice.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(testState.lastCreateOptions?.rules).toEqual(['Only cats']);
    expect(testState.lastCreateOptions).not.toHaveProperty('proposedDirectory');
  });

  it('clears the local profile flag only after a successful deletion', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    testState.community.suggested = { uiType: 'author' };
    useProfileStore.getState().update('example.bso', { local: true });
    testState.deleteCommunity.mockRejectedValueOnce(new Error('offline'));
    await render();
    await act(async () => getButton('delete').click());
    expect(useProfileStore.getState().profiles['example.bso'].local).toBe(true);
    await act(async () => getButton('delete').click());
    expect(useProfileStore.getState().profiles['example.bso'].local).toBe(false);
  });

  it('starts the create form from a blank draft after the settings of another community were open', async () => {
    testState.community.roles = { 'other-owner.bso': { role: 'owner' } };
    await render();
    expect(useCommunitySettingsStore.getState().communityAddress).toBe('example.bso');

    // the create route mounts a new CommunitySettings instance
    act(() => root.unmount());
    root = createRoot(container);
    testState.pathname = '/communities/create';
    testState.community = {};
    await render();

    expect(testState.lastCreateOptions).not.toHaveProperty('address');
    expect(testState.lastCreateOptions).not.toHaveProperty('communityAddress');
    expect(testState.lastCreateOptions?.title).toBeUndefined();
    expect(testState.lastCreateOptions?.rules).toEqual([]);
    expect(testState.lastCreateOptions?.roles).toEqual({ 'owner.bso': { role: 'owner' } });
    expect(testState.lastCreateOptions?.settings.challenges).toEqual([{ name: 'captcha-canvas-v3', options: { difficulty: '2' } }]);
    expect(Array.from(container.querySelectorAll('input')).some((input) => input.value === 'Original title' || input.value === 'Original rule')).toBe(false);
  });

  it('keeps the create draft when the create form is opened again', async () => {
    testState.pathname = '/communities/create';
    testState.community = {};
    await render();
    await changeInput(getInput(''), 'Draft community');

    act(() => root.unmount());
    root = createRoot(container);
    await render();

    expect(getInput('Draft community')).toBeDefined();
    expect(testState.lastCreateOptions?.title).toBe('Draft community');
  });

  it('alerts the outcome of each save rather than the error from before it', async () => {
    // like the hooks, publishCommunityEdit reports a failure through onError and resolves
    testState.publishCommunityEdit.mockImplementationOnce(async () => testState.lastEditOptions?.onError?.(new Error('edit failed')));
    await render();

    await act(async () => getButton('save_options').click());
    expect(window.alert).toHaveBeenCalledExactlyOnceWith('edit failed');

    vi.mocked(window.alert).mockClear();
    await act(async () => getButton('save_options').click());
    expect(window.alert).toHaveBeenCalledExactlyOnceWith('settings_saved');
  });

  it('asks before replacing the community name, and publishes nothing when the owner declines', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await render();
    await changeInput(getInput('example.bso'), 'renamed.bso');

    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledExactlyOnceWith('change_address_confirm');
    expect(testState.t).toHaveBeenCalledWith('change_address_confirm', expect.objectContaining({ oldAddress: 'example.bso', newAddress: 'renamed.bso' }));
    expect(testState.publishCommunityEdit).not.toHaveBeenCalled();
    expect(window.alert).not.toHaveBeenCalled();
    expect(getInput('renamed.bso')).toBeDefined();

    let publishedAddress: unknown;
    testState.publishCommunityEdit.mockImplementationOnce(async () => (publishedAddress = testState.lastEditOptions?.address));
    confirm.mockReturnValue(true);
    await act(async () => getButton('save_options').click());
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
    expect(publishedAddress).toBe('renamed.bso');
    expect(window.alert).toHaveBeenCalledExactlyOnceWith('settings_saved');
  });

  const acceptEdit = async () => testState.lastEditOptions?.onChallengeVerification({ challengeSuccess: true });

  it('asks about the last accepted name until the community updates, then about its current one, and never twice about one rename', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    testState.publishCommunityEdit.mockImplementation(acceptEdit);
    await render();
    await changeInput(getInput('example.bso'), 'renamed.bso');
    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledOnce();

    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledOnce();
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(2);

    await changeInput(getInput('renamed.bso'), 'example.bso');
    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(3);
    expect(testState.t).toHaveBeenCalledWith('change_address_confirm', expect.objectContaining({ oldAddress: 'renamed.bso', newAddress: 'example.bso' }));

    await changeInput(getInput('example.bso'), 'renamed.bso');
    testState.community = { ...testState.community, address: 'elsewhere.bso' };
    await render();
    await act(async () => getButton('save_options').click());
    expect(testState.t).toHaveBeenCalledWith('change_address_confirm', expect.objectContaining({ oldAddress: 'elsewhere.bso', newAddress: 'renamed.bso' }));
  });

  it('follows a rename made elsewhere when the owner has not changed the address, and saves other changes without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    testState.publishCommunityEdit.mockImplementation(acceptEdit);
    await render();
    await changeInput(getInput('example.bso'), 'renamed.bso');
    await act(async () => getButton('save_options').click());
    testState.community = { ...testState.community, address: 'renamed.bso' };
    await render();
    confirm.mockClear();

    // the saved rename is not mistaken for a pending one when another session changes the name back
    testState.community = { ...testState.community, address: 'example.bso' };
    await render();
    expect(getInput('example.bso')).toBeDefined();
    await changeInput(getInput('Original title'), 'Edited title');
    await act(async () => getButton('save_options').click());
    expect(confirm).not.toHaveBeenCalled();
    expect(testState.lastEditOptions).toMatchObject({ title: 'Edited title' });
    expect(testState.lastEditOptions).not.toHaveProperty('address');

    await changeInput(getInput('example.bso'), 'renamed.bso');
    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('sends a rename again, and asks about the real name, when the community rejected it after it was sent', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await render();
    await changeInput(getInput('example.bso'), 'renamed.bso');
    await act(async () => getButton('save_options').click());
    await act(async () => testState.lastEditOptions?.onChallengeVerification({ challengeSuccess: false }));

    expect(testState.lastEditOptions?.address).toBe('renamed.bso');
    await act(async () => getButton('save_options').click());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(testState.publishCommunityEdit).toHaveBeenCalledTimes(2);

    await changeInput(getInput('renamed.bso'), 'other.bso');
    await act(async () => getButton('save_options').click());
    expect(testState.t).toHaveBeenCalledWith('change_address_confirm', expect.objectContaining({ oldAddress: 'example.bso', newAddress: 'other.bso' }));
  });

  it('still asks about the name after a save that left the address blank', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await render();
    await changeInput(getInput('example.bso'), ' ');
    await act(async () => getButton('save_options').click());
    expect(confirm).not.toHaveBeenCalled();
    expect(testState.lastEditOptions).not.toHaveProperty('address');

    await changeInput(getInput(' '), 'renamed.bso');
    await act(async () => getButton('save_options').click());
    expect(testState.t).toHaveBeenCalledWith('change_address_confirm', expect.objectContaining({ oldAddress: 'example.bso', newAddress: 'renamed.bso' }));
  });

  it.each([
    ['adds a first name', PUBLIC_KEY, 'example.bso'],
    ['drops the name', 'example.bso', PUBLIC_KEY],
    ['keeps the name', 'example.bso', 'example.bso'],
  ])('saves without asking when the edit %s', async (_, address, newAddress) => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    testState.community.address = address;
    await render();
    if (newAddress !== address) await changeInput(getInput(address), newAddress);

    await act(async () => getButton('save_options').click());
    expect(confirm).not.toHaveBeenCalled();
    expect(testState.publishCommunityEdit).toHaveBeenCalledOnce();
  });

  it('alerts a failed create', async () => {
    testState.pathname = '/communities/create';
    testState.community = {};
    testState.createCommunity.mockImplementationOnce(async () => testState.lastCreateOptions?.onError?.(new Error('create failed')));
    await render();

    await act(async () => getButton('create_community').click());
    expect(window.alert).toHaveBeenCalledExactlyOnceWith('create failed');
  });

  it('enables delete and save again after a failed delete', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    testState.deleteCommunity.mockRejectedValueOnce(new Error('delete failed'));
    await render();

    await act(async () => getButton('delete').click());

    expect(window.alert).toHaveBeenCalledWith('failed deleting community: delete failed');
    expect(getButton('delete').disabled).toBe(false);
    expect(getButton('save_options').disabled).toBe(false);
    expect(testState.navigate).not.toHaveBeenCalled();
  });
});
