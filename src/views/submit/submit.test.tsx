// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FileRejection } from 'react-dropzone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SubmitPage from './submit';
import useChallengesStore from '../../stores/use-challenges-store';
import usePublishPostStore from '../../stores/use-publish-post-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  abandonPublish: vi.fn().mockResolvedValue(undefined),
  analyticsMock: vi.fn(),
  lastOptions: undefined as Record<string, any> | undefined,
  routeCommunityAddress: undefined as string | undefined,
  pendingIndex: undefined as number | undefined,
  navigate: vi.fn(),
  publishComment: vi.fn(),
  translate: vi.fn((key: string) => key),
  communityFieldRender: vi.fn(),
  uploadRender: vi.fn(),
  dropzoneOptions: undefined as { onDrop: (files: File[], rejections?: FileRejection[]) => void; accept: Record<string, string[]> } | undefined,
  openPicker: vi.fn(),
  platform: 'web',
  account: { subscriptions: [] } as Record<string, unknown>,
  communityChallenges: undefined as unknown,
  communityRecord: {} as Record<string, unknown>,
  communityListeners: new Set<() => void>(),
  mediaUpload: {
    uploadPhase: null as 'uploading' | 'checking' | null,
    fileKinds: ['image', 'video'] as string[],
    accept: { 'image/png': ['.png'], 'video/mp4': ['.mp4'] } as Record<string, string[]>,
    pickAndroidMedia: vi.fn(),
    rejectMedia: vi.fn(),
    uploadMedia: vi.fn(),
  },
  urlRender: vi.fn(),
  previewRender: vi.fn(),
  crosspostRender: vi.fn(),
}));

// the real module loads the hooks library's account store, which these mocked hooks leave uninitialized
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true, useSignIn: () => ({ available: false, signedIn: false }) }));
vi.mock('../../lib/analytics', () => ({ trackPostingEvent: (...args: unknown[]) => testState.analyticsMock(...args) }));

// Profile preferences can migrate a hosted profile, which these submit views never do.
vi.mock('../../hooks/use-forge-hosting', () => ({ updateForgeHosting: vi.fn() }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({
    ...testState.account,
    // The publish hook also reads the account ID. Only the community field reads subscriptions.
    get subscriptions() {
      testState.communityFieldRender();
      return testState.account.subscriptions;
    },
  }),
  // Like the real hook, a record that arrives re-renders the components reading it.
  useCommunity: () => {
    const challenges = React.useSyncExternalStore(
      (listener) => {
        testState.communityListeners.add(listener);
        return () => testState.communityListeners.delete(listener);
      },
      () => testState.communityChallenges,
    );
    return { rules: [], title: 'Example', challenges, ...testState.communityRecord };
  },
  useCrosspost: ({ crosspost }: { crosspost: { cid: string; comment: Record<string, any> } }) => {
    testState.crosspostRender();
    return { ...crosspost.comment, cid: crosspost.cid, isCommunityVerified: false };
  },
  usePublishComment: (options: Record<string, any>) => {
    testState.lastOptions = options;
    return { abandonPublish: testState.abandonPublish, index: testState.pendingIndex, publishComment: testState.publishComment };
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => testState.platform, isNativePlatform: () => false },
  registerPlugin: vi.fn(),
}));

vi.mock('../../hooks/use-media-upload', () => ({
  useMediaUpload: () => testState.mediaUpload,
}));

vi.mock('react-dropzone', () => ({
  ErrorCode: { FileInvalidType: 'file-invalid-type', TooManyFiles: 'too-many-files' },
  useDropzone: (options: { onDrop: (files: File[], rejections?: FileRejection[]) => void; accept: Record<string, string[]> }) => {
    testState.uploadRender();
    // react-dropzone always passes the rejected files, an empty list when there are none
    testState.dropzoneOptions = { ...options, onDrop: (files, rejections = []) => options.onDrop(files, rejections) };
    return { getInputProps: () => ({}), getRootProps: () => ({}), isDragActive: false, open: testState.openPicker };
  },
}));

// A fresh `t` on every render stops the React Compiler from caching translations, so `t` calls keep tracking renders.
vi.mock('react-i18next', () => ({
  Trans: ({ values }: { values?: { link?: string } }) => createElement('span', null, values?.link),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (...args: Parameters<typeof testState.translate>) => testState.translate(...args) }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children?: React.ReactNode }) => createElement('a', null, children),
  useNavigate: () => testState.navigate,
}));

vi.mock('../../hooks/use-default-subscriptions', () => ({
  useDefaultSubscriptionAddresses: () => ['other.bso'],
  useDefaultSubscriptions: () => [],
}));

vi.mock('../../hooks/use-is-community-offline', () => ({
  default: () => ({ isOffline: false, offlineTitle: '' }),
}));

vi.mock('../../hooks/use-resolved-community-route', () => ({
  default: () => ({ communityAddress: testState.routeCommunityAddress }),
}));

vi.mock('../../lib/utils/media-utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/utils/media-utils')>()),
  getCommentMediaInfo: () => undefined,
  getLinkMediaInfo: () => undefined,
}));
vi.mock('../../components/info-tooltip', () => ({
  default: () => {
    testState.urlRender();
    return null;
  },
}));
vi.mock('../../components/loading-ellipsis', () => ({ default: () => null }));
vi.mock('../../components/markdown', () => ({
  default: ({ content }: { content: string }) => {
    testState.previewRender();
    return createElement('div', { 'data-testid': 'content-preview' }, content);
  },
}));
vi.mock('../../components/embed', () => ({ default: () => null }));
vi.mock('../../components/reply-form/reply-form', () => ({ FormattingHelpTable: () => null }));

let container: HTMLDivElement;
let root: Root;

