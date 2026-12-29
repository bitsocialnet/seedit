// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CommentTools from './comment-tools';

const testState = vi.hoisted(() => ({
  abandon: vi.fn(),
  retry: vi.fn(),
  saveAgain: vi.fn(),
  saved: false,
  moderator: false,
  block: vi.fn(),
  saveComment: vi.fn(),
  unsaveComment: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        post_no_comments: 'comment',
      })[key] ?? key,
  }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  createCrosspost: vi.fn(() => ({ cid: 'comment-cid', comment: {} })),
  useAccount: vi.fn(() => ({ author: { address: 'account-author' } })),
  useComment: vi.fn(),
  useBlock: () => ({ blocked: false, block: testState.block, unblock: vi.fn() }),
  useCommunity: vi.fn(() => ({ roles: testState.moderator ? { 'account-author': { role: 'moderator' } } : {} })),
  useSaveComment: vi.fn(() => ({
    saved: testState.saved,
    saveComment: testState.saveComment,
    unsaveComment: testState.unsaveComment,
  })),
}));

vi.mock('../../hooks/use-failed-comment-actions', () => ({
  default: (comment: { state?: string }) => ({
    canAbandon: comment.state === 'failed' || comment.state === 'unconfirmed',
    notice: comment.state === 'unconfirmed' ? 'publish_unconfirmed_notice' : undefined,
    canRetry: comment.state === 'failed',
    isBusy: false,
    abandon: testState.abandon,
    retry: testState.retry,
    saveAgain: comment.state !== 'failed' ? testState.saveAgain : undefined,
  }),
}));
vi.mock('./edit-menu', () => ({ default: () => <li>edit</li> }));
vi.mock('./mod-menu', () => ({ default: () => <li>mod</li> }));

