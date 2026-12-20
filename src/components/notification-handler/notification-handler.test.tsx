// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useContentOptionsStore from '../../stores/use-content-options-store';
import NotificationHandler from './notification-handler';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ReplyFixture = {
  cid: string;
  timestamp: number;
  content?: string;
  communityAddress: string;
  shortCommunityAddress?: string;
  author?: { shortAddress: string };
  type?: string;
  parentCid?: string;
  reason?: string;
  comment?: { title?: string; content?: string };
};

const testState = vi.hoisted(() => ({
  account: undefined as { id: string } | undefined,
  notifications: [] as unknown[],
  sentNotifications: new Map<string, unknown>(),
  showLocalNotification: vi.fn(),
  isNative: vi.fn(() => false),
  checkPermissions: vi.fn(),
  schedule: vi.fn(),
  beforeRead: vi.fn(),
  beforeWrite: vi.fn(),
  navigate: undefined as unknown,
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: testState.isNative } }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { checkPermissions: testState.checkPermissions, schedule: testState.schedule } }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useNotifications: () => ({ notifications: testState.notifications }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js', () => ({
  default: {
    createInstance: () => ({
      getItem: async (key: string) => {
        await testState.beforeRead(key);
        return testState.sentNotifications.get(key);
      },
      setItem: async (key: string, value: unknown) => {
        await testState.beforeWrite(key);
        testState.sentNotifications.set(key, value);
      },
    }),
  },
}));
const worker = { active: { postMessage: ({ payload }: { payload: unknown }) => testState.showLocalNotification(payload) } };

const reply = (cid: string, timestamp = 1_700_000_000): ReplyFixture => ({
  cid,
  timestamp,
  content: `reply ${cid}`,
  communityAddress: 'music.bso',
  shortCommunityAddress: 'music.bso',
  author: { shortAddress: 'author' },
});

const NavigateProbe = () => {
  testState.navigate = useNavigate();
  return null;
};

const initialContentOptions = useContentOptionsStore.getState();

const notifiedCids = () => testState.showLocalNotification.mock.calls.map(([payload]) => (payload as { url: string }).url.split('/').pop());

