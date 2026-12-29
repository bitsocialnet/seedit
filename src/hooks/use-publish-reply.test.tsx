// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePublishReply from './use-publish-reply';
import { startPostingAnalytics } from '../lib/posting-analytics';
import useChallengesStore from '../stores/use-challenges-store';
import usePublishReplyStore from '../stores/use-publish-reply-store';
import useSignInModalStore from '../stores/use-sign-in-modal-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  abandonPublish: vi.fn().mockResolvedValue(undefined),
  analyticsMock: vi.fn(),
  lastOptions: undefined as Record<string, any> | undefined,
  publishComment: vi.fn(),
  signedIn: true,
  accountId: 'alice',
  choice: undefined as { text: string } | undefined,
  community: {} as Record<string, unknown>,
}));

vi.mock('../lib/analytics', () => ({ trackPostingEvent: (...args: unknown[]) => testState.analyticsMock(...args) }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: testState.accountId, 'seeditAuthorFlair:pub': testState.choice }),
  usePublishComment: (options: Record<string, any>) => {
    testState.lastOptions = options;
    return { abandonPublish: testState.abandonPublish, index: undefined, publishComment: testState.publishComment };
  },
}));
// the real check reads the account; signed out, it opens sign-up and refuses
vi.mock('./use-sign-in', () => ({
  useRequireSignIn: () => () => {
    if (testState.signedIn) return true;
    useSignInModalStore.getState().open('signup');
    return false;
  },
}));

let container: HTMLDivElement;
let latestValue: ReturnType<typeof usePublishReply>;
let root: Root;

const HookHarness = () => {
  latestValue = usePublishReply({ cid: 'parent-cid', communityAddress: 'example.bso', postCid: 'post-cid', community: testState.community });
  return null;
};