describe('SubmitPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    testState.lastOptions = undefined;
    testState.routeCommunityAddress = 'example.bso';
    testState.pendingIndex = undefined;
    testState.platform = 'web';
    testState.account = { subscriptions: [] };
    testState.communityChallenges = undefined;
    testState.communityRecord = {};
    testState.mediaUpload.fileKinds = ['image', 'video'];
    testState.mediaUpload.uploadPhase = null;
    useChallengesStore.setState({ challenges: [] });
    usePublishPostStore.getState().resetPublishPostStore();
    vi.stubGlobal('scrollTo', vi.fn());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(SubmitPage));
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useChallengesStore.setState({ challenges: [] });
    usePublishPostStore.getState().resetPublishPostStore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('adds the selected author flair only to posts addressed to the matching community', async () => {
    testState.account = { id: 'alice', subscriptions: [], 'seeditAuthorFlair:pub': { text: 'helper' } };
    testState.communityRecord = {
      address: 'example.bso',
      publicKey: 'pub',
      features: { authorFlairs: true },
      flairs: { author: [{ text: 'helper', signer: 'untrusted' }] },
    };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'News' }));
    expect(testState.lastOptions?.author).toEqual({ flairs: [{ text: 'helper' }] });
    expect(testState.lastOptions?.validatePreparedComment({}, 'pub')).toBe(true);
    expect(testState.lastOptions?.validatePreparedComment({}, 'replacement')).toBe(false);
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'other.bso' }));
    expect(testState.lastOptions?.author).toBeUndefined();
  });

  it('lets authors select several offered post labels independently of their author flair', async () => {
    testState.account = { id: 'alice', subscriptions: [], 'seeditAuthorFlair:pub': { text: 'helper' } };
    testState.communityRecord = {
      address: 'example.bso',
      publicKey: 'pub',
      features: { authorFlairs: true, postFlairs: true, requirePostFlairs: true },
      flairs: { author: [{ text: 'helper' }], post: [{ text: 'news', extra: 'private' }, { text: 'local' }, { text: 'expired', expiresAt: 1 }] },
    };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'News' }));
    const submit = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit')!;
    const labels = () => container.querySelectorAll<HTMLInputElement>('[aria-label="post_flairs"] input');
    expect(labels()).toHaveLength(2);
    expect(submit.disabled).toBe(true);
    await act(async () => labels()[0].click());
    await act(async () => labels()[1].click());
    expect(submit.disabled).toBe(false);
    expect(testState.lastOptions?.author).toEqual({ flairs: [{ text: 'helper' }] });
    expect(testState.lastOptions?.flairs).toEqual([{ text: 'news' }, { text: 'local' }]);
    expect(testState.lastOptions?.validatePreparedComment({}, 'replacement')).toBe(false);
    await act(async () => submit.click());
    await act(async () => {
      await testState.lastOptions?.onChallenge({ challenges: [] }, { title: 'News' });
      usePublishPostStore.getState().resetPublishPostStore();
    });
    await act(async () => useChallengesStore.getState().abandonCurrentChallenge());
    expect(testState.lastOptions?.flairs).toEqual([{ text: 'news' }, { text: 'local' }]);
    await act(async () => labels()[0].click());
    expect(testState.lastOptions?.flairs).toEqual([{ text: 'local' }]);
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'other.bso' }));
    expect(testState.lastOptions?.flairs).toBeUndefined();
    expect(labels()).toHaveLength(0);
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'example.bso' }));
    expect(testState.lastOptions?.flairs).toBeUndefined();
  });

  it('drops withdrawn or replaced post flairs without carrying them to another key', async () => {
    testState.communityRecord = { address: 'example.bso', publicKey: 'pub', features: { postFlairs: true }, flairs: { post: [{ text: 'news' }] } };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'News' }));
    const pick = () => container.querySelector<HTMLInputElement>('[aria-label="post_flairs"] input')!;
    expect(pick()).toBeTruthy();
    await act(async () => pick().click());
    expect(testState.lastOptions?.flairs).toEqual([{ text: 'news' }]);
    testState.communityRecord = { ...testState.communityRecord, flairs: { post: [{ text: 'local' }] } };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Update' }));
    expect(pick().checked).toBe(false);
    expect(testState.lastOptions?.flairs).toBeUndefined();
    testState.communityRecord = { ...testState.communityRecord, publicKey: 'replacement', flairs: { post: [{ text: 'news' }] } };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Change' }));
    expect(pick().checked).toBe(false);
    expect(testState.lastOptions?.flairs).toBeUndefined();
  });

  it.each([undefined, { post: [] }, { post: [{ text: 'expired', expiresAt: 1 }] }])(
    'explains why a required list without available options prevents submitting (%o)',
    async (flairs) => {
      testState.communityRecord = {
        address: 'example.bso',
        publicKey: 'pub',
        features: { requirePostFlairs: true },
        flairs,
      };
      await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'News' }));
      expect(container.textContent).toContain('post_flairs_unavailable');
      expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit')?.disabled).toBe(true);
      expect(testState.lastOptions?.flairs).toBeUndefined();
    },
  );

  it('isolates unrelated fields and the text preview from title changes while keeping publish options current', async () => {
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ content: 'Draft text' });
    });
    const formattingHelp = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'formatting_help');
    expect(formattingHelp?.getAttribute('aria-expanded')).toBe('false');
    await act(async () => formattingHelp?.click());
    expect(formattingHelp?.getAttribute('aria-expanded')).toBe('true');
    const previewButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'preview');
    expect(previewButton).toBeDefined();
    await act(async () => previewButton?.click());
    expect(container.querySelector('[data-testid="content-preview"]')?.textContent).toBe('Draft text');
    for (const renderProbe of [testState.urlRender, testState.uploadRender, testState.communityFieldRender, testState.previewRender]) {
      expect(renderProbe).toHaveBeenCalled();
    }
    vi.clearAllMocks();

    for (const title of ['N', 'Ne', 'New title']) {
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ title });
      });
    }

    expect(container.querySelector('textarea')?.value).toBe('New title');
    expect(testState.lastOptions).toMatchObject({ title: 'New title', content: 'Draft text', communityAddress: 'example.bso' });
    expect(testState.translate).toHaveBeenCalledWith('title');
    expect(testState.translate).not.toHaveBeenCalledWith('text');
    expect(testState.translate).not.toHaveBeenCalledWith('options');
    for (const renderProbe of [testState.urlRender, testState.uploadRender, testState.communityFieldRender, testState.previewRender]) {
      expect(renderProbe).not.toHaveBeenCalled();
    }
    expect(container.querySelector('[data-testid="content-preview"]')?.textContent).toBe('Draft text');
  });

  it('updates individual draft fields and options before publishing', async () => {
    const changeField = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      await act(async () => {
        const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const [titleField, contentField] = Array.from(container.querySelectorAll('textarea'));
    const [urlField, communityField] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="text"]'));

    await changeField(titleField, 'Current title');
    await changeField(contentField, 'Current text');
    await changeField(urlField, 'https://example.com/current');
    await changeField(communityField, 'other.bso');
    for (const checkbox of container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      await act(async () => checkbox.click());
    }

    expect(titleField.value).toBe('Current title');
    expect(contentField.value).toBe('Current text');
    expect(urlField.value).toBe('https://example.com/current');
    expect(communityField.value).toBe('other.bso');
    expect(testState.lastOptions).toMatchObject({
      title: 'Current title',
      content: 'Current text',
      link: 'https://example.com/current',
      communityAddress: 'other.bso',
      spoiler: true,
      nsfw: true,
    });

    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    await act(async () => submitButton?.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
  });

  it('shows the spoiler and nsfw options kept in the draft when the page is opened again', async () => {
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ spoiler: true, nsfw: true } as any);
    });
    // leaving and returning to the page keeps the draft store but mounts new inputs
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(SubmitPage));
    });

    const [spoiler, nsfw] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(spoiler.checked).toBe(true);
    expect(nsfw.checked).toBe(true);

    await act(async () => spoiler.click());
    expect(spoiler.checked).toBe(false);
    expect(usePublishPostStore.getState().spoiler).toBe(undefined);
    expect(testState.lastOptions?.spoiler).toBe(undefined);
  });

  it('keeps a selected destination when returning to a generic draft and honors a later routed destination', async () => {
    await act(async () => root.render(null));
    testState.routeCommunityAddress = undefined;
    usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'other.bso', title: 'Unsaved title' });
    await act(async () => root.render(createElement(SubmitPage)));
    expect(usePublishPostStore.getState().publishCommentOptions).toMatchObject({ communityAddress: 'other.bso', title: 'Unsaved title' });
    await act(async () => root.render(null));
    testState.routeCommunityAddress = 'new.bso';
    await act(async () => root.render(createElement(SubmitPage)));
    expect(usePublishPostStore.getState().publishCommentOptions).toMatchObject({ communityAddress: 'new.bso', title: 'Unsaved title' });
  });

  it('routes challenge cancellation to the current usePublishComment abandonPublish', async () => {
    await act(async () => {
      await testState.lastOptions?.onChallenge({ challenges: [] }, { title: 'Test post' });
    });

    expect(useChallengesStore.getState().challenges).toHaveLength(1);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    expect(testState.abandonPublish).toHaveBeenCalledOnce();
  });

  it('puts the published draft back in the form when the challenge is cancelled', async () => {
    const draft = { communityAddress: 'example.bso', title: 'Test post', content: 'Test content', link: 'https://example.com', spoiler: true, nsfw: true };

    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore(draft as any);
    });

    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    await act(async () => {
      submitButton?.click();
    });

    await act(async () => {
      await testState.lastOptions?.onChallenge({ challenges: [] }, { title: 'Test post' });
      // the pending post clears the form as soon as it is created
      usePublishPostStore.getState().resetPublishPostStore();
    });
    expect(usePublishPostStore.getState().title).toBe(undefined);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    const restoredStore = usePublishPostStore.getState();
    expect(restoredStore.title).toBe('Test post');
    expect(restoredStore.content).toBe('Test content');
    expect(restoredStore.link).toBe('https://example.com');
    expect(restoredStore.communityAddress).toBe('example.bso');
    expect(restoredStore.spoiler).toBe(true);
    expect(restoredStore.nsfw).toBe(true);
  });

  it.each([true, false])('clears only the submitted draft when the pending row arrives (newer selection %s)', async (changed) => {
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Submitted' }));
    await act(async () =>
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === 'submit')!
        .click(),
    );
    const newFlairs = { publicKey: 'key', selected: [{ text: 'news' }] };
    if (changed) await act(async () => usePublishPostStore.getState().setPublishPostStore({ postFlairDraft: newFlairs }));
    testState.pendingIndex = 0;
    await act(async () => root.render(createElement(SubmitPage)));
    expect(testState.navigate).toHaveBeenCalledWith('/profile/0');
    if (changed) {
      expect(usePublishPostStore.getState().postFlairDraft).toBe(newFlairs);
    } else {
      expect(usePublishPostStore.getState().title).toBeUndefined();
    }
  });

  it('prevents a second submit while saving, then opens the pending post and keeps the later title', async () => {
    const saving = Promise.withResolvers<void>();
    testState.publishComment.mockReturnValueOnce(saving.promise);
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Submitted' }));
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'submit')!;
    await act(async () => button.click());
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Corrected' }));
    await act(async () => button.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(true);
    testState.pendingIndex = 4;
    await act(async () => {
      saving.resolve();
      root.render(createElement(SubmitPage));
    });
    expect(testState.navigate).toHaveBeenCalledWith('/profile/4');
    expect(usePublishPostStore.getState().title).toBe('Corrected');
  });

  it('allows a retry after the first save fails before assigning an index', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    testState.publishComment.mockImplementationOnce(async () => testState.lastOptions?.onError(new Error('Save failed'), undefined, { final: true }));
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Retry' }));
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'submit')!;
    await act(async () => button.click());
    expect(alert).toHaveBeenCalledWith('Save failed');
    expect(testState.navigate).not.toHaveBeenCalled();
    expect(usePublishPostStore.getState().title).toBe('Retry');
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(testState.publishComment).toHaveBeenCalledTimes(2);
  });

  it('waits for a new upload to finish before opening the pending post', async () => {
    const store = usePublishPostStore.getState();
    await act(async () => store.setPublishPostStore({ title: 'Submitted' }));
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'submit')!;
    await act(async () => button.click());
    await act(async () => store.setMediaUpload('link'));
    testState.pendingIndex = 6;
    await act(async () => root.render(createElement(SubmitPage)));
    expect(testState.navigate).not.toHaveBeenCalled();
    await act(async () => {
      store.setPublishPostStore({ link: 'https://example.org/new.jpg' });
      store.setMediaUpload(undefined);
    });
    expect(testState.navigate).toHaveBeenCalledWith('/profile/6');
    expect(usePublishPostStore.getState().link).toBe('https://example.org/new.jpg');
  });

  it.each(['a new post and its flairs', 'an upload'])('keeps %s started while an older challenge was being cancelled', async (kind) => {
    const pending = Promise.withResolvers<void>();
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ title: 'Old draft' }));
    await act(async () =>
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === 'submit')!
        .click(),
    );
    await act(async () => {
      await testState.lastOptions?.onChallenge({ challenges: [] }, { title: 'Old draft' }, () => pending.promise);
      usePublishPostStore.getState().resetPublishPostStore();
    });
    const cancellation = useChallengesStore.getState().abandonCurrentChallenge();
    expect(useChallengesStore.getState().challenges).toHaveLength(0);
    try {
      await act(async () => {
        const store = usePublishPostStore.getState();
        if (kind === 'an upload') store.setMediaUpload('link');
        else store.setPublishPostStore({ communityAddress: 'other.bso', title: 'New draft', postFlairDraft: { publicKey: 'other', selected: [{ text: 'news' }] } });
      });
      const current = usePublishPostStore.getState();
      await act(async () => {
        pending.resolve();
        await cancellation;
      });
      expect(usePublishPostStore.getState().title).toBe(current.title);
      expect(usePublishPostStore.getState().communityAddress).toBe(current.communityAddress);
      expect(usePublishPostStore.getState().postFlairDraft).toBe(current.postFlairDraft);
    } finally {
      await act(async () => usePublishPostStore.getState().setMediaUpload(undefined));
    }
  });

  it('passes an embedded crosspost to the publish hook', async () => {
    const crosspost = {
      cid: 'source-cid',
      comment: { content: 'Source content', title: 'Source post' },
    };

    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ crosspost, title: 'Source post' });
    });

    expect(testState.lastOptions?.crosspost).toEqual(crosspost);
    expect(container.textContent).toContain('Source post');
  });

  it('preserves the crosspost preview across draft edits and responds to cancellation', async () => {
    const crosspost = { cid: 'source-cid', comment: { content: 'Source content', title: 'Source post' } };
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ crosspost, title: 'Source post' });
    });
    expect(testState.crosspostRender).toHaveBeenCalled();
    testState.crosspostRender.mockClear();

    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ title: 'New title', content: 'Added context' });
    });
    expect(testState.crosspostRender).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Source post');
    expect(testState.lastOptions).toMatchObject({ crosspost, title: 'New title', content: 'Added context' });

    const cancelButton = container.querySelector<HTMLButtonElement>('button[aria-label="cancel"]');
    expect(cancelButton).not.toBeNull();
    await act(async () => cancelButton?.click());
    expect(container.textContent).not.toContain('Source post');
    expect(usePublishPostStore.getState().crosspost).toBeUndefined();
    expect(testState.lastOptions?.crosspost).toBeUndefined();
    expect(container.querySelector('textarea')?.value).toBe('New title');
    expect(container.querySelectorAll('input[type="text"]')).toHaveLength(2);
  });
  it('uploads a dropped file through the media hosting providers and fills in the link', async () => {
    testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/abc/photo.png');
    expect(container.textContent).toContain('image/video');
    expect(testState.dropzoneOptions?.accept).toEqual({ 'image/png': ['.png'], 'video/mp4': ['.mp4'] });

    const file = new File(['png'], 'photo.png', { type: 'image/png' });
    await act(async () => {
      testState.dropzoneOptions?.onDrop([file]);
    });

    // No Forge upload authorizer: the community declares no spam blocker exemptions.
    expect(testState.mediaUpload.uploadMedia).toHaveBeenCalledWith({ kind: 'file', file, name: 'photo.png', mimeType: 'image/png' }, expect.any(Function), undefined);
    expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/abc/photo.png');
  });

  it('explains a dropped file no enabled provider takes instead of ignoring it', async () => {
    const file = new File(['heic'], 'IMG_0001.HEIC', { type: 'image/heic' });
    await act(async () => {
      testState.dropzoneOptions?.onDrop([], [{ file, errors: [{ code: 'file-invalid-type', message: 'File type must be image/png' }] }]);
    });

    expect(testState.mediaUpload.rejectMedia).toHaveBeenCalledWith({ kind: 'file', file, name: 'IMG_0001.HEIC', mimeType: 'image/heic' });
    expect(testState.mediaUpload.uploadMedia).not.toHaveBeenCalled();
  });

  it('uploads the first supported file of a multi-file drop', async () => {
    testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/abc/second.png');
    const unsupported = new File(['heic'], 'first.heic', { type: 'image/heic' });
    const first = new File(['png'], 'second.png', { type: 'image/png' });
    const other = new File(['png'], 'third.png', { type: 'image/png' });
    await act(async () => {
      testState.dropzoneOptions?.onDrop(
        [],
        [
          { file: unsupported, errors: [{ code: 'file-invalid-type', message: 'File type must be image/png' }] },
          { file: first, errors: [{ code: 'too-many-files', message: 'Too many files' }] },
          { file: other, errors: [{ code: 'too-many-files', message: 'Too many files' }] },
        ],
      );
    });

    expect(testState.mediaUpload.uploadMedia).toHaveBeenCalledExactlyOnceWith(
      { kind: 'file', file: first, name: 'second.png', mimeType: 'image/png' },
      expect.any(Function),
      undefined,
    );
    expect(testState.mediaUpload.rejectMedia).not.toHaveBeenCalled();
  });

  it('uploads the supported file of a single-slot drop without a word about the unsupported one', async () => {
    testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/abc/photo.jpg');
    const photo = new File(['jpg'], 'photo.jpg', { type: 'image/jpeg' });
    const unsupported = new File(['heic'], 'photo.heic', { type: 'image/heic' });
    await act(async () => {
      testState.dropzoneOptions?.onDrop([photo], [{ file: unsupported, errors: [{ code: 'file-invalid-type', message: 'File type must be image/jpeg' }] }]);
    });

    expect(testState.mediaUpload.rejectMedia).not.toHaveBeenCalled();
    expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/abc/photo.jpg');
  });

  it('opens the file picker from choose file and leaves the link empty when an upload fails', async () => {
    testState.mediaUpload.uploadMedia.mockResolvedValue(null);
    const chooseFile = Array.from(container.querySelectorAll('label')).find((label) => label.textContent === 'choose_file');
    await act(async () => chooseFile?.click());
    expect(testState.openPicker).toHaveBeenCalledOnce();

    await act(async () => {
      testState.dropzoneOptions?.onDrop([new File(['png'], 'photo.png', { type: 'image/png' })]);
    });
    expect(usePublishPostStore.getState().link).toBeUndefined();
  });

  it('holds the post until its media upload has filled in the link', async () => {
    let finishUpload: (url: string | null) => void = () => {};
    testState.mediaUpload.uploadMedia.mockImplementation(() => new Promise((resolve) => (finishUpload = resolve)));
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ title: 'Photo post' });
    });
    await act(async () => {
      testState.dropzoneOptions?.onDrop([new File(['png'], 'photo.png', { type: 'image/png' })]);
    });

    const submitButton = () => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    await act(async () => submitButton()?.click());
    expect(testState.publishComment).not.toHaveBeenCalled();
    expect(submitButton()?.disabled).toBe(true);

    await act(async () => finishUpload('https://forgeimg.net/abc/photo.png'));
    expect(submitButton()?.disabled).toBe(false);
    await act(async () => submitButton()?.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
    expect(testState.lastOptions?.link).toBe('https://forgeimg.net/abc/photo.png');
  });

  it('lets the post through once its upload failed or was replaced by a typed link', async () => {
    const uploads: ((url: string | null) => void)[] = [];
    testState.mediaUpload.uploadMedia.mockImplementation(() => new Promise((resolve) => uploads.push(resolve)));
    const submitButton = () => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    const dropFile = () => act(async () => testState.dropzoneOptions?.onDrop([new File(['png'], 'photo.png', { type: 'image/png' })]));

    await dropFile();
    await act(async () => uploads[0](null));
    expect(submitButton()?.disabled).toBe(false);

    // Typing a link removes the upload form, and the hook drops the upload's late result.
    await dropFile();
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/typed' });
    });
    expect(submitButton()?.disabled).toBe(false);

    // A new upload from the form shown again after clearing the link is not released by the dropped one.
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ link: '' });
    });
    await dropFile();
    await act(async () => uploads[1](null));
    expect(submitButton()?.disabled).toBe(true);
    await act(async () => uploads[2]('https://forgeimg.net/abc/photo.png'));
    expect(submitButton()?.disabled).toBe(false);
    expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/abc/photo.png');
  });

  it('drops a file the Android picker returns after the page is gone, without holding later posts', async () => {
    // The platform is read when the page module loads, so load a fresh copy as Android.
    testState.platform = 'android';
    vi.resetModules();
    const AndroidSubmitPage = (await import('./submit')).default;
    const androidPublishPostStore = (await import('../../stores/use-publish-post-store')).default;
    let finishPick: (media: unknown) => void = () => {};
    testState.mediaUpload.pickAndroidMedia.mockImplementation(() => new Promise((resolve) => (finishPick = resolve)));
    testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/abc/photo.png');
    const renderPage = () => act(async () => root.render(createElement(AndroidSubmitPage)));
    await renderPage();

    const chooseFile = Array.from(container.querySelectorAll('label')).find((label) => label.textContent === 'choose_file');
    await act(async () => chooseFile?.click());
    expect(testState.mediaUpload.pickAndroidMedia).toHaveBeenCalledOnce();

    // The page goes away (a post submitted just before navigates to the profile) while the native picker is open.
    act(() => root.unmount());
    androidPublishPostStore.getState().setMediaWarning({ key: 'gallery_limit_alert', max: 2 });
    await act(async () => finishPick({ kind: 'picked', id: 'pick-1', name: 'photo.png', mimeType: 'image/png', webPath: 'blob:photo' }));
    expect(testState.mediaUpload.uploadMedia).not.toHaveBeenCalled();
    expect(androidPublishPostStore.getState().mediaUpload).toBeUndefined();
    expect(androidPublishPostStore.getState().mediaWarning).toEqual({ key: 'gallery_limit_alert', max: 2 });

    root = createRoot(container);
    await renderPage();
    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    expect(submitButton?.disabled).toBe(false);
  });

  it("uploads an Android pick with the community's authorizer when its record loaded while the picker was open", async () => {
    testState.platform = 'android';
    testState.account = { subscriptions: [], author: { address: '12D3KooWAuthor' }, signer: { address: '12D3KooWAuthor', privateKey: 'cHJpdmF0ZQ==' } };
    vi.resetModules();
    const AndroidSubmitPage = (await import('./submit')).default;
    const androidPublishPostStore = (await import('../../stores/use-publish-post-store')).default;
    let finishPick: (media: unknown) => void = () => {};
    testState.mediaUpload.pickAndroidMedia.mockImplementation(() => new Promise((resolve) => (finishPick = resolve)));
    testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/abc/photo.png');
    const renderPage = () => act(async () => root.render(createElement(AndroidSubmitPage)));
    await renderPage();
    act(() => androidPublishPostStore.getState().setPublishPostStore({ communityAddress: 'music.bso' } as any));

    const chooseFile = Array.from(container.querySelectorAll('label')).find((label) => label.textContent === 'choose_file');
    await act(async () => chooseFile?.click());
    // The community's record, with a spam blocker that verifies exemptions, arrives while the native picker is open.
    const policy = encodeURIComponent(JSON.stringify({ version: 1, rules: [{ challengeIndex: 0, type: 'verified-author-name-suffix', suffix: '.bso' }] }));
    testState.communityChallenges = [{ type: 'url/iframe', challenge: `https://spamblocker.bitsocial.net/api/v1/precheck?blockTor=true&precheckExemptions=${policy}` }];
    act(() => testState.communityListeners.forEach((listener) => listener()));
    await act(async () => finishPick({ kind: 'picked', id: 'pick-1', name: 'photo.png', mimeType: 'image/png', webPath: 'blob:photo' }));

    expect(testState.mediaUpload.uploadMedia).toHaveBeenCalledOnce();
    expect(testState.mediaUpload.uploadMedia.mock.calls[0][2]).toBeTypeOf('function');
  });

  it('counts a failed upload as a failed post attempt', async () => {
    testState.mediaUpload.uploadMedia.mockImplementation(async (_media: unknown, onFailed?: () => void) => {
      onFailed?.();
      return null;
    });
    await act(async () => {
      testState.dropzoneOptions?.onDrop([new File(['png'], 'photo.png', { type: 'image/png' })]);
    });
    expect(testState.analyticsMock.mock.calls).toEqual([['post_upload_failed', { kind: 'post' }]]);
  });

  it.each([
    [{ requirePostLink: true }, undefined, 'post_requires_link'],
    [{ requirePostLink: true }, 'http://example.com/photo.png', 'post_requires_link'],
    [{ requirePostLinkIsMedia: true }, undefined, 'post_requires_media'],
    [{ requirePostLinkIsMedia: true }, 'https://example.com/article', 'post_requires_media'],
  ] as const)('shows a community link requirement and stops an incompatible post (%o, %s)', async (features, link, message) => {
    testState.communityRecord = { features };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'example.bso', title: 'Private title', link } as any));
    const submit = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit')!;
    expect(container.textContent).toContain(message);
    await act(async () => submit.click());
    expect(testState.publishComment).not.toHaveBeenCalled();

    await act(async () => usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/photo.PNG?size=large' } as any));
    expect(container.textContent).not.toContain(message);
    await act(async () => submit.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
  });

  it('lets the author clear a link and shows the requirement again', async () => {
    testState.communityRecord = { features: { requirePostLink: true } };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'example.bso', link: 'https://example.com' } as any));
    const field = container.querySelector<HTMLInputElement>('[aria-label="URL"]')!;
    expect(field.getAttribute('aria-required')).toBe('true');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="remove URL"]')!.click());
    expect(field.value).toBe('');
    expect(container.textContent).toContain('post_requires_link');
  });

  it('counts a post the form rejects, without publishing it', async () => {
    vi.stubGlobal('alert', vi.fn());
    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    await act(async () => submitButton?.click());

    expect(alert).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('required');
    expect(document.activeElement).toBe(container.querySelector('textarea'));
    expect(testState.publishComment).not.toHaveBeenCalled();
    expect(testState.analyticsMock.mock.calls).toEqual([['post_validation_failed', { kind: 'post' }]]);
  });

  it('points to the first invalid field, preserving the draft and clearing warnings as it is corrected', async () => {
    vi.stubGlobal('alert', vi.fn());
    const submit = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit')!;
    const setDraft = (changes: Record<string, string>) => act(async () => usePublishPostStore.getState().setPublishPostStore(changes as any));
    await setDraft({ title: '  ', link: 'partial', communityAddress: '' });
    await act(async () => submit.click());
    expect(document.activeElement).toBe(container.querySelector('textarea'));
    await setDraft({ title: 'Draft title' });
    await act(async () => submit.click());
    expect(container.textContent).toContain('invalid_url_alert');
    expect(document.activeElement).toBe(container.querySelector('input[aria-label="URL"]'));
    await setDraft({ link: '' });
    await act(async () => submit.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('required');
    expect(document.activeElement).toBe(container.querySelector('input[aria-label="community_address"]'));
    expect(testState.publishComment).not.toHaveBeenCalled();
    await setDraft({ communityAddress: 'example.bso' });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => submit.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
    expect(testState.lastOptions?.title).toBe('Draft title');
    expect(alert).not.toHaveBeenCalled();
  });

  it('lets Enter commit input method text and limits destination shortcuts to that field', async () => {
    const destination = container.querySelector<HTMLInputElement>('#submit-community')!;
    const title = container.querySelector<HTMLTextAreaElement>('#submit-title')!;
    const press = async (target: HTMLElement, key: string, isComposing = false) => {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, isComposing }));
      });
    };
    await act(async () => usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'othe' } as any));
    await act(async () => destination.focus());
    await press(destination, 'ArrowDown');
    await press(destination, 'Enter', true);
    expect(document.activeElement).toBe(destination);
    expect(destination.value).toBe('othe');
    await act(async () => title.focus());
    await press(title, 'ArrowDown');
    await press(title, 'Enter');
    expect(destination.value).toBe('othe');
    await act(async () => destination.focus());
    await press(destination, 'ArrowDown');
    await press(destination, 'Enter');
    expect(destination.value).toBe('other.bso');
  });

  it('reports a failed publish to the attempt the post was submitted with, and nothing for a submit', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'example.bso', title: 'Private title' } as any);
    });
    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit');
    await act(async () => submitButton?.click());
    expect(testState.publishComment).toHaveBeenCalledOnce();
    expect(testState.analyticsMock).not.toHaveBeenCalled();

    testState.lastOptions?.onError(new Error('network down'));
    testState.lastOptions?.onError(new Error('network down'));

    expect(testState.analyticsMock.mock.calls).toEqual([['post_publish_failed', { kind: 'post' }]]);
    expect(alert).toHaveBeenCalledWith('network down');
  });

  it('hides the upload box when uploads are turned off', async () => {
    testState.mediaUpload.fileKinds = [];
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(SubmitPage));
    });

    expect(container.textContent).not.toContain('choose_file');
  });

  describe('gallery', () => {
    const renderPage = () => act(async () => root.render(createElement(SubmitPage)));
    const png = (name: string) => new File(['png'], name, { type: 'image/png' });
    const galleryUrlField = () => container.querySelector<HTMLInputElement>('input[aria-label="media_url"]');
    const buttonWithText = (text: string) => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === text);
    const typeInto = (field: HTMLInputElement, value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });

    it('fills the link and then the gallery from several dropped files when the community takes galleries', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      testState.mediaUpload.uploadMedia
        .mockResolvedValueOnce('https://forgeimg.net/a.png')
        .mockResolvedValueOnce('https://forgeimg.net/b.mp4')
        .mockResolvedValueOnce('https://forgeimg.net/c.png');
      expect(testState.dropzoneOptions).toMatchObject({ multiple: true });

      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png'), new File(['mp4'], 'b.mp4', { type: 'video/mp4' }), png('c.png'), png('d.png')]));

      // Only the files that fit are sent, and the one left over is explained.
      expect(testState.mediaUpload.uploadMedia).toHaveBeenCalledTimes(3);
      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_limit_alert');
      expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/a.png');
      expect(usePublishPostStore.getState().gallery).toEqual([
        { url: 'https://forgeimg.net/b.mp4', htmlTagName: 'video' },
        { url: 'https://forgeimg.net/c.png', htmlTagName: 'img' },
      ]);
      expect(testState.lastOptions?.gallery).toEqual(usePublishPostStore.getState().gallery);
      expect(container.textContent).toContain('(2/2)');
    });

    it('keeps the earlier one-file upload when the community takes no gallery', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.mediaUpload.uploadMedia.mockResolvedValue('https://forgeimg.net/a.png');
      expect(testState.dropzoneOptions).toMatchObject({ multiple: false });

      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png'), png('b.png')]));

      expect(testState.mediaUpload.uploadMedia).toHaveBeenCalledOnce();
      expect(alert).not.toHaveBeenCalled();
      expect(usePublishPostStore.getState().gallery).toBeUndefined();
      expect(testState.lastOptions).not.toHaveProperty('gallery');
      expect(container.textContent).not.toContain('gallery_description');
    });

    it('says which file of a gallery drop no provider hosts, and uploads the others', async () => {
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 3 } };
      testState.mediaUpload.uploadMedia.mockResolvedValueOnce('https://forgeimg.net/a.png').mockResolvedValueOnce('https://forgeimg.net/c.png');
      await renderPage();
      const unsupported = new File(['mov'], 'b.mov', { type: 'video/quicktime' });
      await act(async () =>
        testState.dropzoneOptions?.onDrop(
          [png('a.png'), png('c.png')],
          [{ file: unsupported, errors: [{ code: 'file-invalid-type', message: 'File type must be image/png' }] }],
        ),
      );

      expect(testState.mediaUpload.rejectMedia).toHaveBeenCalledExactlyOnceWith({ kind: 'file', file: unsupported, name: 'b.mov', mimeType: 'video/quicktime' });
      expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/a.png');
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://forgeimg.net/c.png', htmlTagName: 'img' }]);
    });

    it('takes a gallery file by its extension when the OS reports no type for it', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      testState.mediaUpload.uploadMedia.mockResolvedValueOnce('https://forgeimg.net/a.png').mockResolvedValueOnce('https://forgeimg.net/clip.webm');

      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png'), new File(['webm'], 'clip.webm', { type: '' })]));

      expect(alert).not.toHaveBeenCalled();
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://forgeimg.net/clip.webm', htmlTagName: 'video' }]);
    });

    it('fills the gallery up to the limit the community has when the uploads end', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 1 } };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/article' });
      });
      let finishUpload: (url: string | null) => void = () => {};
      testState.mediaUpload.uploadMedia.mockImplementationOnce(() => new Promise((resolve) => (finishUpload = resolve)));
      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png')]));

      // The community's record raises the limit while the file uploads, and a URL fills the slot the file was going to take.
      testState.communityRecord = { updatedAt: 2, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      await typeInto(galleryUrlField()!, 'https://example.com/b.jpg');
      await act(async () => buttonWithText('add')?.click());
      await act(async () => finishUpload('https://forgeimg.net/a.png'));

      expect(alert).not.toHaveBeenCalled();
      expect(usePublishPostStore.getState().gallery).toEqual([
        { url: 'https://example.com/b.jpg', htmlTagName: 'img' },
        { url: 'https://forgeimg.net/a.png', htmlTagName: 'img' },
      ]);
    });

    it('keeps showing a gallery upload after URLs fill the gallery, then explains the file that no longer fits', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 1 } };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ title: 'Gallery post', link: 'https://example.com/article' });
      });
      let finishUpload: (url: string | null) => void = () => {};
      testState.mediaUpload.uploadMedia.mockImplementationOnce(() => new Promise((resolve) => (finishUpload = resolve)));
      testState.mediaUpload.uploadPhase = 'uploading';
      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png')]));

      await typeInto(galleryUrlField()!, 'https://example.com/b.jpg');
      testState.translate.mockClear();
      await act(async () => buttonWithText('add')?.click());
      expect(galleryUrlField()).toBeNull();
      expect(testState.translate).toHaveBeenCalledWith('uploading');
      expect(buttonWithText('submit')?.disabled).toBe(true);

      testState.mediaUpload.uploadPhase = null;
      await act(async () => finishUpload('https://forgeimg.net/a.png'));
      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_limit_alert');
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://example.com/b.jpg', htmlTagName: 'img' }]);
      expect(buttonWithText('submit')?.disabled).toBe(false);
    });

    it('says why an upload is left out when the community stops taking galleries while it runs', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/article', gallery: [{ url: 'https://example.com/b.jpg', htmlTagName: 'img' }] });
      });
      let finishUpload: (url: string | null) => void = () => {};
      testState.mediaUpload.uploadMedia.mockImplementationOnce(() => new Promise((resolve) => (finishUpload = resolve)));
      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png')]));

      testState.communityRecord = { updatedAt: 2, features: { maxPostGalleryItems: 0 } };
      await renderPage();
      await act(async () => finishUpload('https://forgeimg.net/a.png'));

      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_not_allowed_alert');
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://example.com/b.jpg', htmlTagName: 'img' }]);
    });

    // Starts a one-file upload into the gallery of a post with a link and no gallery yet; resolves it with the returned callback.
    const startGalleryUpload = async () => {
      await act(async () => usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/article' }));
      let finishUpload: (url: string | null) => void = () => {};
      testState.mediaUpload.uploadMedia.mockImplementationOnce(() => new Promise((resolve) => (finishUpload = resolve)));
      await act(async () => testState.dropzoneOptions?.onDrop([png('a.png')]));
      return (url: string) => act(async () => finishUpload(url));
    };

    it('keeps a gallery upload when the link is cleared while it runs, the file then taking the link', async () => {
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 5 } };
      await renderPage();
      const finishUpload = await startGalleryUpload();

      await act(async () => usePublishPostStore.getState().setPublishPostStore({ link: '' }));
      expect(galleryUrlField()).not.toBeNull();
      expect(Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'submit')?.disabled).toBe(true);
      await finishUpload('https://forgeimg.net/a.png');

      expect(usePublishPostStore.getState().link).toBe('https://forgeimg.net/a.png');
      expect(usePublishPostStore.getState().mediaUpload).toBeUndefined();
    });

    it('says why a gallery upload is left out when galleries end before the gallery has items', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      const finishUpload = await startGalleryUpload();

      testState.communityRecord = { updatedAt: 2, features: { maxPostGalleryItems: 0 } };
      await renderPage();
      await finishUpload('https://forgeimg.net/a.png');

      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_not_allowed_alert');
      expect(usePublishPostStore.getState().gallery).toBeUndefined();
    });

    it('keeps the last known gallery limit while a community chosen during an upload loads', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 2 } };
      await renderPage();
      const finishUpload = await startGalleryUpload();

      // the record of the community chosen meanwhile has not arrived
      testState.communityRecord = {};
      await renderPage();
      await finishUpload('https://forgeimg.net/a.png');

      expect(alert).not.toHaveBeenCalled();
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://forgeimg.net/a.png', htmlTagName: 'img' }]);
    });

    it('offers a file for an empty link when the gallery is full', async () => {
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 1 } };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ gallery: [{ url: 'https://example.com/b.jpg', htmlTagName: 'img' }] });
      });

      expect(galleryUrlField()).toBeNull();
      expect(container.textContent).toContain('drop_here_or');
    });

    it('adds and removes media URLs, refusing one that is not an https media file', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1, features: { maxPostGalleryItems: 3 } };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({ link: 'https://example.com/article' });
      });

      await typeInto(galleryUrlField()!, 'https://example.com/page');
      await act(async () => buttonWithText('add')?.click());
      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_item_not_media_alert');
      expect(usePublishPostStore.getState().gallery).toBeUndefined();

      await typeInto(galleryUrlField()!, 'https://example.com/photo.jpg');
      await act(async () => buttonWithText('add')?.click());
      expect(usePublishPostStore.getState().gallery).toEqual([{ url: 'https://example.com/photo.jpg', htmlTagName: 'img' }]);
      expect(galleryUrlField()?.value).toBe('');

      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="remove"]')?.click());
      expect(usePublishPostStore.getState().gallery).toBeUndefined();
    });

    it('does not publish a gallery to a community that takes none', async () => {
      vi.stubGlobal('alert', vi.fn());
      testState.communityRecord = { updatedAt: 1 };
      await renderPage();
      await act(async () => {
        usePublishPostStore.getState().setPublishPostStore({
          title: 'Photos',
          link: 'https://example.com/a.png',
          gallery: [{ url: 'https://example.com/b.png', htmlTagName: 'img' }],
        });
      });

      // The items stay visible so they can be removed.
      expect(container.textContent).toContain('gallery_not_allowed_alert');
      expect(container.querySelector('button[aria-label="remove"]')).not.toBeNull();
      await act(async () => buttonWithText('submit')?.click());
      expect(alert).not.toHaveBeenCalled();
      expect(container.textContent).toContain('gallery_not_allowed_alert');
      expect(testState.publishComment).not.toHaveBeenCalled();
    });
  });
});
