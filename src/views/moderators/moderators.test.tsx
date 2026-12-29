// @vitest-environment jsdom

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModernCommunityAbout from '../../components/modern-community-about';
import Moderators from './moderators';
import useUiModeStore from '../../stores/use-ui-mode-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => ({ community: {} as Record<string, unknown>, useCommunity: vi.fn() }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCommunity: state.useCommunity,
  useAccount: () => ({ id: 'alice', author: { address: 'alice.bso' } }),
}));
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: { count?: number }) => (values?.count ? key + '-' + values.count : key) }) }));
vi.mock('../../hooks/use-scroll-to-top', () => ({ default: () => {} }));
vi.mock('../../hooks/use-resolved-community-route', () => ({ default: () => ({ communityAddress: 'example.bso' }) }));
vi.mock('../../hooks/use-community-subscription', () => ({ default: () => ({}) }));
vi.mock('../../components/modern-community-avatar', () => ({ default: () => null }));
vi.mock('../../components/markdown', () => ({ default: () => null }));
vi.mock('../../components/error-display', () => ({ default: ({ error }: { error: Error }) => <p role='alert'>{error.message}</p> }));
vi.mock('../../components/modern-layout', () => ({
  modernStyles: {},
  ModernColumns: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  ModernRailSection: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
}));

describe('community moderation team', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = (view: ReactNode) => act(async () => root.render(<MemoryRouter>{view}</MemoryRouter>));
  const profiles = () => container.querySelectorAll('a[href^="/u/"]');
  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    state.community = {
      title: 'The news',
      roles: {
        'owner.bso': { role: 'owner' },
        'admin.bso': { role: 'admin' },
        'retired.bso': { role: 'unknown' },
        ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => ['mod-' + i + '.bso', { role: 'moderator' }])),
      },
    };
    state.useCommunity.mockImplementation(() => state.community);
  });
  afterEach(() => act(() => root.unmount()));

  it('links from the modern preview to the full team and counts only the hidden team members', async () => {
    await render(<ModernCommunityAbout community={state.community} communityAddress='example.bso' />);
    expect(profiles()).toHaveLength(10);
    expect(container.querySelector('a[href="/s/example.bso/about/moderators"]')?.textContent).toBe('more_moderators-3');
    expect(container.querySelector('details')).toBeNull();
  });

  it('keeps the team link available alongside the member’s author flair picker', async () => {
    const community = { ...state.community, publicKey: 'key', features: { authorFlairs: true }, flairs: { author: [{ text: 'Reporter' }] } };
    await render(<ModernCommunityAbout community={community} communityAddress='example.bso' />);
    expect(container.querySelector('details summary')?.textContent).toContain('u/alice.bso');
    expect(container.querySelector('details fieldset')?.textContent).toContain('Reporter');
    expect(profiles()).toHaveLength(10);
    expect(container.querySelector('a[href="/s/example.bso/about/moderators"]')).not.toBeNull();
  });

  it.each([false, true])('links every current team member and the community (modern %s)', async (modern) => {
    useUiModeStore.setState({ uiMode: modern ? 'modern' : 'old' });
    await render(<Moderators />);
    expect(Boolean(container.querySelector('main'))).toBe(modern);
    expect(state.useCommunity).toHaveBeenCalledWith({ community: { name: 'example.bso' } });
    expect(document.title).toBe('about_moderation_team - The news - Seedit');
    expect(container.querySelector('a[href="/s/example.bso"]')?.textContent).toBe('The news');
    expect(profiles()).toHaveLength(13);
    expect(profiles()[0].parentElement?.textContent).toBe('u/owner.bsoowner');
    expect(profiles()[1].parentElement?.textContent).toBe('u/admin.bsoadmin');
    expect(profiles()[12].getAttribute('href')).toBe('/u/mod-10.bso');
    expect(container.textContent).not.toContain('retired.bso');
  });

  it.each([
    [{}, 'loading'],
    [{ roles: {} }, 'nothing_found'],
    [{ firstLoadFailed: true, lastRetriableError: new Error('Try again') }, 'Try again'],
    [{ state: 'failed' }, 'failed'],
  ] as const)('distinguishes loading, empty and failed communities', async (community, expected) => {
    state.community = community;
    await render(<Moderators />);
    expect(container.querySelector('[role]')?.textContent).toBe(expected);
    expect(profiles()).toHaveLength(0);
  });
});
