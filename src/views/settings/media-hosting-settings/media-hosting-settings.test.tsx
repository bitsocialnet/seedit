// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMediaHostingRuntime, getProviderAvailabilitySnapshot, subscribeProviderAvailability } from '../../../lib/media-hosting';
import { isForgeImagesHostname } from '../../../lib/media-hosting/forge-images-config';
import useMediaHostingStore from '../../../stores/use-media-hosting-store';
import MediaHostingSettings from './media-hosting-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../lib/media-hosting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/media-hosting')>()),
  getMediaHostingRuntime: vi.fn(() => 'web'),
  getProviderAvailabilitySnapshot: vi.fn(() => ({})),
  // No network probes in tests.
  subscribeProviderAvailability: vi.fn(() => () => {}),
}));

vi.mock('../../../lib/media-hosting/forge-images-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/media-hosting/forge-images-config')>()),
  isForgeImagesHostname: vi.fn(() => true),
}));

let container: HTMLDivElement;
let root: Root;

const render = () => act(() => root.render(createElement(MediaHostingSettings)));
const radio = (value: string) => container.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
const radioValues = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((input) => input.value);

describe('MediaHostingSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMediaHostingRuntime).mockReturnValue('web');
    vi.mocked(getProviderAvailabilitySnapshot).mockReturnValue({});
    vi.mocked(isForgeImagesHostname).mockReturnValue(true);
    useMediaHostingStore.setState({ uploadMode: 'preferred', preferredProvider: 'forge', providerOrder: undefined });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('offers Forge Images, checked by default, or no uploads on web', () => {
    render();

    expect(radioValues()).toEqual(['forge', 'none']);
    expect(radio('forge')?.checked).toBe(true);
    expect(container.textContent).toContain('images.bitsocialforge.com');
    expect(container.textContent).toContain('media_hosting_more_providers_in_apps');
    expect(subscribeProviderAvailability).toHaveBeenCalledWith(expect.any(Function), 'web');
  });

  it('shows uploads as off, and why, on a web host Forge Images does not accept', () => {
    vi.mocked(isForgeImagesHostname).mockReturnValue(false);
    render();

    expect(radioValues()).toEqual(['none']);
    expect(radio('none')?.checked).toBe(true);
    expect(container.textContent).toContain('media_hosting_unavailable_on_site');
  });

  it('turns uploads off', () => {
    render();

    act(() => radio('none')?.click());

    expect(useMediaHostingStore.getState().uploadMode).toBe('none');
    expect(radio('none')?.checked).toBe(true);
    expect(radio('forge')?.checked).toBe(false);
  });

  it('lists Random and the automated providers in the desktop app, and switches the preferred one', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('electron');
    render();

    expect(radioValues()).toEqual(['random', 'ordered', 'forge', 'catbox', 'imgur', 'imgbb', 'none']);
    expect(container.textContent).not.toContain('media_hosting_more_providers_in_apps');

    act(() => radio('catbox')?.click());
    expect(useMediaHostingStore.getState()).toMatchObject({ uploadMode: 'preferred', preferredProvider: 'catbox' });

    act(() => radio('random')?.click());
    expect(useMediaHostingStore.getState().uploadMode).toBe('random');
    expect(radio('catbox')?.checked).toBe(false);
  });

  it('keeps exclusions when switching between shuffled and manual priority', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('android');
    render();
    act(() => radio('random')!.click());
    const checkbox = (id: string) => container.querySelector<HTMLInputElement>(`input[type="checkbox"][value="${id}"]`)!;
    expect(checkbox('catbox')?.checked).toBe(true);
    act(() => checkbox('catbox').click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['forge', 'imgur', 'imgbb']);
    expect(radio('random')?.checked).toBe(true);
    const up = container.querySelector<HTMLButtonElement>('button[aria-label*="Imgur"][aria-label*="media_hosting_move_up"]')!;
    act(() => up.click());
    expect(radio('ordered')?.checked).toBe(true);
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['imgur', 'forge', 'imgbb']);
    act(() => radio('random')!.click());
    expect(checkbox('catbox').checked).toBe(false);
    expect(JSON.parse(localStorage.getItem('media-hosting-storage')!).state.providerOrder).toEqual(['imgur', 'forge', 'imgbb']);
  });

  it('lets the last provider be disabled without silently re-enabling it on a mode change', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('electron');
    render();
    act(() => radio('ordered')!.click());
    const checkbox = (id: string) => container.querySelector<HTMLInputElement>(`input[type="checkbox"][value="${id}"]`)!;
    act(() => checkbox('forge').click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual([]);
    act(() => radio('random')!.click());
    expect(container.querySelector('input[type="checkbox"]:checked')).toBeNull();
    expect(container.querySelector('fieldset')?.textContent).toContain('media_hosting_none_tip');
    act(() => checkbox('imgur').click());
    expect(useMediaHostingStore.getState()).toMatchObject({ uploadMode: 'random', providerOrder: ['imgur'] });
  });

  it('keeps the edges of a priority list in place when a keyboard user activates a disabled direction', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('electron');
    useMediaHostingStore.setState({ uploadMode: 'ordered', providerOrder: ['imgbb', 'imgur'] });
    render();
    const disabled = container.querySelectorAll<HTMLButtonElement>('button[aria-disabled="true"]');
    expect(disabled).toHaveLength(2);
    act(() => disabled.forEach((button) => button.click()));
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['imgbb', 'imgur']);
  });

  it('starts priority with just the current host even after customizing a different list', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('electron');
    render();
    act(() => radio('random')!.click());
    act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"][value="catbox"]')!.click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['forge', 'imgur', 'imgbb']);

    act(() => radio('catbox')!.click());
    act(() => radio('ordered')!.click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['catbox']);
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked'), (input) => input.value)).toEqual(['catbox']);
  });

  it('starts a new ordered list with the current provider and allows adding another', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('electron');
    render();
    act(() => radio('ordered')!.click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['forge']);
    act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"][value="imgur"]')!.click());
    expect(useMediaHostingStore.getState().providerOrder).toEqual(['forge', 'imgur']);
    act(() => radio('none')!.click());
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('shows a stored provider the web app cannot use as Forge Images', () => {
    useMediaHostingStore.setState({ uploadMode: 'random', preferredProvider: 'imgur' });
    render();

    expect(radio('forge')?.checked).toBe(true);
  });

  it('disables a provider that is unreachable from this network and says why', () => {
    vi.mocked(getMediaHostingRuntime).mockReturnValue('android');
    vi.mocked(getProviderAvailabilitySnapshot).mockReturnValue({ imgur: 'unavailable' });
    render();

    expect(radio('imgur')?.disabled).toBe(true);
    expect(radio('catbox')?.disabled).toBe(false);
    expect(container.textContent).toContain('media_hosting_provider_unavailable');
  });

  it('keeps the only web provider selectable when its probe failed, so uploads can be turned back on', () => {
    useMediaHostingStore.setState({ uploadMode: 'none', preferredProvider: 'forge' });
    vi.mocked(getProviderAvailabilitySnapshot).mockReturnValue({ forge: 'unavailable' });
    render();

    expect(container.textContent).toContain('media_hosting_provider_unavailable');
    expect(radio('forge')?.disabled).toBe(false);
    act(() => radio('forge')?.click());
    expect(useMediaHostingStore.getState()).toMatchObject({ uploadMode: 'preferred', preferredProvider: 'forge' });
  });
});
