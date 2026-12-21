// @vitest-environment jsdom

import { EventEmitter } from 'node:events';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { deleteComment, useAccountComment, type PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import database from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import accounts from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { resetPublications } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/publish-with-recovery.js';
import communities from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/index.js';
import useChallengesStore from '../stores/use-challenges-store';
import useFailedCommentActions from './use-failed-comment-actions';

// Skip automatic account creation. The SDK's LocalForage database uses this jsdom window's private storage.
vi.hoisted(() => {
  vi.stubGlobal('BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZED_ONCE', true);
});
vi.mock('./use-sign-in', () => ({ useRequireSignIn: () => () => true }));

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  resetPublications();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const holdPublication = () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sent: PublishCommentOptions[] = [];
  const createComment = async (options: PublishCommentOptions) => {
    entered.resolve();
    await release.promise;
    const publication = Object.assign(new EventEmitter(), {
      ...options,
      author: { ...options.author, address: options.author.name ?? options.signer.address, publicKey: options.signer.address },
      clients: {},
      state: 'stopped',
      publishingState: 'stopped',
      publish: async () => {
        sent.push(options);
        publication.state = 'publishing';
        publication.emit('statechange', publication.state);
        publication.publishingState = 'waiting-challenge-answers';
        publication.emit('publishingstatechange', publication.publishingState);
        publication.emit('challenge', { challenges: { 0: { type: 'text/plain', challenge: 'Question' } } });
      },
      stop: async () => {
        publication.state = 'stopped';
        publication.emit('statechange', publication.state);
      },
      publishChallengeAnswers: async () => {},
    });
    return publication;
  };
  return { createComment, entered, release, sent };
};

const profile = (name: string) => ({
  name: name + '.bso',
  displayName: name,
  avatar: { id: name },
  wallets: { eth: { address: name } },
  flair: { text: name },
  flairs: [{ text: name }],
});

it.each([
  { scenario: 'changed profile', original: { ...profile('original'), address: 'original.bso' }, expected: profile('original') },
  { scenario: 'new profile', original: { address: 'local' }, expected: {} },
  { scenario: 'missing address', original: {}, expected: {} },
  { scenario: 'legacy name', original: { address: 'legacy.bso' }, expected: { name: 'legacy.bso' } },
  { scenario: 'failed claim', original: { address: 'local' }, expected: {} },
])('retains the moved draft across a retry remount ($scenario)', async ({ scenario, original, expected }) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('alert', vi.fn());
  // In this single-writer fixture, grant both the SDK's shared publication lock and its storage lock immediately.
  const request = (_name: string, options: LockOptions | (() => Promise<void>), work?: () => Promise<void>) => (typeof options === 'function' ? options() : work?.());
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  const id = `retry-${scenario}`;
  const communityAddress = 'music.bso';
  const author = { publicKey: 'local', ...original };
  const currentAuthor = { publicKey: 'local', ...profile('changed'), address: 'changed.bso' };
  const draft = {
    communityAddress,
    content: 'same',
    spoiler: true,
    flairs: [{ text: 'music' }],
    ...(scenario === 'legacy name'
      ? { parentCid: 'parent', postCid: 'root', gallery: [{ link: 'https://example.invalid/photo.png' }], quotedCids: ['quote'] }
      : { title: 'Track' }),
  };
  const { createComment, entered, release, sent } = holdPublication();

  for (const content of ['earlier', draft.content, draft.content]) {
    await database.addAccountComment(id, { ...draft, content, author, timestamp: 1000, state: 'stopped', publishingState: 'failed' });
  }
  const rows = await database.getAccountComments(id);
  const [, failed, twin] = rows;
  expect(failed.publishAttemptId).toBeTypeOf('string');
  expect(failed.publishAttemptId).not.toBe(twin.publishAttemptId);
  communities.setState({ communities: { [communityAddress]: { address: communityAddress, updatedAt: 1, challenges: [] } } });
  accounts.setState({
    activeAccountId: id,
    accounts: { [id]: { id, pkc: { createComment }, signer: { address: author.publicKey }, author: currentAuthor } },
    accountsComments: { [id]: rows },
  });

  let actions!: ReturnType<typeof useFailedCommentActions>;
  const Controls = ({ index }: { index: number }) => {
    actions = useFailedCommentActions(useAccountComment({ commentIndex: index }));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const render = (index: number) =>
    root.render(
      <MemoryRouter>
        <Controls key={index} index={index} />
      </MemoryRouter>,
    );
  try {
    await act(() => render(1));
    expect(actions.canRetry).toBe(true);
    let retry!: Promise<void>;
    await act(async () => {
      retry = actions.retry();
      await Promise.race([entered.promise, retry]);
    });
    await act(async () => {
      await deleteComment(0);
      render(0);
    });
    expect(actions.isBusy).toBe(true);
    const remove = vi.spyOn(database, 'deleteAccountComment');
    if (scenario === 'failed claim') {
      vi.spyOn(database, 'addAccountComment').mockRejectedValueOnce(new Error('Storage full'));
      vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    }
    await act(async () => {
      const duplicate = actions.retry();
      release.resolve();
      await Promise.all([retry, duplicate]);
    });
    expect(remove).not.toHaveBeenCalled();
    const stored = await database.getAccountComments(id);
    if (scenario === 'failed claim') {
      expect(window.alert).toHaveBeenCalledExactlyOnceWith('Storage full');
      expect(sent).toHaveLength(0);
      expect(stored).toEqual([
        { ...failed, index: 0 },
        { ...twin, index: 1 },
      ]);
      expect(actions.canRetry).toBe(true);
      expect(actions.isBusy).toBe(false);
      return;
    }
    expect(window.alert).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject(draft);
    expect(sent[0].author).toEqual(expected);
    expect(stored[0].author).toEqual({ ...expected, publicKey: 'local', address: 'name' in expected ? expected.name : 'local', shortAddress: expect.any(String) });
    expect(sent[0]).not.toHaveProperty('publishAttemptId');
    expect(stored).toHaveLength(2);
    expect(stored[0].publishAttemptId).toBeTypeOf('string');
    expect(stored[0].publishAttemptId).not.toBe(failed.publishAttemptId);
    expect(stored[1]).toEqual({ ...twin, index: 1 });
    expect(actions.canRetry).toBe(false);
    expect(useChallengesStore.getState().challenges).toHaveLength(1);
    await act(async () => useChallengesStore.getState().abandonCurrentChallenge());
    expect(actions.canRetry).toBe(true);
    expect(actions.isBusy).toBe(false);
    expect((await database.getAccountComments(id))[0]).toMatchObject({ publishAttemptId: stored[0].publishAttemptId, publishingState: 'failed' });

    // Retry the replacement. A late cancel after an answer cannot establish rejection.
    await act(() => actions.retry());
    expect(sent).toHaveLength(2);
    expect(sent[1].author).toEqual(expected);
    const [prompt] = useChallengesStore.getState().challenges;
    await act(async () => {
      await prompt.challenge[1].publishChallengeAnswers({ 0: 'answer' });
      useChallengesStore.getState().removeChallenge();
      await prompt.onAbandon?.();
    });
    const [unconfirmed, neighbor] = await database.getAccountComments(id);
    expect(unconfirmed.publishAttemptId).not.toBe(stored[0].publishAttemptId);
    expect(unconfirmed).toMatchObject({ ...draft, publishingState: 'unconfirmed' });
    expect(neighbor).toEqual(stored[1]);
    expect(actions).toMatchObject({ canRetry: false, canAbandon: false, notice: 'publish_unconfirmed_notice' });
    expect(remove).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    await act(() => root.unmount());
  }
});
