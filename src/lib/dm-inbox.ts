import { dmMarker } from './dm-storage-keys';
import type { DmContact, DmDelivery, DmMessage, DmSnapshot } from './dm-types';

export type DmOwner = { id: string; author: string };
export type DmTab = 'messages' | 'requests';

export const dmTabFor = (path: string): DmTab | undefined => {
  if (path === '/inbox/messages') return 'messages';
  if (path === '/inbox/requests') return 'requests';
};

export const dmError = (error: unknown) => (error instanceof Error ? error.message : '');

export const deliveryLabel = (delivery: DmDelivery) => {
  if (delivery.status === 'accepted') return 'dm_sent';
  if (delivery.status === 'queued') return 'dm_queued';
  if (delivery.status === 'retryable') return 'dm_retryable';
  switch (delivery.reason) {
    case 'expired':
    case 'stale-route':
      return 'dm_expired';
    case 'incoming-request':
      return 'dm_crossed';
    case 'missing-route':
    case 'revoked':
      return 'dm_missing';
    case 'device-changed':
    case 'wrong-profile':
    case 'wrong-route':
    case 'owner-signature':
    case 'untrusted-host':
      return 'dm_invalid';
    default:
      return 'dm_terminal';
  }
};

export const dmPeer = (message: DmMessage, author: string) => (message.from === author ? message.to : message.from);
export const dmSize = (text: string) => new TextEncoder().encode(text).length;
export const dmLimit = (accepted: boolean) => (accepted ? 4096 : 1024);

// No contact names or bodies in localStorage. Each incoming UUID has an independent
// marker, so reading separate conversations in two tabs cannot undo a read.
export const dmReadState = (owner: DmOwner, data: DmSnapshot, visiblePeer?: string) => {
  const unread = new Set<string>();
  let failed = false;
  for (const { id, from } of data.history) {
    if (owner.author === from) continue;
    const key = dmMarker(owner) + '/' + id;
    try {
      if (localStorage.getItem(key)) continue;
      if (from === visiblePeer) {
        localStorage.setItem(key, '1');
        continue;
      }
    } catch {
      failed = true;
    }
    unread.add(id);
  }
  return { unread, failed };
};

// A first request may still only exist on this browser. Until M1 has a
// receipt the host cannot reliably block it, and blocking is not cancellation.
export const canBlockDm = (contact: DmContact, data: DmSnapshot) =>
  contact.phase !== 'outgoing' || data.outbox.some((item) => item.id === contact.thread && item.status === 'accepted');

// Replacing a device retains old local history but drops contacts. Never
// promote an orphaned request to an accepted conversation or show its preview.
export const visibleDmData = (data: DmSnapshot): DmSnapshot => {
  const { author } = data.route;
  const threads = new Map(data.contacts.map((item) => [item.peer, item.thread]));
  const started = new Set<string>();
  const failed = new Set(data.outbox.filter((item) => item.status === 'terminal').map((item) => item.id));
  const history = data.history.filter((item) => {
    const peer = dmPeer(item, author);
    if (item.id === threads.get(peer)) started.add(peer);
    return started.has(peer) || (item.from === author && !threads.has(peer) && failed.has(item.id));
  });
  return { ...data, history };
};

// Both inboxes use one ordered list. M1 can retain a failed first attempt
// after dropping the contact. Leave the failure visible and allow rediscovery.
export const dmThreads = (data: DmSnapshot, unread: Set<string>) => {
  const { author } = data.route;
  const contacts = new Map(data.contacts.map((contact) => [contact.peer, contact]));
  const threads = new Map<string, { peer: string; pending: boolean; unread: number; last: DmMessage }>();
  for (const item of data.history) {
    const peer = dmPeer(item, author);
    const contact = contacts.get(peer);
    if (contact?.phase === 'ignored' || contact?.phase === 'blocked' || contact?.decision === 'block' || contact?.decision === 'ignore') continue;
    const count = (threads.get(peer)?.unread ?? 0) + Number(item.from === peer && unread.has(item.id));
    threads.delete(peer);
    threads.set(peer, { peer, pending: contact?.phase === 'pending', unread: count, last: item });
  }
  return [...threads.values()].reverse();
};
