import { afterEach, describe, expect, it } from 'vitest';
import usePublishPostStore from './use-publish-post-store';

afterEach(() => {
  usePublishPostStore.getState().resetPublishPostStore();
});

describe('usePublishPostStore', () => {
  it('distinguishes clearing the destination from an unrelated field change', () => {
    const { setPublishPostStore } = usePublishPostStore.getState();
    setPublishPostStore({ communityAddress: 'example.bso' });
    setPublishPostStore({ title: 'My draft' });
    expect(usePublishPostStore.getState().communityAddress).toBe('example.bso');
    setPublishPostStore({ communityAddress: '' });
    expect(usePublishPostStore.getState().communityAddress).toBeUndefined();
    expect(usePublishPostStore.getState().publishCommentOptions).toMatchObject({ title: 'My draft', communityAddress: undefined });
  });

  it('builds publish options with the current community address field', () => {
    usePublishPostStore.getState().setPublishPostStore({ communityAddress: 'interestingasfuck.bso', title: 'Test post' });

    const { publishCommentOptions } = usePublishPostStore.getState();
    expect(publishCommentOptions).toMatchObject({
      communityAddress: 'interestingasfuck.bso',
      title: 'Test post',
    });
    expect(Object.keys(publishCommentOptions).sort()).toEqual([
      'communityAddress',
      'content',
      'crosspost',
      'link',
      'nsfw',
      'onChallengeVerification',
      'onError',
      'spoiler',
      'title',
    ]);
  });

  it('includes and clears an embedded crosspost', () => {
    const crosspost = {
      cid: 'source-cid',
      comment: { title: 'Source post', signature: { signature: 'signed' } },
    };

    usePublishPostStore.getState().setPublishPostStore({ title: 'Source post', crosspost });
    expect(usePublishPostStore.getState().publishCommentOptions.crosspost).toEqual(crosspost);

    usePublishPostStore.getState().setPublishPostStore({ crosspost: undefined });
    expect(usePublishPostStore.getState().publishCommentOptions.crosspost).toBeUndefined();
  });
});
