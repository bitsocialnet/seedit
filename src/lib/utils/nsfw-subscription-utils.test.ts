// @vitest-environment jsdom

import '../test-utils/jsdom-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleNSFWSubscriptionPrompt } from './nsfw-subscription-utils';
import type { StarterAccount } from './starter-account';

const persist = vi.hoisted(() => vi.fn());
vi.mock('./starter-account-persistence', () => ({ persistStarterAccountUpdate: persist }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ setAccount: vi.fn() }));

const account = { id: 'alice', subscriptions: ['safe.bso', 'adult.bso', 'outside.bso'] };
const defaultCommunities = [
  { address: 'adult.bso', nsfw: true },
  { address: 'other.bso', nsfw: true },
  { address: 'safe.bso', nsfw: false },
];
const options = { account, defaultCommunities, hide: true, confirmMessage: 'Leave these communities?' };

describe('NSFW subscription prompts', () => {
  beforeEach(() => {
    localStorage.clear();
    persist.mockReset();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('only offers currently subscribed NSFW defaults, even after the one-time join prompt', async () => {
    localStorage.setItem('seedit-nsfw-subscription-prompt-shown', 'true');
    await handleNSFWSubscriptionPrompt(options);
    expect(window.confirm).toHaveBeenCalledWith('Leave these communities?\n\ns/adult.bso');
    expect(persist).not.toHaveBeenCalled();
  });

  it('leaves only the confirmed addresses on the latest account, including directory and default tracking', async () => {
    vi.mocked(window.confirm).mockReturnValue(true);
    await handleNSFWSubscriptionPrompt(options);
    expect(persist).toHaveBeenCalledExactlyOnceWith('alice', expect.any(Function));
    const compute = persist.mock.calls[0][1] as (a: StarterAccount) => StarterAccount;
    const latest = {
      ...account,
      subscriptions: [...account.subscriptions, 'other.bso', 'new.bso'],
      seeditDirectoryPreferences: {
        schemaVersion: 1,
        slots: { adult: { subscriptionAddress: 'adult.bso', autoSwitch: true, acknowledgedWinner: { address: 'adult.bso', revision: 1 } } },
        automaticChangeNotices: {},
      },
      seeditStarterSubscriptions: { schemaVersion: 1, acknowledgedRevision: 1, knownAddresses: ['adult.bso'], managedAddresses: ['adult.bso'] },
    } as StarterAccount;
    const result = compute(latest);
    expect(result.subscriptions).toEqual(['safe.bso', 'outside.bso', 'other.bso', 'new.bso']);
    expect(result.seeditDirectoryPreferences?.slots.adult).toBeUndefined();
    expect(result.seeditStarterSubscriptions?.managedAddresses).toEqual([]);
    expect(latest.subscriptions).toContain('adult.bso');
  });

  it('skips empty intersections and offers only unjoined defaults when showing them', async () => {
    await handleNSFWSubscriptionPrompt({ ...options, account: { id: 'bob', subscriptions: ['safe.bso'] } });
    expect(window.confirm).not.toHaveBeenCalled();
    await handleNSFWSubscriptionPrompt({ ...options, hide: false, confirmMessage: 'Join?' });
    expect(window.confirm).toHaveBeenCalledWith('Join?\n\ns/other.bso');
    await handleNSFWSubscriptionPrompt({ ...options, hide: false, confirmMessage: 'Join?' });
    expect(window.confirm).toHaveBeenCalledOnce();
  });
});
