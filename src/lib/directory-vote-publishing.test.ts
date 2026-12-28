// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Criteria, NameResolver, PubsubVoter, VoteSigner } from '@bitsocial/pubsub-voting';
import { isDirectoryVoteRefreshDue, publishDirectoryVote, resolveDirectoryCommunity, withDirectoryVoteLock } from './directory-vote-publishing';

const PUBLIC_KEY = '12D3KooWR7nTdKZqZ1twGWMfVsXYDGp1XAKUrnYznKP651jFrizE';
const criteria = { contestId: 'seedit-dir-a-vote-test-1', blocksPerBucket: 1800, voteExpiryBuckets: 720 } as Criteria;
const signer = { address: () => '0xabc', signBallot: vi.fn() } as VoteSigner;

const createVoter = (eligible: boolean) => {
  const publish = vi.fn(() => Promise.resolve({ bundle: { blockNumber: 3600 } }));
  const createContestVote = vi.fn(() => Promise.resolve({ publish }));
  const checkEligibility = vi.fn(() => Promise.resolve(eligible ? { eligible: true } : { eligible: false, error: 'this wallet holds none of the gate token' }));
  const voter = { createContest: vi.fn(() => Promise.resolve({ topic: 'bitsocial-votes/topic', checkEligibility })), createContestVote } as unknown as PubsubVoter;
  return { voter, createContestVote, checkEligibility, publish };
};

const createResolver = (records: Record<string, string>): NameResolver => ({
  key: 'bso-test',
  provider: 'test',
  canResolve: ({ name }) => name.endsWith('.bso'),
  normalize: ({ name }) => name.toLowerCase(),
  resolve: vi.fn(({ name }: { name: string }) => Promise.resolve(records[name] ? { publicKey: records[name] } : undefined)),
});

describe('publishDirectoryVote', () => {
  it('checks eligibility, then publishes one upvote and reports its topic and block', async () => {
    const { voter, createContestVote, checkEligibility } = createVoter(true);
    const community = { name: 'community.bso', publicKey: PUBLIC_KEY };

    await expect(publishDirectoryVote({ voter, criteria, signer, address: '0xabc', community })).resolves.toEqual({
      status: 'published',
      topic: 'bitsocial-votes/topic',
      blockNumber: 3600,
    });
    expect(checkEligibility).toHaveBeenCalledWith({ address: '0xabc' });
    expect(createContestVote).toHaveBeenCalledWith({ criteria, votes: [{ community, vote: 1 }], signer });
  });

  it('does not publish for a wallet without the Pass', async () => {
    const { voter, publish } = createVoter(false);

    await expect(publishDirectoryVote({ voter, criteria, signer, address: '0xabc', community: { publicKey: PUBLIC_KEY } })).resolves.toEqual({
      status: 'ineligible',
    });
    expect(publish).not.toHaveBeenCalled();
  });

  it('signs nothing when it is cancelled during the eligibility check', async () => {
    const { voter, createContestVote, checkEligibility } = createVoter(true);
    let cancelled = false;
    checkEligibility.mockImplementationOnce(async () => {
      cancelled = true;
      return { eligible: true };
    });

    await expect(
      publishDirectoryVote({ voter, criteria, signer, address: '0xabc', community: { publicKey: PUBLIC_KEY }, isCancelled: () => cancelled }),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(createContestVote).not.toHaveBeenCalled();
  });

  it('signs nothing when it is cancelled after the publish began, before the ballot reaches the signer', async () => {
    const { voter, createContestVote } = createVoter(true);
    const signBallot = vi.fn(async () => ({ signature: '0x', type: 'eip712' }));
    let cancelled = false;
    // The library reads the chain head between publish() and the signature, and may wrap what the signer throws.
    createContestVote.mockImplementation((async (options: { signer: VoteSigner }) => ({
      publish: async () => {
        cancelled = true;
        try {
          await options.signer.signBallot({} as Parameters<VoteSigner['signBallot']>[0]);
        } catch (cause) {
          throw new Error('publish failed', { cause });
        }
        return { bundle: { blockNumber: 3600 } };
      },
    })) as never);

    await expect(
      publishDirectoryVote({
        voter,
        criteria,
        signer: { address: () => '0xabc', signBallot } as unknown as VoteSigner,
        address: '0xabc',
        community: { publicKey: PUBLIC_KEY },
        isCancelled: () => cancelled,
      }),
    ).resolves.toEqual({ status: 'cancelled' });
    expect(signBallot).not.toHaveBeenCalled();
  });

  it('still reports a publish that fails for another reason', async () => {
    const { voter, publish } = createVoter(true);
    publish.mockRejectedValueOnce(new Error('no peers'));

    await expect(publishDirectoryVote({ voter, criteria, signer, address: '0xabc', community: { publicKey: PUBLIC_KEY }, isCancelled: () => false })).rejects.toThrow(
      'no peers',
    );
  });

  it('withdraws with an empty ballot without an eligibility read', async () => {
    const { voter, createContestVote, checkEligibility } = createVoter(false);

    await expect(publishDirectoryVote({ voter, criteria, signer, address: '0xabc', community: undefined })).resolves.toMatchObject({ status: 'published' });
    expect(checkEligibility).not.toHaveBeenCalled();
    expect(createContestVote).toHaveBeenCalledWith({ criteria, votes: [], signer });
  });
});

describe('withDirectoryVoteLock', () => {
  it('runs operations for one wallet and contest in order, even after a failure', async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    const first = withDirectoryVoteLock('0xabc:contest', async () => {
      events.push('first:start');
      await new Promise<void>((resolve) => (releaseFirst = resolve));
      events.push('first:end');
      throw new Error('first failed');
    });
    const second = withDirectoryVoteLock('0xabc:contest', async () => {
      events.push('second');
      return 2;
    });
    const other = withDirectoryVoteLock('0xabc:other', async () => {
      events.push('other');
    });

    await other;
    expect(events).toEqual(['first:start', 'other']);
    releaseFirst();
    await expect(first).rejects.toThrow('first failed');
    await expect(second).resolves.toBe(2);
    expect(events).toEqual(['first:start', 'other', 'first:end', 'second']);
  });
});

