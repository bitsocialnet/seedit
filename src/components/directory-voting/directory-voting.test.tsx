// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryListCommunity } from '../../lib/utils/directory-list-utils';
import DirectoryVoting, { DirectoryVoteForm, DirectoryVoteStatus } from '.';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: undefined as unknown,
  tally: {} as Record<string, unknown>,
  votedCommunity: undefined as unknown,
  pendingVote: undefined as unknown,
  toggleVote: vi.fn(),
  voteForAddress: vi.fn(),
  submitCommunity: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../../hooks/use-vote-tally', () => ({ useVoteTally: () => testState.tally }));
vi.mock('../../hooks/use-directory-vote', () => ({
  useDirectoryVote: () => ({
    votedCommunity: testState.votedCommunity,
    pendingVote: testState.pendingVote,
    toggleVote: testState.toggleVote,
    voteForAddress: testState.voteForAddress,
    submitCommunity: testState.submitCommunity,
  }),
}));
vi.mock('react-router-dom', () => ({ Link: ({ children, to }: { children?: React.ReactNode; to: string }) => createElement('a', { href: to }, children) }));
vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey, values, components }: { i18nKey: string; values?: Record<string, string>; components: Record<string, React.ReactElement> }) =>
    createElement(
      'span',
      null,
      i18nKey,
      ' ',
      values?.address,
      ...Object.entries(components).map(([key, component]) => createElement(React.Fragment, { key }, component)),
    ),
  useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => [key, values?.address, values?.error, values?.directoryCode].filter(Boolean).join(' ') }),
}));

const listed = { address: 'memes-posting.bso', publicKey: '12D3KooWMemes' };
const keyless = { address: 'keyless.bso' };
const ready = (bucketChainId = 84532) => ({
  state: 'ready',
  criteria: { bucketChainId },
  contest: {},
  tally: { contestId: 'seedit-dir-memes-vote-test-1', ranking: [] },
});
const withNode = { pkc: { clients: { libp2pJsClients: { libp2pjs: {} } } } };
const formClasses = { form: '', label: '', input: '', button: '' };

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () =>
    root.render(
      <DirectoryVoting directoryCode='memes'>
        {(voting) => (
          <>
            <DirectoryVoteStatus voting={voting} directoryCode='memes' className='' />
            {([listed, keyless] as DirectoryListCommunity[]).map((community) => (
              <button
                key={community.address}
                data-row={community.address}
                aria-pressed={voting.isVoted(community)}
                aria-busy={voting.isPending(community)}
                disabled={!voting.canVote}
                onClick={() => voting.vote(community)}
              />
            ))}
            <DirectoryVoteForm voting={voting} classes={formClasses} />
          </>
        )}
      </DirectoryVoting>,
    ),
  );
  // The voting code is downloaded on demand.
  await act(async () => void (await vi.dynamicImportSettled()));
};

const status = () => container.querySelector('[data-pubsub-vote-tally-state]')?.getAttribute('data-pubsub-vote-tally-state');
const message = () => container.querySelector('[role="status"]')?.textContent;
const row = (address: string) => container.querySelector<HTMLButtonElement>(`[data-row="${address}"]`)!;
const click = (address: string) => act(async () => row(address).click());

