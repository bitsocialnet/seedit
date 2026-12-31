// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliveryLabel, dmLimit, dmSize, type DmOwner } from '../lib/dm-inbox';
import { dmErasurePrefix, dmGenerationKey, dmMarker } from '../lib/dm-storage-keys';
import { beginDirectMessage, isDmPeerHidden } from '../lib/dm-navigation';
import { retiredKey } from '../lib/utils/community-preferences';
import type { DmClient, DmDecision, DmSdk, DmSnapshot } from '../lib/dm-types';
import { configureDm, decideDm, enterDmInbox, openDm, resumeDm, sendDm, setDmDraft, syncDms, watchDmRuntime } from './dm-runtime';
import useDmStore from './use-dm-store';

const fake = vi.hoisted(() => ({
  owner: undefined as DmOwner | undefined,
  blocked: new Set<string>(),
  onChange: () => {},
  onBlocks: () => {},
  load: vi.fn(),
  hasVault: vi.fn(),
  selected: vi.fn(),
  accountExists: vi.fn(),
  checkProfile: vi.fn(),
  lookup: vi.fn(),
  publish: vi.fn(),
}));
vi.mock('../constants/native-dms', () => ({ NATIVE_DMS_ENABLED: true, DM_MAILBOX_ORIGINS: ['https://mail.example'] }));
vi.mock('../lib/dm-sdk', () => ({ loadDmSdk: fake.load, hasDmVault: fake.hasVault }));
vi.mock('../lib/utils/starter-account-persistence', () => ({ accountAvailableForRecovery: fake.accountExists }));
vi.mock('../lib/dm-identity', () => ({
  readDmIdentity: () => fake.owner,
  isSelectedDmAccount: fake.selected,
  isDmBlocked: (peer: string) => fake.blocked.has(peer),
  watchDmIdentity: (listener: () => void, blocks: () => void) => {
    fake.onBlocks = blocks;
    fake.onChange = listener;
    return () => {
      fake.onChange = () => {};
    };
  },
  createDmIdentity: () => ({
    checkProfile: fake.checkProfile,
    currentAuthor: () => fake.owner?.author ?? '',
    sign: vi.fn(),
    lookup: fake.lookup,
    publish: fake.publish,
  }),
}));

const alice = { id: 'alice', author: '12D3KooW' + 'A'.repeat(44) };
const bob = { id: 'bob', author: '12D3KooW' + 'B'.repeat(44) };
const peer = bob.author;
const origin = 'https://mail.example';
const device = (author = alice.author): DmSnapshot => ({
  route: { version: 1, author, sequence: 1, notBefore: 1, device: 'public', enabled: true, origin, signature: 'grant', expires: Math.floor(Date.now() / 1000) + 3600 },
  history: [],
  outbox: [],
  contacts: [],
  pendingAcks: 0,
});
const get = useDmStore.getState;
const switchTo = (owner?: DmOwner) => {
  fake.owner = owner;
  fake.onChange();
};

const client = () =>
  ({
    enroll: vi.fn(async () => data.route),
    revoke: vi.fn(async () => data.route),
    replace: vi.fn(async () => data.route),
    status: vi.fn(async () => data),
    queue: vi.fn<DmClient['queue']>(async () => 'new-message'),
    flush: vi.fn(async () => data.outbox),
    pull: vi.fn(async () => ({ ...data, rejected: [] as string[] })),
    decide: vi.fn(async (_author: string, _decision: DmDecision) => data),
  }) satisfies DmClient;
let data: DmSnapshot;
let box: ReturnType<typeof client>;
let sdk: { mailboxClient: ReturnType<typeof vi.fn<DmSdk['mailboxClient']>>; discover: ReturnType<typeof vi.fn<DmSdk['discover']>> };
let stop: (() => void) | undefined;
let leave: (() => void) | undefined;
const mounted = async () => {
  localStorage.setItem(dmGenerationKey(alice), 'setup/installed');
  localStorage.setItem(dmMarker(alice), data.route.signature);
  stop = watchDmRuntime();
  leave = enterDmInbox('messages', 'first');
  await vi.waitFor(() => {
    expect(get().phase).toBe('active');
    expect(get().syncing).toBe(false);
  });
};

beforeEach(() => {
  data = device();
  box = client();
  sdk = { mailboxClient: vi.fn(() => box), discover: vi.fn(async () => data.route) };
  fake.load.mockResolvedValue(sdk);
  fake.hasVault.mockResolvedValue(true);
  fake.selected.mockResolvedValue(true);
  fake.owner = alice;
  fake.blocked.clear();
  fake.checkProfile.mockResolvedValue(undefined);
  fake.lookup.mockResolvedValue({});
  fake.publish.mockResolvedValue(undefined);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});

