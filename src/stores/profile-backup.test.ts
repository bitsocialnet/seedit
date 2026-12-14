// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backupPublishedPost } from './profile-backup';
import { useProfileStore } from './use-profile-store';

const profile = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
const signature = { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' };
const record = { signature, communityPublicKey: 'other-board', title: 'Signed original' };
const post = { cid: 'post', raw: { comment: record }, title: 'Display title' };
const state = vi.hoisted(() => ({
  account: {} as Record<string, any>,
  history: [] as Record<string, any>[],
  community: {} as Record<string, any>,
  publish: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', async () => ({
  createCrosspost: (await import('@bitsocial/bitsocial-react-hooks/dist/lib/crosspost.js')).createCrosspost,
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-actions.js', () => ({ publishComment: state.publish }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ activeAccountId: 'one', accounts: { one: state.account }, accountsComments: { one: state.history } }) },
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js', () => ({
  default: { getState: () => ({ communities: { [profile]: state.community } }) },
}));

describe('profile backup', () => {
  beforeEach(() => {
    state.account = { id: 'one', name: 'Alice', signer: { address: profile }, forgeHosting: { profile: { address: profile }, signedIn: { email: 'alice@example.org' } } };
    state.history = [];
    state.community = {};
    state.publish.mockReset();
    useProfileStore.setState({ profiles: {} });
  });

  it('publishes only the bare immutable record, under the account that signed it', async () => {
    await Promise.all([backupPublishedPost(post), backupPublishedPost(post)]);
    expect(state.publish).toHaveBeenCalledTimes(1);
    expect(state.publish).toHaveBeenCalledWith(
      {
        communityAddress: profile,
        crosspost: { cid: post.cid, comment: record },
        onChallenge: expect.any(Function),
        onError: expect.any(Function),
        onChallengeVerification: expect.any(Function),
      },
      'Alice',
    );
    state.history = [{ communityAddress: profile, crosspost: { cid: post.cid } }];
    await backupPublishedPost(post);
    expect(state.publish).toHaveBeenCalledTimes(1);
    state.history = [];
    state.community = { posts: { pages: { new: { comments: [{ crosspost: { cid: post.cid } }] } } } };
    await backupPublishedPost(post);
    expect(state.publish).toHaveBeenCalledTimes(1);
  });

  it('honors each key’s opt-out and works on a local RPC profile without Forge', async () => {
    useProfileStore.getState().update(profile, { backup: false });
    await backupPublishedPost(post);
    state.account.forgeHosting = undefined;
    useProfileStore.getState().update(profile, { backup: true });
    await backupPublishedPost(post);
    expect(state.publish).not.toHaveBeenCalled();
    state.account.pkcOptions = { pkcRpcClientsOptions: ['ws://127.0.0.1:9138'] };
    useProfileStore.getState().update(profile, { local: true });
    await backupPublishedPost(post);
    expect(state.publish).toHaveBeenCalledOnce();
  });

  it('does not expose aliases, replies, pending submissions, or post to an unrelated account', async () => {
    for (const changes of [
      { cid: undefined },
      { parentCid: 'parent' },
      { pendingApproval: true },
      { communityAddress: profile },
      { pseudonymityMode: 'per-post' },
      { raw: { comment: { ...record, communityPublicKey: profile } } },
      { raw: { comment: { ...record, signature: { ...signature, publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' } } } },
    ])
      await backupPublishedPost({ ...post, ...changes });
    state.account.signer.address = 'changed-key';
    await backupPublishedPost(post);
    expect(state.publish).not.toHaveBeenCalled();
  });
});
