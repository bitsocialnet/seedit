// @vitest-environment jsdom

import { EventEmitter } from 'node:events';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { deleteComment, useAccountComment, usePublishComment, type PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import database from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import accounts from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { resetPublications } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/publish-with-recovery.js';
import communities from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/index.js';
import useChallengesStore from '../stores/use-challenges-store';
import useRetryCancellationStore from '../stores/use-retry-cancellation-store';
import useFailedCommentActions from './use-failed-comment-actions';

// Skip automatic account creation. The SDK's LocalForage database uses this jsdom window's private storage.
vi.hoisted(() => {
  vi.stubGlobal('BITSOCIAL_REACT_HOOKS_ACCOUNTS_STORE_INITIALIZED_ONCE', true);
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('./use-sign-in', () => ({ useRequireSignIn: () => () => true }));

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  resetPublications();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const grantLocks = () => {
  // In this single-writer fixture, grant both the SDK's shared publication lock and its storage lock immediately.
  const request = (_name: string, options: LockOptions | (() => Promise<void>), work?: () => Promise<void>) => (typeof options === 'function' ? options() : work?.());
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
};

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

type DraftActions = ReturnType<typeof useFailedCommentActions>;

const prepareRetry = async (scenario: string, original: object, observe: (actions: DraftActions) => void) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('alert', vi.fn());
  grantLocks();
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

  const Controls = ({ index }: { index: number }) => {
    observe(useFailedCommentActions(useAccountComment({ commentIndex: index })));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const render = (index: number) =>
    root.render(
      <MemoryRouter>
        <Controls key={index} index={index} />
      </MemoryRouter>,
    );
  return { id, draft, failed, twin, root, render, entered, release, sent };
};

it.each([
  { scenario: 'changed profile', original: { ...profile('original'), address: 'original.bso' }, expected: profile('original') },
  { scenario: 'new profile', original: { address: 'local' }, expected: {} },
  { scenario: 'missing address', original: {}, expected: {} },
  { scenario: 'legacy name', original: { address: 'legacy.bso' }, expected: { name: 'legacy.bso' } },
  { scenario: 'failed claim', original: { address: 'local' }, expected: {} },
])('retains the moved draft across a retry remount ($scenario)', async ({ scenario, original, expected }) => {
  let actions!: DraftActions;
  const { id, draft, failed, twin, root, render, entered, release, sent } = await prepareRetry(scenario, original, (next) => {
    actions = next;
  });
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
    expect(actions).toMatchObject({ canRetry: false, notice: 'publish_unconfirmed_notice' });
    expect(remove).not.toHaveBeenCalled();

    // A CID-less draft has no edit menu. Only an explicit Abandon should remove the local copy.
    await act(() => actions.retry());
    expect(sent).toHaveLength(2);
    await act(() => actions.abandon());
    expect(remove).toHaveBeenCalledOnce();
    expect(await database.getAccountComments(id)).toEqual([{ ...neighbor, index: 0 }]);
  } finally {
    release.resolve();
    await act(() => root.unmount());
  }
});

it.each(['transient', 'persistent'])('retains a cancelled retry through a %s storage failure', async (failure) => {
  let actions!: DraftActions;
  const { id, draft, twin, root, render, release, sent } = await prepareRetry(`cancel-${failure}`, { address: 'local' }, (next) => {
    actions = next;
  });
  release.resolve();
  try {
    await act(() => render(1));
    await act(() => actions.retry());
    const claimed = await database.getAccountComments(id);
    expect(claimed[1]).toMatchObject(draft);
    expect(sent).toHaveLength(1);
    const add = database.addAccountComment;
    const writes = vi.spyOn(database, 'addAccountComment');
    const full = new Error('Storage full');
    writes.mockRejectedValueOnce(full);
    if (failure === 'persistent') writes.mockRejectedValueOnce(full);
    await act(() => useChallengesStore.getState().abandonCurrentChallenge());
    expect(writes).toHaveBeenCalledTimes(2);
    expect(window.alert).not.toHaveBeenCalled();
    expect(useChallengesStore.getState().challenges).toHaveLength(0);
    expect(sent).toHaveLength(1);
    if (failure === 'transient') {
      expect(actions.canRetry).toBe(true);
      expect(actions.saveAgain).toBeUndefined();
      expect((await database.getAccountComments(id))[1]).toMatchObject({ ...claimed[1], state: 'stopped', publishingState: 'failed' });
      return;
    }
    expect(await database.getAccountComments(id)).toEqual(claimed);
    expect(actions).toMatchObject({ canRetry: false, canAbandon: false, isBusy: false });
    expect(actions.saveAgain).toBeTypeOf('function');
    const stale = actions.saveAgain!;
    await act(() => actions.retry());
    expect(sent).toHaveLength(1);

    // A second account can contain a copy of this attempt. Switching back must restore the original action.
    await act(() => {
      accounts.setState(({ accounts, accountsComments }) => ({
        activeAccountId: 'other',
        accounts: { ...accounts, other: { ...accounts[id], id: 'other' } },
        accountsComments: { ...accountsComments, other: accountsComments[id].map((row) => ({ ...row, accountId: 'other' })) },
      }));
    });
    expect(actions.saveAgain).toBeUndefined();
    await act(() => stale());
    await act(() => accounts.setState({ activeAccountId: id }));
    await act(() => deleteComment(0));
    expect(actions.saveAgain).toBeUndefined(); // The identical neighbor now occupies index 1.
    await act(() => stale());
    expect(writes).toHaveBeenCalledTimes(2);
    await act(() => render(0));
    expect(actions.saveAgain).toBeTypeOf('function');

    // The SDK reports another unsuccessful save through onError and resolves its promise.
    writes.mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    await act(() => actions.saveAgain!());
    expect(window.alert).not.toHaveBeenCalled();
    expect(writes).toHaveBeenCalledTimes(4);
    expect(actions.saveAgain).toBeTypeOf('function');
    expect(actions.isBusy).toBe(false);
    expect(await database.getAccountComments(id)).toEqual([
      { ...claimed[1], index: 0 },
      { ...twin, index: 1 },
    ]);

    const resume = Promise.withResolvers<void>();
    writes.mockImplementationOnce(async (...args) => {
      await resume.promise;
      return add(...args);
    });
    const save = actions.saveAgain!;
    let saving!: Promise<void[]>;
    await act(async () => {
      saving = Promise.all([save(), save()]);
    });
    const pending = { busy: actions.isBusy, writes: writes.mock.calls.length };
    resume.resolve();
    await act(async () => {
      await saving;
    });
    expect(pending).toEqual({ busy: true, writes: 5 });
    expect(writes).toHaveBeenCalledTimes(5);
    expect(actions.saveAgain).toBeUndefined();
    expect(actions).toMatchObject({ canRetry: true, isBusy: false });
    expect(await database.getAccountComments(id)).toEqual([
      { ...claimed[1], index: 0, state: 'stopped', publishingState: 'failed' },
      { ...twin, index: 1 },
    ]);
    expect(sent).toHaveLength(1);
    await act(() => actions.retry());
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject(draft);
    writes.mockClear();
    await act(save);
    expect(writes).not.toHaveBeenCalled();
    expect(useChallengesStore.getState().challenges).toHaveLength(1);
    await act(() => useChallengesStore.getState().abandonCurrentChallenge());
  } finally {
    await act(() => root.unmount());
  }
});

it('saves only the cancelled exchange and preserves uncertainty after an answer', async () => {
  let actions!: DraftActions;
  const { id, root, render, sent, release } = await prepareRetry('queued', { address: 'local' }, (next) => {
    actions = next;
  });
  release.resolve();
  try {
    for (const index of [1, 2]) {
      await act(() => render(index));
      await act(() => actions.retry());
    }
    const [, second] = useChallengesStore.getState().challenges;
    expect(sent).toHaveLength(2);
    const writes = vi.spyOn(database, 'addAccountComment');
    const full = new Error('Storage full');
    writes.mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    await act(() => useChallengesStore.getState().abandonCurrentChallenge());
    expect(useChallengesStore.getState().challenges).toEqual([second]);
    expect(actions.saveAgain).toBeUndefined();
    await act(() => render(1));
    await act(() => actions.saveAgain!());
    expect((await database.getAccountComments(id))[1].publishingState).toBe('failed');
    expect(useChallengesStore.getState().challenges).toEqual([second]);

    await act(() => render(2));
    writes.mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    await act(async () => {
      await second.challenge[1].publishChallengeAnswers({ 0: 'answer' });
      useChallengesStore.getState().removeChallenge();
      await second.onAbandon?.();
    });
    const uncertain = { canRetry: false, canAbandon: true, notice: 'publish_unconfirmed_notice' };
    expect(actions).toMatchObject(uncertain);
    await act(() => actions.saveAgain!());
    expect(actions).toMatchObject(uncertain);
    expect(actions.saveAgain).toBeUndefined();
    expect((await database.getAccountComments(id))[2].publishingState).toBe('unconfirmed');
    expect(sent).toHaveLength(2);
  } finally {
    await act(() => root.unmount());
  }
});

it.each(['confirmed', 'removed', 'unconfirmed', 'account deleted'])('forgets the cancellation when its attempt is %s', async (outcome) => {
  let actions!: DraftActions;
  const { id, root, render, sent, release } = await prepareRetry(outcome, { address: 'local' }, (next) => {
    actions = next;
  });
  release.resolve();
  try {
    await act(() => render(1));
    await act(() => actions.retry());
    const full = new Error('Storage full');
    const writes = vi.spyOn(database, 'addAccountComment').mockRejectedValueOnce(full).mockRejectedValueOnce(full);
    await act(() => useChallengesStore.getState().abandonCurrentChallenge());
    const save = actions.saveAgain!;
    expect(save).toBeTypeOf('function');
    await act(() => root.render(null));
    const rows = accounts.getState().accountsComments[id];
    if (outcome === 'account deleted') accounts.setState({ accounts: {}, activeAccountId: undefined });
    else {
      const verdict = outcome === 'unconfirmed' ? { publishingState: 'unconfirmed' } : { cid: 'accepted' };
      accounts.setState({ accountsComments: { [id]: outcome === 'removed' ? [] : rows.map((row) => ({ ...row, ...verdict })) } });
    }
    expect(useRetryCancellationStore.getState().cancellations).toHaveLength(0);
    await act(save);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(1);
  } finally {
    await act(() => root.unmount());
  }
});

it('leaves an ordinary publication alone while the hooks rebuild its signed request after a timeout', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('alert', vi.fn());
  grantLocks();
  const id = 'automatic-recovery';
  const communityAddress = 'music.bso';
  const author = { publicKey: 'local', address: 'local' };
  const draft = { communityAddress, title: 'Track', content: 'original' };
  const signed = { ...draft, signature: { type: 'fixture' } };
  const resume = Promise.withResolvers<void>();
  const publish = vi.fn();
  const started = Promise.withResolvers<EventEmitter & { state: string; publishingState: string }>();
  const createComment = vi.fn(async (options: PublishCommentOptions) => {
    if (options === signed) await resume.promise;
    const publication = Object.assign(new EventEmitter(), {
      ...options,
      author,
      clients: {},
      raw: { pubsubMessageToPublish: signed },
      state: 'stopped',
      publishingState: 'stopped',
      async publish() {
        started.resolve(publication);
        publish(options);
        publication.state = 'publishing';
        publication.emit('statechange', publication.state);
      },
      stop: vi.fn(),
      publishChallengeAnswers: vi.fn(),
    });
    return publication;
  });
  communities.setState({ communities: { [communityAddress]: { address: communityAddress, updatedAt: 1, challenges: [] } } });
  accounts.setState({
    activeAccountId: id,
    accounts: { [id]: { id, pkc: { createComment }, signer: { address: author.publicKey }, author } },
    accountsComments: { [id]: [] },
  });
  let sender!: ReturnType<typeof usePublishComment>;
  let actions!: ReturnType<typeof useFailedCommentActions>;
  const Controls = () => {
    sender = usePublishComment({ ...draft, onChallenge: vi.fn(), onChallengeVerification: vi.fn(), onError: vi.fn() });
    actions = useFailedCommentActions(useAccountComment({ commentIndex: 0 }));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  try {
    await act(() =>
      root.render(
        <MemoryRouter>
          <Controls />
        </MemoryRouter>,
      ),
    );
    await act(() => sender.publishComment());
    const original = await started.promise;
    const saved = await database.getAccountComments(id);
    await act(async () => {
      original.state = 'stopped';
      original.emit('statechange', original.state);
      original.publishingState = 'failed';
      original.emit('error', Object.assign(new Error('timeout'), { code: 'ERR_PUBSUB_DID_NOT_RECEIVE_RESPONSE_AFTER_PUBLISHING_CHALLENGE_REQUEST' }));
    });
    expect(createComment).toHaveBeenLastCalledWith(signed);
    expect(accounts.getState().accountsComments[id][0]).toMatchObject({ state: 'stopped', publishingState: 'unconfirmed' });
    expect(actions.canRetry).toBe(false);
    await act(() => actions.abandon());
    expect(window.alert).toHaveBeenCalledExactlyOnceWith('pending');
    expect(await database.getAccountComments(id)).toEqual(saved);
    await act(async () => resume.resolve());
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenLastCalledWith(signed);
  } finally {
    resume.resolve();
    await act(async () => {
      await sender.abandonPublish();
      root.unmount();
    });
  }
});

it('allows local removal when the account hook fills in an older draft’s missing author', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const id = 'legacy-missing-author';
  const draft = { communityAddress: 'music.bso', content: 'saved text', timestamp: 1000 };
  await database.addAccountComment(id, draft);
  await database.addAccountComment(id, { ...draft, content: 'keep' });
  const rows = await database.getAccountComments(id);
  expect(rows[0].publishAttemptId).toBeUndefined();
  expect(rows[0].author).toBeUndefined();
  accounts.setState({
    activeAccountId: id,
    accounts: { [id]: { id, pkc: {}, author: { address: 'local', publicKey: 'local' } } },
    accountsComments: { [id]: rows },
  });
  let actions!: ReturnType<typeof useFailedCommentActions>;
  const Controls = () => {
    const comment = useAccountComment({ commentIndex: 0 });
    expect(comment.author?.address).toBe('local');
    actions = useFailedCommentActions(comment);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  try {
    await act(() =>
      root.render(
        <MemoryRouter>
          <Controls />
        </MemoryRouter>,
      ),
    );
    expect(actions).toMatchObject({ canRetry: false, notice: 'publish_unconfirmed_notice' });
    await act(() => actions.abandon());
    expect(await database.getAccountComments(id)).toEqual([{ ...rows[1], index: 0 }]);
  } finally {
    await act(() => root.unmount());
  }
});