describe('NotificationHandler', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mount = async (initialPath = '/', secondHandler = false) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[initialPath]}>
          <NotificationHandler />
          {secondHandler && <NotificationHandler />}
          <NavigateProbe />
        </MemoryRouter>,
      ),
    );
  };

  const unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  // hooks return no account and no notifications until the accounts store has loaded
  const loadAccount = async (accountId: string, notifications: ReplyFixture[]) => {
    testState.account = { id: accountId };
    await receive(notifications);
  };

  const receive = async (notifications: ReplyFixture[]) => {
    testState.notifications = notifications;
    await act(async () => useContentOptionsStore.setState({}));
  };

  const setNotificationsEnabled = async (enabled: boolean) => {
    await act(async () => useContentOptionsStore.setState({ enableLocalNotifications: enabled }));
  };

  const navigate = async (path: string) => {
    await act(async () => (testState.navigate as NavigateFunction)(path));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    testState.isNative.mockReturnValue(false);
    vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve(worker) } });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    testState.account = undefined;
    testState.notifications = [];
    testState.sentNotifications.clear();
    useContentOptionsStore.setState({ enableLocalNotifications: false });
  });

  afterEach(async () => {
    if (root) await unmount();
    useContentOptionsStore.setState(initialContentOptions, true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['switch', 'no account', '/inbox/unread', '/INBOX/unread', 'disable', 'unmount'])('drops an outstanding status read across %s and back', async (transition) => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('a', []);
    const read = Promise.withResolvers<void>();
    testState.beforeRead.mockReturnValueOnce(read.promise);
    const pending = reply('pending');
    await receive([pending]);
    expect(testState.beforeRead).toHaveBeenCalledWith('pending');

    if (transition === 'switch') {
      await loadAccount('b', []);
      await loadAccount('a', [pending]);
    } else if (transition === 'no account') {
      testState.account = undefined;
      await receive([]);
      await loadAccount('a', [pending]);
    } else if (transition.startsWith('/')) {
      await navigate(transition);
      await navigate('/');
    } else if (transition === 'disable') {
      await setNotificationsEnabled(false);
      await setNotificationsEnabled(true);
    } else {
      await unmount();
      await mount();
    }

    await act(async () => read.resolve());
    expect(notifiedCids()).toEqual([]);
    expect(testState.sentNotifications.size).toBe(0);
    await receive([reply('fresh'), pending]);
    expect(notifiedCids()).toEqual(['fresh']);
  });

  it('keeps a pending reply through another arrival and navigation outside the inbox', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('a', []);
    const read = Promise.withResolvers<void>();
    testState.beforeRead.mockReturnValueOnce(read.promise);
    await receive([reply('first')]);
    await navigate('/settings');
    await receive([reply('second'), reply('first')]);
    await act(async () => read.resolve());
    expect(notifiedCids().sort()).toEqual(['first', 'second']);
  });

  it('does not send or record a reply when the service worker becomes ready after an account switch', async () => {
    const ready = Promise.withResolvers<typeof worker>();
    vi.stubGlobal('navigator', { serviceWorker: { ready: ready.promise } });
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('a', []);
    await receive([reply('pending')]);
    await loadAccount('b', []);
    await act(async () => ready.resolve(worker));
    expect(notifiedCids()).toEqual([]);
    expect(testState.sentNotifications.size).toBe(0);
  });

  it('checks the account after native permission resolves and records only a successful schedule', async () => {
    const permission = Promise.withResolvers<{ display: string }>();
    testState.isNative.mockReturnValue(true);
    testState.checkPermissions.mockReturnValueOnce(permission.promise).mockResolvedValue({ display: 'granted' });
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('a', []);
    await receive([reply('pending')]);
    await loadAccount('b', []);
    await act(async () => permission.resolve({ display: 'granted' }));
    expect(testState.schedule).not.toHaveBeenCalled();
    expect(testState.sentNotifications.size).toBe(0);
    await receive([reply('fresh')]);
    expect(testState.schedule).toHaveBeenCalledTimes(1);
    expect(testState.sentNotifications.get('fresh')).toBe(true);
  });

  it.each([false, true])('sends once across two handlers with a pending write (switch accounts: %s)', async (switchAccounts) => {
    const locks = new Map<string, Promise<void>>();
    Object.assign(navigator, {
      locks: {
        request: (name: string, run: () => Promise<void>) => {
          const queued = (locks.get(name) ?? Promise.resolve()).then(run);
          locks.set(name, queued);
          return queued;
        },
      },
    });
    const write = Promise.withResolvers<void>();
    testState.beforeWrite.mockReturnValueOnce(write.promise);
    await setNotificationsEnabled(true);
    await mount('/', true);
    await loadAccount('a', []);
    await receive([reply('shared')]);
    expect(testState.beforeWrite).toHaveBeenCalled();
    if (switchAccounts) await loadAccount('b', []);
    await act(async () => write.resolve());
    expect(notifiedCids()).toEqual(['shared']);
    expect(testState.sentNotifications.get('shared')).toBe(true);
  });

  it('does not replay stored replies when notifications are enabled later', async () => {
    await mount();
    await loadAccount('account-1', [reply('old-2'), reply('old-1')]);

    await setNotificationsEnabled(true);
    expect(testState.showLocalNotification).not.toHaveBeenCalled();

    await receive([reply('new-1'), reply('old-2'), reply('old-1')]);
    expect(notifiedCids()).toEqual(['new-1']);
  });

  it('does not replay replies received while notifications were off', async () => {
    await mount();
    await loadAccount('account-1', [reply('old-1')]);
    await receive([reply('while-off'), reply('old-1')]);

    await setNotificationsEnabled(true);
    expect(testState.showLocalNotification).not.toHaveBeenCalled();
  });

  it('does not replay replies that arrived while the inbox was open, now or on the next start', async () => {
    await setNotificationsEnabled(true);
    await mount('/inbox');
    await loadAccount('account-1', [reply('old-1')]);
    await receive([reply('seen-in-inbox'), reply('old-1')]);
    await navigate('/');
    expect(testState.showLocalNotification).not.toHaveBeenCalled();

    await unmount();
    testState.account = undefined;
    testState.notifications = [];
    await mount();
    await loadAccount('account-1', [reply('seen-in-inbox'), reply('old-1')]);
    expect(testState.showLocalNotification).not.toHaveBeenCalled();
  });

  it('does not replay the reply history of an account switched to', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('account-1', [reply('a-1')]);
    await loadAccount('account-2', [reply('b-2'), reply('b-1')]);
    expect(testState.showLocalNotification).not.toHaveBeenCalled();

    await receive([reply('b-3'), reply('b-2'), reply('b-1')]);
    expect(notifiedCids()).toEqual(['b-3']);
  });

  it('notifies a moderation decision once, even when a reply has the same cid', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('account-1', [reply('own-post')]);
    const approval = {
      type: 'commentApproved',
      cid: 'own-post',
      timestamp: 1_700_000_200,
      communityAddress: 'music.bso',
      comment: { title: 'my post' },
    };
    await receive([approval, reply('own-post')]);
    await receive([approval, reply('own-post')]);

    expect(testState.showLocalNotification).toHaveBeenCalledTimes(1);
    expect(testState.showLocalNotification.mock.calls[0][0]).toMatchObject({
      title: 'Your post was approved by the moderators',
      body: 's/music.bso: my post',
      url: '/#/s/music.bso/comments/own-post',
    });
    expect(testState.sentNotifications.get('commentApproved:own-post:1700000200')).toBe(true);
  });

  it('includes the reason when a comment is removed', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('account-1', []);
    await receive([
      {
        type: 'commentRemoved',
        cid: 'own-reply',
        parentCid: 'post',
        timestamp: 1_700_000_300,
        communityAddress: 'music.bso',
        reason: 'rule 3',
        comment: { content: 'my reply' },
      },
    ]);

    expect(testState.showLocalNotification.mock.calls[0][0]).toMatchObject({
      title: 'Your comment was removed by the moderators',
      body: 's/music.bso: my reply (reason: rule 3)',
    });
  });

  it('notifies a second removal after a restore, which replaces the first in the hooks', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('account-1', []);
    const removal = (timestamp: number, reason: string) => ({
      type: 'commentRemoved',
      cid: 'own-post',
      timestamp,
      communityAddress: 'music.bso',
      reason,
      comment: { title: 'my post' },
    });
    await receive([removal(1_700_000_300, 'rule 1')]);
    await receive([removal(1_700_000_500, 'rule 2')]);

    expect(testState.showLocalNotification.mock.calls.map(([payload]) => (payload as { body: string }).body)).toEqual([
      's/music.bso: my post (reason: rule 1)',
      's/music.bso: my post (reason: rule 2)',
    ]);
  });

  it('notifies each new reply even when two share a timestamp', async () => {
    await setNotificationsEnabled(true);
    await mount();
    await loadAccount('account-1', []);
    await receive([reply('first', 1_700_000_100)]);
    await receive([reply('second', 1_700_000_100), reply('first', 1_700_000_100)]);
    expect(notifiedCids()).toEqual(['first', 'second']);
  });
});