afterEach(() => {
  leave?.();
  switchTo();
  stop?.();
  leave = stop = undefined;
  localStorage.clear();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('private inbox lifecycle', () => {
  it('lets a first-time visitor inspect the setup without fetching WASM or opening a new vault', async () => {
    fake.hasVault.mockResolvedValue(false);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'first-visit');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    expect(fake.load).not.toHaveBeenCalled();
    expect(box.status).not.toHaveBeenCalled();
    await configureDm(origin, 'code');
    expect(fake.checkProfile).toHaveBeenCalledBefore(fake.load);
    expect(box.enroll).toHaveBeenCalledExactlyOnceWith(origin, 'code', 8);
    expect(get().phase).toBe('active');
  });

  it('recovers a locally installed device whose first publication was interrupted before any marker was written', async () => {
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'resume');
    await vi.waitFor(() => expect(get().phase).toBe('publish'));
    await configureDm(origin, '');
    expect(box.enroll).not.toHaveBeenCalled();
    expect(get().phase).toBe('active');
  });

  it('does not request an invitation or load the SDK when browser storage is unavailable', async () => {
    fake.hasVault.mockRejectedValue(new DOMException('Access denied', 'SecurityError'));
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'first-visit');
    await vi.waitFor(() => expect(get().phase).toBe('unsupported'));
    await configureDm(origin, 'code');
    expect(fake.load).not.toHaveBeenCalled();
    expect(fake.checkProfile).not.toHaveBeenCalled();
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it('hides the open thread and discards its draft when the device store stops responding', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    box.status.mockRejectedValue(new DOMException('Access denied', 'SecurityError'));
    await syncDms();
    expect(get().phase).toBe('unsupported');
    expect(get().data).toBeUndefined();
    expect(get().drafts).toEqual({});
    await sendDm();
    expect(box.queue).not.toHaveBeenCalled();
  });

  it('refuses to start enrollment when it cannot reserve a logout marker', async () => {
    fake.hasVault.mockResolvedValue(false);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'first-visit');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('storage full', 'QuotaExceededError');
    });
    await configureDm(origin, 'code');
    expect(get()).toMatchObject({ error: 'dm_save_failed', working: false });
    expect(fake.checkProfile).not.toHaveBeenCalled();
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it('checks for missing request keys after a failed upload even with unchanged contacts', async () => {
    await mounted();
    box.pull.mockClear();
    box.pull.mockRejectedValueOnce(new Error('unreachable'));
    await syncDms();
    expect(get().syncFailed).toBe(true);
    await syncDms();
    expect(box.pull.mock.calls).toEqual([[{ replenishTo: 8 }], [{ replenishTo: 8 }]]);
    expect(get().syncFailed).toBe(false);
  });

  it('does not open a device on a normal visit and passes a profile target only in memory', async () => {
    box.status.mockRejectedValueOnce(new Error('no-device'));
    stop = watchDmRuntime();
    expect(fake.load).not.toHaveBeenCalled();
    const navigate = vi.fn();
    beginDirectMessage(peer, navigate);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/inbox/messages');
    leave = enterDmInbox('messages', 'm1');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    expect(get().peer).toBe(peer);
    expect(fake.lookup).not.toHaveBeenCalled();
    expect(fake.publish).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(box.pull).not.toHaveBeenCalled();
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it('does not enroll an unusable device or send the invitation without a writable profile', async () => {
    box.status.mockRejectedValue(new Error('no-device'));
    fake.checkProfile.mockRejectedValueOnce(new Error('profile-required'));
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'setup');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    await configureDm(origin, 'code');
    expect(box.enroll).not.toHaveBeenCalled();
    expect(get()).toMatchObject({ phase: 'setup', error: 'dm_profile_required' });
    expect(JSON.stringify(get())).not.toContain('code');
  });

  it('suspends instead of recording a successful publication for an account left in an older tab', async () => {
    fake.publish.mockImplementationOnce(async () => {
      fake.selected.mockResolvedValue(false);
    });
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'resume');
    await vi.waitFor(() => expect(get().phase).toBe('publish'));
    await configureDm(origin, '');
    expect(fake.publish).toHaveBeenCalledOnce();
    expect(localStorage.getItem(dmMarker(alice))).toBeNull();
    expect(get().phase).toBe('no-account');
    expect(get().data).toBeUndefined();
    expect(box.pull).not.toHaveBeenCalled();
  });

  it('does not repeat enrollment after an interrupted profile publication', async () => {
    box.status.mockRejectedValueOnce(new Error('no-device'));
    fake.publish.mockRejectedValueOnce(new Error('profile-required'));
    stop = watchDmRuntime();
    leave = enterDmInbox('requests', 'm2');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    await configureDm('https://unlisted.example', 'invite');
    expect(box.enroll).not.toHaveBeenCalled();
    await configureDm(origin, 'invite');
    expect(get()).toMatchObject({ phase: 'publish', error: 'dm_profile_required' });
    expect(localStorage.getItem(dmMarker(alice))).toBeNull();
    expect(box.pull).not.toHaveBeenCalled();
    await configureDm(origin, '');
    expect(get().phase).toBe('active');
    expect(fake.publish).toHaveBeenCalledTimes(2);
    expect(box.enroll).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(dmMarker(alice))).toBe('grant');
  });

  it.each([
    ['missing-route', 'dm_missing'],
    ['missing-profile', 'dm_missing'],
    ['profile-unavailable', 'dm_unavailable'],
    ['wrong-profile', 'dm_invalid'],
    ['untrusted-host', 'dm_invalid'],
    ['owner-signature', 'dm_invalid'],
    ['revoked', 'dm_missing'],
  ])('does not allow sending after %s', async (code, message) => {
    await mounted();
    const stored = { ...localStorage };
    sdk.discover.mockRejectedValueOnce(new Error(code));
    await openDm(peer);
    expect(get().discovery).toBe(message);
    setDmDraft(peer, 'unsent');
    await sendDm();
    expect(box.queue).not.toHaveBeenCalled();
    expect({ ...localStorage }).toEqual(stored);
  });

  it('keeps unsent text in memory and preserves the draft when the local write fails', async () => {
    await mounted();
    await openDm(peer);
    const text = 'private text';
    setDmDraft(peer, text);
    await openDm();
    await openDm(peer);
    box.queue.mockRejectedValueOnce(new DOMException('storage full', 'QuotaExceededError'));
    await sendDm();
    expect(get().drafts[peer]).toBe(text);
    expect(get().error).toBe('dm_save_failed');
    expect(JSON.stringify(localStorage)).not.toContain(text);
    await sendDm();
    expect(get().drafts[peer]).toBe('');
    expect(box.queue).toHaveBeenCalledTimes(2);
  });

  it('invalidates an in-flight local send across an A to B to A switch and clears the old UI at logout', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'for Bob');
    const old = sdk.mailboxClient.mock.calls[0][0];
    let release!: (id: string) => void;
    box.queue.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const writing = sendDm();
    const duplicate = sendDm();
    expect(box.queue).toHaveBeenCalledTimes(1);
    switchTo(bob);
    expect(get()).toMatchObject({ owner: bob, drafts: {}, threads: [] });
    expect(get().peer).toBeUndefined();
    expect(get().data).toBeUndefined();
    switchTo(alice);
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    await resumeDm(alice);
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(old.currentAuthor()).toBe('');
    await openDm(peer);
    setDmDraft(peer, 'new session');
    release('committed-before-switch');
    await Promise.all([writing, duplicate]);
    expect(get().drafts[peer]).toBe('new session');
    switchTo();
    expect(get().phase).toBe('no-account');
    expect(get().drafts).toEqual({});
    expect(get().data).toBeUndefined();
    expect(isDmPeerHidden(peer)).toBe(true);
  });

  it.each(['previous-session', null])('waits for a deliberate reopening before loading a returned inbox (%s)', async (generation) => {
    data.contacts = [{ peer, phase: 'accepted', thread: 'one' }];
    data.history.push({ from: peer, to: alice.author, id: 'one', text: 'private' });
    if (generation) localStorage.setItem(dmGenerationKey(alice), generation);
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'return');
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pageshow'));
    await syncDms(true);
    await resumeDm(bob);
    expect(get().data).toBeUndefined();
    expect(get().threads).toEqual([]);
    expect(fake.load).not.toHaveBeenCalled();
    expect(box.pull).not.toHaveBeenCalled();
    expect(box.flush).not.toHaveBeenCalled();
    await resumeDm(alice);
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(get().threads[0].last.text).toBe('private');
    expect(box.enroll).not.toHaveBeenCalled();
    leave();
    stop?.();
    stop = watchDmRuntime();
    await vi.waitFor(() => expect(get().phase).toBe('active'));
  });

  it('rechecks the selected account before reopening a paused device', async () => {
    localStorage.setItem(dmGenerationKey(alice), 'logged-out');
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    leave = enterDmInbox('requests', 'returned');
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    fake.selected.mockResolvedValue(false);
    await resumeDm(alice);
    expect(get().phase).toBe('no-account');
    expect(localStorage.getItem(dmGenerationKey(alice))).toBe('logged-out');
    expect(fake.load).not.toHaveBeenCalled();
  });

  it('leaves a returned inbox paused if its new session cannot be saved', async () => {
    localStorage.setItem(dmGenerationKey(alice), 'signed-out');
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'return');
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    });
    await resumeDm(alice);
    expect(get()).toMatchObject({ phase: 'paused', error: 'dm_save_failed' });
    expect(localStorage.getItem(dmGenerationKey(alice))).toBe('signed-out');
    expect(fake.load).not.toHaveBeenCalled();
    await resumeDm(alice);
    expect(get().phase).toBe('active');
    expect(get().error).toBeUndefined();
  });

  it('does not reopen across a logout while the selected account read is pending', async () => {
    localStorage.setItem(dmGenerationKey(alice), 'signed-out');
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'return');
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    const pending = Promise.withResolvers<boolean>();
    fake.selected.mockReturnValueOnce(pending.promise);
    const opening = resumeDm(alice);
    localStorage.setItem(dmGenerationKey(alice), 'another-logout');
    pending.resolve(true);
    await opening;
    expect(get().phase).toBe('no-account');
    expect(localStorage.getItem(dmGenerationKey(alice))).toBe('another-logout');
    expect(fake.load).not.toHaveBeenCalled();
  });

  it('retains offline mail locally, then coalesces repeated reconnects behind one outstanding pull', async () => {
    data.contacts = [{ peer, phase: 'accepted', thread: 'one' }];
    await mounted();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    box.flush.mockClear();
    await openDm(peer);
    setDmDraft(peer, 'offline');
    await sendDm();
    expect(box.queue).toHaveBeenCalledWith(peer, 'offline');
    expect(box.flush).not.toHaveBeenCalled();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    let release!: () => void;
    box.pull.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { ...data, rejected: [] };
    });
    const first = syncDms();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('online'));
    release();
    await first;
    await vi.waitFor(() => expect(get().syncing).toBe(false));
    expect(box.flush.mock.calls).toEqual([[{ force: false }], [{ force: true }]]);
    expect(box.queue).toHaveBeenCalledTimes(1);
  });

  it('keeps unread markers local, scoped to the owner, and does not mark a hidden tab as read', async () => {
    data.contacts = [{ peer, phase: 'pending', thread: 'one' }];
    data.history = [{ id: 'one', from: peer, to: alice.author, text: 'request body' }];
    await mounted();
    expect(get().threads[0]).toMatchObject({ pending: true, unread: 1 });
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await openDm(peer);
    expect(get().threads[0].unread).toBe(1);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(get().threads[0].unread).toBe(0));
    expect(localStorage.getItem(dmMarker(alice) + '/one')).toBe('1');
    expect(localStorage.getItem(dmMarker(bob) + '/one')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain(peer);
    expect(JSON.stringify(localStorage)).not.toContain('request body');
  });

  it('honors both Seedit blocks and an unconfirmed DM block and retries the original decision before flushing', async () => {
    data.contacts = [{ peer, phase: 'pending', thread: 'one' }];
    data.history = [{ id: 'one', from: peer, to: alice.author, text: 'request' }];
    await mounted();
    await openDm(peer);
    box.decide.mockImplementationOnce(async () => {
      data.contacts[0].decision = 'block';
      throw new Error('unreachable');
    });
    await decideDm(peer, 'block');
    expect(isDmPeerHidden(peer)).toBe(true);
    expect(get().threads).toEqual([]);
    expect(get().peer).toBeUndefined();
    box.decide.mockImplementationOnce(async () => {
      data.contacts = [{ peer, phase: 'blocked', thread: 'one' }];
      return data;
    });
    await syncDms();
    expect(box.decide.mock.calls).toEqual([
      [peer, 'block'],
      [peer, 'block'],
    ]);
    expect(isDmPeerHidden(peer)).toBe(true);
    data.contacts = [];
    await decideDm(peer, 'unblock');
    expect(isDmPeerHidden(peer)).toBe(false);
    fake.blocked.add(peer);
    expect(isDmPeerHidden(peer)).toBe(true);
    expect(isDmPeerHidden(alice.author)).toBe(true);
  });

  it('fails closed on a missing device after site data was removed', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'discard');
    box.status.mockRejectedValue(new Error('no-device'));
    await syncDms();
    expect(get()).toMatchObject({ phase: 'setup', drafts: {}, threads: [] });
    expect(get().data).toBeUndefined();
    expect(get().peer).toBeUndefined();
    expect(localStorage.getItem(dmMarker(alice))).toBeNull();
  });

  it('discards stale discovery results after closing and reopening the same recipient', async () => {
    await mounted();
    let finish!: (value: DmSnapshot['route']) => void;
    sdk.discover.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const stale = openDm(peer);
    await vi.waitFor(() => expect(sdk.discover).toHaveBeenCalledOnce());
    await openDm();
    sdk.discover.mockRejectedValueOnce(new Error('device-changed'));
    await openDm(peer);
    expect(get().discovery).toBe('dm_invalid');
    finish(data.route);
    await stale;
    setDmDraft(peer, 'should stay private');
    await sendDm();
    expect(get().discovery).toBe('dm_invalid');
    expect(box.queue).not.toHaveBeenCalled();
  });

  it('prevents a late request as navigation starts and can retry if the navigation is cancelled', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'keep if cancelled');
    const client = sdk.mailboxClient.mock.calls[0][0];
    let beforeDispatch!: () => void;
    let author: string | undefined;
    box.pull.mockClear().mockImplementationOnce(async () => {
      await new Promise<void>((resume) => {
        beforeDispatch = resume;
      });
      author = client.currentAuthor();
      if (!author) throw new Error('account-changed');
      return { ...data, rejected: [] };
    });
    const pending = syncDms();
    await vi.waitFor(() => expect(beforeDispatch).toBeTypeOf('function'));
    await syncDms(true);
    const departure = new Event('beforeunload', { cancelable: true });
    expect(window.dispatchEvent(departure)).toBe(true);
    beforeDispatch();
    await pending;
    expect(author).toBe('');
    expect(box.pull).toHaveBeenCalledOnce();
    expect(get().syncing).toBe(false);
    expect(get().syncFailed).toBe(false);
    expect(get().drafts[peer]).toBe('keep if cancelled');
    expect(client.currentAuthor()).toBe(alice.author);
    await syncDms(true);
    expect(box.pull).toHaveBeenCalledTimes(2);
    expect(box.flush).toHaveBeenLastCalledWith({ force: true });
  });

  it('keeps the local commit authorized when a cancelled navigation interrupts the network check', async () => {
    let activeAfterCommit = '';
    sdk.mailboxClient.mockImplementation(({ currentAuthor }) => ({
      ...box,
      queue: async (to, text) => {
        const id = await box.queue(to, text);
        window.dispatchEvent(new Event('beforeunload'));
        // M1 rechecks the owner after committing the local transaction.
        activeAfterCommit = currentAuthor();
        if (!activeAfterCommit) throw new Error('account-changed');
        return id;
      },
    }));
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'committed');
    let release!: () => void;
    box.status.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(data);
        }),
    );
    const checking = syncDms();
    await sendDm();
    const interruptedAuthor = sdk.mailboxClient.mock.calls[0][0].currentAuthor();
    release();
    await checking;
    expect(interruptedAuthor).toBe('');
    expect(activeAfterCommit).toBe(alice.author);
    expect(get().drafts[peer]).toBe('');
    expect(get().error).toBeUndefined();
    expect(box.queue).toHaveBeenCalledWith(peer, 'committed');
    await sendDm();
    expect(box.queue).toHaveBeenCalledOnce();
  });

  it('ends authorization before late mailbox work can leave a discarded document', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    const client = sdk.mailboxClient.mock.calls[0][0];
    const marker = localStorage.getItem(dmMarker(alice));
    box.flush.mockClear();
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    expect(client.currentAuthor()).toBe('');
    expect(get().drafts).toEqual({});
    expect(get().data).toBeUndefined();
    expect(localStorage.getItem(dmMarker(alice))).toBe(marker);
    window.dispatchEvent(new Event('online'));
    fake.onChange();
    await syncDms(true);
    expect(box.flush).not.toHaveBeenCalled();
    expect(sdk.mailboxClient).toHaveBeenCalledTimes(1);
  });

  it('keeps a back-forward cache draft only while the same session is still valid', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'pending draft');
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(get().drafts[peer]).toBe('pending draft');
    await vi.waitFor(() => expect(get().syncing).toBe(false));
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    localStorage.setItem(dmGenerationKey(alice), 'signed-out-in-other-tab');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(get().phase).toBe('no-account');
    expect(get().drafts).toEqual({});
    expect(get().data).toBeUndefined();
  });

  it('suspends a stale tab immediately and after a missed storage event without resurrecting its session', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    const old = sdk.mailboxClient.mock.calls[0][0];
    const key = 'seedit.dm.session/' + alice.id;
    localStorage.setItem(key, 'changed');
    // A frozen tab may miss the event until it resumes. The guard inside M1 must already reject writes.
    expect(old.currentAuthor()).toBe('');
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'changed' }));
    expect(get().data).toBeUndefined();
    expect(get().drafts).toEqual({});
    expect(isDmPeerHidden(peer)).toBe(true);
    fake.onChange();
    window.dispatchEvent(new Event('pageshow'));
    await syncDms();
    expect(sdk.mailboxClient).toHaveBeenCalledTimes(1);
  });

  it.each(['storage-full', 'retired'] as const)('rejects a resumed client before storage events arrive (%s)', async (reason) => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    const old = sdk.mailboxClient.mock.calls[0][0];
    if (reason === 'storage-full') localStorage.removeItem(dmMarker(alice));
    else localStorage.setItem(retiredKey(alice.id), 'pending');
    expect(old.currentAuthor()).toBe('');
    expect(get().data).toBeUndefined();
    expect(get().drafts).toEqual({});
    expect(isDmPeerHidden(peer)).toBe(true);
    await sendDm();
    expect(box.queue).not.toHaveBeenCalled();
  });

  it.each([false, true])('observes first activation in another tab and invalidates it on logout (previous switch: %s)', async (switched) => {
    stop = watchDmRuntime();
    const key = dmGenerationKey(alice);
    if (switched) {
      switchTo(bob);
      switchTo(alice);
      expect(localStorage.getItem(key)).toBeTruthy();
    }
    fake.hasVault.mockResolvedValue(false);
    leave = enterDmInbox('messages', 'setup');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    const first = 'setup/' + crypto.randomUUID();
    localStorage.setItem(key, first);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: first }));
    expect(get().phase).toBe('setup');
    expect(fake.load).not.toHaveBeenCalled();
    localStorage.setItem(dmMarker(alice), data.route.signature);
    window.dispatchEvent(new StorageEvent('storage', { key: dmMarker(alice), newValue: data.route.signature }));
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(box.enroll).not.toHaveBeenCalled();
    switchTo();
    expect(localStorage.getItem(key)).not.toBe(first);
  });

  it('does not adopt a sibling setup while a previously published inbox is paused', async () => {
    const key = dmGenerationKey(alice);
    localStorage.setItem(key, crypto.randomUUID());
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'paused');
    await vi.waitFor(() => expect(get().phase).toBe('paused'));
    const next = 'setup/' + crypto.randomUUID();
    localStorage.setItem(key, next);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: next }));
    window.dispatchEvent(new StorageEvent('storage', { key: dmMarker(alice), newValue: 'another-device' }));
    expect(get().phase).toBe('no-account');
    expect(get().data).toBeUndefined();
    expect(fake.load).not.toHaveBeenCalled();
  });

  it('keeps the selected author when another tab finishes first setup', async () => {
    fake.hasVault.mockResolvedValue(false);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'profile');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    await openDm(peer);
    expect(get().peer).toBe(peer);
    const key = dmGenerationKey(alice);
    const first = 'setup/' + crypto.randomUUID();
    localStorage.setItem(key, first);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: first }));
    localStorage.setItem(dmMarker(alice), data.route.signature);
    window.dispatchEvent(new StorageEvent('storage', { key: dmMarker(alice), newValue: data.route.signature }));
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(get().peer).toBe(peer);
    expect(fake.lookup).toHaveBeenCalledWith(peer);
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it('preserves a draft on a delayed notification for the already loaded route, but clears it on a device change', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'still typing');
    const key = dmMarker(alice);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: data.route.signature }));
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(get().peer).toBe(peer);
    expect(get().drafts[peer]).toBe('still typing');
    data.route = { ...data.route, signature: 'different-device', sequence: 3 };
    localStorage.setItem(key, data.route.signature);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: data.route.signature }));
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(get().peer).toBeUndefined();
    expect(get().drafts).toEqual({});
    expect(box.queue).not.toHaveBeenCalled();
  });

  it.each([true, false])('uses the latest publication when a refresh beats its storage event (delayed earlier event: %s)', async (delayed) => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'older device');
    const key = dmMarker(alice);
    const previous = data.route.signature;
    data.route = { ...data.route, signature: 'latest', sequence: 3 };
    localStorage.setItem(key, data.route.signature);
    if (delayed) window.dispatchEvent(new StorageEvent('storage', { key, newValue: previous }));
    await syncDms();
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: data.route.signature }));
    await vi.waitFor(() => expect(get().data?.route.signature).toBe('latest'));
    expect(get().phase).toBe('active');
    expect(get().peer).toBeUndefined();
    expect(get().drafts).toEqual({});
    expect(box.queue).not.toHaveBeenCalled();
  });

  it('still invalidates the signed-in account on switch after its local DM session was suspended', async () => {
    await mounted();
    const key = dmGenerationKey(alice);
    localStorage.setItem(key, 'suspended');
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'suspended' }));
    expect(get().data).toBeUndefined();
    switchTo(bob);
    expect(localStorage.getItem(key)).not.toBe('suspended');
  });

  it('does not silently adopt a missed logout when the same account reconnects before its storage event', async () => {
    await mounted();
    localStorage.setItem(dmGenerationKey(alice), 'logged-out-in-sibling');
    fake.onChange();
    await syncDms();
    expect(get().phase).toBe('no-account');
    expect(get().data).toBeUndefined();
    expect(sdk.mailboxClient).toHaveBeenCalledOnce();
  });

  it.each(['both', 'retirement', 'cleanup', 'missed event'] as const)('rechecks the surviving account after another tab fails to delete it (%s)', async (mode) => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    const old = sdk.mailboxClient.mock.calls[0][0];
    const retired = retiredKey(alice.id);
    const cleanup = dmErasurePrefix + alice.author;
    if (mode !== 'cleanup') localStorage.setItem(retired, 'attempt');
    if (mode !== 'retirement') localStorage.setItem(cleanup, alice.id);
    if (mode === 'missed event') expect(old.currentAuthor()).toBe('');
    else window.dispatchEvent(new StorageEvent('storage', { key: mode === 'cleanup' ? cleanup : retired, newValue: 'attempt' }));
    expect(get().data).toBeUndefined();
    expect(get().drafts).toEqual({});
    fake.selected.mockClear();
    if (mode !== 'retirement') {
      localStorage.removeItem(cleanup);
      if (mode !== 'missed event') window.dispatchEvent(new StorageEvent('storage', { key: cleanup }));
    }
    if (mode !== 'cleanup') {
      expect(fake.selected).not.toHaveBeenCalled();
      localStorage.removeItem(retired);
      if (mode !== 'missed event') window.dispatchEvent(new StorageEvent('storage', { key: retired }));
      else window.dispatchEvent(new Event('pageshow'));
    }
    await vi.waitFor(() => expect(get().phase).toBe('active'));
    expect(fake.selected).toHaveBeenCalledWith(alice.id);
    expect(old.currentAuthor()).toBe('');
    expect(get().drafts).toEqual({});
    expect(get().peer).toBeUndefined();
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it.each(['logout', 'different device', 'deleted', 'different selection'] as const)('does not resume a stale account after a deletion attempt (%s)', async (change) => {
    await mounted();
    const key = retiredKey(alice.id);
    localStorage.setItem(key, 'attempt');
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'attempt' }));
    expect(get().data).toBeUndefined();
    if (change === 'logout') localStorage.setItem(dmGenerationKey(alice), 'new-session');
    if (change === 'different device') localStorage.setItem(dmMarker(alice), 'replacement');
    if (change === 'different selection') fake.selected.mockResolvedValue(false);
    if (change === 'deleted') localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    window.dispatchEvent(new Event('pageshow'));
    await syncDms();
    expect(get().data).toBeUndefined();
    expect(get().drafts).toEqual({});
    expect(sdk.mailboxClient).toHaveBeenCalledOnce();
  });

  it('recovers after the other tab closes before acquiring the device lock, only once the retiring tab has released its lock', async () => {
    let held = true;
    const request = vi.fn(async (_key: string, _options: LockOptions, run: (lock: object | null) => Promise<boolean>) => run(held ? null : {}));
    vi.stubGlobal('navigator', { locks: { request }, onLine: true });
    try {
      await mounted();
      fake.accountExists.mockResolvedValue(true);
      const retired = retiredKey(alice.id);
      localStorage.setItem(retired, 'early-deletion');
      window.dispatchEvent(new StorageEvent('storage', { key: retired, newValue: 'early-deletion' }));
      expect(get().data).toBeUndefined();
      await syncDms();
      expect(fake.accountExists).not.toHaveBeenCalled();
      expect(localStorage.getItem(retired)).toBe('early-deletion');
      held = false;
      window.dispatchEvent(new Event('pageshow'));
      await vi.waitFor(() => expect(get().phase).toBe('active'));
      expect(request).toHaveBeenCalledWith(retired, { ifAvailable: true }, expect.any(Function));
      expect(fake.accountExists).toHaveBeenCalledWith(alice.id);
      expect(localStorage.getItem(retired)).toBeNull();
      expect(box.enroll).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a slow startup cleanup isolated until it finishes in this tab without a storage event', async () => {
    vi.useFakeTimers();
    try {
      const key = dmErasurePrefix + alice.author;
      localStorage.setItem(dmGenerationKey(alice), 'setup/installed');
      localStorage.setItem(dmMarker(alice), data.route.signature);
      localStorage.setItem(key, alice.id);
      stop = watchDmRuntime();
      leave = enterDmInbox('messages', 'cleanup');
      await vi.advanceTimersByTimeAsync(15000);
      expect(get().phase).toBe('unsupported');
      expect(fake.load).not.toHaveBeenCalled();
      expect(box.status).not.toHaveBeenCalled();
      localStorage.removeItem(key);
      await vi.advanceTimersByTimeAsync(15000);
      expect(get().phase).toBe('active');
      expect(fake.selected).toHaveBeenCalledWith(alice.id);
      expect(box.enroll).not.toHaveBeenCalled();
    } finally {
      stop?.();
      stop = undefined;
      vi.useRealTimers();
    }
  });

  it('quarantines the author until cleanup finishes even when reimported under a new account ID', async () => {
    localStorage.setItem(dmErasurePrefix + alice.author, 'removed-account');
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'reimport');
    await syncDms();
    expect(get().phase).toBe('unsupported');
    expect(get().data).toBeUndefined();
    expect(fake.load).not.toHaveBeenCalled();
    expect(box.pull).not.toHaveBeenCalled();
  });

  it('refuses to open a vault if a sibling switched accounts before the client finished loading', async () => {
    localStorage.setItem(dmMarker(alice), data.route.signature);
    localStorage.setItem(dmGenerationKey(alice), 'already-changed');
    fake.selected.mockResolvedValue(false);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'slow');
    await vi.waitFor(() => expect(get().phase).toBe('no-account'));
    expect(fake.load).not.toHaveBeenCalled();
    expect(isDmPeerHidden(peer)).toBe(true);
  });

  it('does not open a known vault if the shared account selection cannot be read', async () => {
    localStorage.setItem(dmMarker(alice), data.route.signature);
    fake.selected.mockRejectedValue(new DOMException('Access denied', 'SecurityError'));
    stop = watchDmRuntime();
    await vi.waitFor(() => expect(get().phase).toBe('unsupported'));
    expect(fake.load).not.toHaveBeenCalled();
    expect(box.status).not.toHaveBeenCalled();
  });

  it('pauses an open inbox after an older tab changes the saved account without a storage event', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    const client = sdk.mailboxClient.mock.calls[0][0];
    fake.selected.mockResolvedValue(false);
    expect(await client.isSelected()).toBe(false);
    expect(client.currentAuthor()).toBe('');
    expect(get()).toMatchObject({ phase: 'no-account', drafts: {}, threads: [] });
    expect(get().data).toBeUndefined();
    expect(localStorage.getItem(dmGenerationKey(alice))).not.toBe('setup/installed');
    fake.selected.mockResolvedValue(true);
    fake.onChange();
    expect(get().phase).toBe('no-account');
    expect(sdk.mailboxClient).toHaveBeenCalledOnce();
  });

  it.each(['changed', 'denied'])('rechecks the shared account on return before reading or syncing (%s)', async (reason) => {
    data.contacts = [{ peer, phase: 'pending', thread: 'one' }];
    data.history = [{ id: 'one', from: peer, to: alice.author, text: 'request body' }];
    await mounted();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await openDm(peer);
    if (reason === 'changed') fake.selected.mockResolvedValue(false);
    else fake.selected.mockRejectedValue(new DOMException('Access denied', 'SecurityError'));
    box.flush.mockClear();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await vi.waitFor(() => expect(get().data).toBeUndefined());
    expect(localStorage.getItem(dmMarker(alice) + '/one')).toBeNull();
    expect(box.flush).not.toHaveBeenCalled();
  });

  it('ignores a delayed account selection read after the user activates another account', async () => {
    let finish!: (selected: boolean) => void;
    fake.selected.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    expect(fake.selected).toHaveBeenCalledWith(alice.id);
    switchTo(bob);
    finish(false);
    await Promise.resolve();
    expect(get().owner).toEqual(bob);
    expect(fake.load).not.toHaveBeenCalled();
    expect(isDmPeerHidden(alice.author)).toBe(false);
  });

  it('rechecks the selected account before first setup even when a stock tab had no installation to invalidate', async () => {
    fake.hasVault.mockResolvedValue(false);
    stop = watchDmRuntime();
    leave = enterDmInbox('messages', 'setup');
    await vi.waitFor(() => expect(get().phase).toBe('setup'));
    expect(localStorage.length).toBe(0);
    fake.selected.mockResolvedValue(false);
    await configureDm(origin, 'code');
    expect(get().phase).toBe('no-account');
    expect(fake.checkProfile).not.toHaveBeenCalled();
    expect(fake.load).not.toHaveBeenCalled();
    expect(box.enroll).not.toHaveBeenCalled();
  });

  it('never restores a read marker on a late sibling read event after account deletion', async () => {
    data.contacts = [{ peer, phase: 'accepted', thread: 'one' }];
    data.history.push({ from: peer, to: alice.author, id: 'one', text: 'private' });
    await mounted();
    await openDm(peer);
    const key = dmMarker(alice) + '/one';
    expect(localStorage.getItem(key)).toBe('1');
    localStorage.setItem(retiredKey(alice.id), '1');
    localStorage.removeItem(dmMarker(alice));
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key: dmMarker(alice) + '/other', newValue: '1' }));
    expect(localStorage.getItem(key)).toBeNull();
    expect(get().data).toBeUndefined();
  });

  it('does not recreate per-account storage during a deletion', async () => {
    await mounted();
    localStorage.setItem(retiredKey(alice.id), 'pending');
    localStorage.removeItem(dmGenerationKey(alice));
    window.dispatchEvent(new StorageEvent('storage', { key: retiredKey(alice.id), newValue: 'pending' }));
    expect(get().data).toBeUndefined();
    switchTo();
    expect(localStorage.getItem('seedit.dm.session/' + alice.id)).toBeNull();
    switchTo(alice);
    expect(isDmPeerHidden(peer)).toBe(true);
    expect(get().data).toBeUndefined();
  });

  it('never offers an apparent cancellation of an unsent first request when the host does not yet know the thread', async () => {
    data.contacts = [{ peer, phase: 'outgoing', thread: 'only-local' }];
    data.outbox = [{ id: 'only-local', to: peer, status: 'queued', expires: 9999 }];
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await mounted();
    await decideDm(peer, 'block');
    expect(box.decide).not.toHaveBeenCalled();
  });

  it('does not present a previous device’s unanswered request as a conversation on reactivation', async () => {
    data.history = [{ id: 'orphan', from: peer, to: alice.author, text: 'untrusted' }];
    await mounted();
    expect(get().threads).toEqual([]);
    expect(get().data?.history).toEqual([]);
    data.contacts = [{ peer, phase: 'pending', thread: 'new' }];
    data.history.push({ id: 'new', from: peer, to: alice.author, text: 'new request' });
    await syncDms();
    expect(get().data?.history.map((item) => item.id)).toEqual(['new']);
  });

  it('preserves same-account drafts across unrelated block list updates and drops the newly blocked one', async () => {
    await mounted();
    await openDm(peer);
    setDmDraft(peer, 'unsent');
    fake.onBlocks();
    fake.blocked.add('other');
    fake.onBlocks();
    expect(get().drafts[peer]).toBe('unsent');
    expect(get().peer).toBe(peer);
    fake.blocked.add(peer);
    fake.onBlocks();
    expect(get().peer).toBeUndefined();
    expect(get().drafts[peer]).toBeUndefined();
    expect(sdk.mailboxClient).toHaveBeenCalledOnce();
  });

  it('handles expiration without calling a host', async () => {
    data.route.expires = 1;
    localStorage.setItem(dmGenerationKey(alice), 'setup/installed');
    localStorage.setItem(dmMarker(alice), data.route.signature);
    stop = watchDmRuntime();
    await vi.waitFor(() => expect(get().phase).toBe('inactive'));
    expect(box.pull).not.toHaveBeenCalled();
    expect(box.flush).not.toHaveBeenCalled();
  });

  it('uses UTF-8 bytes for the request limit and never presents mailbox acceptance as a read', () => {
    expect(dmSize('🌱'.repeat(256))).toBe(dmLimit(false));
    expect(dmSize('🌱'.repeat(1024))).toBe(dmLimit(true));
    const delivery = { id: 'one', to: peer, expires: 1 };
    expect(deliveryLabel({ ...delivery, status: 'accepted' })).toBe('dm_sent');
    expect(deliveryLabel({ ...delivery, status: 'terminal', reason: 'expired' })).toBe('dm_expired');
    expect(deliveryLabel({ ...delivery, status: 'terminal', reason: 'device-changed' })).toBe('dm_invalid');
    expect(deliveryLabel({ ...delivery, status: 'terminal', reason: 'incoming-request' })).toBe('dm_crossed');
  });
});