const type = async (address: string) => {
  const input = container.querySelector<HTMLInputElement>('form input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, address);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return input;
};

const typeAndSubmit = async (address: string) => {
  const input = await type(address);
  await act(async () => void container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  return input;
};

describe('DirectoryVoting', () => {
  beforeEach(() => {
    testState.account = withNode;
    testState.tally = ready();
    testState.votedCommunity = undefined;
    testState.pendingVote = undefined;
    for (const cast of [testState.toggleVote, testState.voteForAddress, testState.submitCommunity]) cast.mockReset().mockResolvedValue({ status: 'voted' });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('says that a testnet vote needs a test pass and a mainnet vote needs gold, with a link to gold', async () => {
    await render();
    expect(status()).toBe('ready');
    expect(container.textContent).toContain('directory_votes_testnet');
    expect(container.querySelector('a[href="/gold"]')).not.toBeNull();

    testState.tally = ready(1);
    await render();
    expect(container.textContent).toContain('directory_vote_holders');
    expect(container.textContent).not.toContain('directory_votes_testnet');
  });

  it('reads as loading until the account and the tally are there, then as unavailable without a peer-to-peer node', async () => {
    testState.account = undefined;
    testState.tally = { state: 'unavailable', reason: 'no-voter' };
    await render();
    expect(status()).toBe('loading');

    testState.account = { pkc: { clients: {} } };
    await render();
    expect(status()).toBe('unavailable');
    expect(message()).toBe('directory_voting_unavailable');
    expect(row(listed.address).disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(true);

    testState.account = withNode;
    testState.tally = { state: 'joining', criteria: { bucketChainId: 84532 } };
    await render();
    expect(status()).toBe('loading');
    expect(message()).toBe('directory_votes_loading');
  });

  it('says when a directory has no vote, and when its votes cannot be loaded', async () => {
    testState.tally = { state: 'unavailable', reason: 'no-contest' };
    await render();
    expect(message()).toBe('directory_voting_no_contest memes');
    expect(row(listed.address).disabled).toBe(true);

    testState.tally = { state: 'failed', criteria: { bucketChainId: 84532 }, error: new Error('no peers') };
    await render();
    expect(status()).toBe('failed');
    expect(message()).toBe('directory_vote_failed no peers');
  });

  it('takes no vote until the standing vote can be shown, so a click meant to withdraw it cannot cast it again', async () => {
    // The standing vote is matched against the joined contest. Until that exists its row reads as not voted.
    for (const tally of [
      { state: 'joining', criteria: { bucketChainId: 84532 } },
      { state: 'failed', criteria: { bucketChainId: 84532 }, error: new Error('no peers') },
    ]) {
      testState.tally = tally;
      await render();
      expect(row(listed.address).disabled).toBe(true);
      expect(container.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(true);
    }

    testState.tally = ready();
    await render();
    expect(row(listed.address).disabled).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(false);
  });

  it('votes by public key, resolves a listed community without one, and marks the row while it is sent', async () => {
    await render();
    await click(listed.address);
    expect(testState.toggleVote).toHaveBeenCalledWith({ name: 'memes-posting.bso', publicKey: '12D3KooWMemes' });
    await click(keyless.address);
    expect(testState.voteForAddress).toHaveBeenCalledWith('keyless.bso', { source: 'row', key: 'keyless.bso' });

    testState.pendingVote = { source: 'row', key: '12D3KooWMemes' };
    await render();
    expect(row(listed.address).getAttribute('aria-busy')).toBe('true');
    expect(row(keyless.address).getAttribute('aria-busy')).toBe('false');
    expect(row(keyless.address).disabled).toBe(true);
  });

  it('shows the standing vote and withdraws it, also for a row matched by name', async () => {
    testState.votedCommunity = { name: 'keyless.bso', publicKey: '12D3KooWKeyless' };
    await render();
    expect(row(keyless.address).getAttribute('aria-pressed')).toBe('true');
    expect(row(listed.address).getAttribute('aria-pressed')).toBe('false');
    expect(message()).toBe('directory_voted');

    testState.toggleVote.mockResolvedValue({ status: 'withdrawn' });
    await click(keyless.address);
    // The row is listed by address, so that is the key it is marked busy by while the withdrawal is sent.
    expect(testState.toggleVote).toHaveBeenCalledWith(testState.votedCommunity, 'keyless.bso');

    testState.pendingVote = { source: 'row', key: 'keyless.bso' };
    await render();
    expect(row(keyless.address).getAttribute('aria-busy')).toBe('true');
  });

  it('tells an account without gold which address needs it, and where to get it', async () => {
    testState.toggleVote.mockResolvedValue({ status: 'ineligible', address: '0xvoter', testnet: true });
    await render();
    await click(listed.address);
    expect(message()).toContain('directory_vote_needs_test_pass 0xvoter');
    expect(container.querySelector('[role="status"] a[target="_blank"]')).not.toBeNull();

    testState.toggleVote.mockResolvedValue({ status: 'ineligible', address: '0xvoter', testnet: false });
    await click(listed.address);
    expect(message()).toContain('directory_vote_needs_gold 0xvoter');
    expect(container.querySelector('[role="status"] a[href="/gold"]')).not.toBeNull();
  });

  it('keeps the result of a vote to the account that cast it, also when it arrives after a switch', async () => {
    const guest = { ...withNode, id: 'guest' };
    const holder = { ...withNode, id: 'holder' };
    const switchTo = async (account: unknown, votedCommunity?: unknown) => {
      testState.account = account;
      testState.votedCommunity = votedCommunity;
      await render();
    };
    const ineligible = { status: 'ineligible', address: '0xGUEST', testnet: false };
    testState.toggleVote.mockResolvedValue(ineligible);
    await switchTo(guest);
    await click(listed.address);
    expect(message()).toContain('directory_vote_needs_gold 0xGUEST');

    await switchTo(holder, listed);
    expect(message()).toBe('directory_voted');

    let finish: (outcome: unknown) => void = () => {};
    testState.toggleVote.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await switchTo(guest);
    await click(listed.address);
    await switchTo(holder, listed);
    await act(async () => finish(ineligible));
    expect(message()).toBe('directory_voted');
  });

  it('keeps the results of two accounts that vote at the same time apart', async () => {
    const guest = { ...withNode, id: 'guest' };
    const holder = { ...withNode, id: 'holder' };
    const switchTo = async (account: unknown) => {
      testState.account = account;
      await render();
    };
    let finishGuest: (outcome: unknown) => void = () => {};
    testState.toggleVote.mockReturnValueOnce(new Promise((resolve) => (finishGuest = resolve)));
    testState.toggleVote.mockResolvedValueOnce({ status: 'failed', error: new Error('no peers') });

    await switchTo(guest);
    await click(listed.address);
    await switchTo(holder);
    await click(listed.address);
    expect(message()).toBe('directory_vote_failed no peers');

    await act(async () => finishGuest({ status: 'ineligible', address: '0xGUEST', testnet: false }));
    expect(message()).toBe('directory_vote_failed no peers');
    await switchTo(guest);
    expect(message()).toContain('directory_vote_needs_gold 0xGUEST');
  });

  it('votes for a typed address, clears the field once sent, and keeps it when the vote was not sent', async () => {
    await render();
    expect((await typeAndSubmit('new.bso')).value).toBe('');
    expect(testState.submitCommunity).toHaveBeenCalledWith('new.bso');

    testState.submitCommunity.mockResolvedValue({ status: 'community-not-found' });
    expect((await typeAndSubmit(' gone.bso ')).value).toBe(' gone.bso ');
    expect(message()).toBe('directory_vote_community_not_found gone.bso');

    testState.submitCommunity.mockResolvedValue({ status: 'failed', error: new Error('no peers') });
    await typeAndSubmit('new.bso');
    expect(message()).toBe('directory_vote_failed no peers');
  });

  it('keeps an address typed while the vote for another one is being sent', async () => {
    let finish: (outcome: unknown) => void = () => {};
    testState.submitCommunity.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render();
    await typeAndSubmit('first.bso');
    const input = await type('second.bso');
    await act(async () => finish({ status: 'voted' }));

    expect(input.value).toBe('second.bso');
  });

  it('shows the standing vote on a row listed by its key alone', async () => {
    const keyOnly = { address: '12D3KooWKeyOnly' };
    testState.votedCommunity = { publicKey: keyOnly.address };
    let isVoted: boolean | undefined;
    await act(async () =>
      root.render(
        <DirectoryVoting directoryCode='memes'>
          {(voting) => {
            isVoted = voting.isVoted(keyOnly as DirectoryListCommunity);
            return null;
          }}
        </DirectoryVoting>,
      ),
    );
    await act(async () => void (await vi.dynamicImportSettled()));

    expect(isVoted).toBe(true);
  });
});