describe('usePublishReply', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.lastOptions = undefined;
    testState.signedIn = true;
    testState.accountId = 'alice';
    testState.choice = undefined;
    testState.community = {};
    useSignInModalStore.getState().close();
    useChallengesStore.setState({ challenges: [] });
    usePublishReplyStore.getState().resetReplyStore('parent-cid');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(createElement(HookHarness)));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useChallengesStore.setState({ challenges: [] });
    usePublishReplyStore.getState().resetReplyStore('parent-cid');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses the offered author flair on replies but drops a withdrawn option without mutating the draft', async () => {
    testState.choice = { text: 'helper' };
    testState.community = { address: 'example.bso', publicKey: 'pub', features: { authorFlairs: true }, flairs: { author: [{ text: 'helper' }] } };
    await act(async () => latestValue.setPublishReplyOptions.content('Reply'));
    expect(testState.lastOptions?.author).toEqual({ flairs: [{ text: 'helper' }] });
    expect(latestValue.publishReplyOptions.author).toBeUndefined();
    testState.community = { ...testState.community, flairs: { author: [{ text: 'artist' }] } };
    await act(async () => latestValue.setPublishReplyOptions.content('New reply'));
    expect(testState.lastOptions?.author).toBeUndefined();
  });

  it('routes challenge cancellation to the current usePublishComment abandonPublish', async () => {
    await act(async () => {
      latestValue.setPublishReplyOptions.content('Reply body');
    });

    await act(async () => {
      await testState.lastOptions?.onChallenge({ challenges: [] }, { content: 'Reply body' });
    });

    expect(useChallengesStore.getState().challenges).toHaveLength(1);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    expect(testState.abandonPublish).toHaveBeenCalledOnce();
  });

  it('reports a rejected reply to the attempt it was published with', async () => {
    await act(async () => {
      latestValue.setPublishReplyOptions.content('Reply body');
    });
    const options = testState.lastOptions!;
    await act(async () => latestValue.publishReply(startPostingAnalytics({ kind: 'reply' })));
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await options.onChallengeVerification({ challengeSuccess: false, reason: 'rejected' }, { content: 'Reply body' });

    expect(testState.analyticsMock.mock.calls).toEqual([['post_challenge_failed', { kind: 'reply' }]]);
    // The store's alert still explains the rejection.
    expect(alert).toHaveBeenCalledOnce();
  });

  it('publishes the reply when signed in', async () => {
    await act(async () => {
      latestValue.setPublishReplyOptions.content('Reply body');
    });
    await act(async () => latestValue.publishReply());

    expect(testState.publishComment).toHaveBeenCalledOnce();
    expect(useSignInModalStore.getState().mode).toBeUndefined();
  });

  it('clears only the saved draft even when the inbox row unmounts before an index arrives', async () => {
    let finish!: () => void;
    testState.publishComment.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => latestValue.setPublishReplyOptions.content('sent'));
    const options = testState.lastOptions!;
    latestValue.publishReply();
    await act(async () => root.render(null));
    expect(usePublishReplyStore.getState().publishReplyOptions['parent-cid']?.content).toBe('sent');
    await act(async () => finish());
    await act(async () => root.render(createElement(HookHarness)));
    expect(latestValue.publishReplyOptions).toBeUndefined();

    await act(async () => options.onChallenge({ challenges: [] }, { content: 'sent' }));
    await act(async () => useChallengesStore.getState().abandonCurrentChallenge());
    expect(latestValue.publishReplyOptions?.content).toBe('sent');
  });

  it('keeps new edits when an unmounted composer saves its earlier draft', async () => {
    let finish!: () => void;
    testState.publishComment.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => latestValue.setPublishReplyOptions.content('original'));
    latestValue.publishReply();
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(HookHarness)));
    await act(async () => latestValue.setPublishReplyOptions.content('new draft'));
    await act(async () => finish());
    expect(latestValue.publishReplyOptions?.content).toBe('new draft');
  });

  it('shares an in-flight save across remounts for the publishing account only', async () => {
    let finish!: () => void;
    testState.publishComment.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => latestValue.setPublishReplyOptions.content('one attempt'));
    latestValue.publishReply();
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(HookHarness)));
    latestValue.publishReply();
    expect(testState.publishComment).toHaveBeenCalledTimes(1);
    testState.accountId = 'bob';
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(HookHarness)));
    await act(async () => latestValue.publishReply());
    expect(testState.publishComment).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it('allows the original draft to be retried after a failed initial save and remount', async () => {
    vi.stubGlobal('alert', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => latestValue.setPublishReplyOptions.content('retry me'));
    const options = testState.lastOptions!;
    await act(async () => {
      latestValue.publishReply();
      options.onError(new Error('save failed'), undefined, { final: true });
    });
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(HookHarness)));
    expect(latestValue.publishReplyOptions?.content).toBe('retry me');
    await act(async () => latestValue.publishReply());
    expect(testState.publishComment).toHaveBeenCalledTimes(2);
  });

  it('discards a stale submit callback after its draft is replaced', async () => {
    await act(async () => latestValue.setPublishReplyOptions.content('original'));
    const submit = latestValue.publishReply;
    await act(async () => latestValue.setPublishReplyOptions.content('revised'));
    await act(async () => submit());
    expect(testState.publishComment).not.toHaveBeenCalled();
    expect(latestValue.publishReplyOptions?.content).toBe('revised');
  });

  it('opens sign-up instead of publishing when signed out, keeping the draft', async () => {
    testState.signedIn = false;
    await act(async () => {
      latestValue.setPublishReplyOptions.content('Reply body');
    });
    latestValue.publishReply();

    expect(testState.publishComment).not.toHaveBeenCalled();
    expect(useSignInModalStore.getState().mode).toBe('signup');
    expect(usePublishReplyStore.getState().publishReplyOptions['parent-cid']?.content).toBe('Reply body');
  });

  it('keeps all fields when several edits arrive before the next render', async () => {
    await act(async () => {
      latestValue.setPublishReplyOptions.content('new text');
      latestValue.setPublishReplyOptions.link('https://example.com');
      latestValue.setPublishReplyOptions.spoiler(true);
    });
    expect(latestValue.publishReplyOptions).toMatchObject({ content: 'new text', link: 'https://example.com', spoiler: true });
  });

  it('preserves a newer draft when an earlier deletion shifts the pending reply index or its challenge is cancelled', async () => {
    await act(async () => latestValue.setPublishReplyOptions.content('published'));
    const options = testState.lastOptions!;
    await act(async () => latestValue.publishReply());
    await options.onChallenge({ challenges: [] }, { content: 'published' });
    await act(async () => latestValue.resetPublishReplyOptions());
    await act(async () => latestValue.setPublishReplyOptions.content('new draft'));

    // Both reply forms repeat the reset when the pending index changes.
    await act(async () => latestValue.resetPublishReplyOptions());
    expect(latestValue.publishReplyOptions?.content).toBe('new draft');
    await act(async () => useChallengesStore.getState().abandonCurrentChallenge());
    expect(latestValue.publishReplyOptions?.content).toBe('new draft');
  });

  it('restores the cancelled reply after a newer draft was typed and cleared', async () => {
    await act(async () => latestValue.setPublishReplyOptions.content('published'));
    const options = testState.lastOptions!;
    await act(async () => latestValue.publishReply());
    await options.onChallenge({ challenges: [] }, { content: 'published' });
    await act(async () => latestValue.resetPublishReplyOptions());
    await act(async () => latestValue.setPublishReplyOptions.content('temporary'));
    await act(async () => latestValue.setPublishReplyOptions.content(''));

    await act(async () => useChallengesStore.getState().abandonCurrentChallenge());
    expect(latestValue.publishReplyOptions?.content).toBe('published');
  });

  it('puts the published draft back in the reply form when the challenge is cancelled', async () => {
    await act(async () => {
      latestValue.setPublishReplyOptions.content('Reply body');
    });
    await act(async () => {
      latestValue.setPublishReplyOptions.link('https://example.com/image.png');
    });
    await act(async () => {
      latestValue.setPublishReplyOptions.spoiler(true);
    });
    await act(async () => {
      latestValue.setPublishReplyOptions.nsfw(true);
    });
    const options = testState.lastOptions!;
    await act(async () => latestValue.publishReply());

    await act(async () => {
      await options.onChallenge({ challenges: [] }, { content: 'Reply body' });
      latestValue.resetPublishReplyOptions();
    });
    expect(usePublishReplyStore.getState().publishReplyOptions['parent-cid']?.content).toBe(undefined);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    const restored = usePublishReplyStore.getState().publishReplyOptions['parent-cid'];
    expect(restored.content).toBe('Reply body');
    expect(restored.link).toBe('https://example.com/image.png');
    expect(restored.spoiler).toBe(true);
    expect(restored.nsfw).toBe(true);
  });
});