describe('withDirectoryVoteLock across tabs', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('holds a Web Lock named for the wallet and contest, so other tabs wait for the operation too', async () => {
    const request = vi.fn((_name: string, callback: () => Promise<unknown>) => callback());
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });

    await expect(withDirectoryVoteLock('0xabc:contest', async () => 'done')).resolves.toBe('done');

    expect(request).toHaveBeenCalledWith('seedit-directory-vote:0xabc:contest', expect.any(Function));
  });
});

describe('isDirectoryVoteRefreshDue', () => {
  it('is due once half of the expiry window has passed, counted in buckets', () => {
    const signedAt = 10 * 1800 + 5;

    expect(isDirectoryVoteRefreshDue(criteria, signedAt, (10 + 359) * 1800 + 1799, false)).toBe(false);
    expect(isDirectoryVoteRefreshDue(criteria, signedAt, (10 + 360) * 1800, false)).toBe(true);
  });

  it('is due in the very next bucket for a ballot that replaced another in its own bucket', () => {
    expect(isDirectoryVoteRefreshDue(criteria, 10 * 1800, 10 * 1800 + 1799, true)).toBe(false);
    expect(isDirectoryVoteRefreshDue(criteria, 10 * 1800, 11 * 1800, true)).toBe(true);
  });
});

describe('resolveDirectoryCommunity', () => {
  it('resolves a typed .bso address, ignoring slashes and case', async () => {
    const resolvers = [createResolver({ 'community.bso': PUBLIC_KEY })];

    await expect(resolveDirectoryCommunity(' /Community.bso/ ', resolvers)).resolves.toEqual({ name: 'community.bso', publicKey: PUBLIC_KEY });
    expect(resolvers[0]?.resolve).toHaveBeenCalledWith({ name: 'community.bso', log: expect.any(Function) });
  });

  it('resolves an address as Seedit writes it, with s/ and without .bso', async () => {
    const resolvers = [createResolver({ 'community.bso': PUBLIC_KEY })];

    for (const input of ['s/community.bso', '/s/community', 'community']) {
      await expect(resolveDirectoryCommunity(input, resolvers)).resolves.toEqual({ name: 'community.bso', publicKey: PUBLIC_KEY });
    }
    await expect(resolveDirectoryCommunity(`s/${PUBLIC_KEY}`, resolvers)).resolves.toEqual({ publicKey: PUBLIC_KEY });
  });

  it('lets the caller cancel the lookup', async () => {
    const resolvers = [createResolver({ 'community.bso': PUBLIC_KEY })];
    const { signal } = new AbortController();

    await resolveDirectoryCommunity('community.bso', resolvers, signal);
    expect(resolvers[0]?.resolve).toHaveBeenCalledWith(expect.objectContaining({ abortSignal: signal }));
  });

  it('accepts a raw public key without resolving it', async () => {
    await expect(resolveDirectoryCommunity(PUBLIC_KEY, undefined)).resolves.toEqual({ publicKey: PUBLIC_KEY });
  });

  it('rejects unknown names, unsupported TLDs, and malformed keys', async () => {
    const resolvers = [createResolver({})];

    await expect(resolveDirectoryCommunity('missing.bso', resolvers)).resolves.toBeUndefined();
    await expect(resolveDirectoryCommunity('community.eth', resolvers)).resolves.toBeUndefined();
    // Unlike 5chan, a single word is Seedit's shorthand for a .bso name.
    await expect(resolveDirectoryCommunity('not-a-key', resolvers)).resolves.toBeUndefined();
    await expect(resolveDirectoryCommunity('1'.repeat(35), resolvers)).resolves.toBeUndefined();
    await expect(resolveDirectoryCommunity('   ', resolvers)).resolves.toBeUndefined();
  });
});