describe('CommentTools', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderTools = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools author={{ address: 'other-author' }} cid='comment-cid' comment={{ cid: 'comment-cid', raw: { comment: {} } }} communityAddress='community.bso' />
        </MemoryRouter>,
      );
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    testState.saved = false;
    testState.moderator = false;
    testState.block.mockReset();
    testState.saveComment.mockReset();
    testState.unsaveComment.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows working actions without offering the unavailable report button', async () => {
    await renderTools();

    const actions = Array.from(container.querySelectorAll('li')).map((element) => element.textContent);
    expect(actions).toEqual(['comment', 'share', 'save', 'hide', 'crosspost']);
  });

  it.each(['removed', 'deleted'] as const)('keeps a read-only link to the discussion when a post becomes %s', async (state) => {
    await renderTools();
    const previousLink = container.querySelector('a')?.getAttribute('href');
    expect(previousLink).toBe('/s/community.bso/comments/comment-cid');
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools cid='comment-cid' communityAddress='community.bso' replyCount={3} deleted={state === 'deleted'} removed={state === 'removed'} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain(state);
    expect(container.querySelector('a')?.getAttribute('href')).toBe(previousLink);
    expect(container.querySelector('a')?.textContent).toBe('3 post_comments');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).not.toMatch(/share|save|hide|crosspost|report|mod/);
  });

  it('does not make a broken link for a deleted post with no CID', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools cid='' communityAddress='community.bso' deleted />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toBe('deleted');
    expect(container.querySelector('a')).toBeNull();
  });

  it('preserves the reply policy and moderator controls for removed posts', async () => {
    const show = async (isReply: boolean, deleted = false) => {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <CommentTools cid='comment-cid' communityAddress='community.bso' isReply={isReply} deleted={deleted} removed />
          </MemoryRouter>,
        );
      });
    };
    await show(true);
    expect(container.textContent).toBe('');
    testState.moderator = true;
    await show(false);
    expect(container.textContent).toContain('mod');
    await show(false, true);
    expect(container.textContent).toContain('deleted');
    expect(container.textContent).not.toContain('mod');
  });

  it.each([
    { kind: 'post', isReply: false, isSingleReply: false },
    { kind: 'thread reply', isReply: true, isSingleReply: false },
    { kind: 'single reply', isReply: true, isSingleReply: true },
  ])('delays $kind actions until they have a CID without dropping draft recovery', async ({ isReply, isSingleReply }) => {
    testState.moderator = true;
    const showReplyForm = vi.fn();
    const renderPublication = (state: 'pending' | 'failed' | 'succeeded') =>
      act(async () => {
        const cid = state === 'succeeded' ? 'published' : undefined;
        root.render(
          <MemoryRouter>
            <CommentTools
              author={{ address: 'account-author' }}
              cid={cid}
              comment={{ cid, index: 0, state, publishingState: state }}
              communityAddress='community.bso'
              failed={state === 'failed'}
              index={0}
              isReply={isReply}
              isSingleReply={isSingleReply}
              postCid={isReply ? 'root' : undefined}
              parentCid={isReply ? 'parent' : undefined}
              showReplyForm={showReplyForm}
            />
          </MemoryRouter>,
        );
      });
    const readLinks = () => Array.from(container.querySelectorAll('a')).map((link) => link.getAttribute('href'));
    await renderPublication('pending');
    expect(readLinks()).toEqual(isReply ? [] : ['/profile/0']);
    expect(container.textContent).not.toMatch(/share|edit|delete|hide|reply_reply|permalink|save|mod|crosspost/);
    if (!isReply) expect(container.textContent).toContain('pending');

    await renderPublication('failed');
    expect(readLinks()).toEqual([]);
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual(['retry_publish', 'abandon_publish']);
    expect(container.textContent).not.toMatch(/share|edit|delete|hide|reply_reply|permalink|save|mod|crosspost/);

    await renderPublication('succeeded');
    expect(readLinks()[0]).toBe('/s/community.bso/comments/published');
    for (const action of ['edit', 'hide', 'mod', 'save']) expect(container.textContent).toContain(action);
    if (isReply) {
      const reply = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === 'reply_reply');
      await act(async () => reply?.click());
      expect(showReplyForm).toHaveBeenCalledOnce();
    }
    if (isSingleReply) expect(readLinks()).toContain('/s/community.bso/comments/root');
  });

  it('does not generate a pending post link from a missing account index', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools cid={undefined} communityAddress='community.bso' />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).not.toMatch(/share|edit|delete|hide|save|mod|crosspost/);
  });

  it('toggles between save and unsave actions', async () => {
    await renderTools();

    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click());
    expect(testState.saveComment).toHaveBeenCalledOnce();

    // The real hook re-renders SaveButton from its store; this mock only changes on remount.
    testState.saved = true;
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderTools();
    const unsaveButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'unsave');
    await act(async () => unsaveButton?.click());
    expect(testState.unsaveComment).toHaveBeenCalledOnce();
  });

  it.each(['pending', 'failed'])('explains the %s edit label', async (editState) => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools cid='comment-cid' communityAddress='community.bso' editState={editState} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector(`[title="${editState}_edit_info"]`)?.textContent).toBe(`${editState}_edit`);
  });

  it('labels only the account post without a CID as pending, not a post that is loading or failed to load', async () => {
    const renderPostWithoutCid = (props: { index?: number; failed?: boolean; comment?: { state: string; publishingState: string } }) =>
      act(async () => {
        root.render(
          <MemoryRouter>
            <CommentTools cid={undefined} communityAddress='community.bso' {...props} />
          </MemoryRouter>,
        );
      });
    const labels = () => Array.from(container.querySelectorAll('[class*="stamp"]')).map((element) => element.textContent);

    await renderPostWithoutCid({});
    expect(labels()).toEqual([]);

    await renderPostWithoutCid({ index: 0 });
    expect(labels()).toEqual(['pending']);

    await renderPostWithoutCid({ index: 0, comment: { state: 'pending', publishingState: 'cancellation-pending' } });
    expect(labels()).toEqual([]);

    await renderPostWithoutCid({ index: 0, failed: true });
    expect(labels()).toEqual(['failed']);
  });

  it("offers to retry or abandon the account's reply that failed to publish", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <CommentTools
            author={{ address: 'account-author' }}
            cid={undefined}
            comment={{ index: 2, state: 'failed' }}
            communityAddress='community.bso'
            failed
            index={2}
            isReply
          />
        </MemoryRouter>,
      );
    });

    const button = (label: string) => Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label)!;
    await act(() => {
      for (const label of ['retry_publish', 'abandon_publish']) {
        button(label).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      }
    });
    expect(testState.retry).not.toHaveBeenCalled();
    expect(testState.abandon).not.toHaveBeenCalled();
    await act(async () => button('retry_publish').click());
    expect(testState.retry).toHaveBeenCalled();
    await act(async () => button('abandon_publish').click());
    expect(testState.abandon).toHaveBeenCalled();
  });

  it.each(['pending', 'unconfirmed'])('offers a local save without resending a %s reply', async (state) => {
    const comment = { index: 2, state, publishingState: state === 'pending' ? 'cancellation-pending' : 'unconfirmed' };
    await act(() =>
      root.render(
        <MemoryRouter>
          <CommentTools cid={undefined} comment={comment} communityAddress='community.bso' index={2} isReply />
        </MemoryRouter>,
      ),
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('cancelled_draft_save_error');
    const button = (label: string) => Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label);
    expect(button('retry_publish')).toBeUndefined();
    expect(Boolean(button('abandon_publish'))).toBe(state === 'unconfirmed');
    expect(container.textContent?.includes('publish_unconfirmed_notice')).toBe(state === 'unconfirmed');
    testState.saveAgain.mockClear();
    await act(() => button('try_saving_again')?.click());
    expect(testState.saveAgain).toHaveBeenCalledOnce();
  });

  it('ignores a second tap on a replacement action only on the draft being saved', async () => {
    const renderDraft = (accountId: string, publishAttemptId: string, failed: boolean) =>
      act(() => {
        const comment = { accountId, publishAttemptId, index: 2, state: failed ? 'failed' : 'pending', publishingState: failed ? 'failed' : 'cancellation-pending' };
        root.render(
          <MemoryRouter>
            <CommentTools cid={undefined} comment={comment} communityAddress='community.bso' index={2} failed={failed} isReply />
          </MemoryRouter>,
        );
      });
    const tap = (label: string) =>
      act(() => {
        const button = Array.from(container.querySelectorAll('button')).find((element) => element.textContent === label)!;
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 60, clientY: 90 }));
      });
    vi.useFakeTimers();
    testState.retry.mockClear();
    testState.abandon.mockClear();
    await renderDraft('owner', 'draft', false);
    await tap('try_saving_again');
    await vi.advanceTimersByTimeAsync(80);
    await renderDraft('owner', 'draft', true);
    await tap('retry_publish');
    await tap('abandon_publish');
    expect(testState.retry).not.toHaveBeenCalled();
    expect(testState.abandon).not.toHaveBeenCalled();
    await renderDraft('other', 'draft', true);
    await tap('retry_publish');
    await renderDraft('owner', 'new', true);
    await tap('abandon_publish');
    expect(testState.retry).toHaveBeenCalledOnce();
    expect(testState.abandon).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(420);
    await renderDraft('owner', 'draft', true);
    await tap('retry_publish');
    expect(testState.retry).toHaveBeenCalledTimes(2);
  });

  it('keeps blocking available under Hide without offering a report that cannot be sent', async () => {
    await renderTools();
    const hide = Array.from(container.querySelectorAll('span')).find((element) => element.textContent === 'hide');
    await act(async () => hide?.click());
    expect(container.textContent).not.toContain('report');
    const block = Array.from(container.querySelectorAll('div')).find((element) => element.textContent === 'hide post');
    await act(async () => block?.click());
    expect(testState.block).toHaveBeenCalledOnce();
  });

  it('keeps moderation controls available to moderators', async () => {
    testState.moderator = true;
    await renderTools();
    expect(Array.from(container.querySelectorAll('li')).map((element) => element.textContent)).toContain('mod');
  });
});
