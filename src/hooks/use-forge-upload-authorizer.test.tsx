// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createForgeUploadAuthorizer } from '../lib/media-hosting';
import useForgeUploadAuthorizer from './use-forge-upload-authorizer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SERVER = 'https://spamblocker.bitsocial.net/api/v1';
const POLICY = encodeURIComponent(JSON.stringify({ version: 1, rules: [{ challengeIndex: 0, type: 'verified-author-name-suffix', suffix: '.bso' }] }));

const testState = vi.hoisted(() => ({
  account: undefined as unknown,
  community: undefined as unknown,
  useCommunity: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useCommunity: (options: unknown) => {
    testState.useCommunity(options);
    return testState.community;
  },
}));
vi.mock('../lib/media-hosting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/media-hosting')>()),
  createForgeUploadAuthorizer: vi.fn(() => async () => undefined),
}));

let latest: ReturnType<typeof useForgeUploadAuthorizer>;
const Harness = ({ communityAddress }: { communityAddress?: string }) => {
  latest = useForgeUploadAuthorizer(communityAddress);
  return null;
};

describe('useForgeUploadAuthorizer', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = (communityAddress?: string) => act(() => root.render(createElement(Harness, { communityAddress })));

  beforeEach(() => {
    testState.account = { author: { address: '12D3KooWAuthor', name: 'alice.bso' }, signer: { address: '12D3KooWAuthor', privateKey: 'cHJpdmF0ZQ==' } };
    testState.community = { challenges: [{ type: 'url/iframe', challenge: `${SERVER}/precheck?blockTor=true&precheckExemptions=${POLICY}` }] };
    vi.mocked(createForgeUploadAuthorizer).mockClear();
    testState.useCommunity.mockClear();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("builds the authorizer for the chosen community's spam blocker with the account's signer", () => {
    render('music.bso');

    expect(latest).toBeTypeOf('function');
    expect(createForgeUploadAuthorizer).toHaveBeenCalledWith({
      serverUrl: SERVER,
      communityAddress: 'music.bso',
      authorAddress: '12D3KooWAuthor',
      authorName: 'alice.bso',
      privateKey: 'cHJpdmF0ZQ==',
    });
    // Reads the record the submit page loads, without starting another load.
    expect(testState.useCommunity).toHaveBeenCalledWith({ community: { name: 'music.bso' }, onlyIfCached: true });
  });

  it('takes a verified name an older release stored as the author address', () => {
    testState.account = { author: { address: 'alice.bso' }, signer: { address: '12D3KooWAuthor', privateKey: 'cHJpdmF0ZQ==' } };

    render('music.bso');

    expect(createForgeUploadAuthorizer).toHaveBeenCalledWith(expect.objectContaining({ authorAddress: '12D3KooWAuthor', authorName: 'alice.bso' }));
  });

  it('has no authorizer before a community is chosen', () => {
    render(undefined);

    expect(latest).toBeUndefined();
    expect(testState.useCommunity).toHaveBeenCalledWith(undefined);
  });

  it('has no authorizer for a community whose spam blocker declares no exemptions', () => {
    testState.community = { challenges: [{ type: 'url/iframe', challenge: `${SERVER}/precheck?blockTor=true` }] };

    render('music.bso');

    expect(latest).toBeUndefined();
  });

  it('has no authorizer without a signer', () => {
    testState.account = { author: { address: '12D3KooWAuthor' } };

    render('music.bso');

    expect(latest).toBeUndefined();
  });
});
