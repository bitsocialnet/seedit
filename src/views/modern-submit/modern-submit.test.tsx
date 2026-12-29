// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePublishPostStore from '../../stores/use-publish-post-store';
import ModernSubmit from './modern-submit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  submitPost: vi.fn(),
  isSubmitting: false,
  account: {} as Record<string, unknown>,
  maxGalleryItems: 0,
  galleryError: undefined as string | undefined,
  linkRequirementError: undefined as string | undefined,
  // upload boxes taken off the page, each ending the batch of uploads it owned
  dropzoneUnmounts: 0,
  subscriptions: ['first.bso', 'second.bso'] as string[] | undefined,
}));

// Profile preferences can migrate a hosted profile, which these submit views never do.
vi.mock('../../hooks/use-forge-hosting', () => ({ updateForgeHosting: vi.fn() }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ ...testState.account, subscriptions: testState.subscriptions }),
  useCommunity: () => undefined,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../hooks/use-submit-post', async () => {
  const { default: useStore } = await import('../../stores/use-publish-post-store');
  const useSubmitPostMock = () => ({
    communityAddress: useStore((state) => state.communityAddress),
    community: undefined,
    shortAddress: undefined,
    isOffline: false,
    offlineTitle: '',
    maxGalleryItems: testState.maxGalleryItems,
    galleryError: testState.galleryError,
    linkRequirementError: testState.linkRequirementError,
    submitPost: testState.submitPost,
    isSubmitting: testState.isSubmitting,
  });
  return { default: useSubmitPostMock };
});
vi.mock('../../hooks/use-post-media-dropzone', async () => {
  const { useEffect } = await import('react');
  const { default: useStore } = await import('../../stores/use-publish-post-store');
  // Like the real hook, it shows an upload while the draft waits for one.
  const usePostMediaDropzoneMock = () => {
    const isUploadingMedia = useStore((state) => state.mediaUpload !== undefined);
    useEffect(
      () => () => {
        testState.dropzoneUnmounts++;
      },
      [],
    );
    return {
      fileKinds: ['image'],
      uploadPhase: isUploadingMedia ? 'uploading' : null,
      freeSlots: 1,
      getRootProps: () => ({}),
      getInputProps: () => ({}),
      isDragActive: false,
      chooseFile: vi.fn(),
    };
  };
  return { default: usePostMediaDropzoneMock };
});
vi.mock('../../hooks/use-default-subscriptions', () => ({ useDefaultSubscriptionAddresses: () => ['default.bso'] }));
vi.mock('../../components/crosspost-preview', () => ({ default: () => null }));
vi.mock('../../components/markdown', () => ({ default: ({ content }: { content: string }) => createElement('div', { 'data-preview': true }, content) }));
vi.mock('../../components/modern-community-about', () => ({ default: () => null }));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  modernStyles: {},
}));
vi.mock('../../components/modern-post-card', () => ({ PostMedia: ({ link }: { link: string }) => createElement('div', { 'data-media': link }) }));

let container: HTMLDivElement;
let root: Root;

const postButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const chip = (address: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find((button) => button.title === address)!;

// React tracks a controlled field's value, so a typed value goes through the native setter.
const type = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!;
  await act(async () => {
    setter.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('ModernSubmit', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    testState.subscriptions = ['first.bso', 'second.bso'];
    testState.isSubmitting = false;
    testState.maxGalleryItems = 0;
    testState.galleryError = undefined;
    testState.linkRequirementError = undefined;
    testState.account = {};
    testState.dropzoneUnmounts = 0;
    usePublishPostStore.getState().resetPublishPostStore();
    // the reset leaves the upload flag to the form that owns it
    usePublishPostStore.getState().setMediaUpload(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSubmit)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('discloses public copies and lets the author opt out before posting to another community', async () => {
    testState.account = { signer: { address: 'author-key' }, forgeHosting: { signedIn: {}, profile: { address: 'author-key' } } };
    await act(async () => chip('first.bso').click());
    const checkbox = () => container.querySelector<HTMLInputElement>('input[type=checkbox]');
    expect(checkbox()?.checked).toBe(true);
    expect(container.textContent).toContain('profile_backup');
    await act(async () => checkbox()!.click());
    expect(checkbox()?.checked).toBe(false);
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'author-key' }));
    expect(checkbox()).toBeNull();
  });

  it('shows a community link requirement and stops an otherwise valid submission', async () => {
    testState.linkRequirementError = 'post_requires_media';
    await act(async () => chip('second.bso').click());
    await type(container.querySelector<HTMLTextAreaElement>('#modern-submit-title')!, 'A title');
    expect(container.textContent).toContain('post_requires_media');
    expect(postButton().disabled).toBe(true);
    await act(async () => postButton().closest('form')!.requestSubmit());
    expect(testState.submitPost).not.toHaveBeenCalled();
  });

  it('lets the author dismiss an upload warning without losing the draft', async () => {
    await type(container.querySelector<HTMLTextAreaElement>('#modern-submit-title')!, 'Draft title');
    await act(async () => usePublishPostStore.getState().setMediaWarning({ key: 'gallery_limit_alert', max: 2 }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('gallery_limit_alert');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="dismiss"]')!.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(usePublishPostStore.getState().title).toBe('Draft title');
  });

  it('blocks both the button and a keyboard submission while the first post is saving', async () => {
    testState.isSubmitting = true;
    await act(async () => chip('second.bso').click());
    await type(container.querySelector<HTMLTextAreaElement>('#modern-submit-title')!, 'Corrected');
    expect(postButton().disabled).toBe(true);
    await act(async () => postButton().closest('form')!.requestSubmit());
    expect(testState.submitPost).not.toHaveBeenCalled();
  });

  it('posts only once a community and a title are chosen', async () => {
    expect(postButton().disabled).toBe(true);

    await act(async () => chip('second.bso').click());
    expect(usePublishPostStore.getState().communityAddress).toBe('second.bso');
    expect(chip('second.bso').getAttribute('aria-pressed')).toBe('true');
    expect(postButton().disabled).toBe(true);

    await type(container.querySelector<HTMLTextAreaElement>('#modern-submit-title')!, 'A title');
    expect(postButton().disabled).toBe(false);

    await act(async () => postButton().closest('form')!.requestSubmit());
    expect(testState.submitPost).toHaveBeenCalledTimes(1);
  });

  it('suggests default communities to an account without subscriptions', async () => {
    testState.subscriptions = undefined;
    // A fresh mount, since the compiled form keeps its fields from re-rendering for the same props.
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSubmit)));
    expect(chip('default.bso')).toBeDefined();
    expect(container.textContent).toContain('submit_subscriptions_notice');
  });

  it('flags an invalid link and keeps the post from publishing', async () => {
    await act(async () => chip('first.bso').click());
    await type(container.querySelector<HTMLTextAreaElement>('#modern-submit-title')!, 'A title');
    const link = container.querySelector<HTMLInputElement>('#modern-submit-link')!;

    await type(link, 'not a url');
    expect(link.getAttribute('aria-invalid')).toBe('true');
    expect(container.textContent).toContain('invalid_url_alert');
    expect(postButton().disabled).toBe(true);

    await type(link, 'https://example.com/image.png');
    expect(link.getAttribute('aria-invalid')).toBe('false');
    expect(container.querySelector('[data-media]')?.getAttribute('data-media')).toBe('https://example.com/image.png');
    expect(postButton().disabled).toBe(false);
  });

  it('marks the draft as a spoiler or NSFW', async () => {
    const toggle = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="group"] button')).find((button) => button.textContent === label)!;
    await act(async () => toggle('spoiler').click());
    await act(async () => toggle('nsfw').click());
    expect(usePublishPostStore.getState()).toMatchObject({ spoiler: true, nsfw: true });

    await act(async () => toggle('spoiler').click());
    expect(usePublishPostStore.getState().spoiler).toBeUndefined();
  });

  it('offers a gallery after the link only when the community takes one, and adds media URLs to it', async () => {
    const remount = async () => {
      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () => root.render(createElement(ModernSubmit)));
    };
    await type(container.querySelector<HTMLInputElement>('#modern-submit-link')!, 'https://example.com/a.png');
    expect(container.querySelector('#modern-submit-gallery-url')).toBeNull();

    testState.maxGalleryItems = 2;
    await remount();
    const galleryUrl = () => container.querySelector<HTMLInputElement>('#modern-submit-gallery-url')!;
    const addButton = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'add')!;

    await type(galleryUrl(), 'https://example.com/page');
    await act(async () => addButton().click());
    expect(galleryUrl().getAttribute('aria-invalid')).toBe('true');
    expect(container.textContent).toContain('gallery_item_not_media_alert');

    await type(galleryUrl(), 'https://example.com/b.mp4');
    await act(async () => addButton().click());
    expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://example.com/b.mp4', htmlTagName: 'video' }]);
    expect(container.querySelector('li video')?.getAttribute('src')).toBe('https://example.com/b.mp4');
    expect(container.textContent).toContain('1/2');
  });

  it('keeps a gallery upload mounted and shown after URLs fill the gallery', async () => {
    testState.maxGalleryItems = 1;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSubmit)));
    await type(container.querySelector<HTMLInputElement>('#modern-submit-link')!, 'https://example.com/article');
    const unmountsBefore = testState.dropzoneUnmounts;

    await act(async () => usePublishPostStore.getState().setMediaUpload('gallery'));
    await type(container.querySelector<HTMLInputElement>('#modern-submit-gallery-url')!, 'https://example.com/b.jpg');
    await act(async () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'add')!
        .click(),
    );

    expect(container.querySelector('#modern-submit-gallery-url')).toBeNull();
    expect(testState.dropzoneUnmounts).toBe(unmountsBefore);
    expect(Array.from(container.querySelectorAll('[role="status"]')).some((status) => status.textContent?.includes('uploading'))).toBe(true);
  });

  it('offers a file for an empty link when the gallery is full', async () => {
    testState.maxGalleryItems = 1;
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ gallery: [{ url: 'https://example.com/b.jpg', htmlTagName: 'img' }] });
    });
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSubmit)));

    expect(container.querySelector('#modern-submit-gallery-url')).toBeNull();
    expect(container.textContent).toContain('drop_here_or');
  });

  it('keeps a gallery the community does not take from publishing', async () => {
    testState.galleryError = 'gallery_not_allowed_alert';
    await act(async () => {
      usePublishPostStore
        .getState()
        .setPublishPostStore({ communityAddress: 'first.bso', title: 'A title', gallery: [{ url: 'https://example.com/b.png', htmlTagName: 'img' }] });
    });
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(ModernSubmit)));

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('gallery_not_allowed_alert');
    expect(container.querySelector('button[aria-label="remove"]')).not.toBeNull();
    expect(postButton().disabled).toBe(true);
  });
});
